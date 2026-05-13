/* global React, Icon, Tag, Card, Banner, Tile, Button, FilterBar, DATA */
// ============ ECL Computation (M2-A8) ============
// Culminating analytics screen — PD × LGD × EAD → ECL
// Reuses tm-* CSS classes for visual consistency
// Note: useState, useMemo, useRef, useEffect already destructured from React in vintage_curves.jsx

// ---- Segment dims (shared) ----
const ECL_SEG_DIMS = {
  'Product Type':    ['Agricultural','MSME','Consumer','Solar / PAYG','Vehicle'],
  'Geography':       ['Nairobi','Central Kenya','Rift Valley','Western Kenya','Coast'],
  'Orig. Tenure':    ['0-12m','13-24m','25-36m','37-60m','60m+'],
  'Ticket Size':     ['Micro','Small','Medium','Large','Jumbo'],
  'Borrower Seg.':   ['Micro','Small','Medium','Individual','Group / JLG'],
};
// ---- Mock methodology paths ----
const AUM = 2420000000; // KES 2.42B
const TOTAL_LOANS = 12180;

const ECL_PATHS = [
  {
    id: 'vintage-coll', name: 'Vintage Collection',
    formula: 'EAD x (1 - terminal collection rate)',
    prereq: 'A5 collection mode', available: true,
    eclAmt: 181500000, eclRate: 7.50, predicted: 7.8, actual: 7.2, std: 1.14,
  },
  {
    id: 'vintage-pd', name: 'Vintage PD + LGD',
    formula: 'PD(vintage) x LGD x EAD',
    prereq: 'A5 PD mode + A7', available: true,
    eclAmt: 164560000, eclRate: 6.80, predicted: 7.1, actual: 6.5, std: 0.92,
  },
  {
    id: 'tm-pd', name: 'TM PD + LGD',
    formula: 'PD(TM) x LGD x EAD',
    prereq: 'A4 + A7', available: true,
    eclAmt: 172480000, eclRate: 7.13, predicted: 7.4, actual: 6.9, std: 1.05,
  },
];

// ---- Loan-level PD/LGD/ECL ----
// PD comes from the TM/Vintage PD segment (Product Type × Orig. Tenure).
// LGD comes from the LGD-configuration segment (Product Type).
// ECL per loan = EAD x PD x LGD.

// PD lookup — 12-month PD by Product Type x Orig. Tenure bucket.
const PD_TABLE = {
  'Agricultural': { '0-12m': 0.052, '13-24m': 0.078, '25-36m': 0.094, '37-60m': 0.118, '60m+': 0.142 },
  'MSME':         { '0-12m': 0.044, '13-24m': 0.066, '25-36m': 0.081, '37-60m': 0.099, '60m+': 0.121 },
  'Consumer':     { '0-12m': 0.061, '13-24m': 0.088, '25-36m': 0.105, '37-60m': 0.127, '60m+': 0.151 },
  'Solar / PAYG': { '0-12m': 0.038, '13-24m': 0.054, '25-36m': 0.069, '37-60m': 0.084, '60m+': 0.101 },
  'Vehicle':      { '0-12m': 0.029, '13-24m': 0.043, '25-36m': 0.058, '37-60m': 0.072, '60m+': 0.089 },
};

// LGD lookup — by Product Type (from LGD config; segmented mode).
const LGD_TABLE = {
  'Agricultural': 0.64,
  'MSME':         0.58,
  'Consumer':     0.71,
  'Solar / PAYG': 0.49,
  'Vehicle':      0.42,
};

// Cheap deterministic 32-bit hash for stable per-loan seeds.
function loanHash(i, salt = 0) {
  let h = (i + 1) * 2654435761 + salt * 16777619;
  h ^= h >>> 13; h = Math.imul(h, 1597334677); h ^= h >>> 16;
  return h >>> 0;
}

function pick(arr, i, salt) { return arr[loanHash(i, salt) % arr.length]; }

