/* global React, Card, Banner, Button, Tag, Icon, Tile, FilterBar, DATA, PORTFOLIO_DIMS, SuggestCohortsPanel */
/* global _schBuildMode1, _schBuildMode2 */
// ============ Portfolio Risk Profile (M2-A3r) ============
// Initial EDA — runs BEFORE TM, Vintage Curves, LGD. No model-derived fields
// (no ki_grade, no PD, no ECL, no LGD). All sections use raw tape fields only:
// product_type · geography · acquisition_channel · borrower_segment ·
// repayment_freq · disbursed_amount · original_tenure · remaining_tenure ·
// interest_rate · months_on_book · disbursement_date · days_past_due ·
// dpd_bucket · outstanding_principal · status

const { useState, useMemo } = React;

// ─── Portfolio totals (raw tape aggregates) ──────────────────────────────────
const RP_TOTAL_LOANS      = 1847;
const RP_GROSS_BOOK_KES   = 2.42e9;
const RP_UNIQUE_BORROWERS = 1612;
const RP_AVG_TICKET_KES   = RP_GROSS_BOOK_KES / RP_TOTAL_LOANS;
const RP_AVG_ORIG_TENURE  = 28;   // months
const RP_AVG_MOB          = 14.5; // months
const RP_WA_INTEREST      = 18.4; // % p.a.

// ─── Composition: counts + outstanding principal by dimension ────────────────
const RP_COMPOSITION = {
  'Product Type': [
    { v: 'Agricultural', count: 980, principal: 1.28e9 },
    { v: 'MSME',         count: 612, principal: 0.78e9 },
    { v: 'Consumer',     count: 255, principal: 0.36e9 },
  ],
  'Geography': [
    { v: 'Western Kenya', count: 440, principal: 0.58e9 },
    { v: 'Nairobi',       count: 385, principal: 0.55e9 },
    { v: 'Rift Valley',   count: 340, principal: 0.42e9 },
    { v: 'Nyanza',        count: 290, principal: 0.36e9 },
    { v: 'Coast',         count: 240, principal: 0.32e9 },
    { v: 'Eastern',       count: 152, principal: 0.19e9 },
  ],
  'Acquisition Channel': [
    { v: 'Field officer',     count: 712, principal: 0.94e9 },
    { v: 'Branch walk-in',    count: 426, principal: 0.62e9 },
    { v: 'Digital app',       count: 318, principal: 0.31e9 },
    { v: 'Partner / DSA',     count: 224, principal: 0.29e9 },
    { v: 'Referral',          count: 104, principal: 0.16e9 },
    { v: 'Cooperative group', count: 63,  principal: 0.10e9 },
  ],
  'Borrower Seg.': [
    { v: 'Micro',          count: 580, principal: 0.41e9 },
    { v: 'Small',          count: 472, principal: 0.66e9 },
    { v: 'Medium',         count: 220, principal: 0.54e9 },
    { v: 'Individual',     count: 380, principal: 0.46e9 },
    { v: 'Group / JLG',    count: 195, principal: 0.35e9 },
  ],
  'Repayment Freq.': [
    { v: 'Monthly',   count: 1244, principal: 1.72e9 },
    { v: 'Weekly',    count: 312,  principal: 0.21e9 },
    { v: 'Quarterly', count: 198,  principal: 0.32e9 },
    { v: 'Bullet',    count: 93,   principal: 0.17e9 },
  ],
};

// ─── Loan attribute histograms (raw tape) ────────────────────────────────────
const RP_ATTRIBUTES = {
  'Ticket size (KES)': [
    { label: '< 50k',     count: 165 },
    { label: '50–200k',   count: 480 },
    { label: '200–500k',  count: 645 },
    { label: '500k–1M',   count: 410 },
    { label: '> 1M',      count: 147 },
  ],
  'Original tenure (months)': [
    { label: '≤ 6m',   count: 142 },
    { label: '7–12m',  count: 386 },
    { label: '13–24m', count: 712 },
    { label: '25–36m', count: 380 },
    { label: '37–60m', count: 168 },
    { label: '> 60m',  count: 59  },
  ],
  'Remaining tenure (months)': [
    { label: '< 6m',   count: 510 },
    { label: '6–12m',  count: 638 },
    { label: '12–24m', count: 504 },
    { label: '> 24m',  count: 195 },
  ],
  'Interest rate (% p.a.)': [
    { label: '< 10%',   count: 142 },
    { label: '10–15%',  count: 386 },
    { label: '15–20%',  count: 712 },
    { label: '20–25%',  count: 458 },
    { label: '25–35%',  count: 121 },
    { label: '≥ 35%',   count: 28  },
  ],
  'Months on book': [
    { label: '0–6m',   count: 412 },
    { label: '6–12m',  count: 528 },
    { label: '12–24m', count: 564 },
    { label: '24–36m', count: 245 },
    { label: '36+m',   count: 98  },
  ],
};

