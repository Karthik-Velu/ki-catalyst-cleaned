/* global React, Button, Tag */
// ============ Shared: Suggest Segments panel ============
// Recommends *dimension axes* (not specific values) where the metric
// shows the most spread across the dimension's values. The analyst
// picks a suggestion and the host tab sets those dimensions as its
// active segment cut — after which the finalise table cross-products
// every combination of those dimensions' values automatically.

function ssHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

// Build dimension-set candidates: 1-dim and 2-dim combos from provided dims object
function buildDimSuggestions(dims, baseline, seedStr) {
  const dimNames = Object.keys(dims);
  const templates = [
    [0],
    [1],
    [2],
    [3],
    [4 % dimNames.length],
    [0, 2],
    [0, 1],
    [2, 3],
    [1, 4 % dimNames.length],
  ]
    .map(idxs => idxs.map(i => dimNames[i % dimNames.length]))
    .filter(cutDims => {
      // remove duplicate dims in the set
      return new Set(cutDims).size === cutDims.length;
    });

  const seen = new Set();
  const out = [];
  templates.forEach((cutDims, idx) => {
    const key = cutDims.join('|');
    if (seen.has(key)) return;
    seen.add(key);

    const h = ssHash(key + ':' + seedStr);
    // total segment count = product of each dim's value count
    const segCount = cutDims.reduce((acc, d) => acc * (dims[d] || []).length, 1);
    // mock min and max metric across all combinations
    const spread = baseline * (0.08 + (h % 60) / 100);   // 8%..68% of baseline
    const sign = h % 2 === 0 ? 1 : -1;
    const minM = Math.max(0.5, baseline - spread * 0.6);
    const maxM = baseline + spread * 0.4;
    out.push({
      id: 'ds-' + idx,
      dims: cutDims,
      label: cutDims.join(' × '),
      segCount,
      minMetric: minM,
      maxMetric: maxM,
      spread: maxM - minM,
      sign,
    });
  });

  // Sort by spread descending — most differential cut at top
  out.sort((a, b) => b.spread - a.spread);
  return out;
}

function spreadTone(spread, baseline) {
  const ratio = spread / Math.max(0.01, baseline);
  if (ratio > 0.5) return { color: 'var(--bad-700)', label: 'High spread' };
  if (ratio > 0.25) return { color: 'var(--warn-600)', label: 'Moderate' };
  return { color: 'var(--good-600)', label: 'Low' };
}

const SuggestSegmentsPanel = ({
  open,
  onClose,
  dims,
  metricLabel = 'Metric',
  metricUnit = '%',
  portfolioBaseline = 7.0,
  contextSeed = '0',
  onUseSuggestion,
  extraTabs = [],   // optional: [{ id, label, render: () => ReactNode }]
}) => {
  const [computing, setComputing] = React.useState(false);
  const [rows, setRows] = React.useState([]);
  const [activeTab, setActiveTab] = React.useState('segments');

  React.useEffect(() => {
    if (!open) return;
    setComputing(true);
    setRows([]);
    const t = setTimeout(() => {
      setRows(buildDimSuggestions(dims, portfolioBaseline, String(contextSeed)));
      setComputing(false);
    }, 1100);
    return () => clearTimeout(t);
  }, [open, contextSeed, portfolioBaseline]);

  if (!open) return null;

  const fmt = (n) => (typeof n === 'number' ? (n >= 100 ? n.toFixed(1) : n.toFixed(2)) : n);

  const tabs = [
    { id: 'segments', label: 'Segment cuts' },
    ...extraTabs.map(t => ({ id: t.id, label: t.label })),
  ];
  const activeExtra = extraTabs.find(t => t.id === activeTab);

  return (
    <div style={{ marginTop: 12, border: '1px solid var(--ink-200)', borderRadius: 8, background: 'oklch(0.985 0.005 240)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: '1px solid var(--ink-100)' }}>
        <div style={{ display: 'flex', gap: 4 }}>
          {tabs.map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              style={{
                padding: '5px 12px', fontSize: 12, fontWeight: 700,
                border: '1px solid ' + (activeTab === t.id ? 'var(--ink-300)' : 'transparent'),
                background: activeTab === t.id ? '#fff' : 'transparent',
                color: activeTab === t.id ? 'var(--ink-900)' : 'var(--ink-500)',
                borderRadius: 4, cursor: 'pointer',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        {activeTab === 'segments' && (
          <span className="tm-muted" style={{ fontSize: 11, marginLeft: 8 }}>
            Ranked by spread in {metricLabel.toLowerCase()}. Baseline: {fmt(portfolioBaseline)}{metricUnit}.
          </span>
        )}
        <div style={{ marginLeft: 'auto' }}>
          <button type="button" className="tm-linkbtn" onClick={onClose}>Close</button>
        </div>
      </div>

      {activeTab === 'segments' && (
        <>
          {computing && (
            <div style={{ padding: '24px 14px', textAlign: 'center' }}>
              <div className="tm-muted" style={{ fontSize: 11 }}>↻ Scanning dimension combinations…</div>
            </div>
          )}

          {!computing && rows.length > 0 && (
            <>
              <div className="tm-muted" style={{ padding: '8px 14px 4px', fontSize: 11 }}>
                Selecting a cut generates <strong>every permutation</strong> of its values in the finalise table.
                E.g. selecting Product Type × Orig. Tenure produces {
                  (() => {
                    const r = rows.find(r => r.dims.length === 2);
                    return r ? r.segCount : '—';
                  })()
                } rows (one per combination).
              </div>
              <table className="tm-diff-table" style={{ margin: 0 }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>Suggested cut</th>
                    <th style={{ textAlign: 'right' }}>Segments</th>
                    <th style={{ textAlign: 'right' }}>Min {metricLabel}</th>
                    <th style={{ textAlign: 'right' }}>Max {metricLabel}</th>
                    <th style={{ textAlign: 'right' }}>Spread</th>
                    <th style={{ textAlign: 'left' }}>Signal</th>
                    <th style={{ textAlign: 'right' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => {
                    const tone = spreadTone(r.spread, portfolioBaseline);
                    return (
                      <tr key={r.id}>
                        <td className="tm-diff-table__name" style={{ fontSize: 12 }}>
                          {r.label}
                          <div className="tm-muted" style={{ fontSize: 10, marginTop: 2 }}>
                            {r.dims.join(' → ')}
                          </div>
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>
                          {r.segCount}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--good-600)' }}>
                          {fmt(r.minMetric)}{metricUnit}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--bad-700)' }}>
                          {fmt(r.maxMetric)}{metricUnit}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: tone.color }}>
                          +{fmt(r.spread)}{metricUnit}
                        </td>
                        <td style={{ fontSize: 10 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <span style={{ width: 8, height: 8, borderRadius: 8, background: tone.color, display: 'inline-block' }} />
                            <span style={{ color: tone.color, fontWeight: 700 }}>{tone.label}</span>
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onUseSuggestion && onUseSuggestion({ dims: r.dims })}
                          >
                            Use this cut
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}

          <div style={{ padding: '8px 14px', fontSize: 10 }} className="tm-muted">
            Suggestions are deterministic for this dataset and metric mode. They scan all dimensions regardless of any active exploration filters.
          </div>
        </>
      )}

      {activeExtra && (
        <div>{activeExtra.render()}</div>
      )}
    </div>
  );
};

window.SuggestSegmentsPanel = SuggestSegmentsPanel;
