/* global React, Card, Banner, Button, Tag, Icon, Tile, FilterBar, DATA, PORTFOLIO_DIMS, SuggestCohortsPanel */
// ============ Portfolio Risk Profile (M2-A3r) ============
// Initial EDA dashboard — raw tape fields only.

const { useState, useMemo } = React;

// ─── Portfolio totals ────────────────────────────────────────────────────────
const RP_TOTAL_LOANS      = 1847;
const RP_ACTIVE_LOANS     = 1410;
const RP_MATURE_LOANS     = 437;
const RP_GROSS_BOOK_KES   = 2.42e9;
const RP_UNIQUE_BORROWERS = 1612;
const RP_AVG_TICKET_KES   = RP_GROSS_BOOK_KES / RP_TOTAL_LOANS;
const RP_AVG_ORIG_TENURE  = 28;
const RP_AVG_MOB          = 14.5;
const RP_WA_INTEREST      = 18.4;

const RP_BOOK_OPTIONS = [
  { id: 'all',    label: 'All loans', count: RP_TOTAL_LOANS,  sub: 'Active + mature/closed' },
  { id: 'active', label: 'Active',    count: RP_ACTIVE_LOANS, sub: 'Currently outstanding' },
  { id: 'mature', label: 'Mature',    count: RP_MATURE_LOANS, sub: 'Matured / closed / written-off' },
];

// ─── Composition data (raw tape) ─────────────────────────────────────────────
// Each dimension has: id, label, category (loan / borrower / asset / time),
// rows = [{ v, count, principal }].
const RP_DIMS_FULL = [
  // ─── loan-level ───────────────────────────────────────────────────────────
  { id: 'product_type', label: 'Product type', category: 'asset', rows: [
    { v: 'Agricultural', count: 980, principal: 1.28e9 },
    { v: 'MSME',         count: 612, principal: 0.78e9 },
    { v: 'Consumer',     count: 255, principal: 0.36e9 },
  ]},
  { id: 'geography', label: 'Geography', category: 'geo', rows: [
    { v: 'Western Kenya', count: 440, principal: 0.58e9 },
    { v: 'Nairobi',       count: 385, principal: 0.55e9 },
    { v: 'Rift Valley',   count: 340, principal: 0.42e9 },
    { v: 'Nyanza',        count: 290, principal: 0.36e9 },
    { v: 'Coast',         count: 240, principal: 0.32e9 },
    { v: 'Eastern',       count: 152, principal: 0.19e9 },
  ]},
  { id: 'branch', label: 'Branch code', category: 'geo', rows: [
    { v: 'BR-NRB-01', count: 245, principal: 0.36e9 },
    { v: 'BR-NRB-02', count: 198, principal: 0.28e9 },
    { v: 'BR-KSM-01', count: 220, principal: 0.27e9 },
    { v: 'BR-ELD-01', count: 188, principal: 0.24e9 },
    { v: 'BR-MOM-01', count: 165, principal: 0.22e9 },
    { v: 'BR-NKR-01', count: 152, principal: 0.19e9 },
    { v: 'BR-NYR-01', count: 142, principal: 0.18e9 },
    { v: 'BR-OTH (8)',count: 537, principal: 0.68e9 },
  ]},
  { id: 'acquisition_channel', label: 'Acquisition channel', category: 'loan', rows: [
    { v: 'Field officer',     count: 712, principal: 0.94e9 },
    { v: 'Branch walk-in',    count: 426, principal: 0.62e9 },
    { v: 'Digital app',       count: 318, principal: 0.31e9 },
    { v: 'Partner / DSA',     count: 224, principal: 0.29e9 },
    { v: 'Referral',          count: 104, principal: 0.16e9 },
    { v: 'Cooperative group', count: 63,  principal: 0.10e9 },
  ]},
  { id: 'repayment_freq', label: 'Repayment frequency', category: 'loan', rows: [
    { v: 'Monthly',   count: 1244, principal: 1.72e9 },
    { v: 'Weekly',    count: 312,  principal: 0.21e9 },
    { v: 'Quarterly', count: 198,  principal: 0.32e9 },
    { v: 'Bullet',    count: 93,   principal: 0.17e9 },
  ]},
  { id: 'interest_rate_type', label: 'Interest rate type', category: 'loan', rows: [
    { v: 'Reducing-balance', count: 1410, principal: 1.87e9 },
    { v: 'Fixed',            count: 372,  principal: 0.41e9 },
    { v: 'Floating',         count: 65,   principal: 0.14e9 },
  ]},
  { id: 'tenure_band', label: 'Original tenure band', category: 'loan', rows: [
    { v: '≤ 6m',   count: 142, principal: 0.05e9 },
    { v: '7–12m',  count: 386, principal: 0.21e9 },
    { v: '13–24m', count: 712, principal: 0.78e9 },
    { v: '25–36m', count: 380, principal: 0.68e9 },
    { v: '37–60m', count: 168, principal: 0.50e9 },
    { v: '> 60m',  count: 59,  principal: 0.20e9 },
  ]},
  { id: 'ticket_band', label: 'Ticket size band', category: 'loan', rows: [
    { v: '< 50k',    count: 165, principal: 0.005e9 },
    { v: '50–200k',  count: 480, principal: 0.058e9 },
    { v: '200–500k', count: 645, principal: 0.225e9 },
    { v: '500k–1M',  count: 410, principal: 0.290e9 },
    { v: '> 1M',     count: 147, principal: 1.842e9 },
  ]},
  { id: 'top_up_flag', label: 'Top-up loan', category: 'loan', rows: [
    { v: 'New',     count: 1485, principal: 1.95e9 },
    { v: 'Top-up',  count: 362,  principal: 0.47e9 },
  ]},
  { id: 'restructured_flag', label: 'Restructured', category: 'loan', rows: [
    { v: 'No',  count: 1753, principal: 2.28e9 },
    { v: 'Yes', count: 94,   principal: 0.14e9 },
  ]},
  { id: 'origination_year', label: 'Origination year', category: 'time', rows: [
    { v: '2022', count: 168, principal: 0.18e9 },
    { v: '2023', count: 342, principal: 0.40e9 },
    { v: '2024', count: 558, principal: 0.72e9 },
    { v: '2025', count: 622, principal: 0.85e9 },
    { v: '2026', count: 157, principal: 0.27e9 },
  ]},

  // ─── borrower-level ───────────────────────────────────────────────────────
  { id: 'borrower_segment', label: 'Borrower segment', category: 'borrower', rows: [
    { v: 'Micro',       count: 580, principal: 0.41e9 },
    { v: 'Small',       count: 472, principal: 0.66e9 },
    { v: 'Medium',      count: 220, principal: 0.54e9 },
    { v: 'Individual',  count: 380, principal: 0.46e9 },
    { v: 'Group / JLG', count: 195, principal: 0.35e9 },
  ]},
  { id: 'borrower_type', label: 'Borrower type', category: 'borrower', rows: [
    { v: 'Individual',  count: 1108, principal: 1.17e9 },
    { v: 'Entity',      count: 544,  principal: 1.10e9 },
    { v: 'JLG group',   count: 195,  principal: 0.15e9 },
  ]},
  { id: 'gender', label: 'Gender (primary borrower)', category: 'borrower', rows: [
    { v: 'Female',          count: 968, principal: 0.99e9 },
    { v: 'Male',            count: 720, principal: 1.15e9 },
    { v: 'N/A (entity)',    count: 159, principal: 0.28e9 },
  ]},
  { id: 'age_band', label: 'Age band (primary borrower)', category: 'borrower', rows: [
    { v: '18–25',  count: 168, principal: 0.12e9 },
    { v: '26–35',  count: 562, principal: 0.66e9 },
    { v: '36–45',  count: 572, principal: 0.82e9 },
    { v: '46–55',  count: 348, principal: 0.50e9 },
    { v: '56+',    count: 197, principal: 0.32e9 },
  ]},
  { id: 'entity_type', label: 'Entity type', category: 'borrower', rows: [
    { v: 'Sole prop',      count: 268, principal: 0.42e9 },
    { v: 'Partnership',    count: 88,  principal: 0.18e9 },
    { v: 'Pvt limited',    count: 132, principal: 0.36e9 },
    { v: 'Cooperative',    count: 56,  principal: 0.14e9 },
    { v: 'N/A (individual)', count: 1303, principal: 1.32e9 },
  ]},
  { id: 'industry', label: 'Industry / sector', category: 'borrower', rows: [
    { v: 'Crop production',   count: 612, principal: 0.78e9 },
    { v: 'Livestock / dairy', count: 248, principal: 0.34e9 },
    { v: 'Retail / wholesale',count: 322, principal: 0.42e9 },
    { v: 'Services',          count: 198, principal: 0.30e9 },
    { v: 'Manufacturing',     count: 112, principal: 0.28e9 },
    { v: 'Transport',         count: 96,  principal: 0.20e9 },
    { v: 'Other',             count: 259, principal: 0.30e9 },
  ]},

  // ─── asset-class ──────────────────────────────────────────────────────────
  { id: 'collateral_type', label: 'Collateral type', category: 'asset', rows: [
    { v: 'Unsecured',       count: 612, principal: 0.55e9 },
    { v: 'Group guarantee', count: 358, principal: 0.32e9 },
    { v: 'Movable asset',   count: 285, principal: 0.41e9 },
    { v: 'Crop / livestock',count: 245, principal: 0.26e9 },
    { v: 'Land / property', count: 198, principal: 0.62e9 },
    { v: 'Vehicle',         count: 149, principal: 0.26e9 },
  ]},
  { id: 'crop_type', label: 'Crop type (Agri only)', category: 'asset', rows: [
    { v: 'Maize',           count: 412, principal: 0.48e9 },
    { v: 'Tea',             count: 198, principal: 0.28e9 },
    { v: 'Coffee',          count: 142, principal: 0.22e9 },
    { v: 'Dairy',           count: 132, principal: 0.18e9 },
    { v: 'Horticulture',    count: 96,  principal: 0.12e9 },
    { v: 'N/A (non-Agri)',  count: 867, principal: 1.14e9 },
  ]},
];

