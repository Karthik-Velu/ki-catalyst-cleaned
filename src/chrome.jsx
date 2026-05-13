/* global React, Icon, Tag, DATA */
// ============ App chrome: topbar, sidebar (stepper + icon rail) ============

const Topbar = ({ deal }) => (
  <header className="topbar">
    <div className="topbar__logo" aria-label="ki catalyst">
      <svg className="topbar__logo-svg" viewBox="0 0 311 80" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true">
        <path d="M0 33.4877L34.7483 16.4542V30.081L0 47.1145V33.4877Z" fill="#0F547E"/>
        <path d="M0 47.4552L34.7483 64.4887V50.8619L0 33.8284V47.4552Z" fill="#28B2B6"/>
        <path d="M79.4627 31.5409L66.8663 44.7768L79.7185 63.0001H69.2961L60.9837 50.9791L57.4669 54.6877V63.0001H48.9627V16.7065H57.4669V43.2422L68.3369 31.5409H79.4627ZM89.3477 63.0001H80.8435V31.5409H89.3477V63.0001ZM79.8204 21.2464C79.8204 18.3051 82.1862 15.9392 85.0636 15.9392C88.0049 15.9392 90.3068 18.3051 90.3068 21.2464C90.3068 24.0598 88.0049 26.4256 85.0636 26.4256C82.1862 26.4256 79.8204 24.0598 79.8204 21.2464Z" fill="#0F547E"/>
        <path d="M120.708 38.4466C116.36 38.4466 112.716 41.5797 112.716 47.2705C112.716 52.9613 116.424 56.1584 120.772 56.1584C125.12 56.1584 127.294 53.281 127.998 50.8512L135.479 53.3449C134.072 58.5881 129.149 63.9592 120.772 63.9592C111.501 63.9592 104.212 56.9257 104.212 47.2705C104.212 37.5514 111.373 30.5818 120.517 30.5818C129.085 30.5818 133.944 35.8889 135.287 41.1961L127.678 43.7537C126.911 41.1321 124.929 38.4466 120.708 38.4466ZM135.853 54.4319C135.853 48.8051 140.009 45.672 145.252 44.9047L152.989 43.7537C154.78 43.498 155.355 42.6028 155.355 41.5158C155.355 39.2778 153.629 37.4235 150.048 37.4235C146.339 37.4235 144.293 39.7894 144.038 42.5388L136.492 40.9403C137.004 36.0168 141.544 30.5818 149.984 30.5818C159.959 30.5818 163.668 36.2087 163.668 42.5388V58.0127C163.668 59.6751 163.859 61.9131 164.051 63.0001H156.25C156.059 62.1689 155.931 60.4424 155.931 59.2275C154.332 61.7213 151.327 63.8953 146.659 63.8953C139.945 63.8953 135.853 59.3554 135.853 54.4319ZM148.449 57.5651C152.03 57.5651 155.355 55.8387 155.355 50.2758V48.869L148.258 49.956C146.084 50.2758 144.357 51.4906 144.357 53.9204C144.357 55.7747 145.7 57.5651 148.449 57.5651ZM178.702 22.1415V31.5409H185.032V39.086H178.702V52.2579C178.702 55.0074 179.981 55.9026 182.411 55.9026C183.434 55.9026 184.585 55.7747 185.032 55.6468V62.6804C184.265 63.0001 182.731 63.4477 180.237 63.4477C174.098 63.4477 170.262 59.803 170.262 53.7286V39.086H164.571V31.5409H166.17C169.495 31.5409 171.029 29.3669 171.029 26.5535V22.1415H178.702ZM186.689 54.4319C186.689 48.8051 190.845 45.672 196.088 44.9047L203.825 43.7537C205.616 43.498 206.191 42.6028 206.191 41.5158C206.191 39.2778 204.465 37.4235 200.884 37.4235C197.175 37.4235 195.129 39.7894 194.873 42.5388L187.328 40.9403C187.84 36.0168 192.38 30.5818 200.82 30.5818C210.795 30.5818 214.503 36.2087 214.503 42.5388V58.0127C214.503 59.6751 214.695 61.9131 214.887 63.0001H207.086C206.894 62.1689 206.767 60.4424 206.767 59.2275C205.168 61.7213 202.163 63.8953 197.495 63.8953C190.781 63.8953 186.689 59.3554 186.689 54.4319ZM199.285 57.5651C202.866 57.5651 206.191 55.8387 206.191 50.2758V48.869L199.094 49.956C196.92 50.2758 195.193 51.4906 195.193 53.9204C195.193 55.7747 196.536 57.5651 199.285 57.5651ZM227.743 63.0001H219.239V16.7065H227.743V63.0001ZM243.882 75.4047H234.866L242.283 59.0357L228.919 31.5409H238.446L246.823 49.956L254.56 31.5409H263.639L243.882 75.4047ZM261.832 54.2401L269.121 52.6416C269.313 55.1353 271.167 57.4372 274.876 57.4372C277.69 57.4372 279.032 55.9665 279.032 54.3041C279.032 52.8974 278.073 51.7464 275.643 51.2349L271.487 50.2758C265.413 48.933 262.663 45.2883 262.663 40.8764C262.663 35.2495 267.651 30.5818 274.429 30.5818C283.38 30.5818 286.386 36.2726 286.769 39.6615L279.672 41.26C279.416 39.4057 278.073 37.0399 274.492 37.0399C272.254 37.0399 270.464 38.3827 270.464 40.173C270.464 41.7076 271.615 42.6667 273.342 42.9864L277.817 43.9456C284.02 45.2244 287.153 48.9969 287.153 53.6007C287.153 58.716 283.188 63.9592 274.94 63.9592C265.477 63.9592 262.216 57.8208 261.832 54.2401ZM300.64 22.1415V31.5409H306.971V39.086H300.64V52.2579C300.64 55.0074 301.919 55.9026 304.349 55.9026C305.372 55.9026 306.523 55.7747 306.971 55.6468V62.6804C306.203 63.0001 304.669 63.4477 302.175 63.4477C296.037 63.4477 292.2 59.803 292.2 53.7286V39.086H286.509V31.5409H288.108C291.433 31.5409 292.968 29.3669 292.968 26.5535V22.1415H300.64Z" fill="#28B2B6"/>
      </svg>
    </div>
    <nav className="topbar__crumb">
      <span>Deals</span>
      <span className="sep"><Icon name="chevron-right" size={12} /></span>
      <span className="cur"><span className="topbar__crumb-lbl">Originator</span> {deal.originator}</span>
    </nav>
    <div className="topbar__right">
      <div className="topbar__ids">
        <IdPill label="Tape" value={deal.tapeId} state="active" />
        <IdPill label="Pool" value={deal.poolId} state={deal.poolId ? 'active' : 'pending'} pendingLabel="Pending pool finalisation" />
        <IdPill label="Deal" value={deal.dealId} state={deal.dealId ? 'active' : 'pending'} pendingLabel="Pending structure finalisation" />
      </div>
      <div className="topbar__user">KV</div>
    </div>
  </header>
);

