// Hybrid OCR glue (browser + node). Paddle finds every text line and reads English + numbers well;
// Tesseract (Hindi + Marathi) re-reads lines Paddle can't, i.e. Devanagari.
//   phase 1: re-read "suspect" lines
//   phase 2: only if phase 1 found Devanagari (a Hindi/Marathi label): re-read the remaining non-numeric lines
//            and the strip right of the big headline number (small "की छूट" / "फक्त" next to it)
(function (root) {
  const DEVA = /[ऀ-ॿ]/g;
  const h = b => Math.hypot(b[3][0] - b[0][0], b[3][1] - b[0][1]) || 1;
  const w = b => Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1]) || 1;
  const numericOnly = t => /^[\s₹天?¥%\d.,/\-]+$/.test(t) && !/\.\S?\./.test(t);
  function suspect(l) {
    const t = String(l.text || '').trim(), mean = l.mean ?? 1;
    if (/[　-鿿]/.test(t)) return true;
    if (/(^|\s)\.\S{0,2}\.\.|^[.,:;'"`~^]+\S/.test(t)) return true;               // ".3..909" = एम.आर.पी. read as dots
    const chars = t.replace(/\s/g, '').length;
    if (w(l.box) > (chars * h(l.box) * 0.62 + h(l.box)) * 1.5 && w(l.box) > h(l.box) * 2.2) return true;  // box has unread words
    if (mean < 0.85 && !numericOnly(t)) return true;
    return false;
  }
  // Paddle's reading is clearly fine English → never overwrite it
  const KW = /\b(mrp|m\.r\.p|price|only|off|save|buy|get|free|offer|combo|rate|each|selling|our|deal|special|you)\b/i;
  function goodLatin(l) {
    const t = String(l.text || ''), mean = l.mean ?? 1;
    if (mean >= 0.8 && KW.test(t.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/(\d)([A-Za-z])|([A-Za-z])(\d)/g, '$1$3 $2$4'))) return true;
    const words = t.match(/[A-Za-z]{3,}/g) || [];
    return mean >= 0.85 && words.filter(x => /[aeiouy]/i.test(x)).length >= 2;
  }
  const dotted = l => /(^|\s)\.\S{0,2}\.\.|^[.,:;'"`~^]+\S/.test(String(l.text || ''));
  const wide = l => { const chars = String(l.text || '').replace(/\s/g, '').length; return w(l.box) > (chars * h(l.box) * 0.62 + h(l.box)) * 1.5; };
  // keep English keywords Paddle read ("MRP 621") when Tesseract's Hindi model mangled them ("नार? ₹621")
  function mergeKeywords(paddle, tess) {
    let out = tess;
    const re = /(M\s*\.?\s*R\s*\.?\s*P\.?|D\s*Mart\s*Price|Our\s*Price|Price|Only|Off|Save)\W{0,3}[₹天?R]?\s*(\d+(?:\.\d+)?)/gi; let m;
    while ((m = re.exec(String(paddle).replace(/([a-z])([A-Z])/g, '$1 $2')))) {
      const kw = m[1], num = m[2];
      if (new RegExp(kw.replace(/\s+/g, '\\s*').replace(/\./g, '\\.?'), 'i').test(out)) continue;
      const i = out.indexOf(num); if (i < 0) continue;
      let j = i; while (j > 0 && !/[\u0900-\u097F\d]/.test(out[j - 1]) ) j--;   // drop junk just before the number
      if (j > 0 && /[\u0900-\u097F]/.test(out[j - 1])) { let k = j; while (k > 0 && /[^\s\d]/.test(out[k - 1])) k--; const word = out.slice(k, j); if (!/(मूल्य|किंमत|कीमत|एमआरपी|पी|डीमार्ट|मार्ट)$/.test(word)) j = k; else continue; }
      out = out.slice(0, j) + ' ' + kw + ' ₹' + out.slice(i);
    }
    return out.replace(/\s+/g, ' ').trim();
  }
  function accept(tessText, conf, phase2) {
    const t = String(tessText || '').replace(/\s+/g, ' ').trim();
    const dv = (t.match(DEVA) || []).length, lat = (t.match(/[A-Za-z]/g) || []).length;
    return dv >= 2 && dv >= lat && conf >= (phase2 ? 45 : 55) ? t : null;
  }
  function rect(xs, ys, sx, sy, W, H, padK = 0.25) {
    xs = xs.map(x => x * sx); ys = ys.map(y => y * sy);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = (y1 - y0) * padK;
    const left = Math.max(0, Math.floor(x0 - pad)), top = Math.max(0, Math.floor(y0 - pad));
    return { left, top, width: Math.max(0, Math.min(W, Math.ceil(x1 + pad)) - left), height: Math.max(0, Math.min(H, Math.ceil(y1 + pad)) - top) };
  }
  const cropRect = (box, sx, sy, W, H) => rect(box.map(p => p[0]), box.map(p => p[1]), sx, sy, W, H);
  // straightened crop of a (possibly tilted) line box, drawn on a canvas: {cx, cy, angle, w, h} in source pixels
  function lineGeom(box, sx, sy) {
    const P = box.map(p => [p[0] * sx, p[1] * sy]);
    const angle = Math.atan2(P[1][1] - P[0][1], P[1][0] - P[0][0]);
    const cx = P.reduce((a, p) => a + p[0], 0) / 4, cy = P.reduce((a, p) => a + p[1], 0) / 4;
    const w = (Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) + Math.hypot(P[2][0] - P[3][0], P[2][1] - P[3][1])) / 2;
    const h = (Math.hypot(P[3][0] - P[0][0], P[3][1] - P[0][1]) + Math.hypot(P[2][0] - P[1][0], P[2][1] - P[1][1])) / 2;
    return { cx, cy, angle, w: w + h * 0.5, h: h * 1.15 };
  }
  function drawLine(src, g, makeCanvas) {
    const k = Math.min(3, Math.max(1, 56 / g.h));                     // Tesseract likes ~40-60 px text
    const c = makeCanvas(Math.max(8, Math.round(g.w * k)), Math.max(8, Math.round(g.h * k)));
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.translate(c.width / 2, c.height / 2); x.scale(k, k); x.rotate(-g.angle); x.translate(-g.cx, -g.cy);
    x.drawImage(src, 0, 0);
    return c;
  }
  // strip to the right of the headline number, lower half of its height (where "Only"/"Off" words sit)
  function headlineTail(lines, sx, sy, W, H) {
    let hl = null; for (const l of lines) if (/\d/.test(l.text) && (!hl || h(l.box) > h(hl.box))) hl = l;
    if (!hl) return null;
    const b = hl.box, x1 = Math.max(b[1][0], b[2][0]), y0 = Math.min(b[0][1], b[1][1]), y1 = Math.max(b[2][1], b[3][1]);
    const r = rect([x1, x1 + (y1 - y0) * 3.2], [y0 + (y1 - y0) * 0.35, y1 + (y1 - y0) * 0.1], sx, sy, W, H, 0.05);
    return r.width > 10 && r.height > 8 ? { line: hl, rect: r } : null;
  }
  // Paddle's Devanagari model reads ₹ as ३ / २ / र ("बचत ३ २३", "एम.आर.पी. २२६३"). Paddle's main reader got the digits
  // right (v4Text): a lone ३/२/र before a number is ₹, and so is a leading २/३ that makes a number Paddle didn't read
  const ascii = s => s.replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x966));
  function fixRupee(a, v4Text) {
    const v4 = new Set(String(v4Text || '').match(/\d+/g) || []);
    a = a.replace(/(^|\s)[२३र]\s+(?=[\d०-९])/g, '$1₹');
    return a.replace(/(^|\s|₹)([२३2-3])([\d०-९]{1,5})(?=[\s\/-]|$)/g, (m, p, c, num) => v4.has(ascii(num)) && !v4.has(ascii(c + num)) ? `${p === '₹' ? '₹' : p + '₹'}${num}` : m);
  }
  // run the whole thing on a drawable source (canvas/image); read(canvas) must return {text, confidence}
  // opts.paddle: read() is Paddle's Devanagari model (₹ fix-up; its confidence runs higher than Tesseract's)
  async function run(lines, src, sx, sy, makeCanvas, read, opts = {}) {
    const W = src.width, H = src.height;
    let found = 0, n = 0;
    const tryLine = async (l, phase2) => {
      const g = lineGeom(l.box, sx, sy); if (g.w < 8 || g.h < 6) return;
      const r = await read(drawLine(src, g, makeCanvas)); n++;
      let a = accept(r.text, r.confidence, phase2);
      if (a && opts.paddle) a = fixRupee(a, l.text);
      if (a && goodLatin(l)) {            // replacing clear English needs real Devanagari and all of Paddle's numbers
        const loose = wide(l) || dotted(l);
        const dv = (a.match(DEVA) || []).length, nums = (String(l.text).match(/\d{2,}/g) || []);
        if (dv < (loose ? 3 : 5) || r.confidence < (loose ? 45 : 65) || nums.some(x => !a.replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x966)).includes(x))) a = null;
      }
      if (a) { l.paddle = l.text; l.text = mergeKeywords(l.text, a); l.mean = Math.max(0.6, r.confidence / 100); l.deva = true; found++; }
    };
    for (const l of lines) if ((suspect(l) && !goodLatin(l)) || wide(l) || dotted(l)) await tryLine(l, false);
    if (found) {
      for (const l of lines) if (!l.deva && !l.tried2 && !numericOnly(l.text) && (!goodLatin(l) || wide(l))) { l.tried2 = true; await tryLine(l, true); }
      // second opinion on the numbers of English price rows: if the engines disagree, lower confidence
      for (const l of lines) if (!l.deva && goodLatin(l) && /\d{2,}/.test(l.text)) {
        const g = lineGeom(l.box, sx, sy); if (g.w < 8 || g.h < 6) continue;
        const r = await read(drawLine(src, g, makeCanvas)); n++;
        const tn = String(r.text || '').replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x966));
        const pn = String(l.text).match(/\d{2,}/g) || [], tnn = tn.match(/\d{2,}/g) || [];
        if (tnn.length >= pn.length && pn.some(x => !tnn.includes(x))) { l.mean = Math.min(l.mean ?? 1, 0.65); l.disagree = true; }
      }
      const ht = headlineTail(lines, sx, sy, W, H);
      if (ht && !/\b(only|off)\b/i.test(ht.line.text)) {
        const rc = ht.rect, c = makeCanvas(rc.width, rc.height); c.getContext('2d').drawImage(src, rc.left, rc.top, rc.width, rc.height, 0, 0, rc.width, rc.height);
        const r = await read(c); n++; const a = accept(r.text, r.confidence, true); if (a && !ht.line.deva) ht.line.text += ' ' + a; }
    }
    for (const l of lines) delete l.tried2;
    return { reads: n, deva: found > 0 };
  }
  // does this page need Tesseract at all? (same test as phase 1)
  const needs = lines => lines.some(l => (suspect(l) && !goodLatin(l)) || wide(l) || dotted(l));
  const TESS_PARAMS = { tessedit_pageseg_mode: '7', tessedit_char_blacklist: '।॥|' };
  root.hybridOCR = { needs, suspect, accept, cropRect, headlineTail, run, mergeKeywords, fixRupee, TESS_PARAMS };
  if (typeof module !== 'undefined') module.exports = root.hybridOCR;
})(typeof self !== 'undefined' ? self : globalThis);
