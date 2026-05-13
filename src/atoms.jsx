/* global React */
// ============ Tiny reusable atoms ============
const { useState, useEffect, useMemo, useRef } = React;

// ============ Shared portfolio dimension definitions ============
// Single source of truth used by TM, Vintage Curves, LGD, and ECL.
// Each tab aliases PORTFOLIO_DIMS and adds its own extras below.
const PORTFOLIO_DIMS = {
  'Product Type':    ['Agricultural','MSME','Consumer','Solar / PAYG','Vehicle'],
  'Geography':       ['Nairobi','Central Kenya','Rift Valley','Western Kenya','Coast'],
  'Orig. Tenure':    ['≤ 12 months','13–24 months','25–36 months','37–60 months','> 60 months'],
  'Ticket Size':     ['< KES 50k','KES 50–200k','KES 200–500k','KES 500k–1M','> KES 1M'],
  'Rem. Tenure':     ['< 6 months','6–12 months','12–24 months','> 24 months'],
  'Borrower Seg.':   ['Micro','Small','Medium','Individual','Group / JLG'],
  'Repayment Freq.': ['Weekly','Monthly','Quarterly','Bullet'],
  'Loan Purpose':    ['Working capital','Asset purchase','Input finance','Education','Emergency'],
};
// TM adds Orig. Cohort (time-series slicing)
const TM_FILTER_DIMS = {
  ...PORTFOLIO_DIMS,
  'Orig. Cohort': ['Q1 2022','Q2 2022','Q3 2022','Q4 2022','Q1 2023','Q2 2023','Q3 2023','Q4 2023'],
};
// LGD adds MOB Band (timing of default affects recovery economics)
const LGD_FILTER_DIMS = {
  ...PORTFOLIO_DIMS,
  'MOB Band': ['0–6m','7–12m','13–24m','25–36m','36m+'],
};

// ---------- Icons (inline SVG, 16px) ----------
const Icon = ({ name, size = 16, className = '', style = {} }) => {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', className, style };
  switch (name) {
    case 'check': return <svg {...common}><polyline points="20 6 9 17 4 12" /></svg>;
    case 'chevron-down': return <svg {...common}><polyline points="6 9 12 15 18 9" /></svg>;
    case 'chevron-right': return <svg {...common}><polyline points="9 18 15 12 9 6" /></svg>;
    case 'chevron-left': return <svg {...common}><polyline points="15 18 9 12 15 6" /></svg>;
    case 'alert': return <svg {...common}><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>;
    case 'info': return <svg {...common}><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>;
    case 'lock': return <svg {...common}><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>;
    case 'send': return <svg {...common}><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>;
    case 'settings': return <svg {...common}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>;
    case 'bar': return <svg {...common}><line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/></svg>;
    case 'table': return <svg {...common}><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/></svg>;
    case 'file': return <svg {...common}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>;
    case 'dollar': return <svg {...common}><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>;
    case 'gauge': return <svg {...common}><path d="M2 12a10 10 0 1 1 20 0"/><polyline points="12 12 16 8"/></svg>;
    case 'stack': return <svg {...common}><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>;
    case 'shield': return <svg {...common}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>;
    case 'gate': return <svg {...common}><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 11h8M8 15h8M9 3v4M15 3v4"/></svg>;
    case 'user': return <svg {...common}><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>;
    case 'plus': return <svg {...common}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>;
    case 'x': return <svg {...common}><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;
    case 'trash': return <svg {...common}><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>;
    case 'copy': return <svg {...common}><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>;
    case 'edit': return <svg {...common}><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>;
    case 'play': return <svg {...common}><polygon points="5 3 19 12 5 21 5 3"/></svg>;
    case 'filter': return <svg {...common}><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>;
    case 'layers': return <svg {...common}><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>;
    case 'compare': return <svg {...common}><line x1="12" y1="3" x2="12" y2="21"/><path d="M7 8l-4 4 4 4"/><path d="M17 8l4 4-4 4"/></svg>;
    case 'archive': return <svg {...common}><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/></svg>;
    case 'refresh': return <svg {...common}><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>;
    case 'check-circle': return <svg {...common}><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>;
    case 'sparkles': return <svg {...common}><path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5z"/><path d="M19 3l.8 2.2L22 6l-2.2.8L19 9l-.8-2.2L16 6l2.2-.8z" strokeWidth="1.5"/></svg>;
    default: return null;
  }
};