const IdPill = ({ label, value, state, pendingLabel }) => (
  <div className={`id-pill id-pill--${state}`} title={state === 'pending' ? pendingLabel : `${label} ID`}>
    <span className="id-pill__label">{label}</span>
    <span className="id-pill__value">{state === 'active' ? value : '—'}</span>
  </div>
);

// Icon map for part tiles
const PART_ICONS = { A: 'bar', B: 'stack', C: 'shield', D: 'file', E: 'gate' };
const STEP_ICONS = {
  'tape-summary': 'table',
  'tape-schedule': 'table',
  'dpd-config': 'settings',
  'dpd-delta': 'alert',
  'book-seg': 'stack',
  'risk-profile': 'sparkles',
  'tm': 'table',
  'vintage': 'bar',
  'ki-score': 'gauge',
  'lgd-config': 'shield',
  'ecl': 'dollar',
  'pool-optimizer':  'play',
  'filter-engine':   'filter',
  'draft-pools':     'layers',
  'pool-mode':       'gate',
  'pool-review':     'shield',
  'pool-workbench':  'layers',
};

const PART_B_STEPS = [
  { id: 'pool-mode',      label: 'Pool Mode',      story: 'M2-B0',  meta: 'Construct from scratch or review a pre-defined pool' },
  { id: 'pool-review',    label: 'Pool Review',    story: 'M2-B0r', meta: 'Pre-defined pool · flag weak loans and swap them out' },
  { id: 'pool-workbench', label: 'Pool Workbench', story: 'M2-B',   meta: 'Select the loans for this transaction' },
];

const PART_C_STEPS = [
  { id: 'structuring',         label: 'Structuring Workbench', story: 'M2-C',  meta: 'Design the deal structure and test economics' },
];

