const { parse, learn } = require('../parser.js');
const pad = require('./fixtures/ocr-node.json'), br = require('./fixtures/ocr-browser.json');

// expected: [price, mrp, offer?, nameMustContain?]
const REAL = {
  basketball: [299, 333, '0', 'basket'], clipbag: [59, 66, '0'], colgate_bogo: [390, 390, '1:1', 'colgate'],
  parachute: [134, 145, '0', 'parachute'], slate: [165, 234, '0', 'slate'], surf: [570, 805, '0', 'surf'],
  toy_dimpy: [185, 235, '0', 'dimpy'], toy_doll: [349, 449, '0', 'doll'], toy_husky: [199, 349, '0', 'husky'],
  toy_teddy: [279, 379, '0', 'teddy'], wide_parachute: [134, 145, '0', 'parachute'],
  heater_bajaj: [449, 890, '0', 'bajaj'], heater_crompton1: [399, 950], heater_crompton2: [499, 1020],
};
const HARD = new Set(['heater_bajaj', 'heater_crompton1', 'heater_crompton2']); // price unreadable (glare): must NOT be "sure"

// synthetic label builder: [text, height, x?, width?] stacked top→bottom
function lab(rows) {
  let y = 0;
  return rows.map(([text, h = 40, x = 20, w = 400, mean = 0.95]) => { const b = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; y += h + 8; return { text, box: b, mean }; });
}
const SYN = [
  ['name at bottom, only', lab([['₹ 99', 160, 40, 200], ['Only', 35, 250, 80], ['MRP ₹ 120/-', 40], ['Tata Salt 1 kg', 45]]), [99, 120, '0', 'tata salt']],
  ['our price + save, name top', lab([['Fortune Sunflower Oil 1 L', 45], ['MRP ₹ 299', 38], ['OUR PRICE ₹ 245', 60], ['Save ₹ 54', 30]]), [245, 299, '0', 'fortune']],
  ['percent off only', lab([['20% OFF', 150], ['Lakme Face Wash 100 ml', 42], ['MRP ₹ 500', 38]]), [400, 500, '0', 'lakme']],
  ['save + deal price, name middle', lab([['Save ₹ 30', 120], ['Aashirvaad Atta 5 kg', 45], ['MRP ₹ 280', 38], ['Deal Price ₹ 250', 40]]), [250, 280, '0', 'aashirvaad']],
  ['2 for 99', lab([['2 for ₹ 99', 150], ['Maggi Noodles 70 g', 42], ['MRP ₹ 56', 36]]), [49.5, 56, '0', 'maggi']],
  ['B2G1 name middle', lab([['BUY 2 GET 1 FREE', 110], ['Dove Soap 100 g', 44], ['MRP ₹ 65/-', 38]]), [65, 65, '2:1', 'dove']],
  ['off + per kg noise', lab([['Daawat Basmati Rice 5 kg', 44], ['₹ 60 OFF', 150], ['MRP ₹ 560', 38], ['₹ 100 per kg', 26]]), [500, 560, '0', 'daawat']],
  ['M.R.P. Rs. + special price', lab([['Special Price 449', 90], ['M.R.P. Rs. 599.00', 34], ['Philips Trimmer BT1232', 42]]), [449, 599, '0', 'philips']],
  ['₹ read as 2 (2279)', lab([['2279', 170, 40, 220], ['Only', 34, 270, 80], ['Rainbow Teddy', 44], ['MRP 379/-', 36]]), [279, 379, '0', 'teddy']],
  ['selling price decimals', lab([['Disney 2 In 1 Slate', 40], ['MRP ₹ 234/-', 36], ['Selling Price ₹ 165.00', 44], ['(Inclusive of all Taxes)', 20]]), [165, 234, '0', 'slate']],
  ['wrapped 2-line name at bottom', lab([['₹ 1,299', 160, 40, 260], ['Only', 34, 310, 80], ['MRP ₹ 1,999', 38], ['Prestige Omega Deluxe', 44], ['Fry Pan 24 cm', 44]]), [1299, 1999, '0', 'fry pan']],
  ['hindi junk + flat off', lab([['₹ 40 Off', 150], ['RRअजसट(20', 40, 20, 400, 0.45], ['Dettol Liquid 500 ml', 42], ['MRP 210 DMart Price 170', 40]]), [170, 210, '0', 'dettol']],
  ['side-by-side mrp/price', lab([['Red Label Tea 500 g', 44], ['MRP 315   Our Price 289', 40]]), [289, 315, '0', 'red label']],
  ['zeros read as letters in size', lab([['ParachuteCoconutOil2o0ml', 44], ['MRP ₹ 145', 40], ['₹ 134', 150, 40, 200], ['Only', 40, 250, 80]]), [134, 145, '0', 'oil 200 ml']],
  ['only price no mrp words around', lab([['Rs. 35', 140], ['Only', 30], ['Parle-G Biscuit 250 g', 40], ['M.R.P. 40', 34]]), [35, 40, '0', 'parle']],
];

