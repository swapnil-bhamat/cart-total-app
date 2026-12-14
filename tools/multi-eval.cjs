// Several labels in one photo: does the app read the one the shopper aimed at?
// node tools/multi-eval.cjs DIR [verbose]
//   DIR/ocr.json   {key: {tight|aim|wide: {W, H, target:[x,y,w,h], lines:[{text,mean,box}]}}}
//                  "aim" = window 1.7× the label, centred on it (neighbours partly in view); "wide" = 2.5×
//   DIR/truth.json {key: {price, mrp?}}   (keys without truth are skipped)
// Compares the old behaviour (parse every line in the photo) with split → pick the label under the centre → parse.
const path = require('path');
const { parse, split, pick } = require(path.join(__dirname, '../parser.js'));
const dir = process.argv[2], V = process.argv[3];
const ocr = require(path.resolve(dir, 'ocr.json')), truth = require(path.resolve(dir, 'truth.json'));
const eq = (a, b) => a != null && b != null && Math.abs(a - b) < 0.02;
const kinds = ['tight', 'aim', 'wide'];
const S = Object.fromEntries(kinds.map(k => [k, { n: 0, base: 0, split: 0, sure: 0, sureOK: 0, target: 0, groups: 0 }]));
const bad = [];
for (const [key, T] of Object.entries(truth)) {
  if (!ocr[key] || T.price == null) continue;
  for (const k of kinds) {
    const c = ocr[key][k]; if (!c) continue;
    const s = S[k]; s.n++;
    const base = parse(c.lines);
    const G = split(c.lines), i = pick(G, c.W / 2, c.H / 2), r = parse(G[i].lines);
    const [tx, ty, tw, th] = c.target, [x0, y0, x1, y1] = G[i].box;
    const ov = Math.max(0, Math.min(x1, tx + tw) - Math.max(x0, tx)) * Math.max(0, Math.min(y1, ty + th) - Math.max(y0, ty));
    const onTarget = ov > 0.5 * (x1 - x0) * (y1 - y0);
    s.base += eq(base.price, T.price); s.split += eq(r.price, T.price); s.groups += G.length; s.target += onTarget;
    s.sure += r.sure; s.sureOK += r.sure && eq(r.price, T.price);
    if ((V && !eq(r.price, T.price)) || (r.sure && !eq(r.price, T.price)))
      bad.push(`${r.sure && !eq(r.price, T.price) ? '!! SURE-WRONG' : '   miss'} ${key} [${k}] want ₹${T.price} · got ₹${r.price} ${r.sure ? 'sure' : 'check'} "${r.name}" · ${G.length} label(s), ${onTarget ? 'aimed one' : 'WRONG label'} (old: ₹${base.price})` +
        (V === 'all' ? '\n      ' + G.map((g, j) => `${j === i ? '>' : ' '}[${g.lines.map(l => l.text).join(' | ')}]`).join('\n      ') : ''));
  }
}
const pct = (a, n) => (n ? (100 * a / n).toFixed(0) : '-').padStart(4) + '%';
console.log('photo   n   old price  split+pick  aimed label  labels/photo  auto  autoOK');
for (const k of kinds) { const s = S[k]; if (s.n) console.log(k.padEnd(6), String(s.n).padStart(3), pct(s.base, s.n), '     ', pct(s.split, s.n), '     ', pct(s.target, s.n), '      ', (s.groups / s.n).toFixed(1).padStart(4), '      ', pct(s.sure, s.n), pct(s.sureOK, s.sure)); }
if (bad.length) console.log('\n' + bad.join('\n'));
