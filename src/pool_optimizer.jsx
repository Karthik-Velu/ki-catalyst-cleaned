/* global React, Button, Icon, Tag, Card, Banner, FilterBar, DATA */
// ============ M2-B4 Pool Optimizer ============
const { useState, useRef } = React;

const OBJECTIVES = [
  { id: 'min_ecl',     label: 'Minimise ECL rate',        desc: 'Favour lowest credit-loss pool' },
  { id: 'max_size',    label: 'Maximise pool size',        desc: 'Include as many loans as possible' },
  { id: 'max_yield',   label: 'Maximise WA interest rate', desc: 'Prioritise higher-yield loans' },
  { id: 'balanced',    label: 'Balanced (ECL + size)',     desc: 'Weighted trade-off across ECL and size' },
  { id: 'min_par90',   label: 'Minimise PAR90',            desc: 'Exclude deeply delinquent exposure' },
];

const METRICS = [
  { key: 'loans',             label: 'Loans',       fmt: v => v.toLocaleString() },
  { key: 'outstanding',       label: 'Outstanding', fmt: v => `${v.toLocaleString()}M` },
  { key: 'par30',             label: 'PAR30',       fmt: v => `${v}%`, dir: 'lower' },
  { key: 'par90',             label: 'PAR90',       fmt: v => `${v}%`, dir: 'lower' },
  { key: 'waInterestRate',    label: 'WA Int Rate', fmt: v => `${v}%`, dir: 'higher' },
  { key: 'eclRate',           label: 'ECL Rate',    fmt: v => `${v}%`, dir: 'lower' },
];

const deltaClass = (key, poolVal, baseVal) => {
  const field = METRICS.find(m => m.key === key);
  if (!field || !field.dir) return '';
  const better = field.dir === 'lower' ? poolVal < baseVal : poolVal > baseVal;
  return better ? 'good' : poolVal === baseVal ? '' : 'bad';
};

const fmtDelta = (key, poolVal, baseVal) => {
  const diff = poolVal - baseVal;
  if (diff === 0) return '—';
  const field = METRICS.find(m => m.key === key);
  const unit = (key === 'outstanding') ? 'M' : (key === 'loans' ? '' : '%');
  const sign = diff > 0 ? '+' : '';
  return `${sign}${diff.toLocaleString(undefined, { maximumFractionDigits: 1 })}${unit}`;
};