// ---------- Tag ----------
const Tag = ({ tone = 'neutral', children, className = '' }) => (
  <span className={`tag tag--${tone} ${className}`}>{children}</span>
);

// ---------- Button ----------
const Button = ({ variant = 'outline', size = 'md', children, icon, iconRight, full, ...rest }) => {
  const cls = ['btn', `btn--${variant}`, size !== 'md' && `btn--${size}`, full && 'btn--full'].filter(Boolean).join(' ');
  return (
    <button className={cls} {...rest}>
      {icon && <Icon name={icon} size={14} />}
      {children}
      {iconRight && <Icon name={iconRight} size={14} />}
    </button>
  );
};

// ---------- Toggle ----------
const Toggle = ({ on, onChange, labelOn = 'On', labelOff = 'Off' }) => (
  <button className={`toggle ${on ? 'toggle--on' : ''}`} onClick={() => onChange(!on)} type="button">
    <span className="toggle__track"><span className="toggle__thumb" /></span>
    <span className="toggle__label">{on ? labelOn : labelOff}</span>
  </button>
);

// ---------- Info tooltip ----------
// Small (i) icon with on-hover tooltip explaining a term. Use sparingly,
// next to jargon labels (OC trigger, EIS rate, Cash FD, etc.). Tooltip is
// CSS-only so it adds no JS state.
const InfoTip = ({ children, width = 240 }) => (
  <span className="info-tip" tabIndex={0} role="button" aria-label="More info">
    <Icon name="info" size={12} />
    <span className="info-tip__bubble" style={{ width }}>{children}</span>
  </span>
);

// ---------- Tile (KPI) ----------
const Tile = ({ label, value, unit, sub, tone, bar, icon }) => (
  <div className={`tile ${tone ? `tile--${tone}` : ''}`}>
    <div className="tile__label">{icon && <Icon name={icon} size={12} />}{label}</div>
    <div className="tile__value">
      {value}{unit && <span className="unit">{unit}</span>}
    </div>
    {sub && <div className="tile__sub">{sub}</div>}
    {bar != null && <div className="tile__bar"><div className="tile__bar-fill" style={{ width: `${bar}%` }} /></div>}
  </div>
);

// ---------- Card ----------
const Card = ({ title, sub, actions, children, flush = false }) => (
  <section className="card">
    {(title || sub || actions) && (
      <header className="card__head">
        <div>
          {title && <h3 className="card__title">{title}</h3>}
          {sub && <div className="card__sub">{sub}</div>}
        </div>
        {actions && <div className="card__actions">{actions}</div>}
      </header>
    )}
    <div className={`card__body ${flush ? 'card__body--flush' : ''}`}>{children}</div>
  </section>
);

// ---------- Banner ----------
const Banner = ({ tone = 'info', icon = 'info', children, actions }) => (
  <div className={`banner banner--${tone}`}>
    <div className="banner__icon"><Icon name={icon} size={14} /></div>
    <div className="banner__body">{children}</div>
    {actions && <div className="banner__actions">{actions}</div>}
  </div>
);

// ---------- Note ----------
const Note = ({ children }) => <div className="note">{children}</div>;

Object.assign(window, { Icon, Tag, Button, Toggle, Tile, Card, Banner, Note, InfoTip,
  PORTFOLIO_DIMS, TM_FILTER_DIMS, LGD_FILTER_DIMS });
