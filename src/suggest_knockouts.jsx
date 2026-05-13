/* global React, Button, Tag, Icon */
// ============ Suggest Knockouts Panel ============
// Shared panel for pool construction (Pool Optimizer, Pool Workbench, Pool Review).
// Two tabs: Cohort knock-out (3-dim cross-product) and Cross-dim knock-out (2-dim).
// Workflow:
//   1. Analyst picks Objective (max pool size / min ECL) + Constraint
//   2. Click "Auto-select" → greedy: tick worst-ECL cohorts until constraint met
//   3. Analyst can tick/untick manually — running totals update live
//   4. "Apply N knockouts →" emits the selected exclusion set

const { useState, useMemo, useEffect } = React;

// ─── Shared portfolio dims (kept local — same shape as PORTFOLIO_DIMS) ───────
const KO_DIMS = {
  'Product Type':    ['Agricultural','MSME','Consumer','Solar / PAYG','Vehicle'],
  'Geography':       ['Nairobi','Central Kenya','Rift Valley','Western Kenya','Coast'],
  'Orig. Tenure':    ['≤ 12 months','13–24 months','25–36 months','37–60 months','> 60 months'],
  'Ticket Size':     ['< KES 50k','KES 50–200k','KES 200–500k','KES 500k–1M','> KES 1M'],
  'Borrower Seg.':   ['Micro','Small','Medium','Individual','Group / JLG'],
  'Repayment Freq.': ['Weekly','Monthly','Quarterly','Bullet'],
  'Loan Purpose':    ['Working capital','Asset purchase','Input finance','Education','Emergency'],
  'Channel':         ['Field officer','Branch walk-in','Digital app','Partner / DSA','Referral','Cooperative group'],
};

// ─── Hash ─────────────────────────────────────────────────────────────────────
function koHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

// ─── Rank dimensions by ECL spread (for top-3 / pairwise selection) ──────────
function rankDimsByEclSpread(dims, baselineEcl, seedStr) {
  return Object.keys(dims).map(dim => {
    const h = koHash(dim + ':' + seedStr);
    const spread = baselineEcl * (0.18 + (h % 70) / 100);
    return { dim, spread };
  }).sort((a, b) => b.spread - a.spread);
}

// ─── Build cohorts: top-3 cross-product, filtered by min/max % ───────────────
// (loans partition naturally — every loan lands in exactly one cell)
function buildKnockoutCohorts(dims, baselineEcl, baselineLoans, seedStr, minPct, maxPct, generation) {
  const ranked = rankDimsByEclSpread(dims, baselineEcl, seedStr + ':' + generation);
  if (ranked.length < 3) return [];

  const [d1, d2, d3] = [ranked[0].dim, ranked[1].dim, ranked[2].dim];
  const valsA = dims[d1] || [], valsB = dims[d2] || [], valsC = dims[d3] || [];

  const cohorts = [];
  let idx = 0;
  valsA.forEach(a => valsB.forEach(b => valsC.forEach(c => {
    const key = a + '|' + b + '|' + c;
    const h = koHash(key + ':' + seedStr + ':gen' + generation);
    const pctOfPop = parseFloat((0.3 + ((h % 10000) / 10000) * 5.5).toFixed(2));
    if (pctOfPop < minPct || pctOfPop > maxPct) return;
    const eclDelta = (((h >> 4) % 100) - 35) * baselineEcl * 0.025;
    const eclRate = parseFloat(Math.max(0.5, baselineEcl + eclDelta).toFixed(2));
    const loans = Math.max(5, Math.round(baselineLoans * pctOfPop / 100));
    cohorts.push({
      id: 'coh-' + (idx++),
      values: { [d1]: a, [d2]: b, [d3]: c },
      label: `${a} · ${b} · ${c}`,
      splitDims: [d1, d2, d3],
      loans,
      pctOfPop,
      eclRate,
    });
  })));
  return cohorts;
}

