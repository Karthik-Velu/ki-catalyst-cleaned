/* global React, Button, Icon, Tag, DATA */
// ============ M2-B5 Draft Pool Management ============
const { useState } = React;

const PORTFOLIO = DATA.partB.portfolio;

const INITIAL_DRAFTS = [
  {
    id: 1,
    name: 'Draft A — Agri quality',
    active: true,
    filters: 'product_type = Agricultural, MSME  ·  DPD ≤ 60',
    pool: { loans: 1284, outstanding: 1710, par30: 9.4, par90: 2.8, waInterestRate: 19.1, eclRate: 2.9 },
    eclVersions: [
      { ver: 'v3', eclRate: 2.9, eclAbs: 81.6, filters: 'product_type = Agri,MSME  ·  DPD ≤ 60  ·  outstanding ≤ 1.5M', current: true },
      { ver: 'v2', eclRate: 3.4, eclAbs: 95.2, filters: 'product_type = Agri,MSME  ·  DPD ≤ 90' },
      { ver: 'v1', eclRate: 4.1, eclAbs: 114.8, filters: 'product_type = Agricultural' },
    ],
    topSegments: [
      { dim: 'Product type', label: 'Agricultural', pct: 68.1 },
      { dim: 'DPD bucket',   label: 'Current (0)',  pct: 74.2 },
      { dim: 'Region',       label: 'Western Kenya', pct: 26.4 },
    ],
  },
  {
    id: 2,
    name: 'Draft B — Urban yield',
    active: false,
    filters: 'region = Nairobi, Coast  ·  product_type = MSME, Consumer',
    pool: { loans: 743, outstanding: 1020, par30: 10.8, par90: 3.9, waInterestRate: 21.4, eclRate: 3.2 },
    eclVersions: [
      { ver: 'v2', eclRate: 3.2, eclAbs: 50.4, filters: 'region = Nairobi,Coast  ·  product_type = MSME,Consumer', current: true },
      { ver: 'v1', eclRate: 3.8, eclAbs: 59.1, filters: 'region = Nairobi  ·  product_type = MSME' },
    ],
    topSegments: [
      { dim: 'Product type', label: 'MSME',    pct: 54.2 },
      { dim: 'Region',       label: 'Nairobi', pct: 51.8 },
      { dim: 'ki grade',     label: 'B',       pct: 27.1 },
    ],
  },
  {
    id: 3,
    name: 'Draft C — Seasoned vintages',
    active: false,
    filters: 'origination_year IN 2023,2024  ·  DPD ≤ 30  ·  ki_grade IN A,B,C',
    pool: { loans: 916, outstanding: 1290, par30: 7.2, par90: 1.9, waInterestRate: 18.9, eclRate: 2.2 },
    eclVersions: [
      { ver: 'v1', eclRate: 2.2, eclAbs: 55.1, filters: 'origination_year 2023,2024  ·  DPD ≤ 30  ·  ki_grade A-C', current: true },
    ],
    topSegments: [
      { dim: 'Origination year', label: '2024 H1', pct: 38.2 },
      { dim: 'ki grade',         label: 'B',        pct: 31.4 },
      { dim: 'Product type',     label: 'MSME',     pct: 45.6 },
    ],
  },
];

const METRICS = [
  { key: 'loans',          label: 'Loans',       fmt: v => v.toLocaleString() },
  { key: 'outstanding',    label: 'Outstanding', fmt: v => `KES ${v}M` },
  { key: 'par30',          label: 'PAR30',       fmt: v => `${v}%`, dir: 'lower' },
  { key: 'par90',          label: 'PAR90',       fmt: v => `${v}%`, dir: 'lower' },
  { key: 'waInterestRate', label: 'WA Int Rate', fmt: v => `${v}%`, dir: 'higher' },
  { key: 'eclRate',        label: 'ECL Rate',    fmt: v => `${v}%`, dir: 'lower' },
];

const cellClass = (key, val, baseVal) => {
  const m = METRICS.find(x => x.key === key);
  if (!m || !m.dir || val === baseVal) return '';
  const better = m.dir === 'lower' ? val < baseVal : val > baseVal;
  return better ? 'good' : 'bad';
};

// ---- Draft card ----
const DraftCard = ({ draft, onActivate, onDuplicate, onRename, onArchive }) => {
  const [renaming, setRenaming] = useState(false);
  const [nameVal, setNameVal] = useState(draft.name);

  const commitRename = () => {
    onRename(draft.id, nameVal);
    setRenaming(false);
  };

  return (
    <div className={`draft-card ${draft.active ? 'draft-card--active' : ''}`} onClick={() => !draft.active && onActivate(draft.id)}>
      {draft.active && <span className="draft-card__badge">Active</span>}
      {renaming ? (
        <input
          className="rename-input"
          value={nameVal}
          autoFocus
          onChange={e => setNameVal(e.target.value)}
          onBlur={commitRename}
          onKeyDown={e => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenaming(false); }}
          onClick={e => e.stopPropagation()}
        />
      ) : (
        <div className="draft-card__name">{draft.name}</div>
      )}
      <div className="draft-card__meta">
        {draft.pool.loans.toLocaleString()} loans · ECL {draft.eclVersions[0].eclRate}%
        · {draft.eclVersions.length} ECL version{draft.eclVersions.length > 1 ? 's' : ''}
      </div>
      <div className="draft-card__actions" onClick={e => e.stopPropagation()}>
        <Button variant="ghost" size="sm" icon="edit" onClick={() => setRenaming(true)} title="Rename" />
        <Button variant="ghost" size="sm" icon="copy" onClick={() => onDuplicate(draft.id)} title="Duplicate" />
        <Button variant="ghost" size="sm" icon="archive" onClick={() => onArchive(draft.id)} title="Archive" />
      </div>
    </div>
  );
};

