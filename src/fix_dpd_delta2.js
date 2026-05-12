const fs = require('fs');
const path = require('path');

const filePath = '/Users/karthikvelu/Documents/Claude/Artifacts/ki-catalyst-m2-workspace/Updated Designs from Claude Design/ki catalyst/src/dpd_delta.jsx';
let content = fs.readFileSync(filePath, 'utf8');

// 1. Remove sideBySide state
content = content.replace('const [sideBySide, setSideBySide] = useStateDelta(false);', '');

// 2. Remove Toggle
content = content.replace('<Toggle on={sideBySide} onChange={setSideBySide} labelOn="Side-by-side" labelOff="Side-by-side" />', '');

// 3. Update dispatch wording
content = content.replace('Send delta report to originator', 'Publish delta report to originator');
content = content.replace('Share a structured divergence summary with the originator', 'Publish a structured divergence summary to the originator');
content = content.replace('<Button variant="amber" icon="send" onClick={() => setDispatchSent(true)}>Send to originator</Button>', '<Button variant="amber" icon="send" onClick={() => setDispatchSent(true)}>Publish to originator</Button>');
content = content.replace('Sent ·', 'Published ·');

// 4. Remove Flagged patterns
content = content.replace('<label className="dispatch__opt"><input type="checkbox" defaultChecked />Flagged patterns</label>', '');

// 5. Remove Preview dispatch button
content = content.replace('<Button variant="ghost" size="sm">Preview dispatch</Button>', '');

// 6. Add showLoansSidebar state
content = content.replace('const [activeCell, setActiveCell] = useStateDelta(null); // {i, j}', 'const [activeCell, setActiveCell] = useStateDelta(null); // {i, j}\n  const [showLoansSidebar, setShowLoansSidebar] = useStateDelta(false);');

// 7. Make Open loan list open the sidebar
content = content.replace('<a style={{ color: \'var(--info-700)\', textDecoration: \'underline\', cursor: \'pointer\' }}>Open loan list →</a>', '<a onClick={() => setShowLoansSidebar(true)} style={{ color: \'var(--info-700)\', textDecoration: \'underline\', cursor: \'pointer\' }}>Open loan list →</a>');

// 8. Add Sidebar JSX just before the final return closing tag
const sidebarJSX = `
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
`;

content = content.replace('    </>\n  );\n};\n', sidebarJSX);

fs.writeFileSync(filePath, content, 'utf8');
console.log('Successfully updated dpd_delta.jsx');