let pass = 0, total = 0;
function check(label, r, e, hard) {
  total++;
  let ok;
  if (hard) ok = !r.sure;
  else ok = r.price === e[0] && r.mrp === e[1] && (!e[2] || r.offer === e[2]) && (!e[3] || r.name.toLowerCase().includes(e[3]));
  if (ok) pass++;
  const nm = r.name.length > 34 ? r.name.slice(0, 33) + '…' : r.name;
  console.log(`${ok ? 'OK ' : 'XX '}${label.padEnd(34)} ₹${r.price} mrp ${r.mrp} ${r.offer !== '0' ? r.offer + ' ' : ''}${r.sure ? 'sure' : 'CHECK'} | ${nm} | ${r.why}${r.alts.length ? ' | alts ' + r.alts.map(a => a.price).join(',') : ''}`);
}
console.log('--- real labels, OCR in node ---');
for (const [k, e] of Object.entries(REAL)) check(k, parse(pad[k + '.jpg'].texts || pad[k + '.jpg']), e, HARD.has(k));
console.log('--- real labels, OCR in browser ---');
for (const [k, e] of Object.entries(REAL)) check(k, parse(br[k]), e, HARD.has(k));
console.log('--- synthetic formats ---');
for (const [k, lines, e] of SYN) check(k, parse(lines), e);

console.log('--- loose items priced per kg / litre ---');
// [label, lines, price per unit, unit, mrp, nameMustContain]
const LOOSE = [
  ['wheat ₹15/kg', lab([['Sharbati Wheat', 44], ['₹ 15 /kg', 150]]), 15, 'kg', null, 'wheat'],
  ['per kg words', lab([['Toor Dal Loose', 44], ['Rs. 142 per kg', 120]]), 142, 'kg', null, 'toor'],
  ['per 100 g', lab([['Cashew W320', 44], ['₹ 95 per 100 g', 120]]), 950, 'kg', null, 'cashew'],
  ['oil per litre + MRP/kg', lab([['Groundnut Oil Loose', 44], ['MRP ₹ 210 /ltr', 36], ['₹ 185 /ltr', 130]]), 185, 'l', 210, 'groundnut'],
  ['hindi प्रति किलो', lab([['Sugar', 44], ['₹ 46 प्रति किलो', 130]]), 46, 'kg', null, 'sugar'],
  ['per dozen', lab([['Banana Robusta', 44], ['₹ 48 /dozen', 130]]), 48, 'dz', null, 'banana'],
  ['marathi प्रति डझन + MRP/dz', lab([['केळी', 44], ['MRP ₹ 60/dz', 36], ['₹ 50 प्रति डझन', 130]]), 50, 'dz', 60, 'केळी'],
];
for (const [k, lines, p, u, mrp, nm] of LOOSE) {
  const r = parse(lines); total++;
  const ok = r.price === p && r.unit === u && r.mrp === mrp && r.name.toLowerCase().includes(nm);
  if (ok) pass++;
  console.log(`${ok ? 'OK ' : 'XX '}${k.padEnd(34)} ₹${r.price}/${r.unit} mrp ${r.mrp} ${r.sure ? 'sure' : 'CHECK'} | ${r.name} | ${r.why}`);
}
{ // the back of a pack (no shelf label): only the printed MRP; dates, batch, licence and helpline numbers never
  const PACKS = [
    ['pack: biscuit back (dates, FSSAI, helpline)', ['Parle-G Original Gluco Biscuits', 'Net Wt. 250 g', 'MRP ₹ 25.00 (Incl. of all taxes)', 'Unit Sale Price ₹ 0.10/g', 'Pkd. 05/2026  Batch No. B2345', 'Best before 6 months from packaging', 'FSSAI Lic. No. 10012022000123', 'Customer care 1800 266 1919'], 25, true, 'parle'],
    ['pack: oil, USP per 100 ml is not a loose rate', ['Fortune Sunflower Oil', 'Net Qty: 1 L', 'M.R.P. Rs. 189.00 incl. of all taxes', 'USP: Rs 18.90 per 100 ml', 'Mfd: 12/2025', 'Use by 9 months'], 189, true, 'fortune'],
    ['pack: Hindi अधिकतम खुदरा मूल्य', ['टाटा नमक', 'शुद्ध वजन: 1 किग्रा', 'अधिकतम खुदरा मूल्य ₹ 28.00 (सभी करों सहित)', 'पैक तिथि: 10/2026', 'बैच संख्या T123'], 28, true, 'टाटा'],
    ['pack: no MRP → no price, not a date', ['Ingredients: Wheat flour, sugar, edible oil', 'Allergen: contains wheat', 'Mfd 12/2025 batch 5567'], null, false, ''],
  ];
  for (const [k, ls, p, sure, nm] of PACKS) {
    const r = parse(ls.map((text, i) => ({ text, mean: 0.93, box: [[0, i * 40], [500, i * 40], [500, i * 40 + 30], [0, i * 40 + 30]] }))); total++;
    const ok = r.price === p && r.sure === sure && (r.price == null || r.mrp === p) && r.name.toLowerCase().includes(nm) && (r.price == null || /pack/.test(r.why));
    if (ok) pass++;
    console.log(`${ok ? 'OK ' : 'XX '}${k.padEnd(34)} ₹${r.price} ${r.sure ? 'sure' : 'CHECK'} | ${r.name} | ${r.why}`);
  }
}
{ // a packed product's "₹100 per kg" small print must not replace its pack price
  const r = parse(lab([['Daawat Basmati Rice 5 kg', 44], ['₹ 60 OFF', 150], ['MRP ₹ 560', 38], ['₹ 100 per kg', 26]])); total++;
  const ok = r.price === 500 && r.unit === 'pc'; if (ok) pass++;
  console.log(`${ok ? 'OK ' : 'XX '}${'pack price beats per-kg footnote'.padEnd(34)} ₹${r.price} ${r.unit}`);
}

