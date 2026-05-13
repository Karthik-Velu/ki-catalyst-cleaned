/* global React, Card, Banner, Button, Tag, Icon, FilterBar, DATA, PORTFOLIO_DIMS, SuggestCohortsPanel */
/* global _schBuildMode1, _schBuildMode2 */
// ============ Portfolio Risk Profile (M2-A3r) ============
// Sits between Book Segmentation and Transition Matrix.
// Shows which dimensions and combinations carry the most risk spread —
// Mode 1 (dimension ranking) and Mode 2 (cross-dimensional combinations).
// Helps the analyst decide which segments to explore in TM, Vintage, LGD.

const { useState, useMemo, useEffect } = React;

// Shared portfolio dimensions + computed risk context
const RP_DIMS = PORTFOLIO_DIMS;
const RP_BASELINE_PD = 9.4;       // Portfolio 12m PD (locked from TM)
const RP_TOTAL_LOANS = 4200;      // Matured book

// Deterministic seed for this page
const RP_SEED = 'risk-profile:pd';

function rpFmt(n) {
  return typeof n === 'number' ? (Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2)) : String(n);
}

function rpSignalBadge(signal) {
  if (signal > 0.42) return { tone: 'bad',  label: 'High signal' };
  if (signal > 0.18) return { tone: 'warn', label: 'Moderate' };
  return { tone: 'good', label: 'Low signal' };
}

// ─── Dimension-level bar chart (inline SVG) ───────────────────────────────────
const DimBarChart = ({ rows, baseline }) => {
  const W = 520; const H = 24;
  const maxSpread = Math.max(...rows.map(r => r.spread), 1);

  return (
    <div style={{ overflowX: 'auto' }}>
      {rows.map((r, i) => {
        const barW = Math.max(2, (r.spread / maxSpread) * 220);
        const badge = rpSignalBadge(r.signal);
        return (
          <div key={r.dim} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 14px', borderBottom: '1px solid var(--ink-50)' }}>
            <div style={{ width: 150, fontSize: 12, fontWeight: i < 3 ? 600 : 400, color: 'var(--ink-800)', flexShrink: 0 }}>
              {i === 0 && <span style={{ fontSize: 9, color: 'var(--amber-600)', marginRight: 4 }}>★</span>}
              {r.dim}
            </div>
            <div style={{ width: 240, position: 'relative', height: 16, flexShrink: 0 }}>
              {/* baseline tick */}
              <div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', display: 'flex', alignItems: 'center' }}>
                <div style={{ height: 8, borderRadius: 4, background: 'var(--ink-100)', width: '100%' }} />
              </div>
              <div style={{ position: 'absolute', left: 0, top: 4, height: 8, width: barW, borderRadius: 4, background: i < 2 ? 'var(--bad-500)' : i < 4 ? 'var(--warn-400)' : 'var(--ink-300)' }} />
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, width: 52, textAlign: 'right', flexShrink: 0 }}>
              +{rpFmt(r.spread)}%
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--ink-500)', width: 70, flexShrink: 0 }}>
              {rpFmt(r.minM)}–{rpFmt(r.maxM)}%
            </div>
            <Tag tone={badge.tone} style={{ flexShrink: 0 }}>{badge.label}</Tag>
          </div>
        );
      })}
    </div>
  );
};

// ─── Heatmap-style cross-dimension preview ────────────────────────────────────
const CrossDimPreview = ({ rows }) => (
  <table className="tm-diff-table" style={{ margin: 0 }}>
    <thead>
      <tr>
        <th style={{ textAlign: 'left' }}>Combination</th>
        <th style={{ textAlign: 'right' }}>Cells</th>
        <th style={{ textAlign: 'right' }}>Min PD</th>
        <th style={{ textAlign: 'right' }}>Max PD</th>
        <th style={{ textAlign: 'right' }}>Spread</th>
      </tr>
    </thead>
    <tbody>
      {rows.map((r, i) => (
        <tr key={r.key}>
          <td className="tm-diff-table__name" style={{ fontSize: 12 }}>
            {i === 0 && <span style={{ fontSize: 9, fontWeight: 700, color: 'var(--amber-600)', marginRight: 4 }}>★</span>}
            <strong>{r.dims.join(' × ')}</strong>
          </td>
          <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{r.segCount}</td>
          <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--good-600)' }}>
            {rpFmt(r.minM)}%
          </td>
          <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--bad-700)' }}>
            {rpFmt(r.maxM)}%
          </td>
          <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: r.spread > RP_BASELINE_PD * 0.4 ? 'var(--bad-700)' : 'var(--warn-600)' }}>
            +{rpFmt(r.spread)}%
          </td>
        </tr>
      ))}
    </tbody>
  </table>
);

