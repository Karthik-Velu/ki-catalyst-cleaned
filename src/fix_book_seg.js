const fs = require('fs');
const path = require('path');

const filePath = '/Users/karthikvelu/Documents/Claude/Artifacts/ki-catalyst-m2-workspace/Updated Designs from Claude Design/ki catalyst/src/book_seg.jsx';
let content = fs.readFileSync(filePath, 'utf8');

// 1. Remove testWarn banner (Line ~408)
content = content.replace(/\{testWarn && <Banner tone="warn" icon="alert">Test set is small.*?<\/Banner>\}/, '');

// 2. Remove states: curveMode, curveTenure, curveCohorts
content = content.replace(/const \[curveMode.*?;.*?\n/, '');
content = content.replace(/const \[curveTenure.*?;.*?\n/, '');
content = content.replace(/const \[curveCohorts.*?;.*?\n/, '');

// 3. Remove "Vintage collection curves" section completely
const vintageRegex = /\{\/\* Vintage collection curves — NEW \*\/\}[\s\S]*?<\/Card>/;
content = content.replace(vintageRegex, '');

// 4. Remove the MultiSelect component completely (Lines ~12 to ~76)
const multiSelectRegex = /const MultiSelect = \(\{[\s\S]*?\}\);\n};\n/;
content = content.replace(multiSelectRegex, '');

// 5. Remove VintageCurves and its helpers (from line ~471 down to just before Object.assign)
const vintageHelperRegex = /\/\/ ---------- Vintage collection curves \(SVG\) ----------[\s\S]*?(?=Object\.assign\(window,\s*\{)/;
content = content.replace(vintageHelperRegex, '');

// 6. Remove the hint mentioning "vintage collection curves" in EC-5
const hintRegex = /<div className="bseg__ec-micro">\s*Use the vintage collection curves above to pick a window where the curve flattens\.\s*<\/div>/;
content = content.replace(hintRegex, '');

fs.writeFileSync(filePath, content, 'utf8');
console.log('Successfully updated book_seg.jsx');