function genLoan(i, totalLoans, totalAum) {
  const productType = pick(ECL_SEG_DIMS['Product Type'], i, 1);
  const geography   = pick(ECL_SEG_DIMS['Geography'],    i, 2);
  const origTenure  = pick(ECL_SEG_DIMS['Orig. Tenure'], i, 3);
  const ticketSize  = pick(ECL_SEG_DIMS['Ticket Size'],  i, 4);
  const borrowerSeg = pick(ECL_SEG_DIMS['Borrower Seg.'], i, 5);
  // EAD: avg ± deterministic spread (±60%)
  const avgEad = totalAum / totalLoans;
  const eadJitter = ((loanHash(i, 6) % 1200) - 600) / 1000; // -0.6..+0.6
  const ead = Math.max(20000, Math.round(avgEad * (1 + eadJitter)));
  const pd  = (PD_TABLE[productType] && PD_TABLE[productType][origTenure]) || 0.07;
  const lgd = LGD_TABLE[productType] || 0.6;
  const ecl = Math.round(ead * pd * lgd);
  return {
    loanId: 'L-' + String(2024_0000 + i + 1),
    productType, geography, origTenure, ticketSize, borrowerSeg,
    ead, pd, lgd, ecl,
  };
}

function genAllLoans(totalLoans, totalAum) {
  const out = new Array(totalLoans);
  for (let i = 0; i < totalLoans; i++) out[i] = genLoan(i, totalLoans, totalAum);
  return out;
}

function loansToCsv(loans) {
  const headers = ['loan_id','product_type','geography','orig_tenure','ticket_size','borrower_segment','ead_kes','pd_12m','lgd','ecl_kes'];
  const lines = [headers.join(',')];
  for (const l of loans) {
    lines.push([
      l.loanId, l.productType, l.geography, l.origTenure, l.ticketSize, l.borrowerSeg,
      l.ead, l.pd.toFixed(4), l.lgd.toFixed(4), l.ecl,
    ].join(','));
  }
  return lines.join('\n');
}

function downloadCsv(filename, csv) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- Portfolio note sections ----
const NOTE_SECTIONS = [
  { id: 'originator', title: 'Originator Overview', content: 'Kwanza Finance Ltd is a Tier-2 NBFI licensed by the Central Bank of Kenya, focused on agricultural and MSME lending across rural and peri-urban geographies. Established in 2016, the originator has built a portfolio of KES 2.42B across 12,180 active loans with an average ticket size of KES 198,700. The deal under review (KF-2024-087 v3) represents the third vintage submitted for securitisation assessment.' },
  { id: 'data-quality', title: 'Data Quality Assessment', content: 'Module 1 ingestion processed 1,847 loan records with 100% field completeness across mandatory columns. Schedule coverage reached 100% with no fallback rules required. Date parsing resolved 23 ambiguous formats; all loan identifiers validated as unique. The data quality score meets the platform threshold for analytics progression without remediation.' },
  { id: 'dpd-method', title: 'DPD Methodology', content: 'DPD was computed using the None allocation method with Earliest Overdue Date as the anchor rule. No modifiers were applied. The DPD delta report showed a mean absolute deviation of 2.1 days against the originator-reported DPD, within the acceptable tolerance band. The methodology was signed off at deal version v3.' },
  { id: 'book-seg', title: 'Book Segmentation', content: 'The matured book comprises 8,240 loans and the active book 12,180 loans. Nine segmentation cuts were configured: Product Type, Geography, Origination Tenure, Ticket Size, Remaining Tenure, Borrower Segment, Repayment Frequency, Loan Purpose, and MOB Band. Agricultural loans represent 38% of the active book by count, with MSME at 24% and Consumer at 18%.' },
  { id: 'pd-method', title: 'PD Methodology', content: 'Three PD paths were evaluated. The Vintage PD + LGD methodology was selected as the final ECL basis, producing a portfolio-level ECL rate of 6.80%. On test-set validation (1,648 held-out loans, 12-month forward period), predicted default rates aligned within 0.92% standard deviation of actual observed rates. The Transition Matrix path produced a comparable 7.13% ECL rate.' },
  { id: 'lgd-config', title: 'LGD Configuration', content: 'The platform model recommended a flat LGD of 62.0% with 85% confidence, derived from 280 write-off loans observed over a 48-month recovery window discounted at 18% per annum (deal implied yield). The analyst accepted the recommendation; no per-segment overrides were applied. The MOB-at-default distribution peaked at 13–24 months, indicating typical seasoning before first default.' },
  { id: 'ecl-result', title: 'ECL & Segment Breakdown', content: 'The finalised ECL stands at KES 164.56M, representing 6.80% of the KES 2.42B active book AUM. The weighted average interest rate (WAI) is 22.4%, providing a net spread of 15.60% over the ECL rate. PAR30 stands at 8.2% and PAR90 at 3.1%. At the segment level, Agricultural loans carry the highest ECL rate at 7.9%, while Vehicle loans show the lowest at 5.4%.' },
];



