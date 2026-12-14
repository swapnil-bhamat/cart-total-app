// node hybrid_run.mjs DIR... : Paddle (+ Tesseract hin/mar on suspect lines) → DIR/ocr_hybrid.json
import Ocr from '@gutenye/ocr-node';
import Tesseract from 'tesseract.js';
import sharp from 'sharp';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';
import { createRequire } from 'module';
const H = createRequire(import.meta.url)('../hybrid.js');
globalThis.OCR_MIN_MEAN = 0.2;
const ocr = await Ocr.create();
const tw = await Tesseract.createWorker((process.env.TLANGS || 'hin,mar').split(','), 1, { langPath: process.env.TESSDATA || 'tessdata', cacheMethod: 'none' });
await tw.setParameters(H.TESS_PARAMS);
for (const dir of process.argv.slice(2)) {
  const out = {}; let tp = 0, tt = 0, nT = 0;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.jpg')).sort()) {
    const t0 = Date.now();
    const r = await ocr.detect(`${dir}/${f}`);
    const lines = (r.texts || r).map(l => ({ text: l.text, mean: l.mean, box: l.box }));
    tp += Date.now() - t0;
    const meta = await sharp(`${dir}/${f}`).metadata();
    const sx = meta.width / (r.resizedImageWidth || meta.width), sy = meta.height / (r.resizedImageHeight || meta.height);
    const t1 = Date.now();
    const img = `${dir}/${f}`;
    const src = await loadImage(img);
    const res = await H.run(lines, src, sx, sy, (w, h) => createCanvas(w, h), async c => { const t = await tw.recognize(c.toBuffer('image/png')); return { text: t.data.text, confidence: t.data.confidence }; });
    nT += res.reads;
    tt += Date.now() - t1;
    out[f] = lines;
  }
  fs.writeFileSync(`${dir}/${process.env.OUTF || 'ocr_hybrid.json'}`, JSON.stringify(out));
  const n = Object.keys(out).length;
  console.log(dir, n, 'imgs | paddle', (tp / n).toFixed(0), 'ms/img | tesseract', (tt / n).toFixed(0), 'ms/img,', nT, 'lines re-read');
}
await tw.terminate();
