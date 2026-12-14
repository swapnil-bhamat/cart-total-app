import * as esbuild from 'esbuild';
import path from 'path';
import fs from 'fs';
// keep low-confidence lines (Hindi/Marathi text hides there): make the 0.5 cut-off configurable
const rec = 'node_modules/@gutenye/ocr-common/build/models/Recognition.js';
fs.writeFileSync(rec, fs.readFileSync(rec, 'utf8').replace('x.mean >= 0.5', 'x.mean >= (globalThis.OCR_MIN_MEAN ?? 0.5)'));
const ortWasm = path.resolve('node_modules/onnxruntime-web/dist/ort.wasm.min.mjs');
await esbuild.build({
  entryPoints:['ocr-entry.js'], bundle:true, format:'iife', minify:true, platform:'browser',
  outfile:'../ocr/ocr.bundle.js', external:['fs','path','crypto'],
  plugins:[{name:'ort',setup(b){b.onResolve({filter:/^onnxruntime-web$/},()=>({path:ortWasm}))}}],
});