console.log('--- learning ---');
const mem = {};
const smart = lab([['Smart Buy ₹ 89', 60], ['Real Fruit Juice 1 L', 42], ['MRP ₹ 110', 38], ['₹ 22 per 100 ml', 24]]);
const r1 = parse(smart, mem);
console.log('before:', r1.price, r1.sure ? 'sure' : 'CHECK', '| alts', r1.alts.map(a => a.price).join(','));
learn(mem, r1, { name: 'Real Fruit Juice Mixed 1 L', price: 89 });
const r2 = parse(lab([['Smart Buy ₹ 129', 60], ['Tropicana Orange 1 L', 42], ['MRP ₹ 150', 38]]), mem);
total++; if (r2.price === 129) pass++; console.log((r2.price === 129 ? 'OK ' : 'XX ') + 'learned price word', JSON.stringify(mem.priceWords), '→', r2.price, r2.why);
const surfR = parse(br.surf, mem); learn(mem, surfR, { name: 'Surf Excel Matic Top Load Liquid 4 kg', price: 570 });
const surf2 = parse(pad['surf.jpg'], mem);
total++; if (surf2.name === 'Surf Excel Matic Top Load Liquid 4 kg') pass++;
console.log((surf2.name === 'Surf Excel Matic Top Load Liquid 4 kg' ? 'OK ' : 'XX ') + 'learned name: different garbled read →', surf2.name);

console.log('--- shopping list ---');
const L = require('../list.js');
const ok = (name, cond, got) => { total++; if (cond) pass++; console.log((cond ? 'OK ' : 'XX ') + name + (cond ? '' : '  got ' + JSON.stringify(got))); };
const PL = [['Butter - 500gm', 'Butter', 500, 'g'], ['Wheat - 10kg', 'Wheat', 10000, 'g'], ['Shampoo - 2', 'Shampoo', 2, 'pc'],
  ['दूध 1 लीटर', 'दूध', 1000, 'ml'], ['Maggi 70g x 4', 'Maggi 70g', 4, 'pc'], ['2 x Dove soap', 'Dove soap', 2, 'pc'],
  ['1. Sugar 2 kg', 'Sugar', 2000, 'g'], ['• Eggs - 1 dozen', 'Eggs', 12, 'pc'], ['आधा किलो तूप', 'तूप', 500, 'g'],
  ['Toor dal ½ kg', 'Toor dal', 500, 'g'], ['शैम्पू (२)', 'शैम्पू', 2, 'pc'], ['Coconut oil', 'Coconut oil', 1, 'pc']];
