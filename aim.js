// Several labels in one photo: find the printed cell the shopper aimed at, before OCR.
// Shelf labels sit in frames or are separated by printed divider lines. OCR merges text across neighbouring
// labels ("MRP 890/- MRP 950/- MRP 1020/-"), so they are separated here, in the image:
//   1. grey copy at ≤480 px; strong horizontal / vertical gradients
//   2. near-vertical (±6°) and near-horizontal lines that are long and unbroken *beside the aim point*
//      (text has gaps between lines; borders and dividers don't)
//   3. the cell between the nearest lines around the aim point = the aimed label
//
//   Aim.cell(imageData, ax, ay, {fb}) → {x0, y0, x1, y1} in imageData pixels, or null (no dividers: use the whole photo)
//   fb: one-sided stretch lengths tried, in order, for sides still open (default [0.3, 0.18]; [] = off)
(function (root) {
  const ANG = [-6, -4, -2, -1, 0, 1, 2, 4, 6].map(a => Math.tan(a * Math.PI / 180));

  function grey(img) {
    const { data, width: W, height: H } = img, g = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) g[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    return g;
  }

  // edge maps: ex = strong change left↔right (vertical structures), ey = up↔down (horizontal structures)
  function edges(g, W, H) {
    const ex = new Uint8Array(W * H), ey = new Uint8Array(W * H);
    let s = 0, n = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; s += Math.abs(g[i + 1] - g[i - 1]) + Math.abs(g[i + W] - g[i - W]); n += 2; }
    const T = Math.max(28, (s / n) * 3);   // adaptive: well above the photo's average contrast
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (Math.abs(g[i + 1] - g[i - 1]) > T) ex[i] = 1;
      if (Math.abs(g[i + W] - g[i - W]) > T) ey[i] = 1;
    }
    return { ex, ey };
  }

  // lines along one axis. "len" = length of the line direction, "cross" = the other axis.
  // at(u, v) reads the edge map at position u along the line, v across it.
  // A line counts when it runs unbroken (gaps ≤ 3 %) over the stretch [a0, a1] around the aim point.
  function lines(at, len, cross, a0, a1) {
    const found = [], maxGap = Math.max(3, len * 0.03), mid = len / 2;
    for (const s of ANG) {
      for (let v0 = 2; v0 < cross - 2; v0++) {
        let gap = 0, ok = true, hits = 0;
        for (let u = Math.max(0, Math.floor(a0)); u <= Math.min(len - 1, Math.ceil(a1)); u++) {
          const v = Math.round(v0 + s * (u - mid));
          if (v < 1 || v >= cross - 1) { ok = false; break; }
          if (at(u, v) || at(u, v - 1) || at(u, v + 1)) { gap = 0; hits++; } else if (++gap > maxGap) { ok = false; break; }
        }
        if (ok && hits > (a1 - a0) * 0.8) found.push({ v0, s });
      }
    }
    return found;
  }

  function cell(img, ax, ay, o = {}) {
    const W = img.width, H = img.height;
    if (W < 40 || H < 40) return null;
    const g = grey(img), { ex, ey } = edges(g, W, H);
    // the line must run beside the aimed label: ±18 % of the photo around the aim point
    const run = (at, len, cross, a) => lines(at, len, cross, a - len * 0.18, a + len * 0.18);
    const vl = run((u, v) => ex[u * W + v], H, W, ay);   // u = y, v = x
    const hl = run((u, v) => ey[v * W + u], W, H, ax);   // u = x, v = y
    const xAt = l => l.v0 + l.s * (ay - H / 2), yAt = l => l.v0 + l.s * (ax - W / 2);
    const minW = W * 0.18, minH = H * 0.14, fb = o.fb ?? [0.3, 0.18];
    const bound = (vl, hl, b) => {
      for (const l of vl) { const x = xAt(l); if (x < ax - minW / 2 && x > b[0]) b[0] = x; if (x > ax + minW / 2 && x < b[2]) b[2] = x; }
      for (const l of hl) { const y = yAt(l); if (y < ay - minH / 2 && y > b[1]) b[1] = y; if (y > ay + minH / 2 && y < b[3]) b[3] = y; }
      return b;
    };
    let [x0, y0, x1, y1] = bound(vl, hl, [0, 0, W, H]);
    // aim near a label edge (or a small label): the ±18 % stretch runs past the border's ends, so no line
    // qualified. For sides still open, try one-sided stretches, longest first. (Letting them tighten sides already
    // found cuts into labels at printed rules and gave a confident wrong price on a real photo.)
    for (const f of fb) {
      if (x0 && y0 && x1 < W && y1 < H) break;
      const one = (at, len, cross, a) => lines(at, len, cross, a - len * f, a).concat(lines(at, len, cross, a, a + len * f));
      const b = bound(one((u, v) => ex[u * W + v], H, W, ay), one((u, v) => ey[v * W + u], W, H, ax), [0, 0, W, H]);
      if (!x0) x0 = b[0]; if (!y0) y0 = b[1]; if (x1 === W) x1 = b[2]; if (y1 === H) y1 = b[3];
    }
    if (x0 === 0 && x1 === W && y0 === 0 && y1 === H) return null;
    const c = { x0: Math.max(0, Math.floor(x0)), y0: Math.max(0, Math.floor(y0)), x1: Math.min(W, Math.ceil(x1)), y1: Math.min(H, Math.ceil(y1)) };
    // a sliver is not a label: keep the whole photo along that axis
    if (c.x1 - c.x0 < W * 0.25) { c.x0 = 0; c.x1 = W; }
    if (c.y1 - c.y0 < H * 0.2) { c.y0 = 0; c.y1 = H; }
    if (c.x1 - c.x0 > W * 0.97 && c.y1 - c.y0 > H * 0.97) return null;
    return c;
  }

  root.Aim = { cell };
  if (typeof module !== 'undefined') module.exports = root.Aim;
})(typeof self !== 'undefined' ? self : globalThis);
