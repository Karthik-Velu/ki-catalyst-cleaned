/* global React, Card, Banner, Button, Tag, Icon, Tile, FilterBar, DATA, MultiSelect, SuggestSegmentsPanel, SuggestCohortsPanel, LGD_FILTER_DIMS, PORTFOLIO_DIMS */
// ============ LGD Configuration (M2-A7) ============
// Recovery curves → Flat/Segmented LGD → Finalise
// Reuses tm-* CSS classes for visual consistency
// Note: useState, useMemo, useRef, useEffect already destructured from React in vintage_curves.jsx

const LGD_SEGMENT_DIMS = LGD_FILTER_DIMS; // shared source in atoms.jsx
const LGD_SEG_KEYS = Object.keys(LGD_SEGMENT_DIMS);

// ---- mock recovery curve generator ----
// Logistic/asymptotic: recovery starts fast, decelerates to a terminal rate
function genRecoveryCurve(terminalRate, steepness, maxMonth) {
  const pts = [];
  for (let m = 0; m <= maxMonth; m++) {
    const rate = terminalRate * (1 - Math.exp(-steepness * m));
    pts.push({ month: m, rate: Math.min(rate, terminalRate) });
  }
  return pts;
}

// ---- per-segment mock data ----
function genSegmentRecoveryData(segDim) {
  const vals = LGD_SEGMENT_DIMS[segDim] || [];
  return vals.map((v, i) => {
    const seed = (v.charCodeAt(0) * 31 + i * 17) % 100;
    const writeOffs = 8 + seed % 120;
    const termRate = 0.22 + (seed % 40) * 0.01;
    const steepness = 0.06 + (seed % 10) * 0.008;
    return {
      label: v,
      writeOffs,
      terminalRate: termRate,
      steepness,
      isThin: writeOffs < 20,
      isSuppressed: writeOffs < 5,
      curve: genRecoveryCurve(termRate, steepness, 48),
      color: `oklch(0.65 0.15 ${(i * 360 / vals.length + 30) % 360})`,
    };
  });
}

// ---- Color palette for curves ----
const RECOVERY_COLORS = [
  'oklch(0.65 0.17 145)', 'oklch(0.6 0.16 30)', 'oklch(0.62 0.15 260)',
  'oklch(0.58 0.14 340)', 'oklch(0.63 0.16 200)', 'oklch(0.55 0.12 80)',
  'oklch(0.68 0.13 100)', 'oklch(0.57 0.15 310)', 'oklch(0.64 0.14 50)',
];

// Portfolio-level mock
const PORTFOLIO_WRITE_OFFS = 280;
const PORTFOLIO_TERMINAL_RATE = 0.38;
const PORTFOLIO_STEEPNESS = 0.08;
const PORTFOLIO_CURVE = genRecoveryCurve(PORTFOLIO_TERMINAL_RATE, PORTFOLIO_STEEPNESS, 48);
const HAS_RECOVERY_DATA = true; // toggle false for empty state

// ---- Backend-recommended LGD (model-driven) ----
const RECOMMENDED_LGD = ((1 - PORTFOLIO_TERMINAL_RATE) * 100).toFixed(1); // 62.0%
const RECOMMENDED_CONFIDENCE = 0.85; // 0..1 — model confidence band
const RECOMMENDED_BASIS = `${PORTFOLIO_WRITE_OFFS} write-offs · 48m recovery window · 18% discount`;

// ---- MOB-at-default histogram ----
// Deterministic distribution of months-on-book when each write-off loan first
// hit the default threshold. Peak in months 13-24 reflects typical seasoning.
const MOB_AT_DEFAULT_BINS = [
  { label: '0–3m',   loans: 8,  color: 'oklch(0.7 0.14 30)' },
  { label: '4–6m',   loans: 22, color: 'oklch(0.68 0.14 50)' },
  { label: '7–12m',  loans: 64, color: 'oklch(0.66 0.14 80)' },
  { label: '13–24m', loans: 96, color: 'oklch(0.6 0.16 25)' },
  { label: '25–36m', loans: 58, color: 'oklch(0.65 0.13 100)' },
  { label: '36m+',   loans: 32, color: 'oklch(0.6 0.13 145)' },
];

