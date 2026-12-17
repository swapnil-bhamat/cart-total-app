// Shopping list engine (offline, no DOM: runs in the browser and in Node for the tests).
//
// 1. parseLines(text) splits a typed or pasted list into entries {name, q, u}: u is 'pc' | 'g' | 'ml'
//    (kg and litres are stored as g / ml). "Butter - 500gm" → 500 g · "Shampoo - 2" → 2 pc ·
//    "Maggi 70g x 4" → 4 pc of "Maggi 70g" · "दूध 1 लीटर" → 1000 ml. Devanagari digits and Hindi/Marathi units work.
// 2. score(entryName, itemName) → 0..1: how well a scanned product name fits a list entry. Words are mapped to
//    concepts through a small English / Hinglish / Hindi / Marathi word list (butter = मक्खन = लोणी), and OCR typos
//    ("Buttr") still match. ≥ SURE ticks the entry by itself; ≥ ASK asks the shopper; below that it's an extra.
// 3. pack(name) reads the pack size from a product name ("5 kg", "2 x 500 g") so "Wheat - 10kg" counts two 5 kg bags.
// 4. got(entry, items) / remain(entry, items) count what the cart holds for an entry; cost(entry, ref, need)
//    estimates the price of what's still to buy from a past purchase (a history line {name, price, unit, qty, qu, cost}).
// 5. fromOCR(lines) turns the reader's lines from a photo of a paper list ({text, box:[[x,y]×4]}) into one item per line:
//    boxes on the same row are joined left to right ("Butter" + "500gm"), a wide gap starts another item (lists written
//    in two columns), headings ("Shopping list", "यादी") are dropped. The text goes to the paste box to check, not straight in.
//
// ShopList = {parseLines, parseLine, score, pack, got, remain, cost, fmt, fromOCR, SURE, ASK}
(function (root) {
  const SURE = 0.85, ASK = 0.5;
  const DEV = '०१२३४५६७८९';
  const digits = s => String(s || '').replace(/[०-९]/g, d => DEV.indexOf(d));
  // Devanagari spelling variants: nukta and chandrabindu don't change the word
  const norm = s => digits(s).toLowerCase().normalize('NFC').replace(/़/g, '').replace(/ँ/g, 'ं')
    .replace(/[^a-z0-9ऀ-ॿ.%]+/g, ' ').replace(/(^|\s)\.+|\.+(\s|$)/g, ' ').trim();

  // ---- word list: each group is one thing to buy ----
  const GROUPS = [
    'milk doodh dudh दूध', 'butter makhan makkhan मक्खन मख्खन मखन लोणी loni', 'ghee ghi घी तूप toop tup',
    'curd dahi yogurt yoghurt दही', 'paneer panir पनीर', 'cheese चीज़ चीज',
    'wheat atta aata flour gehu gehun gahu कणिक गेहूं गेहूँ गहू आटा पीठ', 'rice chawal chaval tandul चावल तांदूळ basmati',
    'sugar chini cheeni shakkar sakhar चीनी शक्कर साखर', 'salt namak meeth नमक मीठ', 'jaggery gud gur gul गुड़ गुड गूळ',
    'tea chai chaha चाय चहा', 'coffee कॉफी कॉफ़ी', 'oil tel तेल', 'dal daal dhal lentil lentils दाल डाळ',
    'toor tur arhar tuvar तूर तुअर अरहर', 'moong mung मूंग मूग', 'chana chickpea chickpeas chole harbhara चना चणा हरभरा छोले',
    'besan बेसन', 'poha pohe पोहा पोहे', 'rava rawa suji sooji semolina रवा सूजी', 'maida मैदा',
    'onion onions pyaz pyaaz kanda प्याज कांदा', 'potato potatoes aloo alu batata आलू बटाटा', 'tomato tomatoes tamatar टमाटर टोमॅटो',
    'garlic lahsun lehsun lasun लहसुन लसूण', 'ginger adrak aale अदरक आले', 'chilli chili chillies mirchi mirch मिर्च मिर्ची मिरची',
    'turmeric haldi halad हल्दी हळद', 'coriander dhania dhaniya kothimbir धनिया कोथिंबीर', 'cumin jeera jira jire जीरा जिरे',
    'mustard rai sarson mohri राई सरसों मोहरी', 'egg eggs anda ande andi अंडा अंडे अंडी', 'bread ब्रेड',
    'biscuit biscuits cookies cookie बिस्किट बिस्कीट', 'noodles noodle maggi नूडल्स', 'soap sabun saban साबुन साबण',
    'shampoo शैम्पू शॅम्पू शाम्पू', 'toothpaste मंजन टूथपेस्ट', 'detergent surf ariel tide डिटर्जेंट',
    'dishwash vim pril बर्तन भांडी', 'banana bananas kela kele केला केले केळी', 'apple apples seb सेब सफरचंद',
    'water pani पानी पाणी', 'juice ज्यूस जूस', 'ketchup sauce सॉस', 'pickle achar achaar अचार लोणचे',
    'peanut peanuts groundnut moongphali shengdana मूंगफली शेंगदाणे', 'cashew cashews kaju काजू', 'almond almonds badam बादाम बदाम',
    'raisin raisins kishmish manuka किशमिश मनुका', 'masala मसाला', 'spinach palak पालक', 'okra bhindi bhendi भिंडी भेंडी',
    'brinjal eggplant baingan vangi बैंगन वांगी', 'cabbage पत्तागोभी कोबी', 'cauliflower gobi फूलगोभी फ्लॉवर', 'lemon lemons nimbu limbu नींबू लिंबू',
    'coconut nariyal naral नारियल नारळ', 'vinegar सिरका', 'honey shahad madh शहद मध', 'jam जैम', 'chocolate chocolates चॉकलेट',
  ];
  const PHRASES = [['washing powder', 'detergent'], ['gram flour', 'besan'], ['tooth paste', 'toothpaste'], ['dish wash', 'dishwash'],
    ['ground nut', 'peanut'], ['bathing bar', 'soap'], ['beauty bar', 'soap'], ['hand wash', 'soap'], ['lady finger', 'okra'], ['ladies finger', 'okra'], ['pav bhaji', 'masala'],
    ['dairy milk', 'chocolate']];   // brand names that contain a grocery word (Cadbury Dairy Milk is not milk)
  const CONCEPT = new Map(), WORDS = new Map();
  for (const g of GROUPS) { const ws = norm(g).split(' '), c = ws[0]; WORDS.set(c, ws); for (const w of ws) CONCEPT.set(w, c); }

  // ---- units ----
  const UNITS = [
    [/^(kg|kgs|kilo|kilos|kilogram|kilograms|किलो|किलोग्राम|किग्रा)$/, 'g', 1000], [/^(g|gm|gms|gram|grams|gr|ग्राम|ग्रॅम|ग्रा)$/, 'g', 1],
    [/^(l|ltr|ltrs|litre|litres|liter|liters|lit|लीटर|लिटर|ली)$/, 'ml', 1000], [/^(ml|mls|मिली|मि\.?ली)$/, 'ml', 1],
    [/^(pc|pcs|piece|pieces|nos|no|pack|packs|packet|packets|pkt|pkts|bottle|bottles|bar|bars|नग|पाकीट|पैकेट|पॅकेट)$/, 'pc', 1],
    [/^(dozen|dz|doz|दर्जन|डझन)$/, 'pc', 12]];
  const unitOf = w => { for (const [re, u, k] of UNITS) if (re.test(w)) return { u, k }; return null; };
  const NUM = '(\\d+(?:\\.\\d+)?|\\d+\\/\\d+|½|¼|¾|आधा|अर्धा|पाव)';
  const numOf = s => s === '½' || s === 'आधा' || s === 'अर्धा' ? 0.5 : s === '¼' || s === 'पाव' ? 0.25 : s === '¾' ? 0.75
    : s.includes('/') ? (([a, b]) => b ? a / b : 0)(s.split('/').map(Number)) : parseFloat(s);
  const UNIT_WORD = '([a-z\\u0900-\\u097f.]+)';
  const AMT_RE = new RegExp(NUM + '\\s*' + UNIT_WORD, 'gi');

  // first amount-with-unit in a string: {q, u, at, len} (q in g / ml / pc)
  function amount(s, units) {
    AMT_RE.lastIndex = 0; let m;
    while ((m = AMT_RE.exec(s))) { const un = unitOf(m[2].toLowerCase().replace(/\.$/, '')); if (un && (!units || units.includes(un.u))) return { q: numOf(m[1]) * un.k, u: un.u, at: m.index, len: m[0].length }; }
    return null;
  }

  // ---- list lines ----
  function parseLines(text) {
    const out = [];
    for (let raw of digits(text).split(/\r?\n|;|,(?!\d)/)) { const e = parseLine(raw); if (e) out.push(e); }
    return out;
  }
  function parseLine(raw) {
    let s = digits(raw).replace(/^\s*(?:[-•*·▪●–—]+|\d+[.)])\s+/, '').replace(/[\[\]{}]/g, ' ').trim();
    if (!s) return null;
    let q = null, u = 'pc';
    const take = (re) => { const m = s.match(re); if (!m) return null; s = (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).trim(); return m; };
    // a separate count: "x4", "× 4", "- 4", "(4)", "4 pcs" at the end, or "4 x" / "4 " at the start
    let m = take(/(?:[x×*]|\s[-–:]|^[-–:])\s*(\d+)\s*(?:pcs?|nos?|packets?|packs?|नग)?\s*$/i) || take(/\(\s*(\d+)\s*(?:pcs?|nos?)?\s*\)\s*$/i)
      || take(/\s(\d+)\s*(?:pcs?|nos?|packets?|packs?|नग)\s*$/i);
    if (m) q = +m[1];
    else if ((m = s.match(/^(\d+)\s*(?:[x×*]\s*|pcs?\s+|nos?\s+)?(?=[^\d\s.\/])/i)) && !amount(s.slice(0, m[0].length + 12))) { q = +m[1]; s = s.slice(m[0].length).trim(); }
    if (q == null) {
      // the amount to buy: "500gm", "10 kg", "1 लीटर", "2 dozen", "आधा किलो"
      const a = amount(s);
      if (a) { q = a.q; u = a.u; s = (s.slice(0, a.at) + ' ' + s.slice(a.at + a.len)).trim(); }
    }
    s = s.replace(/^[\s\-–:,.]+|[\s\-–:,.(]+$/g, '').replace(/\s{2,}/g, ' ').replace(/\s+-\s*$/, '');
    if (!s || !/[a-zऀ-ॿ]/i.test(s)) return null;
    return { name: s.charAt(0).toUpperCase() + s.slice(1), q: q > 0 ? q : 1, u };
  }
  const fmt = (q, u) => u === 'pc' ? (q === 1 ? '' : `${+q.toFixed(2)}`) : u === 'g' ? (q >= 1000 ? `${+(q / 1000).toFixed(2)} kg` : `${+q.toFixed(0)} g`)
    : (q >= 1000 ? `${+(q / 1000).toFixed(2)} L` : `${+q.toFixed(0)} ml`);

  // ---- matching ----
  const STOP = new Set(['the', 'and', 'of', 'for', 'with', 'pack', 'new', 'fresh', 'premium', 'pure', 'pouch', 'jar', 'bottle', 'refill',
    'combo', 'free', 'off', 'mrp', 'rs', 'only', 'pcs', 'pc', 'kg', 'g', 'gm', 'ml', 'l', 'ltr', 'x']);
  function words(s) {
    let t = ' ' + norm(s) + ' ';
    for (const [p, c] of PHRASES) t = t.split(' ' + p + ' ').join(' ' + c + ' ');
    return t.trim().split(' ').filter(w => w && !STOP.has(w) && !/^[\d.%\/]+$/.test(w) && !/^\d+(?:\.\d+)?[a-z]+$/.test(w) && w.length > 1);
  }
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let p = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const c = [i]; let lo = i; for (let j = 1; j <= b.length; j++) { c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); lo = Math.min(lo, c[j]); } if (lo > max) return max + 1; p = c; }
    return p[b.length];
  }
  // OCR damage rarely hits the first letter; requiring it keeps "teeth" from matching "meeth" (salt)
  const near = (a, b) => { if (a === b) return true; const n = Math.min(a.length, b.length); if (n < 4 || a[0] !== b[0]) return false;
    if (n >= 5 && (a.startsWith(b) || b.startsWith(a))) return true; return lev(a, b, n >= 7 ? 2 : 1) <= (n >= 7 ? 2 : 1); };
  // concept of a word, also for OCR-damaged words ("buttr" → butter)
  function conceptOf(w) { if (CONCEPT.has(w)) return CONCEPT.get(w); if (w.length < 4) return null; for (const [k, c] of CONCEPT) if (k.length >= 4 && near(w, k)) return c; return null; }
  function score(entry, item) {
    const E = words(entry), I = words(item);
    if (!E.length || !I.length) return 0;
    const Ic = new Set(I.map(conceptOf).filter(Boolean));
    let sum = 0;
    for (const w of E) {
      const c = conceptOf(w);
      if (I.includes(w) || (c && Ic.has(c))) sum += 1;
      else if (I.some(x => near(w, x))) sum += 0.8;
    }
    let s = sum / E.length;
    // the product is also something else that the entry doesn't mention: "Peanut butter" for "Butter"
    const Ec = new Set(E.map(conceptOf).filter(Boolean));
    if (s > 0 && Ec.size && [...Ic].some(c => !Ec.has(c))) s -= 0.2;
    return Math.max(0, Math.min(1, s));
  }

  // ---- pack size and progress ----
  function pack(name) {
    const s = digits(name).toLowerCase();
    const m = s.match(/(\d+)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*([a-zऀ-ॿ]+)/);
    if (m) { const un = unitOf(m[3]); if (un && un.u !== 'pc') return { q: +m[1] * +m[2] * un.k, u: un.u }; }
    const a = amount(s.replace(/(\d)[oO](?=\d|\s*(?:g|gm|ml|kg|l)\b)/g, '$10'), ['g', 'ml']);   // OCR: "2o0ml"
    return a && a.q > 0 ? { q: a.q, u: a.u } : null;
  }
  // how much of the entry the cart items cover, in the entry's unit (Infinity: bought, size unknown)
  // item: {name, qty, qu, unit} as in the cart (unit = price basis pc | kg | l | dz; qu = quantity unit, dz = 12 pc)
  function got(entry, items) {
    let n = 0;
    for (const it of items) {
      const loose = (it.unit || 'pc') !== 'pc', qu = it.qu || it.unit || 'pc';
      if (qu === 'dz') { if (entry.u !== 'pc') { n = Infinity; continue; } n += 12 * (it.qty || 0); continue; }   // bananas by the dozen
      if (entry.u === 'pc') { n += loose ? 1 : (it.qty || 1); continue; }
      if (loose) { const dim = qu === 'kg' || qu === 'g' ? 'g' : 'ml'; if (dim !== entry.u) { n = Infinity; continue; } n += (qu === 'kg' || qu === 'l' ? 1000 : 1) * (it.qty || 0); continue; }
      const p = pack(it.name || '');
      if (!p || p.u !== entry.u) { n = Infinity; continue; }
      n += p.q * (it.qty || 1);
    }
    return n;
  }
  const remain = (entry, items) => { const g = got(entry, items); return g >= entry.q * 0.98 ? 0 : entry.q - g; };
  // price of `need` (entry units) going by one past purchase
  function cost(entry, ref, need) {
    if (!ref || ref.price == null || !(need > 0)) return 0;
    const loose = (ref.unit || 'pc') !== 'pc';
    if (ref.unit === 'dz') return entry.u === 'pc' ? ref.price * need / 12 : ref.price;
    if (entry.u === 'pc') return (loose ? (ref.cost || ref.price) : ref.price) * need;
    if (loose) return ref.price * need / 1000;
    const p = pack(ref.name || '');
    return ref.price * (p && p.u === entry.u ? Math.ceil(need / p.q - 0.02) : 1);
  }

  // ---- a photo of a paper list ----
  const HEAD = /^(my\s*)?(shopping|grocery|grocerry|kirana|monthly)?\s*(list|items?)$|^(सामान|किराना|किराणा|खरेदी|बाजार|मासिक)?\s*(की\s*)?(सूची|लिस्ट|यादी)$|^(सामान|किराना|किराणा)$/i;
  function fromOCR(lines) {
    const L = (lines || []).filter(l => l && l.text && l.text.trim() && l.box).map(l => {
      const xs = l.box.map(p => p[0]), ys = l.box.map(p => p[1]);
      return { t: l.text.trim(), x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    });
    if (!L.length) return '';
    const x0 = Math.min(...L.map(l => l.x0)), W = Math.max(1, Math.max(...L.map(l => l.x1)) - x0);
    L.sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
    const rows = [];
    for (const l of L) {   // same row: overlaps a recent row by half the smaller height
      const r = rows.slice(-3).find(r => Math.min(r.y1, l.y1) - Math.max(r.y0, l.y0) > 0.5 * Math.min(r.y1 - r.y0, l.y1 - l.y0));
      if (r) { r.ls.push(l); r.y0 = Math.min(r.y0, l.y0); r.y1 = Math.max(r.y1, l.y1); } else rows.push({ y0: l.y0, y1: l.y1, ls: [l] });
    }
    const out = [];
    for (const r of rows) {
      r.ls.sort((a, b) => a.x0 - b.x0);
      let cur = [r.ls[0]];
      for (const l of r.ls.slice(1)) { if (l.x0 - cur[cur.length - 1].x1 > 0.2 * W) { out.push(cur); cur = []; } cur.push(l); }
      out.push(cur);
    }
    const res = [];
    for (const c of out) {
      let t = fixDigits(c.map(l => l.t).join(' ').replace(/[✓✔☐☑□■▢○●]/g, ' ').replace(/\s{2,}/g, ' ').trim());
      // two columns the reader joined into one line: "Rice 5kg Oil 1 litre" → split after the first amount
      if (c[c.length - 1].x1 - c[0].x0 > 0.5 * W) for (let k = 0; k < 3; k++) {
        const a = amount(t); if (!a) break; const end = a.at + a.len, rest = t.slice(end);
        if (!words(rest).length || !/[a-zऀ-ॿ]{3}/i.test(rest)) break;
        res.push(t.slice(0, end).trim()); t = rest.replace(/^[\s,;:\-–]+/, '');
      }
      res.push(t);
    }
    return res.map(snap).filter(t => t && !HEAD.test(norm(t)) && !HEAD.test(norm(t).replace(/[ढड]/g, 'द')) && parseLine(t)).join('\n');
  }
  // Devanagari names: the reader drops vowel signs and mixes द / ढ / ड (दूध → दध, कांदा → कांढा). A word whose consonant
  // skeleton matches exactly one word of the word list is replaced by it; anything else is left for the shopper to fix.
  const skel = w => w.normalize('NFC').replace(/[\u0900-\u0903\u093a-\u094f\u0951-\u0957\u0962\u0963]/g, '').replace(/[ढड]/g, 'द');
  const SKEL = new Map();
  for (const g of GROUPS) for (const w of g.split(' ')) if (/[ऀ-ॿ]/.test(w)) { const k = skel(w); if (k.length >= 2) (SKEL.get(k) || SKEL.set(k, new Set()).get(k)).add(w); }
  const snap = t => t.replace(/[ऀ-ॿ]+/g, w => { if (CONCEPT.has(norm(w))) return w.replace(/़/g, ''); const c = SKEL.get(skel(w)); return c && c.size === 1 ? [...c][0] : w; });
  // handwriting: next to a unit the reader often sees letters for digits ("skg" = 5kg, "i dozen", "। किलो" = 1 किलो)
  const UW = 'kgs?|gms?|g|ml|ltrs?|litres?|liters?|lit|l|dozen|doz|dz|pcs?|किलो|ग्राम|ग्रॅम|ग्रा|लीटर|लिटर|मिली|डझन|दर्जन|नग';
  const DIG = { s: '5', S: '5', i: '1', I: '1', l: '1', '|': '1', '।': '1', '丨': '1', o: '0', O: '0', z: '2', Z: '2' };
  function fixDigits(t) {
    return t.replace(new RegExp('\\s*[।丨|]\\s*(?=(?:' + UW + ')(?![a-z]))', 'gi'), ' 1 ')
      .replace(new RegExp('(^|[\\s\\-–:])([0-9sSiIlLoOzZ]{1,4})\\s*(' + UW + ')(?![a-zऀ-ॿ])', 'g'), (m, p, d, u) => /\d/.test(d) || d.length === 1 ? p + d.replace(/./g, ch => DIG[ch] || ch) + (/^[a-z]{1,3}$/i.test(u) ? '' : ' ') + u : m)
      .replace(/(\s[x×*]\s*)([sSiIlzZ|])$/, (m, x, d) => x + DIG[d]);
  }

  root.ShopList = { parseLines, parseLine, score, pack, got, remain, cost, fmt, fromOCR, words, conceptOf, SURE, ASK };
  if (typeof module !== 'undefined') module.exports = root.ShopList;
})(typeof self !== 'undefined' ? self : globalThis);
