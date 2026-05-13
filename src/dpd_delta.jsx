/* global React, Icon, Tag, Button, Toggle, Tile, Card, Banner, Note, FilterBar, DATA */
// ============ DPD Delta Report — the centerpiece ============
const { useState: useStateDelta, useRef, useEffect } = React;


const DPD_FILTER_DIMS = {
  'Product Type':    ['Agricultural','MSME','Consumer','Solar / PAYG','Vehicle'],
  'Geography':       ['Nairobi','Central Kenya','Rift Valley','Western Kenya','Coast'],
  'Orig. Tenure':    ['≤ 12 months','13–24 months','25–36 months','37–60 months','> 60 months'],
  'Ticket Size':     ['< KES 50k','KES 50–200k','KES 200–500k','KES 500k–1M','> KES 1M'],
  'Rem. Tenure':     ['< 6 months','6–12 months','12–24 months','> 24 months'],
  'Borrower Seg.':   ['Micro','Small','Medium','Individual','Group / JLG'],
  'Repayment Freq.': ['Weekly','Monthly','Quarterly','Bullet'],
  'Loan Purpose':    ['Working capital','Asset purchase','Input finance','Education','Emergency'],
};
const SEGMENT_DIMS = Object.keys(DPD_FILTER_DIMS);

const DpdMultiSelect = ({ label, options, values, onChange, compact = false }) => {
  const [open, setOpen] = useStateDelta(false);
  const rootRef = useRef(null);
  useEffect(() => {
    const close = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const toggle = (v) => values.includes(v) ? onChange(values.filter(x => x !== v)) : onChange([...values, v]);
  const clear = (e) => { e.stopPropagation(); onChange([]); };
  const remove = (v, e) => { e.stopPropagation(); onChange(values.filter(x => x !== v)); };
  return (
    <div className={`ms ${compact ? 'ms--compact' : ''}`} ref={rootRef}>
      {!compact && <div className="ms__label">{label}</div>}
      <button type="button" className={`ms__trigger ${open ? 'ms__trigger--open' : ''} ${values.length > 0 ? 'ms__trigger--active' : ''}`} onClick={() => setOpen(o => !o)}>
        {values.length === 0 ? (
          <span className="ms__placeholder">All {options.length}</span>
        ) : (
          <div className="ms__chips">
            {values.slice(0, 3).map(v => (
              <span key={v} className="ms__chip">
                {v}
                <span className="ms__chip-x" onClick={(e) => remove(v, e)}>×</span>
              </span>
            ))}
            {values.length > 3 && <span className="ms__more">+{values.length - 3}</span>}
          </div>
        )}
        <Icon name="chevron-down" size={12} className="ms__caret" />
      </button>
      {open && (
        <div className="ms__menu">
          <div className="ms__menu-head">
            <span>{values.length} of {options.length} selected</span>
            {values.length > 0 && <button type="button" className="ms__clear" onClick={clear}>Clear</button>}
          </div>
          {options.map(o => (
            <label key={o} className="ms__opt">
              <input type="checkbox" checked={values.includes(o)} onChange={() => toggle(o)} />
              <span>{o}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
};

const DpdDelta = ({ onStep } = {}) => {
  const d = DATA.dpdDelta;
  const [signoff, setSignoff] = useStateDelta(null);   // 'ki' | 'orig'
  const [rationale, setRationale] = useStateDelta('');
  const [signoffDone, setSignoffDone] = useStateDelta(false);
  const [signoffMeta, setSignoffMeta] = useStateDelta(null);
  const [dispatchSent, setDispatchSent] = useStateDelta(false);
  
  const [activeCell, setActiveCell] = useStateDelta(null); // {i, j}
  const [showLoansSidebar, setShowLoansSidebar] = useStateDelta(false);
  const [filters, setFilters] = useStateDelta(() => Object.fromEntries(SEGMENT_DIMS.map(k => [k, []])));
  const activeFilterCount = Object.values(filters).reduce((a, v) => a + (v.length > 0 ? 1 : 0), 0);

  const [configChanged, setConfigChanged] = useStateDelta(true);

  const rationaleOk = rationale.length >= 20;
  const signoffReady = signoff && rationaleOk && !signoffDone && !configChanged;

  const saveSignoff = () => {
    setSignoffDone(true);
    setSignoffMeta({
      method: signoff === 'ki' ? 'Platform-computed DPD' : 'Originator-reported DPD',
      by: 'karthik.velu', at: '2026-04-14 · 09:42',
    });
  };
  const editSignoff = () => { setSignoffDone(false); setSignoffMeta(null); };

  return (
    <>
      <FilterBar pageId="lta-dpd-delta" />
      {/* Context strip */}
      <div className="strip">
        <div className="strip__item">
          <span className="strip__label">Platform config</span>
          <span className="strip__value">{d.config.alloc} × {d.config.anchor}</span>
        </div>
        <span className="strip__op">vs</span>
        <div className="strip__item">
          <span className="strip__label">Compared against</span>
          <span className="strip__value strip__value--plain">{d.against}</span>
        </div>
        <span className="strip__op">·</span>
        <div className="strip__item">
          <span className="strip__label">Pool</span>
          <span className="strip__value strip__value--plain">{d.pool}</span>
        </div>
        <div className="strip__right">
          <span className="strip__meta">Δ computed {d.computedAt}</span>
          
        </div>
      </div>

      {configChanged && (
        <div style={{ marginBottom: 16 }}>
          <Banner tone="warn" icon="alert">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
              <span><strong>DPD configuration has changed.</strong> Recompute required before sign-off.</span>
              <Button variant="outline" onClick={() => setConfigChanged(false)}>Recompute DPD</Button>
            </div>
          </Banner>
        </div>
      )}

      {/* Filters */}
      <div className="tm-filters" style={{ margin: '16px 0' }}>
        <div className="tm-filters__head-static">
          <div>
            <span className="tm-filters__title">Segmentation filters</span>
            <span className="tm-filters__hint">{SEGMENT_DIMS.length} dimensions · multi-select · {activeFilterCount} active</span>
          </div>
          {activeFilterCount > 0 && (
            <button type="button" className="tm-linkbtn" onClick={() => setFilters(Object.fromEntries(SEGMENT_DIMS.map(k => [k, []])))}>Clear all filters</button>
          )}
        </div>
        <div className="tm-filters__grid">
          {Object.entries(DPD_FILTER_DIMS)
            .map(([label, opts]) => (
            <DpdMultiSelect key={label} label={label} options={opts} values={filters[label] || []} onChange={(vals) => setFilters(f => ({ ...f, [label]: vals }))} />
          ))}
        </div>
      </div>



      {/* KPI tiles */}
      <div className="tiles">
        <Tile tone="good" label="Aligned loans" value={String(d.aligned.pct)} unit="%" sub={`${d.aligned.count.toLocaleString()} loans · same bucket & day-count`} bar={d.aligned.pct} />
        <Tile tone="bad"  label="Platform more conservative" value={String(d.conservative.pct)} unit="%" sub={`${d.conservative.count.toLocaleString()} loans · Platform DPD higher`} bar={d.conservative.pct} />
        <Tile tone="warn" label="Platform more lenient"      value={String(d.lenient.pct)} unit="%" sub={`${d.lenient.count.toLocaleString()} loans · Platform DPD lower`} bar={d.lenient.pct} />
        <Tile               label="Mean abs. divergence" value={String(d.meanAbs)} unit="d" sub={`${d.fallback} fallback loans excluded`} bar={40} />
      </div>

      {d.withinBucket && (
        <Card
          title="Within-bucket day divergence"
          sub="Loans where Platform and originator agree on the DPD bucket but not on day-count (hidden if you only look at bucket-shift counts — e.g. 1 DPD vs 25 DPD both in 1–30d)."
          actions={<Tag tone="amber">{d.withinBucket.count.toLocaleString()} loans · {d.withinBucket.pctOfPool}% of pool</Tag>}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 16, alignItems: 'start' }}>
            <div>
              <div className="tm-muted" style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>Affected accounts</div>
              <div style={{ fontSize: 22, fontWeight: 800, fontFamily: 'var(--font-mono)', color: 'var(--ink-900)' }}>{d.withinBucket.count.toLocaleString()}</div>
              <div className="tm-muted" style={{ fontSize: 12, marginTop: 4 }}>{d.withinBucket.pctOfPool}% of pool with no bucket shift</div>
            </div>
            <div>
              <div className="tm-muted" style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>Mean |Δ days| (within bucket)</div>
              <div style={{ fontSize: 22, fontWeight: 800, fontFamily: 'var(--font-mono)', color: 'var(--warn-700)' }}>{d.withinBucket.meanAbsDayDelta}d</div>
              <div className="tm-muted" style={{ fontSize: 12, marginTop: 4 }}>Material even when migration matrix diagonal hides the story</div>
            </div>
          </div>
        </Card>
      )}

      {/* Bucket shift breakdown */}
      <Card
        title="Bucket-shift distribution"
        sub="How many buckets did Platform DPD move vs originator-reported, per loan. Combine with “within-bucket” above for full divergence coverage."
        actions={<Tag tone="neutral">{d.poolLoanCount.toLocaleString()} loans</Tag>}
      >
        <div className="bucket-chips">
          {d.buckets.map(b => (
            <div key={b.shift} className={`bucket-chip bucket-chip--${b.tone}`}>
              <div className="bucket-chip__value">{b.count.toLocaleString()}</div>
              <div className="bucket-chip__label">{b.shift}</div>
              <div className="bucket-chip__pct">{b.pct}%</div>
            </div>
          ))}
        </div>

        <div className="section-title">
          Bucket migration matrix (Originator → Platform)
          <span className="hint">Click any cell to drill into the loans inside it</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 16, alignItems: 'start' }}>
          <div style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', textAlign: 'center', padding: '40px 0', color: 'var(--ink-500)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Originator bucket →
          </div>
          <div>
            <div className="matrix__axis-label" style={{ textAlign: 'right', paddingRight: 8 }}>Platform bucket →</div>
            <div className="matrix">
              <div className="matrix__row">
                <div className="matrix__head matrix__head--row"></div>
                {d.matrix.labels.map((l, i) => (
                  <div key={i} className="matrix__head">{l}{d.matrix.sub[i] && <small>{d.matrix.sub[i]}</small>}</div>
                ))}
              </div>
              {d.matrix.rows.map((row, i) => (
                <div className="matrix__row" key={i}>
                  <div className="matrix__head matrix__head--row">{d.matrix.labels[i]}</div>
                  {row.map((cell, j) => {
                    const kClass = cell.k === 'diag' ? 'matrix__cell--diag' :
                                   cell.k === 'worse' ? 'matrix__cell--worse' : 'matrix__cell--better';
                    const hot = cell.hot ? ' matrix__cell--hot' : '';
                    const active = activeCell && activeCell.i === i && activeCell.j === j ? ' matrix__cell--active' : '';
                    return (
                      <div
                        key={j}
                        className={`matrix__cell ${kClass}${hot}${active}`}
                        onClick={() => setActiveCell({ i, j, ...cell })}
                        title={`${d.matrix.labels[i]} → ${d.matrix.labels[j]}: ${cell.c} loans (${cell.p}%)`}
                      >
                        <div className="matrix__count">{cell.c}</div>
                        <div className="matrix__pct">{cell.p}%</div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="matrix-legend">
              <span><i style={{ background: 'var(--good-50)', border: '1px solid color-mix(in oklch, var(--good-500), white 70%)' }}/>Aligned (diagonal)</span>
              <span><i style={{ background: 'var(--bad-50)', border: '1px solid color-mix(in oklch, var(--bad-500), white 75%)' }}/>Platform more conservative</span>
              <span><i style={{ background: 'var(--info-50)', border: '1px solid color-mix(in oklch, var(--info-500), white 75%)' }}/>Platform more lenient</span>
              <span><i style={{ background: '#fff', boxShadow: 'inset 0 0 0 2px var(--warn-500)' }}/>Cell &gt; 5% of pool (flagged)</span>
            </div>
          </div>
        </div>

        {activeCell && (
          <Note>
            <strong>{d.matrix.labels[activeCell.i]} → {d.matrix.labels[activeCell.j]}:</strong>{' '}
            {activeCell.c} loans ({activeCell.p}% of pool).{' '}
            <a onClick={() => setShowLoansSidebar(true)} style={{ color: 'var(--info-700)', textDecoration: 'underline', cursor: 'pointer' }}>Open loan list →</a>
          </Note>
        )}
      </Card>

      

      {/* Originator dispatch */}
      <div className="dispatch">
        <div className="dispatch__title">
          <Icon name="send" size={14} /> Publish delta report to originator
          <Tag tone="neutral">Optional</Tag>
        </div>
        <div className="dispatch__desc">
          Publish a structured divergence summary to the originator for explanation or confirmation.
          Includes pool-level stats, migration table, and flagged patterns. The originator can respond
          via a comment on the shared view.
        </div>
        <div className="dispatch__opts">
          <label className="dispatch__opt"><input type="checkbox" defaultChecked />Pool-level summary</label>
          <label className="dispatch__opt"><input type="checkbox" defaultChecked />Migration matrix</label>
          
          <label className="dispatch__opt"><input type="checkbox" />Loan-level list (|BΔ| ≥ 2, {d.buckets[0].count.toLocaleString()} loans)</label>
        </div>
        <div className="dispatch__footer">
          {!dispatchSent ? (
            <>
              <Button variant="amber" icon="send" onClick={() => setDispatchSent(true)}>Publish to originator</Button>
              
            </>
          ) : (
            <Tag tone="good">
              <Icon name="check" size={12} />
              <span style={{ marginLeft: 4 }}>Published · 2026-04-14 09:42 · awaiting response</span>
            </Tag>
          )}
        </div>
      </div>

      {/* Sign-off */}
      <div className={`signoff ${signoffDone ? 'signoff--done' : ''}`}>
        <div className="signoff__title">
          <Icon name={signoffDone ? 'check' : 'file'} size={16} />
          Methodology sign-off
          <span className="signoff__req">Required before ECL computation</span>
        </div>

        {!signoffDone ? (
          <>
            <div className="signoff__options">
              <div className={`signoff__opt ${signoff === 'ki' ? 'signoff__opt--sel' : ''}`} onClick={() => setSignoff('ki')}>
                <div className="signoff__opt-title">
                  <span className="radio" style={signoff === 'ki' ? { borderColor: 'var(--ink-900)' } : {}}>
                    {signoff === 'ki' && <span style={{ position: 'absolute', inset: 3, borderRadius: '50%', background: 'var(--ink-900)' }}/>}
                  </span>
                  Use Platform-computed DPD
                </div>
                <div className="signoff__opt-desc">
                  Apply the active ki configuration (None × Earliest Overdue) as the deal's DPD methodology.
                  Platform DPD values flow into ECL computation.
                </div>
              </div>
              <div className={`signoff__opt ${signoff === 'orig' ? 'signoff__opt--sel' : ''}`} onClick={() => setSignoff('orig')}>
                <div className="signoff__opt-title">
                  <span className="radio" style={signoff === 'orig' ? { borderColor: 'var(--ink-900)' } : {}}>
                    {signoff === 'orig' && <span style={{ position: 'absolute', inset: 3, borderRadius: '50%', background: 'var(--ink-900)' }}/>}
                  </span>
                  Use originator-reported DPD
                </div>
                <div className="signoff__opt-desc">
                  Pass through the raw originator DPD field without Platform derivation. Originator's methodology
                  governs for this deal version.
                </div>
              </div>
            </div>

            <label className="tweaks__label" style={{ marginTop: 0 }}>
              Rationale <span style={{ color: 'var(--ink-400)', fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>(required — min. 20 characters)</span>
            </label>
            <textarea
              className="textarea"
              placeholder="Explain why you are selecting this methodology…"
              value={rationale}
              onChange={e => setRationale(e.target.value)}
            />
            <div className={`char-count ${rationaleOk ? 'char-count--ok' : ''}`}>
              {rationale.length} / 20 min
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 14 }}>
              <Button variant="primary" disabled={!signoffReady} onClick={saveSignoff}>Save sign-off</Button>
              <span style={{ fontSize: 12, color: signoffReady ? 'var(--good-700)' : 'var(--ink-400)' }}>
                {signoffReady ? 'Ready to sign off' : 'Select methodology + enter rationale to enable'}
              </span>
            </div>
          </>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 4 }}>
            <Tag tone="good"><Icon name="check" size={12} /> <span style={{ marginLeft: 4 }}>{signoffMeta.method}</span></Tag>
            <span style={{ fontSize: 13, color: 'var(--ink-600)' }}>Signed by <strong>{signoffMeta.by}</strong> · {signoffMeta.at}</span>
            <Button variant="ghost" size="sm" style={{ marginLeft: 'auto' }} onClick={editSignoff}>Edit</Button>
          </div>
        )}
      </div>

      {window.AnalyticsFooterNav && (
        <window.AnalyticsFooterNav
          currentId="dpd-delta"
          finalised={signoffDone}
          onStep={onStep}
          finalisedHint="✓ Sign-off complete · ready to proceed"
          draftHint="Complete sign-off to proceed"
        />
      )}

      {/* Sidebar for Loan List */}
      {showLoansSidebar && activeCell && (
        <>
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)', zIndex: 999 }} onClick={() => setShowLoansSidebar(false)} />
          <div style={{ position: 'fixed', top: 0, right: 0, bottom: 0, width: 420, background: '#fff', zIndex: 1000, boxShadow: '-4px 0 24px rgba(0,0,0,0.1)', padding: 24, overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Loans in {d.matrix.labels[activeCell.i]} → {d.matrix.labels[activeCell.j]}</h3>
              <button onClick={() => setShowLoansSidebar(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-500)' }}><Icon name="x" size={20} /></button>
            </div>
            <p className="tm-muted" style={{ marginBottom: 16 }}>Showing {activeCell.c} loans ({activeCell.p}% of pool) from the loan tape.</p>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {Array.from({ length: Math.min(activeCell.c, 10) }).map((_, idx) => (
                <div key={idx} style={{ padding: 12, border: '1px solid var(--ink-200)', borderRadius: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <strong style={{ fontSize: 13, color: 'var(--ink-900)' }}>Loan #{String(10045 + Math.floor(Math.random()*1000) + idx).padStart(6, '0')}</strong>
                    <Tag tone={activeCell.k === 'worse' ? 'bad' : activeCell.k === 'better' ? 'info' : 'good'}>
                      Δ {Math.abs(activeCell.i - activeCell.j)} bucket{Math.abs(activeCell.i - activeCell.j) !== 1 ? 's' : ''}
                    </Tag>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-600)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 12px' }}>
                    <span><strong>Orig. DPD:</strong> {d.matrix.labels[activeCell.i]}</span>
                    <span><strong>Platform DPD:</strong> {d.matrix.labels[activeCell.j]}</span>
                    <span><strong>Principal:</strong> KES {(24000 + idx * 1500).toLocaleString()}</span>
                    <span><strong>Status:</strong> Active</span>
                  </div>
                </div>
              ))}
              {activeCell.c > 10 && (
                <div style={{ textAlign: 'center', padding: 12, color: 'var(--ink-500)', fontSize: 12, fontWeight: 600 }}>
                  + {activeCell.c - 10} more loans
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
};

window.DpdDelta = DpdDelta;
