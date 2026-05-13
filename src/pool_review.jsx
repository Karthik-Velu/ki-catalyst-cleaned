/* global React, Icon, Tag, Button, Card, Banner, DATA, SuggestKnockoutsPanel */
// M2-B0r · Pool Review — segment-first ECL analysis
// Flags are based on ECL rate per segment (Product × DPD band).
// Primary action: swap out an entire segment; loan-level swap is secondary fine-tuning.

const { useState: useStatePR, useMemo: useMemoPR } = React;

const PORTFOLIO_PR = DATA.partB.portfolio;
const OFFERED_PR   = DATA.partB.offeredPool;

const PRODUCTS  = ['Agricultural', 'MSME', 'Consumer', 'Solar / PAYG', 'Vehicle'];
const REGIONS   = ['Nairobi', 'Central Kenya', 'Rift Valley', 'Western Kenya', 'Coast'];
const DPD_BANDS = ['0-30', '31-60', '61-90', '91-120', '120+'];

// PD rates: Product × DPD band
const PD_TABLE = {
  'Agricultural': { '0-30': 0.052, '31-60': 0.085, '61-90': 0.120, '91-120': 0.180, '120+': 0.280 },
  'MSME':         { '0-30': 0.038, '31-60': 0.062, '61-90': 0.098, '91-120': 0.150, '120+': 0.240 },
  'Consumer':     { '0-30': 0.045, '31-60': 0.078, '61-90': 0.115, '91-120': 0.160, '120+': 0.250 },
  'Solar / PAYG': { '0-30': 0.032, '31-60': 0.055, '61-90': 0.089, '91-120': 0.130, '120+': 0.200 },
  'Vehicle':      { '0-30': 0.029, '31-60': 0.050, '61-90': 0.082, '91-120': 0.120, '120+': 0.190 },
};
const LGD_TABLE = {
  'Agricultural': 0.64, 'MSME': 0.58, 'Consumer': 0.45, 'Solar / PAYG': 0.72, 'Vehicle': 0.35,
};

function fmtK(n) {
  if (n >= 1e6) return 'KES ' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return 'KES ' + Math.round(n / 1e3) + 'k';
  return 'KES ' + n;
}
function fmtPct(r) { return (r * 100).toFixed(1) + '%'; }

function hashPR(i, salt) {
  let h = (i + 1) * 2654435761 + salt * 16777619;
  h ^= h >>> 13; h = Math.imul(h, 1597334677); h ^= h >>> 16;
  return h >>> 0;
}
function pickPR(arr, i, salt) { return arr[hashPR(i, salt) % arr.length]; }

function dpdBandFor(dpd) {
  if (dpd <= 30)  return '0-30';
  if (dpd <= 60)  return '31-60';
  if (dpd <= 90)  return '61-90';
  if (dpd <= 120) return '91-120';
  return '120+';
}

// Generate a loan with a realistic DPD distribution across bands.
// The offered pool is slightly skewed toward riskier buckets vs the full portfolio.
// ~45% DPD 0-30 / ~18% 31-60 / ~15% 61-90 / ~12% 91-120 / ~10% 120+
function makeLoan(i) {
  const product  = pickPR(PRODUCTS, i, 11);
  const region   = pickPR(REGIONS,  i, 12);
  const bandRoll = hashPR(i, 21) % 100;
  let dpd, status;
  if (bandRoll < 45) {
    dpd = hashPR(i, 22) % 31;
    status = 'ACTIVE';
  } else if (bandRoll < 63) {
    dpd = 31 + (hashPR(i, 22) % 30);
    status = 'ACTIVE';
  } else if (bandRoll < 78) {
    dpd = 61 + (hashPR(i, 22) % 30);
    status = hashPR(i, 23) % 5 === 0 ? 'RESTRUCTURED' : 'ACTIVE';
  } else if (bandRoll < 90) {
    dpd = 91 + (hashPR(i, 22) % 30);
    status = hashPR(i, 23) % 3 === 0 ? 'RESTRUCTURED' : 'ACTIVE';
  } else {
    dpd = 121 + (hashPR(i, 22) % 120);
    const r = hashPR(i, 23) % 5;
    status = r === 0 ? 'WRITTEN_OFF' : r === 1 ? 'FRAUD' : r === 2 ? 'DECEASED' : r === 3 ? 'RESTRUCTURED' : 'ACTIVE';
  }
  const dpdBand = dpdBandFor(dpd);
  const outstanding    = 50000 + (hashPR(i, 18) % 3950000);
  const interestRate   = 14 + (hashPR(i, 19) % 1200) / 100;
  const remainingTenure = 3 + (hashPR(i, 20) % 33);
  const pd      = PD_TABLE[product][dpdBand];
  const lgd     = LGD_TABLE[product];
  const eclRate = pd * lgd;
  const ecl     = eclRate * outstanding;
  const ineligible = ['WRITTEN_OFF','FRAUD','DECEASED'].includes(status);
  return {
    id: 'L-2024-' + String(10000 + i),
    product, region, status, dpd, dpdBand,
    outstanding, interestRate, remainingTenure,
    pd, lgd, eclRate, ecl, ineligible,
  };
}

