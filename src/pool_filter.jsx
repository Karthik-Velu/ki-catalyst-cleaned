/* global React, Button, Icon, Tag, Card, Banner, DATA */
// ============ M2-B1 Filter Engine · B2 Pool Composition · B3 Excluded Loans ============
const { useState, useEffect, useRef } = React;

const OPERATORS = {
  categorical: [
    { id: 'in',     label: 'is any of' },
    { id: 'not_in', label: 'is none of' },
    { id: '=',      label: 'equals' },
  ],
  numeric: [
    { id: '<=', label: '≤' },
    { id: '>=', label: '≥' },
    { id: '=',  label: '=' },
    { id: '>',  label: '>' },
    { id: '<',  label: '<' },
  ],
  boolean: [
    { id: '=', label: 'is' },
  ],
};

const PORTFOLIO = DATA.partB.portfolio;
const FIELDS     = DATA.partB.filterFields;

// Apply rules to get a simulated filtered pool
const simulatePool = (groups) => {
  const ruleCount = groups.reduce((acc, g) => acc + g.conditions.length, 0);
  if (ruleCount === 0) return { ...PORTFOLIO };
  const factor = Math.max(0.35, 1 - ruleCount * 0.08);
  return {
    loans:             Math.round(PORTFOLIO.loans * factor),
    outstanding:       Math.round(PORTFOLIO.outstanding * factor * 10) / 10,
    par30:             Math.max(0, PORTFOLIO.par30 - ruleCount * 0.8).toFixed(1) * 1,
    par90:             Math.max(0, PORTFOLIO.par90 - ruleCount * 0.4).toFixed(1) * 1,
    waInterestRate:    (PORTFOLIO.waInterestRate + ruleCount * 0.1).toFixed(1) * 1,
    waRemainingTenure: PORTFOLIO.waRemainingTenure,
    eclRate:           Math.max(0.5, PORTFOLIO.eclRate - ruleCount * 0.25).toFixed(2) * 1,
    eclAbs:            null,
  };
};

const getExcluded = (pool) => {
  const excluded = PORTFOLIO.loans - pool.loans;
  const pct = ((excluded / PORTFOLIO.loans) * 100).toFixed(1) * 1;
  const outstanding = (PORTFOLIO.outstanding - pool.outstanding).toFixed(1) * 1;
  return { count: excluded, pct, outstanding };
};

// Exclusion breakdown keyed by group name + code
const excludedBreakdown = (pool, groups) => {
  const total = PORTFOLIO.loans - pool.loans;
  if (total <= 0 || !groups || groups.length === 0) return [];
  const totalWeight = groups.reduce((s, g) => s + Math.max(g.conditions.length, 1), 0);
  return groups
    .map((g, i) => {
      const w = Math.max(g.conditions.length, 1);
      return {
        code:   g.code  || `GRP-${String(i + 1).padStart(2, '0')}`,
        reason: g.name  || `Group ${i + 1}`,
        loans:  Math.round(total * (w / totalWeight)),
      };
    })
    .filter(r => r.loans > 0);
};

// Compute composition for current pool (proportional simulation)
const computeComposition = (pool) => {
  const factor = PORTFOLIO.loans > 0 ? pool.loans / PORTFOLIO.loans : 1;
  return DATA.partB.composition.dimensions.map(dim => ({
    ...dim,
    pool: dim.portfolio.map(row => ({
      ...row,
      loans:       Math.round(row.loans * factor),
      outstanding: Math.round(row.outstanding * factor * 10) / 10,
      pct:         row.pct,
    })),
  }));
};

