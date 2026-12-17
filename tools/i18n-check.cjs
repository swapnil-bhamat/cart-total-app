// Lists English text in index.html that has no Hindi / Marathi translation in lang.js yet.
//   node tools/i18n-check.cjs        → missing keys per language, exit 1 if any
//   node tools/i18n-check.cjs keys   → every key found (to write translations)
// Keys come from: t`…` templates (pieces joined with {0}, {1}…), string literals inside tx( … ), toast( … ), modal( … ),
// say( … ), bar( … ), the page's fixed text and placeholder / aria-label / alt / title attributes, [data-t] innerHTML,
// and EXTRA below (text assembled at run time, which no scanner can see).
const fs = require('fs'), path = require('path');
const I18N = require('../lang.js');
const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const keys = new Set();
const EXTRA = ['Google Gemini (has a free tier)', 'OpenRouter (one key, many vendors)', 'OpenAI may block calls from a browser. If “Test” says so, use OpenRouter instead.', 'Price ₹ each', 'Price ₹ per kg', 'Price ₹ per litre', 'Price ₹ per dozen', 'Pinch or double-tap to zoom.',
  'Pinch or double-tap to zoom · outlined: the label that was read. Tap another label to read it instead.',
  'pcs', 'dozen', 'item', 'read', 'last time', 'offline', 'Buy 1 Get 1', 'Buy 2 Get 1', 'Buy 3 Get 1', 'Full screen'];
EXTRA.forEach(k => keys.add(k));

// read a JS template literal starting at i (just after the opening `): returns {key, end}
function template(s, i) {
  let k = '', n = 0;
  for (;;) {
    const c = s[i];
    if (c === '\\') { k += s[i + 1]; i += 2; continue; }
    if (c === '`') return { key: k, end: i + 1 };
    if (c === '$' && s[i + 1] === '{') { k += '{' + n++ + '}'; i = skipExpr(s, i + 2); continue; }
    k += c; i++;
  }
}
// skip a ${ … } expression (nested braces, strings and templates); returns the index after the closing }
function skipExpr(s, i) {
  let depth = 1;
  while (depth) {
    const c = s[i];
    if (c === '{') depth++; else if (c === '}') depth--;
    else if (c === '`') { i = template(s, i + 1).end; continue; }
    else if (c === "'" || c === '"') { i = str(s, i).end; continue; }
    i++;
  }
  return i;
}
function str(s, i) { const q = s[i]; let k = ''; i++; while (s[i] !== q) { if (s[i] === '\\') { k += s[i + 1]; i += 2; } else k += s[i++]; } return { key: k, end: i + 1 }; }
// balanced ( … ) starting at the ( : returns the inside
function call(s, i) { let d = 0, j = i; for (; j < s.length; j++) { const c = s[j]; if (c === '(') d++; else if (c === ')' && !--d) break; else if (c === '`') j = template(s, j + 1).end - 1; else if (c === "'" || c === '"') j = str(s, j).end - 1; } return s.slice(i + 1, j); }

const script = src.slice(src.indexOf('<script>\n{'));
// t`…`
for (const m of script.matchAll(/(?<![\w$.])t`/g)) keys.add(template(script, m.index + 2).key);
// literals inside tx( … ) / toast( … ) / modal( … ) / say( … ) / bar( … )
const CODE = /^(sec|pri|dark|blurry|interrupted|noprice|reading|failed|ai|pc|kg|g|l|ml|dz|online|connecting|install|ios)$/;
for (const m of script.matchAll(/(?<![\w$.])(tx|toast|modal|say|bar)\(/g)) {
  const inside = call(script, m.index + m[1].length);
  for (let i = 0; i < inside.length; i++) {
    const c = inside[i];
    if (c === "'" || c === '"') { const r = str(inside, i); if (/[A-Za-z]{2}/.test(r.key) && !CODE.test(r.key) && !/^[.#]/.test(r.key)) keys.add(r.key); i = r.end - 1; }
    else if (c === '`') { const r = template(inside, i + 1); if (!/\{\d\}/.test(r.key) && /[A-Za-z]{2}/.test(r.key)) keys.add(r.key); i = r.end - 1; }
  }
}
// the page's fixed text (everything before the app script, without <style>)
const html = src.slice(0, src.indexOf('<script src=')).replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<head>[\s\S]*?<\/head>/, '');
for (const m of html.matchAll(/<[^>]*\bdata-t\b[^>]*>([\s\S]*?)<\/p>/g)) keys.add(m[1].trim());
const noDataT = html.replace(/<[^>]*\b(data-t|data-nt)\b[^>]*>[\s\S]*?<\/(p|h3|div)>/g, '');
for (const m of noDataT.matchAll(/>([^<>]+)</g)) { const k = m[1].trim(); if (/[A-Za-z]{2}/.test(k)) keys.add(k.replace(/&#10;/g, '\n')); }
for (const m of html.matchAll(/\b(placeholder|aria-label|alt|title)="([^"]+)"/g)) if (/[A-Za-z]{2}/.test(m[2])) keys.add(m[2].replace(/&#10;/g, '\n'));
// not translated on purpose: brand / example names, code-like text
const KEEP = new Set(['ShelfScan', 'Asha', 'Parachute coconut oil 200 ml', 'Paste your key', 'Test key', 'API key', 'Model', 'kg', 'g', 'L', 'ml', '1×', '🔦', '⤢', 'English', 'हिन्दी', 'मराठी', 'Language · भाषा',
  '</div>', 'nmIn', 'readonly', 'readwrite', 'skip-waiting', 'torchBtn', 'done', '…{0}…']);   // code the scanner picks up
const all = [...keys].filter(k => !KEEP.has(k) && k.trim()).sort();
if (process.argv[2] === 'keys') { console.log(JSON.stringify(all, null, 1)); process.exit(0); }
let bad = 0;
for (const l of ['hi', 'mr']) {
  const miss = all.filter(k => I18N.D[l][k] == null);
  // placeholders: a translation may drop {n} (plural "s") but must not invent ones the key doesn't have
  const wrong = all.filter(k => I18N.D[l][k] != null && (I18N.D[l][k].match(/\{\d\}/g) || []).some(p => !k.includes(p)));
  const unused = Object.keys(I18N.D[l]).filter(k => !keys.has(k));
  console.log(`${l}: ${all.length - miss.length}/${all.length} translated${miss.length ? '; missing:' : ''}`);
  for (const k of miss) console.log('   ' + JSON.stringify(k));
  for (const k of wrong) console.log('   BAD PLACEHOLDER ' + JSON.stringify(k));
  if (unused.length) console.log(`   (${unused.length} unused: ${unused.slice(0, 5).map(k => JSON.stringify(k)).join(', ')}${unused.length > 5 ? ' …' : ''})`);
  bad += miss.length + wrong.length;
}
process.exit(bad ? 1 : 0);