// ─── Main page ────────────────────────────────────────────────────────────────
const PortfolioRiskProfile = ({ onStep }) => {
  const [suggestOpen, setSuggestOpen] = useState(false);

  const mode1 = useMemo(() => window._schBuildMode1 ? _schBuildMode1(RP_DIMS, RP_BASELINE_PD, RP_SEED) : [], []);
  const mode2 = useMemo(() => window._schBuildMode2 ? _schBuildMode2(RP_DIMS, RP_BASELINE_PD, RP_SEED) : [], []);

  const topDim       = mode1[0];
  const highSignalN  = mode1.filter(r => r.signal > 0.35).length;
  const bestCombo    = mode2[0];

  return (
    <div className="tm">
      <FilterBar pageId="lta-risk-profile" />

      {/* ── strip ── */}
      <div className="tm-strip">
        <div className="tm-strip__item">
          <div className="tm-strip__label">Risk metric</div>
          <div className="tm-strip__value">12-month PD (locked from TM)</div>
        </div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item">
          <div className="tm-strip__label">Portfolio baseline</div>
          <div className="tm-strip__value">{RP_BASELINE_PD}%</div>
        </div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item">
          <div className="tm-strip__label">Dimensions scanned</div>
          <div className="tm-strip__value">{mode1.length}</div>
        </div>
        <span className="tm-strip__sep">·</span>
        <div className="tm-strip__item">
          <div className="tm-strip__label">High-signal dims</div>
          <div className="tm-strip__value">{highSignalN}</div>
        </div>
        <div className="tm-strip__status">● Diagnostic only</div>
      </div>

      {/* ── summary banner ── */}
      <Banner tone={highSignalN >= 3 ? 'warn' : 'info'} icon={highSignalN >= 3 ? 'alert' : 'info'}>
        {highSignalN >= 3 ? (
          <>
            <strong>Risk is concentrated across {highSignalN} dimensions.</strong>{' '}
            <strong>{topDim?.dim}</strong> shows the highest spread ({rpFmt(topDim?.spread)}% above baseline).
            {bestCombo && <> Best cross-dimensional combination: <strong>{bestCombo.dims.join(' × ')}</strong> ({rpFmt(bestCombo.spread)}% spread across {bestCombo.segCount} cells).</>}
            {' '}Review in Transition Matrix and Vintage Curves before finalising ECL segmentation.
          </>
        ) : (
          <>
            <strong>Risk is moderately concentrated.</strong>{' '}
            {topDim && <><strong>{topDim.dim}</strong> shows the highest spread ({rpFmt(topDim.spread)}%).</>}
            {' '}No severe concentration requiring differential segmentation detected.
          </>
        )}
      </Banner>

      {/* ── Dimension ranking ── */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">1</div>
          <div className="tm-phase__title">Dimension ranking</div>
          <Tag tone="info" className="tm-phase__badge">All {mode1.length} portfolio dimensions · ranked by PD spread</Tag>
          <div className="tm-phase__right">
            <Button
              variant={suggestOpen ? 'primary' : 'outline'}
              size="sm"
              icon="sparkles"
              onClick={() => setSuggestOpen(v => !v)}
            >
              {suggestOpen ? '✕ Hide' : 'Suggest Cohorts'}
            </Button>
          </div>
        </header>
        <div className="tm-phase__body">
          <p className="tm-muted" style={{ marginBottom: 14 }}>
            Each dimension is evaluated independently. Spread = max PD across dimension values − min PD.
            A high-spread dimension is a candidate segmentation axis for ECL computation — explore it in
            the Transition Matrix or Vintage Curves tabs.
          </p>

          <SuggestCohortsPanel
            open={suggestOpen}
            onClose={() => setSuggestOpen(false)}
            dims={RP_DIMS}
            metricLabel="12m PD"
            metricUnit="%"
            portfolioBaseline={RP_BASELINE_PD}
            contextSeed={RP_SEED}
            totalLoans={RP_TOTAL_LOANS}
            onUseSuggestion={(s) => {
              setSuggestOpen(false);
              if (onStep) onStep('tm');
            }}
          />

          <Card title="Dimension-level risk spread" sub="Higher spread = more differentiation in PD across that dimension's values. Top dimensions are the best segmentation candidates.">
            <DimBarChart rows={mode1} baseline={RP_BASELINE_PD} />
          </Card>
        </div>
      </section>

      {/* ── Cross-dimension ── */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">2</div>
          <div className="tm-phase__title">Cross-dimensional combinations</div>
          <Tag tone="info" className="tm-phase__badge">Top-3 dimensions · pairwise</Tag>
        </header>
        <div className="tm-phase__body">
          <p className="tm-muted" style={{ marginBottom: 14 }}>
            System auto-selects the top 3 ranked dimensions from Mode 1 and evaluates all pairwise combinations.
            Cross-dimensional combinations often reveal risk concentration invisible at the single-dimension level.
          </p>
          <Card title="Pairwise risk combinations" sub="Ranked by spread across all cells (combination of two dimension values).">
            {mode2.length > 0 ? (
              <CrossDimPreview rows={mode2} />
            ) : (
              <div className="tm-muted" style={{ padding: 14 }}>Insufficient dimensions to build pairwise combinations.</div>
            )}
          </Card>
        </div>
      </section>

      {/* ── Jump links ── */}
      <section className="tm-phase">
        <header className="tm-phase__hdr">
          <div className="tm-phase__num">3</div>
          <div className="tm-phase__title">Explore in detail</div>
          <Tag tone="neutral" className="tm-phase__badge">Jump to analytics pages</Tag>
        </header>
        <div className="tm-phase__body">
          <p className="tm-muted" style={{ marginBottom: 16 }}>
            Use the dimension ranking above to guide which segmentation cuts to explore in each analytics page.
            Each page has its own <strong>Suggest Cohorts</strong> panel contextualised to its risk metric.
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {[
              { step: 'tm',         label: 'Transition Matrix',  metric: 'PD (default rate)',         icon: 'table'  },
              { step: 'vintage',    label: 'Vintage Curves',     metric: 'Cum. default / collection', icon: 'bar'    },
              { step: 'lgd-config', label: 'LGD Configuration',  metric: 'Recovery rate',             icon: 'shield' },
            ].map(link => (
              <button
                key={link.step}
                type="button"
                onClick={() => onStep && onStep(link.step)}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4,
                  padding: '12px 16px', border: '1px solid var(--ink-200)', borderRadius: 8,
                  background: '#fff', cursor: 'pointer', textAlign: 'left', width: 200,
                  transition: 'border-color 0.15s',
                }}
                onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--amber-400)'}
                onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--ink-200)'}
              >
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
    </div>
  );
};

window.PortfolioRiskProfile = PortfolioRiskProfile;
