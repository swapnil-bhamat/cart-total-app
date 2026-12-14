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
];
for (const [k, lines, p, u, mrp, nm] of LOOSE) {
  const r = parse(lines); total++;
  const ok = r.price === p && r.unit === u && r.mrp === mrp && r.name.toLowerCase().includes(nm);
  if (ok) pass++;
  console.log(`${ok ? 'OK ' : 'XX '}${k.padEnd(34)} ₹${r.price}/${r.unit} mrp ${r.mrp} ${r.sure ? 'sure' : 'CHECK'} | ${r.name} | ${r.why}`);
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
console.log(`\n${pass}/${total} passed`);
