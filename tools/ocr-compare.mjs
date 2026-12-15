// Compare OCR model sets on labelled photos: node tools/ocr-compare.mjs DIR [sets]
// DIR/truth.json {file: {price, mrp, offer?, name?}}; sets: comma list of v4 (shipped), v5, v5en
// (V5=folder with PP-OCRv5_mobile_det/, PP-OCRv5_mobile_rec/, en_PP-OCRv5_mobile_rec/, each inference.onnx + dict.txt).
// Prints per photo what each set read (after parser.js) and a score; a confident wrong price counts as the worst miss.
import Ocr from '@gutenye/ocr-node';
import fs from 'fs';
import { createRequire } from 'module';
const { parse } = createRequire(import.meta.url)('../parser.js');
const [dir, want = 'v4,v5,v5en'] = process.argv.slice(2), V5 = process.env.V5 || 'v5';
const truth = JSON.parse(fs.readFileSync(`${dir}/truth.json`, 'utf8'));
const m = (det, rec) => ({ models: { detectionPath: `${V5}/${det}/inference.onnx`, recognitionPath: `${V5}/${rec}/inference.onnx`, dictionaryPath: `${V5}/${rec}/dict.txt` } });
const SETS = { v4: {}, v5: m('PP-OCRv5_mobile_det', 'PP-OCRv5_mobile_rec'), v5en: m('PP-OCRv5_mobile_det', 'en_PP-OCRv5_mobile_rec') };
const score = {};
for (const name of want.split(',')) {
  const ocr = await Ocr.create(SETS[name]); let ok = 0, sureWrong = 0, ms = 0;
  for (const [f, t] of Object.entries(truth)) {
    const t0 = Date.now(), r = await ocr.detect(`${dir}/${f}`); ms += Date.now() - t0;
    const lines = (r.texts || r).map(l => ({ text: l.text, mean: l.mean, box: l.box })), p = parse(lines);
    const good = p.price === t.price && (!t.mrp || p.mrp === t.mrp) && (!t.offer || p.offer === t.offer);
    if (good) ok++; else if (p.sure) sureWrong++;
    console.log(`${name.padEnd(5)} ${good ? 'OK ' : p.sure ? '!! SURE-WRONG' : 'xx '} ${f}: ₹${p.price} mrp ${p.mrp} ${p.offer} "${p.name}"  (want ₹${t.price}/${t.mrp})`);
  }
  score[name] = `${ok}/${Object.keys(truth).length} right, ${sureWrong} sure-wrong, ${(ms / Object.keys(truth).length).toFixed(0)} ms/photo`;
}
console.log('\n' + Object.entries(score).map(([k, v]) => `${k.padEnd(5)} ${v}`).join('\n'));