// Flat step renderer — used by Part B and C steppers (single-step workbenches).
// Active step gets the same 'warn' (current) treatment as Part A's current step
// so the visual language is consistent across all three parts.
const renderFlatStep = (step, activeStep, onStep) => {
  const isActive = step.id === activeStep;
  const stateClass = isActive ? 'stepper__step--warn' : 'stepper__step--pending';
  return (
    <div
      key={step.id}
      className={`stepper__step ${stateClass} ${isActive ? 'stepper__step--active' : ''}`}
      onClick={() => onStep(step.id)}
    >
      <div className="stepper__dot">
        <div className="stepper__mark">{isActive ? '•' : ''}</div>
      </div>
      <div className="stepper__body">
        <div className="stepper__label">{step.label}</div>
        <div className="stepper__meta">{step.meta}</div>
      </div>
    </div>
  );
};

const StepperSidebar = ({ activePart, activeStep, onPart, onStep, onToggleCollapse }) => {
  return (
    <aside className="sidebar">
      <div className="sidebar__header">
        <div>
          <div className="sidebar__title">Deal workspace</div>
          <div className="sidebar__subtitle">Analytics, pool and structuring</div>
        </div>
        {onToggleCollapse && (
          <button type="button" className="sidebar__collapse" onClick={onToggleCollapse} title="Collapse to icon rail" aria-label="Collapse sidebar">
            <Icon name="chevron-left" size={14} />
          </button>
        )}
      </div>

      <div className="parts">
        {DATA.parts.map(p => {
          const isActive = p.id === activePart;
          const isLocked = !p.unlocked;
          return (
            <button
              key={p.id}
              className={`parts__item ${isActive ? 'parts__item--active' : ''} ${isLocked ? 'parts__item--locked' : ''}`}
              onClick={() => !isLocked && onPart(p.id)}
              disabled={isLocked}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Icon name={PART_ICONS[p.id]} size={13} />
                {p.label}
              </span>
              {isLocked
                ? <Icon name="lock" size={12} style={{ opacity: 0.6 }} />
                : <span className="parts__badge">{p.id === 'A' ? `${DATA.steps.flatMap(g => g.items).filter(s => s.state === 'done').length}/${DATA.steps.flatMap(g => g.items).length}` : p.progress}</span>}
            </button>
          );
        })}
      </div>

      {activePart === 'A' && (
        <nav className="stepper">
          {DATA.steps.map((group, gi) => (
            <div key={gi} className="stepper__group">
              <div className="stepper__group-label">
                <span>{group.group}</span>
              </div>
              {group.items.map(step => {
                const isActive = step.id === activeStep;
                const stateClass =
                  step.state === 'done' ? 'stepper__step--done' :
                  step.state === 'current' ? 'stepper__step--warn' :
                  'stepper__step--pending';
                return (
                  <div
                    key={step.id}
                    className={`stepper__step ${stateClass} ${isActive ? 'stepper__step--active' : ''}`}
                    onClick={() => onStep(step.id)}
                  >
                    <div className="stepper__dot">
                      <div className="stepper__mark">
                        {step.state === 'done' ? <Icon name="check" size={10} /> : step.state === 'current' ? '•' : ''}
                      </div>
                    </div>
                    <div className="stepper__body">
                      <div className="stepper__label">
                        {step.label}
                      </div>
                      <div className="stepper__meta">
                        {step.meta}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </nav>
      )}

      {activePart === 'B' && (
        <nav className="stepper">
          <div className="stepper__group">
            <div className="stepper__group-label"><span>Pool construction</span></div>
            {PART_B_STEPS.map(step => renderFlatStep(step, activeStep, onStep))}
          </div>
        </nav>
      )}

      {activePart === 'C' && (
        <nav className="stepper">
          <div className="stepper__group">
            <div className="stepper__group-label"><span>Structuring</span></div>
            {PART_C_STEPS.map(step => renderFlatStep(step, activeStep, onStep))}
          </div>
        </nav>
      )}
    </aside>
  );
};

// ============ Analytics sub-tabs ============
// Horizontal sub-nav for Analytics — always clickable, no gating.
// Numbered linear journey; group context lives in the left sidebar stepper.
const AnalyticsTabs = ({ activeStep, onStep }) => {
  const groups = DATA.steps.filter(g => g.group !== 'Tape ingest');
  let pos = 0;
  return (
    <nav className="subtabs" aria-label="Analytics navigation">
      {groups.map((g, gi) => (
        <React.Fragment key={g.group}>
          {gi > 0 && <span className="subtabs__sep" aria-hidden="true" />}
          {g.items.map(s => {
            pos += 1;
            const isActive = s.id === activeStep;
            const dotTone = s.state === 'done' ? 'good' : s.state === 'current' ? 'warn' : 'pending';
            return (
              <button
                key={s.id}
                className={`subtabs__tab ${isActive ? 'subtabs__tab--active' : ''}`}
                onClick={() => onStep(s.id)}
                title={`${g.group} — ${s.story} · ${s.meta}`}
                type="button"
              >
                <span className={`subtabs__dot subtabs__dot--${dotTone}`} />
                <span className="subtabs__num">{pos}</span>
                <span className="subtabs__label">{s.label}</span>
              </button>
            );
          })}
        </React.Fragment>
      ))}
    </nav>
  );
};

const RailSidebar = ({ activePart, activeStep, onPart, onStep, onToggleCollapse }) => {
  const flatSteps = DATA.steps.flatMap(g => g.items);
  return (
    <aside className="sidebar sidebar--rail">
      <div className="rail">
        {onToggleCollapse && (
          <button type="button" className="rail__expand" onClick={onToggleCollapse} title="Expand sidebar" aria-label="Expand sidebar">
            <Icon name="chevron-right" size={14} />
          </button>
        )}
        {DATA.parts.map(p => {
          const isActive = p.id === activePart;
          const isLocked = !p.unlocked;
          return (
            <button
              key={p.id}
              className={`rail__item ${isActive ? 'rail__item--active' : ''}`}
              onClick={() => !isLocked && onPart(p.id)}
              disabled={isLocked}
              title={`${p.idx} — ${p.label}`}
            >
              <Icon name={PART_ICONS[p.id]} size={18} />
              {isLocked && <span className="rail__dot" style={{ background: 'var(--ink-300)' }} />}
            </button>
          );
        })}
        <div style={{ height: 1, background: 'var(--ink-200)', margin: '10px 12px' }} />
        {activePart === 'A' && flatSteps.map(step => {
          const isActive = step.id === activeStep;
          const dotClass = step.state === 'done' ? 'rail__dot--good' : step.state === 'current' ? 'rail__dot--warn' : '';
          return (
            <button
              key={step.id}
              className={`rail__item ${isActive ? 'rail__item--active' : ''}`}
              onClick={() => onStep(step.id)}
              title={step.label}
            >
              <Icon name={STEP_ICONS[step.id] || 'table'} size={16} />
              {dotClass && <span className={`rail__dot ${dotClass}`} />}
            </button>
          );
        })}
        {activePart === 'B' && PART_B_STEPS.map(step => {
          const isActive = step.id === activeStep;
          return (
            <button
              key={step.id}
              className={`rail__item ${isActive ? 'rail__item--active' : ''}`}
              onClick={() => onStep(step.id)}
              title={step.label}
            >
              <Icon name={STEP_ICONS[step.id] || 'filter'} size={16} />
            </button>
          );
        })}
        {activePart === 'C' && PART_C_STEPS.map(step => {
          const isActive = step.id === activeStep;
          return (
            <button
              key={step.id}
              className={`rail__item ${isActive ? 'rail__item--active' : ''}`}
              onClick={() => onStep(step.id)}
              title={step.label}
            >
              <Icon name="shield" size={16} />
            </button>
          );
        })}
      </div>
    </aside>
  );
};

// Shared bottom footer nav for Analytics pages — Prev / status / Proceed to next.
// `currentId` is the step id; `finalised` gates the Proceed button.
const AnalyticsFooterNav = ({ currentId, finalised, onStep, finalisedHint, draftHint }) => {
  if (!onStep) return null;
  const flat = DATA.steps.flatMap(g => g.items);
  const idx = flat.findIndex(s => s.id === currentId);
  if (idx < 0) return null;
  const prev = idx > 0 ? flat[idx - 1] : null;
  const next = idx < flat.length - 1 ? flat[idx + 1] : null;
  return (
    <nav className="afnav" aria-label="Analytics step navigation">
      {prev ? (
        <button type="button" className="afnav__btn afnav__btn--ghost" onClick={() => onStep(prev.id)}>
          ← {prev.label}
        </button>
      ) : <span />}
      <div className="afnav__hint">
        {finalised
          ? (finalisedHint || '✓ Finalised · ready to proceed')
          : (draftHint || 'Finalise this step to proceed')}
      </div>
      {next ? (
        <button
          type="button"
          className={`afnav__btn afnav__btn--primary ${finalised ? '' : 'afnav__btn--disabled'}`}
          onClick={() => finalised && onStep(next.id)}
          disabled={!finalised}
        >
          {next.label} →
        </button>
      ) : <span />}
    </nav>
  );
};

Object.assign(window, { Topbar, StepperSidebar, RailSidebar, AnalyticsTabs, AnalyticsFooterNav });
