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

// ─── Mode 3: ~100 cohorts from top-3 dimension cross-product, leaf-size-filtered ──
// Each cohort = unique combination of (top-1 value, top-2 value, top-3 value).
// pctOfPop is hash-derived (uniform-ish over 0.2..5.5%); cohorts whose pctOfPop
// falls within [minPct, maxPct] are kept. With min=1, max=5 we expect ~60-120
// surviving cohorts depending on the dim cardinality.
function buildCohorts(dims, baseline, seedStr, minPct, maxPct) {
  const ranked = buildMode1(dims, baseline, seedStr);
  if (ranked.length < 3) return [];

  const dim1 = ranked[0].dim, dim2 = ranked[1].dim, dim3 = ranked[2].dim;
  const valsA = dims[dim1] || [], valsB = dims[dim2] || [], valsC = dims[dim3] || [];

  const cohorts = [];
  let idx = 0;
  valsA.forEach(a => valsB.forEach(b => valsC.forEach(c => {
    const key = a + '|' + b + '|' + c;
    const h = schHash(key + ':' + seedStr);
    const pctOfPop = parseFloat((0.25 + ((h % 10000) / 10000) * 5.25).toFixed(2));
    if (pctOfPop < minPct || pctOfPop > maxPct) return;
    const riskDelta = (((h >> 4) % 100) - 50) * baseline * 0.014;
    const metric = Math.max(0.1, baseline + riskDelta);
    cohorts.push({
      id: 'coh-' + (idx++),
      values: { [dim1]: a, [dim2]: b, [dim3]: c },
      label: `${a} · ${b} · ${c}`,
      pctOfPop,
      metric: parseFloat(metric.toFixed(2)),
      vsBaseline: parseFloat((metric - baseline).toFixed(2)),
      splitDims: [dim1, dim2, dim3],
    });
  })));
  return cohorts;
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
  const [minPct, setMinPct]         = React.useState(1);
  const [maxPct, setMaxPct]         = React.useState(5);
  // Sortable cohort table state
  const [sortBy, setSortBy]         = React.useState('metric');
  const [sortDir, setSortDir]       = React.useState('desc');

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

  const cohortsRaw = React.useMemo(() =>
    ready ? buildCohorts(dims, portfolioBaseline, contextSeed, minPct, maxPct) : [],
    [ready, dims, portfolioBaseline, contextSeed, minPct, maxPct]);

  const cohorts = React.useMemo(() => {
    const sorted = [...cohortsRaw];
    const dir = sortDir === 'asc' ? 1 : -1;
    sorted.sort((a, b) => {
      if (sortBy === 'label')      return dir * a.label.localeCompare(b.label);
      if (sortBy === 'pct')        return dir * (a.pctOfPop - b.pctOfPop);
      if (sortBy === 'vsBaseline') return dir * (a.vsBaseline - b.vsBaseline);
      return dir * (a.metric - b.metric);
    });
    return sorted;
  }, [cohortsRaw, sortBy, sortDir]);

  const toggleSort = (col) => {
    if (sortBy === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortBy(col); setSortDir('desc'); }
  };
  const sortArrow = (col) => sortBy === col ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';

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

      {/* ─── Mode 3: cohorts list ─── */}
      {!computing && ready && activeTab === 'mode3' && (
        <>
          <div style={{ padding: '8px 14px 6px', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', borderBottom: '1px solid var(--ink-100)' }}>
            <span className="tm-muted" style={{ fontSize: 11 }}>
              Cross-product of top-3 ranked dimensions; cohorts filtered to fit the population bounds.
            </span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
              Min %:
              <input type="number" min={0.1} max={maxPct - 0.5} step={0.5} value={minPct}
                onChange={e => setMinPct(Math.max(0.1, Math.min(Number(e.target.value), maxPct - 0.5)))}
                style={{ width: 60, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }} />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
              Max %:
              <input type="number" min={minPct + 0.5} max={50} step={0.5} value={maxPct}
                onChange={e => setMaxPct(Math.max(minPct + 0.5, Math.min(Number(e.target.value), 50)))}
                style={{ width: 60, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }} />
            </label>
            <span className="tm-muted" style={{ fontSize: 10 }}>of population per cohort</span>
          </div>
          {cohorts.length === 0 ? (
            <div style={{ padding: '20px 14px', textAlign: 'center' }} className="tm-muted">
              No cohorts fall within the {minPct}–{maxPct}% bounds. Try widening the range.
            </div>
          ) : (
            <>
              <div className="tm-muted" style={{ padding: '7px 14px 3px', fontSize: 11 }}>
                <strong>{cohorts.length} cohorts</strong> · cross-product of {cohortsRaw[0]?.splitDims.join(' × ')}.
                Click any column header to sort. {higherIsBetter ? 'Worst-collecting cohorts surface at the top.' : 'Worst-performing cohorts surface at the top.'}
              </div>
              <div style={{ maxHeight: 420, overflowY: 'auto' }}>
                <table className="tm-diff-table" style={{ margin: 0 }}>
                  <thead style={{ position: 'sticky', top: 0, background: '#fff', zIndex: 1 }}>
                    <tr>
                      <th style={{ textAlign: 'left',  cursor: 'pointer' }} onClick={() => toggleSort('label')}>Cohort{sortArrow('label')}</th>
                      <th style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => toggleSort('pct')}>% pop{sortArrow('pct')}</th>
                      <th style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => toggleSort('metric')}>{metricLabel}{sortArrow('metric')}</th>
                      <th style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => toggleSort('vsBaseline')}>vs Baseline{sortArrow('vsBaseline')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cohorts.map(c => (
                      <tr key={c.id}>
                        <td className="tm-diff-table__name" style={{ fontSize: 11 }}>
                          <span style={{ fontWeight: 600 }}>{c.label}</span>
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{c.pctOfPop.toFixed(1)}%</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: (c.metric > portfolioBaseline) !== higherIsBetter ? 'var(--bad-700)' : 'var(--good-700)' }}>
                          {fmt(c.metric)}{metricUnit}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: deltaColor(c.vsBaseline, higherIsBetter) }}>
                          {c.vsBaseline > 0 ? '+' : ''}{fmt(c.vsBaseline)}{metricUnit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 12, borderTop: '1px solid var(--ink-100)' }}>
                <span className="tm-muted" style={{ fontSize: 11, flex: 1 }}>
                  Use these cohorts as the segmentation scheme — Validate runs per-cohort metrics, then Finalise commits per-cohort rates.
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => onUseSuggestion && onUseSuggestion({
                    mode: 'cohorts',
                    splitDims: cohorts[0]?.splitDims || [],
                    cohorts,
                  })}
                >
                  Use these {cohorts.length} cohorts →
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};

window.SuggestCohortsPanel = SuggestCohortsPanel;

// Also export the helper so risk_profile.jsx can use it
window._schBuildMode1 = buildMode1;
window._schBuildMode2 = buildMode2;