const segKey = (product, band) => `${product}||${band}`;

function computeSegments(loans) {
  const map = {};
  for (const l of loans) {
    const k = segKey(l.product, l.dpdBand);
    if (!map[k]) {
      map[k] = { key: k, product: l.product, dpdBand: l.dpdBand,
                 loans: [], totalOutstanding: 0, totalEcl: 0, ineligibleCount: 0 };
    }
    map[k].loans.push(l);
    map[k].totalOutstanding += l.outstanding;
    map[k].totalEcl        += l.ecl;
    if (l.ineligible) map[k].ineligibleCount++;
  }
  return Object.values(map).map(s => ({
    ...s,
    loanCount:   s.loans.length,
    avgEclRate:  s.totalOutstanding > 0 ? s.totalEcl / s.totalOutstanding : 0,
  }));
}

function segSeverity(seg) {
  if (seg.ineligibleCount > 0 || seg.avgEclRate > 0.15) return 'critical';
  if (seg.avgEclRate > 0.08)  return 'high';
  if (seg.avgEclRate > 0.04)  return 'medium';
  return 'ok';
}

// Loan-level flag for drill-down context (secondary)
function loanFlag(loan) {
  if (loan.ineligible) return { severity: 'critical', reason: `Ineligible: ${loan.status}` };
  if (loan.dpd > 90)   return { severity: 'high',     reason: `DPD ${loan.dpd}` };
  if (loan.eclRate > 0.10) return { severity: 'high', reason: `High ECL ${fmtPct(loan.eclRate)}` };
  if (loan.remainingTenure < 6) return { severity: 'medium', reason: `Tenure ${loan.remainingTenure}m` };
  return { severity: 'ok', reason: '—' };
}

// Candidate replacement segments ranked by ECL improvement
function replacementCandidates(seg) {
  return PRODUCTS
    .flatMap(product => DPD_BANDS.map(band => ({ product, band })))
    .filter(({ product, band }) => {
      if (segKey(product, band) === seg.key) return false;
      return PD_TABLE[product][band] * LGD_TABLE[product] < seg.avgEclRate;
    })
    .map(({ product, band }) => {
      const eclRate    = PD_TABLE[product][band] * LGD_TABLE[product];
      const improvement = seg.avgEclRate - eclRate;
      // Pool-level ECL delta = improvement × segment weight in pool
      const projEclDelta = -(improvement * seg.totalOutstanding / (OFFERED_PR.outstanding * 1e6));
      return {
        key: segKey(product, band), product, dpdBand: band,
        eclRate, improvement, projEclDelta,
        approxLoans: seg.loanCount, approxOutstanding: seg.totalOutstanding,
      };
    })
    .sort((a, b) => b.improvement - a.improvement)
    .slice(0, 6);
}

// Individual loan substitutes for fine-tuning (secondary)
function substitutesFor(loan) {
  const cands = [];
  let i = OFFERED_PR.loans;
  while (cands.length < 5 && i < OFFERED_PR.loans + 400) {
    const c = makeLoan(i++);
    if (c.ineligible || c.dpd > 60 || c.product !== loan.product) continue;
    const score = 100
      - Math.abs(c.remainingTenure - loan.remainingTenure) * 2
      - Math.abs(c.outstanding - loan.outstanding) / 100000
      - Math.abs(c.dpd - loan.dpd);
    cands.push({ ...c, similarity: Math.max(20, Math.round(score)) });
  }
  return cands.sort((a, b) => b.similarity - a.similarity).slice(0, 5);
}

const SEVERITY_TONE  = { critical: 'bad', high: 'amber', medium: 'warn', ok: 'good' };
const SEVERITY_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', ok: 'OK' };
const SEV_ORDER      = { critical: 0, high: 1, medium: 2, ok: 3 };