// ---- AND / OR inline toggle ----
const ConnectorToggle = ({ value, onChange, label }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
    {label && <span style={{ fontSize: 10, color: 'var(--ink-400)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</span>}
    <button
      className={`rule-connector rule-connector--${value.toLowerCase()}`}
      onClick={() => onChange(value === 'AND' ? 'OR' : 'AND')}
      title="Toggle AND / OR"
      type="button"
    >
      {value}
    </button>
  </span>
);

// ---- Metrics bar ----
const PoolMetricsBar = ({ pool, portfolio }) => {
  const metrics = [
    { key: 'loans',          label: 'Loans',       fmt: v => v.toLocaleString(), dir: null },
    { key: 'outstanding',    label: 'Outstanding', fmt: v => `KES ${v}M`,        dir: null },
    { key: 'par30',          label: 'PAR30',       fmt: v => `${v}%`,            dir: 'lower' },
    { key: 'par90',          label: 'PAR90',       fmt: v => `${v}%`,            dir: 'lower' },
    { key: 'waInterestRate', label: 'WA Int Rate', fmt: v => `${v}%`,            dir: 'higher' },
    { key: 'eclRate',        label: 'ECL Rate',    fmt: v => v != null ? `${v}%` : '—', dir: 'lower' },
  ];
  return (
    <div className="pool-metrics-bar">
      {metrics.map(m => {
        const pVal = pool[m.key];
        const bVal = portfolio[m.key];
        const diff = pVal != null ? pVal - bVal : null;
        let dc = '';
        if (diff !== null && diff !== 0 && m.dir) {
          dc = (m.dir === 'lower' ? diff < 0 : diff > 0) ? 'pool-metric__delta--pos' : 'pool-metric__delta--neg';
        }
        const diffStr = diff !== null && diff !== 0
          ? `${diff > 0 ? '+' : ''}${diff.toLocaleString(undefined, { maximumFractionDigits: 1 })}${m.key === 'loans' ? '' : '%'}`
          : null;
        return (
          <div key={m.key} className="pool-metric">
            <div className="pool-metric__label">{m.label}</div>
            <div className="pool-metric__value">{pVal != null ? m.fmt(pVal) : '—'}</div>
            {diffStr && <div className={`pool-metric__delta ${dc}`}>{diffStr} vs portfolio</div>}
          </div>
        );
      })}
    </div>
  );
};

// ---- ECL lock banner ----
const EclLockBanner = () => {
  const ecl = DATA.partB.eclDefinition;
  return (
    <div className="ecl-lock">
      <div className="ecl-lock__icon"><Icon name="lock" size={14} /></div>
      <div className="ecl-lock__body">
        <div className="ecl-lock__title">ECL definition locked from M2-A8</div>
        <div className="ecl-lock__pills">
          <span className="ecl-lock__pill">{ecl.dpdMode}</span>
          <span className="ecl-lock__pill">Default ≥ {ecl.defaultThreshold}</span>
          <span className="ecl-lock__pill">{ecl.lgdMethod}</span>
          <span className="ecl-lock__pill">{ecl.horizon}</span>
        </div>
      </div>
      <Tag tone="outline" style={{ fontSize: 10, fontFamily: 'var(--font-mono)' }}>{ecl.lockedAt}</Tag>
    </div>
  );
};

// ---- Rule row ----
// Each condition owns the connector that precedes it (shown before this row, hidden for first row).
const RuleRow = ({ condition, fields, onUpdate, onRemove, isFirst }) => {
  const field = fields.find(f => f.id === condition.field) || fields[0];
  const ops = OPERATORS[field.type] || OPERATORS.numeric;

  const valInput = () => {
    if (field.type === 'categorical') {
      const selectedVals = Array.isArray(condition.value) ? condition.value : [condition.value].filter(Boolean);
      return (
        <select multiple className="rule-row__val" style={{ height: 64, fontSize: 11 }}
          value={selectedVals}
          onChange={e => {
            const vals = Array.from(e.target.selectedOptions, o => o.value);
            onUpdate({ ...condition, value: vals });
          }}>
          {field.options.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      );
    }
    return (
      <input type="number" className="rule-row__val"
        value={condition.value ?? ''}
        onChange={e => onUpdate({ ...condition, value: +e.target.value })}
      />
    );
  };

  return (
    <div className="rule-row-wrap">
      {!isFirst && (
        <div className="rule-row__connector-row">
          <ConnectorToggle
            value={condition.connector || 'AND'}
            onChange={v => onUpdate({ ...condition, connector: v })}
          />
        </div>
      )}
      <div className="rule-row">
        <select className="rule-row__field"
          value={condition.field}
          onChange={e => {
            const f = fields.find(x => x.id === e.target.value);
            const defaultOp = (OPERATORS[f.type] || OPERATORS.numeric)[0].id;
            onUpdate({ ...condition, field: e.target.value, op: defaultOp, value: f.type === 'categorical' ? [] : '' });
          }}>
          {fields.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
        <select className="rule-row__op"
          value={condition.op}
          onChange={e => onUpdate({ ...condition, op: e.target.value })}>
          {ops.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
        {valInput()}
        <button className="rule-row__remove" onClick={onRemove}><Icon name="x" size={12} /></button>
      </div>
    </div>
  );
};

// ---- Rule Group ----
const RuleGroup = ({ group, fields, onUpdate, onRemove, groupIndex, isOnly, isLast, onNextConnectorChange }) => {
  const [nameEditing, setNameEditing] = useState(false);
  const [codeEditing, setCodeEditing] = useState(false);

  const addCondition = () => {
    const field = fields[0];
    const op = (OPERATORS[field.type] || OPERATORS.numeric)[0].id;
    onUpdate({
      ...group,
      conditions: [...group.conditions, { id: Date.now(), field: field.id, op, value: '', connector: 'AND' }],
    });
  };

  const updateCondition = (ci, updated) =>
    onUpdate({ ...group, conditions: group.conditions.map((c, i) => i === ci ? updated : c) });

  const removeCondition = (ci) =>
    onUpdate({ ...group, conditions: group.conditions.filter((_, i) => i !== ci) });

  return (
    <div className="rule-group-wrap">
      <div className="rule-group">
        {/* Group header: code + name */}
        <div className="rule-group__header">
          <div className="rule-group__identity">
            {/* Code chip */}
            {codeEditing ? (
              <input
                autoFocus
                className="rule-group__code-input"
                value={group.code}
                onChange={e => onUpdate({ ...group, code: e.target.value.toUpperCase().replace(/[^A-Z0-9\-_]/g, '') })}
                onBlur={() => setCodeEditing(false)}
                onKeyDown={e => e.key === 'Enter' && setCodeEditing(false)}
                maxLength={12}
              />
            ) : (
              <button className="rule-group__code" onClick={() => setCodeEditing(true)} title="Click to edit code">
                {group.code || `GRP-${String(groupIndex + 1).padStart(2, '0')}`}
              </button>
            )}

            {/* Name */}
            {nameEditing ? (
              <input
                autoFocus
                className="rule-group__name-input"
                value={group.name}
                onChange={e => onUpdate({ ...group, name: e.target.value })}
                onBlur={() => setNameEditing(false)}
                onKeyDown={e => e.key === 'Enter' && setNameEditing(false)}
                maxLength={48}
              />
            ) : (
              <button className="rule-group__name" onClick={() => setNameEditing(true)} title="Click to edit name">
                {group.name || `Group ${groupIndex + 1}`}
                <Icon name="pencil" size={10} style={{ marginLeft: 4, opacity: 0.4 }} />
              </button>
            )}
          </div>

          {!isOnly && (
            <button className="rule-group__remove-btn" onClick={onRemove} title="Remove group">
              <Icon name="trash" size={12} />
            </button>
          )}
        </div>

        {/* Conditions */}
        {group.conditions.length === 0 ? (
          <div className="rule-group__empty">No conditions yet — add one below.</div>
        ) : (
          group.conditions.map((cond, ci) => (
            <RuleRow
              key={cond.id}
              condition={cond}
              fields={fields}
              isFirst={ci === 0}
              onUpdate={updated => updateCondition(ci, updated)}
              onRemove={() => removeCondition(ci)}
            />
          ))
        )}

        <button className="rule-group__add-condition" onClick={addCondition} type="button">
          <Icon name="plus" size={11} /> Add condition
        </button>
      </div>

      {/* Between-group connector (below each group except the last) */}
      {!isLast && (
        <div className="rule-group-connector">
          <div className="rule-group-connector__line" />
          <ConnectorToggle
            value={group.nextConnector || 'AND'}
            onChange={v => onNextConnectorChange(v)}
            label="between groups"
          />
          <div className="rule-group-connector__line" />
        </div>
      )}
    </div>
  );
};

// ---- Composition tab ----
const CompositionTab = ({ pool }) => {
  const [dimIdx, setDimIdx] = useState(0);
  const comp = computeComposition(pool);
  const dim = comp[dimIdx];
  const maxPortfolio = Math.max(...dim.portfolio.map(r => r.pct));

  return (
    <div>
      <div className="composition-tabs">
        {comp.map((d, i) => (
          <button key={d.id} className={`composition-tab ${i === dimIdx ? 'composition-tab--active' : ''}`} onClick={() => setDimIdx(i)}>
            {d.label}
          </button>
        ))}
      </div>
      <table className="comp-table">
        <thead>
          <tr>
            <th>{dim.label}</th>
            <th>Portfolio loans</th>
            <th className="comp-table__bar-cell">Portfolio %</th>
            <th>Pool loans</th>
            <th className="comp-table__bar-cell">Pool %</th>
          </tr>
        </thead>
        <tbody>
          {dim.portfolio.map((row, i) => {
            const poolRow = dim.pool[i];
            return (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td className="right" style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{row.loans.toLocaleString()}</td>
                <td>
                  <div className="comp-table__bar-wrap">
                    <div className="comp-table__bar-bg">
                      <div className="comp-table__bar-fill" style={{ width: `${(row.pct / maxPortfolio) * 100}%` }} />
                    </div>
                    <span className="comp-table__pct">{row.pct}%</span>
                  </div>
                </td>
                <td className="right" style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{poolRow.loans.toLocaleString()}</td>
                <td>
                  <div className="comp-table__bar-wrap">
                    <div className="comp-table__bar-bg">
                      <div className="comp-table__bar-fill comp-table__bar-fill--pool" style={{ width: `${(poolRow.pct / maxPortfolio) * 100}%` }} />
                    </div>
                    <span className="comp-table__pct">{poolRow.pct}%</span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

// ---- Excluded loans tab ----
const ExcludedTab = ({ pool, groups }) => {
  const excluded = getExcluded(pool);
  const breakdown = excludedBreakdown(pool, groups);

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <div className="pool-metric" style={{ minWidth: 120 }}>
          <div className="pool-metric__label">Excluded loans</div>
          <div className="pool-metric__value">{excluded.count.toLocaleString()}</div>
          <div className="pool-metric__delta">{excluded.pct}% of portfolio</div>
        </div>
        <div className="pool-metric" style={{ minWidth: 120 }}>
          <div className="pool-metric__label">Excluded outstanding</div>
          <div className="pool-metric__value">KES {excluded.outstanding}M</div>
        </div>
      </div>
      {excluded.count > 0 ? (
        <table className="excluded-table">
          <thead>
            <tr>
              <th>Filter code</th>
              <th>Filter group name</th>
              <th style={{ textAlign: 'right' }}>Loans excl.</th>
              <th style={{ textAlign: 'right' }}>% of excluded</th>
            </tr>
          </thead>
          <tbody>
            {breakdown.map((r, i) => (
              <tr key={i}>
                <td><span className="excluded-table__code">{r.code}</span></td>
                <td><span className="excluded-table__reason">{r.reason}</span></td>
                <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{r.loans.toLocaleString()}</td>
                <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{((r.loans / excluded.count) * 100).toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div style={{ padding: '24px', textAlign: 'center', color: 'var(--ink-300)', fontSize: 13 }}>
          No loans excluded — all {PORTFOLIO.loans.toLocaleString()} loans pass current filters.
        </div>
      )}
    </div>
  );
};

// ---- Empty state ----
const FilterEmptyState = ({ onAdd }) => (
  <div className="filter-empty-state">
    <div className="filter-empty-state__icon"><Icon name="filter" size={28} /></div>
    <div className="filter-empty-state__title">No filter groups yet</div>
    <div className="filter-empty-state__sub">
      Add a group to start narrowing the pool. Each group gets a code and name that appear in the exclusion report.
    </div>
    <Button variant="primary" size="sm" icon="plus" onClick={onAdd}>Add first filter group</Button>
  </div>
);

// ---- Main Filter Engine ----
const FilterEngine = ({ initialRules, onPoolUpdate }) => {
  const groupCounter = useRef(1);

  const makeGroup = () => {
    const n = groupCounter.current++;
    return {
      id:            Date.now() + Math.random(),
      code:          `GRP-${String(n).padStart(2, '0')}`,
      name:          `Filter group ${n}`,
      conditions:    [],
      nextConnector: 'AND',
    };
  };

  const makeGroupFromRules = (rules) => ({
    id:            1,
    code:          'GRP-01',
    name:          'Imported filters',
    conditions:    rules.map((r, i) => ({ id: i, connector: 'AND', ...r })),
    nextConnector: 'AND',
  });

  const [groups, setGroups] = useState(
    initialRules ? [makeGroupFromRules(initialRules)] : []
  );
  const [tab, setTab] = useState('filters');
  const [pool, setPool] = useState(() =>
    simulatePool(initialRules ? [{ conditions: initialRules }] : [])
  );
  const [eclState, setEclState] = useState('stale');
  const [eclResult, setEclResult] = useState(null);
  const timerRef = useRef(null);

  useEffect(() => {
    const newPool = simulatePool(groups);
    setPool(newPool);
    setEclState('stale');
    setEclResult(null);
    onPoolUpdate && onPoolUpdate(newPool);
  }, [groups]);

  const addGroup = () => setGroups(g => [...g, makeGroup()]);
  const updateGroup = (idx, updated) => setGroups(g => g.map((x, i) => i === idx ? updated : x));
  const removeGroup = (idx) => setGroups(g => g.filter((_, i) => i !== idx));
  const setNextConnector = (idx, v) => setGroups(g => g.map((x, i) => i === idx ? { ...x, nextConnector: v } : x));

  const clearAll = () => {
    groupCounter.current = 1;
    setGroups([]);
  };

  const computeEcl = () => {
    setEclState('computing');
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const rate = (pool.eclRate || PORTFOLIO.eclRate).toFixed(2) * 1;
      const abs  = (pool.outstanding * rate / 100).toFixed(1) * 1;
      setEclResult({ rate, abs });
      setEclState('done');
    }, 1500);
  };

  const excluded = getExcluded(pool);

  return (
    <div className="filter-engine">
      <EclLockBanner />

      {/* Portfolio comparison strip */}
      <div className="pool-strip">
        <div className="pool-strip__col pool-strip__col--baseline">
          <div className="pool-strip__col-label">Full Portfolio (baseline)</div>
          <div className="pool-strip__metrics">
            {[
              { label: 'Loans',       val: `${PORTFOLIO.loans.toLocaleString()}` },
              { label: 'Outstanding', val: `KES ${PORTFOLIO.outstanding}M` },
              { label: 'PAR30',       val: `${PORTFOLIO.par30}%` },
              { label: 'PAR90',       val: `${PORTFOLIO.par90}%` },
              { label: 'WA Int Rate', val: `${PORTFOLIO.waInterestRate}%` },
              { label: 'ECL Rate',    val: `${PORTFOLIO.eclRate}%` },
            ].map(m => (
              <div key={m.label} className="pool-strip__metric">
                <div className="pool-strip__metric-label">{m.label}</div>
                <div className="pool-strip__metric-value">{m.val}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="pool-strip__col pool-strip__col--pool">
          <div className="pool-strip__col-label">Current Pool</div>
          <div className="pool-strip__metrics">
            {[
              { label: 'Loans',       val: pool.loans.toLocaleString() },
              { label: 'Outstanding', val: `KES ${pool.outstanding}M` },
              { label: 'PAR30',       val: `${pool.par30}%` },
              { label: 'PAR90',       val: `${pool.par90}%` },
              { label: 'WA Int Rate', val: `${pool.waInterestRate}%` },
              { label: 'ECL Rate',    val: eclState === 'done' ? `${eclResult.rate}%` : '— (run ECL)' },
            ].map(m => (
              <div key={m.label} className="pool-strip__metric">
                <div className="pool-strip__metric-label">{m.label}</div>
                <div className="pool-strip__metric-value">{m.val}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="pool-strip__col pool-strip__col--delta">
          <div className="pool-strip__col-label">Excluded</div>
          <div className="pool-strip__metrics">
            <div className="pool-strip__metric">
              <div className="pool-strip__metric-label">Loans excl.</div>
              <div className="pool-strip__metric-value pool-strip__metric-value--warn">{excluded.count.toLocaleString()}</div>
            </div>
            <div className="pool-strip__metric">
              <div className="pool-strip__metric-label">% excluded</div>
              <div className="pool-strip__metric-value pool-strip__metric-value--warn">{excluded.pct}%</div>
            </div>
            <div className="pool-strip__metric">
              <div className="pool-strip__metric-label">Outstanding excl.</div>
              <div className="pool-strip__metric-value">KES {excluded.outstanding}M</div>
            </div>
          </div>
        </div>
      </div>

      {/* Tab nav */}
      <div className="fe-tabs">
        {[
          { id: 'filters',     label: 'Filter Rules' },
          { id: 'composition', label: 'Pool Composition' },
          { id: 'excluded',    label: `Excluded Loans (${excluded.count.toLocaleString()})` },
        ].map(t => (
          <button key={t.id} className={`fe-tab ${tab === t.id ? 'fe-tab--active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'filters' && (
        <>
          {/* ECL compute bar */}
          <div className="ecl-compute-bar">
            <div>
              <div className="ecl-compute-bar__info">
                {eclState === 'done'
                  ? <><Icon name="check-circle" size={12} style={{ marginRight: 4, verticalAlign: 'middle', color: '#16a34a' }} />ECL computed for current pool</>
                  : eclState === 'computing'
                  ? <><span className="spinner" style={{ marginRight: 6, verticalAlign: 'middle' }} />Computing ECL…</>
                  : <><Icon name="info" size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />Fast metrics update automatically. ECL requires explicit compute.</>}
              </div>
              {eclState === 'done' && eclResult && (
                <div className="ecl-compute-bar__result" style={{ marginTop: 4 }}>
                  ECL Rate: {eclResult.rate}% · ECL Abs: KES {eclResult.abs}M
                </div>
              )}
            </div>
            <Button
              variant="primary"
              size="sm"
              icon={eclState === 'computing' ? null : 'refresh'}
              disabled={eclState === 'computing'}
              onClick={computeEcl}
            >
              {eclState === 'computing' ? 'Computing…' : eclState === 'done' ? 'Recompute ECL' : 'Compute ECL'}
            </Button>
          </div>

          {/* Rule builder */}
          <div className="rule-builder">
            <div className="rule-builder__header">
              <span className="rule-builder__title">
                <Icon name="filter" size={12} style={{ marginRight: 6, verticalAlign: 'middle' }} />
                Filter groups
                {groups.length > 0 && (
                  <span className="rule-builder__count">{groups.length}</span>
                )}
              </span>
              {groups.length > 0 && (
                <Button variant="ghost" size="sm" icon="trash" onClick={clearAll}>Clear all</Button>
              )}
            </div>

            {groups.length === 0 ? (
              <FilterEmptyState onAdd={addGroup} />
            ) : (
              <>
                {groups.map((group, gi) => (
                  <RuleGroup
                    key={group.id}
                    group={group}
                    fields={FIELDS}
                    groupIndex={gi}
                    isOnly={groups.length === 1}
                    isLast={gi === groups.length - 1}
                    onUpdate={updated => updateGroup(gi, updated)}
                    onRemove={() => removeGroup(gi)}
                    onNextConnectorChange={v => setNextConnector(gi, v)}
                  />
                ))}
                <div className="rule-builder__footer">
                  <Button variant="outline" size="sm" icon="plus" onClick={addGroup}>Add group</Button>
                </div>
              </>
            )}
          </div>
        </>
      )}

      {tab === 'composition' && (
        <div className="card">
          <div className="card__body">
            <CompositionTab pool={pool} />
          </div>
        </div>
      )}

      {tab === 'excluded' && (
        <div className="card">
          <div className="card__body">
            <ExcludedTab pool={pool} groups={groups} />
          </div>
        </div>
      )}
    </div>
  );
};

window.FilterEngine = FilterEngine;
