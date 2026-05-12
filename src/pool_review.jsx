/* global React, Icon, Tag, Button, Card, Banner, DATA */
// ============ M2-B0r · Pool Review (pre-defined pool review mode) ============
// Replaces the Filter Engine when poolConstructionMode === 'review'.
// Shows:
//   1. Coverage strip — offered vs portfolio
//   2. Health flags panel — issues grouped by severity (critical / high / medium)
//   3. Loan-level table — every loan in the offered pool with its flag + Suggest replacement
//   4. Swap drawer — candidate substitutes from the rest of the portfolio

const { useState: useStatePR, useMemo: useMemoPR } = React;

const PORTFOLIO_PR = DATA.partB.portfolio;
const OFFERED_PR   = DATA.partB.offeredPool;

const PRODUCTS = ['Agricultural', 'MSME', 'Consumer', 'Solar / PAYG', 'Vehicle'];
const REGIONS  = ['Nairobi', 'Central Kenya', 'Rift Valley', 'Western Kenya', 'Coast'];
const GRADES   = ['A', 'B', 'C', 'D', 'E', 'F'];
const STATUSES = ['ACTIVE', 'ACTIVE', 'ACTIVE', 'RESTRUCTURED', 'WRITTEN_OFF', 'FRAUD', 'DECEASED'];

// Deterministic hash for stable mock loans
function hashPR(i, salt) {
  let h = (i + 1) * 2654435761 + salt * 16777619;
  h ^= h >>> 13; h = Math.imul(h, 1597334677); h ^= h >>> 16;
  return h >>> 0;
}
function pickPR(arr, i, salt) { return arr[hashPR(i, salt) % arr.length]; }

// Generate a flagged loan with deterministic attributes.
// We over-represent flagged loans in the first ~225 indices so the table makes the issue obvious.
function makeLoan(i) {
  const product = pickPR(PRODUCTS, i, 11);
  const region  = pickPR(REGIONS,  i, 12);
  // First 23 loans are ineligible
  const status = i < 23 ? pickPR(['WRITTEN_OFF', 'FRAUD', 'DECEASED'], i, 13) : 'ACTIVE';
  // Next 64 are high risk (DPD>90 or grade D/E/F)
  const grade = i < 23 ? 'F' : (i < 87 ? pickPR(['D','E','F'], i, 14) : pickPR(['A','B','C'], i, 14));
  const dpd = i < 23 ? (120 + (hashPR(i, 15) % 90))
            : i < 87 ? (95 + (hashPR(i, 16) % 60))
            : (hashPR(i, 17) % 30);
  // Outstanding 50k - 4M
  const outstanding = 50000 + (hashPR(i, 18) % 3950000);
  const interestRate = 14 + ((hashPR(i, 19) % 1200) / 100); // 14 - 26%
  const remainingTenure = 3 + (hashPR(i, 20) % 33); // 3 - 35m
  return {
    id: 'L-2024-' + String(10000 + i),
    product, region, status, grade, dpd,
    outstanding, interestRate, remainingTenure,
  };
}

// Compute flag severity for a loan.
// critical : status in {WRITTEN_OFF, FRAUD, DECEASED}
// high     : dpd > 90 or grade in {D,E,F}
// medium   : remaining tenure < 6 OR outstanding < 100k (concentration proxy)
// ok       : otherwise
function flagFor(loan) {
  if (['WRITTEN_OFF','FRAUD','DECEASED','REPOSSESSED','LEGAL'].includes(loan.status)) {
    return { severity: 'critical', reason: `Ineligible status: ${loan.status}` };
  }
  if (loan.dpd > 90) return { severity: 'high', reason: `DPD ${loan.dpd} days — past default threshold` };
  if (['D','E','F'].includes(loan.grade)) return { severity: 'high', reason: `Low ki grade (${loan.grade})` };
  if (loan.remainingTenure < 6) return { severity: 'medium', reason: `Short remaining tenure (${loan.remainingTenure}m)` };
  if (loan.outstanding < 100000) return { severity: 'medium', reason: 'Small ticket — concentration drag' };
  return { severity: 'ok', reason: 'No issues detected' };
}

const SEVERITY_TONE = { critical: 'bad', high: 'amber', medium: 'warn', ok: 'good' };
const SEVERITY_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', ok: 'OK' };

