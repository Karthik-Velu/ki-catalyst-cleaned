/* global React, Card, Banner, Button, Tag, Icon, FilterBar, DATA */
// ============ Book Segmentation (M2-A3p) ============
// Addresses review comments (Karthik):
// · 3 populations — Development (matured) / OOT-eligible / OOT-not-eligible
// · Early closure + Written-off default to "OOT — not eligible" (not Matured)
// · EC-4 (Quasi-mature) + EC-5 (Near-mature) merged into one edge case with two configs
// · NEW EC — Grace-extended maturity (tail collection beyond last due date)
// · NEW section — Vintage collection curves by tenure cohort (12/24/36m)

const { useState, useMemo, useRef, useEffect } = React;

// ---------------- multi-select chip dropdown ----------------
const MultiSelect = ({ label, options, values, onChange, compact = false, searchable = false }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef(null);
  
  useEffect(() => {
    const close = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const toggle = (v) => {
    if (values.includes(v)) onChange(values.filter(x => x !== v));
    else onChange([...values, v]);
  };
  const clear = (e) => { e.stopPropagation(); onChange([]); };
  const remove = (v, e) => { e.stopPropagation(); onChange(values.filter(x => x !== v)); };
  
  const filteredOptions = searchable && query ? options.filter(o => o.toLowerCase().includes(query.toLowerCase())) : options;

  return (
    <div className={`ms ${compact ? 'ms--compact' : ''}`} ref={rootRef} style={{ width: '100%' }}>
      {!compact && <div className="ms__label">{label}</div>}
      <button type="button" className={`ms__trigger ${open ? 'ms__trigger--open' : ''} ${values.length > 0 ? 'ms__trigger--active' : ''}`} onClick={() => setOpen(o => !o)}>
        {values.length === 0 ? (
          <span className="ms__placeholder">Select {compact ? '...' : ''}</span>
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
          <div className="ms__menu-head" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
            {searchable && (
               <input type="text" placeholder="Search options..." value={query} onChange={e => setQuery(e.target.value)} onClick={e => e.stopPropagation()} style={{ width: '100%', padding: '4px 6px', fontSize: 12, border: '1px solid var(--ink-200)', borderRadius: 4 }} />
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--ink-500)', lineHeight: '14px' }}>
              <span>{values.length} of {options.length} selected</span>
              {values.length > 0 && <button type="button" className="ms__clear" onClick={clear}>Clear</button>}
            </div>
          </div>
          <div style={{ maxHeight: 200, overflowY: 'auto' }}>
            {filteredOptions.map(o => (
              <label key={o} className="ms__opt">
                <input type="checkbox" checked={values.includes(o)} onChange={() => toggle(o)} />
                <span>{o}</span>
              </label>
            ))}
            {filteredOptions.length === 0 && <div style={{ padding: '12px 8px', fontSize: 12, color: 'var(--ink-400)', textAlign: 'center' }}>No matches found</div>}
          </div>
        </div>
      )}
    </div>
  );
};


const POP_OPTS = [
  { id: 'dev',    label: 'Development set',         sub: 'Matured — used for training', tone: 'dev' },
  { id: 'oot_y',  label: 'OOT — eligible',          sub: 'Can be securitised',          tone: 'oot-y' },
  { id: 'oot_n',  label: 'OOT — not eligible',      sub: 'Cannot be securitised',       tone: 'oot-n' },
];

const BookSegmentation = ({ onStep } = {}) => {
  const [cutoff, setCutoff] = useState('2026-01-31');
  const [ec, setEc] = useState({
    ec1: 'oot_n',                      // Early closure — NEW default
    ec2: 'oot_n',                      // Written-off   — NEW default
    ec3: 'restructured',               // Restructured — use restructured date
    // Merged quasi-mature
    quasiPctOn: false, quasiPct: 80,
    quasiDaysOn: false, quasiDays: 700,
    // NEW: grace-extended maturity (inverse of quasi)
    graceOn: false, graceUnit: 'days', graceVal: 90,
  });
  const [trainPct, setTrainPct] = useState(80);
  const [confirmed, setConfirmed] = useState(false);
  const [curveMode, setCurveMode] = useState('tenure'); // 'tenure' | 'cohort'
  const [curveTenure, setCurveTenure] = useState('all');
  const [curveCohorts, setCurveCohorts] = useState([]);

  // Derived populations (EC-4 quasi-mature vs EC-5 grace-extended are mutually exclusive)
  const pops = useMemo(() => {
    // Starting counts from a nominal tape of 20,610 loans:
    //   clean matured = 6,840 ; early-closure = 1,120 ; written-off = 280
    //   active (not-yet-matured) = 12,180 ; unclassifiable = 190
    const counts = { dev: 6840, oot_y: 0, oot_n: 0 };

    counts.oot_n += 1120; // early closure (fixed)
    counts.oot_n += 280; // written-off (fixed)

    let promoted = 0;
    let gracePromoted = 0;
    const useGrace = ec.graceOn && ec.graceVal > 0;

    if (useGrace) {
      const days = ec.graceUnit === 'months' ? ec.graceVal * 30 : ec.graceVal;
      gracePromoted = Math.min(800, Math.round(days * 1.5));
      counts.dev += gracePromoted;
    } else {
      if (ec.quasiPctOn && ec.quasiPct > 0 && ec.quasiPct < 100)
        promoted += Math.round((100 - ec.quasiPct) * 40);
      if (ec.quasiDaysOn && ec.quasiDays > 0)
        promoted += Math.min(600, Math.round(ec.quasiDays / 5));
      promoted = Math.min(promoted, 2400);
      counts.dev += promoted;
    }

    const activeRemaining = 12180 - promoted - gracePromoted;
    counts.oot_y += Math.max(0, activeRemaining);

    counts.oot_n += 190;

    const ec4PctLeakOverlap = (ec.quasiPctOn || ec.quasiDaysOn) && !useGrace ? promoted : 0;
    const ec4PctDataLeakPct = ec4PctLeakOverlap > 0 && counts.dev > 0
      ? (ec4PctLeakOverlap / counts.dev) * 100
      : 0;

    return {
      ...counts,
      promoted,
      gracePromoted,
      useGrace,
      ec4PctLeakOverlap,
      ec4PctDataLeakPct,
    };
  }, [ec]);

  const total = 20610;
  const pctOfTape = (n) => (total > 0 ? ((n / total) * 100).toFixed(1) : '0.0');
  const trainCount = Math.round(pops.dev * trainPct / 100);
  const testCount = pops.dev - trainCount;
  const testWarn = testCount < 30;
  const activeNotPromoted = Math.max(0, 12180 - pops.promoted - pops.gracePromoted);

  const setEcVal = (k, v) => setEc(s => {
    const next = { ...s, [k]: v };
    if (k === 'graceOn' && v) {
      next.quasiPctOn = false;
      next.quasiDaysOn = false;
    }
    if ((k === 'quasiPctOn' || k === 'quasiDaysOn') && v) {
      next.graceOn = false;
    }
    return next;
  });

  return (
    <div className="bseg">
      <FilterBar pageId="lta-book-seg" />
      {/* Strip */}
      <div className="bseg__strip">
        <div className="bseg__strip-item">
          <div className="bseg__strip-lbl">Status</div>
          <div className={`bseg__strip-val ${confirmed ? 'bseg__strip-val--good' : 'bseg__strip-val--warn'}`}>
            {confirmed ? '✓ Confirmed' : '⚙ Pending confirmation'}
          </div>
        </div>
        <span className="bseg__strip-sep">·</span>
        <div className="bseg__strip-item"><div className="bseg__strip-lbl">Cut-off date</div><div className="bseg__strip-val">{new Date(cutoff).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</div></div>
        <span className="bseg__strip-sep">·</span>
        <div className="bseg__strip-item"><div className="bseg__strip-lbl">Dev set</div><div className="bseg__strip-val">{pops.dev.toLocaleString()} <span className="bseg__strip-pct">{pctOfTape(pops.dev)}%</span></div></div>
        <span className="bseg__strip-sep">·</span>
        <div className="bseg__strip-item"><div className="bseg__strip-lbl">OOT eligible</div><div className="bseg__strip-val">{pops.oot_y.toLocaleString()} <span className="bseg__strip-pct">{pctOfTape(pops.oot_y)}%</span></div></div>
        <span className="bseg__strip-sep">·</span>
        <div className="bseg__strip-item"><div className="bseg__strip-lbl">Train / Test</div><div className="bseg__strip-val">{trainPct} / {100 - trainPct}</div></div>
      </div>

      {/* Cut-off date card */}
      <Card
        title="Analysis cut-off date"
        sub="Maturity assessed as of this date. Defaults to tape cut-off. Changing this resets all segmentation results."
      >
        <div className="bseg__cutoff">
          <input
            type="date"
            className="bseg__date"
            value={cutoff}
            onChange={e => setCutoff(e.target.value)}
          />
          <Tag tone="good"><Icon name="lock" size={10} style={{ marginRight: 4 }} />Locks when ECL is triggered</Tag>
        </div>
      </Card>

      {/* Summary tiles — 4 populations */}
      <div className="bseg__section-label">Population summary</div>
      <div className="bseg__summary bseg__summary--3">
        <PopTile tone="neutral" n={total}        lbl="Total in tape"           sub="Before classification" pct={`${pctOfTape(total)}% of portfolio`} />
        <PopTile tone="dev"     n={pops.dev}     lbl="Development set"         sub="Matured · training" pct={`${pctOfTape(pops.dev)}% of tape`} />
        <PopTile tone="oot-y"   n={pops.oot_y}   lbl="OOT — eligible"          sub="Securitisable active book" pct={`${pctOfTape(pops.oot_y)}% of tape`} />
        <PopTile tone="oot-n"   n={pops.oot_n}   lbl="OOT — not eligible"      sub="Early closure, written-off, no tenure" pct={`${pctOfTape(pops.oot_n)}% of tape`} />
      </div>
      {(ec.quasiPctOn || ec.quasiDaysOn) && (
        <div className="bseg__ec4-leak">
          <div className="bseg__section-label" style={{ marginBottom: 8 }}>EC-4 data-leak indicator (quasi-mature)</div>
          <div className="bseg__ec4-leak-grid">
            <div className="bseg__ec4-leak-card">
              <div className="bseg__ec4-leak-lbl">Overlap count</div>
              <div className="bseg__ec4-leak-val">{pops.ec4PctLeakOverlap.toLocaleString()}</div>
              <div className="bseg__ec4-leak-sub">Loans in both Development set and OOT — eligible (dual-classified)</div>
            </div>
            <div className="bseg__ec4-leak-card">
              <div className="bseg__ec4-leak-lbl">Data-leak %</div>
              <div className="bseg__ec4-leak-val">{pops.ec4PctDataLeakPct.toFixed(2)}%</div>
              <div className="bseg__ec4-leak-sub">Overlap as a share of Development set total</div>
            </div>
          </div>
        </div>
      )}

      {/* Vintage collection curves — NEW */}
      <div className="bseg__section-label" style={{ marginTop: 6 }}>Vintage collection curves</div>
      <Card
        title="Cumulative collection % by MOB"
        sub="Use to calibrate the quasi-mature and grace-extended thresholds below. Split by tenure cohort or origination cohort to see how subpopulations perform."
        actions={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: 440, alignItems: 'flex-end' }}>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', width: '100%' }}>
              <div className="bseg__curve-toggle" style={{ whiteSpace: 'nowrap' }}>
                {['tenure', 'cohort'].map(mode => (
                  <button
                    key={mode}
                    className={`bseg__curve-btn ${curveMode === mode ? 'bseg__curve-btn--on' : ''}`}
                    onClick={() => {
                      setCurveMode(mode);
                      if (mode === 'cohort') {
                        if (curveTenure === 'all') setCurveTenure('12m');
                        if (curveCohorts.length === 0) setCurveCohorts(['2022-Q1', '2022-Q2', '2022-Q3']);
                      }
                    }}
                    type="button"
                  >
                    {mode === 'tenure' ? 'By Tenure' : 'By Orig. Cohort'}
                  </button>
                ))}
              </div>
              
              <div className="bseg__curve-toggle" style={{ marginLeft: 'auto' }}>
                {(curveMode === 'tenure' ? ['all', '12m', '24m', '36m'] : ['12m', '24m', '36m']).map(t => (
                  <button key={t}
                    className={`bseg__curve-btn ${curveTenure === t ? 'bseg__curve-btn--on' : ''}`}
                    onClick={() => setCurveTenure(t)}
                    type="button">
                    {t === 'all' ? 'All' : t}
                  </button>
                ))}
              </div>
            </div>
            
            {curveMode === 'cohort' && (
              <div style={{ width: '100%' }}>
                <MultiSelect
                  options={COHORT_OPTS}
                  values={curveCohorts}
                  onChange={setCurveCohorts}
                  searchable
                  compact
                  label="Select Cohorts:"
                />
              </div>
            )}
          </div>
        }
      >
        <BookSegVintageCurves mode={curveMode} tenure={curveTenure} selectedCohorts={curveCohorts} />
      </Card>

      {/* Two-column: EC config + population breakdown & split */}
      <div className="bseg__two-col">
        <div>
          <div className="bseg__section-label">Edge case configuration</div>
          <p className="bseg__hint">
            Route each edge case to one of three populations. Conservative defaults —
            early-closure and written-off loans are <strong>OOT — not eligible</strong> by
            default and must be explicitly moved to the development set.
          </p>

          <EcRow id="EC-1" name="Early closure" tag="Fully repaid early"
                 desc="Loan fully repaid before scheduled end date."
                 def="Fixed: OOT — not eligible">
            <div style={{ padding: '6px 12px', background: 'var(--ink-50)', borderRadius: 6, fontSize: 13, color: 'var(--ink-700)', fontWeight: 500 }}>
              OOT — not eligible
            </div>
          </EcRow>

          <EcRow id="EC-2" name="Written-off" tag="Credit event"
                 desc="Credit event concluded before schedule. Usually a realised loss."
                 def="Fixed: OOT — not eligible">
            <div style={{ padding: '6px 12px', background: 'var(--ink-50)', borderRadius: 6, fontSize: 13, color: 'var(--ink-700)', fontWeight: 500 }}>
              OOT — not eligible
            </div>
          </EcRow>

          <EcRow id="EC-3" name="Restructured loan" tag="Extended tenure"
                 desc="Tenure was extended — which end-date defines maturity?"
                 def="Default: Restructured date">
            <div className="bseg__toggle-wrap" onClick={() => setEcVal('ec3', ec.ec3 === 'restructured' ? 'original' : 'restructured')} role="button" tabIndex={0}>
              <span className={`bseg__toggle-track ${ec.ec3 === 'restructured' ? 'bseg__toggle-track--on' : ''}`}>
                <span className="bseg__toggle-thumb" />
              </span>
              <span className={`bseg__toggle-lbl ${ec.ec3 === 'restructured' ? 'bseg__toggle-lbl--on' : ''}`}>
                {ec.ec3 === 'restructured' ? 'Restructured' : 'Original'}
              </span>
            </div>
          </EcRow>

          {/* MERGED EC-4 + EC-5 */}
          <EcRow id="EC-4" name="Quasi-mature" tag="Promote active → dev"
                 desc="Treat active loans as matured once they are close enough to maturity. Two configs below are OR'd. Cannot be used together with grace-extended maturity (EC-5)."
                 def="Default: Off">
            <div className="bseg__ec-ctrl bseg__ec-ctrl--wide">
              <label className="bseg__cb-line">
                <input type="checkbox" checked={ec.quasiPctOn} disabled={ec.graceOn} onChange={e => setEcVal('quasiPctOn', e.target.checked)} />
                <span className="bseg__cb-lbl">% of tenure elapsed ≥</span>
                <input className="bseg__num" type="number" min={50} max={99}
                       disabled={!ec.quasiPctOn || ec.graceOn} value={ec.quasiPct}
                       onChange={e => setEcVal('quasiPct', Number(e.target.value) || 0)} />
                <span className="bseg__unit">%</span>
              </label>
              <label className="bseg__cb-line">
                <input type="checkbox" checked={ec.quasiDaysOn} disabled={ec.graceOn} onChange={e => setEcVal('quasiDaysOn', e.target.checked)} />
                <span className="bseg__cb-lbl">Days since origination ≥</span>
                <input className="bseg__num" type="number" min={30}
                       disabled={!ec.quasiDaysOn || ec.graceOn} value={ec.quasiDays}
                       onChange={e => setEcVal('quasiDays', Number(e.target.value) || 0)} />
                <span className="bseg__unit">days</span>
              </label>
              <div className="bseg__ec-micro">
                Both conditions are OR'd. Loans meeting either are dual-classified into the development set.
              </div>
            </div>
          </EcRow>

          {/* NEW: grace-extended maturity */}
          <EcRow id="EC-5" name="Grace-extended maturity" tag="Tail collection"
                 desc="Only treat a loan as matured if the cut-off is at least X past the last due date — captures late tail collections. Mutually exclusive with quasi-mature (EC-4)."
                 def="Default: Off">
            <div className="bseg__ec-ctrl bseg__ec-ctrl--wide">
              <label className="bseg__cb-line">
                <input type="checkbox" checked={ec.graceOn} disabled={ec.quasiPctOn || ec.quasiDaysOn} onChange={e => setEcVal('graceOn', e.target.checked)} />
                <span className="bseg__cb-lbl">Wait at least</span>
                <input className="bseg__num" type="number" min={1}
                       disabled={!ec.graceOn} value={ec.graceVal}
                       onChange={e => setEcVal('graceVal', Number(e.target.value) || 0)} />
                <select className="bseg__unit-sel" disabled={!ec.graceOn}
                        value={ec.graceUnit}
                        onChange={e => setEcVal('graceUnit', e.target.value)}>
                  <option value="days">days</option>
                  <option value="months">months</option>
                </select>
                <span className="bseg__cb-lbl">past last due date</span>
              </label>
              <div className="bseg__ec-micro">
              </div>
            </div>
          </EcRow>


        </div>

        <div>
          <div className="bseg__section-label">Population routing</div>
          <Card flush>
            <table className="bseg__routing">
              <thead>
                <tr><th>Source</th><th>Dev</th><th>OOT eligible</th><th>OOT not-eligible</th></tr>
              </thead>
              <tbody>
                <tr><td>Clean matured</td><td className="on">6,840<span className="bseg__routing-pct">{pctOfTape(6840)}% of tape</span></td><td>—</td><td>—</td></tr>
                <tr><td>Early closure (EC-1)</td><td>—</td><td>—</td><td className="on">1,120<span className="bseg__routing-pct">{pctOfTape(1120)}% of tape</span></td></tr>
                <tr><td>Written-off (EC-2)</td><td>—</td><td>—</td><td className="on">280<span className="bseg__routing-pct">{pctOfTape(280)}% of tape</span></td></tr>
                <tr><td>Active &amp; not promoted</td><td>—</td><td className="on">{activeNotPromoted.toLocaleString()}<span className="bseg__routing-pct">{pctOfTape(activeNotPromoted)}% of tape</span></td><td>—</td></tr>
                <tr><td>Quasi-mature promoted (EC-4)</td><td className={pops.promoted > 0 ? 'on' : ''}>{pops.promoted > 0 ? <>{pops.promoted.toLocaleString()}<span className="bseg__routing-pct">{pctOfTape(pops.promoted)}% of tape</span></> : '—'}</td><td className={pops.promoted > 0 ? 'on' : ''}>{pops.promoted > 0 ? <>{pops.promoted.toLocaleString()}<span className="bseg__routing-pct">{pctOfTape(pops.promoted)}% of tape · dual</span></> : '—'}</td><td>—</td></tr>
                <tr><td>Grace-extended (EC-5)</td><td className={pops.gracePromoted > 0 ? 'on' : ''}>{pops.gracePromoted > 0 ? <>{pops.gracePromoted.toLocaleString()}<span className="bseg__routing-pct">{pctOfTape(pops.gracePromoted)}% of tape</span></> : '—'}</td><td className={pops.gracePromoted > 0 ? 'on' : ''}>{pops.gracePromoted > 0 ? <>{pops.gracePromoted.toLocaleString()}<span className="bseg__routing-pct">{pctOfTape(pops.gracePromoted)}% of tape · dual</span></> : '—'}</td><td>—</td></tr>
                <tr><td>No tenure data</td><td>—</td><td>—</td><td className="on">190<span className="bseg__routing-pct">{pctOfTape(190)}% of tape</span></td></tr>
              </tbody>
            </table>
          </Card>



          <div className="bseg__section-label" style={{ marginTop: 18 }}>Train / test split — Development set</div>
          <Card flush>
            <div style={{ padding: 14 }}>
              <div className="bseg__split-note">Applies to: Transition Matrix · Vintage Curves · ECL Computation</div>
              <div className="bseg__slider-row">
                <span className="bseg__slider-lbl" title="The train set is used to fit ECL model parameters (transition rates, vintage curves). The test set is a held-out sample of matured loans with known outcomes — used to validate how accurately the model would have predicted those outcomes. A higher train % gives more data to fit the model; a lower % gives a larger validation sample. The default 80/20 split is appropriate for most portfolio sizes." style={{ cursor: 'help', display: 'flex', alignItems: 'center', gap: 4, textDecoration: 'underline', textDecorationStyle: 'dotted' }}>Train % <Icon name="info" size={12} /></span>
                <input type="range" min={50} max={95} value={trainPct}
                       className="bseg__slider"
                       onChange={e => setTrainPct(Number(e.target.value))} />
                <span className="bseg__slider-val">{trainPct}%</span>
              </div>
              <div className="bseg__split-boxes">
                <div className="bseg__split bseg__split--train">
                  <div className="bseg__split-num">{trainCount.toLocaleString()}</div>
                  <div className="bseg__split-cap">Train · {trainPct}% split · {pops.dev > 0 ? ((trainCount / pops.dev) * 100).toFixed(1) : '0'}% of development set</div>
                </div>
                <div className="bseg__split bseg__split--test">
                  <div className="bseg__split-num">{testCount.toLocaleString()}</div>
                  <div className="bseg__split-cap">Test · {100 - trainPct}% split · {pops.dev > 0 ? ((testCount / pops.dev) * 100).toFixed(1) : '0'}% of development set</div>
                </div>
              </div>
              <div className="bseg__seed"><Icon name="lock" size={10} style={{ marginRight: 4 }} />Fixed random seed per deal version — splits are reproducible on re-run</div>
              
            </div>
          </Card>
        </div>
      </div>

      {/* Action bar */}
      <div className="bseg__actionbar">
        <div className="bseg__actionbar-note" style={{ color: confirmed ? 'var(--good-700)' : 'var(--ink-400)' }}>
          {confirmed ? '✓ Segmentation confirmed · Transition Matrix, Vintage Curves, ECL unlocked' : 'Review edge cases and train/test split before confirming'}
        </div>
        <Button variant={confirmed ? 'outline' : 'primary'} onClick={() => setConfirmed(c => !c)}>
          {confirmed ? '↺ Re-open for edits' : '✓ Confirm segmentation'}
        </Button>
      </div>

      {window.AnalyticsFooterNav && (
        <window.AnalyticsFooterNav
          currentId="book-seg"
          finalised={confirmed}
          onStep={onStep}
          finalisedHint="✓ Segmentation confirmed · downstream unlocked"
          draftHint="Confirm segmentation to proceed"
        />
      )}
    </div>
  );
};

// ---------- sub-pieces ----------

const PopTile = ({ tone, n, lbl, sub, pct }) => (
  <div className={`bseg__tile bseg__tile--${tone}`}>
    <div className="bseg__tile-val">{n.toLocaleString()}{pct && <span className="bseg__tile-pct">{pct}</span>}</div>
    <div className="bseg__tile-lbl">{lbl}</div>
    <div className="bseg__tile-sub">{sub}</div>
  </div>
);

const PopSelect = ({ value, onChange }) => (
  <div className="bseg__popselect">
    {POP_OPTS.map(o => (
      <button
        key={o.id}
        className={`bseg__popopt bseg__popopt--${o.tone} ${value === o.id ? 'bseg__popopt--on' : ''}`}
        onClick={() => onChange(o.id)}
        type="button"
        title={o.sub}>
        {o.label}
      </button>
    ))}
  </div>
);



const EcRow = ({ id, name, tag, desc, def, children }) => (
  <div className="bseg__ec-row">
    <span className="bseg__ec-id">{id}</span>
    <div className="bseg__ec-body">
      <div className="bseg__ec-name">{name} <Tag tone="outline" className="bseg__ec-tag">{tag}</Tag></div>
      <div className="bseg__ec-desc">{desc}</div>
      <div className="bseg__ec-def">{def}</div>
    </div>
    <div className="bseg__ec-ctrl-wrap">
      {children}
    </div>
  </div>
);

// ---------- Vintage collection curves (SVG) ----------
// Tenure cohorts: 12m, 24m, 36m — different shapes.
// x: MOB (0..tenure), y: cumulative collection %
const CURVE_DATA = {
  '12m': genCurve(12, 1.05),   // fast, reaches ~100% quickly
  '24m': genCurve(24, 1.0),
  '36m': genCurve(36, 0.96),   // slower tail, doesn't quite reach 100
};

const COHORT_OPTS = ['2021-Q1', '2021-Q2', '2021-Q3', '2021-Q4', '2022-Q1', '2022-Q2', '2022-Q3', '2022-Q4', '2023-Q1', '2023-Q2', '2023-Q3', '2023-Q4'];

const getCohortData = (cid, t) => {
  const hash = cid.charCodeAt(cid.length - 1) + cid.charCodeAt(cid.length - 2); 
  const asymptote = 0.92 + (hash % 10) * 0.01;
  return genCurve(t, asymptote);
};

function genCurve(tenure, asymptote) {
  const pts = [];
  for (let m = 0; m <= tenure + 6; m++) {
    // S-curve rising to `asymptote * 100`
    const x = m / tenure;
    const y = asymptote * (1 - Math.exp(-2.2 * x)) * 100;
    pts.push({ mob: m, cum: Math.min(100, y) });
  }
  return pts;
}

const colorSequence = [
  'var(--info-600, #3b82f6)',
  'var(--amber-600)',
  'var(--good-600, #059669)',
  'var(--ink-900)',
  '#ec4899',
  '#8b5cf6',
  '#f97316'
];

const BookSegVintageCurves = ({ mode, tenure, selectedCohorts }) => {
  const W = 720, H = 220, PAD = { l: 40, r: 16, t: 10, b: 28 };
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;

  let cohorts = [];
  if (mode === 'tenure') {
    cohorts = tenure === 'all'
      ? [{ id: '12m', color: 'var(--info-600, #3b82f6)' },
         { id: '24m', color: 'var(--amber-600)' },
         { id: '36m', color: 'var(--good-600, #059669)' }]
      : [{ id: tenure, color: 'var(--ink-900)' }];
  } else {
    cohorts = selectedCohorts.map((c, i) => ({
      id: c,
      color: colorSequence[i % colorSequence.length]
    }));
  }

  if (cohorts.length === 0) {
    return <div style={{ height: H, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-400)' }}>Select at least one cohort to view curves</div>;
  }

  // x-axis range: widest cohort visible + grace
  let maxMob = 36;
  if (mode === 'tenure') {
    maxMob = Math.max(...cohorts.map(c => CURVE_DATA[c.id].at(-1).mob));
  } else {
    maxMob = parseInt(tenure, 10) + 6; // Include grace tail
  }
  
  const xToPx = (mob) => PAD.l + (mob / maxMob) * plotW;
  const yToPx = (cum) => PAD.t + plotH - (cum / 100) * plotH;

  // build paths
  const paths = cohorts.map(c => {
    const data = mode === 'tenure' ? CURVE_DATA[c.id] : getCohortData(c.id, parseInt(tenure, 10));
    const d = data.map((p, i) => `${i === 0 ? 'M' : 'L'}${xToPx(p.mob).toFixed(1)},${yToPx(p.cum).toFixed(1)}`).join(' ');
    return { ...c, d, pts: data };
  });

  // y grid
  const yTicks = [0, 25, 50, 75, 100];
  // x ticks every 6m
  const xTicks = [];
  for (let m = 0; m <= maxMob; m += 6) xTicks.push(m);

  return (
    <div className="bseg__curve">
      <svg viewBox={`0 0 ${W} ${H}`} className="bseg__curve-svg" role="img" aria-label="Vintage collection curves">
        {/* grid */}
        {yTicks.map(t => (
          <g key={`y${t}`}>
            <line x1={PAD.l} x2={W - PAD.r} y1={yToPx(t)} y2={yToPx(t)} stroke="var(--ink-150)" strokeDasharray={t === 0 ? '' : '2 3'} />
            <text x={PAD.l - 6} y={yToPx(t) + 3} textAnchor="end" fontSize="9" fill="var(--ink-500)">{t}%</text>
          </g>
        ))}
        {xTicks.map(m => (
          <g key={`x${m}`}>
            <line x1={xToPx(m)} x2={xToPx(m)} y1={PAD.t + plotH} y2={PAD.t + plotH + 3} stroke="var(--ink-300)" />
            <text x={xToPx(m)} y={H - 10} textAnchor="middle" fontSize="9" fill="var(--ink-500)">{m}</text>
          </g>
        ))}
        {/* axis labels */}
        <text x={W / 2} y={H - 1} textAnchor="middle" fontSize="9" fill="var(--ink-500)">MOB (months on book)</text>
        <text x={10} y={PAD.t + plotH / 2} textAnchor="middle" fontSize="9" fill="var(--ink-500)"
              transform={`rotate(-90 10 ${PAD.t + plotH / 2})`}>Cumulative collection %</text>
        {/* curves */}
        {paths.map(p => (
          <path key={p.id} d={p.d} fill="none" stroke={p.color} strokeWidth="2" />
        ))}
        {/* end-point dots + labels */}
        {paths.map(p => {
          const last = p.pts.at(-1);
          return (
            <g key={`dot-${p.id}`}>
              <circle cx={xToPx(last.mob)} cy={yToPx(last.cum)} r="3" fill={p.color} />
              <text x={xToPx(last.mob) - 6} y={yToPx(last.cum) - 6} fontSize="10" fill={p.color} fontWeight="700" textAnchor="end">
                {p.id} · {last.cum.toFixed(0)}%
              </text>
            </g>
          );
        })}
      </svg>
      {(mode === 'tenure' && tenure === 'all') && (
        <div className="bseg__curve-legend">
          {cohorts.map(c => (
            <span key={c.id} className="bseg__curve-lgnd-item">
              <i style={{ background: c.color }} /> {c.id} tenure
            </span>
          ))}
          <span className="bseg__curve-hint">Tail flattens after ~90% — good spot for grace-extended threshold.</span>
        </div>
      )}
      {(mode === 'cohort') && (
        <div className="bseg__curve-legend">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', alignItems: 'center' }}>
            {cohorts.map(c => (
              <span key={c.id} className="bseg__curve-lgnd-item">
                <i style={{ background: c.color }} /> {c.id} ({tenure})
              </span>
            ))}
          </div>
          <span className="bseg__curve-hint" style={{ width: '100%', marginTop: 6, display: 'block' }}>Tail flattens after ~90% — good spot for grace-extended threshold.</span>
        </div>
      )}
    </div>
  );
};

Object.assign(window, { BookSegmentation });