// ─── Build 2-dim cells: top-3 dims combined pairwise, all cells ──────────────
function buildKnockoutPairs(dims, baselineEcl, baselineLoans, seedStr) {
  const ranked = rankDimsByEclSpread(dims, baselineEcl, seedStr);
  const top = ranked.slice(0, 3).map(r => r.dim);
  const cells = [];
  let idx = 0;
  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const dA = top[i], dB = top[j];
      const valsA = dims[dA] || [], valsB = dims[dB] || [];
      valsA.forEach(a => valsB.forEach(b => {
        const key = dA + '|' + a + '|' + dB + '|' + b;
        const h = koHash(key + ':' + seedStr);
        const pctOfPop = parseFloat((1.5 + ((h % 10000) / 10000) * 11).toFixed(2));
        const eclDelta = (((h >> 4) % 100) - 35) * baselineEcl * 0.022;
        const eclRate = parseFloat(Math.max(0.5, baselineEcl + eclDelta).toFixed(2));
        const loans = Math.max(10, Math.round(baselineLoans * pctOfPop / 100));
        cells.push({
          id: 'pair-' + (idx++),
          values: { [dA]: a, [dB]: b },
          label: `${dA} = ${a}  ×  ${dB} = ${b}`,
          splitDims: [dA, dB],
          loans,
          pctOfPop,
          eclRate,
        });
      }));
    }
  }
  return cells;
}

// ─── Greedy auto-selector ────────────────────────────────────────────────────
// Sort by ECL rate desc; tick worst-first until objective+constraint satisfied.
function greedyAutoSelect(items, baselineEcl, baselineLoans, objective, constraint) {
  const sorted = [...items].sort((a, b) => b.eclRate - a.eclRate);
  const selectedIds = new Set();
  let cumLoansRemoved = 0;
  let cumEclWeightRemoved = 0; // sum of loans_i * ecl_i for removed cohorts

  const currentPoolMetrics = () => {
    const remainingLoans = Math.max(1, baselineLoans - cumLoansRemoved);
    const totalEclWeight = baselineEcl * baselineLoans - cumEclWeightRemoved;
    const blendedEcl = totalEclWeight / remainingLoans;
    return { remainingLoans, blendedEcl };
  };

  for (const item of sorted) {
    const before = currentPoolMetrics();
    // Decide whether removing this item satisfies / progresses the objective
    if (objective === 'max_size') {
      // Constraint: ECL ≤ target. Only remove items if current ECL > target.
      if (before.blendedEcl <= constraint) break; // done
      // Tentatively remove
      selectedIds.add(item.id);
      cumLoansRemoved += item.loans;
      cumEclWeightRemoved += item.loans * item.eclRate;
    } else {
      // min_ecl: keep removing worst-ECL cohorts while pool size ≥ constraint
      const after = before.remainingLoans - item.loans;
      if (after < constraint) break; // can't remove without violating pool size
      selectedIds.add(item.id);
      cumLoansRemoved += item.loans;
      cumEclWeightRemoved += item.loans * item.eclRate;
    }
  }
  return selectedIds;
}

// ─── Running totals ──────────────────────────────────────────────────────────
function computeTotals(items, selectedIds, baselineEcl, baselineLoans) {
  let removedLoans = 0;
  let removedEclWeight = 0;
  items.forEach(it => {
    if (selectedIds.has(it.id)) {
      removedLoans += it.loans;
      removedEclWeight += it.loans * it.eclRate;
    }
  });
  const remainingLoans = Math.max(0, baselineLoans - removedLoans);
  const totalEclWeight = baselineEcl * baselineLoans - removedEclWeight;
  const blendedEcl = remainingLoans > 0 ? totalEclWeight / remainingLoans : 0;
  return {
    removedLoans,
    remainingLoans,
    pctRemoved: (removedLoans / baselineLoans) * 100,
    blendedEcl,
    selectedCount: selectedIds.size,
  };
}

// ─── Sortable header cell ─────────────────────────────────────────────────────
const SortHdr = ({ col, label, sortBy, sortDir, onSort, align = 'left' }) => (
  <th style={{ textAlign: align, cursor: 'pointer' }} onClick={() => onSort(col)}>
    {label}{sortBy === col ? (sortDir === 'asc' ? ' ▲' : ' ▼') : ''}
  </th>
);

