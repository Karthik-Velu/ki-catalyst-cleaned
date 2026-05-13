/* global React, Icon, Tag, Card, Banner, Tile, FilterBar, DATA */
// ============ Tape Summary ============

const TapeSummary = () => {
  const t = DATA.tape;
  const total = t.fields.reduce((a, f) => a + f.total, 0);
  const mapped = t.fields.reduce((a, f) => a + f.mapped, 0);
  const issues = t.fields.reduce((a, f) => a + f.issues, 0);

  return (
    <>
      <FilterBar pageId="lta-tape" />
      <div className="strip">
        <div className="strip__item"><span className="strip__label">Source file</span><span className="strip__value">kwanza_tape_2026-02-28.csv</span></div>
        <span className="strip__op">·</span>
        <div className="strip__item"><span className="strip__label">Rows</span><span className="strip__value strip__value--plain">{t.rows.toLocaleString()}</span></div>
        <span className="strip__op">·</span>
        <div className="strip__item"><span className="strip__label">Coverage</span><span className="strip__value strip__value--plain">{t.coverage.originated} → {t.coverage.latest}</span></div>
        <div className="strip__right"><span className="strip__meta">Ingested 2026-04-12 · 14:21</span></div>
      </div>

      <Banner tone="good" icon="check">
        <strong>Tape validated.</strong> {mapped}/{total} required fields mapped. All {t.rows.toLocaleString()} loans
        have full instalment-level records — ki DPD will be computed from first principles.
      </Banner>

      <div className="tiles">
        <Tile tone="good" label="Field coverage" value={`${mapped}`} sub={`${mapped}/${total} mapped · ${issues} issues`} bar={100 * mapped/total} />
        <Tile tone="good" label="Schedule coverage" value="100" unit="%" sub={`${t.schedule.withFull.toLocaleString()} loans with full schedules`} bar={100} />
        <Tile label="Gross book" value="2.42" unit="B KES" sub="Outstanding principal as of obs date" />
        <Tile label="Date span" value="58" unit="mo" sub={`${t.coverage.originated} → ${t.coverage.latest}`} />
      </div>

      <Card title="Field mapping" sub="Columns grouped by role. Unmapped or flagged fields block downstream analytics.">
        <table className="tbl">
          <thead><tr><th>Group</th><th>Mapped</th><th>Total</th><th>Issues</th><th>Status</th></tr></thead>
          <tbody>
            {t.fields.map(f => (
              <tr key={f.group}>
                <td style={{ fontWeight: 500, color: 'var(--ink-800)' }}>{f.group}</td>
                <td className="mono">{f.mapped}</td>
                <td className="mono">{f.total}</td>
                <td className="mono">{f.issues}</td>
                <td>{f.issues === 0 ? <Tag tone="good">Clean</Tag> : <Tag tone="warn">{f.issues} to review</Tag>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
};

window.TapeSummary = TapeSummary;
