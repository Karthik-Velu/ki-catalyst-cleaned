/* global React, Card, Button, Tag, Icon, Tile, FilterBar, DATA, SuggestSegmentsPanel, SuggestCohortsPanel */
// ============ Vintage Curves (M2-A5) ============
// Collection curves + PD inference, 3-phase layout
// Reuses tm-* CSS classes for visual consistency

const { useState, useMemo, useRef, useEffect } = React;

// ---- shared filter dims (same as TM) ----
const VC_FILTER_DIMS = PORTFOLIO_DIMS; // shared source in atoms.jsx
const SEGMENT_DIMS = Object.keys(VC_FILTER_DIMS);

// ---- cohort helpers ----
function quarterlyCohortsFrom(startY, startQ, count) {
  const out = [];
  let y = startY, q = startQ;
  for (let i = 0; i < count; i++) {
    out.push(`${y}-Q${q}`);
    q++; if (q > 4) { q = 1; y++; }
  }
  return out;
}
function monthlyCohortsFrom(startY, startM, count) {
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const out = [];
  let y = startY, m = startM;
  for (let i = 0; i < count; i++) {
    out.push(`${months[m - 1]} ${y}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

const ALL_Q_COHORTS  = quarterlyCohortsFrom(2021, 1, 12);
const ALL_M_COHORTS  = monthlyCohortsFrom(2021, 1, 36);
const TENURE_BANDS   = ['12m','24m','36m','48m'];

const VC_COLORS = [
  '#0ea5e9','#8b5cf6','#f59e0b','#10b981','#f43f5e',
  '#3b82f6','#14b8a6','#84cc16','#a855f7','#ec4899',
  '#6366f1','#22d3ee'
];

// ---- realistic curve generation ----
// Uses a logistic with initial lag, mid-acceleration, terminal plateau
function genRealisticCurve(maxMob, opts = {}) {
  const {
    terminal = 95,   // asymptote %
    k = 0.22,        // steepness
    midpoint = 0.45, // inflection as fraction of maxMob
    noise = 0.4,
    seed = 0,
  } = opts;
  const pts = [];
  const mid = maxMob * midpoint;
  for (let m = 0; m <= maxMob; m++) {
    // logistic function
    const raw = terminal / (1 + Math.exp(-k * (m - mid)));
    // deterministic noise from seed
    const n = Math.sin(m * 3.7 + seed * 11) * noise + Math.cos(m * 1.3 + seed * 7) * noise * 0.5;
    pts.push({ mob: m, cum: Math.max(0, raw + n) });
  }
  // compute month-on-month slopes for plateau detection
  for (let i = 1; i < pts.length; i++) {
    pts[i].slope = pts[i].cum - pts[i - 1].cum;
  }
  pts[0].slope = 0;
  return pts;
}

// ---- AC3: plateau detection ----
function detectPlateau(pts) {
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    if (Math.abs(pts[i].slope) < 0.15) run++;
    else run = 0;
    if (run >= 3) return { month: i - 2, val: pts[i - 2].cum };
  }
  return null;
}

// ---- MultiSelect (reuse exact tm.jsx pattern via CSS classes) ----
const VcMultiSelect = ({ label, options, values, onChange, compact = false }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    const close = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const toggle = (v) => values.includes(v) ? onChange(values.filter(x => x !== v)) : onChange([...values, v]);
  const clear = (e) => { e.stopPropagation(); onChange([]); };
  const remove = (v, e) => { e.stopPropagation(); onChange(values.filter(x => x !== v)); };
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


// ---- Validation strip (matches TM pattern) ----
const VcValidationStrip = ({ curveMode, activeFilterCount, valResults, onRun }) => {
  const [running, setRunning] = useState(false);
  const [valPeriod, setValPeriod] = useState(12);

  const click = () => {
    setRunning(true);
    setTimeout(() => { setRunning(false); onRun(valPeriod); }, 800);
  };

  const isCollection = curveMode === 'collection';
  const metricLabel = isCollection ? 'Cum. collection efficiency' : 'Cum. default rate';
  const rows = valResults?.rows;

  return (
    <div className="tm-val">
      <div className="tm-val__head">
        <div>
          <div className="tm-val__title">Validation — predicted vs actual (test set)</div>
          <div className="tm-val__sub">
            1,648 loans held out · {rows ? `${rows.length} segment / cohort row${rows.length !== 1 ? 's' : ''}` : `${activeFilterCount} filter${activeFilterCount !== 1 ? 's' : ''} active`}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <select value={valPeriod} onChange={e => setValPeriod(Number(e.target.value))} style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)' }}>
            <option value={12}>12 months forward</option>
            <option value={18}>18 months forward</option>
            <option value={24}>24 months forward</option>
          </select>
          <Button variant={valResults ? 'outline' : 'primary'} size="sm" onClick={click} disabled={running}>
            {running ? 'Running…' : valResults ? '↻ Re-run validation' : '▶ Run validation'}
          </Button>
        </div>
      </div>
      {valResults && (
        <div style={{ maxHeight: rows && rows.length > 8 ? 320 : 'none', overflowY: rows && rows.length > 8 ? 'auto' : 'visible' }}>
          <table className="tm-val__table">
            <thead>
              <tr>
                <th>{rows ? 'Segment / cohort' : metricLabel}</th>
                <th>Predicted</th>
                <th>Actual</th>
                <th>Std. dev</th>
              </tr>
            </thead>
            <tbody>
              {rows ? rows.map(r => (
                <tr key={r.key}>
                  <td className="tm-val__bucket">{r.label}</td>
                  <td className="mono">{r.predicted.toFixed(2)}%</td>
                  <td className="mono">{r.actual.toFixed(2)}%</td>
                  <td className="mono tm-muted">±{r.std.toFixed(2)}%</td>
                </tr>
              )) : (
                <tr>
                  <td className="tm-val__bucket">At end of period ({valResults.period}m)</td>
                  <td className="mono">{valResults.predicted.toFixed(2)}%</td>
                  <td className="mono">{valResults.actual.toFixed(2)}%</td>
                  <td className="mono tm-muted">±{valResults.std.toFixed(2)}%</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};


// =============== MAIN COMPONENT ===============

const VintageCurves = ({ onStep } = {}) => {
  // ---- Phase 1 state ----
  const [filters, setFilters] = useState(() => Object.fromEntries(SEGMENT_DIMS.map(k => [k, []])));
  const [curveMode, setCurveMode] = useState('collection'); // 'collection' | 'pd'
  const [viewMode, setViewMode] = useState('cohort');       // 'tenure' | 'cohort'
  const [selectedTenure, setSelectedTenure] = useState('24m');
  const [selectedCohorts, setSelectedCohorts] = useState(['2022-Q1','2022-Q2','2022-Q3','2022-Q4']);
  const [hoverCurve, setHoverCurve] = useState(null);
  const [valResults, setValResults] = useState(null);

  // ---- Phase 2 state ----
  const [outputMode, setOutputMode] = useState('collection'); // 'collection' | 'pd'
  const [cohortGranul, setCohortGranul] = useState('quarterly');
  const [includedCohorts, setIncludedCohorts] = useState(ALL_Q_COHORTS.slice(4)); // default: 2022 onwards

  // ---- Phase 3 state ----
  const [segCuts, setSegCuts] = useState(['Orig. Tenure']);
  const [computed, setComputed] = useState(false);
  const [computing, setComputing] = useState(false);
  const [vcFinalised, setVcFinalised] = useState(false);

  // Suggest segments panel
  const [suggestOpen, setSuggestOpen] = useState(false);
  // Suggest cohorts panel
  const [cohortsOpen, setCohortsOpen] = useState(false);
  // Cohort scheme (when applied) + auto-validate trigger
  const [cohortSet, setCohortSet] = useState(null);
  const [pendingAutoValidate, setPendingAutoValidate] = useState(false);

  // granularity-aware cohort list
  const cohortList = cohortGranul === 'quarterly' ? ALL_Q_COHORTS : ALL_M_COHORTS;

  const activeFilterCount = Object.values(filters).reduce((a, v) => a + (v.length > 0 ? 1 : 0), 0);

  // ---- Generate curves for Phase 1 chart ----
  const curvesData = useMemo(() => {
    const tLen = parseInt(selectedTenure, 10) || 24;
    const isPd = curveMode === 'pd';
    const curves = [];

    if (viewMode === 'cohort') {
      selectedCohorts.forEach((cid, i) => {
        const hash = cid.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
        const terminal = isPd ? 7 + (hash % 6) : 90 + (hash % 8);
        const k = isPd ? 0.18 + (hash % 5) * 0.01 : 0.20 + (hash % 4) * 0.01;
        const mid = 0.38 + (hash % 10) * 0.015;
        const pts = genRealisticCurve(tLen, { terminal, k, midpoint: mid, noise: 0.3, seed: hash });
        const plateau = detectPlateau(pts);
        curves.push({ id: cid, color: VC_COLORS[i % VC_COLORS.length], pts, plateau, maxMob: tLen });
      });
    } else {
      TENURE_BANDS.forEach((t, i) => {
        const months = parseInt(t, 10);
        const terminal = isPd ? 8 + i * 2 : 97 - i * 3;
        const k = isPd ? 0.16 + i * 0.015 : 0.22 - i * 0.01;
        const pts = genRealisticCurve(months, { terminal, k, midpoint: 0.42, noise: 0.25, seed: i * 17 });
        const plateau = detectPlateau(pts);
        curves.push({ id: t, color: VC_COLORS[i % VC_COLORS.length], pts, plateau, maxMob: months });
      });
    }
    return curves;
  }, [curveMode, viewMode, selectedTenure, selectedCohorts]);

  // ---- SVG chart layout ----
  const W = 760; const H = 320;
  const pad = { t: 16, r: 50, b: 28, l: 46 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;

  const maxMob = useMemo(() => Math.max(...curvesData.map(c => c.maxMob), 12), [curvesData]);
  const maxY = curveMode === 'pd' ? 25 : 105;
  const xToPx = (m) => pad.l + (m / maxMob) * plotW;
  const yToPx = (v) => pad.t + plotH - (v / maxY) * plotH;

  // Y grid ticks
  const yTicks = curveMode === 'pd'
    ? [0, 5, 10, 15, 20, 25]
    : [0, 20, 40, 60, 80, 100];

  // X ticks — every 4 months
  const xTicks = [];
  for (let m = 0; m <= maxMob; m += 4) xTicks.push(m);

  // ---- finalise table: full cross-product of all selected segCuts dims ----
  const finaliseRows = useMemo(() => {
    if (!computed) return [];
    const dims = segCuts.length > 0 ? segCuts : ['Orig. Tenure'];
    // Build cartesian product of every dim's values
    const dimValGroups = dims.map(d => VC_FILTER_DIMS[d] || ['All']);
    let combos = [[]];
    dimValGroups.forEach(vals => {
      combos = combos.flatMap(combo => vals.map(v => [...combo, v]));
    });
    return combos.map((combo, idx) => {
      // deterministic seed from values
      const seed = Math.abs(combo.reduce((h, v) => (h * 131 + v.charCodeAt(0)) | 0, idx + 1));
      const loans = 400 + (seed % 2800);
      const eclKes = loans * (0.04 + (seed % 8) * 0.005);
      const lossRate = ((eclKes / (loans * 0.05)) * 100).toFixed(1);
      const isPd = outputMode === 'pd';
      const val = isPd
        ? (5 + (seed % 12) + (seed % 3) * 0.3).toFixed(1)
        : eclKes.toFixed(0);
      return {
        segVals: combo,   // one value per dim, parallel to segCuts
        loans,
        value: isPd ? `${val}%` : `KES ${(Number(val) / 1000).toFixed(1)}m`,
        lossRate: isPd ? null : `${lossRate}%`,
      };
    });
  }, [computed, segCuts, outputMode]);

  const runCompute = () => {
    setComputing(true);
    setTimeout(() => { setComputing(false); setComputed(true); }, 1200);
  };

  // Auto-run validation when a Suggest "Use" action lands new segments/cohorts
  useEffect(() => {
    if (!pendingAutoValidate) return;
    setPendingAutoValidate(false);
    const period = 12;
    const base = curveMode === 'pd' ? 8.3 : 93.5;
    const shift = activeFilterCount * 0.4;
    if (cohortSet && cohortSet.length > 0) {
      const rows = cohortSet.map((c, i) => {
        const h = ((c.id || c.label || '').charCodeAt(0) * 31 + i * 7) >>> 0;
        const pred = Math.max(0.5, base + shift + ((h % 30) - 15) * 0.25);
        const act  = pred + ((h % 13) - 6) * 0.22;
        return { key: c.id || `c-${i}`, label: c.label, predicted: pred, actual: act, std: 0.7 + (h % 8) * 0.04 };
      });
      setValResults({ period, rows });
    } else if (segCuts && segCuts.length > 0) {
      const dimValGroups = segCuts.map(d => VC_FILTER_DIMS[d] || ['All']);
      let combos = [[]];
      dimValGroups.forEach(vals => { combos = combos.flatMap(combo => vals.map(v => [...combo, v])); });
      const rows = combos.map((combo, i) => {
        const key = combo.join('|') + '|' + i;
        const h = Math.abs(key.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, i + 1));
        const pred = Math.max(0.5, base + shift + ((h % 24) - 12) * 0.3);
        const act  = pred + ((h % 11) - 5) * 0.25;
        return { key, label: combo.join(' · '), predicted: pred, actual: act, std: 0.7 + (h % 8) * 0.04 };
      });
      setValResults({ period, rows });
    }
  }, [pendingAutoValidate, cohortSet, segCuts, curveMode, activeFilterCount]);

  return (
    <div className="tm">
      <FilterBar pageId="lta-vintage" />
      {/* ---- strip ---- */}
      <div className="tm-strip">
        <div className="tm-strip__item"><div className="tm-strip__label">Source</div><div className="tm-strip__value">Matured book</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Mode</div><div className="tm-strip__value">{curveMode === 'pd' ? 'PD Inference' : 'Collection'}</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">View</div><div className="tm-strip__value">{viewMode === 'cohort' ? `${selectedCohorts.length} cohorts · ${selectedTenure}` : `${TENURE_BANDS.length} tenures`}</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Filters</div><div className="tm-strip__value">{activeFilterCount > 0 ? `${activeFilterCount} dims active` : 'None'}</div></div>
        <div className="tm-strip__status">{computed ? '✓ Computed' : '● Ready'}</div>
      </div>

      {/* ==================== PHASE 1 ==================== */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">1</div>
          <div className="tm-phase__title">Explore</div>
          <Tag tone="info" className="tm-phase__badge">Visual only · matured book</Tag>
          <div className="tm-phase__right">
            <Button variant={suggestOpen ? 'primary' : 'outline'} size="sm" onClick={() => setSuggestOpen(v => !v)}>
              {suggestOpen ? '✕ Hide suggestions' : '✨ Suggest segments'}
            </Button>
            <Button variant={cohortsOpen ? 'primary' : 'outline'} size="sm" icon="sparkles" onClick={() => setCohortsOpen(v => !v)}>
              {cohortsOpen ? '✕ Hide cohorts' : 'Suggest Cohorts'}
            </Button>
            <div className="tm-seg">
              <button type="button" className={curveMode === 'collection' ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => setCurveMode('collection')}>Collection</button>
              <button type="button" className={curveMode === 'pd' ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => setCurveMode('pd')}>PD Inference</button>
            </div>
          </div>
        </header>
        <div className="tm-phase__body">
          {/* Filter bar — TM pattern */}
          <div className="tm-filters">
            <div className="tm-filters__head-static">
              <div>
                <span className="tm-filters__title">Segmentation filters</span>
                <span className="tm-filters__hint">8 dimensions · multi-select · {activeFilterCount} active</span>
              </div>
              {activeFilterCount > 0 && (
                <button type="button" className="tm-linkbtn" onClick={() => setFilters(Object.fromEntries(SEGMENT_DIMS.map(k => [k, []])))}>Clear all filters</button>
              )}
            </div>
            <div className="tm-filters__grid">
              {Object.entries(VC_FILTER_DIMS)
                .map(([label, opts]) => (
                <VcMultiSelect key={label} label={label} options={opts} values={filters[label] || []} onChange={(vals) => setFilters(f => ({ ...f, [label]: vals }))} />
              ))}
            </div>
          </div>

          <SuggestSegmentsPanel
            open={suggestOpen}
            onClose={() => setSuggestOpen(false)}
            dims={VC_FILTER_DIMS}
            metricLabel={curveMode === 'pd' ? 'Cum. default rate' : 'Cum. collection efficiency'}
            metricUnit="%"
            higherIsBetter={curveMode === 'collection'}
            portfolioBaseline={curveMode === 'pd' ? 12.4 : 88.6}
            contextSeed={`vc:${curveMode}`}
            onUseSuggestion={(s) => {
              setSegCuts(s.dims);
              setCohortSet(null);
              setComputed(false); setVcFinalised(false);
              setSuggestOpen(false);
              setPendingAutoValidate(true);
            }}
          />

          <SuggestCohortsPanel
            open={cohortsOpen}
            onClose={() => setCohortsOpen(false)}
            dims={VC_FILTER_DIMS}
            metricLabel={curveMode === 'pd' ? 'Cum. default rate' : 'Cum. collection efficiency'}
            metricUnit="%"
            higherIsBetter={curveMode === 'collection'}
            portfolioBaseline={curveMode === 'pd' ? 12.4 : 88.6}
            contextSeed={`vc-cohorts:${curveMode}`}
            totalLoans={4200}
            onUseSuggestion={(s) => {
              if (s.mode === 'cohorts') {
                setCohortSet(s.cohorts);
                setSegCuts(s.splitDims || []);
              } else {
                setSegCuts(s.dims);
                setCohortSet(null);
              }
              setComputed(false); setVcFinalised(false);
              setCohortsOpen(false);
              setPendingAutoValidate(true);
            }}
          />

          {/* Chart card */}
          <Card
            title={curveMode === 'collection' ? 'Cumulative collection rate (%)' : 'Cumulative default rate (%)'}
            sub="Hover any curve to see ULR plateau (dashed). Curves computed on matured book only."
            actions={
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <div className="tm-seg">
                  <button type="button" className={viewMode === 'tenure' ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => setViewMode('tenure')}>By Tenure</button>
                  <button type="button" className={viewMode === 'cohort' ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => setViewMode('cohort')}>By Cohort</button>
                </div>
                {viewMode === 'cohort' && (
                  <>
                    <div className="tm-seg">
                      {['12m','24m','36m'].map(t => (
                        <button key={t} type="button" className={selectedTenure === t ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => setSelectedTenure(t)}>{t}</button>
                      ))}
                    </div>
                    <div style={{ width: 190 }}>
                      <VcMultiSelect options={ALL_Q_COHORTS} values={selectedCohorts} onChange={setSelectedCohorts} compact />
                    </div>
                  </>
                )}
              </div>
            }
          >
            <div style={{ position: 'relative', width: '100%', height: H, background: '#fafafa', border: '1px solid var(--ink-100)', borderRadius: 6, overflow: 'visible' }}>
              <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} style={{ overflow: 'visible' }}>
                {/* Y grid */}
                {yTicks.map(t => (
                  <g key={t}>
                    <line x1={pad.l} x2={W - pad.r} y1={yToPx(t)} y2={yToPx(t)} stroke="var(--ink-100)" strokeDasharray="3 3" />
                    <text x={pad.l - 6} y={yToPx(t) + 3} fontSize="9" fill="var(--ink-400)" textAnchor="end" fontFamily="var(--font-mono)">{t}%</text>
                  </g>
                ))}
                {/* X ticks */}
                {xTicks.map(m => (
                  <text key={m} x={xToPx(m)} y={H - pad.b + 14} fontSize="9" fill="var(--ink-400)" textAnchor="middle" fontFamily="var(--font-mono)">{m}</text>
                ))}
                <text x={W / 2} y={H - 2} fontSize="9" fill="var(--ink-400)" textAnchor="middle">Months on book</text>

                {/* Curves */}
                {curvesData.map(c => {
                  const isHov = hoverCurve === c.id;
                  const dimmed = hoverCurve && !isHov;
                  const stroke = c.color;
                  const d = c.pts
                    .filter(p => p.mob <= c.maxMob)
                    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xToPx(p.mob).toFixed(1)},${yToPx(p.cum).toFixed(1)}`)
                    .join(' ');
                  return (
                    <g key={c.id} style={{ transition: 'opacity 0.15s' }} opacity={dimmed ? 0.2 : 1}>
                      <path d={d} fill="none" stroke={stroke} strokeWidth={isHov ? 2.5 : 1.6} strokeLinecap="round" strokeLinejoin="round"
                        style={{ cursor: 'pointer' }}
                        onMouseEnter={() => setHoverCurve(c.id)} onMouseLeave={() => setHoverCurve(null)} />
                      {/* AC3: plateau line on hover */}
                      {isHov && c.plateau && (
                        <>
                          <line x1={pad.l} x2={W - pad.r} y1={yToPx(c.plateau.val)} y2={yToPx(c.plateau.val)}
                            stroke={stroke} strokeWidth={1} strokeDasharray="5 3" />
                          <text x={W - pad.r + 4} y={yToPx(c.plateau.val) + 3} fontSize="9" fontWeight="700"
                            fill={stroke} fontFamily="var(--font-mono)">
                            {c.plateau.val.toFixed(1)}% ULR
                          </text>
                        </>
                      )}
                      {/* Endpoint dot */}
                      {c.pts.length > 0 && (() => {
                        const last = c.pts[c.pts.length - 1];
                        return <circle cx={xToPx(last.mob)} cy={yToPx(last.cum)} r={isHov ? 4 : 2.5} fill={stroke} />;
                      })()}
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Legend */}
            <div className="tm-legend" style={{ marginTop: 12 }}>
              {curvesData.map(c => (
                <span key={c.id} style={{ cursor: 'pointer', opacity: hoverCurve && hoverCurve !== c.id ? 0.35 : 1, display: 'flex', alignItems: 'center', gap: 5 }}
                  onMouseEnter={() => setHoverCurve(c.id)} onMouseLeave={() => setHoverCurve(null)}>
                  <i style={{ background: c.color }} />
                  {c.id}
                  {c.plateau && <span style={{ fontSize: 9, color: 'var(--ink-400)', fontFamily: 'var(--font-mono)' }}>ULR {c.plateau.val.toFixed(1)}%</span>}
                </span>
              ))}
            </div>

            {/* Validation strip */}
            <VcValidationStrip curveMode={curveMode} activeFilterCount={activeFilterCount} valResults={valResults} onRun={(period) => {
              const base = curveMode === 'pd' ? 8.3 : 93.5;
              const shift = (period - 12) * 0.3 + activeFilterCount * 0.4;
              // Multi-row when cohorts or per-segment cuts are active
              if (cohortSet && cohortSet.length > 0) {
                const rows = cohortSet.map((c, i) => {
                  const h = ((c.id || c.label || '').charCodeAt(0) * 31 + i * 7) >>> 0;
                  const pred = Math.max(0.5, base + shift + ((h % 30) - 15) * 0.25);
                  const act  = pred + ((h % 13) - 6) * 0.22;
                  return { key: c.id || `c-${i}`, label: c.label, predicted: pred, actual: act, std: 0.7 + (h % 8) * 0.04 };
                });
                setValResults({ period, rows });
              } else if (segCuts && segCuts.length > 0) {
                // expand per-segment-dim values into rows
                const dimValGroups = segCuts.map(d => VC_FILTER_DIMS[d] || ['All']);
                let combos = [[]];
                dimValGroups.forEach(vals => { combos = combos.flatMap(combo => vals.map(v => [...combo, v])); });
                const rows = combos.map((combo, i) => {
                  const key = combo.join('|') + '|' + i;
                  const h = Math.abs(key.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, i + 1));
                  const pred = Math.max(0.5, base + shift + ((h % 24) - 12) * 0.3);
                  const act  = pred + ((h % 11) - 5) * 0.25;
                  return { key, label: combo.join(' · '), predicted: pred, actual: act, std: 0.7 + (h % 8) * 0.04 };
                });
                setValResults({ period, rows });
              } else {
                const pred = base + shift;
                const act = pred + ((activeFilterCount + 1) % 5 - 2) * 0.6;
                setValResults({ predicted: pred, actual: act, std: 0.74, period });
              }
            }} />
          </Card>
        </div>
      </section>

      {/* ==================== PHASE 2 ==================== */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">2</div>
          <div className="tm-phase__title">Configure</div>
          <Tag tone="amber" className="tm-phase__badge">Cohort definition · matching rules · observation window</Tag>
        </header>
        <div className="tm-phase__body">
          {/* Row 1: output mode + cohort definition */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 28, marginBottom: 20 }}>
            <div>
              <div className="tm-sec-label">Output mode</div>
              <p className="tm-muted" style={{ marginBottom: 10 }}>
                Which curves feed the downstream Active Book models?
              </p>
              <label className={`tm-opt ${outputMode === 'collection' ? 'tm-opt--sel' : ''}`}>
                <div className="tm-opt__row">
                  <input type="radio" checked={outputMode === 'collection'} onChange={() => setOutputMode('collection')} />
                  <div className="tm-opt__title">Collection rates → direct ECL</div>
                </div>
                <div className="tm-opt__desc">Terminal collection rate from matured curves estimates ECL directly (no PD/LGD separation).</div>
              </label>
              <label className={`tm-opt ${outputMode === 'pd' ? 'tm-opt--sel' : ''}`}>
                <div className="tm-opt__row">
                  <input type="radio" checked={outputMode === 'pd'} onChange={() => setOutputMode('pd')} />
                  <div className="tm-opt__title">PD inference</div>
                </div>
                <div className="tm-opt__desc">Residual PD read from cumulative default rate curves at current MOB. Default definition inherited from TM.</div>
              </label>
            </div>

            <div>
              <div className="tm-sec-label">Cohort definition</div>
              <p className="tm-muted" style={{ marginBottom: 10 }}>
                Set granularity and select which origination cohorts to include in curve construction.
              </p>
              <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                <div className="tm-seg">
                  <button type="button" className={cohortGranul === 'quarterly' ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => { setCohortGranul('quarterly'); setIncludedCohorts(ALL_Q_COHORTS.slice(4)); }}>Quarterly</button>
                  <button type="button" className={cohortGranul === 'monthly' ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => { setCohortGranul('monthly'); setIncludedCohorts(ALL_M_COHORTS.slice(12)); }}>Monthly</button>
                </div>
              </div>
              <div className="tm-muted" style={{ marginBottom: 6 }}>Include / exclude specific cohorts (AC4):</div>
              <VcMultiSelect label="Included cohorts" options={cohortList} values={includedCohorts} onChange={setIncludedCohorts} />
            </div>
          </div>

          {/* Default definition (read-only from TM) */}
          <div style={{ marginTop: 20, padding: '10px 14px', background: 'var(--ink-50)', border: '1px solid var(--ink-150)', borderRadius: 6 }}>
            <div className="tm-sec-label" style={{ marginBottom: 4 }}>Default definition (inherited from Transition Matrix — read-only)</div>
            <div className="tm-muted">DPD ≥ 90 days + 4 mapped statuses (WRITTEN_OFF, REPOSSESSED, LEGAL, FRAUD). Edit in M2-A4 Transition Matrix.</div>
          </div>
        </div>
      </section>

      {/* ==================== PHASE 3 ==================== */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">3</div>
          <div className="tm-phase__title">Finalise</div>
          <Tag tone="good" className="tm-phase__badge">{outputMode === 'pd' ? 'PD prediction' : 'ECL estimate'} for Active Book</Tag>
        </header>
        <div className="tm-phase__body">
          <>
              <p className="tm-muted" style={{ marginBottom: 14 }}>
                Apply matured book curves to the active book. Select the segmentation cuts by which predictions are shown — each unique combination generates a row with loan count and estimated {outputMode === 'pd' ? 'residual PD' : 'ECL'}.
              </p>

              {/* Segment cuts for output */}
              <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start', marginBottom: 16, padding: 14, background: 'var(--surface-50)', borderRadius: 6 }}>
                <div>
                  <div className="tm-opt__title" style={{ fontSize: 12, marginBottom: 8 }}>Prediction segmentation cuts</div>
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12 }}>
                    <span style={{ marginTop: 3, whiteSpace: 'nowrap' }}>Show by:</span>
                    <div style={{ flex: 1, maxWidth: 340 }}>
                      <VcMultiSelect options={SEGMENT_DIMS} values={segCuts} onChange={(v) => { setSegCuts(v); setComputed(false); setVcFinalised(false); }} compact />
                    </div>
                  </label>
                </div>
              </div>

              <div className="tm-compute">
                <Button variant="primary" size="lg" onClick={runCompute} disabled={computing}>
                  {computing ? '⚡ Computing…' : `⚡ Compute ${outputMode === 'pd' ? 'PD' : 'ECL'}`}
                </Button>
              </div>

              {computed && (
                <div className="tm-results" style={{ marginTop: 16 }}>
                  <div className="tm-results__title">
                    <Icon name="check" size={14} />
                    {outputMode === 'pd' ? 'PD' : 'ECL'} computed — {finaliseRows.length} segment combinations · {finaliseRows.reduce((a, r) => a + r.loans, 0).toLocaleString()} active loans
                  </div>
                  {finaliseRows.length > 50 && (
                    <div className="tm-muted" style={{ fontSize: 11, marginTop: 6, padding: '6px 10px', background: 'var(--warn-50)', border: '1px solid var(--warn-200)', borderRadius: 4 }}>
                      ⚠ {finaliseRows.length} combinations is large — consider narrowing to 2 dimensions for the finalise cut.
                    </div>
                  )}
                  <div style={{ overflowX: 'auto' }}>
                    <table className="tm-diff-table" style={{ marginTop: 10 }}>
                      <thead>
                        <tr>
                          {(segCuts.length > 0 ? segCuts : ['Segment']).map((d, i) => (
                            <th key={d} style={{ textAlign: 'left' }}>{d}</th>
                          ))}
                          <th style={{ textAlign: 'right' }}>Active Loans</th>
                          {outputMode !== 'pd' && <th style={{ textAlign: 'right' }}>Loss Rate</th>}
                          <th style={{ textAlign: 'right' }}>{outputMode === 'pd' ? 'Residual PD' : 'Predicted ECL'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {finaliseRows.map((r, i) => (
                          <tr key={i}>
                            {r.segVals.map((v, j) => (
                              <td key={j} className={j === 0 ? 'tm-diff-table__name' : ''} style={{ fontSize: 11 }}>{v}</td>
                            ))}
                            <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{r.loans.toLocaleString()}</td>
                            {outputMode !== 'pd' && <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--warn-700)' }}>{r.lossRate}</td>}
                            <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: outputMode === 'pd' ? 'var(--warn-700)' : 'var(--ink-900)' }}>{r.value}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={segCuts.length || 1} style={{ fontWeight: 700 }}>
                            Total · {finaliseRows.length} combinations
                          </td>
                          <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{finaliseRows.reduce((a, r) => a + r.loans, 0).toLocaleString()}</td>
                          {outputMode !== 'pd' && <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--warn-700)' }}>
                            {(finaliseRows.reduce((a, r) => a + parseFloat(r.lossRate), 0) / finaliseRows.length).toFixed(1)}% avg
                          </td>}
                          <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700, color: outputMode === 'pd' ? 'var(--warn-700)' : 'var(--ink-900)' }}>
                            {outputMode === 'pd'
                              ? `${(finaliseRows.reduce((a, r) => a + parseFloat(r.value), 0) / finaliseRows.length).toFixed(1)}% avg`
                              : `KES ${(finaliseRows.reduce((a, r) => a + parseFloat(r.value.replace(/[^0-9.]/g, '')), 0)).toFixed(1)}m`
                            }
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                </div>
              )}

              <div className="tm-finalise-bar">
                <div className="tm-finalise-bar__note" style={{ color: vcFinalised ? 'var(--good-700)' : 'var(--ink-400)' }}>
                  {vcFinalised
                    ? '✓ Vintage Curves finalised — segment definitions locked · feeds LGD & ECL'
                    : computed
                      ? 'Review output above before finalising Vintage Curves.'
                      : `Compute ${outputMode === 'pd' ? 'PD' : 'ECL'} before finalising.`}
                </div>
                <Button
                  variant={vcFinalised ? 'outline' : 'primary'}
                  size="lg"
                  onClick={() => setVcFinalised(v => !v)}
                  disabled={!computed}
                >
                  {vcFinalised ? '↺ Re-open for edits' : '⚡ Finalise Vintage Curves'}
                </Button>
              </div>
          </>
        </div>
      </section>

      {window.AnalyticsFooterNav && (
        <window.AnalyticsFooterNav
          currentId="vintage"
          finalised={vcFinalised}
          onStep={onStep}
          finalisedHint="✓ Vintage Curves finalised · feeds LGD & ECL"
          draftHint="Compute and Finalise Vintage Curves to proceed"
        />
      )}
    </div>
  );
};

Object.assign(window, { VintageCurves });
