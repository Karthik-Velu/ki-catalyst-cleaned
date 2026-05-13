/* global React, Button, Tag, Icon, PORTFOLIO_DIMS */
// ============ Suggest Cohorts Panel ============
// 3-mode cohort discovery. Risk metric is context-dependent per page:
//   TM / Vintage (default mode): PD / cumulative default rate
//   Vintage (collection mode):   1 − collection efficiency
//   LGD:                         Recovery rate (higherIsBetter = true)

function schHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

// ─── Mode 1: rank every dimension by spread in the risk metric ───────────────
function buildMode1(dims, baseline, seedStr) {
  return Object.keys(dims).map((dim) => {
    const vals = dims[dim] || [];
    const h = schHash(dim + ':' + seedStr);
    const spread = baseline * (0.07 + (h % 66) / 100);
    const minM = Math.max(0.1, baseline - spread * 0.68);
    const maxM = baseline + spread * 0.32;
    return { dim, segCount: vals.length, minM, maxM, spread, signal: spread / Math.max(0.01, baseline) };
  }).sort((a, b) => b.spread - a.spread);
}

// ─── Mode 2: top-3 auto-selected; all pairwise cross-dim combinations ────────
function buildMode2(dims, baseline, seedStr) {
  const ranked = buildMode1(dims, baseline, seedStr);
  const top = ranked.slice(0, 3).map(r => r.dim);
  const combos = [];
  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const key = top[i] + '×' + top[j];
      const h = schHash(key + ':' + seedStr);
      const segCount = (dims[top[i]] || []).length * (dims[top[j]] || []).length;
      const spread = baseline * (0.22 + (h % 52) / 100);
      const minM = Math.max(0.1, baseline - spread * 0.63);
      const maxM = baseline + spread * 0.37;
      combos.push({ dims: [top[i], top[j]], key, segCount, minM, maxM, spread });
    }
  }
  return combos.sort((a, b) => b.spread - a.spread);
}

// ─── Mode 3: single CART tree (2 levels); leaves ranked by risk metric ────────
function buildCartLeaves(dims, baseline, seedStr, minLeaf, maxLeaf, totalLoans) {
  const ranked = buildMode1(dims, baseline, seedStr);
  if (ranked.length < 2) return [];

  const dim1 = ranked[0].dim;
  const dim2 = ranked[1].dim;
  const vals1 = dims[dim1] || [];
  const vals2 = dims[dim2] || [];

  const half1 = Math.ceil(vals1.length / 2);
  const half2 = Math.ceil(vals2.length / 2);

  const g1Sides = [
    { key: 'A', vals: vals1.slice(0, half1) },
    { key: 'B', vals: vals1.slice(half1) },
  ];
  const g2Sides = [
    { key: 'X', vals: vals2.slice(0, half2) },
    { key: 'Y', vals: vals2.slice(half2) },
  ];

  const leaves = [];
  g1Sides.forEach(g1 => {
    g2Sides.forEach(g2 => {
      const h = schHash(g1.key + g2.key + ':' + seedStr);
      const rawLoans = Math.round(totalLoans / 4 + ((h % 100) - 50) * totalLoans / 220);
      const loans = Math.max(minLeaf, Math.min(maxLeaf, rawLoans));
      if (loans < minLeaf) return;
      const riskDelta =
        (g1.key === 'B' ? 1 : -1) * baseline * 0.15 +
        (g2.key === 'Y' ? 1 : -1) * baseline * 0.10 +
        ((h % 28) - 14) * baseline / 100;
      const metric = Math.max(0.1, baseline + riskDelta);
      const pathStr = `${dim1} ∈ {${g1.vals.slice(0, 2).join(', ')}${g1.vals.length > 2 ? '…' : ''}}`;
      const subStr  = `${dim2} ∈ {${g2.vals.slice(0, 2).join(', ')}${g2.vals.length > 2 ? '…' : ''}}`;
      leaves.push({
        id: g1.key + g2.key,
        path: pathStr,
        subPath: subStr,
        loans,
        metric: parseFloat(metric.toFixed(2)),
        vsBaseline: parseFloat((metric - baseline).toFixed(2)),
        tooLarge: rawLoans > maxLeaf,
        splitDims: [dim1, dim2],
      });
    });
  });
  return leaves.sort((a, b) => b.metric - a.metric);
}