// ─── DPD bucket schema ───────────────────────────────────────────────────────
const RP_DPD_BUCKETS = [
  { id: 'current', label: 'Current', loDay: 0,   hiDay: 0   },
  { id: 'd1_30',   label: '1–30d',   loDay: 1,   hiDay: 30  },
  { id: 'd31_60',  label: '31–60d',  loDay: 31,  hiDay: 60  },
  { id: 'd61_90',  label: '61–90d',  loDay: 61,  hiDay: 90  },
  { id: 'd91_120', label: '91–120d', loDay: 91,  hiDay: 120 },
  { id: 'd120p',   label: '120+',    loDay: 121, hiDay: 9999 },
];

const RP_RISK_METRICS = [
  { id: 'par30',  label: 'PAR30 %',   sumFrom: 'd1_30'  },
  { id: 'par60',  label: 'PAR60 %',   sumFrom: 'd31_60' },
  { id: 'par90',  label: 'PAR90 %',   sumFrom: 'd61_90' },
  { id: 'par120', label: 'PAR120+ %', sumFrom: 'd91_120' },
];

// ─── Hash + deterministic DPD distribution generator ─────────────────────────
function rpHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

// Returns { counts, pcts, par30, par60, par90, par120 } where pcts is array
// matching RP_DPD_BUCKETS ordering.
function rpDpdDistFor(segValue, totalLoans, dimName) {
  const h = rpHash(segValue + ':' + dimName);
  // Baseline portfolio shape: current-heavy
  const baseline = [62, 13, 9, 7, 5, 4];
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
  const par30  = pcts.slice(1).reduce((a, b) => a + b, 0); // ≥1 day already past due
  const par60  = pcts.slice(2).reduce((a, b) => a + b, 0);
  const par90  = pcts.slice(3).reduce((a, b) => a + b, 0);
  const par120 = pcts.slice(4).reduce((a, b) => a + b, 0);
  return { counts, pcts, par30, par60, par90, par120 };
}

// ─── Concentration: top-10 loans by outstanding principal ────────────────────
const RP_TOP_LOANS = [
  { id: 'LN-008412', product: 'MSME',         geography: 'Nairobi',       channel: 'Branch walk-in', principal: 28.5e6 },
  { id: 'LN-008087', product: 'MSME',         geography: 'Nairobi',       channel: 'Partner / DSA',  principal: 24.2e6 },
  { id: 'LN-009103', product: 'Agricultural', geography: 'Rift Valley',   channel: 'Field officer',  principal: 21.8e6 },
  { id: 'LN-008671', product: 'MSME',         geography: 'Coast',         channel: 'Branch walk-in', principal: 19.4e6 },
  { id: 'LN-007942', product: 'MSME',         geography: 'Nairobi',       channel: 'Referral',       principal: 18.1e6 },
  { id: 'LN-009541', product: 'Agricultural', geography: 'Western Kenya', channel: 'Field officer',  principal: 16.7e6 },
  { id: 'LN-008298', product: 'Consumer',     geography: 'Nairobi',       channel: 'Digital app',    principal: 15.9e6 },
  { id: 'LN-007811', product: 'MSME',         geography: 'Eastern',       channel: 'Branch walk-in', principal: 14.6e6 },
  { id: 'LN-009208', product: 'Agricultural', geography: 'Nyanza',        channel: 'Cooperative',    principal: 13.8e6 },
  { id: 'LN-008604', product: 'MSME',         geography: 'Rift Valley',   channel: 'Field officer',  principal: 12.9e6 },
];