const RP_DIM_BY_ID = Object.fromEntries(RP_DIMS_FULL.map(d => [d.id, d]));
const RP_HEADLINE_DIMS = ['product_type', 'geography', 'acquisition_channel', 'borrower_segment', 'repayment_freq'];
const RP_DEMO_DIMS  = ['borrower_segment', 'borrower_type', 'gender', 'age_band', 'entity_type', 'industry'];
const RP_ASSET_DIMS = ['product_type', 'collateral_type', 'crop_type', 'ticket_band'];
const RP_GEO_DIMS   = ['geography', 'branch'];

// ─── Loan attribute histograms (numeric) ─────────────────────────────────────
const RP_ATTRIBUTES = {
  'Ticket size (KES)': [
    { label: '< 50k',    count: 165 }, { label: '50–200k',  count: 480 },
    { label: '200–500k', count: 645 }, { label: '500k–1M',  count: 410 },
    { label: '> 1M',     count: 147 },
  ],
  'Original tenure (months)': [
    { label: '≤ 6m',  count: 142 }, { label: '7–12m', count: 386 }, { label: '13–24m', count: 712 },
    { label: '25–36m', count: 380 }, { label: '37–60m', count: 168 }, { label: '> 60m', count: 59 },
  ],
  'Remaining tenure (months)': [
    { label: '< 6m', count: 510 }, { label: '6–12m', count: 638 },
    { label: '12–24m', count: 504 }, { label: '> 24m', count: 195 },
  ],
  'Interest rate (% p.a.)': [
    { label: '< 10%', count: 142 }, { label: '10–15%', count: 386 },
    { label: '15–20%', count: 712 }, { label: '20–25%', count: 458 },
    { label: '25–35%', count: 121 }, { label: '≥ 35%', count: 28 },
  ],
  'Months on book': [
    { label: '0–6m', count: 412 }, { label: '6–12m', count: 528 },
    { label: '12–24m', count: 564 }, { label: '24–36m', count: 245 },
    { label: '36+m', count: 98 },
  ],
};