function signalTone(signal) {
  if (signal > 0.42) return { color: 'var(--bad-700)', label: 'High' };
  if (signal > 0.18) return { color: 'var(--warn-600)', label: 'Moderate' };
  return { color: 'var(--good-600)', label: 'Low' };
}

function deltaColor(d, higherIsBetter) {
  if (Math.abs(d) < 0.3) return 'var(--ink-500)';
  return (d > 0) !== higherIsBetter ? 'var(--bad-700)' : 'var(--good-700)';
}

const SuggestCohortsPanel = ({
  open,
  onClose,
  dims,
  metricLabel    = 'Risk metric',
  metricUnit     = '%',
  higherIsBetter = false,
  portfolioBaseline = 9.0,
  contextSeed    = '0',
  totalLoans     = 4200,
  onUseSuggestion,
}) => {
  const [activeTab, setActiveTab]   = React.useState('mode1');
  const [computing, setComputing]   = React.useState(false);
  const [ready, setReady]           = React.useState(false);
  const [minLeaf, setMinLeaf]       = React.useState(150);
  const [maxLeaf, setMaxLeaf]       = React.useState(Math.round(totalLoans * 0.45));

  React.useEffect(() => {
    if (!open) { setReady(false); return; }
    setComputing(true); setReady(false);
    const t = setTimeout(() => { setComputing(false); setReady(true); }, 850);
    return () => clearTimeout(t);
  }, [open, contextSeed, portfolioBaseline]);

  const mode1 = React.useMemo(() =>
    ready ? buildMode1(dims, portfolioBaseline, contextSeed) : [],
    [ready, dims, portfolioBaseline, contextSeed]);

  const mode2 = React.useMemo(() =>
    ready ? buildMode2(dims, portfolioBaseline, contextSeed) : [],
    [ready, dims, portfolioBaseline, contextSeed]);

  const cartLeaves = React.useMemo(() =>
    ready ? buildCartLeaves(dims, portfolioBaseline, contextSeed, minLeaf, maxLeaf, totalLoans) : [],
    [ready, dims, portfolioBaseline, contextSeed, minLeaf, maxLeaf, totalLoans]);

  if (!open) return null;

  const fmt = n => typeof n === 'number'
    ? (Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2))
    : String(n);

  const tabs = [
    { id: 'mode1', label: 'Dimension ranking' },
    { id: 'mode2', label: 'Cross-dimension' },
    { id: 'mode3', label: 'CART cohorts' },
  ];

  return (
    <div style={{ marginTop: 12, border: '1px solid var(--ink-200)', borderRadius: 8, background: 'oklch(0.985 0.005 240)' }}>

      {/* ─── header ─── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderBottom: '1px solid var(--ink-100)', flexWrap: 'wrap' }}>
        <Icon name="sparkles" size={13} style={{ color: 'var(--amber-600)', flexShrink: 0 }} />
        <span style={{ fontWeight: 700, fontSize: 12, marginRight: 4 }}>Suggest Cohorts</span>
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
          Baseline {fmt(portfolioBaseline)}{metricUnit} · {metricLabel}
        </span>
        <div style={{ marginLeft: 'auto' }}>
          <button type="button" className="tm-linkbtn" onClick={onClose}>Close</button>
        </div>
      </div>

      {/* ─── loading ─── */}
      {computing && (
        <div style={{ padding: '20px 14px', textAlign: 'center' }}>
          <span className="tm-muted" style={{ fontSize: 11 }}>↻ Scanning risk dimensions…</span>
        </div>
      )}

      {/* ─── Mode 1: dimension ranking ─── */}
      {!computing && ready && activeTab === 'mode1' && (
        <>
          <div className="tm-muted" style={{ padding: '7px 14px 3px', fontSize: 11 }}>
            Every dimension ranked by spread in <strong>{metricLabel}</strong>. Use a dimension to apply it as the segmentation cut.
          </div>
          <table className="tm-diff-table" style={{ margin: 0 }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>Dimension</th>
                <th style={{ textAlign: 'right' }}>Segments</th>
                <th style={{ textAlign: 'right' }}>Min {metricLabel}</th>
                <th style={{ textAlign: 'right' }}>Max {metricLabel}</th>
                <th style={{ textAlign: 'right' }}>Spread</th>
                <th style={{ textAlign: 'left' }}>Signal</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {mode1.map((r, i) => {
                const tone = signalTone(r.signal);
                return (
                  <tr key={r.dim}>
                    <td className="tm-diff-table__name" style={{ fontSize: 12 }}>
                      {i === 0 && <span style={{ fontSize: 9, fontWeight: 700, color: 'var(--amber-600)', marginRight: 4 }}>★</span>}
                      {r.dim}
                    </td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{r.segCount}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: higherIsBetter ? 'var(--bad-700)' : 'var(--good-600)' }}>
                      {fmt(r.minM)}{metricUnit}
                    </td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: higherIsBetter ? 'var(--good-700)' : 'var(--bad-700)' }}>
                      {fmt(r.maxM)}{metricUnit}
                    </td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: tone.color }}>
                      +{fmt(r.spread)}{metricUnit}
                    </td>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ width: 7, height: 7, borderRadius: 99, background: tone.color, display: 'inline-block' }} />
                        <span style={{ fontSize: 10, color: tone.color, fontWeight: 700 }}>{tone.label}</span>
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <Button variant="outline" size="sm" onClick={() => onUseSuggestion && onUseSuggestion({ dims: [r.dim], mode: 'mode1' })}>
                        Use
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div style={{ padding: '6px 14px', fontSize: 10 }} className="tm-muted">
            Top dimension (★) has the highest between-group variance in {metricLabel.toLowerCase()}. Scanning all {mode1.length} dimensions regardless of active filters.
          </div>
        </>
      )}

      {/* ─── Mode 2: cross-dimension ─── */}
      {!computing && ready && activeTab === 'mode2' && (
        <>
          <div className="tm-muted" style={{ padding: '7px 14px 3px', fontSize: 11 }}>
            Auto-selected top-3 dimensions from Mode 1 combined pairwise. Each cell is a unique combination of two dimension values.
          </div>
          <table className="tm-diff-table" style={{ margin: 0 }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>Combination</th>
                <th style={{ textAlign: 'right' }}>Cells</th>
                <th style={{ textAlign: 'right' }}>Min</th>
                <th style={{ textAlign: 'right' }}>Max</th>
                <th style={{ textAlign: 'right' }}>Spread</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {mode2.map((r, i) => {
                const tone = signalTone(r.spread / Math.max(0.01, portfolioBaseline));
                return (
                  <tr key={r.key}>
                    <td className="tm-diff-table__name" style={{ fontSize: 12 }}>
                      {i === 0 && <span style={{ fontSize: 9, fontWeight: 700, color: 'var(--amber-600)', marginRight: 4 }}>★</span>}
                      <strong>{r.dims.join(' × ')}</strong>
                      <div className="tm-muted" style={{ fontSize: 10, marginTop: 2 }}>
                        {r.segCount} cells · {r.dims.map(d => (dims[d] || []).length).join(' × ')} values
                      </div>
                    </td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{r.segCount}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: higherIsBetter ? 'var(--bad-700)' : 'var(--good-600)' }}>
                      {fmt(r.minM)}{metricUnit}
                    </td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: higherIsBetter ? 'var(--good-700)' : 'var(--bad-700)' }}>
                      {fmt(r.maxM)}{metricUnit}
                    </td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: tone.color }}>
                      +{fmt(r.spread)}{metricUnit}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <Button variant="outline" size="sm" onClick={() => onUseSuggestion && onUseSuggestion({ dims: r.dims, mode: 'mode2' })}>
                        Use
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div style={{ padding: '6px 14px', fontSize: 10 }} className="tm-muted">
            Combinations are from top-3 ranked dimensions only. A 3-way combination would yield {mode1[0] && mode1[1] && mode1[2] ? (dims[mode1[0].dim] || []).length * (dims[mode1[1].dim] || []).length * (dims[mode1[2].dim] || []).length : '—'} cells — use Mode 3 (CART) instead if you need finer granularity.
          </div>
        </>
      )}

      {/* ─── Mode 3: CART leaves ─── */}
      {!computing && ready && activeTab === 'mode3' && (
        <>
          <div style={{ padding: '8px 14px 6px', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', borderBottom: '1px solid var(--ink-100)' }}>
            <span className="tm-muted" style={{ fontSize: 11 }}>
              Single CART decision tree · 2 levels · splits on top-2 ranked dimensions.
            </span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
              Min leaf:
              <input type="number" min={50} max={maxLeaf - 50} step={50} value={minLeaf}
                onChange={e => setMinLeaf(Math.max(50, Math.min(Number(e.target.value), maxLeaf - 50)))}
                style={{ width: 68, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }} />
              loans
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
              Max leaf:
              <input type="number" min={minLeaf + 50} max={totalLoans} step={50} value={maxLeaf}
                onChange={e => setMaxLeaf(Math.max(minLeaf + 50, Math.min(Number(e.target.value), totalLoans)))}
                style={{ width: 68, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }} />
              loans
            </label>
          </div>
          {cartLeaves.length === 0 ? (
            <div style={{ padding: '20px 14px', textAlign: 'center' }} className="tm-muted">
              No leaves satisfy the population bounds. Try widening the min/max leaf range.
            </div>
          ) : (
            <>
              <div className="tm-muted" style={{ padding: '7px 14px 3px', fontSize: 11 }}>
                {cartLeaves.length} leaves · ranked by {metricLabel.toLowerCase()} descending.
                {higherIsBetter ? ' Top leaf has the highest recovery.' : ' Top leaf has the highest risk.'}
              </div>
              <table className="tm-diff-table" style={{ margin: 0 }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>Leaf segment</th>
                    <th style={{ textAlign: 'right' }}>Loans</th>
                    <th style={{ textAlign: 'right' }}>{metricLabel}</th>
                    <th style={{ textAlign: 'right' }}>vs Baseline</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {cartLeaves.map((leaf, i) => {
                    const isWorst = !higherIsBetter && i === 0;
                    const isBest  =  higherIsBetter && i === 0;
                    return (
                      <tr key={leaf.id}>
                        <td className="tm-diff-table__name" style={{ fontSize: 11 }}>
                          {(isWorst || isBest) && (
                            <span style={{ fontSize: 9, fontWeight: 700, color: isWorst ? 'var(--bad-700)' : 'var(--good-700)', marginRight: 4 }}>
                              {isWorst ? '▼' : '▲'}
                            </span>
                          )}
                          <span style={{ fontWeight: 600 }}>{leaf.path}</span>
                          <div className="tm-muted" style={{ fontSize: 10, marginTop: 1 }}>{leaf.subPath}</div>
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>
                          {leaf.loans.toLocaleString()}
                          {leaf.tooLarge && <div style={{ fontSize: 9, color: 'var(--warn-600)' }}>⚠ exceeds max</div>}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: (leaf.metric > portfolioBaseline) !== higherIsBetter ? 'var(--bad-700)' : 'var(--good-700)' }}>
                          {fmt(leaf.metric)}{metricUnit}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: deltaColor(leaf.vsBaseline, higherIsBetter) }}>
                          {leaf.vsBaseline > 0 ? '+' : ''}{fmt(leaf.vsBaseline)}{metricUnit}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <Button variant="outline" size="sm" onClick={() => onUseSuggestion && onUseSuggestion({ dims: leaf.splitDims, mode: 'mode3' })}>
                            Use
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
          <div style={{ padding: '6px 14px', fontSize: 10 }} className="tm-muted">
            "Use" applies the two split dimensions as the segmentation cut. Leaf boundaries are population-level estimates — recalculate after applying filters.
          </div>
        </>
      )}
    </div>
  );
};

window.SuggestCohortsPanel = SuggestCohortsPanel;

// Also export the helper so risk_profile.jsx can use it
window._schBuildMode1 = buildMode1;
window._schBuildMode2 = buildMode2;