// ---- Draft comparison table ----
const DraftCompareTable = ({ drafts }) => {
  const cols = [
    { label: 'Full Portfolio', data: PORTFOLIO, eclVersions: null, pinned: true },
    ...drafts.map(d => ({ label: d.name, data: d.pool, eclVersions: d.eclVersions, topSegments: d.topSegments, filters: d.filters })),
  ];

  return (
    <div className="draft-compare-wrap">
      <table className="draft-compare-table">
        <thead>
          <tr>
            <th>Metric / Attribute</th>
            {cols.map((c, i) => <th key={i} className={c.pinned ? 'pinned' : ''}>{c.pinned ? '📊 ' : ''}{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          <tr className="section-row"><td colSpan={cols.length + 1}>Pool metrics</td></tr>
          {METRICS.map(m => (
            <tr key={m.key}>
              <td>{m.label}</td>
              {cols.map((c, ci) => {
                const val = c.data[m.key];
                const baseVal = PORTFOLIO[m.key];
                const cc = ci === 0 ? 'pinned' : cellClass(m.key, val, baseVal);
                return <td key={ci} className={cc}>{m.fmt(val)}</td>;
              })}
            </tr>
          ))}

          <tr className="section-row"><td colSpan={cols.length + 1}>Active ECL version</td></tr>
          <tr>
            <td>ECL rate (latest)</td>
            {cols.map((c, ci) => {
              if (c.pinned) return <td key={ci} className="pinned">{PORTFOLIO.eclRate}%</td>;
              const cur = c.eclVersions?.[0];
              const cc = cellClass('eclRate', cur?.eclRate, PORTFOLIO.eclRate);
              return <td key={ci} className={cc}>{cur ? `${cur.eclRate}%` : '—'}</td>;
            })}
          </tr>
          <tr>
            <td>ECL abs (latest)</td>
            {cols.map((c, ci) => {
              if (c.pinned) return <td key={ci} className="pinned">KES {PORTFOLIO.eclAbs}M</td>;
              const cur = c.eclVersions?.[0];
              return <td key={ci}>{ cur ? `KES ${cur.eclAbs}M` : '—'}</td>;
            })}
          </tr>
          <tr>
            <td>ECL versions</td>
            {cols.map((c, ci) => {
              if (c.pinned) return <td key={ci} className="pinned">—</td>;
              return <td key={ci}>{c.eclVersions?.length ?? '—'}</td>;
            })}
          </tr>

          <tr className="section-row"><td colSpan={cols.length + 1}>Top segment concentrations</td></tr>
          {[0, 1, 2].map(segIdx => (
            <tr key={segIdx}>
              <td>Top segment {segIdx + 1}</td>
              {cols.map((c, ci) => {
                if (c.pinned) return <td key={ci} className="pinned">—</td>;
                const seg = c.topSegments?.[segIdx];
                return <td key={ci} style={{ fontSize: 11 }}>{seg ? `${seg.label} (${seg.pct}%)` : '—'}</td>;
              })}
            </tr>
          ))}

          <tr className="section-row"><td colSpan={cols.length + 1}>Active filter summary</td></tr>
          <tr>
            <td>Filters</td>
            {cols.map((c, ci) => {
              if (c.pinned) return <td key={ci} className="pinned">—</td>;
              return (
                <td key={ci} style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--ink-500)', maxWidth: 200, wordBreak: 'break-word' }}>
                  {c.filters || '—'}
                </td>
              );
            })}
          </tr>
        </tbody>
      </table>
    </div>
  );
};

// ---- ECL version history panel ----
const EclVersionHistory = ({ draft }) => (
  <div className="ecl-versions">
    <div className="ecl-versions__title">ECL compute history — {draft.name}</div>
    {draft.eclVersions.map(v => (
      <div key={v.ver} className="ecl-version-row">
        <span className="ecl-version-row__ver">{v.ver}</span>
        <span className="ecl-version-row__val">{v.eclRate}% · KES {v.eclAbs}M</span>
        <span className="ecl-version-row__filters">{v.filters}</span>
        {v.current && <span className="ecl-version-row__badge">Current</span>}
      </div>
    ))}
  </div>
);

// ---- Main Draft Pools ----
const DraftPools = () => {
  const [drafts, setDrafts] = useState(INITIAL_DRAFTS);
  const [nextId, setNextId] = useState(4);
  const [view, setView] = useState('compare'); // compare | history

  const activeDraft = drafts.find(d => d.active) || drafts[0];

  const activate   = id => setDrafts(ds => ds.map(d => ({ ...d, active: d.id === id })));
  const rename     = (id, name) => setDrafts(ds => ds.map(d => d.id === id ? { ...d, name } : d));
  const archive    = id => setDrafts(ds => ds.filter(d => d.id !== id));
  const duplicate  = id => {
    const src = drafts.find(d => d.id === id);
    if (!src) return;
    const newDraft = { ...src, id: nextId, name: `${src.name} (copy)`, active: false };
    setDrafts(ds => [...ds, newDraft]);
    setNextId(n => n + 1);
  };
  const addNew = () => {
    const newDraft = {
      id: nextId, name: `Draft ${String.fromCharCode(64 + nextId)} — New pool`,
      active: false, filters: '(no filters yet)',
      pool: { ...PORTFOLIO },
      eclVersions: [],
      topSegments: [],
    };
    setDrafts(ds => [...ds, newDraft]);
    setNextId(n => n + 1);
  };

  return (
    <div>
      {/* Portfolio comparison strip */}
      <div className="pool-strip" style={{ marginBottom: 16 }}>
        <div className="pool-strip__col pool-strip__col--baseline">
          <div className="pool-strip__col-label">Full Portfolio (pinned baseline)</div>
          <div className="pool-strip__metrics">
            {[
              { label: 'Loans',       val: PORTFOLIO.loans.toLocaleString() },
              { label: 'Outstanding', val: `KES ${PORTFOLIO.outstanding}M` },
              { label: 'PAR30',       val: `${PORTFOLIO.par30}%` },
              { label: 'PAR90',       val: `${PORTFOLIO.par90}%` },
              { label: 'ECL Rate',    val: `${PORTFOLIO.eclRate}%` },
            ].map(m => (
              <div key={m.label} className="pool-strip__metric">
                <div className="pool-strip__metric-label">{m.label}</div>
                <div className="pool-strip__metric-value">{m.val}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="pool-strip__col">
          <div className="pool-strip__col-label">Active draft</div>
          <div className="pool-strip__metrics">
            <div className="pool-strip__metric">
              <div className="pool-strip__metric-label">Name</div>
              <div className="pool-strip__metric-value" style={{ fontSize: 12 }}>{activeDraft?.name || '—'}</div>
            </div>
            <div className="pool-strip__metric">
              <div className="pool-strip__metric-label">Loans</div>
              <div className="pool-strip__metric-value">{activeDraft?.pool.loans.toLocaleString() || '—'}</div>
            </div>
            <div className="pool-strip__metric">
              <div className="pool-strip__metric-label">ECL Rate</div>
              <div className="pool-strip__metric-value pool-strip__metric-value--good">{activeDraft?.eclVersions[0]?.eclRate ?? '—'}%</div>
            </div>
          </div>
        </div>
        <div className="pool-strip__col">
          <div className="pool-strip__col-label">Draft workspace</div>
          <div className="pool-strip__metrics">
            <div className="pool-strip__metric">
              <div className="pool-strip__metric-label">Total drafts</div>
              <div className="pool-strip__metric-value">{drafts.length}</div>
            </div>
            <div className="pool-strip__metric">
              <div className="pool-strip__metric-label">Avg ECL</div>
              <div className="pool-strip__metric-value">{(drafts.reduce((a, d) => a + (d.eclVersions[0]?.eclRate || 0), 0) / drafts.length).toFixed(1)}%</div>
            </div>
          </div>
        </div>
      </div>

      <div className="drafts-layout">
        {/* Draft list */}
        <div className="drafts-list">
          <div className="drafts-list__header">
            <span className="drafts-list__title">Drafts ({drafts.length})</span>
            <Button variant="primary" size="sm" icon="plus" onClick={addNew}>New</Button>
          </div>
          {drafts.map(d => (
            <DraftCard
              key={d.id}
              draft={d}
              onActivate={activate}
              onDuplicate={duplicate}
              onRename={rename}
              onArchive={archive}
            />
          ))}
        </div>

        {/* Draft panel */}
        <div className="drafts-panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                className={`fe-tab ${view === 'compare' ? 'fe-tab--active' : ''}`}
                onClick={() => setView('compare')}
              >
                Side-by-side comparison
              </button>
              <button
                className={`fe-tab ${view === 'history' ? 'fe-tab--active' : ''}`}
                onClick={() => setView('history')}
              >
                ECL version history
              </button>
            </div>
            <Tag tone="outline" style={{ fontSize: 10, fontFamily: 'var(--font-mono)' }}>Full Portfolio pinned</Tag>
          </div>

          {view === 'compare' && (
            <div className="card">
              <div className="card__body card__body--flush">
                <DraftCompareTable drafts={drafts} />
              </div>
            </div>
          )}

          {view === 'history' && (
            <div className="card">
              <div className="card__body">
                {drafts.map(d => (
                  <EclVersionHistory key={d.id} draft={d} />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

window.DraftPools = DraftPools;