// ─── DPD bucket schema ───────────────────────────────────────────────────────
const RP_DPD_BUCKETS = [
  { id: 'current', label: 'Current'  },
  { id: 'd1_30',   label: '1–30d'    },
  { id: 'd31_60',  label: '31–60d'   },
  { id: 'd61_90',  label: '61–90d'   },
  { id: 'd91_120', label: '91–120d'  },
  { id: 'd120p',   label: '120+'     },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────
function rpHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

// Baseline DPD shape varies by book filter
function dpdBaseline(book) {
  if (book === 'mature') return [55, 4, 3, 3, 5, 30]; // U-shape: matured cleanly OR defaulted
  if (book === 'active') return [65, 14, 9, 6, 4, 2]; // current-heavy
  return [62, 13, 9, 7, 5, 4];                         // all loans
}

function rpDpdDistFor(segValue, totalLoans, dimName, book = 'all') {
  const h = rpHash(segValue + ':' + dimName + ':' + book);
  const baseline = dpdBaseline(book);
  const noise = [
    ((h >> 0)  & 15) - 7,
    ((h >> 4)  & 7)  - 3,
    ((h >> 8)  & 7)  - 3,
    ((h >> 12) & 5)  - 2,
    ((h >> 16) & 5)  - 2,
    ((h >> 20) & 5)  - 2,
  ];
  const raw = baseline.map((b, i) => Math.max(0.5, b + noise[i]));
  const sum = raw.reduce((a, b) => a + b, 0);
  const pcts   = raw.map(r => 100 * r / sum);
  const counts = pcts.map(p => Math.round(totalLoans * p / 100));
  const par30  = pcts.slice(1).reduce((a, b) => a + b, 0);
  const par60  = pcts.slice(2).reduce((a, b) => a + b, 0);
  const par90  = pcts.slice(3).reduce((a, b) => a + b, 0);
  const par120 = pcts.slice(4).reduce((a, b) => a + b, 0);
  return { counts, pcts, par30, par60, par90, par120 };
}

// Scale a dimension's rows by book filter (uniform ratio for the prototype)
function rpScaledRows(dim, book) {
  if (!dim) return [];
  const total = dim.rows.reduce((a, r) => a + r.count, 0);
  const target = book === 'active' ? RP_ACTIVE_LOANS : book === 'mature' ? RP_MATURE_LOANS : RP_TOTAL_LOANS;
  const ratio = target / total;
  return dim.rows.map(r => ({ ...r, count: Math.round(r.count * ratio), principal: r.principal * ratio }));
}

// ─── Top loans (used only for the headline stat now) ──────────────────────────
const RP_TOP10_PRINCIPAL = 195e6;

// ─── Disbursement trend ──────────────────────────────────────────────────────
function rpBuildDisbursementTrend() {
  const months = [];
  const baseV  = 95e6;
  for (let i = 23; i >= 0; i--) {
    const d = new Date(2026, 3 - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const h = rpHash(ym);
    const cyclic   = Math.sin((23 - i) * 0.6) * 0.18;
    const seasonal = Math.cos((23 - i) * 0.5) * 0.10;
    const drift    = ((23 - i) / 23) * 0.22;
    const noise    = ((h % 100) - 50) / 500;
    const volume   = baseV * (1 + cyclic + seasonal + drift + noise);
    const count    = Math.round(volume / (RP_AVG_TICKET_KES * (0.95 + ((h >> 4) % 20) / 200)));
    const avgTkt   = volume / Math.max(1, count);
    months.push({ ym, volume, count, avgTkt });
  }
  return months;
}
const RP_DISBURSEMENT_TREND = rpBuildDisbursementTrend();

// ─── Status mix ──────────────────────────────────────────────────────────────
const RP_STATUS_MIX = [
  { code: 'ACTIVE',       label: 'Active',          count: 1410, tone: 'good'    },
  { code: 'EARLY_CLOSE',  label: 'Early closure',   count: 122,  tone: 'neutral' },
  { code: 'RESTRUCTURED', label: 'Restructured',    count: 94,   tone: 'warn'    },
  { code: 'WRITTEN_OFF',  label: 'Written-off',     count: 154,  tone: 'bad'     },
  { code: 'REPOSSESSED',  label: 'Repossessed',     count: 33,   tone: 'bad'     },
  { code: 'LEGAL',        label: 'Legal recovery',  count: 21,   tone: 'bad'     },
  { code: 'FRAUD',        label: 'Suspected fraud', count: 5,    tone: 'bad'     },
  { code: 'DECEASED',     label: 'Borrower decd.',  count: 8,    tone: 'neutral' },
];

// ─── Formatters ──────────────────────────────────────────────────────────────
const fmtCount = n => n.toLocaleString();
const fmtPct   = p => (Math.abs(p) >= 10 ? p.toFixed(1) : p.toFixed(2)) + '%';
const fmtKes   = v => v >= 1e9 ? `KES ${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `KES ${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `KES ${(v / 1e3).toFixed(0)}k` : `KES ${Math.round(v)}`;
const fmtKesShort = v => v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : Math.round(v).toString();

function dpdCellBg(pct, bucketIdx) {
  if (bucketIdx === 0) {
    if (pct > 70) return 'oklch(0.95 0.07 150)';
    if (pct > 50) return 'oklch(0.97 0.05 150)';
    return 'oklch(0.99 0.02 150)';
  }
  const sev = bucketIdx / 5;
  const a = Math.min(1, pct / 25) * (0.6 + sev * 0.4);
  if (a < 0.1) return 'oklch(0.99 0.01 30)';
  return `oklch(${0.97 - a * 0.15} ${0.05 + a * 0.13} 30)`;
}

// ─── Book filter switch ──────────────────────────────────────────────────────
const BookSwitch = ({ value, onChange }) => (
  <div style={{ display: 'inline-flex', gap: 0, border: '1px solid var(--ink-200)', borderRadius: 6, overflow: 'hidden' }}>
    {RP_BOOK_OPTIONS.map((b, i) => (
      <button key={b.id} type="button" onClick={() => onChange(b.id)}
        style={{
          padding: '6px 12px', fontSize: 11, fontWeight: 600,
          background: value === b.id ? 'var(--ink-900)' : '#fff',
          color: value === b.id ? '#fff' : 'var(--ink-700)',
          border: 'none', borderLeft: i > 0 ? '1px solid var(--ink-200)' : 'none', cursor: 'pointer',
        }}>
        {b.label} <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 400, opacity: 0.7, marginLeft: 4 }}>{b.count.toLocaleString()}</span>
      </button>
    ))}
  </div>
);

// ─── Distribution bar (used in composition + concentration cards) ────────────
const DistributionBar = ({ rows, mode = 'count', palette }) => {
  const pal = palette || [
    'oklch(0.62 0.15 158)', 'oklch(0.65 0.16 220)', 'oklch(0.68 0.14 60)',
    'oklch(0.6 0.16 340)',  'oklch(0.65 0.13 30)',  'oklch(0.55 0.12 280)',
    'oklch(0.7 0.12 100)',  'oklch(0.62 0.13 200)',
  ];
  const total = rows.reduce((a, r) => a + (mode === 'count' ? r.count : r.principal), 0);
  return (
    <div>
      <div style={{ display: 'flex', height: 18, borderRadius: 4, overflow: 'hidden', border: '1px solid var(--ink-100)', marginBottom: 8 }}>
        {rows.map((r, i) => {
          const v = mode === 'count' ? r.count : r.principal;
          const w = (v / total) * 100;
          return <div key={r.v} title={`${r.v}: ${w.toFixed(1)}%`} style={{ width: w + '%', background: pal[i % pal.length] }} />;
        })}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '4px 12px', fontSize: 11 }}>
        {rows.map((r, i) => {
          const v   = mode === 'count' ? r.count : r.principal;
          const pct = (v / total) * 100;
          return (
            <div key={r.v} style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <span style={{ width: 9, height: 9, borderRadius: 2, background: pal[i % pal.length], flexShrink: 0 }} />
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.v}</span>
              <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink-600)', flexShrink: 0 }}>
                {mode === 'count' ? fmtCount(v) : fmtKesShort(v)} · {pct.toFixed(1)}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ─── §1 Portfolio composition ────────────────────────────────────────────────
const CompositionSection = ({ mode, onModeChange, book, exploreDimId, onExploreDimChange }) => {
  const headline = RP_HEADLINE_DIMS.map(id => RP_DIM_BY_ID[id]).filter(Boolean);
  const exploreDim = RP_DIM_BY_ID[exploreDimId];
  const otherDims = RP_DIMS_FULL.filter(d => !RP_HEADLINE_DIMS.includes(d.id));

  return (
    <section className="tm-phase">
      <header className="tm-phase__hdr">
        <div className="tm-phase__num">1</div>
        <div className="tm-phase__title">Portfolio composition</div>
        <Tag tone="info" className="tm-phase__badge">{RP_BOOK_OPTIONS.find(b => b.id === book)?.label} · {RP_BOOK_OPTIONS.find(b => b.id === book)?.count.toLocaleString()} loans</Tag>
        <div className="tm-phase__right">
          <div className="tm-seg">
            <button type="button" className={mode === 'count'     ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => onModeChange('count')}>By loan count</button>
            <button type="button" className={mode === 'principal' ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => onModeChange('principal')}>By outstanding</button>
          </div>
        </div>
      </header>
      <div className="tm-phase__body">
        <div className="tiles">
          <Tile label="Total loans"          value={RP_BOOK_OPTIONS.find(b => b.id === book)?.count.toLocaleString()} sub={RP_BOOK_OPTIONS.find(b => b.id === book)?.sub} />
          <Tile label="Gross book"           value={(RP_GROSS_BOOK_KES / 1e9).toFixed(2)} unit="B KES" sub="Outstanding principal" />
          <Tile label="Unique borrowers"     value={fmtCount(RP_UNIQUE_BORROWERS)} sub={`${(RP_TOTAL_LOANS / RP_UNIQUE_BORROWERS).toFixed(2)} loans / borrower`} />
          <Tile label="Avg ticket size"      value={fmtKesShort(RP_AVG_TICKET_KES)} unit="KES" sub="At disbursement" />
          <Tile label="Avg original tenure"  value={String(RP_AVG_ORIG_TENURE)} unit="mo" sub={`Avg months-on-book ${RP_AVG_MOB}`} />
          <Tile label="Weighted-avg rate"    value={RP_WA_INTEREST.toFixed(1)} unit="% p.a." sub="Across all loans" />
        </div>

        <div style={{ marginTop: 14 }}>
          <Card title={`Population distribution (${mode === 'count' ? 'by loan count' : 'by outstanding principal'})`} sub="Distribution across key categorical dimensions.">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px 24px' }}>
              {headline.map(d => (
                <div key={d.id}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-700)', marginBottom: 6 }}>{d.label}</div>
                  <DistributionBar rows={rpScaledRows(d, book)} mode={mode} />
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div style={{ marginTop: 14 }}>
          <Card
            title="Explore another dimension"
            sub="Switch between any other canonical dimension to see its mix."
            actions={
              <select value={exploreDimId} onChange={e => onExploreDimChange(e.target.value)}
                style={{ padding: '5px 10px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 12 }}>
                {otherDims.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            }>
            {exploreDim && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-700)', marginBottom: 6 }}>{exploreDim.label}</div>
                <DistributionBar rows={rpScaledRows(exploreDim, book)} mode={mode} />
              </div>
            )}
          </Card>
        </div>
      </div>
    </section>
  );
};

// ─── §2 DPD distribution heatmap (no risk metric selector) ───────────────────
const DpdHeatmapSection = ({ cutDimId, onCutDimChange, mode, book }) => {
  const dim = RP_DIM_BY_ID[cutDimId];
  const rows = useMemo(() => {
    const scaled = rpScaledRows(dim, book);
    return scaled.map(r => {
      const dist = rpDpdDistFor(r.v, r.count, dim.id, book);
      return { label: r.v, baseLoans: r.count, weight: mode === 'count' ? r.count : r.principal, ...dist };
    });
  }, [cutDimId, mode, book]);

  const totalWeight = rows.reduce((a, r) => a + r.weight, 0);
  const portfolioPcts = useMemo(() => {
    const sums = [0, 0, 0, 0, 0, 0];
    rows.forEach(r => r.pcts.forEach((p, i) => { sums[i] += p * r.weight; }));
    return sums.map(s => s / Math.max(1, totalWeight));
  }, [rows, totalWeight]);
  const portfolioPar90 = portfolioPcts.slice(3).reduce((a, b) => a + b, 0);

  return (
    <section className="tm-phase">
      <header className="tm-phase__hdr">
        <div className="tm-phase__num">2</div>
        <div className="tm-phase__title">DPD distribution by segment</div>
        <Tag tone="info" className="tm-phase__badge">days_past_due · point-in-time</Tag>
        <div className="tm-phase__right" style={{ gap: 10 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600 }}>
            Cut by:
            <select value={cutDimId} onChange={e => onCutDimChange(e.target.value)}
              style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }}>
              {RP_DIMS_FULL.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </label>
        </div>
      </header>
      <div className="tm-phase__body">
        <Card>
          <div style={{ overflowX: 'auto' }}>
            <table className="tm-diff-table" style={{ margin: 0, minWidth: '100%' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>{dim?.label}</th>
                  <th style={{ textAlign: 'right' }}>Loans</th>
                  {RP_DPD_BUCKETS.map(b => <th key={b.id} style={{ textAlign: 'right' }}>{b.label}</th>)}
                  <th style={{ textAlign: 'right', borderLeft: '2px solid var(--ink-200)' }}>30+</th>
                  <th style={{ textAlign: 'right' }}>90+</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const tone =
                    r.par90 > portfolioPar90 * 1.4 ? 'var(--bad-700)' :
                    r.par90 > portfolioPar90 * 1.1 ? 'var(--warn-700)' :
                    r.par90 < portfolioPar90 * 0.7 ? 'var(--good-700)' : 'var(--ink-800)';
                  return (
                    <tr key={r.label}>
                      <td className="tm-diff-table__name" style={{ fontSize: 12 }}>{r.label}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{fmtCount(r.baseLoans)}</td>
                      {r.pcts.map((p, i) => (
                        <td key={i} style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, background: dpdCellBg(p, i), color: 'var(--ink-800)' }}>
                          {p.toFixed(1)}%
                        </td>
                      ))}
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: 'var(--ink-700)', borderLeft: '2px solid var(--ink-200)' }}>
                        {r.par30.toFixed(1)}%
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: tone }}>
                        {r.par90.toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td style={{ fontWeight: 700, fontSize: 11 }}>Portfolio (weighted)</td>
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700 }}>{rows.reduce((a, r) => a + r.baseLoans, 0).toLocaleString()}</td>
                  {portfolioPcts.map((p, i) => (
                    <td key={i} style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: 'var(--ink-700)' }}>{p.toFixed(1)}%</td>
                  ))}
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, borderLeft: '2px solid var(--ink-200)' }}>
                    {portfolioPcts.slice(1).reduce((a, b) => a + b, 0).toFixed(1)}%
                  </td>
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700 }}>
                    {portfolioPar90.toFixed(1)}%
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      </div>
    </section>
  );
};