// ============================================================
// Main component
// ============================================================
const PoolReview = ({ onContinue, onChangeMode } = {}) => {
  const [removedSegs,   setRemovedSegs]   = useStatePR(new Set());
  const [replacedSegs,  setReplacedSegs]  = useStatePR({}); // segKey → candidate obj
  const [segSwapTarget, setSegSwapTarget] = useStatePR(null);
  const [drillSegKey,   setDrillSegKey]   = useStatePR(null);
  // Loan-level (secondary fine-tuning)
  const [loanRepls,     setLoanRepls]     = useStatePR({});
  const [loanSwapTarget,setLoanSwapTarget]= useStatePR(null);
  const [loanSearch,    setLoanSearch]    = useStatePR('');
  // Optimizer
  const [knockoutsOpen, setKnockoutsOpen] = useStatePR(false);
  const [knockoutTags,  setKnockoutTags]  = useStatePR([]); // cohort labels applied as swap tags
  const [swapBudgetPct, setSwapBudgetPct] = useStatePR(20);
  const [swapObjective, setSwapObjective] = useStatePR('ecl');
  const [suggestions,   setSuggestions]   = useStatePR(null);
  const [generating,    setGenerating]    = useStatePR(false);

  const allLoans = useMemoPR(() => {
    const out = [];
    for (let i = 0; i < OFFERED_PR.loans; i++) out.push(makeLoan(i));
    return out;
  }, []);

  const segments = useMemoPR(() => {
    const active = allLoans.filter(l => !removedSegs.has(segKey(l.product, l.dpdBand)));
    return computeSegments(active)
      .map(s => ({ ...s, severity: segSeverity(s), replaced: !!replacedSegs[s.key] }))
      .sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || b.avgEclRate - a.avgEclRate);
  }, [allLoans, removedSegs, replacedSegs]);

  const segCounts = useMemoPR(() => {
    const c = { critical: 0, high: 0, medium: 0, ok: 0 };
    for (const s of segments) c[s.severity]++;
    return c;
  }, [segments]);

  const liveMetrics = useMemoPR(() => {
    const totalLoans  = segments.reduce((a, s) => a + s.loanCount, 0);
    const totalOut    = segments.reduce((a, s) => a + s.totalOutstanding, 0);
    const totalEcl    = segments.reduce((a, s) => a + s.totalEcl, 0);
    const eclRate     = totalOut > 0 ? totalEcl / totalOut : 0;
    const par30Loans  = allLoans.filter(l => !removedSegs.has(segKey(l.product, l.dpdBand)) && l.dpd > 30).length;
    const par30       = totalLoans > 0 ? par30Loans / totalLoans * 100 : 0;
    return {
      loanCount: totalLoans,
      outstanding: (totalOut / 1e6).toFixed(1),
      eclRate: (eclRate * 100).toFixed(1),
      par30: par30.toFixed(1),
    };
  }, [allLoans, segments, removedSegs]);

  const drillSeg = useMemoPR(
    () => drillSegKey ? segments.find(s => s.key === drillSegKey) : null,
    [segments, drillSegKey]
  );

  const generateSuggestions = () => {
    setGenerating(true);
    setTimeout(() => {
      const flagged = segments.filter(s => s.severity !== 'ok' && !replacedSegs[s.key]);
      const budget  = Math.max(1, Math.round(flagged.length * swapBudgetPct / 100));
      const ranked  = [...flagged].sort((a, b) => {
        if (swapObjective === 'ecl')          return b.avgEclRate - a.avgEclRate;
        if (swapObjective === 'par')          return b.avgEclRate - a.avgEclRate; // proxy
        if (swapObjective === 'concentration') return b.loanCount - a.loanCount;
        return 0;
      }).slice(0, budget);
      const out = ranked.map(seg => {
        const cands = replacementCandidates(seg);
        const best  = cands[0] || null;
        return { segment: seg, replacement: best, projEclDelta: best ? best.projEclDelta : 0 };
      });
      setSuggestions(out);
      setGenerating(false);
    }, 700);
  };

  const applyAllSuggestions = () => {
    const next = { ...replacedSegs };
    for (const s of suggestions || []) {
      if (s.replacement) next[s.segment.key] = s.replacement;
    }
    setReplacedSegs(next);
    setSuggestions(null);
  };

  const removeAllCritical = () => {
    const next = new Set(removedSegs);
    for (const s of segments) {
      if (s.severity === 'critical') next.add(s.key);
    }
    setRemovedSegs(next);
  };

  const totalProjEcl = (suggestions || []).reduce((a, s) => a + s.projEclDelta, 0);
  const hasCritical  = segCounts.critical > 0;
  const totalSwaps   = Object.keys(replacedSegs).length;
  const totalRem     = removedSegs.size;

  // Build a list of affected loans (removed, replaced-by-segment, replaced-with-loan)
  // for export to the originator.
  const buildSwapList = () => {
    const rows = [];
    for (const l of allLoans) {
      const sk = segKey(l.product, l.dpdBand);
      if (removedSegs.has(sk)) {
        rows.push({ ...l, action: 'removed', replacement: '—' });
        continue;
      }
      if (replacedSegs[sk]) {
        const r = replacedSegs[sk];
        rows.push({ ...l, action: 'replaced_by_segment', replacement: `${r.product} · DPD ${r.dpdBand}` });
        continue;
      }
      if (loanRepls[l.id]) {
        const sub = loanRepls[l.id];
        rows.push({ ...l, action: 'replaced_with_loan', replacement: sub.id });
      }
    }
    return rows;
  };

  const downloadSwapList = () => {
    const rows = buildSwapList();
    const header = ['loan_id','product_type','region','dpd','dpd_band','outstanding_kes','pd','lgd','ecl_rate','status','action','replacement'];
    const lines = [header.join(',')];
    for (const r of rows) {
      lines.push([
        r.id, r.product, r.region, r.dpd, r.dpdBand,
        r.outstanding, r.pd.toFixed(4), r.lgd.toFixed(4), r.eclRate.toFixed(4),
        r.status, r.action, `"${r.replacement}"`,
      ].join(','));
    }
    const csv  = lines.join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = `swapped_loans_${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(a); a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 0);
  };

  const swapListCount = (() => {
    let n = 0;
    for (const l of allLoans) {
      const sk = segKey(l.product, l.dpdBand);
      if (removedSegs.has(sk) || replacedSegs[sk] || loanRepls[l.id]) n++;
    }
    return n;
  })();

  return (
    <div className="prv">

      {/* ===== Status strip ===== */}
      <div className="prv__strip">
        <div className="prv__strip-item">
          <div className="prv__strip-label">Mode</div>
          <div className="prv__strip-value">Review pre-defined pool</div>
        </div>
        <span className="prv__strip-sep">·</span>
        <div className="prv__strip-item">
          <div className="prv__strip-label">Source</div>
          <div className="prv__strip-value">{OFFERED_PR.sourceLabel}</div>
        </div>
        <span className="prv__strip-sep">·</span>
        <div className="prv__strip-item">
          <div className="prv__strip-label">Loans</div>
          <div className="prv__strip-value">{liveMetrics.loanCount.toLocaleString()} / {OFFERED_PR.loans.toLocaleString()}</div>
        </div>
        <span className="prv__strip-sep">·</span>
        <div className="prv__strip-item">
          <div className="prv__strip-label">Segments active</div>
          <div className="prv__strip-value">{segments.length} · {totalRem} removed</div>
        </div>
        <span className="prv__strip-sep">·</span>
        <div className="prv__strip-item">
          <div className="prv__strip-label">Segment swaps</div>
          <div className="prv__strip-value">{totalSwaps} replaced</div>
        </div>
        <div className="prv__strip-status">
          {hasCritical
            ? `⚠ ${segCounts.critical} critical segment${segCounts.critical > 1 ? 's' : ''}`
            : '✓ No critical segments'}
          {onChangeMode && (
            <button type="button" className="prv__strip-mode-btn" onClick={onChangeMode}>
              Change mode
            </button>
          )}
        </div>
      </div>

      {/* ===== Suggest Knockouts panel — tags loans as swap candidates ===== */}
      <section style={{ marginTop: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <Button variant={knockoutsOpen ? 'primary' : 'outline'} size="sm" icon="sparkles" onClick={() => setKnockoutsOpen(v => !v)}>
            {knockoutsOpen ? '✕ Hide knockouts' : 'Suggest Knockouts'}
          </Button>
          {knockoutTags.length > 0 && (
            <Tag tone="warn">
              {knockoutTags.length} cohort{knockoutTags.length === 1 ? '' : 's'} tagged for swap
            </Tag>
          )}
          <span style={{ fontSize: 11, color: 'var(--ink-500)' }}>
            Identifies high-ECL cohorts in the offered pool and tags those loans as swap candidates.
          </span>
        </div>
        {knockoutsOpen && (
          <SuggestKnockoutsPanel
            open={knockoutsOpen}
            onClose={() => setKnockoutsOpen(false)}
            baselineLoans={OFFERED_PR.loans}
            baselineEcl={4.2}
            contextSeed={`review:${OFFERED_PR.loans}`}
            reviewMode
            onApply={(payload) => {
              setKnockoutTags(payload.selected.map(c => c.label));
              setKnockoutsOpen(false);
            }}
          />
        )}
        {knockoutTags.length > 0 && (
          <div style={{ marginTop: 8, padding: 10, border: '1px solid var(--warn-300)', background: 'var(--warn-50)', borderRadius: 6, fontSize: 11 }}>
            <strong style={{ color: 'var(--warn-700)' }}>Tagged cohorts:</strong>{' '}
            {knockoutTags.slice(0, 5).map((label, i) => (
              <span key={i} style={{ marginRight: 8 }}>{label}{i < knockoutTags.slice(0, 5).length - 1 ? ',' : ''}</span>
            ))}
            {knockoutTags.length > 5 && <span style={{ color: 'var(--ink-600)' }}> · +{knockoutTags.length - 5} more</span>}
            <div style={{ marginTop: 4, color: 'var(--ink-600)' }}>
              Loans matching these cohorts appear in the swap-candidate list below.
            </div>
          </div>
        )}
      </section>

      {/* ===== Coverage hero ===== */}
      <section className="prv__hero">
        <div className="prv__hero-title">Coverage vs full portfolio</div>
        <div className="prv__hero-grid">
          <CoveragePR label="Loans"       offered={liveMetrics.loanCount.toLocaleString()} portfolio={PORTFOLIO_PR.loans.toLocaleString()} pct={liveMetrics.loanCount / PORTFOLIO_PR.loans * 100} />
          <CoveragePR label="Outstanding" offered={`KES ${liveMetrics.outstanding}M`}      portfolio={`KES ${PORTFOLIO_PR.outstanding}M`}  pct={+liveMetrics.outstanding / PORTFOLIO_PR.outstanding * 100} />
          <CoveragePR label="PAR 30"      offered={`${liveMetrics.par30}%`}                portfolio={`${PORTFOLIO_PR.par30}%`}           warn={+liveMetrics.par30 > PORTFOLIO_PR.par30} />
          <CoveragePR label="PAR 90"      offered={`${OFFERED_PR.par90}%`}                 portfolio={`${PORTFOLIO_PR.par90}%`}           warn={OFFERED_PR.par90 > PORTFOLIO_PR.par90} />
          <CoveragePR label="ECL rate"    offered={`${liveMetrics.eclRate}%`}              portfolio={`${PORTFOLIO_PR.eclRate}%`}         warn={+liveMetrics.eclRate > PORTFOLIO_PR.eclRate} />
          <CoveragePR label="WAI"         offered={`${OFFERED_PR.waInterestRate}%`}        portfolio={`${PORTFOLIO_PR.waInterestRate}%`} />
        </div>
      </section>

      {/* ===== Segment health summary ===== */}
      <section className="prv__flags">
        <div className="prv__flags-hdr">
          <div className="prv__flags-title">Segment health — ECL-based flags</div>
          {hasCritical && (
            <Button variant="bad" size="sm" onClick={removeAllCritical}>
              Remove {segCounts.critical} critical segment{segCounts.critical > 1 ? 's' : ''}
            </Button>
          )}
        </div>
        <div className="prv__flags-grid">
          <FlagTilePR sev="critical" count={segCounts.critical}
            label="Critical — ECL > 15% or ineligible loans"
            desc="Must be removed or replaced. Segments with very high ECL or containing WRITTEN_OFF / FRAUD / DECEASED loans cannot remain in the pool." />
          <FlagTilePR sev="high" count={segCounts.high}
            label="High — ECL 8–15%"
            desc="Significantly above portfolio baseline. Swapping these segments will materially improve the pool's blended ECL rate." />
          <FlagTilePR sev="medium" count={segCounts.medium}
            label="Medium — ECL 4–8%"
            desc="Elevated ECL. Consider swapping if the budget allows — each swap contributes incremental improvement." />
          <FlagTilePR sev="ok" count={segCounts.ok}
            label="OK — ECL ≤ 4%"
            desc="Within acceptable range. No action required for these segments." />
        </div>
      </section>

      {/* ===== Segment ECL table (primary action surface) ===== */}
      <section className="prv__table-wrap">
        <div className="prv__table-hdr">
          <div>
            <div className="prv__table-title">Segment ECL breakdown</div>
            <div className="prv__table-sub">Sorted by severity · click a row to drill into individual loans · use Swap to replace the entire segment</div>
          </div>
        </div>
        <div className="prv__table-scroll">
          <table className="prv__table">
            <thead>
              <tr>
                <th>Product type</th>
                <th>DPD band</th>
                <th style={{ textAlign: 'right' }}>Loans</th>
                <th style={{ textAlign: 'right' }}>Outstanding</th>
                <th style={{ textAlign: 'right' }}>ECL rate</th>
                <th style={{ textAlign: 'right' }}>Ineligible</th>
                <th>Severity</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {segments.map(s => (
                <tr
                  key={s.key}
                  className={`prv__row prv__row--${s.severity} ${drillSegKey === s.key ? 'prv__row--active' : ''} ${s.replaced ? 'prv__row--replaced' : ''}`}
                  onClick={() => setDrillSegKey(drillSegKey === s.key ? null : s.key)}
                  style={{ cursor: 'pointer' }}
                >
                  <td className="prv__id">{s.product}</td>
                  <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>{s.dpdBand}</td>
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{s.loanCount.toLocaleString()}</td>
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{fmtK(s.totalOutstanding)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <span className={`prv__ecl-badge prv__ecl-badge--${s.severity}`}>{fmtPct(s.avgEclRate)}</span>
                  </td>
                  <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>
                    {s.ineligibleCount > 0
                      ? <span style={{ color: 'var(--bad-600, #dc2626)', fontWeight: 700 }}>{s.ineligibleCount}</span>
                      : <span style={{ color: 'var(--ink-300)' }}>—</span>}
                  </td>
                  <td><Tag tone={SEVERITY_TONE[s.severity]}>{SEVERITY_LABEL[s.severity]}</Tag></td>
                  <td style={{ textAlign: 'right' }} onClick={e => e.stopPropagation()}>
                    {s.replaced ? (
                      <span className="prv__row-replaced-tag">✓ swapped</span>
                    ) : s.severity === 'ok' ? (
                      <span className="prv__row-noop">—</span>
                    ) : (
                      <button type="button" className="prv__row-swap"
                        onClick={() => setSegSwapTarget(s)}>
                        Swap segment →
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ===== Loan drill-down (secondary / fine-tuning) ===== */}
      {drillSeg && (
        <section className="prv__drill">
          <div className="prv__drill-hdr">
            <div>
              <div className="prv__drill-title">
                Loans in: <strong>{drillSeg.product} · DPD {drillSeg.dpdBand}</strong>
              </div>
              <div className="prv__drill-sub">
                {drillSeg.loanCount} loans · {fmtK(drillSeg.totalOutstanding)} · ECL {fmtPct(drillSeg.avgEclRate)}
                &nbsp;—&nbsp;
                <span style={{ color: 'var(--ink-400)' }}>use segment swap above for bulk action; individual loan swap here for last-mile fine-tuning only</span>
              </div>
            </div>
            <button type="button" className="prv__drill-close" onClick={() => setDrillSegKey(null)}>× Close</button>
          </div>
          <div style={{ padding: '0 0 8px' }}>
            <input
              className="prv__search"
              type="search"
              placeholder="Search loan ID…"
              value={loanSearch}
              onChange={e => setLoanSearch(e.target.value)}
            />
          </div>
          <div className="prv__table-scroll">
            <table className="prv__table">
              <thead>
                <tr>
                  <th>Loan ID</th>
                  <th>Region</th>
                  <th style={{ textAlign: 'right' }}>Outstanding</th>
                  <th style={{ textAlign: 'right' }}>DPD</th>
                  <th style={{ textAlign: 'right' }}>ECL rate</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Fine-tune</th>
                </tr>
              </thead>
              <tbody>
                {drillSeg.loans
                  .filter(l => !loanSearch || l.id.toLowerCase().includes(loanSearch.toLowerCase()))
                  .slice(0, 100)
                  .map(l => {
                    const flag      = loanFlag(l);
                    const isReplaced = !!loanRepls[l.id];
                    return (
                      <tr key={l.id} className={`prv__row prv__row--${flag.severity} ${isReplaced ? 'prv__row--replaced' : ''}`}>
                        <td className="prv__id">{l.id}</td>
                        <td>{l.region}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{fmtK(l.outstanding)}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{l.dpd}</td>
                        <td style={{ textAlign: 'right' }}>
                          <span className={`prv__ecl-badge prv__ecl-badge--${flag.severity}`}>{fmtPct(l.eclRate)}</span>
                        </td>
                        <td>{l.status}</td>
                        <td style={{ textAlign: 'right' }}>
                          {isReplaced ? (
                            <span className="prv__row-replaced-tag">✓ replaced</span>
                          ) : (
                            <button type="button" className="prv__row-swap"
                              onClick={() => setLoanSwapTarget(l)}>
                              Swap loan
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
            {drillSeg.loans.length > 100 && (
              <div className="prv__more">Showing first 100 of {drillSeg.loans.length} loans · use search to narrow.</div>
            )}
          </div>
        </section>
      )}

      {/* ===== Optimizer — suggest segment swaps ===== */}
      <section className="prv__opt">
        <div className="prv__opt-hdr">
          <div>
            <div className="prv__opt-title">Optimizer · suggest segment swaps</div>
            <div className="prv__opt-sub">
              Set a budget and objective. The platform ranks flagged segments by ECL impact, pairs each with the best
              replacement segment from the wider portfolio, and projects the improvement to the pool's blended ECL rate.
            </div>
          </div>
        </div>

        <div className="prv__opt-controls">
          <label className="prv__opt-ctrl">
            <span className="prv__opt-ctrl-label">Segment budget</span>
            <div className="prv__opt-budget">
              <input
                type="range" min="5" max="100" step="5"
                value={swapBudgetPct}
                onChange={e => { setSwapBudgetPct(+e.target.value); setSuggestions(null); }}
              />
              <span className="prv__opt-budget-val">
                {swapBudgetPct}% of flagged segments ·
                up to {Math.max(1, Math.round(segments.filter(s => s.severity !== 'ok').length * swapBudgetPct / 100))} segments
              </span>
            </div>
          </label>
          <label className="prv__opt-ctrl">
            <span className="prv__opt-ctrl-label">Objective</span>
            <select
              className="prv__select"
              value={swapObjective}
              onChange={e => { setSwapObjective(e.target.value); setSuggestions(null); }}
            >
              <option value="ecl">Minimise blended ECL rate</option>
              <option value="par">Minimise PAR 30 / 90</option>
              <option value="concentration">Reduce product concentration</option>
            </select>
          </label>
          <Button variant="primary" size="md" onClick={generateSuggestions} disabled={generating}>
            {generating ? '⚡ Generating…' : suggestions ? '↻ Regenerate' : '⚡ Generate suggestions'}
          </Button>
        </div>

        {suggestions && (
          <div className="prv__opt-results">
            <div className="prv__opt-results-hdr">
              <div className="prv__opt-results-count">
                <strong>{suggestions.length}</strong> segment swap{suggestions.length !== 1 ? 's' : ''} suggested
              </div>
              <div className="prv__opt-results-impact">
                Projected pool ECL improvement:&nbsp;
                <strong style={{ color: 'var(--good-700)' }}>
                  {Math.abs(totalProjEcl * 100) < 0.01
                    ? (totalProjEcl * 10000).toFixed(1) + ' bp'
                    : (totalProjEcl * 100).toFixed(2) + ' pp'}
                </strong>
              </div>
              <Button variant="primary" size="sm" onClick={applyAllSuggestions}>Apply all</Button>
            </div>
            <div className="prv__opt-list">
              {suggestions.map(s => (
                <div key={s.segment.key} className="prv__opt-row">
                  <div className="prv__opt-row-remove">
                    <div className="prv__opt-row-eyebrow">Remove segment</div>
                    <div className="prv__opt-row-id">{s.segment.product} · DPD {s.segment.dpdBand}</div>
                    <div className="prv__opt-row-meta">
                      {s.segment.loanCount} loans · {fmtK(s.segment.totalOutstanding)} · ECL&nbsp;
                      <strong style={{ color: 'var(--bad-700, #b91c1c)' }}>{fmtPct(s.segment.avgEclRate)}</strong>
                    </div>
                  </div>
                  <div className="prv__opt-row-arrow">→</div>
                  <div className="prv__opt-row-add">
                    <div className="prv__opt-row-eyebrow">Replace with segment</div>
                    {s.replacement ? (
                      <>
                        <div className="prv__opt-row-id">{s.replacement.product} · DPD {s.replacement.dpdBand}</div>
                        <div className="prv__opt-row-meta">
                          ~{s.replacement.approxLoans} loans · ECL&nbsp;
                          <strong style={{ color: 'var(--good-700)' }}>{fmtPct(s.replacement.eclRate)}</strong>
                          &nbsp;(−{fmtPct(s.replacement.improvement)} improvement)
                        </div>
                      </>
                    ) : (
                      <div className="prv__opt-row-meta" style={{ color: 'var(--ink-400)' }}>No suitable replacement found</div>
                    )}
                  </div>
                  <div className="prv__opt-row-impact">
                    <div className="prv__opt-row-eyebrow">Pool Δ ECL</div>
                    <div className="prv__opt-row-impact-val">
                      {Math.abs(s.projEclDelta * 100) < 0.01
                        ? (s.projEclDelta * 10000).toFixed(1) + ' bp'
                        : (s.projEclDelta * 100).toFixed(2) + ' pp'}
                    </div>
                  </div>
                  <button
                    type="button" className="prv__opt-row-btn"
                    disabled={!s.replacement}
                    onClick={() => {
                      if (!s.replacement) return;
                      setReplacedSegs(prev => ({ ...prev, [s.segment.key]: s.replacement }));
                      setSuggestions(suggestions.filter(x => x.segment.key !== s.segment.key));
                    }}
                  >
                    Apply
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ===== Segment swap drawer ===== */}
      {segSwapTarget && (
        <SegSwapDrawer
          segment={segSwapTarget}
          candidates={replacementCandidates(segSwapTarget)}
          onClose={() => setSegSwapTarget(null)}
          onSwap={(cand) => {
            setReplacedSegs(prev => ({ ...prev, [segSwapTarget.key]: cand }));
            setSegSwapTarget(null);
          }}
        />
      )}

      {/* ===== Individual loan swap drawer (fine-tuning) ===== */}
      {loanSwapTarget && (
        <LoanSwapDrawer
          loan={loanSwapTarget}
          substitutes={substitutesFor(loanSwapTarget)}
          onClose={() => setLoanSwapTarget(null)}
          onSwap={(sub) => {
            setLoanRepls(prev => ({ ...prev, [loanSwapTarget.id]: sub }));
            setLoanSwapTarget(null);
          }}
        />
      )}

      {/* ===== Footer ===== */}
      <div className="prv__footer">
        <div className="prv__footer-hint">
          {hasCritical
            ? `⚠ ${segCounts.critical} critical segment${segCounts.critical > 1 ? 's' : ''} must be removed or replaced before proceeding.`
            : `✓ Pool ready · ${totalSwaps} segment swap${totalSwaps !== 1 ? 's' : ''} · ${totalRem} segment${totalRem !== 1 ? 's' : ''} removed · ECL ${liveMetrics.eclRate}%.`}
        </div>
        <Button
          variant="outline" size="md"
          disabled={swapListCount === 0}
          onClick={downloadSwapList}
        >
          ⬇ Download swap list ({swapListCount.toLocaleString()})
        </Button>
        <Button
          variant="primary" size="lg" iconRight="chevron-right"
          disabled={hasCritical}
          onClick={() => onContinue && onContinue()}
        >
          Continue to Structuring
        </Button>
      </div>
    </div>
  );
};

// ---- Sub-components ----

const CoveragePR = ({ label, offered, portfolio, pct, warn }) => (
  <div className={`prv__cov ${warn ? 'prv__cov--warn' : ''}`}>
    <div className="prv__cov-label">{label}</div>
    <div className="prv__cov-value">{offered}</div>
    <div className="prv__cov-sub">
      {portfolio && <>vs {portfolio}</>}
      {pct != null && <span> · {pct.toFixed(0)}%</span>}
    </div>
  </div>
);

const FlagTilePR = ({ sev, count, label, desc }) => (
  <div className={`prv__flag prv__flag--${sev}`}>
    <div className="prv__flag-head">
      <span className={`prv__flag-dot prv__flag-dot--${sev}`} />
      <span className="prv__flag-label">{label}</span>
    </div>
    <div className="prv__flag-count">{count}</div>
    <div className="prv__flag-desc">{desc}</div>
  </div>
);

const SegSwapDrawer = ({ segment, candidates, onClose, onSwap }) => (
  <>
    <div className="prv__drawer-scrim" onClick={onClose} />
    <aside className="prv__drawer">
      <header className="prv__drawer-hdr">
        <div>
          <div className="prv__drawer-eyebrow">Swap segment</div>
          <div className="prv__drawer-title">{segment.product} · DPD {segment.dpdBand}</div>
        </div>
        <button type="button" className="prv__drawer-close" onClick={onClose} aria-label="Close">×</button>
      </header>
      <div className="prv__drawer-loan">
        <div className="prv__drawer-loan-row"><span>Loans in segment</span><strong>{segment.loanCount.toLocaleString()}</strong></div>
        <div className="prv__drawer-loan-row"><span>Total outstanding</span><strong>{fmtK(segment.totalOutstanding)}</strong></div>
        <div className="prv__drawer-loan-row prv__drawer-loan-row--bad">
          <span>ECL rate</span><strong>{fmtPct(segment.avgEclRate)}</strong>
        </div>
        {segment.ineligibleCount > 0 && (
          <div className="prv__drawer-loan-row prv__drawer-loan-row--bad">
            <span>Ineligible loans</span><strong>{segment.ineligibleCount}</strong>
          </div>
        )}
      </div>
      <div className="prv__drawer-sec-label">Replacement segments · ranked by ECL improvement</div>
      <div className="prv__drawer-cands">
        {candidates.length === 0 && (
          <div className="prv__drawer-empty">No better segments found in the remaining portfolio.</div>
        )}
        {candidates.map(c => (
          <div key={c.key} className="prv__drawer-cand">
            <div className="prv__drawer-cand-hdr">
              <div className="prv__drawer-cand-id">{c.product} · DPD {c.dpdBand}</div>
              <div className="prv__drawer-cand-sim">ECL {fmtPct(c.eclRate)}</div>
            </div>
            <div className="prv__drawer-cand-meta">
              ~{c.approxLoans} loans · ~{fmtK(c.approxOutstanding)} · −{fmtPct(c.improvement)} ECL improvement
            </div>
            <button type="button" className="prv__drawer-cand-btn" onClick={() => onSwap(c)}>
              Swap in this segment
            </button>
          </div>
        ))}
      </div>
    </aside>
  </>
);

const LoanSwapDrawer = ({ loan, substitutes, onClose, onSwap }) => (
  <>
    <div className="prv__drawer-scrim" onClick={onClose} />
    <aside className="prv__drawer">
      <header className="prv__drawer-hdr">
        <div>
          <div className="prv__drawer-eyebrow">Fine-tune · individual loan swap</div>
          <div className="prv__drawer-title">{loan.id}</div>
        </div>
        <button type="button" className="prv__drawer-close" onClick={onClose} aria-label="Close">×</button>
      </header>
      <div className="prv__drawer-loan">
        <div className="prv__drawer-loan-row"><span>Product</span><strong>{loan.product}</strong></div>
        <div className="prv__drawer-loan-row"><span>Region</span><strong>{loan.region}</strong></div>
        <div className="prv__drawer-loan-row"><span>Outstanding</span><strong>{fmtK(loan.outstanding)}</strong></div>
        <div className="prv__drawer-loan-row"><span>DPD</span><strong>{loan.dpd} days</strong></div>
        <div className="prv__drawer-loan-row"><span>Status</span><strong>{loan.status}</strong></div>
        <div className="prv__drawer-loan-row prv__drawer-loan-row--bad">
          <span>ECL rate</span><strong>{fmtPct(loan.eclRate)}</strong>
        </div>
      </div>
      <div className="prv__drawer-sec-label">Candidate substitutes · ranked by similarity</div>
      <div className="prv__drawer-cands">
        {substitutes.length === 0 && <div className="prv__drawer-empty">No eligible substitutes found.</div>}
        {substitutes.map(sub => (
          <div key={sub.id} className="prv__drawer-cand">
            <div className="prv__drawer-cand-hdr">
              <div className="prv__drawer-cand-id">{sub.id}</div>
              <div className="prv__drawer-cand-sim">Match {sub.similarity}/100</div>
            </div>
            <div className="prv__drawer-cand-meta">
              {sub.product} · {sub.region} · {fmtK(sub.outstanding)} · DPD {sub.dpd} · ECL {fmtPct(sub.eclRate)}
            </div>
            <button type="button" className="prv__drawer-cand-btn" onClick={() => onSwap(sub)}>
              Swap in this loan
            </button>
          </div>
        ))}
      </div>
    </aside>
  </>
);

Object.assign(window, { PoolReview });