// ─── Disbursement trend: last 24 months ──────────────────────────────────────
function rpBuildDisbursementTrend() {
  const months = [];
  const baseV  = 95e6;
  for (let i = 23; i >= 0; i--) {
    const d = new Date(2026, 3 - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const h = rpHash(ym);
    const cyclic   = Math.sin((23 - i) * 0.6) * 0.18;
    const seasonal = Math.cos((23 - i) * 0.5) * 0.10;
    const drift    = ((23 - i) / 23) * 0.22; // ~+22% over 24 months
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
  { code: 'MATURED',      label: 'Matured',         count: 0,    tone: 'neutral' },
  { code: 'EARLY_CLOSE',  label: 'Early closure',   count: 122,  tone: 'neutral' },
  { code: 'RESTRUCTURED', label: 'Restructured',    count: 94,   tone: 'warn'    },
  { code: 'WRITTEN_OFF',  label: 'Written-off',     count: 154,  tone: 'bad'     },
  { code: 'REPOSSESSED',  label: 'Repossessed',     count: 33,   tone: 'bad'     },
  { code: 'LEGAL',        label: 'Legal recovery',  count: 21,   tone: 'bad'     },
  { code: 'FRAUD',        label: 'Suspected fraud', count: 5,    tone: 'bad'     },
  { code: 'DECEASED',     label: 'Borrower decd.',  count: 8,    tone: 'neutral' },
];

// ─── Formatting helpers ──────────────────────────────────────────────────────
const fmtCount = n => n.toLocaleString();
const fmtPct   = p => (Math.abs(p) >= 10 ? p.toFixed(1) : p.toFixed(2)) + '%';
const fmtKes   = v => {
  if (v >= 1e9) return `KES ${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `KES ${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `KES ${(v / 1e3).toFixed(0)}k`;
  return `KES ${Math.round(v)}`;
};
const fmtKesShort = v => {
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)}k`;
  return Math.round(v).toString();
};

// Cell colour intensity for DPD heatmap (0..100)
function dpdCellBg(pct, bucketIdx) {
  if (bucketIdx === 0) {
    // Current — green tint
    if (pct > 70) return 'oklch(0.95 0.07 150)';
    if (pct > 50) return 'oklch(0.97 0.05 150)';
    return 'oklch(0.99 0.02 150)';
  }
  // DPD buckets — red intensity grows with pct AND severity
  const sev = bucketIdx / 5; // 0.2 .. 1.0
  const a = Math.min(1, pct / 25) * (0.6 + sev * 0.4);
  if (a < 0.1) return 'oklch(0.99 0.01 30)';
  return `oklch(${0.97 - a * 0.15} ${0.05 + a * 0.13} 30)`;
}

// ─── §1 Portfolio composition (tiles + distribution bars) ────────────────────
const CompositionDistBar = ({ rows, mode }) => {
  const total = rows.reduce((a, r) => a + (mode === 'count' ? r.count : r.principal), 0);
  const palette = [
    'oklch(0.62 0.15 158)', 'oklch(0.65 0.16 220)', 'oklch(0.68 0.14 60)',
    'oklch(0.6 0.16 340)',  'oklch(0.65 0.13 30)',  'oklch(0.55 0.12 280)',
  ];
  return (
    <div>
      <div style={{ display: 'flex', height: 18, borderRadius: 4, overflow: 'hidden', border: '1px solid var(--ink-100)', marginBottom: 8 }}>
        {rows.map((r, i) => {
          const v = mode === 'count' ? r.count : r.principal;
          const w = (v / total) * 100;
          return <div key={r.v} title={`${r.v}: ${fmtPct(w)}`} style={{ width: w + '%', background: palette[i % palette.length] }} />;
        })}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '4px 12px', fontSize: 11 }}>
        {rows.map((r, i) => {
          const v   = mode === 'count' ? r.count : r.principal;
          const pct = (v / total) * 100;
          return (
            <div key={r.v} style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <span style={{ width: 9, height: 9, borderRadius: 2, background: palette[i % palette.length], flexShrink: 0 }} />
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.v}</span>
              <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink-600)', flexShrink: 0 }}>
                {mode === 'count' ? fmtCount(v) : fmtKesShort(v)} · {fmtPct(pct)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const CompositionSection = ({ mode, onModeChange }) => (
  <section className="tm-phase">
    <header className="tm-phase__hdr">
      <div className="tm-phase__num">1</div>
      <div className="tm-phase__title">Portfolio composition</div>
      <Tag tone="info" className="tm-phase__badge">Raw tape · {RP_TOTAL_LOANS.toLocaleString()} loans</Tag>
      <div className="tm-phase__right">
        <div className="tm-seg">
          <button type="button" className={mode === 'count'     ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => onModeChange('count')}>By loan count</button>
          <button type="button" className={mode === 'principal' ? 'tm-seg__btn tm-seg__btn--active' : 'tm-seg__btn'} onClick={() => onModeChange('principal')}>By outstanding</button>
        </div>
      </div>
    </header>
    <div className="tm-phase__body">
      <div className="tiles">
        <Tile label="Total loans"          value={fmtCount(RP_TOTAL_LOANS)}                            sub="Active + matured + written-off" />
        <Tile label="Gross book"           value={(RP_GROSS_BOOK_KES / 1e9).toFixed(2)} unit="B KES"   sub="Outstanding principal (active loans)" />
        <Tile label="Unique borrowers"     value={fmtCount(RP_UNIQUE_BORROWERS)}                       sub={`${(RP_TOTAL_LOANS / RP_UNIQUE_BORROWERS).toFixed(2)} loans / borrower`} />
        <Tile label="Avg ticket size"      value={fmtKesShort(RP_AVG_TICKET_KES)} unit="KES"           sub="At disbursement" />
        <Tile label="Avg original tenure"  value={String(RP_AVG_ORIG_TENURE)} unit="mo"                sub={`Avg months-on-book ${RP_AVG_MOB}`} />
        <Tile label="Weighted-avg rate"    value={RP_WA_INTEREST.toFixed(1)} unit="% p.a."             sub="Across all loans" />
      </div>

      <div style={{ marginTop: 14 }}>
        <Card title={`Population distribution (${mode === 'count' ? 'by loan count' : 'by outstanding principal'})`} sub="Mix across categorical dimensions on the raw tape.">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px 24px' }}>
            {Object.entries(RP_COMPOSITION).map(([dim, rows]) => (
              <div key={dim}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-700)', marginBottom: 6 }}>{dim}</div>
                <CompositionDistBar rows={rows} mode={mode} />
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  </section>
);

// ─── §2 DPD distribution heatmap ─────────────────────────────────────────────
const DpdHeatmapSection = ({ cutDim, onCutDimChange, riskMetric, onRiskMetricChange, mode }) => {
  const rows = useMemo(() => {
    const composition = RP_COMPOSITION[cutDim] || [];
    return composition.map(row => {
      const loans = mode === 'count' ? row.count : row.principal;
      const dist = rpDpdDistFor(row.v, row.count, cutDim);
      return {
        label: row.v,
        baseLoans: row.count,
        basePrincipal: row.principal,
        weight: loans,
        ...dist,
      };
    });
  }, [cutDim, mode]);

  const totalWeight = rows.reduce((a, r) => a + r.weight, 0);
  const portfolioPcts = useMemo(() => {
    const sums = [0, 0, 0, 0, 0, 0];
    rows.forEach(r => r.pcts.forEach((p, i) => { sums[i] += p * r.weight; }));
    return sums.map(s => s / Math.max(1, totalWeight));
  }, [rows, totalWeight]);
  const portfolioRisk = {
    par30:  portfolioPcts.slice(1).reduce((a, b) => a + b, 0),
    par60:  portfolioPcts.slice(2).reduce((a, b) => a + b, 0),
    par90:  portfolioPcts.slice(3).reduce((a, b) => a + b, 0),
    par120: portfolioPcts.slice(4).reduce((a, b) => a + b, 0),
  };

  return (
    <section className="tm-phase">
      <header className="tm-phase__hdr">
        <div className="tm-phase__num">2</div>
        <div className="tm-phase__title">DPD distribution by segment</div>
        <Tag tone="info" className="tm-phase__badge">days_past_due · raw tape · point-in-time</Tag>
        <div className="tm-phase__right" style={{ gap: 10 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600 }}>
            Cut by:
            <select value={cutDim} onChange={e => onCutDimChange(e.target.value)} style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }}>
              {Object.keys(RP_COMPOSITION).map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600 }}>
            Risk metric:
            <select value={riskMetric} onChange={e => onRiskMetricChange(e.target.value)} style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }}>
              {RP_RISK_METRICS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
        </div>
      </header>
      <div className="tm-phase__body">
        <p className="tm-muted" style={{ marginBottom: 12 }}>
          Each row shows how loans within that segment value are distributed across DPD buckets.
          Summary column on the right reflects the currently selected risk metric.
        </p>
        <Card>
          <div style={{ overflowX: 'auto' }}>
            <table className="tm-diff-table" style={{ margin: 0, minWidth: '100%' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>{cutDim}</th>
                  <th style={{ textAlign: 'right' }}>Loans</th>
                  {RP_DPD_BUCKETS.map(b => <th key={b.id} style={{ textAlign: 'right' }}>{b.label}</th>)}
                  <th style={{ textAlign: 'right', borderLeft: '2px solid var(--ink-200)' }}>
                    {RP_RISK_METRICS.find(m => m.id === riskMetric)?.label}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const riskValue = r[riskMetric];
                  const riskTone =
                    riskValue > portfolioRisk[riskMetric] * 1.4 ? 'var(--bad-700)' :
                    riskValue > portfolioRisk[riskMetric] * 1.1 ? 'var(--warn-700)' :
                    riskValue < portfolioRisk[riskMetric] * 0.7 ? 'var(--good-700)' :
                    'var(--ink-800)';
                  return (
                    <tr key={r.label}>
                      <td className="tm-diff-table__name" style={{ fontSize: 12 }}>{r.label}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{fmtCount(r.baseLoans)}</td>
                      {r.pcts.map((p, i) => (
                        <td key={i} style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, background: dpdCellBg(p, i), color: 'var(--ink-800)' }}>
                          {p.toFixed(1)}%
                        </td>
                      ))}
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: riskTone, borderLeft: '2px solid var(--ink-200)' }}>
                        {riskValue.toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td style={{ fontWeight: 700, fontSize: 11 }}>Portfolio (weighted)</td>
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700 }}>{fmtCount(RP_TOTAL_LOANS)}</td>
                  {portfolioPcts.map((p, i) => (
                    <td key={i} style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: 'var(--ink-700)' }}>{p.toFixed(1)}%</td>
                  ))}
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, borderLeft: '2px solid var(--ink-200)' }}>
                    {portfolioRisk[riskMetric].toFixed(1)}%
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

// ─── §3 Attribute distributions (histograms) ─────────────────────────────────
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
            <div style={{ flex: 1, height: 12, background: 'var(--ink-50)', borderRadius: 3, position: 'relative' }}>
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

const AttributeSection = () => (
  <section className="tm-phase">
    <header className="tm-phase__hdr">
      <div className="tm-phase__num">3</div>
      <div className="tm-phase__title">Loan attribute distributions</div>
      <Tag tone="info" className="tm-phase__badge">Numeric fields binned · equal-frequency</Tag>
    </header>
    <div className="tm-phase__body">
      <p className="tm-muted" style={{ marginBottom: 12 }}>
        Shape of the book across continuous attributes. Tail loans (very high ticket, very long tenure, very high rate) are worth flagging for further investigation.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
        {Object.entries(RP_ATTRIBUTES).map(([label, bins]) => (
          <Card key={label} title={label}>
            <Histogram bins={bins} />
          </Card>
        ))}
      </div>
    </div>
  </section>
);

// ─── §4 Concentration & exposure ─────────────────────────────────────────────
const LorenzCurve = () => {
  const W = 280, H = 160;
  const pad = { t: 8, r: 8, b: 22, l: 26 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  // Deterministic Lorenz: top 10% holds ~38%, top 25% holds ~62%, top 50% holds ~82%
  const points = [
    [0, 0], [0.05, 0.22], [0.10, 0.38], [0.20, 0.55], [0.25, 0.62],
    [0.40, 0.74], [0.50, 0.82], [0.70, 0.92], [0.85, 0.97], [1.0, 1.0],
  ];
  const path = points.map(([x, y], i) =>
    `${i === 0 ? 'M' : 'L'} ${pad.l + x * plotW} ${pad.t + plotH - y * plotH}`
  ).join(' ');
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
      {/* Axes */}
      <line x1={pad.l} y1={pad.t + plotH} x2={pad.l + plotW} y2={pad.t + plotH} stroke="var(--ink-300)" />
      <line x1={pad.l} y1={pad.t} x2={pad.l} y2={pad.t + plotH} stroke="var(--ink-300)" />
      {/* Line of equality */}
      <line x1={pad.l} y1={pad.t + plotH} x2={pad.l + plotW} y2={pad.t} stroke="var(--ink-200)" strokeDasharray="3 3" />
      {/* Lorenz curve */}
      <path d={path} fill="none" stroke="oklch(0.6 0.16 30)" strokeWidth="2" />
      {/* Labels */}
      <text x={pad.l + plotW / 2} y={H - 4} fontSize="9" fill="var(--ink-500)" textAnchor="middle">% of loans (smallest → largest)</text>
      <text x={6} y={pad.t + plotH / 2} fontSize="9" fill="var(--ink-500)" textAnchor="middle" transform={`rotate(-90 6 ${pad.t + plotH / 2})`}>% of book</text>
      {/* Annotations */}
      <circle cx={pad.l + 0.9 * plotW} cy={pad.t + plotH - 0.62 * plotH} r="3" fill="var(--bad-700)" />
      <text x={pad.l + 0.9 * plotW - 4} y={pad.t + plotH - 0.62 * plotH - 5} fontSize="9" fill="var(--ink-700)" textAnchor="end">Top 10% → 38%</text>
    </svg>
  );
};

const ConcentrationSection = () => {
  const singleSegMax = useMemo(() =>
    Object.entries(RP_COMPOSITION).map(([dim, rows]) => {
      const total = rows.reduce((a, r) => a + r.count, 0);
      const top = rows.reduce((m, r) => r.count > m.count ? r : m);
      return { dim, topValue: top.v, pct: (top.count / total) * 100, count: top.count };
    }).sort((a, b) => b.pct - a.pct), []);

  const top10Total = RP_TOP_LOANS.reduce((a, l) => a + l.principal, 0);

  return (
    <section className="tm-phase">
      <header className="tm-phase__hdr">
        <div className="tm-phase__num">4</div>
        <div className="tm-phase__title">Concentration &amp; exposure</div>
        <Tag tone="info" className="tm-phase__badge">Outstanding principal-weighted</Tag>
      </header>
      <div className="tm-phase__body">
        <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 14 }}>
          <Card title="Top 10 loans by outstanding principal" sub={`${fmtKes(top10Total)} · ${((top10Total / RP_GROSS_BOOK_KES) * 100).toFixed(1)}% of book`}>
            <table className="tm-diff-table" style={{ margin: 0 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>Loan ID</th>
                  <th style={{ textAlign: 'left' }}>Product</th>
                  <th style={{ textAlign: 'left' }}>Geography</th>
                  <th style={{ textAlign: 'left' }}>Channel</th>
                  <th style={{ textAlign: 'right' }}>Outstanding</th>
                  <th style={{ textAlign: 'right' }}>% of book</th>
                </tr>
              </thead>
              <tbody>
                {RP_TOP_LOANS.map(l => (
                  <tr key={l.id}>
                    <td className="tm-diff-table__name" style={{ fontSize: 11, fontFamily: 'var(--font-mono)' }}>{l.id}</td>
                    <td style={{ fontSize: 11 }}>{l.product}</td>
                    <td style={{ fontSize: 11 }}>{l.geography}</td>
                    <td style={{ fontSize: 11 }}>{l.channel}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{fmtKes(l.principal)}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--warn-700)' }}>
                      {((l.principal / RP_GROSS_BOOK_KES) * 100).toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Card title="Single-segment max exposure" sub="Largest value within each dimension.">
              <table className="tm-diff-table" style={{ margin: 0 }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>Dimension</th>
                    <th style={{ textAlign: 'left' }}>Largest value</th>
                    <th style={{ textAlign: 'right' }}>%</th>
                  </tr>
                </thead>
                <tbody>
                  {singleSegMax.map(r => (
                    <tr key={r.dim}>
                      <td className="tm-diff-table__name" style={{ fontSize: 11 }}>{r.dim}</td>
                      <td style={{ fontSize: 11 }}>{r.topValue}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: r.pct > 50 ? 'var(--bad-700)' : r.pct > 30 ? 'var(--warn-700)' : 'var(--ink-700)' }}>
                        {r.pct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card title="Loan concentration curve" sub="Cumulative % of book held by the top N% of loans.">
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <LorenzCurve />
              </div>
            </Card>
          </div>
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
      {/* Y-axis grid */}
      {[0, 0.25, 0.5, 0.75, 1].map(t => (
        <line key={t} x1={pad.l} y1={pad.t + plotH * (1 - t)} x2={pad.l + plotW} y2={pad.t + plotH * (1 - t)} stroke="var(--ink-100)" />
      ))}
      {/* Y-axis (left) labels — volume */}
      {[0, 0.5, 1].map(t => (
        <text key={t} x={pad.l - 6} y={pad.t + plotH * (1 - t) + 3} fontSize="9" fill="var(--ink-500)" textAnchor="end">
          {fmtKesShort(maxVol * t)}
        </text>
      ))}
      {/* Y-axis (right) labels — avg ticket */}
      {[0, 0.5, 1].map(t => (
        <text key={t} x={pad.l + plotW + 6} y={pad.t + plotH * (1 - t) + 3} fontSize="9" fill="var(--ink-500)" textAnchor="start">
          {fmtKesShort(maxTkt * t)}
        </text>
      ))}
      {/* Bars */}
      {RP_DISBURSEMENT_TREND.map((d, i) => {
        const x = pad.l + (i + 0.5) * (plotW / n) - barW / 2;
        const h = (d.volume / maxVol) * plotH;
        return <rect key={d.ym} x={x} y={pad.t + plotH - h} width={barW} height={h} fill="oklch(0.7 0.12 220)" rx="1" />;
      })}
      {/* Avg ticket line */}
      <polyline points={linePts} fill="none" stroke="oklch(0.6 0.16 30)" strokeWidth="1.6" />
      {RP_DISBURSEMENT_TREND.map((d, i) => {
        const x = pad.l + (i + 0.5) * (plotW / n);
        const y = pad.t + plotH - (d.avgTkt / maxTkt) * plotH;
        return <circle key={d.ym} cx={x} cy={y} r="2" fill="oklch(0.6 0.16 30)" />;
      })}
      {/* X-axis labels (every 4th) */}
      {RP_DISBURSEMENT_TREND.map((d, i) =>
        i % 4 === 0 || i === n - 1 ? (
          <text key={d.ym} x={pad.l + (i + 0.5) * (plotW / n)} y={H - 18} fontSize="9" fill="var(--ink-500)" textAnchor="middle">{d.ym}</text>
        ) : null
      )}
      {/* Legend */}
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

const DisbursementSection = () => {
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
        <p className="tm-muted" style={{ marginBottom: 12 }}>
          Monthly originations (volume + count) and avg ticket size. Surfaces growth/contraction patterns and ticket drift over the most recent cohorts.
        </p>
        <Card>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <DisbursementChart />
          </div>
        </Card>
      </div>
    </section>
  );
};

// ─── §6 Status mix ───────────────────────────────────────────────────────────
const StatusMixSection = () => {
  const total = RP_STATUS_MIX.reduce((a, s) => a + s.count, 0);
  const TONE_COLOR = {
    good: 'var(--good-600)', warn: 'var(--warn-500)', bad: 'var(--bad-600)', neutral: 'var(--ink-400)',
  };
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

// ─── §7 Dimension ranking (Mode 1) ───────────────────────────────────────────
const RP_DIMS = PORTFOLIO_DIMS;

// Build per-dimension risk metric (PAR30/60/90/120) using rpDpdDistFor
function rpDimensionRiskRows(riskMetricId) {
  const rows = Object.keys(RP_DIMS).map(dim => {
    const values = RP_DIMS[dim] || [];
    // Synthesize per-value risk by deriving DPD distribution per value
    const valueMetrics = values.map(v => rpDpdDistFor(v, 100, dim)[riskMetricId]);
    const minM = Math.min(...valueMetrics);
    const maxM = Math.max(...valueMetrics);
    const spread = maxM - minM;
    return { dim, segCount: values.length, minM, maxM, spread, signal: spread / Math.max(0.01, (minM + maxM) / 2) };
  });
  return rows.sort((a, b) => b.spread - a.spread);
}

function rpCrossDimRows(riskMetricId) {
  const ranked = rpDimensionRiskRows(riskMetricId);
  const top = ranked.slice(0, 3).map(r => r.dim);
  const combos = [];
  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const dimA = top[i], dimB = top[j];
      const valsA = RP_DIMS[dimA] || [];
      const valsB = RP_DIMS[dimB] || [];
      const cellMetrics = [];
      valsA.forEach(a => valsB.forEach(b => {
        const dist = rpDpdDistFor(a + '|' + b, 100, dimA + 'x' + dimB);
        cellMetrics.push(dist[riskMetricId]);
      }));
      const minM = Math.min(...cellMetrics);
      const maxM = Math.max(...cellMetrics);
      combos.push({
        dims: [dimA, dimB], key: dimA + '×' + dimB,
        segCount: valsA.length * valsB.length, minM, maxM, spread: maxM - minM,
      });
    }
  }
  return combos.sort((a, b) => b.spread - a.spread);
}

const RankSigBadge = ({ signal }) => {
  const tone = signal > 0.45 ? 'bad' : signal > 0.20 ? 'warn' : 'good';
  const label = signal > 0.45 ? 'High signal' : signal > 0.20 ? 'Moderate' : 'Low signal';
  return <Tag tone={tone}>{label}</Tag>;
};

const DimensionRankingSection = ({ riskMetric, onRiskMetricChange, suggestOpen, onToggleSuggest, onStep }) => {
  const rows = useMemo(() => rpDimensionRiskRows(riskMetric), [riskMetric]);
  const cross = useMemo(() => rpCrossDimRows(riskMetric), [riskMetric]);
  const metricLabel = RP_RISK_METRICS.find(m => m.id === riskMetric)?.label || riskMetric;
  const maxSpread = Math.max(...rows.map(r => r.spread), 1);

  // Baseline for SuggestCohorts panel
  const baseline = useMemo(() => {
    const all = Object.values(RP_COMPOSITION).flat();
    let sumW = 0; let sumM = 0;
    all.forEach(r => {
      const m = rpDpdDistFor(r.v, r.count, '_')[riskMetric];
      sumW += r.count; sumM += m * r.count;
    });
    return sumM / Math.max(1, sumW);
  }, [riskMetric]);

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
              <select value={riskMetric} onChange={e => onRiskMetricChange(e.target.value)} style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid var(--ink-200)', fontSize: 11 }}>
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
            Each dimension evaluated independently. Spread = max {metricLabel} − min {metricLabel} across the dimension's values.
            High-spread dimensions are the strongest candidates for segmentation downstream in TM, Vintage and LGD.
          </p>

          <SuggestCohortsPanel
            open={suggestOpen}
            onClose={onToggleSuggest}
            dims={RP_DIMS}
            metricLabel={metricLabel}
            metricUnit="%"
            higherIsBetter={false}
            portfolioBaseline={baseline}
            contextSeed={`rp:${riskMetric}`}
            totalLoans={RP_TOTAL_LOANS}
            onUseSuggestion={() => { onToggleSuggest(); if (onStep) onStep('tm'); }}
          />

          <Card title="Dimension-level risk spread" sub={`Higher spread = more differentiation in ${metricLabel} across this dimension's values.`}>
            <div>
              {rows.map((r, i) => {
                const w = Math.max(2, (r.spread / maxSpread) * 240);
                return (
                  <div key={r.dim} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--ink-50)' }}>
                    <div style={{ width: 150, fontSize: 12, fontWeight: i < 3 ? 600 : 400, color: 'var(--ink-800)', flexShrink: 0 }}>
                      {i === 0 && <span style={{ fontSize: 9, color: 'var(--amber-600)', marginRight: 4 }}>★</span>}
                      {r.dim}
                    </div>
                    <div style={{ width: 260, position: 'relative', height: 16, flexShrink: 0 }}>
                      <div style={{ position: 'absolute', left: 0, top: 4, height: 8, width: '100%', background: 'var(--ink-100)', borderRadius: 4 }} />
                      <div style={{ position: 'absolute', left: 0, top: 4, height: 8, width: w, borderRadius: 4, background: i < 2 ? 'var(--bad-500)' : i < 4 ? 'var(--warn-400)' : 'var(--ink-300)' }} />
                    </div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, width: 60, textAlign: 'right', flexShrink: 0, fontWeight: 700 }}>+{r.spread.toFixed(2)}%</div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--ink-500)', width: 100, flexShrink: 0 }}>
                      {r.minM.toFixed(1)}–{r.maxM.toFixed(1)}%
                    </div>
                    <RankSigBadge signal={r.signal} />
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
          <p className="tm-muted" style={{ marginBottom: 12 }}>
            Top-3 dimensions from Mode 1 combined pairwise. Cells = all combinations of the two dimensions' values.
          </p>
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

// ─── §9 Jump links ───────────────────────────────────────────────────────────
const JumpLinksSection = ({ onStep }) => (
  <section className="tm-phase">
    <header className="tm-phase__hdr">
      <div className="tm-phase__num">9</div>
      <div className="tm-phase__title">Explore in detail</div>
      <Tag tone="neutral" className="tm-phase__badge">Jump to analytics pages</Tag>
    </header>
    <div className="tm-phase__body">
      <p className="tm-muted" style={{ marginBottom: 16 }}>
        Use the dimension ranking above to guide which segmentation cuts to explore in each analytics page.
        Each page has its own <strong>Suggest Cohorts</strong> panel contextualised to its own risk metric.
      </p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {[
          { step: 'tm',         label: 'Transition Matrix',  metric: 'PD (default rate)',         icon: 'table'  },
          { step: 'vintage',    label: 'Vintage Curves',     metric: 'Cum. default / collection', icon: 'bar'    },
          { step: 'lgd-config', label: 'LGD Configuration',  metric: 'Recovery rate',             icon: 'shield' },
        ].map(link => (
          <button key={link.step} type="button" onClick={() => onStep && onStep(link.step)}
            style={{
              display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4,
              padding: '12px 16px', border: '1px solid var(--ink-200)', borderRadius: 8,
              background: '#fff', cursor: 'pointer', textAlign: 'left', width: 200,
              transition: 'border-color 0.15s',
            }}
            onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--amber-400)'}
            onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--ink-200)'}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Icon name={link.icon} size={14} style={{ color: 'var(--amber-600)' }} />
              <span style={{ fontWeight: 600, fontSize: 13 }}>{link.label}</span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--ink-500)' }}>{link.metric}</div>
            <div style={{ fontSize: 10, color: 'var(--amber-600)', fontWeight: 600, marginTop: 2 }}>
              Suggest Cohorts enabled →
            </div>
          </button>
        ))}
      </div>
    </div>
  </section>
);

