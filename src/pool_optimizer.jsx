/* global React, Button, Icon, Tag, Card, Banner, DATA, SuggestKnockoutsPanel */
// ============ M2-B4 Pool Optimizer — Knockout flow ============
// Replaces the previous 5-candidate filter-set generator. The optimiser now runs
// (conceptually) a random-forest over portfolio dimensions, presents the analyst
// with cohorts and 2-dim cells to knock out, and emits exclusion rules into the
// Pool Workbench's filter state.

const { useState } = React;

const KO_METRICS = [
  { key: 'loans',          label: 'Loans',       fmt: v => v.toLocaleString() },
  { key: 'outstanding',    label: 'Outstanding', fmt: v => `${v.toLocaleString()}M KES` },
  { key: 'eclRate',        label: 'ECL Rate',    fmt: v => `${v}%` },
  { key: 'waInterestRate', label: 'WA Int Rate', fmt: v => `${v}%` },
  { key: 'par90',          label: 'PAR90',       fmt: v => `${v}%` },
];

const PortfolioStrip = ({ portfolio }) => (
  <div className="pool-strip">
    <div className="pool-strip__col pool-strip__col--baseline">
      <div className="pool-strip__col-label">Full Portfolio (baseline)</div>
      <div className="pool-strip__metrics">
        {KO_METRICS.map(m => (
          <div key={m.key} className="pool-strip__metric">
            <div className="pool-strip__metric-label">{m.label}</div>
            <div className="pool-strip__metric-value">{m.fmt(portfolio[m.key])}</div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

const PoolOptimizer = ({ onApplyToFilter }) => {
  const portfolio = DATA.partB.portfolio;
  const baselineLoans = portfolio.loans || 1847;
  const baselineEcl   = portfolio.eclRate || 4.8;

  const [open] = useState(true); // always open inside the optimizer page
  const [appliedCohorts, setAppliedCohorts] = useState(null);

  const handleApply = (payload) => {
    setAppliedCohorts(payload);
    if (onApplyToFilter) {
      // Translate cohorts into filter-group seeds — one group per cohort with
      // an excludeGroup flag and dim=value conditions ANDed.
      const groups = payload.selected.map((c, i) => ({
        excludeGroup: true,
        name: c.label.length > 60 ? c.label.slice(0, 60) + '…' : c.label,
        code: `KNK-${String(i + 1).padStart(2, '0')}`,
        conditions: Object.entries(c.values).map(([dim, value]) => ({
          field: dim, op: '=', value, connector: 'AND',
        })),
      }));
      onApplyToFilter({
        rules: groups,
        knockoutPayload: payload,
      });
    }
  };

  return (
    <div className="optimizer">
      <PortfolioStrip portfolio={portfolio} />

      <Banner tone="info" icon="info">
        <strong>Knockout-based pool construction.</strong>{' '}
        Pick an objective + constraint, click <strong>Auto-select</strong> to greedily tick the worst-ECL cohorts until the constraint is met,
        then refine manually. <strong>Apply</strong> emits one exclusion rule per ticked cohort into the Pool Workbench filter state.
      </Banner>

      <SuggestKnockoutsPanel
        open={open}
        baselineLoans={baselineLoans}
        baselineEcl={baselineEcl}
        contextSeed={`optimizer:${portfolio.loans}`}
        onApply={handleApply}
        applyLabel="Apply N knockouts to Filter Engine"
      />

      {appliedCohorts && (
        <div style={{ marginTop: 14, padding: 14, border: '1px solid var(--good-300)', background: 'var(--good-50)', borderRadius: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon name="check-circle" size={16} style={{ color: 'var(--good-700)' }} />
            <strong style={{ fontSize: 13 }}>Applied to Filter Engine</strong>
            <span className="tm-muted" style={{ fontSize: 11 }}>
              {appliedCohorts.selected.length} knockout {appliedCohorts.selected.length === 1 ? 'cohort' : 'cohorts'} ·
              Pool {appliedCohorts.totals.remainingLoans.toLocaleString()} loans ·
              ECL {appliedCohorts.totals.blendedEcl.toFixed(2)}%
            </span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--ink-600)', marginTop: 6 }}>
            Switch to <strong>Pool Workbench</strong> in the sidebar to review the generated rules and continue.
          </div>
        </div>
      )}
    </div>
  );
};

window.PoolOptimizer = PoolOptimizer;