// ─── §3 Attribute distributions + explore-by-segment card ────────────────────
const Histogram = ({ bins }) => {
  const total = bins.reduce((a, b) => a + b.count, 0);
  const max = Math.max(...bins.map(b => b.count));
  return (
    <div>
      {bins.map(b => {
        const pct = (b.count / total) * 100;
        const w = (b.count / max) * 100;
        return (
          <div key={b.label} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '3px 0' }}>
            <span style={{ width: 78, fontSize: 11, color: 'var(--ink-700)', flexShrink: 0 }}>{b.label}</span>
            <div style={{ flex: 1, height: 12, background: 'var(--ink-50)', borderRadius: 3 }}>
              <div style={{ height: '100%', width: w + '%', background: 'oklch(0.7 0.12 220)', borderRadius: 3 }} />
            </div>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, width: 80, textAlign: 'right', color: 'var(--ink-600)', flexShrink: 0 }}>
              {fmtCount(b.count)} · {pct.toFixed(1)}%
            </span>
          </div>
        );
      })}
    </div>
  );
};

// Synthetic "attribute mean by segment" — deterministic per (attr, segValue, dim)
function rpAttrMeanBySegment(attrLabel, dim) {
  const baseMean = {
    'Ticket size (KES)':         RP_AVG_TICKET_KES,
    'Original tenure (months)':  RP_AVG_ORIG_TENURE,
    'Remaining tenure (months)': 14,
    'Interest rate (% p.a.)':    RP_WA_INTEREST,
    'Months on book':            RP_AVG_MOB,
  }[attrLabel] || 1;

  return dim.rows.map(r => {
    const h = rpHash(attrLabel + '|' + r.v + '|' + dim.id);
    const delta = ((h % 100) - 50) / 100;
    const mean = baseMean * (1 + delta * 0.45);
    return { label: r.v, mean, count: r.count };
  });
}