for (const [t, n, q, u] of PL) { const e = L.parseLine(t); ok(`list line "${t}"`, e && e.name === n && e.q === q && e.u === u, e); }
const many = L.parseLines('Onions 2kg, Tomatoes 1kg\n\n- Milk\n5');
ok('list paste: commas + lines, junk skipped', many.map(e => e.name).join('|') === 'Onions|Tomatoes|Milk', many);
const SURE = [['Butter', 'Amul Butter 500 g'], ['Butter', 'Amu Buttr 500g'], ['मक्खन', 'Amul Butter'], ['लोणी', 'Amul Butter 100 g'],
  ['Wheat', 'Aashirvaad Shudh Chakki Atta 5 kg'], ['पीठ', 'Chakki Atta 10 kg'], ['साखर', 'Madhur Sugar 1kg'], ['चहा', 'Red Label Tea'],
  ['Toothpaste', 'Colgate Strong Teeth Tooth Paste 200g'], ['Soap', 'Dove Cream Beauty Bathing Bar'], ['Detergent', 'Surf Excel Matic 4 kg'],
  ['Eggs', 'Farm Fresh Anda 6 pcs'], ['Coconut oil', 'Parachute Coconut Oil 200 ml']];
for (const [e, i] of SURE) { const sc = L.score(e, i); ok(`match "${e}" ← "${i}"`, sc >= L.SURE, sc); }
const ASK = [['Butter', 'Peanut Butter Crunchy'], ['Milk', 'Milk Bikis Biscuit'], ['Coconut oil', 'Fortune Soya Oil']];
for (const [e, i] of ASK) { const sc = L.score(e, i); ok(`ask "${e}" ← "${i}"`, sc >= L.ASK && sc < L.SURE, sc); }
const NO = [['Butter', 'Fortune Soya Oil'], ['Salt', 'Colgate Strong Teeth'], ['Shampoo', 'Lux Soap 100 g'], ['Milk', 'Dairy Milk Silk']];
for (const [e, i] of NO) { const sc = L.score(e, i); ok(`no match "${e}" ← "${i}"`, sc < L.ASK, sc); }
const wheat = { name: 'Wheat', q: 10000, u: 'g' }, bag = { name: 'Aashirvaad Atta 5 kg', qty: 1, unit: 'pc', qu: 'pc' };
ok('count up: one 5 kg bag of 10 kg', L.remain(wheat, [bag]) === 5000, L.remain(wheat, [bag]));
ok('count up: two 5 kg bags tick 10 kg', L.remain(wheat, [bag, bag]) === 0);
ok('count up: soap 3 of 5', L.got({ q: 5, u: 'pc' }, [{ name: 'Lux', qty: 2, unit: 'pc' }, { name: 'Dove', qty: 1, unit: 'pc' }]) === 3);
ok('count up: loose 500 g by weight', L.remain({ q: 500, u: 'g' }, [{ name: 'Butter', qty: 0.5, qu: 'kg', unit: 'kg' }]) === 0);
ok('pack size: "2o0ml" OCR, "4 x 70 g"', L.pack('Parachute Oil 2o0ml').q === 200 && L.pack('Maggi 4 x 70 g').q === 280);
ok('estimate: 5 kg left from a ₹250 5 kg bag', L.cost(wheat, { name: 'Atta 5 kg', price: 250, unit: 'pc' }, 5000) === 250);
ok('dozen: 2 dozen on the list, 1 dozen in the cart → 12 left', L.remain({ q: 24, u: 'pc' }, [{ name: 'Banana', qty: 1, qu: 'dz', unit: 'dz' }]) === 12);
ok('dozen: estimate 24 pcs at ₹48/dozen', L.cost({ q: 24, u: 'pc' }, { name: 'Banana', price: 48, unit: 'dz' }, 24) === 96);
{ // a photo of a paper list → one item per line for the paste box
  const bx = (text, x, y, w = 200, h = 30) => ({ text, box: [[x, y], [x + w, y + 2], [x + w, y + h + 2], [x, y + h]] });
  const t = L.fromOCR([bx('Shopping List', 100, 0), bx('Butter', 20, 60, 120), bx('- 500gm', 170, 64, 100), bx('Rice 5kg', 520, 62), bx('साखर', 20, 120, 90),
    bx('1 किलो', 130, 118, 90), bx('Dal 1kg', 520, 121), bx('✓ Soap x5', 20, 180), bx('12/12/26', 520, 182)]);
  ok('paper list: rows joined, two columns split, heading/date/tick dropped', t === 'Butter - 500gm\nRice 5kg\nसाखर 1 किलो\nDal 1kg\nSoap x5', t);
  const one = t => L.fromOCR([bx(t, 0, 0, 900)]);
  ok('paper list: letters read for digits next to a unit (skg, i dozen, । किलो, x s)', one('sugar ikg') === 'sugar 1kg' && one('eggs i dozen') === 'eggs 1 dozen' && one('दाल । किलो') === 'दाल 1 किलो' && one('soap x s') === 'soap x 5' && one('Lays 2s') === 'Lays 2s', [one('sugar ikg'), one('eggs i dozen')]);
  ok('paper list: misread digits right after a dash (Atta-Skg → Atta-5kg), words with dashes stay', one('Atta-Skg') === 'Atta-5kg' && one('Rice - Skg') === 'Rice - 5kg' && one('Coca-Cola 1 l') === 'Coca-Cola 1l', [one('Atta-Skg'), one('Coca-Cola 1 l')]);
  ok('paper list: two columns read as one line are split after the first amount', one('rice skg oil丨litre') === 'rice 5kg\noil 1 litre' && one('Tea powder 250g pack') === 'Tea powder 250g pack', one('rice skg oil丨litre'));
  ok('paper list: Devanagari names snap to the word list (दध → दूध, कांढा → कांदा), unknown words stay', one('दध 2 लीटर') === 'दूध 2 लीटर' && one('कांढा 3 किलो') === 'कांदा 3 किलो' && one('कांद़ा') === 'कांदा' && one('ढाल') === 'दाल' && one('मेथी 1') === 'मेथी 1', [one('दध 2 लीटर'), one('ढाल')]);
  ok('paper list: Marathi heading "खरेदी यादी" dropped, nothing read → empty', L.fromOCR([bx('खरेदी यादी', 0, 0), bx('दूध 1 लीटर', 0, 50)]) === 'दूध 1 लीटर' && L.fromOCR([bx('खरेढ़ी याढ़ी', 0, 0)]) === '' && L.fromOCR([]) === '');
}
ok('estimate: 10 kg loose at ₹40/kg', L.cost(wheat, { name: 'Wheat', price: 40, unit: 'kg' }, 10000) === 400);
(async () => {
  console.log('--- family sync ---');
  const F = require('../family.js');
  const key = F.newKey(), other = F.newKey();
  const url = F.link('https://x.github.io/shelf-scan/', key, 'Asha आई');
  const pl = F.parseLink(url);
  ok('pairing link round-trips key and name (incl. Devanagari)', pl && pl.key === key && pl.name === 'Asha आई', pl);
  ok('random text is not a pairing link', F.parseLink('https://example.com/#x=1') === null);
  const r1 = await F.room(key);
  ok('room is a 64-hex hash, not the key', /^[0-9a-f]{64}$/.test(r1) && !r1.includes(key) && r1 !== await F.room(other));
  const box = await F.seal(key, { t: 'put', items: [{ id: 'a', name: 'Amul Butter' }] });
  ok('sealed message hides the content', !Buffer.from(box).toString('latin1').includes('Butter'));
  ok('sealed message opens with the family key', (await F.open(key, box)).items[0].name === 'Amul Butter');
  let bad = false; try { await F.open(other, box); } catch (e) { bad = true; }
  ok('another family key cannot open it', bad);
  const now = Date.now(), A = { items: [{ id: 'i1', name: 'Butter', u: now - 5000, added: 1 }, { id: 'i2', name: 'Soap', u: now - 4000, added: 2 }], deleted: {},
    list: [{ id: 'l1', name: 'Butter', q: 500, u: 'g', ut: now - 9000, at: 1 }], listDel: {}, budget: 3000, budgetAt: now - 1000, trips: [{ id: 't1', at: 1 }] };
  const B = { items: [{ id: 'i1', name: 'Amul Butter', u: now - 1000, added: 1 }, { id: 'i3', name: 'Atta', u: now - 3000, added: 3 }], deleted: { i2: now - 2000 },
    list: [{ id: 'l2', name: 'Wheat', q: 10000, u: 'g', ut: now - 8000, at: 2 }], listDel: {}, budget: 5000, budgetAt: now - 9000, trips: [{ id: 't2', at: 2 }] };
  const M = F.merge(A, B);
  ok('merge: newer edit wins, deletion is kept, new item arrives', M.items.map(i => i.name).join('|') === 'Atta|Amul Butter', M.items);
  ok('merge: list entries from both phones, units intact', M.list.map(e => e.name + e.u).join('|') === 'Butterg|Wheatg', M.list);
  const L2 = F.merge(M, { list: [{ id: 'l1', name: 'Butter', q: 250, u: 'g', ut: now }] });
  ok('merge: newer list edit wins', L2.list.find(e => e.id === 'l1').q === 250, L2.list);
  ok('merge: newest budget wins (local was set later)', M.budget === 3000);
  ok('merge: trips combined', M.trips.length === 2);
  const M2 = F.merge(B, A);
  ok('merge is the same from both sides', JSON.stringify(M2.items.map(i => i.id + i.name)) === JSON.stringify(M.items.map(i => i.id + i.name)) && M2.budget === 3000);
  const M3 = F.merge(M, { items: [{ id: 'i1', name: 'old', u: now - 99999 }] });
  ok('merge: an older copy never overwrites a newer edit', M3.items.find(i => i.id === 'i1').name === 'Amul Butter');
  const big = { items: Array.from({ length: 50 }, (_, i) => ({ id: 'x' + i, thumb: 'data:image/jpeg;base64,' + 'A'.repeat(8000) })), list: [{ id: 'l' }] };
  const ps = F.parts(big);
  ok('a big cart is split into parts under the relay limit', ps.length > 1 && ps.every(p => JSON.stringify(p).length < 160000) && ps.reduce((n, p) => n + p.items.length, 0) === 50 && ps[0].list.length === 1, ps.map(p => JSON.stringify(p).length));
  // Devanagari line reader (devarec.js) + ₹ fix-up (hybrid.js)
  const D = require('../devarec.js'), HY = require('../hybrid.js');
  ok('devarec: width keeps the aspect at 48 px high, capped', D.WIDTH(200, 40) === 240 && D.WIDTH(100000, 10) === 3200);
  const px = new Uint8ClampedArray(2 * 48 * 4); px[0] = 255; px[2] = 0;   // pixel 0: red
  const t = D.input(px, 2);
  ok('devarec: input is BGR, scaled to -1..1, padded to 320 wide', t.dims.join() === '1,3,48,320' && t.data[0] === -1 && t.data[2 * 48 * 320] === 1 && t.data[319] === 0, t.dims);
  const dict = D.dictOf('क\nम\n₹\n1'), C = dict.length + 1, row = j => Array.from({ length: C }, (_, i) => i === j ? 0.9 : 0.01);
  const probs = [1, 1, 0, 1, 2, 3, 0, 4].flatMap(row);   // क क _ क म ₹ _ 1 → repeats merge, a blank splits them
  const dec = D.decode(probs, [1, 8, C], dict);
  ok('devarec: CTC decode merges repeats, blanks split them', dec.text === 'ककम₹1' && Math.round(dec.confidence) === 90, dec);
  ok('fixRupee: "३ 45" before a number → ₹45', HY.fixRupee('एमआरपी ३ 45', 'MRP 45') === 'एमआरपी ₹45');
  ok('fixRupee: "२84" → ₹84 only when the main model read 84', HY.fixRupee('मूल्य २84', 'R84') === 'मूल्य ₹84' && HY.fixRupee('मूल्य २84', '284') === 'मूल्य २84');
  // every English text in index.html has Hindi and Marathi (lang.js); t`…` fills {0} {1} and drops unused ones
  const I18N = require('../lang.js'), chk = require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, 'i18n-check.cjs')], { encoding: 'utf8' });
  ok('i18n: every app text has Hindi and Marathi', chk.status === 0, chk.stdout.split('\n').filter(l => /missing|BAD|^\s+"/.test(l)).slice(0, 8).join(' | '));
  I18N.use('mr'); const n = 3;
  ok('i18n: t`` places values and drops the plural s (मराठी)', I18N.t`Added ${n} item${n === 1 ? '' : 's'} to your list` === 'यादीत 3 वस्तू जोडल्या' && I18N.tx('Cart is empty') === 'कार्ट रिकामे आहे' && I18N.tx('no such key') === 'no such key', I18N.t`Added ${n} item${'s'} to your list`);
  I18N.use('en'); ok('i18n: English is the key', I18N.t`Added ${n} item${n === 1 ? '' : 's'} to your list` === 'Added 3 items to your list');
  console.log(`\n${pass}/${total} passed`);
})();