const PoolOptimizerStrip = ({ portfolio }) => (
  <div className="pool-strip">
    <div className="pool-strip__col pool-strip__col--baseline">
      <div className="pool-strip__col-label">Full Portfolio</div>
      <div className="pool-strip__metrics">
        {METRICS.map(m => (
          <div key={m.key} className="pool-strip__metric">
            <div className="pool-strip__metric-label">{m.label}</div>
            <div className="pool-strip__metric-value">{m.fmt(portfolio[m.key])}</div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

const ScorePill = ({ label, value }) => {
  const cls = value >= 85 ? 'score-pill--high' : value >= 65 ? 'score-pill--mid' : 'score-pill--low';
  return (
    <div className={`score-pill ${cls}`}>
      <div className="score-pill__label">{label}</div>
      <div className="score-pill__value">{value}</div>
    </div>
  );
};

const CandidateCard = ({ cand, portfolio, onApply, onCompareToggle, compareChecked }) => {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className={`candidate-card ${compareChecked ? 'candidate-card--selected' : ''}`}>
      <div className="candidate-card__header">
        <span className="candidate-card__rank">#{cand.rank}</span>
        <span className="candidate-card__title">{cand.label}</span>
        <span className="candidate-card__anchor">anchor: {cand.anchorLabel}</span>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--ink-500)', cursor: 'pointer', marginLeft: 8 }}>
          <input type="checkbox" checked={compareChecked} onChange={e => onCompareToggle(cand.id, e.target.checked)} />
          Compare
        </label>
        <button
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-400)', padding: '2px 4px' }}
          onClick={() => setExpanded(x => !x)}
        >
          <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={14} />
        </button>
      </div>
      <div className="candidate-card__body">
        <div className="candidate-card__filter-summary">{cand.filterSummary}</div>
        <table className="cand-compare-table">
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>Metric</th>
              <th>Full Portfolio</th>
              <th>This Pool</th>
              <th>Δ</th>
            </tr>
          </thead>
          <tbody>
            {METRICS.map(m => {
              const dc = deltaClass(m.key, cand.pool[m.key], portfolio[m.key]);
              return (
                <tr key={m.key}>
                  <td>{m.label}</td>
                  <td>{m.fmt(portfolio[m.key])}</td>
                  <td className={dc}>{m.fmt(cand.pool[m.key])}</td>
                  <td className={dc}>{fmtDelta(m.key, cand.pool[m.key], portfolio[m.key])}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="candidate-card__scores">
          <ScorePill label="ECL Score"   value={cand.scores.ecl} />
          <ScorePill label="Size Score"  value={cand.scores.size} />
          <ScorePill label="Yield Score" value={cand.scores.yieldScore} />
        </div>
      </div>
      <div className="candidate-card__actions">
        <Button variant="primary" size="sm" icon="check" onClick={() => onApply(cand)}>Apply to Filter Engine</Button>
        <Button variant="outline" size="sm" icon="filter" onClick={() => onApply(cand, true)}>Edit in Filter Engine</Button>
      </div>
    </div>
  );
};

const CompareView = ({ candidates, portfolio, onClose }) => {
  const cols = [{ label: 'Full Portfolio', data: portfolio, pinned: true }, ...candidates.map(c => ({ label: c.label, data: c.pool }))];
  const rows = [
    ...METRICS.map(m => ({ label: m.label, render: d => m.fmt(d[m.key]) })),
    { label: 'Objective score', render: (d, i) => i === 0 ? '—' : candidates[i - 1].scores.ecl },
  ];
  return (
    <div className="compare-view">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid var(--ink-200)' }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-700)' }}>
          <Icon name="compare" size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
          Side-by-side comparison — {candidates.length} selected + Full Portfolio
        </span>
        <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-400)' }} onClick={onClose}>
          <Icon name="x" size={16} />
        </button>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="compare-table">
          <thead>
            <tr>
              <th>Metric</th>
              {cols.map((c, i) => <th key={i} className={c.pinned ? 'pinned' : ''}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr key={ri}>
                <td>{row.label}</td>
                {cols.map((c, ci) => (
                  <td key={ci} className={c.pinned ? 'pinned' : ''}>
                    {row.render(c.data, ci)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const PoolOptimizer = ({ onApplyToFilter }) => {
  const portfolio = DATA.partB.portfolio;
  const allCandidates = DATA.partB.optimizerCandidates;

  const [objective, setObjective] = useState('min_ecl');
  const [constraints, setConstraints] = useState({ maxEclRate: 5, minLoans: 500, minWaIntRate: 15 });
  const [running, setRunning] = useState(false);
  const [hasRun, setHasRun] = useState(false);
  const [compareIds, setCompareIds] = useState([]);
  const [showCompare, setShowCompare] = useState(false);
  const timerRef = useRef(null);

  const handleRun = () => {
    setRunning(true);
    setHasRun(false);
    timerRef.current = setTimeout(() => {
      setRunning(false);
      setHasRun(true);
    }, 2000);
  };

  const handleCompareToggle = (id, checked) => {
    setCompareIds(prev => checked ? [...prev, id] : prev.filter(x => x !== id));
  };

  const selectedCandidates = allCandidates.filter(c => compareIds.includes(c.id));

  return (
    <div className="optimizer">
      <FilterBar pageId="pool-optimizer" />
      <PoolOptimizerStrip portfolio={portfolio} />

      <div className="optimizer-config">
        <div className="obj-selector">
          <div className="obj-selector__title">Objective function</div>
          {OBJECTIVES.map(o => (
            <label key={o.id} className={`obj-option ${objective === o.id ? 'obj-option--selected' : ''}`}>
              <input type="radio" name="objective" value={o.id} checked={objective === o.id} onChange={() => setObjective(o.id)} />
              <div>
                <div className="obj-option__label">{o.label}</div>
                <div className="obj-option__desc">{o.desc}</div>
              </div>
            </label>
          ))}
        </div>

        <div className="constraints-panel">
          <div className="constraints-panel__title">Constraints</div>
          <div className="constraint-row">
            <label>Max ECL rate</label>
            <input type="number" min="0" max="20" step="0.1"
              value={constraints.maxEclRate}
              onChange={e => setConstraints(c => ({ ...c, maxEclRate: +e.target.value }))}
            />
            <span className="constraint-row__unit">%</span>
          </div>
          <div className="constraint-row">
            <label>Min pool size</label>
            <input type="number" min="100" max="1847" step="50"
              value={constraints.minLoans}
              onChange={e => setConstraints(c => ({ ...c, minLoans: +e.target.value }))}
            />
            <span className="constraint-row__unit">loans</span>
          </div>
          <div className="constraint-row">
            <label>Min WA int rate</label>
            <input type="number" min="5" max="40" step="0.5"
              value={constraints.minWaIntRate}
              onChange={e => setConstraints(c => ({ ...c, minWaIntRate: +e.target.value }))}
            />
            <span className="constraint-row__unit">%</span>
          </div>
          <div style={{ marginTop: 14, padding: '8px 10px', background: 'var(--ink-50)', borderRadius: 6, fontSize: 11, color: 'var(--ink-400)' }}>
            <Icon name="info" size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />
            5 candidates will be generated, each anchored on a different canonical schema variable.
          </div>
        </div>
      </div>

      <div className="optimizer-run-bar">
        <span className="optimizer-run-bar__info">
          {hasRun
            ? `5 candidates generated for objective: ${OBJECTIVES.find(o => o.id === objective)?.label}`
            : 'Configure objective and constraints, then run to generate candidates.'}
        </span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {compareIds.length >= 2 && (
            <Button variant="outline" size="sm" icon="compare" onClick={() => setShowCompare(x => !x)}>
              {showCompare ? 'Hide compare' : `Compare ${compareIds.length} selected`}
            </Button>
          )}
          <Button variant="primary" size="sm" icon="play" onClick={handleRun} disabled={running}>
            {running ? <><span className="spinner" style={{ width: 13, height: 13, borderWidth: 2 }} /> Running…</> : 'Run Optimizer'}
          </Button>
        </div>
      </div>

      {showCompare && compareIds.length >= 2 && (
        <CompareView
          candidates={selectedCandidates}
          portfolio={portfolio}
          onClose={() => setShowCompare(false)}
        />
      )}

      {hasRun && (
        <div className="candidates-grid">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-600)' }}>
              5 candidates · ranked by objective score
            </span>
            <span style={{ fontSize: 11, color: 'var(--ink-400)' }}>
              Check candidates to compare side-by-side
            </span>
          </div>
          {allCandidates.map(cand => (
            <CandidateCard
              key={cand.id}
              cand={cand}
              portfolio={portfolio}
              compareChecked={compareIds.includes(cand.id)}
              onCompareToggle={handleCompareToggle}
              onApply={(c, editMode) => onApplyToFilter && onApplyToFilter(c, editMode)}
            />
          ))}
        </div>
      )}

      {!hasRun && (
        <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--ink-300)' }}>
          <Icon name="play" size={32} style={{ display: 'block', margin: '0 auto 10px' }} />
          <div style={{ fontSize: 13 }}>Run the optimizer to generate candidate filter sets</div>
        </div>
      )}
    </div>
  );
};

window.PoolOptimizer = PoolOptimizer;
