/* global React, Card, Banner, Button, Tag, Icon, Toggle, FilterBar, DATA, SuggestSegmentsPanel, SuggestCohortsPanel */
// ============ Transition Matrix (M2-A4) ============
// Addresses review comments:
// · Fully editable DPD bucket chain (lower/upper bounds, add/remove, reorder) — NO Default pill
// · Status-mapping layer: pick tape statuses that are Default irrespective of DPD
// · Recompute button when config is dirty
// · Multi-select chip dropdowns for all 9 filters
// · Side-by-side: dimension + value dropdowns per pane
// · Train/Test tabs removed — main = train; small Validation strip below with CTA
// ============================================================

const { useState, useMemo, useRef, useEffect } = React;

const TM_COLORS = {
  'Current':             'var(--good-700)',
  'Default (absorbing)': 'var(--ink-700)',
};

// ---------------- fixture data ----------------
const FILTER_DIMS = TM_FILTER_DIMS; // shared source in atoms.jsx

// Prototype bounds: earliest portfolio observation month on tape vs last month where forward outcomes are observable on the matured book (not loan disbursement dates)
const TM_DATA_FIRST_MONTH = '2019-01';
const TM_MATURED_VISIBILITY_END = '2026-01';

function tmYmToIdx(ym) {
  const [y, m] = ym.split('-').map(Number);
  return y * 12 + (m - 1);
}
function tmIdxToYm(idx) {
  const y = Math.floor(idx / 12);
  const mo = (idx % 12) + 1;
  return `${y}-${String(mo).padStart(2, '0')}`;
}
function tmMonthsBetweenYm(a, b) {
  return tmYmToIdx(b) - tmYmToIdx(a);
}
function tmAddMonthsYm(ym, delta) {
  return tmIdxToYm(tmYmToIdx(ym) + delta);
}
function tmFormatYmPretty(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}

// Seed matrix values — percentages. Regenerated based on # of buckets.
const SEED_DIAGONAL = [87, 45, 38, 35, 55];  // stay-in-bucket % by row index
const SEED_ABSORB_FROM_LAST = 15;

// Generate a transition matrix for N non-absorbing buckets + 1 absorbing Default state.
// Row sums to 100. Deterministic (seeded by N + extra salt) so recompute feels "different".
function genMatrix(numBuckets, salt = 0) {
  const n = numBuckets + 1;  // +1 for absorbing
  const pct = Array.from({ length: n }, () => new Array(n).fill(0));
  const cnt = Array.from({ length: n }, () => new Array(n).fill(0));

  const rowLoans = [4402, 3100, 1520, 1100, 800, 380, 280]; // enough for any n

  for (let r = 0; r < n - 1; r++) {
    const total = rowLoans[r] || 500;
    const diag = Math.min(90, Math.max(30, (SEED_DIAGONAL[Math.min(r, SEED_DIAGONAL.length - 1)] || 40) + ((salt * 3 + r * 2) % 7) - 3));
    const worseN = n - 1 - r; // cells to the right
    const betterN = r;
    let remaining = 100 - diag;
    const row = new Array(n).fill(0);
    row[r] = diag;
    // Distribute to worse (right) — heavier near diagonal, tapering, plus a bite for absorbing
    let worseBudget = Math.round(remaining * 0.78);
    const betterBudget = remaining - worseBudget;
    for (let i = 0; i < worseN; i++) {
      const col = r + 1 + i;
      const isAbsorb = col === n - 1;
      let share;
      if (isAbsorb && r === n - 2) share = Math.max(SEED_ABSORB_FROM_LAST - 2, Math.round(worseBudget));  // last row to absorb
      else if (isAbsorb) share = Math.max(1, Math.round(worseBudget * 0.12));
      else share = Math.max(1, Math.round(worseBudget * (worseN - i) / ((worseN * (worseN + 1)) / 2) * 1.15));
      row[col] = share;
      worseBudget -= share;
    }
    // better (left)
    let bb = betterBudget;
    for (let i = 0; i < betterN; i++) {
      const col = betterN - 1 - i;
      const share = Math.max(0, Math.round(bb * (betterN - i) / ((betterN * (betterN + 1)) / 2 || 1)));
      row[col] = share;
      bb -= share;
    }
    // normalise to 100
    const sum = row.reduce((a,b) => a+b, 0);
    const diff = 100 - sum;
    row[r] += diff;
    pct[r] = row;
    for (let c = 0; c < n; c++) cnt[r][c] = Math.round(total * row[c] / 100);
  }
  pct[n - 1][n - 1] = 100;
  cnt[n - 1][n - 1] = 108 + salt * 7;
  return { pct, cnt };
}

// ---------------- helpers ----------------
function getHeatClass(r, c, pct, n) {
  const absRow = n - 1;
  if (r === absRow) return c === absRow ? 'tm-cell tm-cell--abs' : 'tm-cell tm-cell--zero';
  if (r === c) return pct >= 75 ? 'tm-cell tm-cell--diag-hi' : pct >= 45 ? 'tm-cell tm-cell--diag-med' : 'tm-cell tm-cell--diag-lo';
  if (c > r) return pct >= 20 ? 'tm-cell tm-cell--worse-hi' : pct >= 8 ? 'tm-cell tm-cell--worse-med' : pct >= 2 ? 'tm-cell tm-cell--worse-lo' : 'tm-cell tm-cell--zero';
  return pct >= 15 ? 'tm-cell tm-cell--improve' : 'tm-cell tm-cell--zero';
}

function bucketLabel(b, u = 'd') {
  // Ignore accidental numeric 2nd args (e.g. if someone passes `.map(bucketLabel)` index).
  const unit = typeof u === 'string' ? u : 'd';
  if (b.lo === 0 && b.hi === 0 && unit === 'd') return 'Current';
  if (b.hi === null) return `${b.lo}+ ${unit}`;
  return `${b.lo}–${b.hi}${unit}`;
}

function hashTmSeed(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = Math.imul(31, h) + str.charCodeAt(i) | 0;
  return Math.abs(h);
}

/** Build the segment slice list for validation and PD computation.
 *  - Always emits the Portfolio row.
 *  - In portfolio mode: each active filter chip and (if MOB on) each MOB bin = its own slice.
 *  - In segment mode: cross-product every value of every calcCut dim. If MOB is on AND
 *    calcMobApplies, MOB bins join the cross-product as an extra dimension.
 *  E.g. Product Type (5) × Orig. Tenure (5) × MOB (3 bins) = 75 segment rows. */
function buildTmSegments(filters, mobOn, mobBins, calcBasis = 'portfolio', calcCuts = [], calcMobApplies = false) {
  const slices = [];
  const seen = new Set();
  const push = (key, label, dimVals = null) => {
    if (seen.has(key)) return;
    seen.add(key);
    slices.push({ key, label, dimVals });
  };

  push('portfolio', 'Portfolio (test set)');

  if (calcBasis === 'segment' && (calcCuts.length > 0 || (mobOn && calcMobApplies && mobBins?.length))) {
    // Build dimension groups for cross-product
    const dimGroups = calcCuts.map(d =>
      (FILTER_DIMS[d] || []).map(v => ({ dim: d, val: v, label: v }))
    );
    if (mobOn && calcMobApplies && mobBins?.length) {
      dimGroups.push(
        mobBins.map((bin, i) => ({ dim: 'MOB', val: `mob${i}`, label: `MOB ${bucketLabel(bin, 'm')}` }))
      );
    }
    let combos = [[]];
    dimGroups.forEach(group => {
      combos = combos.flatMap(combo => group.map(entry => [...combo, entry]));
    });
    combos.forEach(combo => {
      const key = combo.map(p => `${p.dim}=${p.val}`).join('&');
      const label = combo.map(p => p.label).join(' × ');
      push(key, label, combo.map(p => p.label));
    });
  } else {
    // Portfolio mode (or segment mode with no cuts): show filter chips and MOB bins as separate slices
    Object.entries(filters).forEach(([dim, vals]) => {
      if (!vals || vals.length === 0) return;
      vals.forEach(v => push(`f:${dim}:${v}`, `${dim} · ${v}`));
    });
    if (mobOn && mobBins && mobBins.length) {
      mobBins.forEach((bin, i) => push(`mob:${i}`, `MOB · ${bucketLabel(bin, 'm')}`));
    }
  }

  return slices;
}

function bucketsOverlap(buckets, u = 'd') {
  // Simple overlap / gap validation — returns array of warning strings.
  const warnings = [];
  const sorted = [...buckets].map((b, i) => ({ ...b, i })).sort((a, b) => a.lo - b.lo);
  for (let i = 0; i < sorted.length - 1; i++) {
    const cur = sorted[i], nxt = sorted[i + 1];
    if (cur.hi === null) continue;
    if (nxt.lo !== cur.hi + 1) {
      if (nxt.lo <= cur.hi) warnings.push(`Overlap: ${bucketLabel(cur, u)} and ${bucketLabel(nxt, u)}`);
      else warnings.push(`Gap: ${cur.hi + 1}–${nxt.lo - 1}${u} uncovered`);
    }
  }
  return warnings;
}