// ---- MOB-at-default histogram component ----
const MobAtDefaultChart = () => {
  const W = 540, H = 200;
  const pad = { t: 14, r: 16, b: 32, l: 38 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const total = MOB_AT_DEFAULT_BINS.reduce((a, b) => a + b.loans, 0);
  const maxLoans = Math.max(...MOB_AT_DEFAULT_BINS.map(b => b.loans));
  const barW = plotW / MOB_AT_DEFAULT_BINS.length - 8;
  const yTicks = [0, 25, 50, 75, 100];
  const peak = MOB_AT_DEFAULT_BINS.reduce((m, b) => b.loans > m.loans ? b : m, MOB_AT_DEFAULT_BINS[0]);

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxWidth: W, height: 'auto' }}>
        {yTicks.map(t => (
          <g key={t}>
            <line x1={pad.l} y1={pad.t + plotH - (t / 100) * plotH} x2={pad.l + plotW} y2={pad.t + plotH - (t / 100) * plotH} stroke="var(--ink-100)" strokeDasharray="2 3" />
            <text x={pad.l - 6} y={pad.t + plotH - (t / 100) * plotH + 3} fontSize="9" fill="var(--ink-400)" textAnchor="end" fontFamily="var(--font-mono)">{t}</text>
          </g>
        ))}
        {MOB_AT_DEFAULT_BINS.map((b, i) => {
          const x = pad.l + i * (plotW / MOB_AT_DEFAULT_BINS.length) + 4;
          const h = (b.loans / 100) * plotH;
          const y = pad.t + plotH - h;
          return (
            <g key={b.label}>
              <rect x={x} y={y} width={barW} height={h} fill={b.color} rx={2} />
              <text x={x + barW / 2} y={y - 4} fontSize="9" fill="var(--ink-700)" textAnchor="middle" fontFamily="var(--font-mono)" fontWeight="700">{b.loans}</text>
              <text x={x + barW / 2} y={H - pad.b + 14} fontSize="9" fill="var(--ink-500)" textAnchor="middle">{b.label}</text>
            </g>
          );
        })}
        <text x={W / 2} y={H - 2} fontSize="9" fill="var(--ink-400)" textAnchor="middle">Months on book at first default</text>
        <text x={8} y={H / 2} fontSize="9" fill="var(--ink-400)" textAnchor="middle" transform={`rotate(-90, 8, ${H / 2})`}>Loans</text>
      </svg>
      <div className="tm-muted" style={{ fontSize: 11, marginTop: 6 }}>
        Peak default season: <strong>{peak.label}</strong> ({peak.loans} loans, {Math.round(peak.loans / total * 100)}% of write-offs).
        Recovery curves are anchored at first-default — earlier defaults have more recovery time, later defaults less.
      </div>
    </div>
  );
};

// ---- Recovery curve chart ----
const RecoveryChart = ({ curves, hoverCurve, setHoverCurve, maxMonth }) => {
  const W = 600, H = 280;
  const pad = { t: 16, r: 20, b: 36, l: 50 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;

  const xScale = (m) => pad.l + (m / maxMonth) * plotW;
  const yScale = (r) => pad.t + plotH - (r * plotH);

  const gridLines = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7];
  const monthTicks = [];
  for (let m = 0; m <= maxMonth; m += 6) monthTicks.push(m);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxWidth: W, height: 'auto' }}>
      {/* Grid */}
      {gridLines.map(v => (
        <g key={v}>
          <line x1={pad.l} y1={yScale(v)} x2={pad.l + plotW} y2={yScale(v)} stroke="var(--ink-100)" />
          <text x={pad.l - 6} y={yScale(v) + 3} fontSize="9" fill="var(--ink-400)" textAnchor="end" fontFamily="var(--font-mono)">{(v * 100).toFixed(0)}%</text>
        </g>
      ))}
      {monthTicks.map(m => (
        <g key={m}>
          <line x1={xScale(m)} y1={pad.t} x2={xScale(m)} y2={pad.t + plotH} stroke="var(--ink-50)" />
          <text x={xScale(m)} y={H - pad.b + 16} fontSize="9" fill="var(--ink-400)" textAnchor="middle" fontFamily="var(--font-mono)">{m}</text>
        </g>
      ))}
      {/* Axis labels */}
      <text x={W / 2} y={H - 2} fontSize="10" fill="var(--ink-500)" textAnchor="middle">Months post-default</text>
      <text x={8} y={H / 2} fontSize="10" fill="var(--ink-500)" textAnchor="middle" transform={`rotate(-90, 8, ${H / 2})`}>Cumulative recovery % of EAD</text>
      {/* Curves */}
      {curves.map((c, ci) => {
        if (c.isSuppressed) return null;
        const opacity = hoverCurve != null && hoverCurve !== ci ? 0.15 : 1;
        const pts = c.curve.map(p => `${xScale(p.month)},${yScale(p.rate)}`).join(' ');
        return (
          <polyline
            key={ci}
            points={pts}
            fill="none"
            stroke={c.color || RECOVERY_COLORS[ci % RECOVERY_COLORS.length]}
            strokeWidth={hoverCurve === ci ? 2.5 : 1.5}
            opacity={opacity}
            style={{ transition: 'opacity 0.15s' }}
          />
        );
      })}
      {/* Terminal markers */}
      {curves.map((c, ci) => {
        if (c.isSuppressed) return null;
        const opacity = hoverCurve != null && hoverCurve !== ci ? 0.15 : 1;
        const lastPt = c.curve[c.curve.length - 1];
        return (
          <g key={`t${ci}`} opacity={opacity}>
            <circle cx={xScale(lastPt.month)} cy={yScale(lastPt.rate)} r={3} fill={c.color || RECOVERY_COLORS[ci % RECOVERY_COLORS.length]} />
            <text x={xScale(lastPt.month) + 6} y={yScale(lastPt.rate) + 3} fontSize="8" fill="var(--ink-600)" fontFamily="var(--font-mono)" fontWeight="700">
              {(lastPt.rate * 100).toFixed(1)}%
            </text>
          </g>
        );
      })}
    </svg>
  );
};


