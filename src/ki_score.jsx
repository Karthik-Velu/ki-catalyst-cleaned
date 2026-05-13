/* global React, Card, Banner, Button, Tag, Icon, Tile, FilterBar */
// ============ ki score ML PD (M2-A6) ============
// Pre-built ML model PD path — 3-phase layout
// Reuses tm-* CSS classes for visual consistency

// Note: useState, useMemo, useRef, useEffect already destructured from React in vintage_curves.jsx

// ---- segment dims (shared) ----
const KS_FILTER_DIMS = {
  'Product Type':    ['Agricultural','MSME','Consumer','Solar / PAYG','Vehicle'],
  'Geography':       ['Nairobi','Central Kenya','Rift Valley','Western Kenya','Coast'],
  'Orig. Tenure':    ['≤ 12 months','13–24 months','25–36 months','37–60 months','> 60 months'],
  'Ticket Size':     ['< KES 50k','KES 50–200k','KES 200–500k','KES 500k–1M','> KES 1M'],
  'Rem. Tenure':     ['< 6 months','6–12 months','12–24 months','> 24 months'],
  'Borrower Seg.':   ['Micro','Small','Medium','Individual','Group / JLG'],
  'Repayment Freq.': ['Weekly','Monthly','Quarterly','Bullet'],
  'Loan Purpose':    ['Working capital','Asset purchase','Input finance','Education','Emergency'],
  'MOB Band':        ['0–6m','7–12m','13–24m','25–36m','36m+'],
};
const SEGMENT_KEYS = Object.keys(KS_FILTER_DIMS);

// ---- mock model catalogue ----
const MODELS = [
  { id: 'agri-mfi-v2.1',     name: 'Agri MFI',          version: 'v2.1', segment: 'Agricultural',  provenance: 'Trained on 2.4M MFI loans across 18 originators, 2019–2024',        auc: 0.847, ks: 0.621, gini: 0.694, isRecommended: true },
  { id: 'rural-retail-v1.8', name: 'Rural Retail',       version: 'v1.8', segment: 'MSME / Retail', provenance: 'Trained on 1.1M retail loans across 9 originators, 2020–2024',       auc: 0.812, ks: 0.584, gini: 0.624, isRecommended: false },
  { id: 'salary-v3.0',       name: 'Salary-Linked',      version: 'v3.0', segment: 'Consumer',      provenance: 'Trained on 3.8M salary-backed loans across 22 originators, 2018–2024', auc: 0.801, ks: 0.562, gini: 0.602, isRecommended: false },
  { id: 'solar-payg-v1.2',   name: 'Solar / PAYG',       version: 'v1.2', segment: 'Solar / PAYG',  provenance: 'Trained on 680K PAYG loans across 6 solar originators, 2021–2024',    auc: 0.793, ks: 0.548, gini: 0.586, isRecommended: false },
  { id: 'msme-urban-v2.4',   name: 'Urban MSME',         version: 'v2.4', segment: 'MSME',          provenance: 'Trained on 1.7M urban MSME loans across 14 originators, 2019–2024',  auc: 0.778, ks: 0.531, gini: 0.556, isRecommended: false },
];

// ---- mock ROC data ----
function genROC(auc) {
  const pts = [{ fpr: 0, tpr: 0 }];
  for (let i = 1; i <= 20; i++) {
    const fpr = i / 20;
    const tpr = Math.min(1, Math.pow(fpr, 1 / (auc * 2.5 + 0.3)));
    pts.push({ fpr, tpr });
  }
  return pts;
}

// ---- mock decile data ----
function genDeciles(auc) {
  const deciles = [];
  let cumPct = 0;
  for (let d = 1; d <= 10; d++) {
    const capturePct = d <= 3 ? auc * 20 - (d - 1) * 4 : (auc * 10 - d * 2);
    const pct = Math.max(2, Math.min(25, capturePct + (d % 3) * 0.5));
    cumPct += pct;
    deciles.push({ decile: d, pct: pct.toFixed(1), cumPct: Math.min(100, cumPct).toFixed(1) });
  }
  return deciles;
}