// =============== MAIN COMPONENT ===============

const EclComputation = ({ onStep } = {}) => {
  const [computing, setComputing] = useState(false);
  const [computed, setComputed] = useState(false);

  // Phase 2
  const [noteGenerated, setNoteGenerated] = useState(false);
  const [noteGenerating, setNoteGenerating] = useState(false);
  const [noteEdits, setNoteEdits] = useState({});
  const [finalised, setFinalised] = useState(false);

  const [selectedPathId, setSelectedPathId] = useState('vintage-pd');

  // Derived
  const activePath = ECL_PATHS.find(p => p.id === selectedPathId);

  // Portfolio KPIs (from selected path)
  const wai = 22.4;
  const par30 = 8.2;
  const par90 = 3.1;
  const eclRate = activePath ? activePath.eclRate : 0;
  const netSpread = (wai - eclRate).toFixed(2);

  // Loan-level: only generate after the user has run Compute ECL.
  const activeLoanCount = (DATA && DATA.deal && DATA.deal.pool && DATA.deal.pool.loans) || TOTAL_LOANS;
  const loans = useMemo(() => {
    if (!computed) return [];
    return genAllLoans(activeLoanCount, AUM);
  }, [computed, activeLoanCount]);
  const previewLoans = loans.slice(0, 8);

  const onDownloadLoans = () => {
    if (!loans.length) return;
    const csv = loansToCsv(loans);
    downloadCsv(`ecl-loans-${selectedPathId}-${loans.length}.csv`, csv);
  };

  const runCompute = () => {
    setComputing(true);
    setTimeout(() => { setComputing(false); setComputed(true); }, 1200);
  };

  const generateNote = () => {
    setNoteGenerating(true);
    setTimeout(() => { setNoteGenerating(false); setNoteGenerated(true); }, 2000);
  };

  const fmtKES = (n) => {
    if (n >= 1e9) return 'KES ' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return 'KES ' + (n / 1e6).toFixed(1) + 'M';
    return 'KES ' + n.toLocaleString();
  };

  return (
    <div className="tm">
      <FilterBar pageId="lta-ecl" />
      {/* ---- strip ---- */}
      <div className="tm-strip">
        <div className="tm-strip__item"><div className="tm-strip__label">AUM</div><div className="tm-strip__value">{fmtKES(AUM)}</div></div>
        <span className="tm-strip__sep">{'\u00b7'}</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Active loans</div><div className="tm-strip__value">{TOTAL_LOANS.toLocaleString()}</div></div>
        <span className="tm-strip__sep">{'\u00b7'}</span>
        <div className="tm-strip__item"><div className="tm-strip__label">Method</div><div className="tm-strip__value">{activePath ? activePath.name : 'Not selected'}</div></div>
        <span className="tm-strip__sep">{'\u00b7'}</span>
        <div className="tm-strip__item"><div className="tm-strip__label">ECL rate</div><div className="tm-strip__value">{activePath ? activePath.eclRate + '%' : '\u2014'}</div></div>
        <div className="tm-strip__status">{finalised ? '\u2713 Finalised' : computed ? '\u25cf Computed' : '\u25cb Draft'}</div>
      </div>

      {/* ==================== PHASE 1: COMPUTE ECL ==================== */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">1</div>
          <div className="tm-phase__title">Compute ECL</div>
          <Tag tone="amber" className="tm-phase__badge">Portfolio ECL {'\u00b7'} loan-level output</Tag>
        </header>
        <div className="tm-phase__body">
          <div className="tm-sec-label">Select Methodology</div>
          <p className="tm-muted" style={{ marginBottom: 12 }}>
            Choose the baseline methodology for portfolio ECL computation.
          </p>

          <table className="tm-diff-table" style={{ marginBottom: 24 }}>
            <thead>
              <tr>
                <th>Methodology</th>
                <th style={{ textAlign: 'right' }}>ECL (KES)</th>
                <th style={{ textAlign: 'right' }}>ECL Rate</th>
                <th style={{ textAlign: 'right' }}>Predicted (Test Set)</th>
                <th style={{ textAlign: 'right' }}>Actual (Test Set)</th>
              </tr>
            </thead>
            <tbody>
              {ECL_PATHS.map(p => {
                const isSel = selectedPathId === p.id;
                return (
                  <tr
                    key={p.id}
                    className={`tm-diff-table__row ${isSel ? 'tm-diff-table__row--sel' : ''}`}
                    onClick={() => { if (p.available && !computed) setSelectedPathId(p.id); }}
                    style={{ cursor: p.available && !computed ? 'pointer' : 'default', opacity: p.available ? 1 : 0.4 }}
                  >
                    <td className="tm-diff-table__name">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {isSel ? <Icon name="check" size={14} style={{ color: 'var(--brand-600)' }} /> : <span style={{ width: 14 }} />}
                        <div style={{ fontWeight: isSel ? 700 : 500 }}>{p.name}</div>
                        {!p.available && <Tag tone="neutral">Locked</Tag>}
                      </div>
                      <div className="tm-muted" style={{ marginLeft: 22, fontSize: 10 }}>{p.formula}</div>
                    </td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: isSel ? 700 : 400 }}>{p.eclAmt ? fmtKES(p.eclAmt) : '\u2014'}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: isSel ? 700 : 400 }}>{p.eclRate ? p.eclRate + '%' : '\u2014'}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{p.predicted ? p.predicted + '%' : '\u2014'}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{p.actual ? p.actual + '%' : '\u2014'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="tm-compute">
            <Button variant="primary" size="lg" onClick={runCompute} disabled={computing || computed}>
              {computing ? '\u26a1 Computing ECL\u2026' : computed ? '\u2713 ECL computed' : '\u26a1 Compute ECL'}
            </Button>
          </div>

          {computed && (
            <>
              {/* ---- Portfolio KPI headline + ki score — single unified panel ---- */}
              <div style={{
                marginTop: 20,
                display: 'grid', gridTemplateColumns: 'auto 1px 1fr',
                background: 'linear-gradient(135deg, oklch(0.18 0.01 240), oklch(0.22 0.02 240))',
                borderRadius: 10, color: '#fff', overflow: 'hidden',
              }}>

                {/* ki score column */}
                <div style={{
                  padding: '22px 28px',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10,
                }}>
                  {/* ki score logo */}
                  <svg viewBox="0 0 249 80" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ width: 110, height: 'auto', flexShrink: 0 }}>
                    <path d="M0 33.4874L34.7483 16.4539V30.0807L0 47.1142V33.4874Z" fill="#0F547E"/>
                    <path d="M0 47.4549L34.7483 64.4884V50.8616L0 33.8281V47.4549Z" fill="#28B2B6"/>
                    <path d="M79.4627 31.5408L66.8663 44.7767L79.7185 63H69.2961L60.9837 50.979L57.4669 54.6876V63H48.9627V16.7064H57.4669V43.2421L68.3369 31.5408H79.4627ZM89.3477 63H80.8435V31.5408H89.3477V63ZM79.8204 21.2463C79.8204 18.305 82.1862 15.9391 85.0636 15.9391C88.0049 15.9391 90.3068 18.305 90.3068 21.2463C90.3068 24.0597 88.0049 26.4255 85.0636 26.4255C82.1862 26.4255 79.8204 24.0597 79.8204 21.2463Z" fill="#0F547E"/>
                    <path d="M103.892 54.24L111.181 52.6415C111.373 55.1352 113.227 57.4371 116.936 57.4371C119.749 57.4371 121.092 55.9664 121.092 54.304C121.092 52.8973 120.133 51.7463 117.703 51.2348L113.547 50.2757C107.473 48.9329 104.723 45.2882 104.723 40.8763C104.723 35.2494 109.711 30.5817 116.488 30.5817C125.44 30.5817 128.445 36.2725 128.829 39.6614L121.731 41.2599C121.476 39.4056 120.133 37.0398 116.552 37.0398C114.314 37.0398 112.524 38.3826 112.524 40.1729C112.524 41.7075 113.675 42.6666 115.401 42.9863L119.877 43.9455C126.079 45.2243 129.213 48.9968 129.213 53.6006C129.213 58.7159 125.248 63.9591 117 63.9591C107.536 63.9591 104.275 57.8207 103.892 54.24ZM146.22 38.4465C141.872 38.4465 138.227 41.5796 138.227 47.2704C138.227 52.9612 141.936 56.1583 146.284 56.1583C150.632 56.1583 152.806 53.2809 153.509 50.8511L160.99 53.3448C159.584 58.588 154.66 63.9591 146.284 63.9591C137.012 63.9591 129.723 56.9256 129.723 47.2704C129.723 37.5513 136.885 30.5817 146.028 30.5817C154.596 30.5817 159.456 35.8888 160.799 41.196L153.19 43.7536C152.422 41.132 150.44 38.4465 146.22 38.4465ZM177.227 56.2222C181.383 56.2222 185.219 53.217 185.219 47.2704C185.219 41.3239 181.383 38.3186 177.227 38.3186C173.07 38.3186 169.234 41.3239 169.234 47.2704C169.234 53.153 173.07 56.2222 177.227 56.2222ZM177.227 30.5817C186.626 30.5817 193.723 37.5513 193.723 47.2704C193.723 56.9256 186.626 63.9591 177.227 63.9591C167.827 63.9591 160.73 56.9256 160.73 47.2704C160.73 37.5513 167.827 30.5817 177.227 30.5817ZM215.782 31.4129V39.9811C214.823 39.7893 213.992 39.7253 213.225 39.7253C208.877 39.7253 205.104 41.8354 205.104 48.6132V63H196.6V31.5408H204.848V36.2086C206.767 32.0524 211.115 31.2851 213.8 31.2851C214.503 31.2851 215.143 31.349 215.782 31.4129ZM223.818 43.6897H237.885C237.757 40.5566 235.711 37.4874 230.851 37.4874C226.439 37.4874 224.01 40.8123 223.818 43.6897ZM238.716 51.8742L245.814 53.9843C244.215 59.4193 239.228 63.9591 231.491 63.9591C222.859 63.9591 215.25 57.7568 215.25 47.1425C215.25 37.1037 222.667 30.5817 230.724 30.5817C240.443 30.5817 246.261 36.784 246.261 46.8868C246.261 48.1016 246.133 49.3805 246.133 49.5084H223.626C223.818 53.6645 227.335 56.6698 231.555 56.6698C235.519 56.6698 237.693 54.6876 238.716 51.8742Z" fill="#28B2B6"/>
                  </svg>

                  {/* Score ring */}
                  <div style={{ position: 'relative', width: 80, height: 80 }}>
                    <svg viewBox="0 0 80 80" style={{ width: 80, height: 80, transform: 'rotate(-90deg)' }}>
                      <circle cx="40" cy="40" r="32" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="7"/>
                      <circle cx="40" cy="40" r="32" fill="none" stroke="#28B2B6" strokeWidth="7"
                        strokeDasharray={`${2 * Math.PI * 32 * 0.74} ${2 * Math.PI * 32 * 0.26}`}
                        strokeLinecap="round"/>
                    </svg>
                    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                      <span style={{ fontSize: 22, fontWeight: 800, fontFamily: 'var(--font-mono)', lineHeight: 1 }}>74</span>
                      <span style={{ fontSize: 8, opacity: 0.5, letterSpacing: '0.5px', textTransform: 'uppercase' }}>/100</span>
                    </div>
                  </div>

                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#28B2B6', letterSpacing: '0.3px' }}>Good</div>
                    <div style={{ fontSize: 9, opacity: 0.45, marginTop: 2 }}>Portfolio-level · M2-A6</div>
                  </div>
                </div>

                {/* Divider */}
                <div style={{ background: 'rgba(255,255,255,0.08)', margin: '20px 0' }} />

                {/* KPI grid */}
                <div style={{ padding: '22px 28px', display: 'flex', alignItems: 'center' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '14px 28px', width: '100%' }}>
                    {[
                      { label: 'Total ECL', value: fmtKES(activePath.eclAmt), sub: activePath.eclRate + '% of AUM' },
                      { label: 'WAI %', value: wai + '%', sub: 'Weighted avg interest' },
                      { label: 'Net Spread', value: netSpread + '%', sub: 'WAI - ECL rate' },
                      { label: 'PAR 30', value: par30 + '%', sub: par30 > 10 ? 'Elevated' : 'Within range' },
                      { label: 'PAR 90', value: par90 + '%', sub: par90 > 5 ? 'Elevated' : 'Within range' },
                      { label: 'Method', value: activePath.name, sub: 'Selected methodology' },
                    ].map(kpi => (
                      <div key={kpi.label}>
                        <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: '0.5px', opacity: 0.6 }}>{kpi.label}</div>
                        <div style={{ fontSize: 18, fontWeight: 800, fontFamily: 'var(--font-mono)' }}>{kpi.value}</div>
                        <div style={{ fontSize: 9, opacity: 0.5 }}>{kpi.sub}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* ---- Loan-level output ---- */}
              <div className="tm-sec-label" style={{ marginTop: 20, display: 'flex', alignItems: 'center', gap: 12 }}>
                <span>Loan-level ECL output</span>
                <Tag tone="info">{loans.length.toLocaleString()} loans</Tag>
              </div>
              <p className="tm-muted" style={{ marginTop: 6, marginBottom: 12 }}>
                Each active loan has a PD (from its Transition Matrix / Vintage segment), an LGD (from its LGD configuration segment) and a final ECL = EAD x PD x LGD.
                Download the full loan-level file for downstream pool construction and structuring.
              </p>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <Button variant="primary" icon="file" onClick={onDownloadLoans} disabled={!loans.length}>
                  Download loan-level ECL (CSV)
                </Button>
                <span className="tm-muted" style={{ fontSize: 11 }}>
                  {loans.length.toLocaleString()} rows {'\u00B7'} loan_id, segment metadata, EAD, PD, LGD, ECL
                </span>
              </div>

              <div className="tm-sec-label" style={{ marginTop: 14, fontSize: 11 }}>Preview {'\u00B7'} first {previewLoans.length} loans</div>
              <div style={{ overflowX: 'auto' }}>
                <table className="tm-diff-table" style={{ marginTop: 8, minWidth: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Loan ID</th>
                      <th style={{ textAlign: 'left' }}>Product</th>
                      <th style={{ textAlign: 'left' }}>Orig. Tenure</th>
                      <th style={{ textAlign: 'right' }}>EAD</th>
                      <th style={{ textAlign: 'right' }}>PD (12M)</th>
                      <th style={{ textAlign: 'right' }}>LGD</th>
                      <th style={{ textAlign: 'right' }}>ECL</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewLoans.map(l => (
                      <tr key={l.loanId}>
                        <td className="tm-diff-table__name" style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{l.loanId}</td>
                        <td style={{ fontSize: 11 }}>{l.productType}</td>
                        <td style={{ fontSize: 11 }}>{l.origTenure}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{fmtKES(l.ead)}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{(l.pd * 100).toFixed(2)}%</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{(l.lgd * 100).toFixed(1)}%</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700 }}>{fmtKES(l.ecl)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </section>

      {/* ==================== PHASE 2: FINALISE ==================== */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">2</div>
          <div className="tm-phase__title">Finalise</div>
          <Tag tone="good" className="tm-phase__badge">Portfolio Note {'\u00b7'} Finalise</Tag>
        </header>
        <div className="tm-phase__body">
          {!computed ? (
            <div style={{ textAlign: 'center', padding: '32px 20px' }}>
              <Icon name="alert" size={28} style={{ color: 'var(--ink-300)', marginBottom: 8 }} />
              <div className="tm-muted" style={{ fontSize: 13 }}>Compute ECL in Phase 1 to proceed.</div>
            </div>
          ) : (
            <>
              {/* ---- Portfolio Note ---- */}
              <div className="tm-sec-label" style={{ marginTop: 8 }}>{'\ud83d\udcdd'} Portfolio Note</div>
              <p className="tm-muted" style={{ marginBottom: 12 }}>AI-drafted analytical narrative. Editable inline. Watermarked draft until published through Part D.</p>

              {!noteGenerated ? (
                <div className="tm-compute">
                  <Button variant="primary" size="lg" onClick={generateNote} disabled={noteGenerating}>
                    {noteGenerating ? '\u2728 Generating Portfolio Note\u2026' : '\u2728 Generate Portfolio Note'}
                  </Button>
                  {noteGenerating && (
                    <div className="tm-muted" style={{ marginTop: 8, fontSize: 11 }}>Drafting 8 sections from upstream analytics data{'\u2026'}</div>
                  )}
                </div>
              ) : (
                <div style={{ position: 'relative', border: '1px solid var(--ink-200)', borderRadius: 8, overflow: 'hidden' }}>
                  {/* Watermark */}
                  <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%) rotate(-30deg)', fontSize: 40, fontWeight: 900, color: 'rgba(0,0,0,0.03)', pointerEvents: 'none', whiteSpace: 'nowrap', fontFamily: 'var(--font-display)' }}>
                    Draft {'\u2014'} ki catalyst | Kaleidofin
                  </div>

                  {/* Note header */}
                  <div style={{ padding: '14px 20px', background: 'var(--ink-50)', borderBottom: '1px solid var(--ink-150)', display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 800, fontSize: 14 }}>Portfolio Note {'\u2014'} KF-2024-087 v3</div>
                      <div className="tm-muted" style={{ fontSize: 10 }}>Kwanza Finance Ltd {'\u00b7'} {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} {'\u00b7'} Auto-saved</div>
                    </div>
                    <Tag tone="warn" style={{ fontSize: 9 }}>DRAFT</Tag>
                  </div>

                  {/* Sections */}
                  <div style={{ maxHeight: 500, overflow: 'auto' }}>
                    {NOTE_SECTIONS.map((sec, si) => (
                      <div key={sec.id} style={{ padding: '14px 20px', borderBottom: si < NOTE_SECTIONS.length - 1 ? '1px solid var(--ink-100)' : 'none' }}>
                        <div style={{ fontWeight: 800, fontSize: 12, marginBottom: 6, color: 'var(--ink-700)', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ color: 'var(--ink-400)', fontFamily: 'var(--font-mono)', fontSize: 10 }}>{si + 1}.</span>
                          {sec.title}
                        </div>
                        <div
                          contentEditable
                          suppressContentEditableWarning
                          style={{ fontSize: 12, lineHeight: 1.7, color: 'var(--ink-600)', outline: 'none', padding: '4px 0', borderRadius: 4 }}
                          onBlur={e => setNoteEdits(ed => ({ ...ed, [sec.id]: e.target.textContent }))}
                        >
                          {noteEdits[sec.id] || sec.content}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ---- Finalise ---- */}
              <div style={{ marginTop: 20 }}>
                <div className="tm-compute">
                  <Button variant="primary" size="lg" onClick={() => setFinalised(true)} disabled={finalised || !noteGenerated}>
                    {finalised ? '\u2713 Finalised' : '\u26a1 Finalise ECL Computation'}
                  </Button>
                  {!noteGenerated && !finalised && <span className="tm-muted" style={{ fontSize: 11 }}>Generate Portfolio Note first.</span>}
                </div>

                {finalised && (
                  <div style={{ marginTop: 12, padding: '12px 14px', background: 'oklch(0.97 0.02 145)', border: '1px solid var(--good-200)', borderRadius: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Icon name="check" size={14} style={{ color: 'var(--good-600)' }} />
                      <span style={{ fontWeight: 700, fontSize: 12, color: 'var(--good-700)' }}>ECL Computation finalised</span>
                    </div>
                    <div className="tm-muted" style={{ marginTop: 4, marginLeft: 22, lineHeight: 1.5 }}>
                      ECL rate {activePath.eclRate}% ({fmtKES(activePath.eclAmt)}) via {activePath.name}.
                      Portfolio Note saved as draft. Downstream Part B (Pool Construction) and Part C (Structuring) will use these values.
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {window.AnalyticsFooterNav && (
        <window.AnalyticsFooterNav
          currentId="ecl"
          finalised={finalised}
          onStep={onStep}
          finalisedHint="✓ ECL finalised · Analytics complete"
          draftHint="Compute and finalise ECL to complete Analytics"
        />
      )}
    </div>
  );
};


// ---- Keep PartPlaceholder for other modules ----
const PartPlaceholder = ({ part, label, story }) => (
  <div className="placeholder">
    <div className="placeholder__title">{label}</div>
    <div className="placeholder__desc">Part {part} is drafted in the roadmap. Module 2, Part A is the current focus for engineering handoff.</div>
    <div className="placeholder__story">{story}</div>
  </div>
);

Object.assign(window, { EclComputation, PartPlaceholder });