// =============== MAIN COMPONENT ===============

const LgdConfig = ({ onStep } = {}) => {
  // ---- Phase 1 state ----
  const [curveSeg, setCurveSeg] = useState('none'); // 'none' or segment dim name
  const [hoverCurve, setHoverCurve] = useState(null);
  const [filters, setFilters] = useState(() => Object.fromEntries(LGD_SEG_KEYS.map(k => [k, []])));
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [cohortsOpen, setCohortsOpen] = useState(false);

  // ---- Phase 2 state ----
  // Action chosen relative to the backend recommendation
  const [lgdAction, setLgdAction] = useState('accept'); // 'accept' | 'tweak' | 'segment'
  const [flatLgd, setFlatLgd] = useState(RECOMMENDED_LGD);
  const [flatNotes, setFlatNotes] = useState('');
  const [segDim, setSegDim] = useState('Product Type');
  const [segOverrides, setSegOverrides] = useState({});
  const [discountRate, setDiscountRate] = useState(18.0);
  const [recoveryWindow, setRecoveryWindow] = useState(48);

  const activeFilterCount = Object.values(filters).reduce((a, v) => a + (v.length > 0 ? 1 : 0), 0);
  // Effective LGD method derived from the action
  const lgdMethod = lgdAction === 'segment' ? 'segment' : 'flat';
  const effectiveFlatLgd = lgdAction === 'accept' ? RECOMMENDED_LGD : flatLgd;

  // ---- Phase 3 state ----
  const [computed, setComputed] = useState(false);
  const [computing, setComputing] = useState(false);

  // ---- Validation state ----
  const [valResults, setValResults] = useState(null);

  // Segment recovery data
  const segData = useMemo(() => genSegmentRecoveryData(curveSeg === 'none' ? 'Product Type' : curveSeg), [curveSeg]);

  // Phase 1 curves
  const displayCurves = useMemo(() => {
    if (curveSeg === 'none') {
      return [{ label: 'Portfolio', writeOffs: PORTFOLIO_WRITE_OFFS, terminalRate: PORTFOLIO_TERMINAL_RATE, curve: PORTFOLIO_CURVE, color: 'var(--good-600)', isThin: false, isSuppressed: false }];
    }
    return segData;
  }, [curveSeg, segData]);

  // Phase 2 segment table
  const segTableData = useMemo(() => {
    const data = genSegmentRecoveryData(segDim);
    return data.map(d => {
      const platformLgd = ((1 - d.terminalRate) * 100).toFixed(1);
      const override = segOverrides[d.label];
      return {
        ...d,
        platformRecovery: (d.terminalRate * 100).toFixed(1),
        platformLgd,
        overrideLgd: override != null ? override : '',
        effectiveLgd: override != null && override !== '' ? override : platformLgd,
      };
    });
  }, [segDim, segOverrides]);

  // Finalise rows
  const finaliseRows = useMemo(() => {
    if (lgdMethod === 'flat') {
      return [{ segment: 'All segments', loans: 12180, platformLgd: RECOMMENDED_LGD, finalLgd: effectiveFlatLgd, isOverridden: effectiveFlatLgd !== RECOMMENDED_LGD }];
    }
    return segTableData.map(d => {
      const pLgd = d.platformLgd;
      const fLgd = d.overrideLgd !== '' ? d.overrideLgd : pLgd;
      const seed = (d.label.charCodeAt(0) * 7) % 5000;
      return { segment: d.label, loans: 1200 + seed, platformLgd: pLgd, finalLgd: fLgd, isOverridden: fLgd !== pLgd, isThin: d.isThin };
    });
  }, [lgdMethod, effectiveFlatLgd, segTableData]);

  const allCovered = finaliseRows.every(r => r.finalLgd && parseFloat(r.finalLgd) > 0);

  const runCompute = () => {
    setComputing(true);
    setTimeout(() => { setComputing(false); setComputed(true); }, 900);
  };

  const runValidation = (period) => {
    const base = parseFloat(flatLgd) || 62;
    const predicted = base;
    const actual = base + ((period + 3) % 5 - 2) * 1.2;
    setValResults({ period, predicted, actual, std: 2.14 });
  };

  return (
    <div className="tm">
      <FilterBar pageId="lta-lgd" />
      {/* ---- strip ---- */}
      <div className="tm-strip">
        <div className="tm-strip__item"><div className="tm-strip__label">Recommended</div><div className="tm-strip__value">{RECOMMENDED_LGD}%</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Action</div><div className="tm-strip__value">{lgdAction === 'accept' ? 'Accepted' : lgdAction === 'tweak' ? `Tweaked → ${effectiveFlatLgd}%` : `Per-segment · ${segDim}`}</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Discount rate</div><div className="tm-strip__value">{discountRate}%</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Write-offs</div><div className="tm-strip__value">{PORTFOLIO_WRITE_OFFS}</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Filters</div><div className="tm-strip__value">{activeFilterCount > 0 ? `${activeFilterCount} dims active` : 'None'}</div></div>
        <div className="tm-strip__status">{computed ? '✓ Finalised' : '● Draft'}</div>
      </div>

      {/* ==================== PHASE 1: EXPLORE ==================== */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">1</div>
          <div className="tm-phase__title">Explore</div>
          <Tag tone="info" className="tm-phase__badge">Recovery curves · MOB-at-default · segmentation</Tag>
          <div className="tm-phase__right">
            <Button variant={suggestOpen ? 'primary' : 'outline'} size="sm" onClick={() => setSuggestOpen(v => !v)}>
              {suggestOpen ? '✕ Hide suggestions' : '✨ Suggest segments'}
            </Button>
            <Button variant={cohortsOpen ? 'primary' : 'outline'} size="sm" icon="sparkles" onClick={() => setCohortsOpen(v => !v)}>
              {cohortsOpen ? '✕ Hide cohorts' : 'Suggest Cohorts'}
            </Button>
          </div>
        </header>
        <div className="tm-phase__body">
          {!HAS_RECOVERY_DATA ? (
            <div style={{ textAlign: 'center', padding: '40px 20px' }}>
              <Icon name="alert" size={32} style={{ color: 'var(--warn-500)', marginBottom: 12 }} />
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink-700)', marginBottom: 6 }}>No recovery data found</div>
              <div className="tm-muted" style={{ maxWidth: 400, margin: '0 auto', lineHeight: 1.5 }}>
                The loan tape contains no recovery cash flow data for the write-off population ({PORTFOLIO_WRITE_OFFS} loans).
                You can proceed to Phase 2 and enter LGD rates manually.
              </div>
            </div>
          ) : (
            <>
              {/* Filter strip — shared 9 dimensions */}
              <div className="tm-filters">
                <div className="tm-filters__head-static">
                  <div>
                    <span className="tm-filters__title">Segmentation filters</span>
                    <span className="tm-filters__hint">{LGD_SEG_KEYS.length} dimensions · multi-select · {activeFilterCount} active</span>
                  </div>
                  {activeFilterCount > 0 && (
                    <button type="button" className="tm-linkbtn" onClick={() => setFilters(Object.fromEntries(LGD_SEG_KEYS.map(k => [k, []])))}>
                      Clear all filters
                    </button>
                  )}
                </div>
                <div className="tm-filters__grid">
                  {Object.entries(LGD_SEGMENT_DIMS).map(([label, opts]) => (
                    <MultiSelect key={label} label={label} options={opts} values={filters[label] || []} onChange={(vals) => setFilters(f => ({ ...f, [label]: vals }))} />
                  ))}
                </div>
              </div>

              <SuggestSegmentsPanel
                open={suggestOpen}
                onClose={() => setSuggestOpen(false)}
                dims={LGD_SEGMENT_DIMS}
                metricLabel="LGD"
                metricUnit="%"
                portfolioBaseline={Number(RECOMMENDED_LGD)}
                contextSeed={`lgd:${discountRate}:${recoveryWindow}`}
                onUseSuggestion={(s) => {
                  setLgdAction('segment');
                  setSegDim(s.dims[0]);
                  setSegOverrides({});
                  setSuggestOpen(false);
                }}
              />

              <SuggestCohortsPanel
                open={cohortsOpen}
                onClose={() => setCohortsOpen(false)}
                dims={LGD_SEGMENT_DIMS}
                metricLabel="Recovery rate"
                metricUnit="%"
                higherIsBetter={true}
                portfolioBaseline={PORTFOLIO_TERMINAL_RATE * 100}
                contextSeed={`lgd-cohorts:${discountRate}:${recoveryWindow}`}
                totalLoans={PORTFOLIO_WRITE_OFFS}
                onUseSuggestion={(s) => {
                  setLgdAction('segment');
                  setSegDim(s.dims[0]);
                  setSegOverrides({});
                  setCohortsOpen(false);
                }}
              />

              {/* MOB-at-default histogram */}
              <div className="tm-sec-label" style={{ marginTop: 18 }}><Icon name="bar" size={13} style={{ position:'relative', top: 2 }} /> Months on book at first default</div>
              <p className="tm-muted" style={{ marginBottom: 8 }}>
                When the {PORTFOLIO_WRITE_OFFS} write-off loans first crossed the default threshold. Affects how recovery curves are interpreted — early defaults have more recovery time.
              </p>
              <Card><MobAtDefaultChart /></Card>

              <div className="tm-sec-label" style={{ marginTop: 18 }}><Icon name="bar" size={13} style={{ position:'relative', top: 2 }} /> Cumulative recovery curves</div>
              <p className="tm-muted" style={{ marginBottom: 12 }}>
                Platform-computed from {PORTFOLIO_WRITE_OFFS} write-off loans with recovery data. Terminal recovery rate gives gross LGD; PV discounted at the deal discount rate.
              </p>

              {/* Segmentation toggle (curve view) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>View by:</span>
                <select value={curveSeg} onChange={e => { setCurveSeg(e.target.value); setHoverCurve(null); }} style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 12 }}>
                  <option value="none">Full portfolio</option>
                  {LGD_SEG_KEYS.map(k => <option key={k} value={k}>{k}</option>)}
                </select>
              </div>

              {/* Chart */}
              <Card>
                <RecoveryChart curves={displayCurves} hoverCurve={hoverCurve} setHoverCurve={setHoverCurve} maxMonth={recoveryWindow} />

                {/* Legend */}
                <div className="tm-legend" style={{ marginTop: 12 }}>
                  {displayCurves.map((c, i) => (
                    <span key={c.label} style={{ cursor: 'pointer', opacity: hoverCurve != null && hoverCurve !== i ? 0.35 : 1, display: 'flex', alignItems: 'center', gap: 5 }}
                      onMouseEnter={() => setHoverCurve(i)} onMouseLeave={() => setHoverCurve(null)}>
                      <i style={{ background: c.isSuppressed ? 'var(--ink-200)' : (c.color || RECOVERY_COLORS[i % RECOVERY_COLORS.length]) }} />
                      {c.label}
                      {c.isThin && !c.isSuppressed && <span style={{ fontSize: 9, color: 'var(--warn-600)' }}>⚠ thin ({c.writeOffs})</span>}
                      {c.isSuppressed && <span style={{ fontSize: 9, color: 'var(--ink-400)' }}>{'suppressed (' + c.writeOffs + ' < 5)'}</span>}
                      <span style={{ fontSize: 9, color: 'var(--ink-400)', fontFamily: 'var(--font-mono)' }}>
                        {!c.isSuppressed && `${(c.terminalRate * 100).toFixed(1)}% · ${c.writeOffs} w/o`}
                      </span>
                    </span>
                  ))}
                </div>

                {/* Validation strip */}
                <LgdValidationStrip valResults={valResults} onRun={runValidation} />
              </Card>
            </>
          )}
        </div>
      </section>

      {/* ==================== PHASE 2: CONFIGURE ==================== */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">2</div>
          <div className="tm-phase__title">Configure</div>
          <Tag tone="amber" className="tm-phase__badge">Backend recommendation · accept / tweak / per-segment</Tag>
        </header>
        <div className="tm-phase__body">
          {/* ---- Backend-recommended LGD card ---- */}
          <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 20, padding: '16px 20px', background: 'linear-gradient(135deg, oklch(0.97 0.03 145), oklch(0.98 0.02 160))', border: '1px solid var(--good-200)', borderRadius: 8, marginBottom: 20 }}>
            <div>
              <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--good-700)', fontWeight: 700 }}>Backend-recommended LGD</div>
              <div style={{ fontSize: 42, fontWeight: 900, fontFamily: 'var(--font-display)', color: 'var(--good-700)', lineHeight: 1.1, margin: '4px 0' }}>{RECOMMENDED_LGD}<span style={{ fontSize: 22 }}>%</span></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <div style={{ flex: 1, height: 6, borderRadius: 4, background: 'var(--ink-100)', overflow: 'hidden' }}>
                  <div style={{ width: `${RECOMMENDED_CONFIDENCE * 100}%`, height: '100%', background: 'var(--good-600)' }} />
                </div>
                <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--good-700)' }}>{Math.round(RECOMMENDED_CONFIDENCE * 100)}% confidence</span>
              </div>
              <div className="tm-muted" style={{ fontSize: 11, marginTop: 6 }}>{RECOMMENDED_BASIS}</div>
            </div>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Choose your action</div>
              <label className={`tm-opt ${lgdAction === 'accept' ? 'tm-opt--sel' : ''}`} style={{ marginBottom: 6 }}>
                <div className="tm-opt__row">
                  <input type="radio" checked={lgdAction === 'accept'} onChange={() => setLgdAction('accept')} />
                  <div className="tm-opt__title">Accept the recommendation</div>
                </div>
                <div className="tm-opt__desc">Apply the {RECOMMENDED_LGD}% recommendation flat across the active book.</div>
              </label>
              <label className={`tm-opt ${lgdAction === 'tweak' ? 'tm-opt--sel' : ''}`} style={{ marginBottom: 6 }}>
                <div className="tm-opt__row">
                  <input type="radio" checked={lgdAction === 'tweak'} onChange={() => setLgdAction('tweak')} />
                  <div className="tm-opt__title">Tweak the flat value</div>
                </div>
                <div className="tm-opt__desc">Override with a single number (still flat across all loans).</div>
                {lgdAction === 'tweak' && (
                  <div className="tm-opt__body">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 600 }}>Override LGD:</span>
                      <input className="tm-num" type="number" min={0} max={100} step={0.1} value={flatLgd} onChange={e => setFlatLgd(e.target.value)} style={{ width: 80 }} />
                      <span className="tm-muted">%</span>
                      {flatLgd !== RECOMMENDED_LGD && <Tag tone="amber" style={{ fontSize: 9 }}>✏️ {(parseFloat(flatLgd) - parseFloat(RECOMMENDED_LGD)).toFixed(1)}pp vs recommended</Tag>}
                    </div>
                    <textarea
                      value={flatNotes}
                      onChange={e => setFlatNotes(e.target.value)}
                      placeholder="Rationale for the override (auditable)…"
                      style={{ width: '100%', fontSize: 11, padding: '6px 8px', borderRadius: 4, border: '1px solid var(--ink-200)', minHeight: 40, resize: 'vertical', fontFamily: 'var(--font-body)' }}
                    />
                  </div>
                )}
              </label>
              <label className={`tm-opt ${lgdAction === 'segment' ? 'tm-opt--sel' : ''}`}>
                <div className="tm-opt__row">
                  <input type="radio" checked={lgdAction === 'segment'} onChange={() => setLgdAction('segment')} />
                  <div className="tm-opt__title">Override per segment</div>
                </div>
                <div className="tm-opt__desc">Different LGD per segment bin. Use ✨ Suggest segments to find dimensions where LGD diverges most.</div>
              </label>
            </div>
          </div>

          {lgdAction === 'segment' && (
            <div style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>Segmentation cut:</span>
                <select value={segDim} onChange={e => { setSegDim(e.target.value); setSegOverrides({}); }} style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 12 }}>
                  {LGD_SEG_KEYS.map(k => <option key={k}>{k}</option>)}
                </select>
              </div>

              <table className="tm-diff-table">
                <thead>
                  <tr>
                    <th>Segment</th>
                    <th style={{ textAlign: 'right' }}>Write-offs</th>
                    <th style={{ textAlign: 'right' }}>Recovery %</th>
                    <th style={{ textAlign: 'right' }}>Platform LGD</th>
                    <th style={{ textAlign: 'center' }}>Override LGD</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {segTableData.map(d => (
                    <tr key={d.label}>
                      <td className="tm-diff-table__name">
                        {d.label}
                        {d.isThin && !d.isSuppressed && <span style={{ color: 'var(--warn-600)', fontSize: 9, marginLeft: 6 }}>⚠ thin</span>}
                        {d.isSuppressed && <span style={{ color: 'var(--ink-400)', fontSize: 9, marginLeft: 6 }}>— no data</span>}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: d.isThin ? 'var(--warn-600)' : 'var(--ink-800)' }}>{d.writeOffs}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{d.isSuppressed ? '—' : `${d.platformRecovery}%`}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700 }}>
                        {d.isSuppressed ? <span className="tm-muted">{((1 - PORTFOLIO_TERMINAL_RATE) * 100).toFixed(1)}% <span style={{ fontSize: 9 }}>(fallback)</span></span> : `${d.platformLgd}%`}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input
                          className="tm-num"
                          type="number" min={0} max={100} step={0.1}
                          value={segOverrides[d.label] != null ? segOverrides[d.label] : ''}
                          placeholder={d.platformLgd}
                          onChange={e => setSegOverrides(o => ({ ...o, [d.label]: e.target.value }))}
                          style={{ width: 70, textAlign: 'center' }}
                        />
                      </td>
                      <td>{segOverrides[d.label] != null && segOverrides[d.label] !== '' && <Tag tone="amber" style={{ fontSize: 8 }}>✏️</Tag>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Discount rate + recovery window */}
          <div style={{ marginTop: 24, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
            <div>
              <div className="tm-sec-label">Discount rate</div>
              <p className="tm-muted" style={{ marginBottom: 8, fontSize: 11 }}>Used to compute PV of recoveries. Default: deal implied yield.</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input className="tm-num" type="number" min={0} max={50} step={0.5} value={discountRate} onChange={e => setDiscountRate(Number(e.target.value) || 0)} style={{ width: 80 }} />
                <span className="tm-muted">% per annum</span>
              </div>
            </div>
            <div>
              <div className="tm-sec-label">Recovery window</div>
              <p className="tm-muted" style={{ marginBottom: 8, fontSize: 11 }}>Max horizon for PV calculation. Default: max observed in data.</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input className="tm-num" type="number" min={6} max={60} step={6} value={recoveryWindow} onChange={e => setRecoveryWindow(Number(e.target.value) || 48)} style={{ width: 80 }} />
                <span className="tm-muted">months</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== PHASE 3: FINALISE ==================== */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">3</div>
          <div className="tm-phase__title">Finalise</div>
          <Tag tone="good" className="tm-phase__badge">LGD summary · coverage check</Tag>
        </header>
        <div className="tm-phase__body">
          <div className="tm-sec-label">LGD summary</div>
          <p className="tm-muted" style={{ marginBottom: 12 }}>
            Final LGD rates for the active book. Platform-computed values shown alongside any analyst overrides.
          </p>

          <div className="tm-compute">
            <Button variant="primary" size="lg" onClick={runCompute} disabled={computing || computed}>
              {computing ? '⚡ Computing…' : computed ? '✓ Finalised' : `⚡ Finalise LGD (${lgdMethod === 'flat' ? 'Flat' : 'Segmented'})`}
            </Button>
          </div>

          {computed && (
            <div style={{ marginTop: 16 }}>
              <table className="tm-diff-table" style={{ marginTop: 10 }}>
                <thead>
                  <tr>
                    <th>Segment</th>
                    <th style={{ textAlign: 'right' }}>Active loans</th>
                    <th style={{ textAlign: 'right' }}>Platform LGD</th>
                    <th style={{ textAlign: 'right' }}>Final LGD</th>
                    <th style={{ textAlign: 'center' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {finaliseRows.map((r, i) => (
                    <tr key={i}>
                      <td className="tm-diff-table__name">{r.segment}{r.isThin && <span style={{ color: 'var(--warn-600)', fontSize: 9, marginLeft: 6 }}>⚠ thin</span>}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{r.loans.toLocaleString()}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--ink-500)' }}>{r.platformLgd}%</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: r.isOverridden ? 'var(--warn-700)' : 'var(--ink-900)' }}>{r.finalLgd}%</td>
                      <td style={{ textAlign: 'center' }}>{r.isOverridden && <span style={{ fontSize: 10 }}>✏️</span>}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td style={{ fontWeight: 700 }}>Total</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{finaliseRows.reduce((a, r) => a + r.loans, 0).toLocaleString()}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--ink-500)' }}>
                      {(finaliseRows.reduce((a, r) => a + parseFloat(r.platformLgd) * r.loans, 0) / finaliseRows.reduce((a, r) => a + r.loans, 0)).toFixed(1)}% avg
                    </td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                      {(finaliseRows.reduce((a, r) => a + parseFloat(r.finalLgd) * r.loans, 0) / finaliseRows.reduce((a, r) => a + r.loans, 0)).toFixed(1)}% avg
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>

              {/* Coverage check */}
              <div style={{ marginTop: 16, padding: '12px 14px', background: allCovered ? 'oklch(0.97 0.02 145)' : 'oklch(0.97 0.03 30)', border: `1px solid ${allCovered ? 'var(--good-200)' : 'var(--warn-200)'}`, borderRadius: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icon name={allCovered ? 'check' : 'alert'} size={14} style={{ color: allCovered ? 'var(--good-600)' : 'var(--warn-600)' }} />
                  <span style={{ fontWeight: 700, fontSize: 12, color: allCovered ? 'var(--good-700)' : 'var(--warn-700)' }}>
                    {allCovered ? 'Coverage complete' : 'Coverage incomplete — blocker'}
                  </span>
                </div>
                <div className="tm-muted" style={{ marginTop: 4, marginLeft: 22 }}>
                  {allCovered
                    ? `All ${finaliseRows.reduce((a, r) => a + r.loans, 0).toLocaleString()} active loans have an assigned LGD. Ready for ECL Computation.`
                    : 'Some segments have no LGD configuration. Assign values before proceeding.'}
                </div>
              </div>

              {/* Config snapshot */}
              <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 16, fontSize: 11 }}>
                <div>
                  <div className="tm-muted">Method</div>
                  <div style={{ fontWeight: 700 }}>{lgdMethod === 'flat' ? 'Flat' : `Segmented · ${segDim}`}</div>
                </div>
                <div>
                  <div className="tm-muted">Discount rate</div>
                  <div style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>{discountRate}%</div>
                </div>
                <div>
                  <div className="tm-muted">Recovery window</div>
                  <div style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>{recoveryWindow}m</div>
                </div>
                <div>
                  <div className="tm-muted">Overrides</div>
                  <div style={{ fontWeight: 700, color: finaliseRows.some(r => r.isOverridden) ? 'var(--warn-700)' : 'var(--good-700)' }}>
                    {finaliseRows.filter(r => r.isOverridden).length} of {finaliseRows.length}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {window.AnalyticsFooterNav && (
        <window.AnalyticsFooterNav
          currentId="lgd-config"
          finalised={computed}
          onStep={onStep}
          finalisedHint="✓ LGD finalised · feeds ECL Computation"
          draftHint="Finalise LGD configuration to proceed"
        />
      )}
    </div>
  );
};

// ---- Validation strip (same pattern as TM, Vintage, ki score) ----
const LgdValidationStrip = ({ valResults, onRun }) => {
  const [running, setRunning] = useState(false);
  const [valPeriod, setValPeriod] = useState(12);

  const click = () => {
    setRunning(true);
    setTimeout(() => { setRunning(false); onRun(valPeriod); }, 800);
  };

  return (
    <div className="tm-val">
      <div className="tm-val__head">
        <div>
          <div className="tm-val__title">Validation — predicted vs actual recovery (test set)</div>
          <div className="tm-val__sub">1,648 loans held out · run on current recovery curves and configured LGD</div>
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
        <table className="tm-val__table">
          <thead>
            <tr>
              <th>Recovery rate</th>
              <th>Predicted (from recovery curves)</th>
              <th>Actual observed</th>
              <th>Std. deviation</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="tm-val__bucket">At end of period ({valResults.period}m)</td>
              <td className="mono">{valResults.predicted.toFixed(2)}%</td>
              <td className="mono">{valResults.actual.toFixed(2)}%</td>
              <td className="mono tm-muted">±{valResults.std.toFixed(2)}%</td>
            </tr>
          </tbody>
        </table>
      )}
    </div>
  );
};

Object.assign(window, { LgdConfig });
