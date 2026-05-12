/* global React, DATA */
// ============ Tweaks panel ============

const Tweaks = ({ values, onChange, onClose }) => {
  const set = (k, v) => {
    const next = { ...values, [k]: v };
    onChange(next);
    // persist to filesystem
    window.parent.postMessage({ type: '__edit_mode_set_keys', edits: { [k]: v } }, '*');
  };

  const currencies = (window.DATA && window.DATA.supportedCurrencies) || ['KES', 'UGX', 'INR', 'USD'];

  return (
    <div className="tweaks">
      <div className="tweaks__head">
        <div className="tweaks__title">Tweaks</div>
        <button className="tweaks__close" onClick={onClose}>×</button>
      </div>
      <div className="tweaks__body">
        <div className="tweaks__group">
          <div className="tweaks__label">Sidebar style</div>
          <div className="tweaks__options">
            {['stepper', 'rail', 'hidden'].map(o => (
              <button key={o} className={`tweaks__opt ${values.sidebarStyle === o ? 'tweaks__opt--sel' : ''}`} onClick={() => set('sidebarStyle', o)}>
                {o === 'stepper' ? 'Full' : o === 'rail' ? 'Icon rail' : 'Hidden'}
              </button>
            ))}
          </div>
        </div>
        <div className="tweaks__group">
          <div className="tweaks__label">Density</div>
          <div className="tweaks__options">
            {['compact', 'comfortable', 'spacious'].map(o => (
              <button key={o} className={`tweaks__opt ${values.density === o ? 'tweaks__opt--sel' : ''}`} onClick={() => set('density', o)}>
                {o[0].toUpperCase() + o.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <div className="tweaks__group">
          <div className="tweaks__label">Accent</div>
          <div className="tweaks__options">
            {['amber', 'emerald', 'violet'].map(o => (
              <button key={o} className={`tweaks__opt ${values.accent === o ? 'tweaks__opt--sel' : ''}`} onClick={() => set('accent', o)}>
                {o[0].toUpperCase() + o.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <div className="tweaks__group">
          <div className="tweaks__label">Currency</div>
          <div className="tweaks__options">
            {currencies.map(o => (
              <button key={o} className={`tweaks__opt ${values.currency === o ? 'tweaks__opt--sel' : ''}`} onClick={() => set('currency', o)}>
                {o}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--ink-400)', marginTop: 6, lineHeight: 1.45 }}>
            Display only — no FX conversion applied. Affects monetary prefixes throughout Part C (Structuring).
          </div>
        </div>
      </div>
    </div>
  );
};

window.Tweaks = Tweaks;