// ---- MultiSelect (reuse exact TM pattern) ----
const KsMultiSelect = ({ label, options, values, onChange, compact = false }) => {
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


// ---- Model card sub-component ----
const ModelCard = ({ model, isSelected, onSelect, expanded, onExpand, isOverride }) => {
  const deciles = useMemo(() => genDeciles(model.auc), [model.auc]);
  const rocPts = useMemo(() => genROC(model.auc), [model.auc]);

  // SVG dimensions for mini ROC
  const rW = 180, rH = 140, rPad = { t: 8, r: 8, b: 20, l: 24 };
  const rPlotW = rW - rPad.l - rPad.r;
  const rPlotH = rH - rPad.t - rPad.b;

  return (
    <div
      className={`tm-opt ${isSelected ? 'tm-opt--sel' : ''}`}
      style={{ cursor: 'pointer', position: 'relative' }}
    >
      <div className="tm-opt__row" onClick={() => onSelect?.(model.id)} style={{ gap: 12 }}>
        {onSelect ? (
          <input type="radio" checked={isSelected} onChange={() => onSelect?.(model.id)} style={{ accentColor: 'var(--ink-900)' }} />
        ) : null}
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="tm-opt__title" style={{ fontSize: 13 }}>{model.name}</span>
            <Tag tone="outline" style={{ fontSize: 9 }}>{model.version}</Tag>
            <Tag tone="info" style={{ fontSize: 9 }}>{model.segment}</Tag>
            {model.isRecommended && <Tag tone="good" style={{ fontSize: 9 }}>⭐ Recommended</Tag>}
            {isOverride && <Tag tone="amber" style={{ fontSize: 9 }}>Override</Tag>}
          </div>
          <div className="tm-muted" style={{ marginTop: 4 }}>{model.provenance}</div>
        </div>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexShrink: 0 }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 9, fontWeight: 700, color: 'var(--ink-500)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>AUC-ROC</div>
            <div style={{ fontSize: 16, fontWeight: 800, color: model.auc >= 0.8 ? 'var(--good-700)' : 'var(--warn-700)', fontFamily: 'var(--font-mono)' }}>{model.auc.toFixed(3)}</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 9, fontWeight: 700, color: 'var(--ink-500)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>KS Stat</div>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink-800)', fontFamily: 'var(--font-mono)' }}>{model.ks.toFixed(3)}</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 9, fontWeight: 700, color: 'var(--ink-500)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Gini</div>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink-800)', fontFamily: 'var(--font-mono)' }}>{model.gini.toFixed(3)}</div>
          </div>
        </div>
      </div>

      <button
        type="button" className="tm-linkbtn"
        style={{ marginTop: 8, marginLeft: onSelect ? 24 : 0 }}
        onClick={(e) => { e.stopPropagation(); onExpand(expanded ? null : model.id); }}
      >
        {expanded ? '▾ Hide model card' : '▸ Show model card'}
      </button>

      {expanded && (
        <div style={{ marginTop: 12, marginLeft: onSelect ? 24 : 0, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 20 }}>
          {/* ROC curve */}
          <div>
            <div className="tm-sec-label">ROC curve</div>
            <svg viewBox={`0 0 ${rW} ${rH}`} width={rW} height={rH} style={{ background: 'var(--ink-50)', borderRadius: 4, border: '1px solid var(--ink-100)' }}>
              {/* diagonal */}
              <line x1={rPad.l} y1={rPad.t + rPlotH} x2={rPad.l + rPlotW} y2={rPad.t} stroke="var(--ink-200)" strokeDasharray="3 2" />
              {/* ROC */}
              <polyline
                points={rocPts.map(p => `${rPad.l + p.fpr * rPlotW},${rPad.t + rPlotH - p.tpr * rPlotH}`).join(' ')}
                fill="none" stroke="var(--good-600)" strokeWidth={2}
              />
              <text x={rW / 2} y={rH - 2} fontSize="8" fill="var(--ink-400)" textAnchor="middle">FPR</text>
              <text x={4} y={rH / 2} fontSize="8" fill="var(--ink-400)" textAnchor="middle" transform={`rotate(-90, 4, ${rH / 2})`}>TPR</text>
              <text x={rPad.l + rPlotW - 2} y={rPad.t + 10} fontSize="9" fill="var(--good-600)" textAnchor="end" fontWeight="700" fontFamily="var(--font-mono)">AUC={model.auc.toFixed(3)}</text>
            </svg>
          </div>

          {/* Lift chart */}
          <div>
            <div className="tm-sec-label">Lift chart</div>
            <div style={{ background: 'var(--ink-50)', borderRadius: 4, border: '1px solid var(--ink-100)', padding: '8px' }}>
              <svg viewBox="0 0 160 100" width={160} height={100}>
                {[1,2,3,4,5].map(d => {
                  const lift = (10 - d) * model.auc * 0.6 + 1;
                  const barH = Math.min(85, lift * 12);
                  const x = (d - 1) * 32 + 4;
                  return (
                    <g key={d}>
                      <rect x={x} y={95 - barH} width={24} height={barH} rx={2} fill={d <= 2 ? 'var(--good-500)' : 'var(--ink-200)'} />
                      <text x={x + 12} y={90 - barH} fontSize="8" fill="var(--ink-600)" textAnchor="middle" fontFamily="var(--font-mono)">{lift.toFixed(1)}×</text>
                      <text x={x + 12} y={100} fontSize="7" fill="var(--ink-400)" textAnchor="middle">D{d}</text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Decile analysis */}
          <div>
            <div className="tm-sec-label">Decile capture (% defaults)</div>
            <table className="tm-diff-table" style={{ fontSize: 10 }}>
              <thead>
                <tr><th>Decile</th><th style={{ textAlign: 'right' }}>Captured %</th><th style={{ textAlign: 'right' }}>Cumulative</th></tr>
              </thead>
              <tbody>
                {deciles.slice(0, 5).map(d => (
                  <tr key={d.decile}>
                    <td style={{ fontWeight: 600 }}>Top {d.decile * 10}%</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{d.pct}%</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700, color: parseFloat(d.cumPct) > 60 ? 'var(--good-700)' : 'var(--ink-800)' }}>{d.cumPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};


// ---- AC-9: matured book size for thin-data warning ----
const MATURED_BOOK_SIZE = 8240; // set < 200 to trigger thin-data warning
const THIN_DATA_THRESHOLD = 200;


// =============== MAIN COMPONENT ===============

const KiScoreML = () => {
  // ---- Phase 1 state ----
  const [selectedModelId, setSelectedModelId] = useState(MODELS[0].id);
  const [expandedModel, setExpandedModel] = useState(null);
  const [confirmed, setConfirmed] = useState(false);

  // ---- Phase 2 state ----
  const [segEnabled, setSegEnabled] = useState(false);
  const [segCut, setSegCut] = useState('Product Type');
  const [binOverrides, setBinOverrides] = useState({});

  // ---- Phase 3 state ----
  const [valPeriod, setValPeriod] = useState(12);
  const [valResults, setValResults] = useState(null);
  const [scoring, setScoring] = useState(false);
  const [scoreProgress, setScoreProgress] = useState(0);
  const [scored, setScored] = useState(false);


  const isThinData = MATURED_BOOK_SIZE < THIN_DATA_THRESHOLD;

  const activeModel = MODELS.find(m => m.id === selectedModelId) || MODELS[0];

  // Segment bins for Phase 2
  const segBins = useMemo(() => {
    if (!segEnabled) return [];
    const vals = KS_FILTER_DIMS[segCut] || [];
    return vals.map((v, i) => {
      const overrideId = binOverrides[v];
      const bestModel = overrideId ? MODELS.find(m => m.id === overrideId) : MODELS[i % MODELS.length];
      return {
        bin: v,
        model: bestModel || MODELS[0],
        auc: (bestModel || MODELS[0]).auc - (i * 0.008),
        isOverridden: !!overrideId,
      };
    });
  }, [segEnabled, segCut, binOverrides]);

  const coveredPct = segEnabled ? 94 : 100;
  const uncoveredSegs = segEnabled ? ['Vehicle (specialty)'] : [];
  const totalActiveLoans = 12180;

  // Mock scoring
  const runScoring = () => {
    setScoring(true);
    setScoreProgress(0);
    const interval = setInterval(() => {
      setScoreProgress(p => {
        if (p >= totalActiveLoans) {
          clearInterval(interval);
          setScoring(false);
          setScored(true);
          return totalActiveLoans;
        }
        return p + Math.floor(Math.random() * 800 + 400);
      });
    }, 200);
  };

  const runValidation = () => {
    const base = 8.2 + (valPeriod - 12) * 0.35;
    const act = base + ((valPeriod + 3) % 5 - 2) * 0.55;
    const rows = [{ label: 'Portfolio', predicted: base, actual: act, std: 0.68 }];
    if (segEnabled) {
      segBins.forEach((b, i) => {
        const seed = i * 17 + 3;
        rows.push({
          label: b.bin,
          predicted: base + (seed % 5 - 2) * 0.3,
          actual: act + (seed % 4 - 1.5) * 0.4,
          std: 0.5 + (seed % 3) * 0.15,
        });
      });
    }
    // AC-5: test-set model metrics
    const testAuc = activeModel.auc - 0.012;
    const testKs = activeModel.ks - 0.015;
    const testGini = activeModel.gini - 0.018;
    // AC-5: calibration data (predicted PD decile vs actual default rate)
    const calibration = [];
    for (let d = 1; d <= 10; d++) {
      const predPd = d * 2.4 + (d % 3) * 0.3;
      const actualDr = predPd + (d % 4 - 1.5) * 0.8 + (d > 7 ? 1.2 : 0);
      calibration.push({ decile: d, predPd: predPd.toFixed(1), actualDr: Math.max(0.5, actualDr).toFixed(1) });
    }
    setValResults({ period: valPeriod, rows, testAuc, testKs, testGini, calibration });
  };

  // PD distribution histogram mock
  const pdDistBins = useMemo(() => {
    if (!scored) return [];
    const bins = [];
    const labels = ['0–2%','2–5%','5–10%','10–15%','15–25%','25–50%','50%+'];
    const counts = [3241, 4102, 2814, 1103, 612, 218, 90];
    const total = counts.reduce((a, c) => a + c, 0);
    labels.forEach((l, i) => bins.push({ label: l, count: counts[i], pct: ((counts[i] / total) * 100).toFixed(1) }));
    return bins;
  }, [scored]);

  return (
    <div className="tm">
      <FilterBar pageId="lta-ki-score" />
      {/* ---- strip ---- */}
      <div className="tm-strip">
        <div className="tm-strip__item"><div className="tm-strip__label">Source</div><div className="tm-strip__value">ki score ML</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Model</div><div className="tm-strip__value">{activeModel.name} {activeModel.version}</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Coverage</div><div className="tm-strip__value">{coveredPct}% of active book</div></div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Segmented</div><div className="tm-strip__value">{segEnabled ? `By ${segCut}` : 'Whole portfolio'}</div></div>
        <div className="tm-strip__status">{scored ? '✓ Finalised' : confirmed ? '● Confirmed' : '○ Review models'}</div>
      </div>

      {/* ==================== PHASE 1: EXPLORE ==================== */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">1</div>
          <div className="tm-phase__title">Explore</div>
          <Tag tone="info" className="tm-phase__badge">Model overview · automated recommendation</Tag>
        </header>
        <div className="tm-phase__body">
          {/* AC-9: thin-data warning */}
          {isThinData && (
            <Banner tone="warn" icon="alert">
              <strong>Thin data warning.</strong> Matured book has only {MATURED_BOOK_SIZE} loans (minimum recommended: {THIN_DATA_THRESHOLD}).
              Model rankings are unreliable — AUC-ROC may vary significantly with small sample sizes. Proceed with caution.
            </Banner>
          )}

          {/* Recommended model */}
          <div className="tm-sec-label"><Icon name="bar" size={13} style={{ position:'relative', top: 2 }} /> Automated recommendation — full book{isThinData ? ' ⚠️' : ''}</div>
          <p className="tm-muted" style={{ marginBottom: 12 }}>
            Evaluated {MODELS.length} ki score models against this originator's matured book train set ({MATURED_BOOK_SIZE.toLocaleString()} loans).
            Best fit selected by AUC-ROC.{isThinData ? ' Rankings suppressed due to thin data.' : ' Pre-confirmed — override only if needed.'}
          </p>

          {MODELS.filter(m => m.isRecommended).map(m => (
            <ModelCard
              key={m.id}
              model={m}
              isSelected={selectedModelId === m.id}
              onSelect={setSelectedModelId}
              expanded={expandedModel === m.id}
              onExpand={setExpandedModel}
            />
          ))}

          {/* Other models */}
          <div className="tm-sec-label" style={{ marginTop: 20 }}>Other evaluated models</div>
          <p className="tm-muted" style={{ marginBottom: 10 }}>
            Ranked by AUC-ROC on this originator's matured book. Select to override the recommendation.
          </p>
          {MODELS.filter(m => !m.isRecommended).map(m => (
            <ModelCard
              key={m.id}
              model={m}
              isSelected={selectedModelId === m.id}
              onSelect={setSelectedModelId}
              expanded={expandedModel === m.id}
              onExpand={setExpandedModel}
            />
          ))}

          {/* Segment coverage */}
          <div style={{ marginTop: 20, padding: '12px 14px', background: 'var(--ink-50)', border: '1px solid var(--ink-150)', borderRadius: 6 }}>
            <div className="tm-sec-label" style={{ marginBottom: 4 }}>Segment coverage check</div>
            {uncoveredSegs.length === 0 ? (
              <div className="tm-muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Icon name="check" size={12} style={{ color: 'var(--good-600)' }} />
                All active book segments have at least one applicable ki score model.
              </div>
            ) : (
              <div>
                <div className="tm-muted" style={{ marginBottom: 6 }}>
                  <Icon name="alert" size={12} style={{ color: 'var(--warn-600)', position: 'relative', top: 1 }} />
                  {' '}{uncoveredSegs.length} segment(s) have no applicable model — loans will fall back to TM or vintage PD in ECL Computation.
                </div>
                {uncoveredSegs.map(s => (
                  <Tag key={s} tone="warn" style={{ marginRight: 6, fontSize: 10 }}>{s}</Tag>
                ))}
              </div>
            )}
          </div>

          {/* Confirm */}
          <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 12 }}>
            <Button variant={confirmed ? 'outline' : 'primary'} size="sm" onClick={() => setConfirmed(true)} disabled={confirmed}>
              {confirmed ? '✓ Model confirmed' : 'Confirm model selection'}
            </Button>
            {confirmed && <span className="tm-muted">Proceed to Configure or Finalise.</span>}
          </div>
        </div>
      </section>

      {/* ==================== PHASE 2: CONFIGURE ==================== */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">2</div>
          <div className="tm-phase__title">Configure</div>
          <Tag tone="amber" className="tm-phase__badge">Optional · segmented model recommendation</Tag>
        </header>
        <div className="tm-phase__body">
          <p className="tm-muted" style={{ marginBottom: 14 }}>
            By default a single model is applied to the entire active book. Optionally enable segmented recommendations — each segment bin gets its own best-fit model.
          </p>

          <label className={`tm-opt ${!segEnabled ? 'tm-opt--sel' : ''}`}>
            <div className="tm-opt__row">
              <input type="radio" checked={!segEnabled} onChange={() => { setSegEnabled(false); setBinOverrides({}); }} disabled={false} />
              <div className="tm-opt__title">Single model — whole portfolio</div>
            </div>
            <div className="tm-opt__desc">Apply {activeModel.name} {activeModel.version} to all {totalActiveLoans.toLocaleString()} active loans.</div>
          </label>

          <label className={`tm-opt ${segEnabled ? 'tm-opt--sel' : ''}`} style={{ cursor: 'pointer' }}>
            <div className="tm-opt__row">
              <input type="radio" checked={segEnabled} onChange={() => setSegEnabled(true)} disabled={false} />
              <div className="tm-opt__title">Segmented recommendation</div>
            </div>
            <div className="tm-opt__desc">System recommends best model per segment bin. Same model may repeat across bins.</div>
          </label>

          {segEnabled && (
            <div style={{ marginTop: 16 }}>
              <div className="tm-opt__inline" style={{ marginBottom: 12 }}>
                <span style={{ fontWeight: 600 }}>Segmentation dimension:</span>
                <select value={segCut} onChange={e => { setSegCut(e.target.value); setBinOverrides({}); }} disabled={false}>
                  {SEGMENT_KEYS.map(k => <option key={k}>{k}</option>)}
                </select>
              </div>

              <table className="tm-diff-table">
                <thead>
                  <tr>
                    <th>Segment bin</th>
                    <th>Recommended model</th>
                    <th style={{ textAlign: 'right' }}>AUC-ROC (bin)</th>
                    <th style={{ textAlign: 'center' }}>Override</th>
                  </tr>
                </thead>
                <tbody>
                  {segBins.map(b => (
                    <tr key={b.bin}>
                      <td className="tm-diff-table__name">{b.bin}</td>
                      <td>
                        <span style={{ fontWeight: 600 }}>{b.model.name}</span>
                        <span className="tm-muted" style={{ marginLeft: 6 }}>{b.model.version}</span>
                        {b.isOverridden && <Tag tone="amber" style={{ marginLeft: 6, fontSize: 9 }}>Override</Tag>}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700, color: b.auc >= 0.8 ? 'var(--good-700)' : 'var(--warn-700)' }}>{b.auc.toFixed(3)}</td>
                      <td style={{ textAlign: 'center' }}>
                        <select
                          value={binOverrides[b.bin] || ''}
                          onChange={e => setBinOverrides(o => ({ ...o, [b.bin]: e.target.value || undefined }))}
                          style={{ fontSize: 11, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--ink-200)' }}
                          disabled={false}
                        >
                          <option value="">Auto</option>
                          {MODELS.map(m => <option key={m.id} value={m.id}>{m.name} {m.version}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Config summary */}
          <div style={{ marginTop: 20, padding: '12px 14px', background: 'var(--ink-50)', border: '1px solid var(--ink-150)', borderRadius: 6 }}>
            <div className="tm-sec-label" style={{ marginBottom: 6 }}>Configuration summary</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 16, fontSize: 11 }}>
              <div>
                <div className="tm-muted">Model(s) in use</div>
                <div style={{ fontWeight: 700, color: 'var(--ink-900)' }}>{segEnabled ? new Set(segBins.map(b => b.model.id)).size : 1}</div>
              </div>
              <div>
                <div className="tm-muted">Loans covered</div>
                <div style={{ fontWeight: 700, color: 'var(--ink-900)', fontFamily: 'var(--font-mono)' }}>{Math.round(totalActiveLoans * coveredPct / 100).toLocaleString()}</div>
              </div>
              <div>
                <div className="tm-muted">Coverage</div>
                <div style={{ fontWeight: 700, color: coveredPct >= 95 ? 'var(--good-700)' : 'var(--warn-700)', fontFamily: 'var(--font-mono)' }}>{coveredPct}%</div>
              </div>
              <div>
                <div className="tm-muted">Uncovered segments</div>
                <div style={{ fontWeight: 700, color: uncoveredSegs.length > 0 ? 'var(--warn-700)' : 'var(--good-700)' }}>
                  {uncoveredSegs.length > 0 ? `${uncoveredSegs.length} (fallback to TM/VC)` : 'None'}
                </div>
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
          <Tag tone="good" className="tm-phase__badge">Validate · score active book · lock</Tag>
        </header>
        <div className="tm-phase__body">
          {!confirmed ? (
            <div style={{ textAlign: 'center', padding: '36px 20px', color: 'var(--ink-400)' }}>
              <Icon name="lock" size={28} style={{ marginBottom: 12, opacity: 0.5 }} />
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-600)' }}>Confirm model in Phase 1</div>
              <div className="tm-muted" style={{ marginTop: 4 }}>Confirm the model recommendation before validating and scoring.</div>
            </div>
          ) : (
            <>
              {/* Validation strip — same pattern as TM and Vintage Curves */}
              <div className="tm-val">
                <div className="tm-val__head">
                  <div>
                    <div className="tm-val__title">Validation — predicted vs actual (test set)</div>
                    <div className="tm-val__sub">1,648 loans held out · run on confirmed model(s) and selected filters</div>
                  </div>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    <select value={valPeriod} onChange={e => setValPeriod(Number(e.target.value))} style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)' }}>
                      <option value={12}>12 months forward</option>
                      <option value={18}>18 months forward</option>
                      <option value={24}>24 months forward</option>
                    </select>
                    <Button variant={valResults ? 'outline' : 'primary'} size="sm" onClick={runValidation}>
                      {valResults ? '↻ Re-run validation' : '▶ Run validation'}
                    </Button>
                  </div>
                </div>
                {valResults && (
                  <table className="tm-val__table">
                    <thead>
                      <tr>
                        <th>Default rate</th>
                        <th>Predicted (as per ki score model)</th>
                        <th>Actual observed</th>
                        <th>Std. deviation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {valResults.rows.map((r, i) => (
                        <tr key={i}>
                          <td className="tm-val__bucket">{r.label}{i === 0 && !segEnabled ? ` (at ${valResults.period}m)` : ''}</td>
                          <td className="mono">{r.predicted.toFixed(2)}%</td>
                          <td className="mono">{r.actual.toFixed(2)}%</td>
                          <td className="mono tm-muted">±{r.std.toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {/* AC-5: Calibration plot & test metrics — shown after validation */}
              {valResults && (
                <div style={{ marginTop: 16 }}>
                  {/* Test-set model metrics */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 16 }}>
                    {[
                      { label: 'Test AUC-ROC', value: valResults.testAuc.toFixed(3), good: valResults.testAuc >= 0.8 },
                      { label: 'Test KS Stat', value: valResults.testKs.toFixed(3), good: valResults.testKs >= 0.5 },
                      { label: 'Test Gini', value: valResults.testGini.toFixed(3), good: valResults.testGini >= 0.6 },
                    ].map(m => (
                      <div key={m.label} style={{ padding: '10px 14px', background: 'var(--ink-50)', border: '1px solid var(--ink-150)', borderRadius: 6 }}>
                        <div style={{ fontSize: 9, fontWeight: 700, color: 'var(--ink-500)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 4 }}>{m.label}</div>
                        <div style={{ fontSize: 18, fontWeight: 800, color: m.good ? 'var(--good-700)' : 'var(--warn-700)', fontFamily: 'var(--font-mono)' }}>{m.value}</div>
                      </div>
                    ))}
                  </div>

                  {/* Calibration plot + decile table */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
                    <div>
                      <div className="tm-sec-label">Calibration plot — predicted PD decile vs actual default rate</div>
                      <div style={{ background: 'var(--ink-50)', border: '1px solid var(--ink-100)', borderRadius: 6, padding: 12 }}>
                        <svg viewBox="0 0 240 160" width={240} height={160}>
                          <line x1={30} y1={145} x2={225} y2={10} stroke="var(--ink-200)" strokeDasharray="3 2" />
                          <text x={228} y={14} fontSize="7" fill="var(--ink-400)" fontFamily="var(--font-mono)">Perfect</text>
                          <text x={130} y={157} fontSize="7" fill="var(--ink-400)" textAnchor="middle">Predicted PD decile (%)</text>
                          <text x={6} y={80} fontSize="7" fill="var(--ink-400)" textAnchor="middle" transform="rotate(-90, 6, 80)">Actual default rate (%)</text>
                          {valResults.calibration.map((c, i) => {
                            const x = 30 + (parseFloat(c.predPd) / 30) * 195;
                            const y = 145 - (parseFloat(c.actualDr) / 30) * 135;
                            const prevC = i > 0 ? valResults.calibration[i - 1] : null;
                            const px = prevC ? 30 + (parseFloat(prevC.predPd) / 30) * 195 : x;
                            const py = prevC ? 145 - (parseFloat(prevC.actualDr) / 30) * 135 : y;
                            return (
                              <g key={i}>
                                {i > 0 && <line x1={px} y1={py} x2={x} y2={y} stroke="var(--good-600)" strokeWidth={1.5} />}
                                <circle cx={x} cy={y} r={3} fill="var(--good-600)" />
                              </g>
                            );
                          })}
                        </svg>
                      </div>
                    </div>
                    <div>
                      <div className="tm-sec-label">Predicted vs actual by decile</div>
                      <table className="tm-diff-table" style={{ fontSize: 10 }}>
                        <thead>
                          <tr><th>Decile</th><th style={{ textAlign: 'right' }}>Pred. PD %</th><th style={{ textAlign: 'right' }}>Actual DR %</th></tr>
                        </thead>
                        <tbody>
                          {valResults.calibration.map(c => (
                            <tr key={c.decile}>
                              <td style={{ fontWeight: 600 }}>D{c.decile}</td>
                              <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{c.predPd}%</td>
                              <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700, color: Math.abs(parseFloat(c.predPd) - parseFloat(c.actualDr)) > 3 ? 'var(--warn-700)' : 'var(--good-700)' }}>{c.actualDr}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* Active book scoring */}
              <div className="tm-sec-label" style={{ marginTop: 10 }}><Icon name="bar" size={13} style={{ position:'relative', top: 2 }} /> Active book PD scoring</div>
              <p className="tm-muted" style={{ marginBottom: 12 }}>
                Score each active loan with a loan-level PD from the confirmed model(s).
              </p>

              <div className="tm-compute">
                <Button variant="primary" size="lg" onClick={runScoring} disabled={scoring || scored || !valResults}>
                  {scoring ? `⚡ Scoring — ${Math.min(scoreProgress, totalActiveLoans).toLocaleString()} / ${totalActiveLoans.toLocaleString()}` : scored ? '✓ All loans scored' : '⚡ Score active book'}
                </Button>
                {!valResults && !scored && <span className="tm-muted" style={{ fontSize: 12 }}>Run validation first.</span>}
              </div>

              {scoring && (
                <div style={{ marginTop: 12, height: 6, background: 'var(--ink-100)', borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{ width: `${Math.min(100, (scoreProgress / totalActiveLoans) * 100)}%`, height: '100%', background: 'var(--good-500)', borderRadius: 3, transition: 'width 0.2s' }} />
                </div>
              )}

              {scored && (
                <div className="tm-results" style={{ marginTop: 16 }}>
                  <div className="tm-results__title">
                    <Icon name="check" size={14} />
                    Loan-level PD scored — {totalActiveLoans.toLocaleString()} active loans
                  </div>

                  {/* PD distribution */}
                  <div className="tm-sec-label" style={{ marginTop: 12, marginBottom: 8 }}>PD score distribution</div>
                  <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end', height: 100, marginBottom: 8 }}>
                    {pdDistBins.map((b, i) => {
                      const maxCount = Math.max(...pdDistBins.map(x => x.count));
                      const barH = (b.count / maxCount) * 88;
                      const clr = i <= 1 ? 'var(--good-500)' : i <= 3 ? 'var(--warn-500)' : 'var(--bad-500)';
                      return (
                        <div key={b.label} style={{ flex: 1, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' }}>
                          <div style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--ink-600)', fontWeight: 600, marginBottom: 2 }}>{b.pct}%</div>
                          <div style={{ width: '80%', height: barH, background: clr, borderRadius: '3px 3px 0 0' }} />
                          <div style={{ fontSize: 8, color: 'var(--ink-500)', marginTop: 3, fontFamily: 'var(--font-mono)' }}>{b.label}</div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Summary stats */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginTop: 12 }}>
                    {[
                      { label: 'Mean PD', value: '6.8%', color: 'var(--ink-900)' },
                      { label: 'Median PD', value: '4.2%', color: 'var(--ink-900)' },
                      { label: '90th percentile', value: '18.4%', color: 'var(--warn-700)' },
                    ].map(s => (
                      <div key={s.label} style={{ background: 'rgba(255,255,255,0.7)', padding: '10px 12px', borderRadius: 6 }}>
                        <div style={{ fontSize: 10, color: 'var(--ink-500)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: 4 }}>{s.label}</div>
                        <div style={{ fontSize: 18, fontWeight: 800, color: s.color, fontFamily: 'var(--font-mono)' }}>{s.value}</div>
                      </div>
                    ))}
                  </div>

                  {/* Finalise confirmation */}
                  <div style={{ marginTop: 16, color: 'var(--good-600)', fontSize: 11, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Icon name="check" size={12} /> Finalised. ECL Computation (A8) receives {totalActiveLoans.toLocaleString()} loan-level PD scores as the ML path.
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
};

Object.assign(window, { KiScoreML });
