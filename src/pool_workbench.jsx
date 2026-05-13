/* global React, Button, Icon, Tag, Card, Banner, DATA, SuggestKnockoutsPanel */
// ============ Unified Pool Workbench ============
// Replaces separate Pool Optimizer / Filter Engine / Draft Pools stages.
// Drafts are tabs; filter rules are the canvas; optimizer feeds suggestions in;
// composition + excluded + cashflow live as right-rail facets.
const { useState, useEffect, useRef, useMemo } = React;

const PORTFOLIO = DATA.partB.portfolio;
const FIELDS    = DATA.partB.filterFields;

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
  boolean: [{ id: '=', label: 'is' }],
};

// ─── AND / OR connector toggle ────────────────────────────────────
const ConnectorToggle = ({ value, onChange, label }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
    {label && <span style={{ fontSize: 10, color: 'var(--ink-400)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</span>}
    <button
      className={`rule-connector rule-connector--${value.toLowerCase()}`}
      onClick={() => onChange(value === 'AND' ? 'OR' : 'AND')}
      title="Toggle AND / OR"
      type="button"
    >{value}</button>
  </span>
);

// ─── Objectives & constraint catalog ─────────────────────────────
const OBJECTIVES = [
  { id: 'min_ecl',  label: 'Minimise ECL rate',  var: 'eclRate', desc: 'Favour lowest credit-loss pool' },
  { id: 'max_size', label: 'Maximise pool size', var: 'loans',   desc: 'Include as many loans as possible' },
];

const CONSTRAINT_CATALOG = [
  { id: 'maxEclRate',   var: 'eclRate',           label: 'Max ECL rate',                 unit: '%',     min: 0,   max: 20,    step: 0.1, default: 5 },
  { id: 'minLoans',     var: 'loans',             label: 'Min pool size',                unit: 'loans', min: 100, max: 1847,  step: 50,  default: 500 },
  { id: 'minQuantum',   var: 'outstanding',       label: 'Min pool quantum',             unit: 'M KES', min: 50,  max: 2420,  step: 25,  default: 800 },
  { id: 'minWaIntRate', var: 'waInterestRate',    label: 'Min WA interest rate',         unit: '%',     min: 5,   max: 40,    step: 0.5, default: 15 },
  { id: 'minWaTenure',  var: 'waRemainingTenure', label: 'Min WA remaining tenure',      unit: 'mo',    min: 1,   max: 60,    step: 0.5, default: 12 },
];

// ─── Pool simulation (proportional) ──────────────────────────────
const simulatePool = (groups) => {
  const ruleCount = groups.reduce((acc, g) => acc + g.conditions.filter(c => c.value !== '' && c.value != null).length, 0);
  if (ruleCount === 0) return { ...PORTFOLIO };
  const factor = Math.max(0.35, 1 - ruleCount * 0.08);
  return {
    loans:              Math.round(PORTFOLIO.loans * factor),
    outstanding:        Math.round(PORTFOLIO.outstanding * factor * 10) / 10,
    par30:              +Math.max(0, PORTFOLIO.par30 - ruleCount * 0.8).toFixed(1),
    par90:              +Math.max(0, PORTFOLIO.par90 - ruleCount * 0.4).toFixed(1),
    waInterestRate:     +(PORTFOLIO.waInterestRate + ruleCount * 0.1).toFixed(1),
    waRemainingTenure:  +(PORTFOLIO.waRemainingTenure - ruleCount * 0.3).toFixed(1),
    eclRate:            +Math.max(0.5, PORTFOLIO.eclRate - ruleCount * 0.25).toFixed(2),
    eclAbs:             null,
  };
};

// Synthetic monthly cashflow from outstanding & WA tenure.
// Anchored to deal cutoff so x-axis labels can read as Jun '26, Jul '26, etc.
const CASHFLOW_ANCHOR = new Date(2026, 4, 1); // May 2026 = pool cut-off month
const MONTH_ABBR = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const buildCashflow = (pool) => {
  const months = Math.max(6, Math.round(pool.waRemainingTenure || 16));
  const total = pool.outstanding;
  const arr = [];
  for (let i = 0; i < months; i++) {
    const peak = months / 3;
    const w = Math.exp(-Math.pow((i - peak) / (months / 2.2), 2));
    const date = new Date(CASHFLOW_ANCHOR.getFullYear(), CASHFLOW_ANCHOR.getMonth() + i + 1, 1);
    arr.push({
      idx: i,
      date,
      monthLabel: MONTH_ABBR[date.getMonth()],
      yearShort: String(date.getFullYear()).slice(-2),
      w,
    });
  }
  const sumW = arr.reduce((a, b) => a + b.w, 0);
  return arr.map(x => ({ ...x, cf: +(total * x.w / sumW).toFixed(2) }));
};

// ─── Rule row ────────────────────────────────────────────────────
// Each condition owns its own connector (shown above it for non-first rows).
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
        onChange={e => onUpdate({ ...condition, value: e.target.value === '' ? '' : +e.target.value })}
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

// ─── Rule group ───────────────────────────────────────────────────
const RuleGroup = ({ group, fields, onUpdate, onRemove, groupIndex, isOnly, isLast, onNextConnectorChange }) => {
  const [nameEditing, setNameEditing] = useState(false);
  const [codeEditing, setCodeEditing] = useState(false);

  const addCondition = () => {
    const field = fields[0];
    const op = (OPERATORS[field.type] || OPERATORS.numeric)[0].id;
    onUpdate({ ...group, conditions: [...group.conditions, { id: Date.now() + Math.random(), field: field.id, op, value: '', connector: 'AND' }] });
  };

  return (
    <div className="rule-group-wrap">
      <div className="rule-group">
        <div className="rule-group__header">
          <div className="rule-group__identity">
            {codeEditing ? (
              <input autoFocus className="rule-group__code-input"
                value={group.code || `GRP-${String(groupIndex + 1).padStart(2, '0')}`}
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
            {nameEditing ? (
              <input autoFocus className="rule-group__name-input"
                value={group.name || `Filter group ${groupIndex + 1}`}
                onChange={e => onUpdate({ ...group, name: e.target.value })}
                onBlur={() => setNameEditing(false)}
                onKeyDown={e => e.key === 'Enter' && setNameEditing(false)}
                maxLength={48}
              />
            ) : (
              <button className="rule-group__name" onClick={() => setNameEditing(true)} title="Click to edit name">
                {group.name || `Filter group ${groupIndex + 1}`}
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

        {group.conditions.length === 0 ? (
          <div className="rule-group__empty">No conditions yet — add one below.</div>
        ) : (
          group.conditions.map((cond, ci) => (
            <RuleRow
              key={cond.id}
              condition={cond}
              fields={fields}
              isFirst={ci === 0}
              onUpdate={updated => onUpdate({
                ...group,
                conditions: group.conditions.map((c, i) => i === ci ? updated : c),
              })}
              onRemove={() => onUpdate({ ...group, conditions: group.conditions.filter((_, i) => i !== ci) })}
            />
          ))
        )}

        <button className="rule-group__add-condition" onClick={addCondition} type="button">
          <Icon name="plus" size={11} /> Add condition
        </button>
      </div>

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

// ─── Cashflow chart (inline SVG) — Fix 3 ─────────────────────────
const CashflowChart = ({ data }) => {
  if (!data?.length) return null;
  const W = 340, H = 150, padL = 30, padR = 8, padT = 8, padB = 42;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const max = Math.max(...data.map(d => d.cf));
  const total = data.reduce((a, b) => a + b.cf, 0);
  const slotW = innerW / data.length;
  const barW  = slotW * 0.8;
  const gap   = slotW * 0.2;

  // Cumulative line
  let cum = 0;
  const cumPts = data.map((d, i) => {
    cum += d.cf;
    const x = padL + i * slotW + barW / 2;
    const y = padT + innerH - (cum / total) * innerH;
    return [x, y];
  });
  const path = cumPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

  const ticks = [0, max / 2, max];

  // X-axis labelling: show every month label, rotated -35 degrees
  const targetCount = Math.min(8, data.length);
  const stride = Math.max(1, Math.floor(data.length / targetCount));
  const labelIdxs = new Set([0, data.length - 1]);
  for (let i = 0; i < data.length; i += stride) labelIdxs.add(i);

  // year boundary verticals
  const yearStartIdxs = data.map((d, i) => (i === 0 || data[i - 1].yearShort !== d.yearShort) ? i : -1).filter(i => i >= 0);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="cf-chart" role="img" aria-label="Due cashflow chart">
      {/* gridlines */}
      {ticks.map((t, i) => {
        const y = padT + innerH - (t / max) * innerH;
        return <line key={i} x1={padL} x2={W - padR} y1={y} y2={y} stroke="var(--ink-200)" strokeDasharray={i === 0 ? '' : '2 3'} strokeWidth="1" />;
      })}
      {/* y labels */}
      {ticks.map((t, i) => {
        const y = padT + innerH - (t / max) * innerH;
        return <text key={i} x={padL - 4} y={y + 3} textAnchor="end" fontSize="8" fill="var(--ink-400)" fontFamily="var(--font-mono)">{t.toFixed(0)}</text>;
      })}
      {/* year boundary verticals */}
      {yearStartIdxs.filter(i => i > 0).map(i => {
        const x = padL + i * slotW;
        return <line key={`y${i}`} x1={x} x2={x} y1={padT} y2={padT + innerH} stroke="var(--ink-300)" strokeDasharray="2 2" strokeWidth="0.7" opacity="0.6" />;
      })}
      {/* bars */}
      {data.map((d, i) => {
        const x = padL + i * slotW + gap / 2;
        const h = (d.cf / max) * innerH;
        const y = padT + innerH - h;
        return <rect key={i} x={x} y={y} width={barW} height={h} fill="var(--amber-400)" opacity="0.78" rx="1.5">
          <title>{`${d.monthLabel} '${d.yearShort} · KES ${d.cf.toFixed(1)}M`}</title>
        </rect>;
      })}
      {/* cumulative line */}
      <path d={path} fill="none" stroke="var(--ink-700)" strokeWidth="1.4" />
      {/* x labels: month + year on every labelled index, rotated -35deg */}
      {data.map((d, i) => {
        if (!labelIdxs.has(i)) return null;
        const x = padL + i * slotW + barW / 2;
        const y = padT + innerH + 8;
        const label = `${d.monthLabel} '${d.yearShort}`;
        return (
          <text
            key={i}
            x={x}
            y={y}
            textAnchor="end"
            fontSize="8"
            fill="var(--ink-500)"
            fontFamily="var(--font-mono)"
            transform={`rotate(-35, ${x}, ${y})`}
          >{label}</text>
        );
      })}
    </svg>
  );
};

// ─── Optimizer suggestion panel (drawer) — Fix 6 ─────────────────
const OptimizerDrawer = ({ open, onClose, onApply, currentObjective }) => {
  const [objective, setObjective] = useState(currentObjective || 'min_ecl');
  const objVar = OBJECTIVES.find(o => o.id === objective)?.var;

  // Constraints: only those whose variable is NOT the objective
  const availableConstraints = CONSTRAINT_CATALOG.filter(c => c.var !== objVar);
  const [constraintVals, setConstraintVals] = useState(() => {
    const init = {};
    CONSTRAINT_CATALOG.forEach(c => init[c.id] = c.default);
    return init;
  });

  const [running, setRunning] = useState(false);
  const [hasRun, setHasRun]   = useState(false);
  const [topCollapsed, setTopCollapsed] = useState(false);
  const candidates = DATA.partB.optimizerCandidates;

  useEffect(() => { setObjective(currentObjective || 'min_ecl'); }, [currentObjective, open]);

  const run = () => {
    setRunning(true); setHasRun(false);
    setTimeout(() => {
      setRunning(false);
      setHasRun(true);
      setTopCollapsed(true);
    }, 1100);
  };

  if (!open) return null;
  const objLabel = OBJECTIVES.find(o => o.id === objective)?.label;

  return (
    <div className="opt-drawer">
      <div className="opt-drawer__head">
        <div>
          <div className="opt-drawer__eyebrow">Pool optimiser · suggestions</div>
          <div className="opt-drawer__title">Generate candidate filters from an objective</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="opt-drawer__close"
            onClick={() => setTopCollapsed(c => !c)}
            title={topCollapsed ? 'Expand' : 'Collapse'}
            style={{ fontSize: 14 }}
          >
            {topCollapsed ? '▾' : '▴'}
          </button>
          <button className="opt-drawer__close" onClick={onClose}><Icon name="x" size={14} /></button>
        </div>
      </div>

      {topCollapsed ? (
        <div className="opt-drawer__summary">
          <span className="opt-drawer__summary-text">
            Objective: <b>{objLabel}</b> · {availableConstraints.length} constraints set
          </span>
          <button className="opt-drawer__expand" onClick={() => setTopCollapsed(false)}>Expand ▾</button>
        </div>
      ) : (
        <div className="opt-drawer__body">
          <div className="opt-drawer__col">
            <div className="opt-drawer__section-title">Objective function</div>
            <div className="opt-drawer__hint">Pick one. Variable used here is excluded from constraints.</div>
            <div className="obj-list">
              {OBJECTIVES.map(o => (
                <label key={o.id} className={`obj-option ${objective === o.id ? 'obj-option--selected' : ''}`}>
                  <input type="radio" name="wb-objective" value={o.id} checked={objective === o.id} onChange={() => setObjective(o.id)} />
                  <div>
                    <div className="obj-option__label">{o.label}</div>
                    <div className="obj-option__desc">{o.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="opt-drawer__col">
            <div className="opt-drawer__section-title">Constraints</div>
            <div className="opt-drawer__hint">
              <Icon name="info" size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Objective variable <span className="mono">{objVar}</span> is excluded from constraints.
            </div>
            <div className="constraints-list">
              {availableConstraints.map(c => (
                <div key={c.id} className="constraint-row">
                  <label>{c.label}</label>
                  <input
                    type="number"
                    min={c.min} max={c.max} step={c.step}
                    value={constraintVals[c.id]}
                    onChange={e => setConstraintVals(v => ({ ...v, [c.id]: +e.target.value }))}
                  />
                  <span className="constraint-row__unit">{c.unit}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="opt-drawer__run">
        <span className="opt-drawer__run-info">
          {hasRun ? `${candidates.length} candidates ranked by ${objLabel}` : 'Run to generate ranked candidate filter sets'}
        </span>
        <Button variant="primary" size="sm" icon="play" onClick={run} disabled={running}>
          {running ? <><span className="spinner" style={{ width: 12, height: 12, borderWidth: 2 }} /> Running…</> : 'Run optimiser'}
        </Button>
      </div>

      {hasRun && (
        <div className="cand-list" style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
          {candidates.map(c => (
            <div key={c.id} className="cand-row">
              <div className="cand-row__rank">#{c.rank}</div>
              <div className="cand-row__main">
                <div className="cand-row__title">{c.label}</div>
                <div className="cand-row__filters">{c.filterSummary}</div>
                <div className="cand-row__metrics">
                  <span><b>{c.pool.loans.toLocaleString()}</b> loans</span>
                  <span>ECL <b>{c.pool.eclRate}%</b></span>
                  <span>WA tenure <b>{c.pool.waRemainingTenure}mo</b></span>
                  <span>WA int <b>{c.pool.waInterestRate}%</b></span>
                </div>
              </div>
              <Button variant="primary" size="sm" icon="check" onClick={() => onApply(c)}>Use these filters</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ─── Right rail · pool snapshot (portfolio + pool side by side) — Fix 1, 2, 4 ──
const SNAP_METRICS = [
  { key: 'loans',             label: 'Loans',           fmt: v => v.toLocaleString(),                      dir: null,     unit: '' },
  { key: 'outstanding',       label: 'Outstanding',     fmt: v => v.toLocaleString(undefined, { maximumFractionDigits: 0 }), dir: null, unit: 'M' },
  { key: 'par30',             label: 'PAR30',           fmt: v => v.toFixed(1),                            dir: 'lower',  unit: '%' },
  { key: 'par90',             label: 'PAR90',           fmt: v => v.toFixed(1),                            dir: 'lower',  unit: '%' },
  { key: 'waInterestRate',    label: 'WA int rate',     fmt: v => v.toFixed(1),                            dir: 'higher', unit: '%' },
  { key: 'waRemainingTenure', label: 'WA rem. tenure',  fmt: v => v.toFixed(1),                            dir: 'higher', unit: 'mo' },
  { key: 'eclRate',           label: 'ECL rate',        fmt: v => (v == null ? '—' : v.toFixed(2)),        dir: 'lower',  unit: '%' },
];

const PoolSnapshot = ({ pool, groups, metricsState, lastComputedAt, onRecompute, onFinalize, isFinalized, expanded, onToggleExpand, onGenerateNote }) => {
  const cashflow = useMemo(() => buildCashflow(pool), [pool.outstanding, pool.waRemainingTenure]);
  const total = cashflow.reduce((a, b) => a + b.cf, 0);

  // Fix 4: composition section state
  const [compOpen, setCompOpen] = useState(false);
  const [compTab, setCompTab]   = useState('composition');

  return (
    <aside className="pool-snapshot">
      <div className="pool-snapshot__head">
        <div>
          <div className="pool-snapshot__eyebrow">Live pool</div>
          <div className="pool-snapshot__title">Snapshot vs portfolio</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="pool-snapshot__head-meta">
            {metricsState === 'stale' && <span className="snap-stale-pill"><Icon name="alert" size={10} /> Stale — recompute</span>}
            {metricsState === 'computing' && <span className="snap-stale-pill snap-stale-pill--info"><span className="spinner" style={{ width: 9, height: 9, borderWidth: 1.5, marginRight: 3 }} /> Computing…</span>}
            {metricsState === 'done' && lastComputedAt && (
              <span className="snap-fresh-pill"><Icon name="check" size={10} /> Computed {lastComputedAt}</span>
            )}
          </div>
          <button className="snap-expand-btn" onClick={onToggleExpand} title={expanded ? 'Collapse panel' : 'Expand panel'}>
            {expanded ? '»' : '«'}
          </button>
        </div>
      </div>

      {/* Fix 1: snap-table with all 4 columns clearly visible */}
      <table className="snap-table">
        <thead>
          <tr>
            <th style={{ textAlign: 'left' }}></th>
            <th className="snap-table__col-portfolio" style={{ textAlign: 'right' }}>Portfolio</th>
            <th className="snap-table__col-pool" style={{ textAlign: 'right', color: 'var(--amber-700)', fontWeight: 700 }}>Pool</th>
            <th className="snap-table__col-delta" style={{ textAlign: 'right' }}>Δ</th>
          </tr>
        </thead>
        <tbody>
          {SNAP_METRICS.map(m => {
            const pv = pool[m.key];
            const bv = PORTFOLIO[m.key];
            let toneCls = '';
            let diff = null;
            if (pv != null && bv != null && pv !== bv) {
              diff = pv - bv;
              if (m.dir) {
                const better = m.dir === 'lower' ? pv < bv : pv > bv;
                toneCls = better ? 'snap-tone--good' : 'snap-tone--bad';
              }
            }
            return (
              <tr key={m.key}>
                <th scope="row">{m.label}{m.unit && <span className="snap-table__unit"> ({m.unit})</span>}</th>
                <td className="snap-table__col-portfolio">{m.fmt(bv)}</td>
                <td className={`snap-table__col-pool ${toneCls}`}>{pv == null ? '—' : m.fmt(pv)}</td>
                <td className={`snap-table__col-delta ${toneCls}`}>
                  {diff == null || diff === 0 ? '—' : `${diff > 0 ? '+' : ''}${m.fmt(Math.abs(diff)).replace('-', '')}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Fix 2: prominent Recompute CTA with hint and stale border */}
      <div className={`snap-actions${metricsState === 'stale' ? ' snap-actions--stale' : ''}`}>
        <div className="snap-actions__hint">
          Recomputes loans, outstanding, PAR30/90, WA rates, and ECL for the current filter set.
        </div>
        <Button
          variant="primary" size="sm"
          icon={metricsState === 'computing' ? null : 'refresh'}
          disabled={metricsState === 'computing'}
          onClick={onRecompute}
          full
        >
          {metricsState === 'computing'
            ? <><span className="spinner" style={{ marginRight: 6 }} /> Recomputing all metrics…</>
            : 'Recompute pool metrics'}
        </Button>
      </div>

      <div className="cf-block">
        <div className="cf-block__head">
          <div>
            <div className="cf-block__title">Due cashflow</div>
            <div className="cf-block__sub">Monthly P+I · cumulative line</div>
          </div>
          <div className="cf-block__total">
            <div className="cf-block__total-label">Total</div>
            <div className="cf-block__total-val">KES {total.toFixed(0)}M</div>
          </div>
        </div>
        <CashflowChart data={cashflow} />
      </div>

      <div className="snap-finalize">
        {isFinalized ? (
          <>
            <Button variant="success" size="sm" icon="check-circle" onClick={onFinalize} full>
              Pool finalised · sent to Structuring
            </Button>
            <Button variant="outline" size="sm" icon="sparkles" onClick={onGenerateNote} full>
              Generate pool note
            </Button>
            <div className="snap-finalize__hint">
              Pool note can be published to originator and investor once generated.
            </div>
          </>
        ) : (
          <>
            <Button
              variant="primary" size="sm"
              icon="check-circle"
              onClick={onFinalize}
              disabled={metricsState !== 'done'}
              full
            >
              Finalise pool & send to Structuring
            </Button>
            <div className="snap-finalize__hint">
              {metricsState === 'done'
                ? 'Locks the active draft as the final pool for Part C (Structuring).'
                : 'Recompute metrics first to unlock finalisation.'}
            </div>
          </>
        )}
      </div>

      {/* Fix 4: Composition & Excluded moved into right rail, below finalize */}
      <div className="snap-composition">
        <button
          className="snap-composition__toggle"
          onClick={() => setCompOpen(o => !o)}
          aria-expanded={compOpen}
        >
          <span>Pool composition &amp; excluded</span>
          <span style={{ fontSize: 14, lineHeight: 1 }}>{compOpen ? '▴' : '▾'}</span>
        </button>
        {compOpen && (
          <div>
            <div className="snap-comp-tabs">
              <button
                className={`snap-comp-tab${compTab === 'composition' ? ' is-active' : ''}`}
                onClick={() => setCompTab('composition')}
              >Composition</button>
              <button
                className={`snap-comp-tab${compTab === 'excluded' ? ' is-active' : ''}`}
                onClick={() => setCompTab('excluded')}
              >Excluded ({(PORTFOLIO.loans - pool.loans).toLocaleString()})</button>
            </div>
            {compTab === 'composition' && <CompositionPanel pool={pool} />}
            {compTab === 'excluded'    && <ExcludedPanel pool={pool} groups={groups} />}
          </div>
        )}
      </div>
    </aside>
  );
};

// ─── ECL lock chip (compact) ─────────────────────────────────────
const EclChip = () => {
  const ecl = DATA.partB.eclDefinition;
  return (
    <div className="ecl-chip">
      <Icon name="lock" size={11} />
      <span className="ecl-chip__label">ECL definition locked</span>
      <span className="ecl-chip__sep">·</span>
      <span className="ecl-chip__pill">{ecl.dpdMode}</span>
      <span className="ecl-chip__pill">{ecl.defaultThreshold}</span>
      <span className="ecl-chip__pill">{ecl.horizon}</span>
      <span className="ecl-chip__src">{ecl.lockedAt}</span>
    </div>
  );
};

// ─── Composition / Excluded mini-views ──────────────────────────
const CompositionPanel = ({ pool }) => {
  const [dimIdx, setDimIdx] = useState(0);
  const factor = PORTFOLIO.loans > 0 ? pool.loans / PORTFOLIO.loans : 1;
  const dims = DATA.partB.composition.dimensions;
  const dim = dims[dimIdx];
  const maxPct = Math.max(...dim.portfolio.map(r => r.pct));

  return (
    <div className="comp-panel">
      <div className="comp-panel__tabs">
        {dims.map((d, i) => (
          <button key={d.id} className={`comp-panel__tab ${i === dimIdx ? 'is-active' : ''}`} onClick={() => setDimIdx(i)}>
            {d.label}
          </button>
        ))}
      </div>
      <table className="comp-table">
        <thead>
          <tr>
            <th>{dim.label}</th>
            <th>Portfolio</th>
            <th>Pool</th>
            <th>Share</th>
          </tr>
        </thead>
        <tbody>
          {dim.portfolio.map((row, i) => {
            const poolLoans = Math.round(row.loans * factor);
            return (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td className="mono right">{row.loans.toLocaleString()}</td>
                <td className="mono right">{poolLoans.toLocaleString()}</td>
                <td>
                  <div className="comp-bar">
                    <div className="comp-bar__bg">
                      <div className="comp-bar__fill" style={{ width: `${(row.pct / maxPct) * 100}%` }} />
                    </div>
                    <span className="comp-bar__pct">{row.pct}%</span>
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

const ExcludedPanel = ({ pool, groups }) => {
  const excludedCount = PORTFOLIO.loans - pool.loans;
  const excludedPct   = +((excludedCount / PORTFOLIO.loans) * 100).toFixed(1);
  const excludedOut   = +(PORTFOLIO.outstanding - pool.outstanding).toFixed(1);

  // Attribute exclusions to named groups
  const breakdown = (() => {
    if (excludedCount <= 0 || !groups || groups.length === 0) return [];
    const totalWeight = groups.reduce((s, g) => s + Math.max(g.conditions.filter(c => c.value !== '' && c.value != null).length, 1), 0);
    return groups.map((g, i) => {
      const w = Math.max(g.conditions.filter(c => c.value !== '' && c.value != null).length, 1);
      return {
        code:   g.code  || `GRP-${String(i + 1).padStart(2, '0')}`,
        reason: g.name  || `Filter group ${i + 1}`,
        loans:  Math.round(excludedCount * (w / totalWeight)),
      };
    }).filter(r => r.loans > 0);
  })();

  if (excludedCount <= 0) {
    return <div className="empty">No loans excluded — all {PORTFOLIO.loans.toLocaleString()} loans pass current filters.</div>;
  }
  return (
    <div>
      <div className="excl-strip">
        <div><div className="excl-strip__lbl">Excluded loans</div><div className="excl-strip__val">{excludedCount.toLocaleString()}</div><div className="excl-strip__sub">{excludedPct}% of portfolio</div></div>
        <div><div className="excl-strip__lbl">Excluded outstanding</div><div className="excl-strip__val">KES {excludedOut}M</div></div>
      </div>
      <table className="excluded-table">
        <thead><tr><th>Code</th><th>Filter group</th><th className="right">Loans</th><th className="right">%</th></tr></thead>
        <tbody>
          {breakdown.map((r, i) => (
            <tr key={i}>
              <td><span className="excluded-table__code">{r.code}</span></td>
              <td><span className="excluded-table__reason">{r.reason}</span></td>
              <td className="right mono">{r.loans.toLocaleString()}</td>
              <td className="right mono">{((r.loans / excludedCount) * 100).toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

// ─── Pool Note Modal ─────────────────────────────────────────────
const PoolNoteModal = ({ pool, draft, onClose }) => {
  const [genState, setGenState] = useState('idle'); // idle | generating | done
  const [publishState, setPublishState] = useState({ originator: null, investor: null });

  const ruleConditions = draft.groups.flatMap(g =>
    g.conditions.filter(c => c.value !== '' && c.value != null)
  );
  const excluded     = PORTFOLIO.loans - pool.loans;
  const excludedPct  = +((excluded / PORTFOLIO.loans) * 100).toFixed(1);
  const factor       = PORTFOLIO.loans > 0 ? pool.loans / PORTFOLIO.loans : 1;
  const cf           = useMemo(() => buildCashflow(pool), [pool.outstanding, pool.waRemainingTenure]);
  const totalCf      = cf.reduce((a, b) => a + b.cf, 0);
  const peakMonth    = cf.reduce((best, d) => d.cf > best.cf ? d : best, cf[0]);
  const eclDelta     = pool.eclRate != null ? +(pool.eclRate - PORTFOLIO.eclRate).toFixed(2) : null;
  const par30Delta   = +(pool.par30 - PORTFOLIO.par30).toFixed(1);

  const generate = () => { setGenState('generating'); setTimeout(() => setGenState('done'), 2000); };
  const publish  = (aud) => {
    setPublishState(s => ({ ...s, [aud]: 'sending' }));
    setTimeout(() => setPublishState(s => ({ ...s, [aud]: 'sent' })), 1200);
  };

  return (
    <div className="pool-note-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="pool-note-modal">

        {/* ── Header ── */}
        <div className="pool-note-header">
          <div>
            <div className="pool-note-eyebrow">
              Pool note · AI-generated draft
              <span className="pool-note-watermark">DRAFT</span>
            </div>
            <div className="pool-note-title">{draft.name}</div>
          </div>
          <button className="opt-drawer__close" onClick={onClose}><Icon name="x" size={14} /></button>
        </div>

        {/* ── Idle ── */}
        {genState === 'idle' && (
          <div className="pool-note-idle">
            <div className="pool-note-idle-icon"><Icon name="sparkles" size={28} /></div>
            <div className="pool-note-idle-title">Generate pool note</div>
            <div className="pool-note-idle-sub">
              AI will summarise the finalised pool: filter rules applied, key metrics vs full portfolio,
              composition breakdown, excluded loans, repayment schedule, and credit quality.
            </div>
            <Button variant="primary" size="sm" icon="sparkles" onClick={generate}>Generate with AI</Button>
          </div>
        )}

        {/* ── Generating ── */}
        {genState === 'generating' && (
          <div className="pool-note-idle">
            <span className="spinner" style={{ width: 28, height: 28, borderWidth: 3 }} />
            <div className="pool-note-idle-title" style={{ marginTop: 16 }}>Generating pool note…</div>
            <div className="pool-note-idle-sub">
              Summarising {pool.loans.toLocaleString()} loans · {ruleConditions.length} filter rule{ruleConditions.length !== 1 ? 's' : ''} · {cf.length}-month cashflow
            </div>
          </div>
        )}

        {/* ── Content ── */}
        {genState === 'done' && (
          <>
            <div className="pool-note-body">

              {/* 1. Pool summary */}
              <section className="pool-note-section">
                <h2 className="pool-note-section-title">1. Pool summary</h2>
                <p className="pool-note-prose">
                  The finalised pool comprises <strong>{pool.loans.toLocaleString()} loans</strong> with
                  total outstanding of <strong>KES {pool.outstanding.toLocaleString()}M</strong>,
                  representing {(100 - excludedPct).toFixed(1)}% of the full portfolio by loan count.
                  The pool was constructed using {ruleConditions.length} filter condition{ruleConditions.length !== 1 ? 's' : ''} across {draft.groups.length} rule group{draft.groups.length !== 1 ? 's' : ''}.
                </p>
                <table className="pool-note-table">
                  <thead><tr><th>Metric</th><th>Full portfolio</th><th>Finalised pool</th><th>Δ</th></tr></thead>
                  <tbody>
                    {SNAP_METRICS.map(m => {
                      const pv = pool[m.key]; const bv = PORTFOLIO[m.key];
                      const diff = pv != null && bv != null ? pv - bv : null;
                      const better = diff != null && m.dir ? (m.dir === 'lower' ? diff < 0 : diff > 0) : null;
                      const fmtDiff = diff == null || diff === 0 ? '—'
                        : `${diff > 0 ? '+' : ''}${Math.abs(diff) < 1 ? diff.toFixed(2) : diff.toFixed(1)}`;
                      return (
                        <tr key={m.key}>
                          <td>{m.label}{m.unit ? ` (${m.unit})` : ''}</td>
                          <td className="mono">{m.fmt(bv)}</td>
                          <td className={`mono ${better === true ? 'good' : better === false ? 'bad' : ''}`}>{pv == null ? '—' : m.fmt(pv)}</td>
                          <td className={`mono ${better === true ? 'good' : better === false ? 'bad' : ''}`}>{fmtDiff}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>

              {/* 2. Filter rules */}
              <section className="pool-note-section">
                <h2 className="pool-note-section-title">2. Filter rules applied</h2>
                <p className="pool-note-prose">
                  {ruleConditions.length > 0
                    ? `The pool applies ${ruleConditions.length} eligibility condition${ruleConditions.length !== 1 ? 's' : ''} across ${draft.groups.length} filter group${draft.groups.length !== 1 ? 's' : ''}. Each condition uses its own AND / OR connector. Loans failing any condition are excluded and recorded in the excluded loan schedule.`
                    : 'No filter conditions are applied. All loans in the active book are included in this pool.'}
                </p>
                {ruleConditions.length > 0 && (
                  <table className="pool-note-table">
                    <thead><tr><th>#</th><th>Field</th><th>Operator</th><th>Value</th></tr></thead>
                    <tbody>
                      {draft.groups.flatMap((g, gi) =>
                        g.conditions.filter(c => c.value !== '' && c.value != null).map((c, ci) => {
                          const field = FIELDS.find(f => f.id === c.field);
                          const allOps = [...OPERATORS.numeric, ...OPERATORS.categorical];
                          const opLabel = allOps.find(o => o.id === c.op)?.label || c.op;
                          const val = Array.isArray(c.value) ? c.value.join(', ') : String(c.value);
                          return (
                            <tr key={`${gi}-${ci}`}>
                              <td className="mono">{gi + 1}.{ci + 1}</td>
                              <td>{field?.label || c.field}</td>
                              <td className="mono">{opLabel}</td>
                              <td className="mono">{val}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                )}
              </section>

              {/* 3. Pool composition */}
              <section className="pool-note-section">
                <h2 className="pool-note-section-title">3. Pool composition</h2>
                <p className="pool-note-prose">
                  The pool's weighted-average interest rate is <strong>{pool.waInterestRate.toFixed(1)}%</strong> ({pool.waInterestRate > PORTFOLIO.waInterestRate ? '+' : ''}{(pool.waInterestRate - PORTFOLIO.waInterestRate).toFixed(1)} pp vs portfolio)
                  and weighted-average remaining tenure is <strong>{pool.waRemainingTenure.toFixed(1)} months</strong>.
                  Segment composition across key dimensions is shown below.
                </p>
                {DATA.partB.composition.dimensions.slice(0, 3).map(dim => (
                  <div key={dim.id} style={{ marginBottom: 14 }}>
                    <div className="pool-note-comp-label">{dim.label}</div>
                    <table className="pool-note-table pool-note-table--compact">
                      <thead><tr><th>Segment</th><th>Portfolio %</th><th>Pool % (est.)</th><th>Δ pp</th></tr></thead>
                      <tbody>
                        {dim.portfolio.map(row => {
                          const poolPct = +(row.pct * factor).toFixed(1);
                          const delta   = +(poolPct - row.pct).toFixed(1);
                          return (
                            <tr key={row.label}>
                              <td>{row.label}</td>
                              <td className="mono">{row.pct}%</td>
                              <td className="mono">{poolPct}%</td>
                              <td className="mono">{delta === 0 ? '—' : `${delta > 0 ? '+' : ''}${delta}`}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ))}
              </section>

              {/* 4. Excluded loans */}
              <section className="pool-note-section">
                <h2 className="pool-note-section-title">4. Excluded loans</h2>
                <p className="pool-note-prose">
                  {excluded <= 0
                    ? 'No loans are excluded — all loans in the active book pass the current filter conditions.'
                    : <><strong>{excluded.toLocaleString()} loans</strong> ({excludedPct}% of portfolio, KES {(PORTFOLIO.outstanding - pool.outstanding).toFixed(0)}M outstanding) are excluded by the applied filter conditions. Primary exclusion drivers are shown below.</>}
                </p>
                {excluded > 0 && (
                  <table className="pool-note-table">
                    <thead><tr><th>Exclusion reason</th><th>Loans</th><th>% of excluded</th></tr></thead>
                    <tbody>
                      {[['DPD threshold breach', 0.31], ['Product type restriction', 0.27],
                        ['Outstanding balance cap', 0.19], ['Region filter', 0.13], ['Other conditions', 0.10]
                      ].map(([reason, pct]) => (
                        <tr key={reason}>
                          <td>{reason}</td>
                          <td className="mono">{Math.round(excluded * pct).toLocaleString()}</td>
                          <td className="mono">{(pct * 100).toFixed(0)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              {/* 5. Repayment schedule & cashflow profile */}
              <section className="pool-note-section">
                <h2 className="pool-note-section-title">5. Repayment schedule &amp; cashflow profile</h2>
                <p className="pool-note-prose">
                  Total due cashflows (principal + interest) are projected at <strong>KES {totalCf.toFixed(0)}M</strong> over {cf.length} months.
                  Peak monthly repayment of <strong>KES {peakMonth.cf.toFixed(1)}M</strong> is expected in <strong>{peakMonth.monthLabel} '{peakMonth.yearShort}</strong>.
                </p>
                <table className="pool-note-table">
                  <thead><tr><th>Month</th><th>Due cashflow (KES M)</th><th>Cumulative (KES M)</th><th>% of total</th></tr></thead>
                  <tbody>
                    {(() => {
                      const stride = Math.max(1, Math.floor(cf.length / 10));
                      let cum = 0;
                      return cf.filter((_, i) => i % stride === 0 || i === cf.length - 1).map(d => {
                        cum = cf.slice(0, cf.indexOf(d) + 1).reduce((a, b) => a + b.cf, 0);
                        return (
                          <tr key={d.idx}>
                            <td className="mono">{d.monthLabel} '{d.yearShort}</td>
                            <td className="mono">{d.cf.toFixed(1)}</td>
                            <td className="mono">{cum.toFixed(0)}</td>
                            <td className="mono">{((cum / totalCf) * 100).toFixed(1)}%</td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </section>

              {/* 6. Credit quality */}
              <section className="pool-note-section">
                <h2 className="pool-note-section-title">6. Credit quality assessment</h2>
                <p className="pool-note-prose">
                  {pool.eclRate != null && eclDelta != null
                    ? <>The pool's ECL rate of <strong>{pool.eclRate.toFixed(2)}%</strong> is {eclDelta < 0 ? 'below' : 'above'} the full portfolio rate of {PORTFOLIO.eclRate.toFixed(2)}% by <strong>{Math.abs(eclDelta).toFixed(2)} pp</strong>. </>
                    : 'ECL rate pending recomputation. '}
                  PAR30 moves from {PORTFOLIO.par30.toFixed(1)}% to <strong>{pool.par30.toFixed(1)}%</strong> ({par30Delta > 0 ? '+' : ''}{par30Delta} pp)
                  and PAR90 from {PORTFOLIO.par90.toFixed(1)}% to <strong>{pool.par90.toFixed(1)}%</strong>.
                  Net spread (WA interest rate minus ECL rate) is <strong>{(pool.waInterestRate - (pool.eclRate ?? PORTFOLIO.eclRate)).toFixed(2)}%</strong>.
                </p>
                <div className="pool-note-ecl-lock">
                  <Icon name="lock" size={11} />
                  <span>ECL definition locked from M2-A8 · {DATA.partB.eclDefinition.dpdMode} · {DATA.partB.eclDefinition.defaultThreshold} · {DATA.partB.eclDefinition.horizon}</span>
                </div>
              </section>

            </div>

            {/* ── Sticky footer ── */}
            <div className="pool-note-footer">
              <div style={{ fontSize: 11, color: 'var(--ink-400)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <Icon name="sparkles" size={11} />
                AI-generated draft — review before publishing
              </div>
              <div className="pool-note-footer-actions">
                {['originator', 'investor'].map(aud => {
                  const st = publishState[aud];
                  return st === 'sent' ? (
                    <span key={aud} className="pool-note-sent-pill">
                      <Icon name="check" size={11} /> Sent to {aud.charAt(0).toUpperCase() + aud.slice(1)}
                    </span>
                  ) : (
                    <Button
                      key={aud}
                      variant={aud === 'investor' ? 'primary' : 'outline'}
                      size="sm"
                      disabled={st === 'sending'}
                      onClick={() => publish(aud)}
                    >
                      {st === 'sending'
                        ? <><span className="spinner" style={{ width: 11, height: 11, borderWidth: 1.5, marginRight: 6 }} />Sending…</>
                        : `Publish to ${aud.charAt(0).toUpperCase() + aud.slice(1)}`}
                    </Button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

// ─── Drafts model ────────────────────────────────────────────────
// makeEmptyGroup: used for new drafts and "Add group". No pre-populated conditions.
let _groupSeq = 1;
const makeEmptyGroup = (seq) => {
  const n = seq ?? _groupSeq++;
  return {
    id:            Date.now() + Math.random(),
    code:          `GRP-${String(n).padStart(2, '0')}`,
    name:          `Filter group ${n}`,
    conditions:    [],
    nextConnector: 'AND',
  };
};

const SEED_DRAFTS = [
  { id: 1, name: 'Draft A — New pool', groups: [], },
  { id: 2, name: 'Draft B — New pool', groups: [], },
];

// ─── Workbench ───────────────────────────────────────────────────
const WB_STORAGE_KEY = 'kc_pool_workbench_drafts';

const PoolWorkbench = () => {
  // Load persisted drafts on first render; fall back to seeds.
  const initialState = (() => {
    try {
      const raw = localStorage.getItem(WB_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.drafts?.length) return parsed;
      }
    } catch {}
    return { drafts: SEED_DRAFTS, activeId: SEED_DRAFTS[0].id, nextId: 3 };
  })();

  const [drafts, setDrafts]       = useState(initialState.drafts);
  const [activeId, setActiveId]   = useState(initialState.activeId);
  const [nextId, setNextId]       = useState(initialState.nextId);
  const [renamingId, setRenamingId] = useState(null);
  const [saveToast, setSaveToast] = useState(null);

  const saveDraftsToStorage = (showToast = false) => {
    try {
      localStorage.setItem(WB_STORAGE_KEY, JSON.stringify({ drafts, activeId, nextId }));
      if (showToast) {
        setSaveToast(`Draft saved · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
        setTimeout(() => setSaveToast(null), 2200);
      }
    } catch {}
  };

  // Auto-persist on any change (debounced)
  useEffect(() => {
    const t = setTimeout(() => {
      try { localStorage.setItem(WB_STORAGE_KEY, JSON.stringify({ drafts, activeId, nextId })); } catch {}
    }, 400);
    return () => clearTimeout(t);
  }, [drafts, activeId, nextId]);
  const [optOpen, setOptOpen]     = useState(false);
  const [knockoutsOpen, setKnockoutsOpen] = useState(false);
  const [objective, setObjective] = useState('min_ecl');
  const [rightTab, setRightTab]   = useState('snapshot'); // snapshot | compare
  const [railExpanded, setRailExpanded]     = useState(false);
  const [metricsState, setMetricsState]     = useState('stale'); // stale | computing | done
  const [lastComputedAt, setLastComputedAt] = useState(null);
  const [finalizedDraftId, setFinalizedDraftId] = useState(null);
  const [noteOpen, setNoteOpen]             = useState(false);

  const active = drafts.find(d => d.id === activeId) || drafts[0];
  const pool   = useMemo(() => simulatePool(active.groups), [active.groups]);

  useEffect(() => { setMetricsState('stale'); }, [active.groups, activeId]);

  const updateActive = (mut) => {
    setDrafts(ds => ds.map(d => d.id === activeId ? { ...d, ...mut(d) } : d));
  };
  const updateGroup = (idx, updated) => updateActive(d => ({ groups: d.groups.map((g, i) => i === idx ? updated : g) }));
  const removeGroup = (idx) => updateActive(d => ({ groups: d.groups.filter((_, i) => i !== idx) }));
  const addGroup = () => {
    const grpN = (active.groups.length + 1);
    updateActive(d => ({ groups: [...d.groups, makeEmptyGroup(grpN)] }));
  };

  const newDraft = () => {
    const id = nextId;
    const newOne = { id, name: `Draft ${String.fromCharCode(64 + id)} — New pool`, groups: [] };
    setDrafts(ds => [...ds, newOne]);
    setActiveId(id);
    setNextId(n => n + 1);
  };
  const duplicateDraft = (id) => {
    const src = drafts.find(d => d.id === id); if (!src) return;
    const nid = nextId;
    const copy = JSON.parse(JSON.stringify({ ...src, id: nid, name: `${src.name} (copy)` }));
    setDrafts(ds => [...ds, copy]);
    setActiveId(nid);
    setNextId(n => n + 1);
  };
  const archiveDraft = (id) => {
    setDrafts(ds => {
      const next = ds.filter(d => d.id !== id);
      if (next.length && id === activeId) setActiveId(next[0].id);
      return next.length ? next : ds; // never go to zero
    });
  };
  const renameDraft = (id, name) => setDrafts(ds => ds.map(d => d.id === id ? { ...d, name } : d));

  const applyCandidate = (cand) => {
    updateActive(() => ({
      groups: [{
        id:            Date.now(),
        code:          'GRP-01',
        name:          `Optimizer candidate ${cand.rank}`,
        nextConnector: 'AND',
        conditions:    cand.rules.map((r, i) => ({ id: Date.now() + i, connector: 'AND', ...r })),
      }],
    }));
    setOptOpen(false);
  };

  const applyKnockouts = (payload) => {
    const baseTime = Date.now();
    const newGroups = payload.selected.map((c, i) => ({
      id:            baseTime + i + Math.random(),
      code:          `KNK-${String((active.groups.length + i) + 1).padStart(2, '0')}`,
      name:          c.label.length > 60 ? c.label.slice(0, 60) + '…' : `Knockout: ${c.label}`,
      excludeGroup:  true,
      nextConnector: 'AND',
      conditions:    Object.entries(c.values).map(([field, value], ci) => ({
        id:        baseTime + i * 100 + ci,
        field,
        op:        '=',
        value,
        connector: 'AND',
      })),
    }));
    updateActive(d => ({ groups: [...d.groups, ...newGroups] }));
    setKnockoutsOpen(false);
  };

  const recomputeMetrics = () => {
    setMetricsState('computing');
    setTimeout(() => {
      setMetricsState('done');
      const now = new Date();
      const hh  = String(now.getHours()).padStart(2, '0');
      const mm  = String(now.getMinutes()).padStart(2, '0');
      setLastComputedAt(`${hh}:${mm}`);
    }, 1200);
  };

  const finalizePool = () => {
    setFinalizedDraftId(active.id);
    // In real app: navigate to Structuring with this pool id
  };

  return (
    <div className="workbench">
      {/* ─── Draft tabs (single workflow, drafts at top) ─── */}
      <div className="wb-drafts">
        <div className="wb-drafts__list">
          {drafts.map(d => (
            <div
              key={d.id}
              className={`wb-draft-tab ${d.id === activeId ? 'is-active' : ''}`}
              onClick={() => setActiveId(d.id)}
            >
              {renamingId === d.id ? (
                <input
                  className="wb-draft-tab__rename"
                  defaultValue={d.name}
                  autoFocus
                  onBlur={e => { renameDraft(d.id, e.target.value || d.name); setRenamingId(null); }}
                  onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setRenamingId(null); }}
                  onClick={e => e.stopPropagation()}
                />
              ) : (
                <span className="wb-draft-tab__name" onDoubleClick={() => setRenamingId(d.id)}>{d.name}</span>
              )}
              {d.id === activeId && (
                <span className="wb-draft-tab__actions" onClick={e => e.stopPropagation()}>
                  <button title="Rename" onClick={() => setRenamingId(d.id)}><Icon name="edit" size={11} /></button>
                  <button title="Duplicate" onClick={() => duplicateDraft(d.id)}><Icon name="copy" size={11} /></button>
                  {drafts.length > 1 && (
                    <button title="Archive" onClick={() => archiveDraft(d.id)}><Icon name="x" size={11} /></button>
                  )}
                </span>
              )}
            </div>
          ))}
          <button className="wb-draft-tab wb-draft-tab--add" onClick={newDraft}>
            <Icon name="plus" size={12} /> New draft
          </button>
        </div>
        <div className="wb-drafts__right">
          <button
            className={`wb-right-tab ${rightTab === 'compare' ? 'is-active' : ''}`}
            onClick={() => setRightTab(rightTab === 'compare' ? 'snapshot' : 'compare')}
          >
            <Icon name="compare" size={12} /> Compare drafts
          </button>
        </div>
      </div>

      <EclChip />

      {/* ─── Two-pane workspace ─── */}
      <div className={`wb-grid${railExpanded ? ' wb-grid--expanded' : ''}`}>
        <section className="wb-main">
          <div className="wb-main__head">
            <div className="wb-main__title">
              <Icon name="filter" size={13} style={{ marginRight: 6, verticalAlign: 'middle' }} />
              Filter rules
            </div>
            <div className="wb-main__head-actions">
              <Button variant={knockoutsOpen ? 'primary' : 'outline'} size="sm" icon="sparkles" onClick={() => setKnockoutsOpen(v => !v)}>
                {knockoutsOpen ? '✕ Hide knockouts' : 'Suggest Knockouts'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon="check"
                disabled={active.groups.length === 0}
                onClick={() => saveDraftsToStorage(true)}
                title={active.groups.length === 0 ? 'Add filter groups first' : 'Persist draft to local storage'}
              >
                Save draft
              </Button>
              {saveToast && (
                <span style={{ fontSize: 11, color: 'var(--good-700)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Icon name="check-circle" size={12} /> {saveToast}
                </span>
              )}
              <Button variant="ghost" size="sm" icon="trash" onClick={() => updateActive(() => ({ groups: [] }))}>
                Clear
              </Button>
            </div>
          </div>

          {knockoutsOpen && (
            <SuggestKnockoutsPanel
              open={knockoutsOpen}
              onClose={() => setKnockoutsOpen(false)}
              baselineLoans={1847}
              baselineEcl={4.8}
              contextSeed={`wb:${active.id}`}
              onApply={applyKnockouts}
              applyLabel="Append N knockouts to rules"
            />
          )}

          {active.groups.length === 0 ? (
            <div className="filter-empty-state">
              <div className="filter-empty-state__icon"><Icon name="filter" size={28} /></div>
              <div className="filter-empty-state__title">No filter groups yet</div>
              <div className="filter-empty-state__sub">
                Add a group to start narrowing the pool. Each group gets a code and name that appear in the exclusion report.
              </div>
              <Button variant="primary" size="sm" icon="plus" onClick={addGroup}>Add first filter group</Button>
            </div>
          ) : (
            active.groups.map((g, gi) => (
              <RuleGroup
                key={g.id}
                group={g}
                fields={FIELDS}
                groupIndex={gi}
                isOnly={active.groups.length === 1}
                isLast={gi === active.groups.length - 1}
                onUpdate={u => updateGroup(gi, u)}
                onRemove={() => removeGroup(gi)}
                onNextConnectorChange={v => updateGroup(gi, { ...g, nextConnector: v })}
              />
            ))
          )}

          <div className="wb-main__footer">
            {active.groups.length > 0 && <Button variant="outline" size="sm" icon="plus" onClick={addGroup}>Add group</Button>}
            <div className="wb-main__ecl">
              {metricsState === 'stale' && (
                <span className="wb-stale-hint">
                  <Icon name="alert" size={11} />
                  Metrics stale — recompute in snapshot →
                </span>
              )}
              {metricsState === 'done' && lastComputedAt && (
                <span className="wb-fresh-hint">
                  <Icon name="check" size={11} />
                  Metrics fresh · {lastComputedAt}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Right rail: snapshot OR cross-draft comparison */}
        {rightTab === 'compare' ? (
          <DraftCompare
            drafts={drafts}
            activeId={activeId}
            simulatePool={simulatePool}
            onSelect={id => { setActiveId(id); setRightTab('snapshot'); }}
            onFinalize={id => { setActiveId(id); setFinalizedDraftId(id); setRightTab('snapshot'); }}
            finalizedDraftId={finalizedDraftId}
            expanded={railExpanded}
            onToggleExpand={() => setRailExpanded(e => !e)}
          />
        ) : (
          <PoolSnapshot
            pool={pool}
            groups={active.groups}
            metricsState={metricsState}
            lastComputedAt={lastComputedAt}
            onRecompute={recomputeMetrics}
            onFinalize={finalizePool}
            isFinalized={finalizedDraftId === active.id}
            expanded={railExpanded}
            onToggleExpand={() => setRailExpanded(e => !e)}
            onGenerateNote={() => setNoteOpen(true)}
          />
        )}
      </div>

      {/* Pool Note modal */}
      {noteOpen && (
        <PoolNoteModal
          pool={pool}
          draft={active}
          onClose={() => setNoteOpen(false)}
        />
      )}

      {/* Optimizer drawer */}
      <OptimizerDrawer
        open={optOpen}
        onClose={() => setOptOpen(false)}
        onApply={applyCandidate}
        currentObjective={objective}
      />
    </div>
  );
};

// ─── Cross-draft comparison panel — Fix 5 ────────────────────────
const DraftCompare = ({ drafts, activeId, simulatePool, onSelect, onFinalize, finalizedDraftId, expanded, onToggleExpand }) => {
  const rows = [
    { key: 'loans',             label: 'Loans',           fmt: v => v.toLocaleString(),  dir: null },
    { key: 'outstanding',       label: 'Outstanding (M)', fmt: v => v.toFixed(0),         dir: null },
    { key: 'par30',             label: 'PAR30 %',         fmt: v => v.toFixed(1),         dir: 'lower' },
    { key: 'par90',             label: 'PAR90 %',         fmt: v => v.toFixed(1),         dir: 'lower' },
    { key: 'waInterestRate',    label: 'WA int %',        fmt: v => v.toFixed(1),         dir: 'higher' },
    { key: 'waRemainingTenure', label: 'WA tenure mo',    fmt: v => v.toFixed(1),         dir: 'higher' },
    { key: 'eclRate',           label: 'ECL %',           fmt: v => v.toFixed(2),         dir: 'lower' },
  ];

  // Fix 5: selectable drafts
  const [selectedIds, setSelectedIds] = useState(() => new Set(drafts.map(d => d.id)));

  const allCols = [
    { id: '__portfolio', name: 'Full Portfolio', pool: PORTFOLIO, pinned: true },
    ...drafts.map(d => ({ id: d.id, name: d.name, pool: simulatePool(d.groups), draft: d })),
  ];
  // Filter to only portfolio + selected drafts
  const cols = allCols.filter(c => c.pinned || selectedIds.has(c.id));

  const toggleDraft = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); } else { next.add(id); }
      return next;
    });
  };

  return (
    <aside className="pool-snapshot pool-snapshot--wide">
      <div className="pool-snapshot__head">
        <div>
          <div className="pool-snapshot__eyebrow">Draft comparison</div>
          <div className="pool-snapshot__title">Side-by-side · {drafts.length} drafts + portfolio</div>
        </div>
        <button className="snap-expand-btn" onClick={onToggleExpand} title={expanded ? 'Collapse panel' : 'Expand panel'}>
          {expanded ? '»' : '«'}
        </button>
      </div>

      {/* Fix 5: draft selection row */}
      <div className="compare-select-row">
        <span className="compare-select-row__label">Select drafts to compare:</span>
        {drafts.map(d => (
          <label key={d.id} className="compare-select-check">
            <input
              type="checkbox"
              checked={selectedIds.has(d.id)}
              onChange={() => toggleDraft(d.id)}
            />
            {d.name}
          </label>
        ))}
      </div>

      <div className="compare-scroll">
        <table className="compare-table">
          <thead>
            <tr>
              <th>Metric</th>
              {cols.map((c, i) => {
                const isActive    = c.id === activeId;
                const isFinalized = c.id === finalizedDraftId;
                return (
                  <th key={i} className={`${c.pinned ? 'pinned' : ''} ${isActive ? 'is-active' : ''} ${isFinalized ? 'is-finalized' : ''}`}>
                    <div className="compare-th__name">
                      {c.name}
                      {isActive && <span className="compare-th__chip">Active</span>}
                      {isFinalized && <span className="compare-th__chip compare-th__chip--final">Final pool</span>}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.key}>
                <td>{r.label}</td>
                {cols.map((c, ci) => {
                  const v = c.pool[r.key];
                  let cls = ci === 0 ? 'pinned' : '';
                  if (ci > 0 && r.dir && v !== PORTFOLIO[r.key]) {
                    const better = r.dir === 'lower' ? v < PORTFOLIO[r.key] : v > PORTFOLIO[r.key];
                    cls += ' ' + (better ? 'good' : 'bad');
                  }
                  return <td key={ci} className={cls}>{v == null ? '—' : r.fmt(v)}</td>;
                })}
              </tr>
            ))}
            {/* Action row */}
            <tr className="compare-actions-row">
              <td>Actions</td>
              {cols.map((c, ci) => {
                if (ci === 0) return <td key={ci} className="pinned compare-actions-row__base">Reference</td>;
                const isActive    = c.id === activeId;
                const isFinalized = c.id === finalizedDraftId;
                return (
                  <td key={ci} className="compare-actions-cell">
                    <div className="compare-actions">
                      {!isActive && (
                        <button className="compare-act compare-act--select" onClick={() => onSelect(c.id)}>
                          <Icon name="check" size={10} /> Select
                        </button>
                      )}
                      {isActive && !isFinalized && (
                        <span className="compare-act compare-act--current">Currently active</span>
                      )}
                      {isFinalized ? (
                        <span className="compare-act compare-act--final"><Icon name="lock" size={10} /> Finalised</span>
                      ) : (
                        <button className="compare-act compare-act--finalize" onClick={() => onFinalize(c.id)}>
                          ✓ Finalise this pool → Structuring
                        </button>
                      )}
                    </div>
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="compare-footnote">
        <Icon name="info" size={11} />
        <span>Select makes a draft active in the workbench. Finalise locks it as the pool sent to Part C (Structuring).</span>
      </div>
    </aside>
  );
};

window.PoolWorkbench = PoolWorkbench;
// Expose rule-builder primitives so other workbenches (e.g. Structuring's
// revolving replenishment + term loan floating charge) can reuse the same UI.
Object.assign(window, { RuleGroup, RuleRow, ConnectorToggle, RULE_OPERATORS: OPERATORS });