const PoolReview = ({ onContinue, onChangeMode } = {}) => {
  const [search, setSearch]       = useStatePR('');
  const [filterSev, setFilterSev] = useStatePR('all'); // all | critical | high | medium | ok
  const [sortKey, setSortKey]     = useStatePR('severity'); // severity | dpd | outstanding
  const [swapTarget, setSwapTarget] = useStatePR(null);
  const [replacements, setReplacements] = useStatePR({}); // loanId -> substitute loan id
  const [removed, setRemoved] = useStatePR(new Set()); // loanIds removed (resolved critical)

  // All mock offered loans (one per index up to OFFERED_PR.loans)
  const allLoans = useMemoPR(() => {
    const out = new Array(OFFERED_PR.loans);
    for (let i = 0; i < OFFERED_PR.loans; i++) out[i] = makeLoan(i);
    return out;
  }, []);

  const flaggedLoans = useMemoPR(() => {
    return allLoans
      .filter(l => !removed.has(l.id))
      .map(l => ({ ...l, flag: flagFor(replacements[l.id] ? { ...l, ...replacements[l.id] } : l) }));
  }, [allLoans, removed, replacements]);

  // Counts per severity
  const counts = useMemoPR(() => {
    const c = { critical: 0, high: 0, medium: 0, ok: 0 };
    for (const l of flaggedLoans) c[l.flag.severity] += 1;
    return c;
  }, [flaggedLoans]);

  // Filtered + sorted table view (cap at 200 rows for perf)
  const rows = useMemoPR(() => {
    const sevRank = { critical: 0, high: 1, medium: 2, ok: 3 };
    const s = search.trim().toLowerCase();
    const out = flaggedLoans.filter(l => {
      if (filterSev !== 'all' && l.flag.severity !== filterSev) return false;
      if (!s) return true;
      return l.id.toLowerCase().includes(s) || l.product.toLowerCase().includes(s) || l.region.toLowerCase().includes(s);
    });
    out.sort((a, b) => {
      if (sortKey === 'severity') return sevRank[a.flag.severity] - sevRank[b.flag.severity] || b.dpd - a.dpd;
      if (sortKey === 'dpd') return b.dpd - a.dpd;
      if (sortKey === 'outstanding') return b.outstanding - a.outstanding;
      return 0;
    });
    return out.slice(0, 200);
  }, [flaggedLoans, search, filterSev, sortKey]);

  // Substitutes for swap drawer — pick 5 loans from the same product type with better profile.
  const substitutesFor = (loan) => {
    if (!loan) return [];
    const cands = [];
    let i = OFFERED_PR.loans; // generate beyond the offered range
    while (cands.length < 5 && i < OFFERED_PR.loans + 200) {
      const c = makeLoan(i);
      i += 1;
      const f = flagFor(c);
      if (f.severity !== 'ok') continue;
      if (c.product !== loan.product) continue;
      // similarity score = 1 / (|tenure delta| + |outstanding delta|/100k + |dpd delta|/10)
      const tenureD = Math.abs(c.remainingTenure - loan.remainingTenure);
      const outD = Math.abs(c.outstanding - loan.outstanding) / 100000;
      const dpdD = Math.abs(c.dpd - loan.dpd) / 10;
      const score = 100 - (tenureD * 2 + outD + dpdD);
      cands.push({ ...c, similarity: Math.max(20, Math.round(score)) });
    }
    cands.sort((a, b) => b.similarity - a.similarity);
    return cands.slice(0, 5);
  };

  const onResolveCritical = () => {
    const next = new Set(removed);
    for (const l of allLoans) {
      if (flagFor(l).severity === 'critical') next.add(l.id);
    }
    setRemoved(next);
  };

  const onSwap = (sub) => {
    if (!swapTarget || !sub) return;
    setReplacements({ ...replacements, [swapTarget.id]: sub });
    setSwapTarget(null);
  };

  const totalReplaced = Object.keys(replacements).length;
  const totalRemoved  = removed.size;

  // Live offered-pool metrics after edits
  const liveLoans = allLoans.length - totalRemoved;
  // Approximate live outstanding/par/ecl by scaling
  const ratio = liveLoans / OFFERED_PR.loans;
  const liveOutstanding = +(OFFERED_PR.outstanding * ratio).toFixed(1);
  // PAR/ECL improve roughly as criticals are removed
  const livePar30 = Math.max(OFFERED_PR.par30 - (totalRemoved / 12) * 0.4, PORTFOLIO_PR.par30 - 0.5);
  const liveEcl   = Math.max(OFFERED_PR.eclRate - (totalRemoved / 10) * 0.15, PORTFOLIO_PR.eclRate - 0.4);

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
          <div className="prv__strip-label">Offered loans</div>
          <div className="prv__strip-value">{liveLoans.toLocaleString()} / {OFFERED_PR.loans.toLocaleString()}</div>
        </div>
        <span className="prv__strip-sep">·</span>
        <div className="prv__strip-item">
          <div className="prv__strip-label">Swaps</div>
          <div className="prv__strip-value">{totalReplaced} replaced · {totalRemoved} removed</div>
        </div>
        <div className="prv__strip-status">
          {counts.critical === 0 ? '✓ No critical flags' : `⚠ ${counts.critical} critical`}
          {onChangeMode && (
            <button type="button" className="prv__strip-mode-btn" onClick={onChangeMode}>
              Change mode
            </button>
          )}
        </div>
      </div>

      {/* ===== Coverage hero ===== */}
      <section className="prv__hero">
        <div className="prv__hero-title">Coverage vs full portfolio</div>
        <div className="prv__hero-grid">
          <Coverage label="Loans" offered={liveLoans.toLocaleString()} portfolio={PORTFOLIO_PR.loans.toLocaleString()} pct={(liveLoans / PORTFOLIO_PR.loans) * 100} />
          <Coverage label="Outstanding" offered={`KES ${liveOutstanding}M`} portfolio={`KES ${PORTFOLIO_PR.outstanding}M`} pct={(liveOutstanding / PORTFOLIO_PR.outstanding) * 100} />
          <Coverage label="PAR 30" offered={`${livePar30.toFixed(1)}%`} portfolio={`${PORTFOLIO_PR.par30}%`} warn={livePar30 > PORTFOLIO_PR.par30} />
          <Coverage label="PAR 90" offered={`${OFFERED_PR.par90}%`} portfolio={`${PORTFOLIO_PR.par90}%`} warn={OFFERED_PR.par90 > PORTFOLIO_PR.par90} />
          <Coverage label="ECL rate" offered={`${liveEcl.toFixed(1)}%`} portfolio={`${PORTFOLIO_PR.eclRate}%`} warn={liveEcl > PORTFOLIO_PR.eclRate} />
          <Coverage label="WAI" offered={`${OFFERED_PR.waInterestRate}%`} portfolio={`${PORTFOLIO_PR.waInterestRate}%`} />
        </div>
      </section>

      {/* ===== Flags panel ===== */}
      <section className="prv__flags">
        <div className="prv__flags-hdr">
          <div className="prv__flags-title">Health flags</div>
          {counts.critical > 0 && (
            <Button variant="bad" size="sm" onClick={onResolveCritical}>
              Remove all {counts.critical} critical loans
            </Button>
          )}
        </div>
        <div className="prv__flags-grid">
          <FlagTile sev="critical" count={counts.critical}
            label="Critical — ineligible status"
            desc="WRITTEN_OFF, FRAUD, DECEASED, REPOSSESSED, LEGAL. These cannot remain in a securitisation pool."
            onView={() => setFilterSev('critical')} />
          <FlagTile sev="high" count={counts.high}
            label="High — risk concentration"
            desc="DPD > 90 days or ki grade D/E/F. Replace to bring the pool ECL closer to portfolio baseline."
            onView={() => setFilterSev('high')} />
          <FlagTile sev="medium" count={counts.medium}
            label="Medium — composition issues"
            desc="Short remaining tenure (< 6m) or very small ticket size. Consider replacing for pool stability."
            onView={() => setFilterSev('medium')} />
          <FlagTile sev="ok" count={counts.ok}
            label="OK — no issues"
            desc="Loans in this group pass all current health checks."
            onView={() => setFilterSev('ok')} />
        </div>
      </section>

      {/* ===== Loan table ===== */}
      <section className="prv__table-wrap">
        <div className="prv__table-hdr">
          <div className="prv__table-title">Loan-level flag list</div>
          <div className="prv__table-tools">
            <select className="prv__select" value={filterSev} onChange={e => setFilterSev(e.target.value)}>
              <option value="all">All severities</option>
              <option value="critical">Critical only</option>
              <option value="high">High only</option>
              <option value="medium">Medium only</option>
              <option value="ok">OK only</option>
            </select>
            <select className="prv__select" value={sortKey} onChange={e => setSortKey(e.target.value)}>
              <option value="severity">Sort by severity</option>
              <option value="dpd">Sort by DPD</option>
              <option value="outstanding">Sort by outstanding</option>
            </select>
            <input
              className="prv__search"
              type="search"
              placeholder="Search loan ID, product, region…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="prv__table-scroll">
          <table className="prv__table">
            <thead>
              <tr>
                <th>Loan ID</th>
                <th>Product</th>
                <th>Region</th>
                <th style={{ textAlign: 'right' }}>Outstanding</th>
                <th style={{ textAlign: 'right' }}>DPD</th>
                <th style={{ textAlign: 'center' }}>Grade</th>
                <th>Status</th>
                <th>Flag</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(l => {
                const isReplaced = !!replacements[l.id];
                return (
                  <tr key={l.id} className={`prv__row prv__row--${l.flag.severity} ${isReplaced ? 'prv__row--replaced' : ''}`}>
                    <td className="prv__id">{l.id}</td>
                    <td>{l.product}</td>
                    <td>{l.region}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{fmtK(l.outstanding)}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{l.dpd}</td>
                    <td style={{ textAlign: 'center', fontWeight: 700 }}>{l.grade}</td>
                    <td>{l.status}</td>
                    <td>
                      <Tag tone={SEVERITY_TONE[l.flag.severity]}>{SEVERITY_LABEL[l.flag.severity]}</Tag>
                      <span className="prv__row-reason">{l.flag.reason}</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {l.flag.severity === 'ok' ? (
                        <span className="prv__row-noop">—</span>
                      ) : isReplaced ? (
                        <span className="prv__row-replaced-tag">✓ replaced</span>
                      ) : (
                        <button type="button" className="prv__row-swap" onClick={() => setSwapTarget(l)}>
                          Suggest replacement
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 && (
            <div className="prv__empty">No loans match the current filter.</div>
          )}
          {rows.length >= 200 && (
            <div className="prv__more">Showing first 200 rows · narrow the filter to see more.</div>
          )}
        </div>
      </section>

      {/* ===== Swap drawer ===== */}
      {swapTarget && (
        <SwapDrawer
          loan={swapTarget}
          substitutes={substitutesFor(swapTarget)}
          onClose={() => setSwapTarget(null)}
          onSwap={onSwap}
        />
      )}

      {/* ===== Footer ===== */}
      <div className="prv__footer">
        <div className="prv__footer-hint">
          {counts.critical > 0
            ? `⚠ ${counts.critical} critical loans must be removed before this pool can proceed.`
            : `✓ Ready · ${totalReplaced} replacements · ${totalRemoved} removals.`}
        </div>
        <Button
          variant="primary" size="lg" iconRight="chevron-right"
          disabled={counts.critical > 0}
          onClick={() => onContinue && onContinue()}
        >
          Continue to Structuring
        </Button>
      </div>
    </div>
  );
};

// ---- Sub-components ----
const Coverage = ({ label, offered, portfolio, pct, warn }) => (
  <div className={`prv__cov ${warn ? 'prv__cov--warn' : ''}`}>
    <div className="prv__cov-label">{label}</div>
    <div className="prv__cov-value">{offered}</div>
    <div className="prv__cov-sub">
      {portfolio && <>vs {portfolio} portfolio</>}
      {pct != null && <span> · {pct.toFixed(0)}%</span>}
    </div>
  </div>
);

const FlagTile = ({ sev, count, label, desc, onView }) => (
  <div className={`prv__flag prv__flag--${sev}`}>
    <div className="prv__flag-head">
      <span className={`prv__flag-dot prv__flag-dot--${sev}`} />
      <span className="prv__flag-label">{label}</span>
    </div>
    <div className="prv__flag-count">{count.toLocaleString()}</div>
    <div className="prv__flag-desc">{desc}</div>
    <button type="button" className="prv__flag-view" onClick={onView}>View →</button>
  </div>
);

const SwapDrawer = ({ loan, substitutes, onClose, onSwap }) => (
  <>
    <div className="prv__drawer-scrim" onClick={onClose} />
    <aside className="prv__drawer">
      <header className="prv__drawer-hdr">
        <div>
          <div className="prv__drawer-eyebrow">Suggest replacement</div>
          <div className="prv__drawer-title">{loan.id}</div>
        </div>
        <button type="button" className="prv__drawer-close" onClick={onClose} aria-label="Close">×</button>
      </header>

      <div className="prv__drawer-loan">
        <div className="prv__drawer-loan-row"><span>Product</span><strong>{loan.product}</strong></div>
        <div className="prv__drawer-loan-row"><span>Region</span><strong>{loan.region}</strong></div>
        <div className="prv__drawer-loan-row"><span>Outstanding</span><strong>{fmtK(loan.outstanding)}</strong></div>
        <div className="prv__drawer-loan-row"><span>DPD</span><strong>{loan.dpd} days</strong></div>
        <div className="prv__drawer-loan-row"><span>Grade</span><strong>{loan.grade}</strong></div>
        <div className="prv__drawer-loan-row prv__drawer-loan-row--bad">
          <span>Flag</span>
          <strong>{flagFor(loan).reason}</strong>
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
              {sub.product} · {sub.region} · {fmtK(sub.outstanding)} · DPD {sub.dpd} · Grade {sub.grade}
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

function fmtK(n) {
  if (n >= 1e6) return 'KES ' + (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return 'KES ' + Math.round(n / 1e3) + 'k';
  return 'KES ' + n;
}

Object.assign(window, { PoolReview });
