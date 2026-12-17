// Label reader in a Web Worker: PaddleOCR (onnxruntime-web) runs here so the camera, buttons and cart stay
// smooth while labels are read. The bundle was built for a page, so it gets small shims for the two page-only
// things it touches: `new Image()` (→ createImageBitmap) and `document.createElement('canvas')` (→ OffscreenCanvas).
//   → {type:'init', base, minMean}                 ← {type:'ready'} | {type:'error', message}
//   → {type:'detect', id, blob, minMean?}          (minMean: this read only; reads run one at a time)
//   → {type:'detect', id, blob}                     ← {type:'result', id, lines, rw, rh} | {type:'error', id, message}
//   → {type:'rec', id, px, w}  (one text line, 48 px high RGBA)  ← {type:'text', id, text, confidence}   Hindi/Marathi, see devarec.js
let ocr = null, base = '', deva = null;
const devaRec = () => deva || (deva = (async () => {   // PP-OCRv5 Devanagari line reader, loaded the first time it's needed
  importScripts(base + '../devarec.js');
  const [sess, dict] = await Promise.all([ort.InferenceSession.create(base + 'devanagari_PP-OCRv5_mobile_rec.onnx'), fetch(base + 'devanagari_dict.txt').then(r => r.text())]);
  return { sess, dict: DevaRec.dictOf(dict) };
})().catch(e => { deva = null; throw e; }));

function shim() {
  self.document = self.document || { createElement: () => new OffscreenCanvas(1, 1), body: { append() {} } };
  self.Image = class {
    set src(u) { this._u = u; } get src() { return this._u; }
    async decode() {
      const bm = await createImageBitmap(await (await fetch(this._u)).blob());
      this.__bm = bm; this.width = this.naturalWidth = bm.width; this.height = this.naturalHeight = bm.height;
    }
  };
  const P = OffscreenCanvasRenderingContext2D.prototype, draw = P.drawImage;
  P.drawImage = function (img, ...a) { return draw.call(this, (img && img.__bm) || img, ...a); };
}

let chain = Promise.resolve();
self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.type === 'init') {
    try {
      base = m.base; importScripts(m.base + 'ocr.bundle.js');
      shim();
      ort.env.wasm.wasmPaths = m.base;
      ort.env.wasm.numThreads = 1;
      self.OCR_MIN_MEAN = m.minMean;
      ocr = await LabelOCR.create({ models: { detectionPath: m.base + 'ch_PP-OCRv4_det_infer.onnx', recognitionPath: m.base + 'ch_PP-OCRv4_rec_infer.onnx', dictionaryPath: m.base + 'ppocr_keys_v1.txt' } });
      postMessage({ type: 'ready' });
    } catch (err) { postMessage({ type: 'error', message: String((err && err.message) || err) }); }
  } else if (m.type === 'detect') {
    // one at a time: a paper list asks for a lower confidence cut-off (minMean), which must not leak into a label read
    chain = chain.then(async () => {
      const url = URL.createObjectURL(m.blob), mm = self.OCR_MIN_MEAN;
      if (m.minMean != null) self.OCR_MIN_MEAN = m.minMean;
      try {
        const res = await ocr.detect(url);
        postMessage({ type: 'result', id: m.id, lines: (res.texts || res).map(l => ({ text: l.text, mean: l.mean, box: l.box })), rw: res.resizedImageWidth, rh: res.resizedImageHeight });
      } catch (err) { postMessage({ type: 'error', id: m.id, message: String((err && err.message) || err) }); }
      finally { URL.revokeObjectURL(url); self.OCR_MIN_MEAN = mm; }
    });
  } else if (m.type === 'rec') {
    try {
      const { sess, dict } = await devaRec(), t = DevaRec.input(m.px, m.w);
      const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', t.data, t.dims) }), r = out[sess.outputNames[0]];
      postMessage({ type: 'text', id: m.id, ...DevaRec.decode(r.data, r.dims, dict) });
    } catch (err) { postMessage({ type: 'error', id: m.id, message: String((err && err.message) || err) }); }
  }
};
