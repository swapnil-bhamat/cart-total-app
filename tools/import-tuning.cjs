// Turn an exported label-tuning-*.json into a test set: node tools/import-tuning.cjs export.json outdir
// then: node tools/evalset.cjs outdir
const fs = require('fs'), path = require('path');
const [src, out] = process.argv.slice(2);
const { samples } = JSON.parse(fs.readFileSync(src, 'utf8'));
fs.mkdirSync(out, { recursive: true });
const ocr = {}, truth = {};
samples.forEach((s, i) => {
  const f = `${String(i).padStart(3, '0')}_field.jpg`;
  if (s.img) fs.writeFileSync(path.join(out, f), Buffer.from(s.img.split(',')[1], 'base64'));
  ocr[f] = s.lines; truth[f] = { ...s.truth, fmt: 'field' };
});
fs.writeFileSync(path.join(out, 'ocr.json'), JSON.stringify(ocr));
fs.writeFileSync(path.join(out, 'truth.json'), JSON.stringify(truth, null, 1));
console.log(`imported ${samples.length} samples → ${out}`);
