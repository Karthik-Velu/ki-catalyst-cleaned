const fs = require('fs');
const path = require('path');

const filePath = '/Users/karthikvelu/Documents/Claude/Artifacts/ki-catalyst-m2-workspace/Updated Designs from Claude Design/ki catalyst/src/dpd_delta.jsx';
let content = fs.readFileSync(filePath, 'utf8');

// 1. Imports
content = content.replace('const { useState: useStateDelta } = React;', 'const { useState: useStateDelta, useRef, useEffect } = React;');

// 2. Add Filter definitions and components
const filtersCode = `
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
    <div className={\`ms \${compact ? 'ms--compact' : ''}\`} ref={rootRef}>
      {!compact && <div className="ms__label">{label}</div>}
      <button type="button" className={\`ms__trigger \${open ? 'ms__trigger--open' : ''} \${values.length > 0 ? 'ms__trigger--active' : ''}\`} onClick={() => setOpen(o => !o)}>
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

const DpdDelta = () => {`;
content = content.replace('const DpdDelta = () => {', filtersCode);

// 3. Add filters state
content = content.replace(
  'const [activeCell, setActiveCell] = useStateDelta(null); // {i, j}',
  `const [activeCell, setActiveCell] = useStateDelta(null); // {i, j}
  const [filters, setFilters] = useStateDelta(() => Object.fromEntries(SEGMENT_DIMS.map(k => [k, []])));
  const activeFilterCount = Object.values(filters).reduce((a, v) => a + (v.length > 0 ? 1 : 0), 0);`
);

// 4. Inject Filter Bar after Context strip
const filterBarJSX = `
      {/* Filters */}
      <div className="tm-filters" style={{ margin: '16px 0' }}>
        <div className="tm-filters__head-static">
          <div>
            <span className="tm-filters__title">Segmentation filters</span>
            <span className="tm-filters__hint">8 dimensions · multi-select · {activeFilterCount} active</span>
          </div>
          {activeFilterCount > 0 && (
            <button type="button" className="tm-linkbtn" onClick={() => setFilters(Object.fromEntries(SEGMENT_DIMS.map(k => [k, []])))}>Clear all filters</button>
          )}
        </div>
        <div className="tm-filters__grid">
          {Object.entries(DPD_FILTER_DIMS).map(([label, opts]) => (
            <DpdMultiSelect key={label} label={label} options={opts} values={filters[label]} onChange={(vals) => setFilters(f => ({ ...f, [label]: vals }))} />
          ))}
        </div>
      </div>
`;
content = content.replace('</div>\n\n      {/* Materiality warning */}', '</div>\n' + filterBarJSX + '\n      {/* Materiality warning */}');


// 5. Remove Materiality Banner
content = content.replace(/\{\/\* Materiality warning \*\/\}[\s\S]*?\n      \}/, '');

// 6. Remove Divergence Patterns
content = content.replace(/\{\/\* Divergence patterns \*\/\}[\s\S]*?<\/Card>/, '');


// 7. Renames for ki -> Platform
content = content.replace(/>ki config</g, '>Platform config<');
content = content.replace(/ki more conservative/g, 'Platform more conservative');
content = content.replace(/ki more lenient/g, 'Platform more lenient');
content = content.replace(/ki DPD/g, 'Platform DPD');
content = content.replace(/Originator → ki/g, 'Originator → Platform');
content = content.replace(/>ki bucket</g, '>Platform calculated Buckets<');
content = content.replace(/Use ki-computed DPD/g, 'Use Platform-computed DPD');
content = content.replace(/ki derivation/g, 'Platform derivation');
content = content.replace(/'ki-computed DPD'/g, "'Platform-computed DPD'");

fs.writeFileSync(filePath, content, 'utf8');
console.log('Successfully updated dpd_delta.jsx');