const AttributeSection = ({ exploreAttr, exploreDimId, onExploreAttrChange, onExploreDimChange }) => {
  const dim = RP_DIM_BY_ID[exploreDimId];
  const segRows = useMemo(() => dim ? rpAttrMeanBySegment(exploreAttr, dim) : [], [exploreAttr, exploreDimId]);
  const isPctOrRate = exploreAttr === 'Interest rate (% p.a.)';
  const formatMean = (v) => isPctOrRate ? `${v.toFixed(2)}%` : (exploreAttr === 'Ticket size (KES)' ? fmtKesShort(v) : `${v.toFixed(1)} mo`);
  const overall = segRows.reduce((a, r) => a + r.mean * r.count, 0) / Math.max(1, segRows.reduce((a, r) => a + r.count, 0));
  const maxAbs = Math.max(...segRows.map(r => Math.abs(r.mean - overall)));

  return (
    <section className="tm-phase">
      <header className="tm-phase__hdr">
        <div className="tm-phase__num">3</div>
        <div className="tm-phase__title">Loan attribute distributions</div>
        <Tag tone="info" className="tm-phase__badge">Numeric fields · binned</Tag>
      </header>
      <div className="tm-phase__body">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14, marginBottom: 14 }}>
          {Object.entries(RP_ATTRIBUTES).map(([label, bins]) => (
            <Card key={label} title={label}><Histogram bins={bins} /></Card>
          ))}
        </div>

        <Card
          title="Explore attribute by segment"
          sub="Compare any numeric attribute across the values of any categorical dimension."
          actions={
            <div style={{ display: 'flex', gap: 8 }}>
              <select value={exploreAttr} onChange={e => onExploreAttrChange(e.target.value)}
                style={{ padding: '5px 10px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 12 }}>
                {Object.keys(RP_ATTRIBUTES).map(a => <option key={a} value={a}>{a}</option>)}
              </select>
              <select value={exploreDimId} onChange={e => onExploreDimChange(e.target.value)}
                style={{ padding: '5px 10px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 12 }}>
                {RP_DIMS_FULL.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            </div>
          }>
          <div>
            <div className="tm-muted" style={{ fontSize: 11, marginBottom: 8 }}>
              Mean <strong>{exploreAttr.toLowerCase()}</strong> per <strong>{dim?.label}</strong> value. Portfolio mean: <strong>{formatMean(overall)}</strong>.
            </div>
            {segRows.map(r => {
              const diff = r.mean - overall;
              const w = (Math.abs(diff) / Math.max(0.001, maxAbs)) * 50;
              return (
                <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', borderBottom: '1px solid var(--ink-50)' }}>
                  <span style={{ width: 160, fontSize: 11, color: 'var(--ink-800)', flexShrink: 0 }}>{r.label}</span>
                  <span style={{ width: 90, fontFamily: 'var(--font-mono)', fontSize: 11, textAlign: 'right', flexShrink: 0, color: 'var(--ink-700)' }}>
                    {formatMean(r.mean)}
                  </span>
                  <div style={{ flex: 1, height: 12, position: 'relative' }}>
                    <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, background: 'var(--ink-300)' }} />
                    <div style={{
                      position: 'absolute',
                      top: 2, height: 8,
                      left: diff < 0 ? `${50 - w}%` : '50%',
                      width: w + '%',
                      background: diff > 0 ? 'oklch(0.65 0.16 30)' : 'oklch(0.65 0.16 220)',
                      borderRadius: 2,
                    }} />
                  </div>
                  <span style={{ width: 75, fontFamily: 'var(--font-mono)', fontSize: 10, color: diff > 0 ? 'var(--bad-700)' : 'var(--good-700)', textAlign: 'right', flexShrink: 0 }}>
                    {diff > 0 ? '+' : ''}{formatMean(diff).replace(/^\+/, '')}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </section>
  );
};

// ─── §4 Concentration risk (redesigned) ──────────────────────────────────────
function rpConcentrationMetrics(dim) {
  const total = dim.rows.reduce((a, r) => a + r.count, 0);
  const sorted = [...dim.rows].sort((a, b) => b.count - a.count);
  const top1 = (sorted[0].count / total) * 100;
  const top3 = (sorted.slice(0, 3).reduce((a, r) => a + r.count, 0) / total) * 100;
  // Herfindahl-Hirschman style index (0..10000 scaled)
  const hhi = sorted.reduce((a, r) => a + Math.pow((r.count / total) * 100, 2), 0);
  let tone = 'good', label = 'Low concentration';
  if (top1 > 60 || hhi > 4500) { tone = 'bad';  label = 'High concentration'; }
  else if (top1 > 40 || hhi > 2500) { tone = 'warn'; label = 'Moderate'; }
  return { top1, top3, hhi, tone, label, topValue: sorted[0].v };
}

const ConcentrationCard = ({ title, dimIds }) => (
  <Card title={title}>
    <table className="tm-diff-table" style={{ margin: 0 }}>
      <thead>
        <tr>
          <th style={{ textAlign: 'left' }}>Dimension</th>
          <th style={{ textAlign: 'left' }}>Largest value</th>
          <th style={{ textAlign: 'right' }}>Top-1 %</th>
          <th style={{ textAlign: 'right' }}>Top-3 %</th>
          <th style={{ textAlign: 'right' }}>HHI</th>
          <th style={{ textAlign: 'left' }}>Signal</th>
        </tr>
      </thead>
      <tbody>
        {dimIds.map(id => {
          const dim = RP_DIM_BY_ID[id];
          if (!dim) return null;
          const m = rpConcentrationMetrics(dim);
          return (
            <tr key={id}>
              <td className="tm-diff-table__name" style={{ fontSize: 11 }}>{dim.label}</td>
              <td style={{ fontSize: 11 }}>{m.topValue}</td>
              <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: m.top1 > 60 ? 'var(--bad-700)' : m.top1 > 40 ? 'var(--warn-700)' : 'var(--ink-700)' }}>{m.top1.toFixed(1)}%</td>
              <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{m.top3.toFixed(1)}%</td>
              <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--ink-600)' }}>{Math.round(m.hhi)}</td>
              <td><Tag tone={m.tone}>{m.label}</Tag></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </Card>
);

const ConcentrationSection = () => {
  const top10Pct = (RP_TOP10_PRINCIPAL / RP_GROSS_BOOK_KES) * 100;
  return (
    <section className="tm-phase">
      <header className="tm-phase__hdr">
        <div className="tm-phase__num">4</div>
        <div className="tm-phase__title">Concentration risk</div>
        <Tag tone="info" className="tm-phase__badge">Demographic · Asset class · Geography</Tag>
      </header>
      <div className="tm-phase__body">
        <p className="tm-muted" style={{ marginBottom: 8 }}>
          Top 10 loans by outstanding hold <strong>{fmtKes(RP_TOP10_PRINCIPAL)}</strong> — <strong>{top10Pct.toFixed(1)}%</strong> of the book.
          Loan-level concentration is small; the meaningful concentration sits at the categorical level below.
        </p>
        <p className="tm-muted" style={{ marginBottom: 14, fontSize: 11 }}>
          <strong>Top-1 %</strong> = share of the single largest segment value · <strong>Top-3 %</strong> = combined share of the three largest ·{' '}
          <strong>HHI</strong> (Herfindahl index, sum of squared shares, 0–10 000) flags concentration ≥ 2 500 as moderate, ≥ 4 500 as high.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 14 }}>
          <ConcentrationCard title="Borrower demographics"   dimIds={RP_DEMO_DIMS}  />
          <ConcentrationCard title="Asset class concentration" dimIds={RP_ASSET_DIMS} />
          <ConcentrationCard title="Geographic concentration"  dimIds={RP_GEO_DIMS}   />
        </div>
      </div>
    </section>
  );
};

// ─── §5 Disbursement trend ───────────────────────────────────────────────────
const DisbursementChart = () => {
  const W = 760, H = 220;
  const pad = { t: 14, r: 46, b: 36, l: 46 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const maxVol  = Math.max(...RP_DISBURSEMENT_TREND.map(d => d.volume));
  const maxTkt  = Math.max(...RP_DISBURSEMENT_TREND.map(d => d.avgTkt));
  const n = RP_DISBURSEMENT_TREND.length;
  const barW = plotW / n * 0.75;
  const linePts = RP_DISBURSEMENT_TREND.map((d, i) => {
    const x = pad.l + (i + 0.5) * (plotW / n);
    const y = pad.t + plotH - (d.avgTkt / maxTkt) * plotH;
    return `${x},${y}`;
  }).join(' ');
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
      {[0, 0.25, 0.5, 0.75, 1].map(t => (
        <line key={t} x1={pad.l} y1={pad.t + plotH * (1 - t)} x2={pad.l + plotW} y2={pad.t + plotH * (1 - t)} stroke="var(--ink-100)" />
      ))}
      {[0, 0.5, 1].map(t => (
        <text key={t} x={pad.l - 6} y={pad.t + plotH * (1 - t) + 3} fontSize="9" fill="var(--ink-500)" textAnchor="end">{fmtKesShort(maxVol * t)}</text>
      ))}
      {[0, 0.5, 1].map(t => (
        <text key={t} x={pad.l + plotW + 6} y={pad.t + plotH * (1 - t) + 3} fontSize="9" fill="var(--ink-500)" textAnchor="start">{fmtKesShort(maxTkt * t)}</text>
      ))}
      {RP_DISBURSEMENT_TREND.map((d, i) => {
        const x = pad.l + (i + 0.5) * (plotW / n) - barW / 2;
        const h = (d.volume / maxVol) * plotH;
        return <rect key={d.ym} x={x} y={pad.t + plotH - h} width={barW} height={h} fill="oklch(0.7 0.12 220)" rx="1" />;
      })}
      <polyline points={linePts} fill="none" stroke="oklch(0.6 0.16 30)" strokeWidth="1.6" />
      {RP_DISBURSEMENT_TREND.map((d, i) => {
        const x = pad.l + (i + 0.5) * (plotW / n);
        const y = pad.t + plotH - (d.avgTkt / maxTkt) * plotH;
        return <circle key={d.ym} cx={x} cy={y} r="2" fill="oklch(0.6 0.16 30)" />;
      })}
      {RP_DISBURSEMENT_TREND.map((d, i) =>
        i % 4 === 0 || i === n - 1 ? (
          <text key={d.ym} x={pad.l + (i + 0.5) * (plotW / n)} y={H - 18} fontSize="9" fill="var(--ink-500)" textAnchor="middle">{d.ym}</text>
        ) : null
      )}
      <g transform={`translate(${pad.l},${H - 8})`}>
        <rect x="0" y="-6" width="9" height="8" fill="oklch(0.7 0.12 220)" />
        <text x="14" y="0" fontSize="9" fill="var(--ink-600)">Disbursement volume (KES, left)</text>
        <line x1="190" y1="-2" x2="206" y2="-2" stroke="oklch(0.6 0.16 30)" strokeWidth="1.6" />
        <circle cx="198" cy="-2" r="2" fill="oklch(0.6 0.16 30)" />
        <text x="212" y="0" fontSize="9" fill="var(--ink-600)">Avg ticket (KES, right)</text>
      </g>
    </svg>
  );
};

// Stacked monthly disbursement by selected dimension
const DisbursementByDim = ({ dimId }) => {
  const dim = RP_DIM_BY_ID[dimId];
  if (!dim) return null;
  const total = dim.rows.reduce((a, r) => a + r.count, 0);
  const palette = ['oklch(0.62 0.15 158)', 'oklch(0.65 0.16 220)', 'oklch(0.68 0.14 60)', 'oklch(0.6 0.16 340)', 'oklch(0.65 0.13 30)', 'oklch(0.55 0.12 280)', 'oklch(0.7 0.12 100)', 'oklch(0.62 0.13 200)'];
  const W = 760, H = 200;
  const pad = { t: 10, r: 30, b: 50, l: 46 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const maxVol = Math.max(...RP_DISBURSEMENT_TREND.map(d => d.volume));
  const n = RP_DISBURSEMENT_TREND.length;
  const barW = plotW / n * 0.75;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
      {[0, 0.5, 1].map(t => (
        <line key={t} x1={pad.l} y1={pad.t + plotH * (1 - t)} x2={pad.l + plotW} y2={pad.t + plotH * (1 - t)} stroke="var(--ink-100)" />
      ))}
      {[0, 0.5, 1].map(t => (
        <text key={t} x={pad.l - 6} y={pad.t + plotH * (1 - t) + 3} fontSize="9" fill="var(--ink-500)" textAnchor="end">{fmtKesShort(maxVol * t)}</text>
      ))}
      {RP_DISBURSEMENT_TREND.map((d, i) => {
        const x = pad.l + (i + 0.5) * (plotW / n) - barW / 2;
        const h = (d.volume / maxVol) * plotH;
        const baseY = pad.t + plotH - h;
        let yCursor = baseY;
        const h1 = rpHash(d.ym + ':' + dimId);
        return dim.rows.map((row, j) => {
          // jitter each month's share so the stack mix wobbles realistically
          const drift = ((h1 >> (j * 3)) & 15) - 7;
          const share = Math.max(0.005, (row.count / total) * (1 + drift / 30));
          const segH = h * share;
          const y0 = yCursor;
          yCursor += segH;
          return <rect key={d.ym + ':' + row.v} x={x} y={y0} width={barW} height={segH} fill={palette[j % palette.length]} />;
        });
      })}
      {RP_DISBURSEMENT_TREND.map((d, i) =>
        i % 4 === 0 || i === n - 1 ? (
          <text key={d.ym} x={pad.l + (i + 0.5) * (plotW / n)} y={H - 24} fontSize="9" fill="var(--ink-500)" textAnchor="middle">{d.ym}</text>
        ) : null
      )}
      {/* Legend */}
      <g transform={`translate(${pad.l},${H - 8})`}>
        {dim.rows.slice(0, 8).map((row, j) => (
          <g key={row.v} transform={`translate(${j * 95},0)`}>
            <rect x="0" y="-6" width="9" height="8" fill={palette[j % palette.length]} />
            <text x="14" y="0" fontSize="9" fill="var(--ink-600)">{row.v.length > 12 ? row.v.slice(0, 12) + '…' : row.v}</text>
          </g>
        ))}
      </g>
    </svg>
  );
};

const DisbursementSection = ({ cutDimId, onCutDimChange }) => {
  const last3   = RP_DISBURSEMENT_TREND.slice(-3);
  const first3  = RP_DISBURSEMENT_TREND.slice(0, 3);
  const lastAvg  = last3.reduce((a, d) => a + d.volume, 0)  / last3.length;
  const firstAvg = first3.reduce((a, d) => a + d.volume, 0) / first3.length;
  const trendPct = ((lastAvg / firstAvg) - 1) * 100;
  return (
    <section className="tm-phase">
      <header className="tm-phase__hdr">
        <div className="tm-phase__num">5</div>
        <div className="tm-phase__title">Disbursement trend</div>
        <Tag tone={trendPct > 5 ? 'good' : trendPct < -5 ? 'warn' : 'info'} className="tm-phase__badge">
          Last 24 months · {trendPct > 0 ? '+' : ''}{trendPct.toFixed(0)}% vs early window
        </Tag>
      </header>
      <div className="tm-phase__body">
        <Card title="Monthly disbursements" sub="Volume bars + avg ticket line.">
          <div style={{ display: 'flex', justifyContent: 'center' }}><DisbursementChart /></div>
        </Card>
        <div style={{ marginTop: 14 }}>
          <Card
            title="Disbursement mix over time"
            sub="Monthly volume stacked by the selected dimension — surfaces mix drift."
            actions={
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600 }}>
                Cut by:
                <select value={cutDimId} onChange={e => onCutDimChange(e.target.value)}
                  style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }}>
                  {RP_DIMS_FULL.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                </select>
              </label>
            }>
            <div style={{ display: 'flex', justifyContent: 'center' }}><DisbursementByDim dimId={cutDimId} /></div>
          </Card>
        </div>
      </div>
    </section>
  );
};

// ─── §6 Status mix ───────────────────────────────────────────────────────────
const StatusMixSection = () => {
  const total = RP_STATUS_MIX.reduce((a, s) => a + s.count, 0);
  const TONE_COLOR = { good: 'var(--good-600)', warn: 'var(--warn-500)', bad: 'var(--bad-600)', neutral: 'var(--ink-400)' };
  return (
    <section className="tm-phase">
      <header className="tm-phase__hdr">
        <div className="tm-phase__num">6</div>
        <div className="tm-phase__title">Status mix</div>
        <Tag tone="info" className="tm-phase__badge">Raw status field · {total.toLocaleString()} loans</Tag>
      </header>
      <div className="tm-phase__body">
        <Card>
          <div style={{ display: 'flex', height: 22, borderRadius: 4, overflow: 'hidden', border: '1px solid var(--ink-100)', marginBottom: 12 }}>
            {RP_STATUS_MIX.filter(s => s.count > 0).map(s => (
              <div key={s.code} title={`${s.label}: ${s.count}`} style={{ width: ((s.count / total) * 100) + '%', background: TONE_COLOR[s.tone] }} />
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, fontSize: 11 }}>
            {RP_STATUS_MIX.map(s => (
              <div key={s.code} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 10, height: 10, borderRadius: 2, background: TONE_COLOR[s.tone], flexShrink: 0 }} />
                <span style={{ flex: 1 }}>{s.label}</span>
                <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink-600)' }}>
                  {fmtCount(s.count)} · {((s.count / total) * 100).toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </section>
  );
};

// ─── §7 / §8 Dimension ranking + cross-dim (PAR90 default; selectable) ───────
const RP_RISK_METRICS = [
  { id: 'par30',  label: 'PAR30 %'    },
  { id: 'par60',  label: 'PAR60 %'    },
  { id: 'par90',  label: 'PAR90 %'    },
  { id: 'par120', label: 'PAR120+ %'  },
];

function rpRankRows(book, riskMetric) {
  return RP_DIMS_FULL.map(d => {
    const metrics = d.rows.map(r => rpDpdDistFor(r.v, 100, d.id, book)[riskMetric]);
    const minM = Math.min(...metrics);
    const maxM = Math.max(...metrics);
    const spread = maxM - minM;
    return { dim: d.label, dimId: d.id, segCount: d.rows.length, minM, maxM, spread, signal: spread / Math.max(0.01, (minM + maxM) / 2) };
  }).sort((a, b) => b.spread - a.spread);
}

function rpCrossRows(book, riskMetric) {
  const ranked = rpRankRows(book, riskMetric);
  const top = ranked.slice(0, 3);
  const combos = [];
  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const dA = RP_DIM_BY_ID[top[i].dimId];
      const dB = RP_DIM_BY_ID[top[j].dimId];
      const cells = [];
      dA.rows.forEach(a => dB.rows.forEach(b => {
        cells.push(rpDpdDistFor(a.v + '|' + b.v, 100, dA.id + 'x' + dB.id, book)[riskMetric]);
      }));
      combos.push({
        dims: [dA.label, dB.label], dimIds: [dA.id, dB.id], key: dA.id + '×' + dB.id,
        segCount: dA.rows.length * dB.rows.length,
        minM: Math.min(...cells), maxM: Math.max(...cells), spread: Math.max(...cells) - Math.min(...cells),
      });
    }
  }
  return combos.sort((a, b) => b.spread - a.spread);
}

const RankBadge = ({ signal }) => {
  const tone = signal > 0.45 ? 'bad' : signal > 0.20 ? 'warn' : 'good';
  const label = signal > 0.45 ? 'High signal' : signal > 0.20 ? 'Moderate' : 'Low signal';
  return <Tag tone={tone}>{label}</Tag>;
};

const DimensionRankingSection = ({ book, riskMetric, onRiskMetricChange, suggestOpen, onToggleSuggest, onStep }) => {
  const rows  = useMemo(() => rpRankRows(book, riskMetric),  [book, riskMetric]);
  const cross = useMemo(() => rpCrossRows(book, riskMetric), [book, riskMetric]);
  const metricLabel = RP_RISK_METRICS.find(m => m.id === riskMetric)?.label || riskMetric;
  const maxSpread = Math.max(...rows.map(r => r.spread), 1);

  // baseline for SuggestCohorts
  const baseline = useMemo(() => {
    const allRows = RP_DIMS_FULL.flatMap(d => d.rows.map(r => ({ ...r, dimId: d.id })));
    let sumW = 0, sumM = 0;
    allRows.forEach(r => {
      const m = rpDpdDistFor(r.v, r.count, r.dimId, book)[riskMetric];
      sumW += r.count; sumM += m * r.count;
    });
    return sumM / Math.max(1, sumW);
  }, [book, riskMetric]);

  // dims as PORTFOLIO_DIMS-shaped object for SuggestCohortsPanel
  const cohortDims = useMemo(() => Object.fromEntries(RP_DIMS_FULL.map(d => [d.label, d.rows.map(r => r.v)])), []);

  return (
    <>
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">7</div>
          <div className="tm-phase__title">Dimension ranking</div>
          <Tag tone="info" className="tm-phase__badge">All {rows.length} dimensions · ranked by spread in {metricLabel}</Tag>
          <div className="tm-phase__right" style={{ gap: 10 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600 }}>
              Risk metric:
              <select value={riskMetric} onChange={e => onRiskMetricChange(e.target.value)}
                style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }}>
                {RP_RISK_METRICS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <Button variant={suggestOpen ? 'primary' : 'outline'} size="sm" icon="sparkles" onClick={onToggleSuggest}>
              {suggestOpen ? '✕ Hide' : 'Suggest Cohorts'}
            </Button>
          </div>
        </header>
        <div className="tm-phase__body">
          <p className="tm-muted" style={{ marginBottom: 12 }}>
            Each dimension evaluated independently. Spread = max {metricLabel} − min {metricLabel} across its values.
            High-spread dimensions are the strongest segmentation candidates downstream.
          </p>

          <SuggestCohortsPanel
            open={suggestOpen}
            onClose={onToggleSuggest}
            dims={cohortDims}
            metricLabel={metricLabel}
            metricUnit="%"
            higherIsBetter={false}
            portfolioBaseline={baseline}
            contextSeed={`rp:${book}:${riskMetric}`}
            totalLoans={RP_BOOK_OPTIONS.find(b => b.id === book)?.count || RP_TOTAL_LOANS}
            onUseSuggestion={() => { onToggleSuggest(); if (onStep) onStep('tm'); }}
          />

          <Card title="Dimension-level risk spread" sub={`Top 8 of ${rows.length} canonical dimensions evaluated. Higher spread = more differentiation in ${metricLabel} across this dimension's values.`}>
            <div className="tm-muted" style={{ fontSize: 11, marginBottom: 10 }}>
              Showing the <strong>top 8 dimensions</strong> by spread. All {rows.length} canonical dimensions across loan_master, borrower_profile and asset_class_extension were evaluated.
            </div>
            <div>
              {rows.slice(0, 8).map((r, i) => {
                const w = Math.max(2, (r.spread / maxSpread) * 240);
                return (
                  <div key={r.dimId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--ink-50)' }}>
                    <div style={{ width: 180, fontSize: 12, fontWeight: i < 3 ? 600 : 400, color: 'var(--ink-800)', flexShrink: 0 }}>
                      {i === 0 && <span style={{ fontSize: 9, color: 'var(--amber-600)', marginRight: 4 }}>★</span>}
                      {r.dim}
                    </div>
                    <div style={{ width: 260, position: 'relative', height: 16, flexShrink: 0 }}>
                      <div style={{ position: 'absolute', left: 0, top: 4, height: 8, width: '100%', background: 'var(--ink-100)', borderRadius: 4 }} />
                      <div style={{ position: 'absolute', left: 0, top: 4, height: 8, width: w, borderRadius: 4, background: i < 2 ? 'var(--bad-500)' : i < 5 ? 'var(--warn-400)' : 'var(--ink-300)' }} />
                    </div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, width: 60, textAlign: 'right', flexShrink: 0, fontWeight: 700 }}>+{r.spread.toFixed(2)}%</div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--ink-500)', width: 100, flexShrink: 0 }}>{r.minM.toFixed(1)}–{r.maxM.toFixed(1)}%</div>
                    <RankBadge signal={r.signal} />
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </section>

      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">8</div>
          <div className="tm-phase__title">Cross-dimensional combinations</div>
          <Tag tone="info" className="tm-phase__badge">Top-3 dimensions · pairwise · {metricLabel}</Tag>
        </header>
        <div className="tm-phase__body">
          <Card>
            <table className="tm-diff-table" style={{ margin: 0 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>Combination</th>
                  <th style={{ textAlign: 'right' }}>Cells</th>
                  <th style={{ textAlign: 'right' }}>Min {metricLabel}</th>
                  <th style={{ textAlign: 'right' }}>Max {metricLabel}</th>
                  <th style={{ textAlign: 'right' }}>Spread</th>
                </tr>
              </thead>
              <tbody>
                {cross.map((r, i) => (
                  <tr key={r.key}>
                    <td className="tm-diff-table__name" style={{ fontSize: 12 }}>
                      {i === 0 && <span style={{ fontSize: 9, fontWeight: 700, color: 'var(--amber-600)', marginRight: 4 }}>★</span>}
                      <strong>{r.dims.join(' × ')}</strong>
                    </td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{r.segCount}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--good-600)' }}>{r.minM.toFixed(2)}%</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--bad-700)' }}>{r.maxM.toFixed(2)}%</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: 'var(--bad-700)' }}>+{r.spread.toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      </section>
    </>
  );
};

// ─── Main page ───────────────────────────────────────────────────────────────
const PortfolioRiskProfile = ({ onStep }) => {
  const [book, setBook]                         = useState('all');
  const [compositionMode, setCompMode]          = useState('count');
  const [compositionExplore, setCompositionExp] = useState('interest_rate_type');
  const [heatmapCut, setHeatmapCut]             = useState('product_type');
  const [attrExploreAttr, setAttrExploreAttr]   = useState('Ticket size (KES)');
  const [attrExploreDim,  setAttrExploreDim]    = useState('product_type');
  const [trendCutDim, setTrendCutDim]           = useState('product_type');
  const [riskMetric, setRiskMetric]             = useState('par90');
  const [suggestOpen, setSuggestOpen]           = useState(false);

  return (
    <div className="tm">
      <FilterBar pageId="lta-risk-profile" />

      <div className="tm-strip">
        <div className="tm-strip__item">
          <div className="tm-strip__label">Book</div>
          <div className="tm-strip__value" style={{ display: 'flex', alignItems: 'center', gap: 0 }}>
            <BookSwitch value={book} onChange={setBook} />
          </div>
        </div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item">
          <div className="tm-strip__label">Borrowers</div>
          <div className="tm-strip__value">{fmtCount(RP_UNIQUE_BORROWERS)}</div>
        </div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item">
          <div className="tm-strip__label">Gross book</div>
          <div className="tm-strip__value">{(RP_GROSS_BOOK_KES / 1e9).toFixed(2)}B KES</div>
        </div>
        <div className="tm-strip__status">● Raw tape · point-in-time</div>
      </div>

      <CompositionSection         mode={compositionMode} onModeChange={setCompMode} book={book}
                                  exploreDimId={compositionExplore} onExploreDimChange={setCompositionExp} />
      <DpdHeatmapSection          cutDimId={heatmapCut} onCutDimChange={setHeatmapCut} mode={compositionMode} book={book} />
      <AttributeSection           exploreAttr={attrExploreAttr} exploreDimId={attrExploreDim}
                                  onExploreAttrChange={setAttrExploreAttr} onExploreDimChange={setAttrExploreDim} />
      <ConcentrationSection />
      <DisbursementSection        cutDimId={trendCutDim} onCutDimChange={setTrendCutDim} />
      <StatusMixSection />
      <DimensionRankingSection    book={book} riskMetric={riskMetric} onRiskMetricChange={setRiskMetric}
                                  suggestOpen={suggestOpen} onToggleSuggest={() => setSuggestOpen(v => !v)}
                                  onStep={onStep} />
    </div>
  );
};

window.PortfolioRiskProfile = PortfolioRiskProfile;
