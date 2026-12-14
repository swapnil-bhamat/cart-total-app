// node evalset.cjs DIR [verbose]     SPLIT=1: read the way the app does (split labels → pick the one at the centre)
const { parse, split, pick } = require(require('path').join(__dirname,'../parser.js'));
const viaSplit = ls => { if (!process.env.SPLIT) return ls; const G = split(ls); if (G.length < 2) return ls; const all = G.flatMap(g => [g.box]); const cx = (Math.min(...all.map(b => b[0])) + Math.max(...all.map(b => b[2]))) / 2, cy = (Math.min(...all.map(b => b[1])) + Math.max(...all.map(b => b[3]))) / 2; return G[pick(G, cx, cy)].lines; };
const dir = process.argv[2], V = process.argv[3];
const ocr = require(require('path').resolve(dir, process.env.OCRF || 'ocr.json')), truth = require(require('path').resolve(dir,'truth.json'));
const key = s => String(s || '').toLowerCase().replace(/[^a-z\u0900-\u097F]/g, '');
function sim(a, b) { a = key(a); b = key(b); if (!a && !b) return 1; if (!a || !b) return 0; let p = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return 1 - p[b.length] / Math.max(a.length, b.length); }
const eq = (a, b) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) < 0.02);
const byF = {}, tot = { n: 0, price: 0, mrp: 0, offer: 0, name: 0, sure: 0, sureOK: 0, chipOK: 0 };
const bad = [];
for (const [f, T] of Object.entries(truth)) {
  const r = parse(viaSplit(ocr[f]));
  const s = byF[T.fmt] = byF[T.fmt] || { n: 0, price: 0, mrp: 0, offer: 0, name: 0, sure: 0, sureOK: 0, chipOK: 0 };
  const pOK = T.price == null ? !r.sure : eq(r.price, T.price);
  const chip = pOK || (T.price != null && r.alts.some(a => eq(a.price, T.price)));
  const m = { n: 1, price: +pOK, mrp: +eq(r.mrp, T.mrp), offer: +(r.offer === T.offer), name: +(sim(r.name, T.name) >= 0.8), sure: +r.sure, sureOK: +(r.sure && pOK), chipOK: +chip };
  for (const k in m) { s[k] += m[k]; tot[k] += m[k]; }
  if ((r.sure && !pOK) || V === 'all' || (V && !pOK && V === T.fmt))
    bad.push(`${r.sure && !pOK ? '!! SURE-WRONG' : '   miss'} ${f}: want ₹${T.price} mrp ${T.mrp} ${T.offer} "${T.name}"\n      got ₹${r.price} mrp ${r.mrp} ${r.offer} ${r.sure ? 'sure' : 'check'} "${r.name}" (${r.why})\n      ocr: ${ocr[f].map(l => l.text).join(' | ')}`);
}
const pct = (a, n) => (100 * a / n).toFixed(0).padStart(4) + '%';
console.log('format'.padEnd(20), '  n  price  mrp  offer  name  auto  autoOK  price-or-chip');
for (const [k, s] of Object.entries(byF).concat([['TOTAL', tot]]))
  console.log(k.padEnd(20), String(s.n).padStart(3), pct(s.price, s.n), pct(s.mrp, s.n), pct(s.offer, s.n), pct(s.name, s.n), pct(s.sure, s.n), s.sure ? pct(s.sureOK, s.sure) : '   - ', pct(s.chipOK, s.n));
if (bad.length) console.log('\n' + bad.join('\n'));
