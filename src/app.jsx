/* global React, ReactDOM, Topbar, StepperSidebar, RailSidebar, AnalyticsTabs, Tweaks,
   DpdConfig, DpdDelta, TapeSummary, EclComputation, PartPlaceholder,
   TransitionMatrix, BookSegmentation, VintageCurves, KiScoreML, LgdConfig, PortfolioRiskProfile,
   PoolOptimizer, FilterEngine, DraftPools, PoolWorkbench, PoolModeSelector, PoolReview, Structuring,
   Icon, Tag, DATA */
// ============ App root ============

const VIEW_TITLES = {
  'tape-summary':   { cat: 'Tape ingest',         title: 'Tape Summary',           sub: 'Field mapping, data completeness, and instalment schedule coverage.', story: 'M2-A3' },
  'tape-schedule':  { cat: 'Tape ingest',         title: 'Schedule Coverage',      sub: 'Per-loan instalment schedule completeness and fallback rules.',        story: 'M2-A3.2' },
  'dpd-config':     { cat: 'DPD methodology',     title: 'DPD Configuration',      sub: 'Choose allocation method, anchor rule, and optional modifiers for DPD computation.', story: 'M2-A1' },
  'dpd-delta':      { cat: 'DPD methodology',     title: 'DPD Delta Report',       sub: 'Compare platform-computed DPD against originator-reported DPD. Sign off on methodology.', story: 'M2-A2' },
  'book-seg':       { cat: 'Portfolio analytics', title: 'Book Segmentation',      sub: '9 segmentation cuts locked for Part A analytics — inherited by Transition Matrix, Vintage Curves, and ECL.', story: 'M2-A3p' },
  'risk-profile':   { cat: 'Portfolio analytics', title: 'Portfolio Risk Profile', sub: 'Rank all portfolio dimensions by risk spread. Discover high-signal segmentation axes before configuring TM, Vintage, and LGD.', story: 'M2-A3r' },
  'tm':             { cat: 'Portfolio analytics', title: 'Transition Matrix',      sub: 'Explore DPD bucket transitions, configure definition of default, finalise ECL computation basis, and run Calculate PD.', story: 'M2-A4' },
  'vintage':        { cat: 'Portfolio analytics', title: 'Vintage Curves',         sub: 'Default rate by cohort age (months on book), computed on matured train set.', story: 'M2-A5' },
  'ki-score':       { cat: 'Portfolio analytics', title: 'ki score ML PD',         sub: 'Pre-built ML models applied to the active book for loan-level PD scores.', story: 'M2-A6' },
  'lgd-config':     { cat: 'Portfolio analytics', title: 'LGD Configuration',      sub: 'Recovery curves from write-off data, flat or segmented LGD with analyst overrides.', story: 'M2-A7' },
  'ecl':            { cat: 'ECL computation',     title: 'ECL Computation',        sub: 'Compare ECL across PD methodologies, select final ECL, and produce the Portfolio Note.', story: 'M2-A8' },
  'pool-optimizer':  { cat: 'Pool construction',   title: 'Pool Optimizer',         sub: 'Select an objective function, set constraints, and generate 5 candidate filter sets anchored on distinct schema variables.', story: 'M2-B4' },
  'filter-engine':   { cat: 'Pool construction',   title: 'Filter Engine',          sub: 'Build AND/OR/if-then-else filter rules, inspect pool composition, and review excluded loans. ECL definition locked upstream.', story: 'M2-B1' },
  'draft-pools':     { cat: 'Pool construction',   title: 'Draft Pool Management',  sub: 'Construct multiple named draft pools simultaneously and compare them side-by-side with the full portfolio as the pinned baseline.', story: 'M2-B5' },
  'pool-mode':       { cat: 'Pool construction',   title: 'Pool Mode',              sub: 'Choose how the pool is defined — constructed from scratch, or pre-defined and reviewed for weak loans.', story: 'M2-B0' },
  'pool-review':     { cat: 'Pool construction',   title: 'Pool Review',            sub: 'Pre-defined pool — review health flags, swap out weak loans, and confirm the offered pool before structuring.', story: 'M2-B0r' },
  'pool-workbench':  { cat: 'Pool construction',   title: 'Pool Workbench',         sub: 'Build, optimise and compare draft pools in one workspace. Filter rules, optimiser suggestions and live metrics on a single canvas. ECL definition locked upstream.', story: 'M2-B' },
  'structuring':     { cat: 'Structuring',          title: 'Structuring Workbench',  sub: 'Configure deal type, tranche stack (or term-loan), waterfall mechanics, projected cashflow and scenario economics in a single workspace.', story: 'M2-C' },
};