// ─── Main page ───────────────────────────────────────────────────────────────
const PortfolioRiskProfile = ({ onStep }) => {
  const [riskMetric, setRiskMetric]     = useState('par30');
  const [heatmapCut, setHeatmapCut]     = useState('Product Type');
  const [compositionMode, setCompMode]  = useState('count');
  const [heatmapMode, setHeatmapMode]   = useState('count');
  const [suggestOpen, setSuggestOpen]   = useState(false);

  // Top-line concentration headline
  const topSingleSegment = useMemo(() => {
    let best = { dim: null, value: null, pct: 0 };
    Object.entries(RP_COMPOSITION).forEach(([dim, rows]) => {
      const total = rows.reduce((a, r) => a + r.count, 0);
      rows.forEach(r => {
        const pct = (r.count / total) * 100;
        if (pct > best.pct) best = { dim, value: r.v, pct };
      });
    });
    return best;
  }, []);

  const dimRows = useMemo(() => rpDimensionRiskRows(riskMetric), [riskMetric]);
  const topDim = dimRows[0];

  return (
    <div className="tm">
      <FilterBar pageId="lta-risk-profile" />

      {/* Strip */}
      <div className="tm-strip">
        <div className="tm-strip__item">
          <div className="tm-strip__label">Stage</div>
          <div className="tm-strip__value">Initial EDA (raw tape)</div>
        </div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item">
          <div className="tm-strip__label">Risk metric</div>
          <div className="tm-strip__value">{RP_RISK_METRICS.find(m => m.id === riskMetric)?.label} (raw)</div>
        </div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item">
          <div className="tm-strip__label">Top concentration</div>
          <div className="tm-strip__value">{topSingleSegment.dim}: {topSingleSegment.value} ({topSingleSegment.pct.toFixed(1)}%)</div>
        </div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item">
          <div className="tm-strip__label">Top risk dim</div>
          <div className="tm-strip__value">{topDim?.dim} (spread +{topDim?.spread.toFixed(2)}%)</div>
        </div>
        <div className="tm-strip__status">● Diagnostic only · no model outputs</div>
      </div>

      {/* Banner */}
      <Banner tone="info" icon="info">
        <strong>Initial EDA — no model outputs.</strong>{' '}
        All sections use raw tape fields only (composition, days_past_due, status, amounts, dates).
        ki grade, PD, ECL and LGD are computed downstream in Transition Matrix, Vintage Curves and LGD Configuration.
      </Banner>

      <CompositionSection         mode={compositionMode} onModeChange={setCompMode} />
      <DpdHeatmapSection          cutDim={heatmapCut} onCutDimChange={setHeatmapCut} riskMetric={riskMetric} onRiskMetricChange={setRiskMetric} mode={heatmapMode} />
      <AttributeSection />
      <ConcentrationSection />
      <DisbursementSection />
      <StatusMixSection />
      <DimensionRankingSection
        riskMetric={riskMetric}
        onRiskMetricChange={setRiskMetric}
        suggestOpen={suggestOpen}
        onToggleSuggest={() => setSuggestOpen(v => !v)}
        onStep={onStep}
      />
      <JumpLinksSection onStep={onStep} />
    </div>
  );
};

window.PortfolioRiskProfile = PortfolioRiskProfile;