// ---------------- multi-select chip dropdown ----------------
const MultiSelect = ({ label, options, values, onChange, compact = false }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    const close = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const toggle = (v) => {
    if (values.includes(v)) onChange(values.filter(x => x !== v));
    else onChange([...values, v]);
  };
  const clear = (e) => { e.stopPropagation(); onChange([]); };
  const remove = (v, e) => { e.stopPropagation(); onChange(values.filter(x => x !== v)); };
  const allSelected = values.length === 0 || values.length === options.length;

  return (
    <div className={`ms ${compact ? 'ms--compact' : ''}`} ref={rootRef}>
      {!compact && <div className="ms__label">{label}</div>}
      <button type="button" className={`ms__trigger ${open ? 'ms__trigger--open' : ''} ${values.length > 0 ? 'ms__trigger--active' : ''}`} onClick={() => setOpen(o => !o)}>
        {values.length === 0 ? (
          <span className="ms__placeholder">All {options.length}</span>
        ) : (
          <div className="ms__chips">
            {values.slice(0, 3).map(v => (
              <span key={v} className="ms__chip">
                {v}
                <span className="ms__chip-x" onClick={(e) => remove(v, e)}>×</span>
              </span>
            ))}
            {values.length > 3 && <span className="ms__more">+{values.length - 3}</span>}
          </div>
        )}
        <Icon name="chevron-down" size={12} className="ms__caret" />
      </button>
      {open && (
        <div className="ms__menu">
          <div className="ms__menu-head">
            <span>{values.length} of {options.length} selected</span>
            {values.length > 0 && <button type="button" className="ms__clear" onClick={clear}>Clear</button>}
          </div>
          {options.map(o => (
            <label key={o} className="ms__opt">
              <input type="checkbox" checked={values.includes(o)} onChange={() => toggle(o)} />
              <span>{o}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
};

// ---------------- bucket chain editor ----------------
const BucketChain = ({ buckets, setBuckets, onDirty, unit = 'd' }) => {
  const [editIdx, setEditIdx] = useState(null);
  const [dragIdx, setDragIdx] = useState(null);
  const warnings = bucketsOverlap(buckets, unit);

  const updateBucket = (i, patch) => {
    setBuckets(bs => bs.map((b, idx) => idx === i ? { ...b, ...patch } : b));
    onDirty();
  };
  const removeBucket = (i) => {
    if (buckets.length <= 2) return;
    setBuckets(bs => bs.filter((_, idx) => idx !== i));
    onDirty();
  };
  const addAfter = (i) => {
    const b = buckets[i];
    const next = buckets[i + 1];
    const newLo = b.hi === null ? (b.lo + 1) : (b.hi + 1);
    const newHi = next ? (next.lo - 1 <= newLo ? newLo + 14 : next.lo - 1) : null;
    setBuckets(bs => [...bs.slice(0, i + 1), { lo: newLo, hi: newHi }, ...bs.slice(i + 1)]);
    onDirty();
  };
  const onDragStart = (i) => () => setDragIdx(i);
  const onDragOver = (i) => (e) => { e.preventDefault(); };
  const onDrop = (i) => (e) => {
    e.preventDefault();
    if (dragIdx == null || dragIdx === i) return;
    setBuckets(bs => {
      const copy = [...bs];
      const [moved] = copy.splice(dragIdx, 1);
      copy.splice(i, 0, moved);
      return copy;
    });
    setDragIdx(null);
    onDirty();
  };

  return (
    <div className="bc">
      <div className="bc__chain">
        {buckets.map((b, i) => {
          const isEdit = editIdx === i;
          return (
            <React.Fragment key={i}>
              <div
                className={`bc__pill ${isEdit ? 'bc__pill--edit' : ''}`}
                draggable
                onDragStart={onDragStart(i)}
                onDragOver={onDragOver(i)}
                onDrop={onDrop(i)}
              >
                <span className="bc__drag" aria-hidden>⋮⋮</span>
                {isEdit ? (
                  <span className="bc__edit">
                    <input type="number" min={0} value={b.lo} onChange={e => updateBucket(i, { lo: Number(e.target.value) || 0 })} className="bc__num" />
                    <span className="bc__dash">–</span>
                    <input
                      type="number" min={0}
                      value={b.hi == null ? '' : b.hi}
                      placeholder="∞"
                      onChange={e => updateBucket(i, { hi: e.target.value === '' ? null : Number(e.target.value) })}
                      className="bc__num"
                    />
                    <span className="bc__unit">{unit}</span>
                    <button type="button" className="bc__ok" onClick={() => setEditIdx(null)}><Icon name="check" size={10} /></button>
                  </span>
                ) : (
                  <span className="bc__label" onClick={() => setEditIdx(i)}>{bucketLabel(b, unit)}</span>
                )}
                {buckets.length >= 2 && !isEdit && (
                  <button type="button" className="bc__del" onClick={() => removeBucket(i)} title="Remove bucket">×</button>
                )}
              </div>
              {i < buckets.length - 1 && (
                <>
                  <span className="bc__arrow">→</span>
                  <button type="button" className="bc__add" onClick={() => addAfter(i)} title="Insert bucket here">+</button>
                  <span className="bc__arrow">→</span>
                </>
              )}
              {i === buckets.length - 1 && (
                <button type="button" className="bc__add bc__add--end" onClick={() => addAfter(i)} title="Add bucket at end">+</button>
              )}
            </React.Fragment>
          );
        })}
      </div>
      <div className="bc__note">
        <span className="tm-muted">Drag <span style={{ fontFamily: 'monospace' }}>⋮⋮</span> to reorder · click label to edit bounds · Default state is not a bucket — it is defined below via DPD threshold and tape-status mapping.</span>
      </div>
      {warnings.length > 0 && (
        <div className="bc__warn">
          <Icon name="alert" size={12} />
          {warnings.map((w, i) => <span key={i} className="bc__warn-item">{w}</span>)}
        </div>
      )}
    </div>
  );
};

// ---------------- status mapper (rationalised special statuses + source field) ----------------
const StatusMapper = ({ selected, onChange, onDirty, sourceField, onSourceFieldChange }) => {
  const statuses = DATA.specialDefaultStatuses;
  const toggle = (code) => {
    const next = selected.includes(code) ? selected.filter(c => c !== code) : [...selected, code];
    onChange(next);
    onDirty();
  };
  const totalMapped = statuses.filter(s => selected.includes(s.code)).reduce((a, s) => a + s.count, 0);

  return (
    <div className="smap">
      <div className="smap__head">
        <div>
          <div className="smap__title">Statuses mapped to Default</div>
          <div className="smap__sub">
            Loans matching any selected code are classified as Default <strong>irrespective of day-count DPD</strong>, combined with the DPD threshold below.
            Codes are compared against the field you select — not every tape uses the same column for special statuses.
          </div>
        </div>
        <Tag tone={totalMapped > 0 ? 'good' : 'outline'}>{totalMapped.toLocaleString()} loans mapped</Tag>
      </div>

      <div className="smap__source">
        <div className="smap__source-lbl">Where should we read these codes?</div>
        <div className="smap__source-row">
          <label className={`smap__src-opt ${sourceField === 'loan_status' ? 'smap__src-opt--on' : ''}`}>
            <input type="radio" name="tm-spec-status-src" checked={sourceField === 'loan_status'} onChange={() => { onSourceFieldChange('loan_status'); onDirty(); }} />
            <span><strong>Loan status column</strong><span className="smap__src-opt-sub">Typical — compare codes to tape status / loan_status</span></span>
          </label>
          <label className={`smap__src-opt ${sourceField === 'dpd_field' ? 'smap__src-opt--on' : ''}`}>
            <input type="radio" name="tm-spec-status-src" checked={sourceField === 'dpd_field'} onChange={() => { onSourceFieldChange('dpd_field'); onDirty(); }} />
            <span><strong>DPD field</strong><span className="smap__src-opt-sub">Use when the originator encodes flags or bucket markers in the DPD column instead</span></span>
          </label>
        </div>
      </div>

      <div className="smap__grid">
        {statuses.map(s => {
          const isOn = selected.includes(s.code);
          return (
            <label key={s.code} className={`smap__row ${isOn ? 'smap__row--on' : ''}`}>
              <input type="checkbox" checked={isOn} onChange={() => toggle(s.code)} />
              <div className="smap__body">
                <div className="smap__label">
                  {s.label}
                  <span className="smap__code">{s.code}</span>
                  {s.recommended && <Tag tone="amber" className="smap__rec">recommended</Tag>}
                </div>
                <div className="smap__desc">{s.desc}</div>
              </div>
              <div className="smap__count">{s.count.toLocaleString()}</div>
            </label>
          );
        })}
      </div>
    </div>
  );
};

// ---------------- matrix ----------------
const Matrix = ({
  bucketLabels, pct, cnt, isPct, onCellClick, stale,
  transitionLag = 1,
  fromSnapshotMonth,
  toSnapshotMonth,
}) => {
  const n = bucketLabels.length;
  const winLabel = fromSnapshotMonth && toSnapshotMonth
    ? `${tmFormatYmPretty(fromSnapshotMonth)} → ${tmFormatYmPretty(toSnapshotMonth)}`
    : null;
  return (
    <div className={`tm-matrix-wrap ${stale ? 'tm-matrix-wrap--stale' : ''}`}>
      {stale && <div className="tm-stale-overlay"><Icon name="alert" size={14} /> Matrix stale — recompute to apply config changes</div>}
      <table className="tm-matrix">
        <thead>
          <tr>
            <th className="tm-matrix__corner">
              <span className="tm-matrix__corner-main">From ↓ / To →</span>
              {winLabel && (
                <div className="tm-matrix__corner-sub">
                  Row = DPD bucket at <strong>first</strong> snapshot · column = bucket at <strong>second</strong> snapshot ({transitionLag}-month gap)
                  <span className="tm-matrix__corner-dates">{winLabel}</span>
                </div>
              )}
            </th>
            {bucketLabels.map((b, i) => {
              const abs = i === n - 1;
              return <th key={b + i} className={abs ? 'tm-matrix__th--abs' : ''}>
                {b}
                {abs && <div className="tm-matrix__abs-sub">absorbing ⚓</div>}
              </th>;
            })}
          </tr>
        </thead>
        <tbody>
          {bucketLabels.map((b, r) => (
            <tr key={b + r}>
              <td className="tm-matrix__row-hdr" style={{ color: r === 0 ? TM_COLORS.Current : r === n - 1 ? TM_COLORS['Default (absorbing)'] : 'var(--ink-700)' }}>
                {b}
                {r === n - 1 && <span className="tm-matrix__row-sub"> absorbing</span>}
              </td>
              {bucketLabels.map((bt, c) => {
                const p = (pct[r] || [])[c] || 0;
                const q = (cnt[r] || [])[c] || 0;
                const heat = getHeatClass(r, c, p, n);
                const thin = q > 0 && q < 30 ? ' tm-cell--thin' : '';
                const clickable = r !== n - 1 && q > 0;
                return (
                  <td key={c} className={heat + thin} style={{ cursor: clickable ? 'pointer' : 'default' }}
                      onClick={clickable ? () => onCellClick(b, bt, q, p) : undefined}>
                    {isPct ? (
                      <>
                        <div className="tm-cell__main">{p > 0 ? `${p}%` : '—'}</div>
                        {p > 0 && <div className="tm-cell__sub">{q.toLocaleString()}</div>}
                      </>
                    ) : (
                      <>
                        <div className="tm-cell__main">{q > 0 ? q.toLocaleString() : '—'}</div>
                        {q > 0 && <div className="tm-cell__sub">{p}%</div>}
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const Legend = () => (
  <div className="tm-legend">
    <span className="tm-legend__title">Cell colour:</span>
    <span><i style={{ background: 'var(--good-600)' }} />High stay (≥75%)</span>
    <span><i style={{ background: 'var(--good-100)' }} />Med stay (≥45%)</span>
    <span><i style={{ background: 'var(--good-50)' }} />Low stay</span>
    <span><i style={{ background: 'oklch(0.6 0.17 25)' }} />High deterioration (≥20%)</span>
    <span><i style={{ background: 'var(--warn-100)' }} />Med deterioration (≥8%)</span>
    <span><i style={{ background: 'var(--info-50)' }} />Improvement</span>
    <span><i style={{ border: '2px dashed var(--warn-500)', background: 'transparent' }} />Thin cell (&lt;30 transitions)</span>
  </div>
);

// ---------------- validation strip ----------------
const ValidationStrip = ({ onRun, results }) => {
  const [running, setRunning] = useState(false);
  const [valPeriod, setValPeriod] = useState(12);

  const click = () => {
    setRunning(true);
    setTimeout(() => { setRunning(false); onRun(valPeriod); }, 800);
  };
  const period = results?.period ?? valPeriod;
  const rows = results?.rows ?? [];

  return (
    <div className="tm-val">
      <div className="tm-val__head">
        <div>
          <div className="tm-val__title">Validation — predicted vs actual (test set)</div>
          <div className="tm-val__sub">
            1,648 loans held out · one row per segment: Explore filters, MOB bins (when MOB view on), and every bin of each dimension under Finalise “By segmentation cut” (when selected)
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <select value={valPeriod} onChange={e => setValPeriod(Number(e.target.value))} style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)' }}>
            <option value={12}>12 months forward</option>
            <option value={18}>18 months forward</option>
            <option value={24}>24 months forward</option>
          </select>
          <Button variant={results ? 'outline' : 'primary'} size="sm" onClick={click} disabled={running}>
            {running ? 'Running…' : results ? '↻ Re-run validation' : '▶ Run validation'}
          </Button>
        </div>
      </div>
      {results && rows.length > 0 && (
        <div className="tm-val__scroll">
          <table className="tm-val__table tm-val__table--segments">
            <thead>
              <tr>
                <th>Segment / cohort</th>
                <th>Predicted (Def. of Default)</th>
                <th>Actual observed</th>
                <th>% of population</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td className="tm-val__bucket">{row.label}</td>
                  <td className="mono">{row.predicted.toFixed(2)}%</td>
                  <td className="mono">{row.actual.toFixed(2)}%</td>
                  <td className="mono tm-muted">{row.pctPop.toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="tm-val__foot">Forward horizon: <strong>{period} months</strong></div>
        </div>
      )}
    </div>
  );
};

// ---------------- side-by-side ----------------
const SideBySide = ({
  bucketLabels,
  isPct,
  stale,
  onExit,
  tmFromSnapshotMonth = '2023-01',
  transitionLag = 1,
}) => {
  const dims = Object.keys(FILTER_DIMS);
  const [dimA, setDimA] = useState(dims[0]);
  const [valA, setValA] = useState(FILTER_DIMS[dims[0]][0]);
  const [dimB, setDimB] = useState(dims[0]);
  const [valB, setValB] = useState(FILTER_DIMS[dims[0]][1]);

  const horizonSalt = (tmYmToIdx(tmFromSnapshotMonth) % 50) + transitionLag * 7;
  const matA = useMemo(
    () => genMatrix(bucketLabels.length - 1, dimA.length + valA.length + horizonSalt),
    [bucketLabels.length, dimA, valA, horizonSalt],
  );
  const matB = useMemo(
    () => genMatrix(bucketLabels.length - 1, dimB.length + valB.length + 3 + horizonSalt),
    [bucketLabels.length, dimB, valB, horizonSalt],
  );

  const tiny = (data) => {
    const n = bucketLabels.length;
    return (
      <div className="tm-sxs__pane-body">
        <table className="tm-matrix tm-matrix--tiny">
          <thead>
            <tr>
              <th className="tm-matrix__corner">From/To</th>
              {bucketLabels.map((b, i) => <th key={b + i} className={i === n - 1 ? 'tm-matrix__th--abs' : ''}>{b.replace('Default','⚓')}</th>)}
            </tr>
          </thead>
          <tbody>
            {bucketLabels.map((b, r) => (
              <tr key={b + r}>
                <td className="tm-matrix__row-hdr">{b.replace('Default','⚓')}</td>
                {bucketLabels.map((_, c) => {
                  const p = (data.pct[r] || [])[c] || 0;
                  const q = (data.cnt[r] || [])[c] || 0;
                  return <td key={c} className={getHeatClass(r, c, p, n)}>{isPct ? (p > 0 ? `${p}%` : '—') : (q > 0 ? q.toLocaleString() : '—')}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <>
      <Banner tone="info" icon="info">
        <div>Side-by-side is <strong>purely visual</strong>. Nothing is committed from this comparison. Each pane is one dimension × one value.</div>
        <div style={{ marginTop: 6 }}>
          Uses the same portfolio snapshot window as Explore:{' '}
          <strong>{tmFormatYmPretty(tmFromSnapshotMonth)} → {tmFormatYmPretty(tmAddMonthsYm(tmFromSnapshotMonth, transitionLag))}</strong>{' '}
          ({transitionLag}-month gap between month-end observations — not disbursement cohort).
        </div>
        <div style={{ marginTop: 4 }}><button type="button" className="tm-linkbtn" onClick={onExit}>✕ Exit side-by-side</button></div>
      </Banner>
      <div className="tm-sxs">
        {[['A', dimA, setDimA, valA, setValA, matA], ['B', dimB, setDimB, valB, setValB, matB]].map(([key, dim, setDim, val, setVal, mat]) => (
          <div key={key} className="tm-sxs__pane">
            <div className="tm-sxs__pane-hdr">
              <span className={`tm-sxs__label tm-sxs__label--${key.toLowerCase()}`}>View {key}</span>
              <label className="tm-sxs__dim">
                <span className="tm-sxs__dim-lbl">Dimension</span>
                <select value={dim} onChange={e => { setDim(e.target.value); setVal(FILTER_DIMS[e.target.value][0]); }}>
                  {dims.map(d => <option key={d}>{d}</option>)}
                </select>
              </label>
              <label className="tm-sxs__dim">
                <span className="tm-sxs__dim-lbl">Value</span>
                <select value={val} onChange={e => setVal(e.target.value)}>
                  {FILTER_DIMS[dim].map(v => <option key={v}>{v}</option>)}
                </select>
              </label>
            </div>
            {tiny(mat)}
          </div>
        ))}
      </div>
      <Legend />
    </>
  );
};

// ---------------- drawer ----------------
const Drawer = ({ open, data, onClose }) => {
  if (!open || !data) return null;
  const periods = ['Jan 2023','Feb 2023','Mar 2023','Apr 2023','May 2023','Jun 2023','Jul 2023','Aug 2023','Sep 2023','Oct 2023'];
  const rows = Math.min(10, data.cnt);
  return (
    <>
      <div className="tm-overlay" onClick={onClose} />
      <aside className="tm-drawer">
        <header className="tm-drawer__hdr">
          <div>
            <div className="tm-drawer__title">{data.from} → {data.to}</div>
            <div className="tm-drawer__sub">
              {data.transitionLag != null && data.fromSnapshotMonth && data.toSnapshotMonth && (
                <span>Portfolio snapshots {tmFormatYmPretty(data.fromSnapshotMonth)} → {tmFormatYmPretty(data.toSnapshotMonth)} ({data.transitionLag}-month gap) · </span>
              )}
              {data.cnt.toLocaleString()} transitions · {data.pct}% of {data.from} loans
            </div>
          </div>
          <button type="button" className="tm-drawer__close" onClick={onClose}>×</button>
        </header>
        <div className="tm-drawer__body">
          <div className="tm-muted" style={{ fontSize: 11, marginBottom: 10 }}>Sample of {data.cnt.toLocaleString()} transitions · <a href="#" onClick={e => e.preventDefault()}>Export CSV</a></div>
          <table className="tm-drawer__table">
            <thead><tr><th>Loan ID</th><th>Period</th><th>From</th><th>To</th></tr></thead>
            <tbody>
              {Array.from({ length: rows }).map((_, i) => {
                const id = `KF-${2022 + Math.floor(i / 5)}-${String(1000 + i * 47 + data.cnt % 100).padStart(5, '0')}`;
                return <tr key={i}><td className="tm-drawer__id">{id}</td><td>{periods[i % periods.length]}</td><td>{data.from}</td><td>{data.to}</td></tr>;
              })}
            </tbody>
          </table>
        </div>
      </aside>
    </>
  );
};

// ---------------- main ----------------
const DEFAULT_BUCKETS = [
  { lo: 0,  hi: 0  },
  { lo: 1,  hi: 30 },
  { lo: 31, hi: 60 },
  { lo: 61, hi: 90 },
  { lo: 91, hi: null },
];

// ---- Cure Rate Analysis Panel ----
// Empirical cure rate per DPD band — at portfolio level and segmented by any
// dimension. Surfaces segments whose cure-rate elbow sits at a different DPD
// threshold than the portfolio average, recommending differential mode when
// segments diverge.
const CURE_BANDS = [
  { label: '1–30d',    loDay: 1,   hiDay: 30,   cureRate: 76 },
  { label: '31–60d',   loDay: 31,  hiDay: 60,   cureRate: 51 },
  { label: '61–90d',   loDay: 61,  hiDay: 90,   cureRate: 26 },
  { label: '91–120d',  loDay: 91,  hiDay: 120,  cureRate: 9  },
  { label: '121–180d', loDay: 121, hiDay: 180,  cureRate: 4  },
  { label: '181–365d', loDay: 181, hiDay: 365,  cureRate: 1  },
];
const CURE_THRESHOLD_PCT = 10;

// Hand-tuned per-segment cure profiles so the divergence story reads cleanly.
// Numbers are deterministic and parallel to CURE_BANDS.
const SEG_CURE_PROFILES = {
  'Product Type': {
    'Agricultural':  [82, 58, 31, 14, 5,  2],
    'MSME':          [71, 48, 22, 7,  3,  1],
    'Consumer':      [79, 53, 27, 11, 4,  2],
    'Solar / PAYG':  [88, 65, 42, 25, 12, 4],
    'Vehicle':       [62, 35, 11, 4,  2,  1],
  },
  'Geography': {
    'Nairobi':        [78, 54, 28, 10, 4, 2],
    'Central Kenya':  [82, 58, 32, 14, 6, 2],
    'Rift Valley':    [73, 49, 24, 8,  3, 1],
    'Western Kenya':  [85, 62, 36, 18, 9, 4],
    'Coast':          [70, 45, 21, 6,  2, 1],
  },
};

function cureRecommendDay(bands) {
  for (let i = 0; i < bands.length - 1; i++) {
    if (bands[i + 1].cureRate < CURE_THRESHOLD_PCT) return bands[i].hiDay;
  }
  return bands[bands.length - 1].hiDay;
}

function cureGenSegmentBands(segName, dim) {
  const tuned = SEG_CURE_PROFILES[dim] && SEG_CURE_PROFILES[dim][segName];
  if (tuned) {
    return CURE_BANDS.map((b, i) => ({ ...b, cureRate: tuned[i] }));
  }
  // Programmatic deterministic perturbation for non-tuned segments.
  let h = 0;
  for (let i = 0; i < segName.length; i++) h = ((h * 31) + segName.charCodeAt(i)) >>> 0;
  return CURE_BANDS.map((b, i) => {
    const noise = (((h >> (i * 4)) & 0x1f) - 16) * 0.9;
    return { ...b, cureRate: Math.max(0, Math.min(95, Math.round(b.cureRate + noise))) };
  });
}

function cureCellBg(rate) {
  if (rate < 5)  return 'oklch(0.92 0.08 25)';
  if (rate < 10) return 'oklch(0.95 0.06 35)';
  if (rate < 25) return 'oklch(0.96 0.05 65)';
  if (rate < 50) return 'oklch(0.97 0.04 95)';
  return 'oklch(0.97 0.05 150)';
}

const CureRatePanel = ({ dodDays, onUseThreshold, onUseDifferential }) => {
  const [cutDim, setCutDim] = useState('Product Type');
  const dimChoices = ['Portfolio', ...Object.keys(FILTER_DIMS)];

  // Build segment rows
  const segments = useMemo(() => {
    if (cutDim === 'Portfolio') {
      return [{ label: 'Portfolio (matured book)', bands: CURE_BANDS, recommendedDay: cureRecommendDay(CURE_BANDS) }];
    }
    const vals = FILTER_DIMS[cutDim] || [];
    return vals.map(v => {
      const bands = cureGenSegmentBands(v, cutDim);
      return { label: v, bands, recommendedDay: cureRecommendDay(bands) };
    });
  }, [cutDim]);

  const recommendedDays = segments.map(s => s.recommendedDay);
  const uniqueDays = Array.from(new Set(recommendedDays));
  const thresholdsDiffer = uniqueDays.length > 1;
  const portfolioRec = cureRecommendDay(CURE_BANDS);
  const singleRec = uniqueDays.length === 1 ? uniqueDays[0] : portfolioRec;
  const isCurrentOptimal = !thresholdsDiffer && dodDays === singleRec;

  return (
    <div style={{ background: 'oklch(0.985 0.005 260)' }}>
      <div style={{ padding: '10px 14px 6px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Tag tone="info">Matured book · 3,973 loans entered DPD</Tag>
        <span className="tm-muted" style={{ fontSize: 11 }}>
          Cure rate = % returning to Current within 6 months. Recommended threshold = first band with cure &lt; {CURE_THRESHOLD_PCT}%.
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 600 }}>Cut by:</span>
          <select value={cutDim} onChange={e => setCutDim(e.target.value)} style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }}>
            {dimChoices.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table className="tm-diff-table" style={{ margin: 0, minWidth: '100%' }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>{cutDim === 'Portfolio' ? '' : cutDim}</th>
              {CURE_BANDS.map(b => (
                <th key={b.label} style={{ textAlign: 'right' }}>{b.label}</th>
              ))}
              <th style={{ textAlign: 'right', borderLeft: '2px solid var(--ink-200)' }}>Recommended</th>
            </tr>
          </thead>
          <tbody>
            {segments.map(seg => {
              const recDiffersFromCurrent = seg.recommendedDay !== dodDays;
              return (
                <tr key={seg.label}>
                  <td className="tm-diff-table__name" style={{ fontSize: 11 }}>{seg.label}</td>
                  {seg.bands.map(b => (
                    <td key={b.label} style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, background: cureCellBg(b.cureRate), color: b.cureRate < 10 ? 'var(--bad-700)' : 'var(--ink-800)', fontWeight: b.cureRate < 10 ? 700 : 400 }}>
                      {b.cureRate}%
                    </td>
                  ))}
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, borderLeft: '2px solid var(--ink-200)', color: recDiffersFromCurrent ? 'var(--bad-700)' : 'var(--good-700)' }}>
                    {seg.recommendedDay}d
                    {recDiffersFromCurrent && cutDim !== 'Portfolio' && (
                      <span className="tm-muted" style={{ display: 'block', fontSize: 9, marginTop: 1, fontWeight: 400 }}>
                        vs {dodDays}d current
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div style={{ padding: '10px 14px', display: 'flex', alignItems: 'flex-start', gap: 12, borderTop: '1px solid var(--ink-100)' }}>
        <div style={{ flex: 1 }}>
          {thresholdsDiffer ? (
            <>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 3, color: 'var(--bad-700)' }}>
                ⚠ Segments diverge — different thresholds suit different {cutDim.toLowerCase()} values
              </div>
              <div className="tm-muted" style={{ fontSize: 11 }}>
                Recommended thresholds span {Math.min(...recommendedDays)}d to {Math.max(...recommendedDays)}d.
                A single {dodDays}d portfolio threshold over-classifies segments that cure beyond it and under-classifies segments that default earlier.
                Switching to differential mode lets each {cutDim.toLowerCase()} use its own DPD threshold.
              </div>
              <div style={{ fontSize: 10, marginTop: 6, fontFamily: 'var(--font-mono)' }}>
                {segments.map(s => (
                  <span key={s.label} style={{ marginRight: 12 }}>
                    <strong>{s.label}</strong>: {s.recommendedDay}d
                  </span>
                ))}
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 3 }}>
                {isCurrentOptimal
                  ? `✓ Current threshold (${dodDays}d) aligns with cure rate elbow`
                  : `Recommended threshold: ${singleRec}d DPD`}
              </div>
              <div className="tm-muted" style={{ fontSize: 11 }}>
                {cutDim === 'Portfolio'
                  ? `Cure rate drops below ${CURE_THRESHOLD_PCT}% beyond ${singleRec}d — loans past this point are functionally in default.`
                  : `Across all ${cutDim.toLowerCase()} values, the elbow sits consistently at ${singleRec}d. A single threshold suffices.`}
                {!isCurrentOptimal && ` Your current threshold is ${dodDays}d.`}
              </div>
            </>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {thresholdsDiffer && onUseDifferential && (
            <Button variant="primary" size="sm" onClick={() => {
              const map = {};
              segments.forEach(s => { map[s.label] = s.recommendedDay; });
              onUseDifferential({ dim: cutDim, values: map });
            }}>
              Apply differential ({cutDim})
            </Button>
          )}
          {!thresholdsDiffer && !isCurrentOptimal && (
            <Button variant="primary" size="sm" onClick={() => onUseThreshold(singleRec)}>
              Use {singleRec}d threshold
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

const TransitionMatrix = ({ onStep } = {}) => {
  // Config (Phase 2)
  const [buckets, setBuckets] = useState(DEFAULT_BUCKETS);
  const [dodStatuses, setDodStatuses] = useState(['WRITTEN_OFF', 'REPOSSESSED']);
  const [specialStatusSource, setSpecialStatusSource] = useState('loan_status'); // loan_status | dpd_field
  const [dodDays, setDodDays] = useState(90);
  const [dodMode, setDodMode] = useState('standard');
  const [diffCut, setDiffCut] = useState('Orig. Tenure');
  const [diffValues, setDiffValues] = useState({});

  // Exploration (Phase 1)
  const [filters, setFilters] = useState(() => Object.fromEntries(Object.keys(FILTER_DIMS).map(k => [k, []])));
  const [viewMode, setViewMode] = useState('pct');
  const [sxsOn, setSxsOn] = useState(false);
  const [drawer, setDrawer] = useState(null);
  
  // MOB Segmentation View
  const [mobOn, setMobOn] = useState(false);
  const [mobBins, setMobBins] = useState([{ lo: 0, hi: 6 }, { lo: 7, hi: 12 }, { lo: 13, hi: 24 }]);

  // Suggest segments panel (cure rate analysis is a tab inside)
  const [suggestOpen, setSuggestOpen] = useState(false);
  // Suggest cohorts panel (3-mode risk discovery)
  const [cohortsOpen, setCohortsOpen] = useState(false);

  /** First month-end portfolio snapshot for the “from” state; paired with gap → second snapshot (not loan disbursement / Orig. cohort). */
  const [tmFromSnapshotMonth, setTmFromSnapshotMonth] = useState('2023-01');
  const [transitionLag, setTransitionLag] = useState(1);

  // Finalise (Phase 3) state
  const [calcBasis, setCalcBasis] = useState('portfolio');
  const [calcCuts, setCalcCuts] = useState(['Orig. Tenure']);
  const [calcMobApplies, setCalcMobApplies] = useState(false);
  // Cohort scheme (when calcBasis='cohort') + auto-validate trigger
  const [cohortSet, setCohortSet] = useState(null);
  const [pendingAutoValidate, setPendingAutoValidate] = useState(false);

  // Compute state
  const [matrix, setMatrix] = useState(() => genMatrix(DEFAULT_BUCKETS.length, 0));
  const [dirty, setDirty] = useState(false);
  const [recomputing, setRecomputing] = useState(false);
  const [valResults, setValResults] = useState(null);
  const [calcPdOpen, setCalcPdOpen] = useState(false);
  const [computing, setComputing] = useState(false);
  const [pdResults, setPdResults] = useState(null);
  const [tmFinalised, setTmFinalised] = useState(false);

  const markDirty = () => { setDirty(true); setValResults(null); setPdResults(null); setTmFinalised(false); };

  // Derived bucket labels — the absorbing Default appended at the end
  // IMPORTANT: use an arrow wrapper — `.map(bucketLabel)` passes index as 2nd arg and breaks labels (e.g. "1–301").
  const bucketLabels = useMemo(() => [
    ...buckets.map((b) => bucketLabel(b, 'd')),
    'Default'
  ], [buckets]);

  // Recompute counts when buckets change size (but keep matrix "stale" — user must click)
  useEffect(() => {
    if (matrix.pct.length !== bucketLabels.length) {
      setMatrix(genMatrix(buckets.length, 0));
      setDirty(true);
    }
  }, [bucketLabels.length]);

  const activeFilterCount = Object.values(filters).reduce((a, v) => a + (v.length > 0 ? 1 : 0), 0);
  const dodLabel = dodMode === 'standard' ? `DPD ≥ ${dodDays}d` : `${diffCut} · differential`;
  const mappedStatusCount = dodStatuses.length;

  const tmSegments = useMemo(() => {
    if (calcBasis === 'cohort' && cohortSet && cohortSet.length > 0) {
      return cohortSet.map(c => ({ key: c.id, label: c.label, pctOfPop: c.pctOfPop }));
    }
    return buildTmSegments(filters, mobOn, mobBins, calcBasis, calcCuts, calcMobApplies);
  }, [filters, mobOn, mobBins, calcBasis, calcCuts, calcMobApplies, cohortSet]);

  const tmToSnapshotMonth = useMemo(
    () => tmAddMonthsYm(tmFromSnapshotMonth, transitionLag),
    [tmFromSnapshotMonth, transitionLag],
  );
  const tmLatestFromMonthForLag = useMemo(
    () => tmAddMonthsYm(TM_MATURED_VISIBILITY_END, -transitionLag),
    [transitionLag],
  );
  const tmMaxGapMonthsAllowed = useMemo(
    () => Math.max(1, tmMonthsBetweenYm(tmFromSnapshotMonth, TM_MATURED_VISIBILITY_END)),
    [tmFromSnapshotMonth],
  );

  const onTmFromSnapshotChange = (e) => {
    const v = e.target.value;
    if (!v || tmYmToIdx(v) < tmYmToIdx(TM_DATA_FIRST_MONTH)) return;
    const latest = tmAddMonthsYm(TM_MATURED_VISIBILITY_END, -transitionLag);
    const clamped = tmYmToIdx(v) > tmYmToIdx(latest) ? latest : v;
    setTmFromSnapshotMonth(clamped);
    const maxL = Math.max(1, tmMonthsBetweenYm(clamped, TM_MATURED_VISIBILITY_END));
    setTransitionLag((prev) => Math.min(prev, maxL));
    markDirty();
  };

  const onTransitionLagChange = (e) => {
    const L = Number(e.target.value);
    setTransitionLag(L);
    const latest = tmAddMonthsYm(TM_MATURED_VISIBILITY_END, -L);
    if (tmYmToIdx(tmFromSnapshotMonth) > tmYmToIdx(latest)) setTmFromSnapshotMonth(latest);
    markDirty();
  };

  const recompute = () => {
    setRecomputing(true);
    setTimeout(() => {
      const horizonSalt = (tmYmToIdx(tmFromSnapshotMonth) % 97) + transitionLag * 5;
      setMatrix(
        genMatrix(
          buckets.length,
          (dodDays + mappedStatusCount * 7 + activeFilterCount * 3 + horizonSalt) % 15,
        ),
      );
      setRecomputing(false);
      setDirty(false);
    }, 700);
  };

  const runValidation = (period) => {
    const n = tmSegments.length || 1;
    const rows = tmSegments.map((seg, idx) => {
      const seed = hashTmSeed(`${seg.key}|${period}|${idx}`);
      const predicted = 8.5 + (period - 12) * 0.4 + activeFilterCount * 0.35 + (seed % 19) * 0.11;
      const actual = predicted + ((seed * 3) % 11 - 5) * 0.16;
      const pctPop = typeof seg.pctOfPop === 'number'
        ? seg.pctOfPop
        : Math.max(0.5, (100 / n) + ((seed % 30) - 15) * 0.3);
      return { key: seg.key, label: seg.label, predicted, actual, pctPop };
    });
    setValResults({ period, rows });
  };

  const calcPd = () => {
    setComputing(true);
    setTimeout(() => {
      const n = bucketLabels.length;
      const lastDpdIdx = Math.max(0, n - 2);
      const segments = tmSegments.map((seg, idx) => {
        const seed = hashTmSeed(`${seg.key}|pd|${idx}`);
        const skew = (seed % 27) * 0.03;
        const totalPd = Math.min(22, Math.max(4.5, 9.3 + skew + idx * 0.11));
        const bucketRows = [
          { label: bucketLabels[0], pct: Math.round((78 + (seed % 6) + skew * 3) * 10) / 10, count: 8200 + (seed % 900), color: 'var(--good-600)' },
          { label: bucketLabels[1] || '1–30d', pct: Math.round((10 + (seed % 4)) * 10) / 10, count: 900 + (seed % 400), color: 'var(--warn-500)' },
          { label: bucketLabels[2] || '31–60d', pct: Math.round((4 + (seed % 3)) * 10) / 10, count: 380 + (seed % 120), color: 'oklch(0.6 0.17 25)' },
          { label: bucketLabels[lastDpdIdx] || '91+ d', pct: Math.round((3 + (seed % 3)) * 10) / 10, count: 280 + (seed % 90), color: 'var(--bad-700)' },
          { label: 'Default ⚓', pct: Math.round(Math.max(1.5, totalPd - 8) * 10) / 10, count: 200 + (seed % 80), color: 'var(--ink-700)' },
        ];
        const loans = bucketRows.reduce((a, r) => a + (r.count || 0), 0);
        return { key: seg.key, label: seg.label, dimVals: seg.dimVals, loans, totalPd: Math.round(totalPd * 10) / 10, bucketRows };
      });
      setPdResults({ segments });
      setComputing(false);
    }, 1800);
  };

  // Auto-validate after a Use action lands new segments/cohorts in state.
  useEffect(() => {
    if (!pendingAutoValidate) return;
    setPendingAutoValidate(false);
    runValidation(12);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAutoValidate, tmSegments]);

  return (
    <div className="tm">
      <FilterBar pageId="lta-tm" />
      {/* Method strip */}
      <div className="tm-strip">
        <div className="tm-strip__item"><div className="tm-strip__label">Train</div><div className="tm-strip__value">6,592 loans</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Test</div><div className="tm-strip__value">1,648 loans</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">States</div><div className="tm-strip__value">{bucketLabels.length} × {bucketLabels.length}</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Filters</div><div className="tm-strip__value">{activeFilterCount > 0 ? `${activeFilterCount} dims active` : 'None'}</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Def. of default</div><div className="tm-strip__value">{dodLabel} · {mappedStatusCount} statuses</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Snapshot window</div><div className="tm-strip__value">{tmFormatYmPretty(tmFromSnapshotMonth)} → {tmFormatYmPretty(tmToSnapshotMonth)}</div></div>
        <div className="tm-strip__status">{tmFinalised ? '✓ Finalised' : dirty ? '⚙ Config changed — recompute' : pdResults ? '✓ PD computed' : '✓ Matrix up-to-date'}</div>
      </div>

      {/* ============ EXPLORE ============ */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">1</div>
          <div className="tm-phase__title">Explore</div>
          <Tag tone="info" className="tm-phase__badge">Visual only · no ECL commitment</Tag>
          <div className="tm-phase__right">
            {dirty && (
              <Button variant="amber" size="sm" onClick={recompute} disabled={recomputing}>
                {recomputing ? '↻ Recomputing…' : '↻ Recompute matrix'}
              </Button>
            )}
            <Button variant={cohortsOpen ? 'primary' : 'outline'} size="sm" icon="sparkles" onClick={() => setCohortsOpen(v => !v)}>
              {cohortsOpen ? '✕ Hide cohorts' : 'Suggest Cohorts'}
            </Button>
            <Button variant={mobOn ? 'primary' : 'outline'} size="sm" onClick={() => setMobOn(v => !v)}>
              {mobOn ? '⏱️ MOB View On' : '⏱️ Enable MOB View'}
            </Button>
            <Button variant={sxsOn ? 'amber' : 'outline'} size="sm" onClick={() => setSxsOn(v => !v)}>
              {sxsOn ? '✕ Exit side-by-side' : '⇄ Side-by-side'}
            </Button>
            <div className="tm-seg">
              <button type="button" className={viewMode === 'pct' ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => setViewMode('pct')}>%</button>
              <button type="button" className={viewMode === 'cnt' ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => setViewMode('cnt')}>#</button>
            </div>
          </div>
        </header>
        <div className="tm-phase__body">
          {!sxsOn ? (
            <>
              <div className="tm-filters">
                <div className="tm-filters__head-static">
                  <div>
                    <span className="tm-filters__title">Segmentation filters</span>
                    <span className="tm-filters__hint">9 dimensions · multi-select · matrix recomputes on apply · {activeFilterCount} active</span>
                  </div>
                  {activeFilterCount > 0 && (
                    <button type="button" className="tm-linkbtn" onClick={() => { setFilters(Object.fromEntries(Object.keys(FILTER_DIMS).map(k => [k, []]))); markDirty(); }}>
                      Clear all filters
                    </button>
                  )}
                </div>
                <div className="tm-filters__grid">
                  {Object.entries(FILTER_DIMS)
                    .map(([label, opts]) => (
                    <MultiSelect
                      key={label}
                      label={label}
                      options={opts}
                      values={filters[label] || []}
                      onChange={(vals) => { setFilters(f => ({ ...f, [label]: vals })); markDirty(); }}
                    />
                  ))}
                </div>
              </div>

              <SuggestCohortsPanel
                open={cohortsOpen}
                onClose={() => setCohortsOpen(false)}
                dims={FILTER_DIMS}
                metricLabel="12m PD"
                metricUnit="%"
                higherIsBetter={false}
                portfolioBaseline={9.4}
                contextSeed={`tm:${tmFromSnapshotMonth}:${transitionLag}`}
                totalLoans={4200}
                onUseSuggestion={(s) => {
                  if (s.mode === 'cohorts') {
                    setCalcBasis('cohort');
                    setCohortSet(s.cohorts);
                  } else {
                    setCalcBasis('segment');
                    setCalcCuts(s.dims);
                    setCohortSet(null);
                  }
                  setPdResults(null);
                  setValResults(null);
                  setCohortsOpen(false);
                  setPendingAutoValidate(true);
                }}
              />

              <div className="tm-tmwin">
                <div className="tm-sec-label">Portfolio snapshot window</div>
                <p className="tm-muted" style={{ marginBottom: 12 }}>
                  Choose the two <strong>month-end observation dates</strong> that bracket the transition: rows are DPD buckets at the first date, columns at the second.
                  Loans can be at different maturity (MOB) on those dates — these dates are <strong>not</strong> origination or disbursement cohort (see Orig. Cohort in filters if you need that).
                  Earliest observation on tape is {tmFormatYmPretty(TM_DATA_FIRST_MONTH)}; the latest allowable second snapshot is {tmFormatYmPretty(TM_MATURED_VISIBILITY_END)} (matured-book visibility limit).
                </p>
                <div className="tm-tmwin__grid">
                  <label className="tm-tmwin__field">
                    <span className="tm-tmwin__lbl">First snapshot month</span>
                    <input
                      type="month"
                      className="tm-tmwin__month"
                      min={TM_DATA_FIRST_MONTH}
                      max={tmLatestFromMonthForLag}
                      value={tmFromSnapshotMonth}
                      onChange={onTmFromSnapshotChange}
                    />
                    <span className="tm-tmwin__hint">Month-end book positions — not disbursement month</span>
                  </label>
                  <label className="tm-tmwin__field">
                    <span className="tm-tmwin__lbl">Gap (months to second snapshot)</span>
                    <select className="tm-tmwin__select" value={transitionLag} onChange={onTransitionLagChange}>
                      {Array.from({ length: tmMaxGapMonthsAllowed }, (_, i) => i + 1).map((k) => (
                        <option key={k} value={k}>
                          +{k} month{k > 1 ? 's' : ''} → {tmFormatYmPretty(tmAddMonthsYm(tmFromSnapshotMonth, k))}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="tm-tmwin__meta">
                    Second snapshot: <strong>{tmFormatYmPretty(tmToSnapshotMonth)}</strong>
                    <span className="tm-muted"> · Max gap allowed from this first month: {tmMaxGapMonthsAllowed}</span>
                  </div>
                </div>
              </div>

              <Card
                title="Transition matrix — calibrated on train set"
                sub={`Rows = DPD bucket at first snapshot (${tmFormatYmPretty(tmFromSnapshotMonth)}) · columns = bucket at second snapshot (${tmFormatYmPretty(tmToSnapshotMonth)}, +${transitionLag} mo.) · click any cell to drill down · dashed border = thin cell (<30 transitions)`}
              >
                {mobOn ? (
                  <div className="tm-mob-wrap">
                    <div className="tm-mob-config" style={{ marginBottom: 24, paddingBottom: 16, borderBottom: '1px solid var(--ink-200)' }}>
                       <div className="tm-sec-label" style={{ marginBottom: 12 }}><Icon name="sliders" size={14} style={{ position:'relative', top: 2 }} /> Configurable MOB Chain</div>
                       <BucketChain buckets={mobBins} setBuckets={setMobBins} onDirty={markDirty} unit="m" />
                    </div>
                    {mobBins.map((bin, i) => (
                      <div key={i} className="tm-mob-bin" style={{ marginBottom: 24 }}>
                        <div className="tm-sec-label" style={{ marginBottom: 8 }}>MOB: {bucketLabel(bin, 'm')}</div>
                        <Matrix
                          bucketLabels={bucketLabels}
                          pct={matrix.pct}
                          cnt={matrix.cnt}
                          isPct={viewMode === 'pct'}
                          stale={dirty}
                          transitionLag={transitionLag}
                          fromSnapshotMonth={tmFromSnapshotMonth}
                          toSnapshotMonth={tmToSnapshotMonth}
                          onCellClick={(from, to, cnt, pct) =>
                            setDrawer({
                              from,
                              to,
                              cnt,
                              pct,
                              transitionLag,
                              fromSnapshotMonth: tmFromSnapshotMonth,
                              toSnapshotMonth: tmToSnapshotMonth,
                            })}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <Matrix
                    bucketLabels={bucketLabels}
                    pct={matrix.pct}
                    cnt={matrix.cnt}
                    isPct={viewMode === 'pct'}
                    stale={dirty}
                    transitionLag={transitionLag}
                    fromSnapshotMonth={tmFromSnapshotMonth}
                    toSnapshotMonth={tmToSnapshotMonth}
                    onCellClick={(from, to, cnt, pct) =>
                      setDrawer({
                        from,
                        to,
                        cnt,
                        pct,
                        transitionLag,
                        fromSnapshotMonth: tmFromSnapshotMonth,
                        toSnapshotMonth: tmToSnapshotMonth,
                      })}
                  />
                )}
                <Legend />
                <ValidationStrip onRun={runValidation} results={valResults} />
              </Card>
            </>
          ) : (
            <SideBySide
              bucketLabels={bucketLabels}
              isPct={viewMode === 'pct'}
              stale={dirty}
              onExit={() => setSxsOn(false)}
              tmFromSnapshotMonth={tmFromSnapshotMonth}
              transitionLag={transitionLag}
            />
          )}
        </div>
      </section>

      {/* ============ CONFIGURE ============ */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">2</div>
          <div className="tm-phase__title">Configure</div>
          <Tag tone="amber" className="tm-phase__badge">DPD buckets · Default definition · recomputes matrix above</Tag>
        </header>
        <div className="tm-phase__body">
          <div className="tm-sec-label">DPD bucket chain</div>
          <p className="tm-muted" style={{ marginBottom: 10 }}>
            Define any number of DPD buckets. Edit bounds inline, drag to reorder, add or remove any bucket.
            The Default state is configured below — it is not a bucket in this chain.
          </p>
          <BucketChain buckets={buckets} setBuckets={setBuckets} onDirty={markDirty} />

          <div style={{ height: 18 }} />

          <div className="tm-sec-label">Definition of default</div>
          <p className="tm-muted" style={{ marginBottom: 12 }}>
            Whatever is configured here becomes the standard definition of Default going forward.
            The transition matrix above includes Default as the absorbing state and recalculates on any change.
          </p>

          {/* Status mapper */}
          <StatusMapper
            selected={dodStatuses}
            onChange={setDodStatuses}
            onDirty={markDirty}
            sourceField={specialStatusSource}
            onSourceFieldChange={setSpecialStatusSource}
          />

          <div style={{ height: 14 }} />

          {/* DPD threshold (standard vs differential) */}
          <label className={`tm-opt ${dodMode === 'standard' ? 'tm-opt--sel' : ''}`}>
            <div className="tm-opt__row">
              <input type="radio" checked={dodMode === 'standard'} onChange={() => { setDodMode('standard'); markDirty(); }} />
              <div className="tm-opt__title">Standard DPD threshold — portfolio-wide</div>
            </div>
            <div className="tm-opt__desc">All loans at or beyond threshold are Default (combined with status map above).</div>
            {dodMode === 'standard' && (
              <div className="tm-opt__body">
                <div className="tm-opt__inline">
                  <span>DPD threshold:</span>
                  <input className="tm-num" type="number" value={dodDays} min={1}
                         onChange={e => { setDodDays(Number(e.target.value) || 0); markDirty(); }} />
                  <span className="tm-muted">days</span>
                </div>
                <div className="tm-opt__preview">
                  → Default = loans ≥ {dodDays}d DPD + {mappedStatusCount} mapped status{mappedStatusCount !== 1 ? 'es' : ''}
                </div>
              </div>
            )}
          </label>
          <label className={`tm-opt ${dodMode === 'differential' ? 'tm-opt--sel' : ''}`}>
            <div className="tm-opt__row">
              <input type="radio" checked={dodMode === 'differential'} onChange={() => { setDodMode('differential'); markDirty(); }} />
              <div className="tm-opt__title">Differential DPD threshold — per-segment</div>
            </div>
            <div className="tm-opt__desc">Each bin of a chosen dimension gets its own DPD threshold and calibrated matrix.</div>
            {dodMode === 'differential' && (
              <div className="tm-opt__body">
                <div className="tm-opt__inline">
                  <span>Segment cut:</span>
                  <select value={diffCut} onChange={e => { setDiffCut(e.target.value); markDirty(); }}>
                    {Object.keys(FILTER_DIMS).map(k => <option key={k}>{k}</option>)}
                  </select>
                </div>
                <table className="tm-diff-table">
                  <thead><tr><th>Segment bin</th><th>DPD threshold (days)</th><th>Default = DPD threshold + {mappedStatusCount} status{mappedStatusCount !== 1 ? 'es' : ''}</th></tr></thead>
                  <tbody>
                    {FILTER_DIMS[diffCut].map((b, i) => {
                      const v = diffValues[b] ?? 90;
                      return (
                        <tr key={b}>
                          <td className="tm-diff-table__name">{b}</td>
                          <td><input className="tm-num tm-num--sm" type="number" value={v} min={1}
                                     onChange={e => { setDiffValues(d => ({ ...d, [b]: Number(e.target.value) || 0 })); markDirty(); }} /> <span className="tm-muted">days</span></td>
                          <td className="tm-muted">loans ≥ {v}d DPD + mapped statuses</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </label>

          <div style={{ height: 18 }} />
          <div className="tm-sec-label">Cure rate analysis</div>
          <p className="tm-muted" style={{ marginBottom: 10 }}>
            Empirical cure rates per DPD band — % of loans returning to Current within 6 months. The recommended threshold is the first band where the cure rate drops below {10}%.
          </p>
          <div style={{ border: '1px solid var(--ink-150)', borderRadius: 6, overflow: 'hidden' }}>
            <CureRatePanel
              dodDays={dodDays}
              onUseThreshold={(d) => { setDodDays(d); markDirty(); }}
              onUseDifferential={({ dim, values }) => {
                setDodMode('differential');
                setDiffCut(dim);
                setDiffValues(values);
                markDirty();
              }}
            />
          </div>
        </div>
      </section>

      {/* ============ FINALISE ============ */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">3</div>
          <div className="tm-phase__title">Finalise</div>
          <Tag tone="good" className="tm-phase__badge">Calculate PD for the active book</Tag>
        </header>
        <div className="tm-phase__body">
          <p className="tm-muted" style={{ marginBottom: 14 }}>
            Applies the calibrated matrix above to each active loan's current DPD bucket and projects 12-month PD.
            Choose <strong>By segmentation cut</strong> and select one or more dimensions — the output shows <strong>every permutation</strong> of those dimensions' values as a separate segment row.
            For example, Product Type × Orig. Tenure produces 5 × 5 = 25 rows (Agricultural × ≤12m, Agricultural × 13–24m … Vehicle × &gt;60m).
            Output feeds ECL Computation.
          </p>

          <div className="tm-compute-opts" style={{ marginBottom: 20, display: 'flex', gap: 24, padding: 16, background: 'var(--surface-50)', borderRadius: 6 }}>
            <div>
              <div className="tm-opt__title" style={{ fontSize: 13, marginBottom: 8 }}>ECL Computation Basis</div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, marginBottom: 6 }}>
                <input type="radio" checked={calcBasis === 'portfolio'} onChange={() => { setCalcBasis('portfolio'); setPdResults(null); setValResults(null); setTmFinalised(false); }} /> Whole portfolio
              </label>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 13, marginTop: 12 }}>
                <input type="radio" checked={calcBasis === 'segment'} onChange={() => { setCalcBasis('segment'); setPdResults(null); setValResults(null); setTmFinalised(false); }} style={{ marginTop: 4 }} />
                <span style={{ marginTop: 2, marginRight: 8, whiteSpace: 'nowrap' }}>By segmentation cut</span>
                {calcBasis === 'segment' && (
                  <div style={{ flex: 1 }}>
                    <MultiSelect options={Object.keys(FILTER_DIMS)} values={calcCuts} onChange={(v) => { setCalcCuts(v); setPdResults(null); setValResults(null); setTmFinalised(false); }} compact />
                    {(calcCuts.length > 0 || (mobOn && calcMobApplies)) && (() => {
                      const dimCounts = calcCuts.map(d => (FILTER_DIMS[d] || []).length);
                      const labels = [...calcCuts.map(d => `${d} (${(FILTER_DIMS[d] || []).length})`)];
                      if (mobOn && calcMobApplies) {
                        dimCounts.push(mobBins.length);
                        labels.push(`MOB (${mobBins.length})`);
                      }
                      const count = dimCounts.reduce((a, b) => a * b, 1);
                      return (
                        <div className="tm-muted" style={{ fontSize: 10, marginTop: 4 }}>
                          → {count} segment combinations ({labels.join(' × ')})
                          {count > 50 && <span style={{ color: 'var(--warn-700)', marginLeft: 6 }}>⚠ large — consider narrowing to 2 dimensions</span>}
                        </div>
                      );
                    })()}
                  </div>
                )}
              </label>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 13, marginTop: 12 }}>
                <input type="radio" checked={calcBasis === 'cohort'} onChange={() => { setCalcBasis('cohort'); setPdResults(null); setValResults(null); setTmFinalised(false); }} disabled={!cohortSet || cohortSet.length === 0} style={{ marginTop: 4 }} />
                <span style={{ marginTop: 2, marginRight: 8, whiteSpace: 'nowrap', color: (!cohortSet || cohortSet.length === 0) ? 'var(--ink-400)' : undefined }}>By cohort scheme</span>
                {cohortSet && cohortSet.length > 0 ? (
                  <div className="tm-muted" style={{ fontSize: 11, marginTop: 4 }}>
                    {cohortSet.length} cohorts ready · {cohortSet[0].splitDims?.join(' × ') || 'multi-dim'}
                    {' · '}
                    <button type="button" className="tm-linkbtn" onClick={() => { setCohortSet(null); if (calcBasis === 'cohort') setCalcBasis('portfolio'); setPdResults(null); setValResults(null); setTmFinalised(false); }}>
                      Clear cohort scheme
                    </button>
                  </div>
                ) : (
                  <span className="tm-muted" style={{ fontSize: 11, marginTop: 4, fontStyle: 'italic' }}>
                    No cohorts yet — open <strong>Suggest Cohorts → Cohort list</strong> in Phase 1 and click "Use these N cohorts →"
                  </span>
                )}
              </label>
            </div>
            {mobOn && (
              <div>
                <div className="tm-opt__title" style={{ fontSize: 13, marginBottom: 8 }}>MOB Segmentation</div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                  <input type="checkbox" checked={calcMobApplies} onChange={e => setCalcMobApplies(e.target.checked)} />
                  Apply active MOB bins to ECL projection
                </label>
              </div>
            )}
          </div>

          <div className="tm-compute">
            <Button variant="primary" size="lg" onClick={calcPd} disabled={computing || dirty}>
              {computing ? '⚡ Calculating…' : '⚡ Calculate PD'}
            </Button>
            {dirty && <span className="tm-muted" style={{ fontSize: 12 }}>Recompute matrix first.</span>}
          </div>
          {pdResults && pdResults.segments && pdResults.segments.length > 0 && (() => {
            const isSegmentMode = calcBasis === 'segment' && pdResults.segments[0].dimVals;
            const isCohortMode  = calcBasis === 'cohort';
            const headerCols = isSegmentMode
              ? [...calcCuts, ...(mobOn && calcMobApplies ? ['MOB'] : [])]
              : isCohortMode
                ? ['Cohort']
                : ['Segment'];
            const totalLoans = pdResults.segments.reduce((a, s) => a + (s.loans || 0), 0);
            const avgPd = pdResults.segments.reduce((a, s) => a + s.totalPd * (s.loans || 1), 0) / Math.max(1, totalLoans);
            return (
              <div className="tm-results" style={{ marginTop: 16 }}>
                <div className="tm-results__title">
                  <Icon name="check" size={14} /> PD computed — {pdResults.segments.length} segment{pdResults.segments.length === 1 ? '' : 's'} · {totalLoans.toLocaleString()} active loans · feeds ECL Computation (M2-A8)
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="tm-diff-table" style={{ marginTop: 10, minWidth: '100%' }}>
                    <thead>
                      <tr>
                        {headerCols.map(c => <th key={c} style={{ textAlign: 'left' }}>{c}</th>)}
                        <th style={{ textAlign: 'right' }}>Active Loans</th>
                        <th style={{ textAlign: 'right' }}>12M PD</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pdResults.segments.map(seg => {
                        const cols = seg.dimVals || [seg.label];
                        return (
                          <tr key={seg.key}>
                            {cols.map((v, i) => (
                              <td key={i} className={i === 0 ? 'tm-diff-table__name' : ''} style={{ fontSize: 11 }}>{v}</td>
                            ))}
                            <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{seg.loans.toLocaleString()}</td>
                            <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: seg.totalPd > 12 ? 'var(--bad-700)' : seg.totalPd > 8 ? 'var(--warn-700)' : 'var(--ink-900)' }}>{seg.totalPd}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={headerCols.length} style={{ fontWeight: 700 }}>Total · {pdResults.segments.length} combinations</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{totalLoans.toLocaleString()}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--warn-700)' }}>{avgPd.toFixed(1)}% wtd avg</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            );
          })()}

          <div className="tm-finalise-bar">
            <div className="tm-finalise-bar__note" style={{ color: tmFinalised ? 'var(--good-700)' : 'var(--ink-400)' }}>
              {tmFinalised
                ? '✓ Transition Matrix finalised — segment definitions locked · feeds Vintage Curves & ECL'
                : pdResults
                  ? 'Review PD output above before finalising the Transition Matrix.'
                  : 'Calculate PD before finalising.'}
            </div>
            <Button
              variant={tmFinalised ? 'outline' : 'primary'}
              size="lg"
              onClick={() => setTmFinalised(v => !v)}
              disabled={!pdResults || dirty}
            >
              {tmFinalised ? '↺ Re-open for edits' : '⚡ Finalise Transition Matrix'}
            </Button>
          </div>
        </div>
      </section>

      {window.AnalyticsFooterNav && (
        <window.AnalyticsFooterNav
          currentId="tm"
          finalised={tmFinalised}
          onStep={onStep}
          finalisedHint="✓ TM finalised · feeds Vintage Curves & ECL"
          draftHint="Calculate PD and click Finalise to proceed"
        />
      )}

      <Drawer open={!!drawer} data={drawer} onClose={() => setDrawer(null)} />
    </div>
  );
};

Object.assign(window, { TransitionMatrix, MultiSelect });
