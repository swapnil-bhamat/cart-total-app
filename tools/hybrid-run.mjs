// node hybrid-run.mjs DIR... : Paddle (+ a second reader on suspect/Devanagari lines: REC=dir → the app's Paddle Devanagari model, else Tesseract hin/mar) → DIR/ocr_hybrid.json
import Ocr from '@gutenye/ocr-node';
import sharp from 'sharp';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';
import { createRequire } from 'module';
const H = createRequire(import.meta.url)('../hybrid.js');
globalThis.OCR_MIN_MEAN = 0.2;
const ocr = await Ocr.create();
// REC=dir with inference.onnx + dict.txt (e.g. devanagari_PP-OCRv5_mobile_rec) re-reads lines with that Paddle model instead of Tesseract
const REC = process.env.REC ? await paddleRec(process.env.REC) : null;
const tw = REC ? null : await (await import('tesseract.js')).default.createWorker((process.env.TLANGS || 'hin,mar').split(','), 1, { langPath: process.env.TESSDATA || 'tessdata', cacheMethod: 'none' });
if (tw) await tw.setParameters(H.TESS_PARAMS);
async function paddleRec(dir) {   // same code as the app (devarec.js)
  const ort = (await import('onnxruntime-node')).default, D = createRequire(import.meta.url)('../devarec.js');
  const sess = await ort.InferenceSession.create(`${dir}/inference.onnx`), dict = D.dictOf(fs.readFileSync(`${dir}/dict.txt`, 'utf8'));
  return async c => {
    const rw = D.WIDTH(c.width, c.height), k = createCanvas(rw, D.H), x = k.getContext('2d'); x.drawImage(c, 0, 0, rw, D.H);
    const t = D.input(x.getImageData(0, 0, rw, D.H).data, rw);
    const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', t.data, t.dims) }), r = out[sess.outputNames[0]];
    return D.decode(r.data, r.dims, dict);
  };
}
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
    const res = await H.run(lines, src, sx, sy, (w, h) => createCanvas(w, h), REC || (async c => { const t = await tw.recognize(c.toBuffer('image/png')); return { text: t.data.text, confidence: t.data.confidence }; }), { paddle: !!REC });
    nT += res.reads;
    tt += Date.now() - t1;
    out[f] = lines;
  }
  fs.writeFileSync(`${dir}/${process.env.OUTF || 'ocr_hybrid.json'}`, JSON.stringify(out));
  const n = Object.keys(out).length;
  console.log(dir, n, 'imgs | paddle', (tp / n).toFixed(0), 'ms/img |', REC ? 'deva model' : 'tesseract', (tt / n).toFixed(0), 'ms/img,', nT, 'lines re-read');
}
if (tw) await tw.terminate();
