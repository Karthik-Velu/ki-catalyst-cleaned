/* global React, Icon, Tag, Button, Toggle, Card, Note, FilterBar */
// ============ DPD Configuration ============

const DpdConfig = ({ onStep } = {}) => {
  const [alloc, setAlloc] = React.useState('none');
  const [anchor, setAnchor] = React.useState('earliest');
  const [dmOn, setDmOn] = React.useState(false);
  const [dmMode, setDmMode] = React.useState('kes');
  const [dmVal, setDmVal] = React.useState(500);
  const [gpOn, setGpOn] = React.useState(false);
  const [gpVal, setGpVal] = React.useState(7);
  const [minPayOn, setMinPayOn] = React.useState(false);
  const [minPayMode, setMinPayMode] = React.useState('any');
  const [minPayVal, setMinPayVal] = React.useState(10);
  const [examplesOpen, setExamplesOpen] = React.useState(false);

  const allocLabel = { none: 'None (raw)', fifo: 'FIFO', lifo: 'LIFO' }[alloc];
  const anchorLabel = { earliest: 'Earliest Overdue', latest: 'Date of Last Payment Received' }[anchor];
  const dmLabel = !dmOn ? 'Off' : (dmMode === 'kes' ? `KES ${Number(dmVal).toLocaleString()}` : `${dmVal}% shortfall`);
  const gpLabel = gpOn ? `${gpVal} days` : '0 days';

  const examples = [
    ['None',  'Earliest Overdue', 'I1 (1 Jan)',            '90 days', 'bad'],
    ['None',  'Date of Last Payment Received',    'I1 only (I2 partial)',  '90 days', 'bad'],
    ['FIFO',  'Earliest Overdue', 'I2 (1 Feb)',            '59 days', 'warn'],
    ['FIFO',  'Date of Last Payment Received',    'None (all cleared)',    '0 days',  'info'],
    ['LIFO',  'Earliest Overdue', 'I1 (1 Jan)',            '90 days', 'bad'],
    ['LIFO',  'Date of Last Payment Received',    'I1 (paid = 0)',         '90 days', 'bad'],
  ];

  return (
    <>
      <FilterBar pageId="lta-dpd-config" />
      <div className="strip">
        <div className="strip__item"><span className="strip__label">Allocation</span><span className="strip__value">{allocLabel}</span></div>
        <span className="strip__op">×</span>
        <div className="strip__item"><span className="strip__label">Anchor rule</span><span className="strip__value">{anchorLabel}</span></div>
        <span className="strip__op">+</span>
        <div className="strip__item"><span className="strip__label">De-minimis</span><span className="strip__value strip__value--plain">{dmLabel}</span></div>
        <span className="strip__op">+</span>
        <div className="strip__item"><span className="strip__label">Grace period</span><span className="strip__value strip__value--plain">{gpLabel}</span></div>
        <div className="strip__right"><span className="strip__meta"><Icon name="settings" size={11} style={{ verticalAlign: 'middle', marginRight: 6 }}/>Config unlocked · v3 Draft</span></div>
      </div>

      <Card title="Demand schedule status" sub="How DPD is derived for each loan based on available data.">
        <div style={{ display: 'flex', gap: 12, marginTop: 4 }}>
          <div style={{ flex: 1, padding: '12px 16px', borderRadius: 8, background: 'var(--good-50, #f0fdf4)', border: '1px solid var(--good-200, #bbf7d0)' }} title="Demand file present.">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontSize: 20, fontWeight: 600, color: 'var(--good-700, #15803d)', lineHeight: 1 }}>1,200</div>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--good-700, #15803d)', marginTop: 4 }}>Fully computed</div>
              </div>
              <Tag tone="good">✓</Tag>
            </div>
          </div>
          <div style={{ flex: 1, padding: '12px 16px', borderRadius: 8, background: 'var(--amber-50, #fffbeb)', border: '1px solid var(--amber-200, #fde68a)' }} title="No separate demand file, but key fields present: Platform infers the demand schedule from first_payment_date, installment_amount, payment_frequency, and loan_tenure, then recomputes DPD from first principles.">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontSize: 20, fontWeight: 600, color: 'var(--amber-700, #b45309)', lineHeight: 1 }}>347</div>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--amber-700, #b45309)', marginTop: 4 }}>Reconstructed schedule</div>
              </div>
              <Tag tone="warn">!</Tag>
            </div>
          </div>
          <div style={{ flex: 1, padding: '12px 16px', borderRadius: 8, background: 'var(--bad-50, #fef2f2)', border: '1px solid var(--bad-200, #fecaca)' }} title="No demand data, no inferrable schedule: DPD is taken verbatim from the loan tape's existing DPD column. No recomputation is performed.">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontSize: 20, fontWeight: 600, color: 'var(--bad-700, #b91c1c)', lineHeight: 1 }}>300</div>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--bad-700, #b91c1c)', marginTop: 4 }}>Fallback verbatim</div>
              </div>
              <Tag tone="bad">!</Tag>
            </div>
          </div>
        </div>
      </Card>

      <Card title="DPD Configuration" sub="Select one option per dimension · Modifiers optional.">
        <div className="config-grid">
          <div className="config-dim">
            <div className="config-dim__head"><span className="config-dim__num">DIM 1</span><span className="config-dim__title">Allocation method</span></div>
            {[
              { v: 'none', n: 'None (raw tape)', d: 'Outstanding as recorded by originator. No reallocation.' },
              { v: 'fifo', n: 'FIFO', d: 'Re-allocate payments to oldest instalments first.' },
              { v: 'lifo', n: 'LIFO', d: 'Re-allocate payments to most recent instalments first.' },
            ].map(o => (
              <div key={o.v} className={`radio-card ${alloc === o.v ? 'radio-card--sel' : ''}`} onClick={() => setAlloc(o.v)}>
                <div className="radio-card__head"><span className="radio" /><span className="radio-card__name">{o.n}</span></div>
                <div className="radio-card__desc">{o.d}</div>
              </div>
            ))}
          </div>
          <div className="config-dim">
            <div className="config-dim__head"><span className="config-dim__num">DIM 2</span><span className="config-dim__title">Anchor rule</span></div>
            {[
              { v: 'earliest', n: 'Earliest Overdue', tag: ['bad', 'Conservative'], d: 'DPD = obs_date − min{ due_k | outstanding_k > 0 }.' },
              {
                v: 'latest',
                n: 'Date of Last Payment Received',
                tag: ['good', 'Lenient'],
                d: 'DPD from the last qualifying payment received before the analysis cut-off.',
                dTip: 'If that payment was a prepayment and later scheduled instalments are still overdue, the anchor reverts to the due date of the first overdue instalment — not the prepayment date.',
              },
            ].map(o => (
              <div key={o.v} className={`radio-card ${anchor === o.v ? 'radio-card--sel' : ''}`} onClick={() => setAnchor(o.v)}>
                <div className="radio-card__head">
                  <span className="radio" />
                  <span className="radio-card__name" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {o.n} <Tag tone={o.tag[0]}>{o.tag[1]}</Tag>
                  </span>
                </div>
                <div className="radio-card__desc" style={{ display: 'flex', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
                  <span>{o.d}</span>
                  {o.dTip && (
                    <span title={o.dTip} aria-label={o.dTip} style={{ cursor: 'help', color: 'var(--ink-400)', flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>
                      <Icon name="info" size={14} />
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="section-title">Optional modifiers</div>
        <div className="mod-grid">
          {anchor === 'earliest' ? (
            <div className={`mod ${dmOn ? 'mod--on' : ''}`}>
              <div className="mod__head">
                <span className="mod__name">Shortfall Tolerance</span>
                <Toggle on={dmOn} onChange={setDmOn} />
              </div>
              <div className="mod__body">
                <div className="seg">
                  <button className={`seg__btn ${dmMode === 'kes' ? 'seg__btn--active' : ''}`} onClick={() => { setDmMode('kes'); setDmVal(500); }}>KES amount</button>
                  <button className={`seg__btn ${dmMode === 'pct' ? 'seg__btn--active' : ''}`} onClick={() => { setDmMode('pct'); setDmVal(20); }}>% shortfall</button>
                </div>
                <div className="mod__row">
                  <input className="input mod__input" type="number" value={dmVal} min={0} onChange={e => setDmVal(e.target.value)} />
                  <span className="mod__unit">{dmMode === 'kes' ? 'KES' : '%'}</span>
                </div>
                <div className="mod__desc">
                  {dmMode === 'kes'
                    ? 'Instalments with outstanding ≤ threshold treated as fully paid before Anchor Rule.'
                    : 'Instalment treated as paid if amount_paid ≥ scheduled × (1 − shortfall%).'}
                </div>
              </div>
            </div>
          ) : (
            <div className={`mod ${minPayOn ? 'mod--on' : ''}`}>
              <div className="mod__head">
                <span className="mod__name">Minimum Payment Amount</span>
                <Toggle on={minPayOn} onChange={setMinPayOn} />
              </div>
              <div className="mod__body">
                <div className="seg">
                  <button className={`seg__btn ${minPayMode === 'any' ? 'seg__btn--active' : ''}`} onClick={() => setMinPayMode('any')}>Any (&gt;0)</button>
                  <button className={`seg__btn ${minPayMode === 'pct' ? 'seg__btn--active' : ''}`} onClick={() => { setMinPayMode('pct'); setMinPayVal(10); }}>% of due</button>
                  <button className={`seg__btn ${minPayMode === 'kes' ? 'seg__btn--active' : ''}`} onClick={() => { setMinPayMode('kes'); setMinPayVal(100); }}>Fixed (KES)</button>
                </div>
                {minPayMode !== 'any' && (
                  <div className="mod__row" style={{ marginTop: 12 }}>
                    <input className="input mod__input" type="number" value={minPayVal} min={0} onChange={e => setMinPayVal(e.target.value)} />
                    <span className="mod__unit">{minPayMode === 'kes' ? 'KES' : '%'}</span>
                  </div>
                )}
                <div className="mod__desc" style={{ marginTop: 12 }}>
                  {minPayMode === 'any' ? 'A payment of any amount (>0) resets the DPD.' : minPayMode === 'kes' ? 'A payment must be at least this fixed amount to reset DPD.' : 'A payment must be at least this percentage of the scheduled due amount to reset DPD.'}
                </div>
              </div>
            </div>
          )}

          <div className={`mod ${gpOn ? 'mod--on' : ''}`}>
            <div className="mod__head">
              <span className="mod__name">Grace period</span>
              <Toggle on={gpOn} onChange={setGpOn} />
            </div>
            <div className="mod__body">
              <div className="mod__row">
                <input className="input mod__input" type="number" value={gpVal} min={0} onChange={e => setGpVal(e.target.value)} />
                <span className="mod__unit">days</span>
              </div>
              <div className="mod__desc">
                DPD = max(0, obs_date − (anchor_due + grace)). Supports 60–90+ days for bullet structures.
              </div>
            </div>
          </div>
        </div>

        <Note>
          <strong>Lender-reported DPD</strong> is not a config option at deal setup. After the delta report is
          generated, a side-by-side comparison toggle becomes available.
        </Note>

        <div className={`disclosure ${examplesOpen ? 'disclosure--open' : ''}`}>
          <button className="disclosure__trigger" onClick={() => setExamplesOpen(o => !o)}>
            <span className="disclosure__icon">?</span>
            <div style={{ flex: 1 }}>
              <div className="disclosure__text">How does each configuration combination compute DPD?</div>
              <div className="disclosure__hint">6 combinations · 3 modifier examples · Reference loan</div>
            </div>
            <Icon name="chevron-down" size={14} className="disclosure__chev" />
          </button>
          <div className="disclosure__body">
            <div style={{ background: 'var(--ink-50)', padding: '10px 14px', borderRadius: 6, fontSize: 12, color: 'var(--ink-600)', marginBottom: 14 }}>
              Reference loan: obs date 1 Apr 2024 · I1: due 1 Jan, paid KES 0 · I2: due 1 Feb, paid KES 9,700 · I3: due 1 Mar, fully paid. Modifiers off.
            </div>
            <table className="tbl">
              <thead><tr><th>Allocation</th><th>Anchor</th><th>Anchor instalment</th><th>DPD</th></tr></thead>
              <tbody>
                {examples.map((r, i) => (
                  <tr key={i}>
                    <td className="mono">{r[0]}</td>
                    <td>{r[1]}</td>
                    <td>{r[2]}</td>
                    <td><Tag tone={r[4]}>{r[3]}</Tag></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      <div className="action-bar">
        <Button variant="primary" iconRight="chevron-right" onClick={() => onStep && onStep('dpd-delta')}>Save config & view delta report</Button>
        <Button variant="outline">Run DPD preview</Button>
        <Button variant="ghost">Reset</Button>
        <span className="action-bar__note">Config unlocked · v3 Draft</span>
      </div>
    </>
  );
};

window.DpdConfig = DpdConfig;