const App = () => {
  const [part, setPart] = React.useState('A');
  const [step, setStep] = React.useState('book-seg');
  const [filterInitialRules, setFilterInitialRules] = React.useState(null);
  const [poolMode, setPoolMode] = React.useState(null); // 'construct' | 'review' | null
  const [tweaks, setTweaks] = React.useState(() => {
    const fromStorage = (() => { try { const v = localStorage.getItem('kc_sidebar_style'); return v ? { sidebarStyle: v } : null; } catch { return null; } })();
    return { sidebarStyle: 'stepper', density: 'comfortable', accent: 'amber', ...(window.__TWEAKS__ || {}), ...(fromStorage || {}) };
  });
  const [tweaksOpen, setTweaksOpen] = React.useState(false);
  const toggleSidebar = React.useCallback(() => {
    setTweaks(t => {
      const next = t.sidebarStyle === 'stepper' ? 'rail' : 'stepper';
      try { localStorage.setItem('kc_sidebar_style', next); } catch {}
      return { ...t, sidebarStyle: next };
    });
  }, []);

  // Apply accent
  React.useEffect(() => {
    const root = document.documentElement;
    if (tweaks.accent === 'emerald') {
      root.style.setProperty('--amber-500', 'oklch(0.72 0.15 160)');
      root.style.setProperty('--amber-400', 'oklch(0.77 0.14 162)');
      root.style.setProperty('--amber-600', 'oklch(0.62 0.15 158)');
      root.style.setProperty('--amber-700', 'oklch(0.5 0.14 158)');
      root.style.setProperty('--amber-50', 'oklch(0.975 0.025 160)');
      root.style.setProperty('--amber-100', 'oklch(0.95 0.05 160)');
    } else if (tweaks.accent === 'violet') {
      root.style.setProperty('--amber-500', 'oklch(0.7 0.15 295)');
      root.style.setProperty('--amber-400', 'oklch(0.76 0.14 295)');
      root.style.setProperty('--amber-600', 'oklch(0.6 0.15 295)');
      root.style.setProperty('--amber-700', 'oklch(0.48 0.14 295)');
      root.style.setProperty('--amber-50', 'oklch(0.975 0.025 295)');
      root.style.setProperty('--amber-100', 'oklch(0.95 0.05 295)');
    } else {
      // amber defaults
      root.style.removeProperty('--amber-500');
      root.style.removeProperty('--amber-400');
      root.style.removeProperty('--amber-600');
      root.style.removeProperty('--amber-700');
      root.style.removeProperty('--amber-50');
      root.style.removeProperty('--amber-100');
    }
  }, [tweaks.accent]);

  // Density
  React.useEffect(() => {
    const root = document.documentElement;
    if (tweaks.density === 'compact') {
      root.style.setProperty('--topbar-h', '48px');
      document.body.style.fontSize = '13px';
    } else if (tweaks.density === 'spacious') {
      root.style.setProperty('--topbar-h', '60px');
      document.body.style.fontSize = '14.5px';
    } else {
      root.style.setProperty('--topbar-h', '56px');
      document.body.style.fontSize = '14px';
    }
  }, [tweaks.density]);

  // Tweak-mode protocol
  React.useEffect(() => {
    const handler = (e) => {
      if (!e.data) return;
      if (e.data.type === '__activate_edit_mode') setTweaksOpen(true);
      if (e.data.type === '__deactivate_edit_mode') setTweaksOpen(false);
    };
    window.addEventListener('message', handler);
    window.parent.postMessage({ type: '__edit_mode_available' }, '*');
    return () => window.removeEventListener('message', handler);
  }, []);

  const currentStep = (part === 'A' || part === 'B' || part === 'C') ? step : 'part-other';
  const meta = VIEW_TITLES[currentStep] || null;

  const handleApplyToFilter = (candidate, editMode) => {
    setFilterInitialRules(candidate.rules);
    setStep('filter-engine');
  };

  const renderContent = () => {
    if (part === 'A') {
      switch (step) {
        case 'dpd-delta':     return <DpdDelta onStep={setStep} />;
        case 'dpd-config':    return <DpdConfig onStep={setStep} />;
        case 'tape-summary':  return <TapeSummary />;
        case 'tape-schedule': return <TapeSummary />;
        case 'book-seg':      return <BookSegmentation onStep={setStep} />;
        case 'risk-profile':  return <PortfolioRiskProfile onStep={setStep} />;
        case 'tm':            return <TransitionMatrix onStep={setStep} onProceed={() => setStep('vintage')} />;
        case 'vintage':       return <VintageCurves onStep={setStep} />;
        case 'ki-score':      return <KiScoreML />;
        case 'lgd-config':    return <LgdConfig onStep={setStep} />;
        case 'ecl':           return <EclComputation onStep={setStep} />;
        default: return null;
      }
    }
    if (part === 'B') {
      switch (step) {
        case 'pool-mode':      return <PoolModeSelector onContinue={(r) => { setPoolMode(r.mode); setStep(r.mode === 'review' ? 'pool-review' : 'pool-workbench'); }} />;
        case 'pool-review':    return <PoolReview onChangeMode={() => { setPoolMode(null); setStep('pool-mode'); }} onContinue={() => { setPart('C'); setStep('structuring'); }} />;
        case 'pool-optimizer': return <PoolOptimizer onApplyToFilter={handleApplyToFilter} />;
        case 'filter-engine':  return <FilterEngine key={JSON.stringify(filterInitialRules)} initialRules={filterInitialRules} />;
        case 'draft-pools':    return <DraftPools />;
        case 'pool-workbench': return <PoolWorkbench />;
        default: return <PoolModeSelector onContinue={(r) => { setPoolMode(r.mode); setStep(r.mode === 'review' ? 'pool-review' : 'pool-workbench'); }} />;
      }
    }
    if (part === 'C') {
      return <Structuring currency={tweaks.currency || 'KES'} />;
    }
    const p = DATA.parts.find(x => x.id === part);
    return <PartPlaceholder part={part} label={`Part ${part} — ${p.label}`} story={p.idx} />;
  };

  const SidebarComp = tweaks.sidebarStyle === 'rail' ? RailSidebar : StepperSidebar;
  const mainClass =
    tweaks.sidebarStyle === 'hidden' ? 'main main--hidden' :
    tweaks.sidebarStyle === 'rail'   ? 'main main--rail'   : 'main';

  return (
    <div className="app">
      <Topbar deal={DATA.deal} />
      <div className={mainClass}>
        {tweaks.sidebarStyle !== 'hidden' && (
          <SidebarComp
            activePart={part}
            activeStep={step}
            collapsed={tweaks.sidebarStyle === 'rail'}
            onToggleCollapse={toggleSidebar}
            onPart={(p) => { setPart(p); if (p === 'A') setStep('book-seg'); if (p === 'B') setStep('pool-mode'); if (p === 'C') setStep('structuring'); }}
            onStep={setStep}
          />
        )}
        <main className="content">
          <div className="content__header">
            <div className="content__breadcrumb">
              <span>{meta?.cat || `Part ${part}`}</span>
              <span className="sep"><Icon name="chevron-right" size={10} /></span>
              <span className="cur">{meta?.title || DATA.parts.find(x=>x.id===part)?.label}</span>
            </div>
            <div className="content__title">
              <h1 className="content__h1">{meta?.title || DATA.parts.find(x=>x.id===part)?.label || step}</h1>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 12, color: 'var(--ink-500)', fontFamily: 'var(--font-mono)' }}>
                  {DATA.deal.originator} · {DATA.deal.pool.loans.toLocaleString()} loans · KES {DATA.deal.pool.grossBook}
                </span>
              </div>
            </div>
            {meta?.sub && <div className="content__sub" style={{ paddingBottom: 10 }}>{meta.sub}</div>}
            {part === 'A' && <AnalyticsTabs activeStep={step} onStep={setStep} />}
          </div>
          <div className="content__body">
            {renderContent()}
          </div>
        </main>
      </div>
      {tweaksOpen && <Tweaks values={tweaks} onChange={setTweaks} onClose={() => setTweaksOpen(false)} />}
    </div>
  );
};

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