// ─── Main panel ───────────────────────────────────────────────────────────────
const SuggestKnockoutsPanel = ({
  open,
  onClose,
  // Optional: override the default 8 KO_DIMS
  dims = KO_DIMS,
  baselineLoans = 1847,
  baselineEcl   = 4.8,
  contextSeed   = 'pool',
  onApply,                  // ({ selected, mode, objective, constraint }) => void
  applyLabel    = 'Apply N knockouts',
  // When true, used in Pool Review mode — Apply tags loans as swap candidates
  reviewMode    = false,
}) => {
  const [activeTab,  setActiveTab]  = useState('cohort');
  const [objective,  setObjective]  = useState('max_size'); // 'max_size' | 'min_ecl'
  const [constraint, setConstraint] = useState(null);       // dynamic default
  // Pending (user-editable) vs applied (drives generation)
  const [pendingMinPct, setPendingMinPct] = useState(1);
  const [pendingMaxPct, setPendingMaxPct] = useState(5);
  const [appliedMinPct, setAppliedMinPct] = useState(1);
  const [appliedMaxPct, setAppliedMaxPct] = useState(5);
  const [generation, setGeneration] = useState(1);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [autoSelectedIds, setAutoSelectedIds] = useState(new Set());
  const [sortBy,     setSortBy]     = useState('eclRate');
  const [sortDir,    setSortDir]    = useState('desc');

  // Defaults for constraint when objective changes
  useEffect(() => {
    if (objective === 'max_size') setConstraint(15);     // ECL ≤ 15%
    else                          setConstraint(Math.round(baselineLoans * 0.7)); // pool ≥ 70%
  }, [objective, baselineLoans]);

  // Build items per active tab
  const cohorts = useMemo(() =>
    buildKnockoutCohorts(dims, baselineEcl, baselineLoans, contextSeed, appliedMinPct, appliedMaxPct, generation),
    [dims, baselineEcl, baselineLoans, contextSeed, appliedMinPct, appliedMaxPct, generation]);

  const pairs = useMemo(() =>
    buildKnockoutPairs(dims, baselineEcl, baselineLoans, contextSeed),
    [dims, baselineEcl, baselineLoans, contextSeed]);

  const items = activeTab === 'cohort' ? cohorts : pairs;

  // Sort
  const sortedItems = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...items].sort((a, b) => {
      if (sortBy === 'label')   return dir * a.label.localeCompare(b.label);
      if (sortBy === 'loans')   return dir * (a.loans - b.loans);
      if (sortBy === 'pctOfPop') return dir * (a.pctOfPop - b.pctOfPop);
      return dir * (a.eclRate - b.eclRate);
    });
  }, [items, sortBy, sortDir]);

  const toggleSort = (col) => {
    if (sortBy === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortBy(col); setSortDir('desc'); }
  };

  const totals = useMemo(() =>
    computeTotals(items, selectedIds, baselineEcl, baselineLoans),
    [items, selectedIds, baselineEcl, baselineLoans]);

  // Constraint chip
  const constraintMet =
    objective === 'max_size' ? totals.blendedEcl <= constraint :
    totals.remainingLoans >= constraint;
  const constraintTone =
    constraintMet ? 'good' :
    totals.selectedCount === 0 ? 'neutral' : 'warn';
  const constraintMsg = objective === 'max_size'
    ? `ECL ${totals.blendedEcl.toFixed(2)}% ${constraintMet ? '≤' : '>'} target ${constraint}%`
    : `Pool ${totals.remainingLoans.toLocaleString()} ${constraintMet ? '≥' : '<'} target ${constraint.toLocaleString()}`;

  const handleAutoSelect = () => {
    const auto = greedyAutoSelect(items, baselineEcl, baselineLoans, objective, constraint);
    setSelectedIds(new Set(auto));
    setAutoSelectedIds(new Set(auto));
  };

  const handleClearAll = () => {
    setSelectedIds(new Set());
    setAutoSelectedIds(new Set());
  };

  const handleToggleRow = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleApply = () => {
    const selected = items.filter(it => selectedIds.has(it.id));
    if (onApply) onApply({ selected, mode: activeTab, objective, constraint, totals });
  };

  // Reset selections on tab change
  useEffect(() => {
    setSelectedIds(new Set());
    setAutoSelectedIds(new Set());
  }, [activeTab]);

  if (!open) return null;

  const tabs = [
    { id: 'cohort', label: 'Cohort knock-out (3-dim)' },
    { id: 'pair',   label: 'Cross-dim knock-out (2-dim)' },
  ];

  return (
    <div style={{ marginTop: 12, border: '1px solid var(--ink-200)', borderRadius: 8, background: 'oklch(0.985 0.005 240)' }}>

      {/* ─── Header: title + tabs + close ─── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderBottom: '1px solid var(--ink-100)', flexWrap: 'wrap' }}>
        <Icon name="sparkles" size={13} style={{ color: 'var(--amber-600)' }} />
        <span style={{ fontWeight: 700, fontSize: 12, marginRight: 4 }}>Suggest Knockouts</span>
        <div style={{ display: 'flex', gap: 2 }}>
          {tabs.map(t => (
            <button key={t.id} type="button" onClick={() => setActiveTab(t.id)} style={{
              padding: '4px 10px', fontSize: 11, fontWeight: 600,
              border: '1px solid ' + (activeTab === t.id ? 'var(--ink-300)' : 'transparent'),
              background: activeTab === t.id ? '#fff' : 'transparent',
              color: activeTab === t.id ? 'var(--ink-900)' : 'var(--ink-500)',
              borderRadius: 4, cursor: 'pointer',
            }}>
              {t.label}
            </button>
          ))}
        </div>
        <span className="tm-muted" style={{ fontSize: 10 }}>
          Baseline · {baselineLoans.toLocaleString()} loans · ECL {baselineEcl.toFixed(2)}%
        </span>
        <div style={{ marginLeft: 'auto' }}>
          {onClose && <button type="button" className="tm-linkbtn" onClick={onClose}>Close</button>}
        </div>
      </div>

      {/* ─── Objective + constraint + auto-select ─── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 14px', borderBottom: '1px solid var(--ink-100)', flexWrap: 'wrap' }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600 }}>
          Objective:
          <select value={objective} onChange={e => setObjective(e.target.value)} style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }}>
            <option value="max_size">Maximise pool size</option>
            <option value="min_ecl">Minimise ECL rate</option>
          </select>
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600 }}>
          Constraint:
          {objective === 'max_size' ? (
            <>
              ECL rate ≤
              <input type="number" min={0.5} max={50} step={0.5} value={constraint ?? ''}
                onChange={e => setConstraint(Number(e.target.value))}
                style={{ width: 60, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }} />
              %
            </>
          ) : (
            <>
              Pool size ≥
              <input type="number" min={50} max={baselineLoans} step={50} value={constraint ?? ''}
                onChange={e => setConstraint(Number(e.target.value))}
                style={{ width: 80, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }} />
              loans
            </>
          )}
        </label>
        <Button variant="primary" size="sm" icon="play" onClick={handleAutoSelect}>
          Auto-select (greedy)
        </Button>
        <Button variant="ghost" size="sm" onClick={handleClearAll}>Clear all</Button>
        <span className="tm-muted" style={{ fontSize: 10, fontStyle: 'italic' }}>
          Greedy: tick worst-ECL cohorts until constraint is met. Refine manually below.
        </span>
      </div>

      {/* ─── Min/Max % controls (cohort tab only) ─── */}
      {activeTab === 'cohort' && (() => {
        const isDirty = pendingMinPct !== appliedMinPct || pendingMaxPct !== appliedMaxPct;
        const handleRecalc = () => {
          setAppliedMinPct(pendingMinPct);
          setAppliedMaxPct(pendingMaxPct);
          setGeneration(g => g + 1);
          setSelectedIds(new Set());
          setAutoSelectedIds(new Set());
        };
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '8px 14px', borderBottom: '1px solid var(--ink-100)', fontSize: 11, flexWrap: 'wrap' }}>
            <span className="tm-muted">Cohort population bounds:</span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              Min %:
              <input type="number" min={0.1} max={pendingMaxPct - 0.5} step={0.5} value={pendingMinPct}
                onChange={e => setPendingMinPct(Math.max(0.1, Math.min(Number(e.target.value), pendingMaxPct - 0.5)))}
                style={{ width: 60, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }} />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              Max %:
              <input type="number" min={pendingMinPct + 0.5} max={50} step={0.5} value={pendingMaxPct}
                onChange={e => setPendingMaxPct(Math.max(pendingMinPct + 0.5, Math.min(Number(e.target.value), 50)))}
                style={{ width: 60, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }} />
            </label>
            <Button
              variant={isDirty ? 'primary' : 'outline'}
              size="sm"
              icon="refresh"
              onClick={handleRecalc}
            >
              {generation === 1 && !isDirty ? 'Regenerate cohorts' : isDirty ? 'Recalculate cohorts' : 'Regenerate cohorts'}
            </Button>
            {isDirty && (
              <span style={{ fontSize: 10, color: 'var(--warn-700)', fontStyle: 'italic' }}>
                Bounds changed — click Recalculate
              </span>
            )}
            <span className="tm-muted" style={{ marginLeft: 'auto' }}>
              {items.length} cohorts · varied dim subsets (2–4 dims per cohort)
            </span>
          </div>
        );
      })()}
      {activeTab === 'pair' && (
        <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--ink-100)', fontSize: 11 }} className="tm-muted">
          {items.length} cells · top-3 dimensions combined pairwise: {pairs[0]?.splitDims?.join(' × ') || '—'} (+ other pairs)
        </div>
      )}

      {/* ─── Table ─── */}
      <div style={{ maxHeight: 420, overflowY: 'auto' }}>
        <table className="tm-diff-table" style={{ margin: 0 }}>
          <thead style={{ position: 'sticky', top: 0, background: '#fff', zIndex: 1 }}>
            <tr>
              <th style={{ width: 36 }}></th>
              <SortHdr col="label"    label={activeTab === 'cohort' ? 'Cohort' : 'Cell'} sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} align="left" />
              <SortHdr col="loans"    label="Loans"    sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} align="right" />
              <SortHdr col="pctOfPop" label="% pop"    sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} align="right" />
              <SortHdr col="eclRate"  label="ECL rate" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} align="right" />
            </tr>
          </thead>
          <tbody>
            {sortedItems.map(it => {
              const checked = selectedIds.has(it.id);
              const auto = autoSelectedIds.has(it.id);
              return (
                <tr key={it.id} style={{ background: checked ? (auto ? 'oklch(0.98 0.04 70)' : 'oklch(0.98 0.02 230)') : undefined }}>
                  <td style={{ textAlign: 'center' }}>
                    <input type="checkbox" checked={checked} onChange={() => handleToggleRow(it.id)} />
                  </td>
                  <td className="tm-diff-table__name" style={{ fontSize: 11 }}>
                    <span style={{ fontWeight: 600 }}>{it.label}</span>
                    {auto && <span style={{ marginLeft: 6, fontSize: 9, padding: '1px 4px', borderRadius: 2, background: 'oklch(0.92 0.1 70)', color: 'var(--ink-700)' }}>auto</span>}
                  </td>
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{it.loans.toLocaleString()}</td>
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{it.pctOfPop.toFixed(1)}%</td>
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: it.eclRate > baselineEcl * 1.3 ? 'var(--bad-700)' : it.eclRate > baselineEcl * 1.1 ? 'var(--warn-700)' : 'var(--ink-800)' }}>
                    {it.eclRate.toFixed(2)}%
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ─── Footer: running totals + apply ─── */}
      <div style={{ padding: '10px 14px', borderTop: '1px solid var(--ink-100)', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 320 }}>
          <div style={{ fontSize: 12 }}>
            <strong>{totals.selectedCount}</strong> selected · removes <strong>{totals.removedLoans.toLocaleString()}</strong> loans ({totals.pctRemoved.toFixed(1)}%) ·
            pool now <strong>{totals.remainingLoans.toLocaleString()}</strong> · blended ECL <strong>{totals.blendedEcl.toFixed(2)}%</strong> (was {baselineEcl.toFixed(2)}%)
          </div>
          <div>
            <Tag tone={constraintTone}>{constraintMet ? '✓ ' : '⚠ '}{constraintMsg}</Tag>
            {totals.pctRemoved > 30 && (
              <Tag tone="warn" className="ml-2" style={{ marginLeft: 6 }}>⚠ &gt;30% of pool removed</Tag>
            )}
          </div>
        </div>
        <Button
          variant="primary"
          size="md"
          disabled={totals.selectedCount === 0}
          onClick={handleApply}
        >
          {reviewMode
            ? `Tag ${totals.selectedCount} cohort${totals.selectedCount === 1 ? '' : 's'} as swap candidates →`
            : `${applyLabel.replace('N', totals.selectedCount)} →`}
        </Button>
      </div>
    </div>
  );
};

window.SuggestKnockoutsPanel = SuggestKnockoutsPanel;
window.KO_DIMS = KO_DIMS;
