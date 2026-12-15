// Devanagari line reader: PaddleOCR PP-OCRv5 devanagari_mobile_rec (ONNX), used by hybrid.js for the lines PaddleOCR's
// main model can't read (Hindi / Marathi). Same code in the app's OCR worker and in Node (tools/hybrid-run.mjs).
//   input(rgba, w) → {data: Float32Array, dims}: a line image already scaled to 48 px high (RGBA pixels, w wide):
//     BGR, (x/255 − 0.5)/0.5, right-padded with 0 to at least 320 wide (PaddleOCR's RecResizeImg)
//   decode(probs, dims, dict) → {text, confidence 0..100}: greedy CTC (index 0 = blank, dict + ' ' after it)
//   DevaRec.WIDTH(w, h): the width to scale a w×h crop to (height 48, at most 3200)
(function (root) {
  const H = 48;
  const WIDTH = (w, h) => Math.max(1, Math.min(3200, Math.ceil(H * w / h)));
  function input(rgba, rw) {
    const W = Math.max(320, rw), t = new Float32Array(3 * H * W);
    for (let y = 0; y < H; y++) for (let i = 0; i < rw; i++) {
      const o = (y * rw + i) * 4;
      for (let ch = 0; ch < 3; ch++) t[ch * H * W + y * W + i] = (rgba[o + 2 - ch] / 255 - 0.5) / 0.5;
    }
    return { data: t, dims: [1, 3, H, W] };
  }
  function decode(p, dims, dict) {
    const T = dims[1], C = dims[2]; let text = '', prev = 0, sum = 0, n = 0;
    for (let s = 0; s < T; s++) {
      let bi = 0, bp = -1; for (let j = 0; j < C; j++) { const v = p[s * C + j]; if (v > bp) { bp = v; bi = j; } }
      if (bi && bi !== prev) { text += dict[bi - 1] ?? ''; sum += bp; n++; }
      prev = bi;
    }
    return { text, confidence: n ? 100 * sum / n : 0 };
  }
  const dictOf = txt => [...txt.split('\n'), ' '];
  root.DevaRec = { H, WIDTH, input, decode, dictOf };
  if (typeof module !== 'undefined') module.exports = root.DevaRec;
})(typeof self !== 'undefined' ? self : globalThis);
