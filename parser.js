// Shelf-label understanding engine (offline, layout-independent).
//
// 1. Every OCR line is cleaned and every number in it gets a role score
//    (MRP, final price, discount amount, discount %, per-unit price, size/spec)
//    from the words around it, nearby lines and its text size.
// 2. All readings of the label (mrp, final, discount) are scored together;
//    readings where the arithmetic agrees (MRP − off = price, % off, N for ₹X,
//    price ≤ MRP) win. The gap to the runner-up decides confidence.
// 3. The name is the most product-like text anywhere on the label (not by position);
//    lines that wrap are joined.
// 4. Memory learned from the shopper's corrections: OCR name → real name,
//    and new price words ("smart buy", "member price"…).
//
// 5. Loose items priced by weight/volume or by the dozen ("Wheat ₹15/kg", "₹4 per 100 g", "Banana ₹48/dozen"): price is per kg, litre or dozen, unit 'kg' | 'l' | 'dz'.
//
// parseLabel(lines, memory?) → {name, price, mrp, unit:'pc'|'kg'|'l'|'dz', offer, sure, why, alts:[{price, why}]}
// learnLabel(memory, result, finalItem) → memory (mutated)
// splitLabels(lines) → [{lines, box}] one group per label in the photo · pickLabel(groups, x, y) → index aimed at
(function (root) {
  const PRICE_WORDS = ['dmart price', 'd mart price', 'selling price', 'our price', 'offer price', 'special price',
    'deal price', 'sale price', 'net price', 'best price', 'member price', 'club price', 'smart price', 'price now',
    'now', 'only at', 'you pay', 'pay only', 'just', 'at just', 'flat', 'promo price', 'final price',
    // Hindi / Marathi
    'डीमार्ट मूल्य', 'डीमार्ट किंमत', 'डी मार्ट मूल्य', 'हमारा मूल्य', 'हमारी कीमत', 'आमची किंमत', 'विक्री किंमत', 'विक्रय मूल्य', 'बिक्री मूल्य',
    'ऑफर मूल्य', 'ऑफर किंमत', 'विशेष मूल्य', 'विशेष किंमत', 'खास किंमत', 'सौदा मूल्य', 'आज का भाव', 'आजचा भाव', 'मूल्य', 'कीमत', 'किंमत', 'दाम', 'भाव', 'दर'];
  const MRP_RE = /m\s*\.?\s*r\s*\.?\s*p\s*\.?|एम\s*\.?\s*आर\s*\.?\s*पी|अधिकतम\s*खुदरा\s*मूल्य|कमाल\s*किरकोळ\s*किंमत|छापील\s*किंमत|ए\s*म\s*आर\s*पी/i;
  const OFF_RE = /\b(off|save|saving|discount|less|kam)\b|छू\s*[टत]|सू\s*[टत]|बचत|बचाएं|वाचवा|सवलत|छट\b/i;
  const ONLY_RE = /\b(only|onl|0nly)\b|केवल|सिर्फ|फक्त|मात्र/i;
  const UNIT_AFTER = /^\s*(?:\/|per\s*)?\s*(किलो|ग्राम|ग्रॅम|मिली|मि\.ली|लीटर|लिटर|नग|पीस|सें\.?मी|वॅट|वाट|ml|l\b|ltr|litre|liter|g\b|gm|gms|gram|kg|kgs|w\b|watt|cm|mm|m\b|pcs|pc|pieces|n\b|nos|sheets|tabs|caps|year|years|yr|yrs|month|months|days|inch|in\b|"|x\b|s\b)/i;
  const PER_RE = /(per|\/|er)\s*(kg|g|gm|100\s*g|100\s*ml|ml|l|ltr|litre|unit|pc|piece|sheet|dozen|doz|dz)\b|प्रति\s*(किलो|नग|ग्राम|लीटर|दर्जन|डझन)|दर\s*(किलो|डझन)/i;
  const BOILER = /(final price on the product|inclusive of all taxes|incl\.? of all taxes|conditions apply|discount on mrp|price on the product|best before|mfg|pkd|use by|lot no|batch|net qty|unit sale price|t\s*&\s*c|offer valid|while stocks last|new arrival|dmart|d-mart|reliance|smart bazaar|more\b|star bazaar|spar\b)/ig;
  // printed on the back of packs, not on shelf labels (a pack photo has ≥ 2 of these and no selling-price words)
  const PACK_RE = /\b(net\s*(?:wt|weight|qty|quantity|content)|pkd|packed\s*on|mfd|mfg|manufactured|batch|b\.\s*no|lot\s*no|best\s*before|use\s*by|expiry|fssai|customer\s*care|consumer\s*care|ingredients|allergen|u\.?s\.?p\b|unit\s*sale\s*price|marketed\s*by)|शुद्ध\s*वजन|निव्वळ\s*वजन|शुद्ध\s*मात्रा|पैक\s*तिथि|पॅकिंग|बैच|उत्पादन\s*तिथि|सामग्री|घटक/ig;
  const PACK_1 = new RegExp(PACK_RE.source, 'i');
  const SHELF_RE = /(our|d\s*-?\s*mart|selling|offer|special|deal|sale|member|club|smart|promo|final|best|net)\s*price|\b(only|save|saving|off|discount)\b|you\s*pay|डीमार्ट|हमारा|हमारी|आमची|विक्री|विक्रय|बिक्री|ऑफर|विशेष|खास|सौदा|छूट|सूट|सवलत|बचत|केवल|फक्त|सिर्फ/i;
  const RUPEE_JUNK = /[₹天¥{}%«»<>¢€£?]|\bRs\.?|\bINR\b/gi;

  const hgt = b => Math.hypot(b[3][0] - b[0][0], b[3][1] - b[0][1]) || Math.abs(b[2][1] - b[0][1]) || 1;
  const cx = b => (b[0][0] + b[1][0] + b[2][0] + b[3][0]) / 4;
  const cy = b => (b[0][1] + b[1][1] + b[2][1] + b[3][1]) / 4;
  const x0 = b => Math.min(b[0][0], b[3][0]), x1 = b => Math.max(b[1][0], b[2][0]);
  const norm = s => String(s || '').normalize('NFKC').replace(/(^|\s)र्?\u200c?(?=\s?\d)/g, '$1₹').replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x966)).replace(/[।॥]/g, ' ').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[／]/g, '/').replace(/\s+/g, ' ').trim();
  const letters = s => (s.match(/[A-Za-z\u0900-\u097F]/g) || []).length;
  const latin = s => (s.match(/[A-Za-z]/g) || []).length;
  const key = s => String(s || '').toLowerCase().replace(/[^a-z\u0900-\u097F]/g, '');
  const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
  const r2 = n => Math.round(n * 100) / 100;
  const skel = s => String(s).replace(/[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962\u0963\u200c\u200d]/g, '').replace(/\s+/g, ' ');
  const DEV = /[\u0900-\u097F]/;

  function sim(a, b) { // normalised Levenshtein similarity on letters
    a = key(a); b = key(b); if (!a || !b) return 0;
    const m = a.length, n = b.length; let p = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
    return 1 - p[n] / Math.max(m, n);
  }

  // "/kg", "per 100 g", "प्रति किलो", "/dozen" → price basis: unit sold by (kg | l | dz) and the factor to a price per that unit
  function basisOf(s) {
    const m = String(s).match(/(?:per|\/|प्रति|दर)\s*(100\s*g(?:m|ms)?|100\s*ml|500\s*g(?:m|ms)?|kgs?|किलो|ग्राम|ग्रॅम|g(?:m|ms)?|ltrs?|litres?|liters?|लीटर|लिटर|l|ml|मिली|dozen|doz|dz|दर्जन|डझन)(?![a-z])/i)
      || String(s).match(/(?:^|\s)(किलो|लीटर|लिटर|दर्जन|डझन)/);
    if (!m) return null;
    const u = m[1].toLowerCase().replace(/\s+/g, '');
    if (/^(kgs?|किलो)$/.test(u)) return { unit: 'kg', mult: 1, txt: 'kg' };
    if (/^(dozen|doz|dz|दर्जन|डझन)$/.test(u)) return { unit: 'dz', mult: 1, txt: 'dozen' };
    if (/^100g/.test(u)) return { unit: 'kg', mult: 10, txt: '100 g' };
    if (/^500g/.test(u)) return { unit: 'kg', mult: 2, txt: '500 g' };
    if (/^(g|gm|gms|ग्राम|ग्रॅम)$/.test(u)) return { unit: 'kg', mult: 1000, txt: 'g' };
    if (/^100ml$/.test(u)) return { unit: 'l', mult: 10, txt: '100 ml' };
    if (/^(ml|मिली)$/.test(u)) return { unit: 'l', mult: 1000, txt: 'ml' };
    return { unit: 'l', mult: 1, txt: 'litre' };
  }

  function spaceOut(s) {
    // zeros read as letters inside a pack size: "2 oo ml", "2o 0 ml" → "200 ml"
    s = s.replace(/(?<!\d)(\d)\s*([oO0](?:\s?[oO0]){0,2})\s*(ml|g|gm|kg|l|ltr)\b/g, (m, d, z, u) => d + z.replace(/\s/g, '').replace(/[oO]/g, '0') + ' ' + u);
    return s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z]{2,})/g, '$1 $2')
      .replace(/(\d)\s*M\s*[1lI](?=\b|\)|$)/g, '$1 ml').replace(/\s+\)/g, ')').replace(/\(\s+/g, '(').replace(/\s+/g, ' ').trim();
  }

  function parse(rawLines, memory) {
    memory = memory || {};
    const priceWords = PRICE_WORDS.concat(memory.priceWords || []);
    const L = (rawLines || []).filter(l => l && l.text && String(l.text).trim()).map((l, i) => {
      const box = l.box || [[0, i * 40], [300, i * 40], [300, i * 40 + 30], [0, i * 40 + 30]];
      const tw = Math.hypot(box[1][0] - box[0][0], box[1][1] - box[0][1]), th = hgt(box), nch = String(l.text).replace(/\s/g, '').length;
      return { wide: tw > (nch * th * 0.62 + th) * 1.5 && !l.deva, i, raw: norm(l.text), t: norm(l.text).replace(/(\d)\s*[1l]\s*-(?=\s|$)/g, '$1/-'), box, h: hgt(box), x: cx(box), y: cy(box), x0: x0(box), x1: x1(box), c: l.mean ?? 1 };
    });
    const maxH = Math.max(1, ...L.map(l => l.h));
    const all = L.map(l => l.t).join('\n');
    const flat = all.replace(/\s+/g, ' ').replace(/\bone\b/ig, '1').replace(/\btwo\b/ig, '2').replace(/\bthree\b/ig, '3')
      .replace(/(^|\s)एक(?=\s)/g, '$11').replace(/(^|\s)(दो|दोन)(?=\s)/g, '$12').replace(/(^|\s)तीन(?=\s)/g, '$13');

    // ---------- offer ----------
    let offer = '0', offerTxt = '';
    const boD = flat.match(/(\d)\s*(?:पर|वर|के\s*साथ|सोबत|सह)\s*(\d)\s*(?:मुफ्त|मोफत|फ्री|फ़्री|free)?/i) || flat.match(/खरीदें\s*(\d)\s*(?:पाएं|पाये|पाइए)\s*(\d)/) || flat.match(/(\d)\s*घ्या\s*(\d)\s*(?:मोफत|फ्री)/);
    const bo = boD || flat.match(/BUY\s*(\d)?\s*(?:&|AND)?\s*GET\s*(\d)?(?:\s*FREE)?/i) || flat.match(/\bB\s*(\d)\s*G\s*(\d)\b/i) || flat.match(/\b(\d)\s*\+\s*(\d)\s*(?:FREE|OFFER)\b/i);
    if (bo) { offer = (bo[1] || '1') + ':' + (bo[2] || '1'); offerTxt = `Buy ${bo[1] || 1} Get ${bo[2] || 1}`; }
    const multiD = flat.match(/(?:कोई\s*भी|कोणतेही|कुठलेही)?\s*(\d)\s*(?:के|ला|for)?\s*(?:rs\.?|[₹天?¥%])\s*(\d{2,5})\s*(?:में|मध्ये|ला)/i);
    const multi = multiD || flat.match(/(?<![\d.])(\d)\s*(?:for|@)\s*(?:rs\.?|[₹天?¥%])?\s*(\d{2,5})(?![\d%])/i);

    // ---------- number candidates with role scores ----------
    const C = [];
    for (const l of L) {
      const re = /(\d{1,3}(?:,\d{3})+|\d{1,5})(?:\.(\d{1,2}))?/g; let m;
      while ((m = re.exec(l.t))) {
        const s = m.index, e = s + m[0].length;
        const before = l.t.slice(Math.max(0, s - 26), s), after = l.t.slice(e, e + 14);
        const bClean = before.replace(RUPEE_JUNK, ' ').toLowerCase();
        const val = parseFloat(m[1].replace(/,/g, '') + (m[2] ? '.' + m[2] : ''));
        if (!(val > 0)) continue;
        if (/^0\d/.test(m[1])) continue;
        // neighbours: small text right next to / under a big number ("Only", "Off")
        // "Only"/"Off" in small type to the right of / under the big number (not an "18% OFF" badge beside it)
        const nb = L.filter(o => o !== l && Math.abs(o.y - l.y) < l.h * 1.1 && o.h < l.h * 0.9 && o.x1 >= l.x0 && o.x0 <= l.x1 + l.h && !/\d\s*%/.test(o.t)).map(o => o.t).join(' ');
        const rel = l.h / maxH;
        const r = { val, l, s, e, rel, before, after, mrp: 0, fin: 0, off: 0, pct: 0, unit: 0, spec: 0, tags: [] };
        const tail = before.split(/\d/).pop(); // text since previous number
        const tailL = tail.replace(RUPEE_JUNK, ' ').toLowerCase();
        if (UNIT_AFTER.test(after) && !/^\s*\/-/.test(after)) { r.spec += 6; }
        if (/^\s*%/.test(after)) { if (val > 0 && val < 95) r.pct += 5; else r.spec += 6; }
        if (/\b(buy|get)\s*$|(खरीदें|पाएं|घ्या|पर|वर|साथ)\s*$/i.test(tail) || /^\s*(free|\+|पर|वर|के\s*साथ|मुफ्त|मोफत|फ्री|घ्या|पाएं)/i.test(after)) r.spec += 6;
        if (MRP_RE.test(tail)) r.mrp += 7; else if (MRP_RE.test(before) && !priceWords.some(w => tailL.includes(w))) r.mrp += 2;
        if (/\bmrp\b/i.test(after.slice(0, 5))) r.mrp += 2;
        if (!MRP_RE.test(tail)) { const tS = skel(tailL); for (const w of priceWords) if (tailL.includes(w) || (DEV.test(w) && tS.includes(skel(w)))) { r.fin += 7; r.tags.push(w); break; } }
        if (ONLY_RE.test(after) || (rel > 0.6 && ONLY_RE.test(nb))) { r.fin += 5; r.tags.push('only'); }
        if (OFF_RE.test(after.slice(0, 8)) || (rel > 0.6 && /\boff\b/i.test(nb)) || (/(save|saving|discount|off)\W*$/i.test(tailL) && !/\d\s*%\s*off\W*$/i.test(before))) { if (r.pct) r.pct += 3; else { r.off += 6; r.fin -= 4; } }
        if (/(save|saving|बचत|बचाएं|वाचवा)\W*$/i.test(tailL) && !r.off) { r.off += 6; r.fin -= 4; }
        r.lc = l.c; r.wide = l.wide;
        if (r.pct && /up\s*to\W*$|upto\W*$/i.test(tailL)) { r.pct = 0; r.spec += 6; r.upto = true; }
        if (multi && r.val === parseFloat(multi[2]) && new RegExp('(for|@)\\W*$', 'i').test(tail)) { r.spec += 6; }
        if (PER_RE.test(after) || PER_RE.test(tail) || /per\s*$/i.test(tailL)) r.unit += 6;
        if (/^\s*\/-/.test(after) || /[₹天¥]\s*$/.test(tail) || /rs\.?\s*$/i.test(tail)) { r.fin += 0.5; r.mrp += 0.5; r.off += 0.3; }
        if (rel > 0.75) { r.fin += 2.5; if (r.off) r.off += 1.5; }      // headline-sized number
        if (rel < 0.35 && !r.mrp && !r.fin) { r.fin -= 1; }
        if (l.c < 0.6) { r.fin -= 1; r.mrp -= 1; }
        C.push(r);
        // ₹ misread as a leading digit on big headline numbers ("₹279" → "2279")
        if (r.mrp >= 7 && m[1].length >= 3 && /^[23741]/.test(m[1]) && /[.:\sP]$/i.test(before) && !/[₹天¥]/.test(before.slice(-3)))
          r.mrpMisread = parseFloat(m[1].slice(1) + (m[2] ? '.' + m[2] : ''));
        if (rel > 0.6 && m[1].length >= 3 && /^[2741]/.test(m[1]) && !/[₹天¥%<{]|rs\.?\s*$/i.test(before.slice(-3)) && !/\d/.test(before)) {
          r.misread = parseFloat(m[1].slice(1) + (m[2] ? '.' + m[2] : ''));
        }
      }
    }
    // add the "₹ read as a digit" variant only when the full number can't be right (bigger than the MRP)
    const mrpVals = C.filter(c => c.mrp >= 7).map(c => c.val);
    for (const c of C.slice()) if (c.misread && mrpVals.some(v => c.val > v && c.misread <= v)) C.push({ ...c, val: c.misread, alt: true, misread: 0, tags: c.tags.concat('₹ misread') });
    // "M.R.P.3681" next to a ₹607 price: the leading 3 is a misread ₹
    for (const c of C.slice()) if (c.mrpMisread && C.some(o => o !== c && o.mrp < 3 && o.spec < 5 && o.unit < 5 && !o.pct && o.off < 5 && (o.fin > 0 || o.rel > 0.6) && o.val <= c.mrpMisread && c.val > o.val * 2.5))
      C.push({ ...c, val: c.mrpMisread, alt: true, mrpMisread: 0, tags: c.tags.concat('₹ misread') });
    const P = C.filter(c => c.spec < 5 && c.unit < 5);

    // ---------- hypothesis search ----------
    const opts = arr => [null, ...arr];
    const H = [];
    // a number printed as a discount ("₹11 Off", "Save 31") is never the MRP or the price: with nothing else on the label
    // there is no price (better "not found" than a confident ₹11)
    const disc = c => c.off >= 5 && c.mrp < 5 && c.fin < 3;
    const mrpC = opts(P.filter(c => (c.mrp > 0 || c.pct === 0) && !disc(c)));
    for (const m of mrpC) for (const f of opts(P.filter(c => !disc(c)))) for (const d of opts(P.filter(c => c.off >= 5 || c.pct > 0))) {
      if (f && (f === m || f === d)) continue; if (m && m === d) continue;
      const mv = m && m.val, dv = d && d.val;
      let fv = f && f.val, s = 0, why = [];
      if (m) s += m.mrp - (m.fin > 3 ? 2 : 0) - (m.off > 3 ? 3 : 0) - (m.alt ? 1.5 : 0) - (m.rel > 0.75 && P.some(c => c.rel < 0.6) ? 4 : 0); else s -= 2.5;
      if (f) s += f.fin - (f.mrp > 3 ? 6 : 0) - (f.off > 3 ? 4 : 0) - (f.alt ? 1.5 : 0) - f.pct;
      if (d) s += d.pct ? d.pct : d.off;
      // derive the price when only MRP and a discount are printed
      if (!f && m && d && !multi) { fv = d.pct ? mv * (1 - dv / 100) : mv - dv; s += 3; why.push(d.pct ? `MRP − ${dv}%` : `MRP − ₹${dv} off`);
        if (P.some(c => c !== m && c !== d && near(c.val, fv, Math.max(1, mv * 0.015)) && !near(c.val, fv, 0.01))) s -= 5; }
      if (!f && !d && m && (offer !== '0' || multi)) { fv = mv; s += 1; why.push('MRP'); }
      else if (!f && !d && m && !multi) { fv = mv; s -= 3; why.push('MRP (price not found)'); }
      if (multi && !f && !d) { fv = parseFloat(multi[2]) / parseInt(multi[1]); s += 5; why.length = 0; why.push(`${multi[1]} for ₹${multi[2]}, per item`); }
      if (fv == null || !(fv > 0)) continue;
      // arithmetic consistency
      if (m && fv > mv + 0.5) s -= 8;
      if (m && fv <= mv) s += 1;
      if (m && fv < mv * 0.15) s -= 5;
      if (m && d && f) { const exp = d.pct ? mv * (1 - dv / 100) : mv - dv; if (near(exp, fv, Math.max(1, mv * (d.pct ? 0.015 : 0.01)))) { s += 6; why.push('maths checks out'); } else s -= 2; }
      if (m && f && !d && near(fv, mv, 0.01) && offer === '0') s -= 3;
      const headC = P.filter(c => c.rel > 0.75 && !c.alt);
      if (headC.length && !headC.some(c => c === m || c === f || c === d || (c.misread && f && f.val === c.misread)) && !multi && offer === '0') { s -= 4; why.push('headline unexplained'); }
      if (f && f.tags.length) why.unshift(f.tags[0] === 'only' ? '"Only" price' : `"${f.tags[0]}"`);
      else if (f && f.rel > 0.75) why.unshift('headline price');
      H.push({ s, m, f, d, mrp: mv ?? null, price: r2(fv), why: why.join(', ') || (f ? 'price on label' : '') });
    }
    H.sort((a, b) => b.s - a.s);
    const best = H[0];
    const out = { name: '', price: null, mrp: null, unit: 'pc', offer, offerTxt, sure: false, why: '', alts: [] };
    // ---------- the back of a pack (no shelf label): only the printed MRP counts ----------
    // Dates, batch numbers, licence and helpline numbers must never become the price.
    const packMarks = new Set((flat.match(PACK_RE) || []).map(w => w.toLowerCase().replace(/[^a-z\u0900-\u097f]/g, '').slice(0, 5)));
    const pack = packMarks.size >= 2 && offer === '0' && !multi && !SHELF_RE.test(flat.replace(/unit\s*sale\s*price/ig, ' '));
    if (pack) {
      const ms = C.filter(c => c.mrp >= 7 && !c.alt && c.spec < 5 && c.unit < 5), vals = [...new Set(ms.map(c => c.val))];
      if (vals.length) {
        const top = ms.sort((a, b) => b.mrp - a.mrp)[0];
        out.price = out.mrp = top.val; out.why = 'MRP printed on the pack';
        const mark = /[₹天¥]\s*$|rs\.?\s*$/i.test(top.before) || /^\s*\/-/.test(top.l.t.slice(top.e)) || /\.\d\d$/.test(top.l.t.slice(top.s, top.e));
        out.sure = vals.length === 1 && mark;   // one MRP, printed as a price
        out.alts = vals.filter(v => v !== top.val).slice(0, 3).map(v => ({ price: v, why: 'MRP' }));
      } else out.why = 'pack: no MRP found';
    } else if (best) {
      out.price = best.price; out.mrp = best.mrp; out.why = best.why;
      const second = H.find(h => !near(h.price, best.price, 0.01));
      const gap = second ? best.s - second.s : 9;
      out.sure = gap >= 2.5 && best.s >= 5 && out.mrp != null && out.price <= out.mrp && out.price >= out.mrp * 0.15;
      if (/not found|unexplained/.test(best.why)) out.sure = false;
      if (DEV.test(all) && ((best.m && best.m.wide) || (best.f && best.f.wide))) out.sure = false;
      if (DEV.test(all)) {
        if (best.f && !best.f.tags.length && !(best.d && /maths/.test(best.why))) out.sure = false;   // bare number: its "छूट"/"केवल" may be lost
        if (((best.f && best.f.lc < 0.7) || (best.m && best.m.lc < 0.7)) && !/maths checks out/.test(best.why)) out.sure = false;
      }
      if (/up\s*to\s*\d+\s*%/i.test(flat) && /%/.test(best.why)) out.sure = false;
      const seen = new Set([best.price]);
      for (const h of H) { if (out.alts.length >= 3) break; if (!seen.has(h.price) && h.s > best.s - 12) { seen.add(h.price); out.alts.push({ price: h.price, why: h.why || 'on label' }); } }
      if (out.mrp != null && !seen.has(out.mrp)) out.alts.push({ price: out.mrp, why: 'MRP' });
    } else {
      const m = C.find(c => c.mrp >= 7); if (m) { out.mrp = m.val; out.price = m.val; out.why = 'MRP (price not found)'; }
    }

    // ---------- loose items: only a rate per kg / litre is printed ("Wheat ₹15/kg") ----------
    // A packed product's "₹100 per kg" small print is ignored: the rate is used only when no pack price was found.
    const U = C.filter(c => c.unit >= 5 && !c.pct && !c.alt).map(c => ({ c, b: basisOf(c.after + ' ' + c.before.split(/\d/).pop()) })).filter(u => u.b);
    if (!pack && U.length && (!best || (!best.f && !best.d && offer === '0' && !multi))) {
      const rate = U.filter(u => u.c.mrp < 5).sort((a, b) => b.c.rel - a.c.rel)[0] || U[0];
      const mrpU = U.find(u => u !== rate && u.c.mrp >= 5 && u.b.unit === rate.b.unit);
      out.price = r2(rate.c.val * rate.b.mult); out.unit = rate.b.unit;
      out.mrp = mrpU ? r2(mrpU.c.val * mrpU.b.mult) : null;
      out.why = `₹${rate.c.val} per ${rate.b.txt}`;
      out.sure = new Set(U.filter(u => u.c.mrp < 5).map(u => u.c.val)).size === 1 && (!out.mrp || out.price <= out.mrp);
      out.alts = U.filter(u => u !== rate).slice(0, 3).map(u => ({ price: r2(u.c.val * u.b.mult), why: u.c.mrp >= 5 ? 'MRP' : `per ${u.b.txt}` }));
    }

    // ---------- name ----------
    const used = new Set(C.filter(c => c.spec < 5).map(c => c.l));
    const cand = [];
    for (const l of L) {
      if (l.c < 0.6 || /pric|produc|warr?a?n?t|inclusive|taxes|करांसहित|करोंसहित/i.test(l.t.replace(/\s/g, ''))) continue;
      if (pack && (PACK_1.test(l.t) || MRP_RE.test(l.t))) continue;   // pack small print: weight, dates, batch, MRP line
      let t = l.t.replace(/(\d)\s*M\s*[1lI](?=\b|\)|$)/g, '$1 ml').replace(BOILER, ' ');
      // drop "MRP ₹94/-" and "Our Price 167" tokens but keep any name on the same line
      for (const w of PRICE_WORDS.filter(x => /[\u0900-\u097F]/.test(x))) t = t.split(w).join(' ');
      const NUMTOK = String.raw`\W{0,3}(?:rs\.?|[₹天?¥])?\s*[:\-]?\s*\d[\d,]*(?:\.\d{1,2})?\s*(?:\/-?|each)?`;
      t = t.replace(new RegExp(String.raw`M\s*\.?\s*R\s*\.?\s*P\.?\s*[A-Z]?` + NUMTOK, 'gi'), ' ').replace(/M\s*\.?\s*R\s*\.?\s*P\b\.?/gi, ' ');
      t = t.replace(new RegExp('(' + MRP_RE.source + ')\\.?' + NUMTOK, 'gi'), ' ').replace(new RegExp('(' + MRP_RE.source + ')\\.?', 'gi'), ' ');
      for (const w of priceWords.concat(['combo price', 'rate', 'you save', 'save'])) t = t.replace(new RegExp('\\b' + w.replace(/\s+/g, '\\s*') + '\\b' + NUMTOK, 'gi'), ' ');
      t = t.replace(/(combo\s*offer|flat|up\s*to|\d+\s*%\s*off|buy\s*\d*|get\s*\d*|free|you\s*save)/gi, ' ');
      t = t.replace(/(?:\bper|\/|प्रति|दर)\s*(?:100|500)?\s*(?:kgs?|gms?|g|ml|ltrs?|litres?|l|dozen|doz|dz|किलो|ग्राम|लीटर|लिटर|दर्जन|डझन)(?![a-z])/gi, ' ');
      t = t.replace(/\b(only|off|save|rs\.?|per\s*kg|each|combo|offer)\b/gi, ' ');
      t = t.replace(/(की\s*छूट|छूट|सूट|बचत|केवल|सिर्फ|फक्त|मात्र|मुफ्त|मोफत|फ्री|प्रति\s*नग|प्रति|कोई\s*भी|में|सर्व\s*करांसहित|सभी\s*करों\s*सहित|(\d\s*)?(पर|वर|के\s*साथ)\s*\d?|खरीदें|पाएं|घ्या)/g, ' ');
      t = t.replace(RUPEE_JUNK, ' ').replace(/(^|\s)\d+(\.\d+)?\s*\/-?/g, ' ');
      t = t.replace(/(^|\s)(\d{2,}(\.\d+)?)(?=\s|$)(?!\s*(ml|l|ltr|g|gm|kg|w|cm|pcs|year|in|किलो|ग्राम|ग्रॅम|मिली|लीटर|लिटर|नग))/gi, ' ');
      t = t.replace(/[|[\]{}*_=~]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–,.:;]+|[\s\-–,.:;(]+$/g, '').trim();
      const n = letters(t);
      if (n < 3 || n / Math.max(1, t.replace(/\s/g, '').length) < 0.5) continue;
      const vowels = (t.match(/[aeiou]/gi) || []).length / n;
      // OCR garbage from Hindi lines looks like "3Ta3TCT(1L)": many digit↔letter switches inside one word
      if (t.split(/\s+/).some(w => (w.match(/\d[A-Za-z]|[A-Za-z]\d/g) || []).length >= 3)) continue;
      let sc = n * l.c;
      if (/\b\d+(\.\d+)?\s*(ml|l|ltr|g|gm|kg|w|cm|pcs|pc|n)\b|\(\s*\d/i.test(t)) sc += 4;          // has a size: very product-like
      if ((t.match(/\b[A-Z][a-z]+/g) || []).length >= 2) sc += 2;
      if (latin(t) > n * 0.6 && (vowels < 0.15 || vowels > 0.7)) sc -= 6;
      if (latin(t) >= 4) sc += 2;   // bilingual labels: prefer the English name
      if (/^(total|active|offer|deal|super|saver|pack|combo|new)$/i.test(t)) sc -= 5;
      if (used.has(l) && n < 8) sc -= 3;
      cand.push({ l, t, sc });
    }
    // join wrapped lines: similar text size, stacked, overlapping horizontally
    let bestName = null;
    for (const c of cand) {
      let group = [c], text = c.t, sc = c.sc;
      for (const dir of [1, -1]) {
        let cur = c;
        for (;;) {
          const nx = cand.find(o => !group.includes(o) && (dir > 0 ? o.l.y > cur.l.y : o.l.y < cur.l.y) && Math.abs(o.l.y - cur.l.y) < Math.max(o.l.h, cur.l.h) * 1.7
            && o.l.h > cur.l.h * 0.55 && o.l.h < cur.l.h * 1.8 && o.l.x0 < cur.l.x1 && o.l.x1 > cur.l.x0 && (o.sc > 3 || /^\(/.test(o.t))
            && (latin(o.t) > letters(o.t) / 2) === (latin(cur.t) > letters(cur.t) / 2));
          if (!nx || group.length >= 3) break;
          group.push(nx); sc += nx.sc * 0.8; cur = nx;
          text = dir > 0 ? text + ' ' + nx.t : nx.t + ' ' + text;
        }
      }
      if (!bestName || sc > bestName.sc) bestName = { t: text, sc };
    }
    if (bestName) out.name = spaceOut(bestName.t);
    if (best && best.f && !best.f.tags.length && !best.d && !bestName) out.sure = false;   // bare number, no product name: too much is missing
    // learned names: snap a garbled read to the name the shopper typed last time
    if (out.name && memory.names) {
      let hit = null;
      for (const n of memory.names) { const s = sim(n.ocr, out.name); if (s >= 0.72 && (!hit || s > hit.s)) hit = { s, name: n.name }; }
      if (hit) { out.name = hit.name; out.learnedName = true; }
    }
    out._cands = P.map(c => ({ val: c.val, before: c.l.t.slice(Math.max(0, c.s - 26), c.s) }));
    out._ocrName = bestName ? spaceOut(bestName.t) : '';
    return out;
  }

  // ---------- several labels in one photo ----------
  // split(lines) → [{lines, box:[x0,y0,x1,y1]}]: one group per label. A label is anchored by its headline (text much
  // bigger than the small print around it: "₹449", "BUY 1 GET 1 FREE"); every other line joins the headline it most
  // plausibly belongs to (labels hang below / beside their headline). One headline → one group, nothing is split.
  // Labels side by side in a grid: the reader joins text across them ("MRP 379/- MRP 235/-", "₹279 ₹185",
  // "Rainbow Soft Play Toy Teddy Dimpy Soft Toy"). A joined line repeats its label's structure; where two or more
  // lines repeat at the same x, that x is the gap between labels, and every line crossing it is cut there. A single
  // label never has two lines repeating at one x, so it is left alone.
  const REP = /(?:^|[\s(（])(m\.?\s?r\.?\s?p|एम\.?\s?आर\.?\s?पी|only|ओन्ली|केवल|फक्त|final\s*price)/gi;
  function unmerge(raw) {
    const L = raw.filter(l => l && l.text && String(l.text).trim() && l.box).map(l => {
      const xs = l.box.map(p => p[0]);
      return { l, t: norm(l.text), x0: Math.min(...xs), x1: Math.max(...xs) };
    });
    if (L.length < 3) return raw;
    const X0 = Math.min(...L.map(o => o.x0)), W = Math.max(...L.map(o => o.x1)) - X0, tol = W * 0.06;
    const cuts = [];   // {x, o}
    for (const o of L) {
      const t = o.t, n = t.length, at = k => o.x0 + (o.x1 - o.x0) * k / n, ks = [];
      const rep = [...t.matchAll(REP)].map(m => m.index + m[0].search(/\S/) - (/[(（]/.test(m[0][0]) ? 1 : 0));
      if (rep.length >= 2 && rep[0] <= n * 0.25) ks.push(...rep.slice(1));
      const nums = [...t.matchAll(/\d{2,5}(?:[.,]\d{1,2}(?!\d))?/g)];   // a row of bare prices: "199 349", "र279oaर185" ("32.50" is one)
      if (!ks.length && nums.length >= 2 && t.replace(/\d/g, '').replace(/\s/g, '').length <= 2 + nums.length * 2)
        for (const m of nums.slice(1)) { let k = m.index; while (k > 0 && !/[\s\d]/.test(t[k - 1]) && m.index - k < 2) k--; ks.push(k); }
      for (const k of ks) if (k > 0 && k < n) cuts.push({ x: at(k), o });
    }
    const gut = [];
    for (const c of cuts.sort((a, b) => a.x - b.x)) {
      const g = gut.find(g => Math.abs(g.x - c.x) < tol);
      if (g) { g.xs.push(c.x); g.os.add(c.o); g.x = g.xs.reduce((a, b) => a + b) / g.xs.length; } else gut.push({ x: c.x, xs: [c.x], os: new Set([c.o]) });
    }
    // strongest first; a label is at least 30 % of the width, so a weaker gap closer than that to a kept one is noise
    // (a cut's x is estimated from character counts, and blank space inside a joined line throws it off)
    const G = [];
    for (const g of gut.filter(g => g.os.size >= 2).sort((a, b) => b.os.size - a.os.size)) if (G.every(x => Math.abs(x - g.x) > W * 0.3)) G.push(g.x);
    if (!G.length) return raw;
    const lerp = (p, q, f) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
    const out = [];
    for (const o of L) {
      const t = o.t, n = t.length, fs = [];
      for (const g of G) if (g > o.x0 + tol && g < o.x1 - tol) {
        let k = Math.round(n * (g - o.x0) / (o.x1 - o.x0));
        const sp = [k, k - 1, k + 1, k - 2, k + 2, k - 3, k + 3].find(j => j > 0 && j < n && t[j] === ' ');   // a word break near the gap
        if (sp != null) k = sp; fs.push(k);
      }
      if (!fs.length) { out.push(o.l); continue; }
      const b = o.l.box, cut = [0, ...fs, n];
      for (let i = 0; i < cut.length - 1; i++) {
        const txt = t.slice(cut[i], cut[i + 1]).trim(); if (!txt) continue;
        const f0 = cut[i] / n, f1 = cut[i + 1] / n;
        out.push({ ...o.l, text: txt, box: [lerp(b[0], b[1], f0), lerp(b[0], b[1], f1), lerp(b[3], b[2], f1), lerp(b[3], b[2], f0)] });
      }
    }
    return out;
  }
  function split(rawLines) {
    rawLines = unmerge(rawLines || []);
    const L = (rawLines || []).filter(l => l && l.text && String(l.text).trim() && l.box).map(l => {
      const xs = l.box.map(p => p[0]), ys = l.box.map(p => p[1]);
      return { l, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), h: hgt(l.box), t: norm(l.text) };
    });
    const whole = () => [{ lines: rawLines || [], box: bbox(L) }];
    if (L.length < 4) return whole();
    const hs = L.map(o => o.h).sort((a, b) => a - b), med = hs[Math.floor(hs.length / 2)];
    const big = o => o.h >= Math.max(med * 1.8, hs[hs.length - 1] * 0.22);
    const priceNum = o => /\d{2,}/.test(o.t.replace(/\b\d+\s*%/g, '')) && !/^\s*(dm|mrp)\b/i.test(o.t);
    // headline pieces on one row ("₹", "449", "Only", "Off" boxes) become one anchor; two prices never merge
    let A = L.filter(big).map(o => ({ ...o, parts: [o], num: priceNum(o) }));
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < A.length && !again; i++) for (let j = i + 1; j < A.length && !again; j++) {
        const a = A[i], b = A[j];
        if (a.num && b.num) continue;
        const vo = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0), gap = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1);
        const vgap = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1), ho = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
        const sameRow = vo > Math.min(a.y1 - a.y0, b.y1 - b.y0) * 0.3 && gap < Math.max(a.h, b.h) * 0.9;
        const stacked = ho > 0 && vgap < Math.min(a.h, b.h) * 0.6;   // "BUY 1 GET 1" over "FREE"
        if (sameRow || stacked) {
          A[i] = { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), h: Math.max(a.h, b.h), parts: a.parts.concat(b.parts), num: a.num || b.num };
          A.splice(j, 1); again = true;
        }
      }
    }
    if (A.length < 2) return whole();
    // a big line with no price next to a priced headline is not a label of its own (e.g. "DMART MEGA SAVINGS")
    if (A.filter(a => a.num).length < 2 && A.length < 3) return whole();
    const inA = new Set(A.flatMap(a => a.parts));
    const G = A.map(a => ({ a, mem: a.parts.slice() }));
    for (const o of L) {
      if (inA.has(o)) continue;
      let best = null;
      for (const g of G) {
        const a = g.a, s = a.y1 - a.y0;
        const dx = Math.max(0, Math.max(a.x0, o.x0) - Math.min(a.x1, o.x1)) / s;
        const below = o.y0 >= a.y0 - s * 0.2, dyRaw = Math.max(0, Math.max(a.y0, o.y0) - Math.min(a.y1, o.y1)) / s;
        const dy = dyRaw * (below ? 0.55 : 1.6);
        const cxo = (o.x0 + o.x1) / 2, inCol = cxo >= a.x0 - s * 0.5 && cxo <= a.x1 + s * 2.5;   // text under / right of the headline
        const cost = dx * 1.4 + dy + (inCol ? 0 : 0.6);
        if (!best || cost < best.cost) best = { g, cost };
      }
      if (best && best.cost < 6) best.g.mem.push(o);
    }
    return G.map(g => ({ lines: g.mem.sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0).map(o => o.l), box: bbox(g.mem) }));
  }
  function bbox(M) { return M.length ? [Math.min(...M.map(o => o.x0)), Math.min(...M.map(o => o.y0)), Math.max(...M.map(o => o.x1)), Math.max(...M.map(o => o.y1))] : [0, 0, 0, 0]; }
  // the label the shopper aimed at: the one under the point (cx, cy), else the nearest
  function pick(groups, cx, cy) {
    let best = 0, bd = Infinity;
    groups.forEach((g, i) => {
      const [x0, y0, x1, y1] = g.box, dx = Math.max(x0 - cx, 0, cx - x1), dy = Math.max(y0 - cy, 0, cy - y1);
      const d = Math.hypot(dx, dy) - (x1 - x0) * (y1 - y0) * 1e-9;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  // Learn from what the shopper actually saved.
  function learn(memory, result, item) {
    memory = memory || {}; memory.names = memory.names || []; memory.priceWords = memory.priceWords || [];
    if (!result) return memory;
    if (result._ocrName && item.name && key(item.name) !== key(result._ocrName) && !result.learnedName) {
      memory.names = memory.names.filter(n => sim(n.ocr, result._ocrName) < 0.9);
      memory.names.unshift({ ocr: result._ocrName, name: item.name });
      memory.names = memory.names.slice(0, 400);
    }
    if (item.price !== result.price && result._cands) {
      const hit = result._cands.find(c => near(c.val, item.price, 0.01));
      if (hit) {
        const w = hit.before.split(/\d/).pop().replace(RUPEE_JUNK, ' ').toLowerCase().replace(/[^a-z ]/g, ' ').trim().split(/\s+/).slice(-2).join(' ');
        if (w.length >= 3 && !/mrp/.test(w) && !memory.priceWords.includes(w) && !PRICE_WORDS.includes(w)) memory.priceWords.push(w);
      }
    }
    return memory;
  }

  root.parseLabel = parse;
  root.learnLabel = learn;
  root.splitLabels = split;
  root.pickLabel = pick;
  if (typeof module !== 'undefined') module.exports = { parse, learn, split, pick };
})(typeof self !== 'undefined' ? self : globalThis);
