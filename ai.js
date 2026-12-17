// Cloud reading with the shopper's own API key (BYOK), called straight from the phone. Used for a second opinion on
// shelf labels and to read handwritten paper lists (the offline reader can't read handwriting well enough).
// The key never leaves this device except to the vendor it belongs to. The model is ours to choose, not the shopper's:
// one per vendor that reads images (Indian labels, Devanagari handwriting), answers in about a second and costs little.
//
//   AI.providers               registry (id → {name, kind, base, model, keyUrl, note})
//   AI.readLabel(cfg, blob)    → {name, price, mrp, offer, sure, why, raw}   (throws AI.Error)
//   AI.readList(cfg, blob)     → "Atta - 5 kg\nदूध - 2" (one item per line, for the paste box; throws AI.Error)
//   AI.test(cfg)               → {ok, message}       cfg = {provider, key}
(function (root) {
  const P = {
    gemini:     { name: 'Google Gemini (has a free tier)', kind: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-3.5-flash-lite', keyUrl: 'https://aistudio.google.com/apikey' },
    anthropic:  { name: 'Anthropic Claude', kind: 'anthropic', base: 'https://api.anthropic.com/v1', model: 'claude-haiku-5-5', keyUrl: 'https://console.anthropic.com/settings/keys' },
    openai:     { name: 'OpenAI', kind: 'openai', base: 'https://api.openai.com/v1', model: 'gpt-5.4-mini', keyUrl: 'https://platform.openai.com/api-keys', note: 'OpenAI may block calls from a browser. If “Test” says so, use OpenRouter instead.' },
    openrouter: { name: 'OpenRouter (one key, many vendors)', kind: 'openai', base: 'https://openrouter.ai/api/v1', model: 'google/gemini-3.5-flash-lite', keyUrl: 'https://openrouter.ai/keys' },
  };

  class AIError extends Error { constructor(code, message) { super(message); this.code = code; } }

  const PROMPT = `You read Indian supermarket shelf price labels (English, Hindi, Marathi; any layout, any position of name and prices).
Return ONLY a JSON object:
{"name": string,            // product name with size as printed, e.g. "Parachute Coconut Oil 200 ml" (keep the label's language)
 "price": number|null,      // what the shopper pays for ONE unit after the label's discount
 "mrp": number|null,        // MRP / एमआरपी / M.R.P. if printed
 "buy": number|null, "get": number|null,   // "Buy 1 Get 1", "1 पर 1 मुफ्त", "1 वर 1 मोफत" → buy 1, get 1 (then price = MRP or the printed price)
 "unit": "pc"|"kg"|"l"|"dz", // "pc" for packed items; "kg" or "l" when only a loose rate is printed ("₹15/kg", "₹95 per 100 g"): then price and mrp are per 1 kg / 1 litre; "dz" for a price per dozen ("₹48/dozen")
 "basis": string,           // short: which printed words gave the price, e.g. "DMart Price", "Only", "MRP − ₹11 off"
 "confidence": number}      // 0..1, how sure you are of "price"
Rules: "₹X Off" or "₹X की छूट/सूट" is a discount, not the price (price = MRP − X unless a store price is printed).
"N% off" → MRP × (1 − N/100) unless a price is printed. "Any 2 for ₹99" → price 49.5. "Upto N% off" or unreadable price → price null.
Per-kg / per-100 g prices, sizes (200 ml, 1000 W) and "You save ₹X" are never the price. ₹ may look like 2, 7, R or ? in a photo.`;

  const toB64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
  const prov = cfg => P[cfg.provider] || P.gemini;
  const baseOf = cfg => prov(cfg).base, kindOf = cfg => prov(cfg).kind, modelOf = cfg => prov(cfg).model;

  async function http(url, opts, timeoutMs) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeoutMs || 15000);
    let res;
    try { res = await fetch(url, { ...opts, signal: opts.signal || ac.signal }); }
    catch (e) {
      if (e && e.name === 'AbortError') throw new AIError('timeout', 'The AI service took too long.');
      if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new AIError('offline', 'No internet connection.');
      throw new AIError('blocked', 'The service refused a call from the browser (CORS) or could not be reached.');
    } finally { clearTimeout(t); }
    if (res.status === 401 || res.status === 403) throw new AIError('auth', 'The API key was rejected.');
    if (res.status === 429) throw new AIError('rate', 'Rate limit or quota reached on this key.');
    if (!res.ok) { let m = ''; try { m = (await res.text()).slice(0, 200); } catch (e) {} throw new AIError('http', `Service error ${res.status}. ${m}`); }
    return res.json();
  }

  function request(cfg, b64, mime, text) {
    const base = baseOf(cfg), model = modelOf(cfg), key = cfg.key;
    if (!key) throw new AIError('nokey', 'No API key set.');
    const k = kindOf(cfg);
    if (k === 'gemini') return [`${base}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text }, ...(b64 ? [{ inline_data: { mime_type: mime, data: b64 } }] : [])] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 2048 } }) }];
    if (k === 'anthropic') return [`${base}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model, max_tokens: 2048, temperature: 0, messages: [{ role: 'user', content: [...(b64 ? [{ type: 'image', source: { type: 'base64', media_type: mime, data: b64 } }] : []), { type: 'text', text }] }] }) }];
    const headers = { 'content-type': 'application/json', authorization: `Bearer ${key}` };
    if (cfg.provider === 'openrouter' && typeof location !== 'undefined') { headers['HTTP-Referer'] = location.origin; headers['X-Title'] = 'ShelfScan'; }
    // api.openai.com's newer models reject custom temperature and use max_completion_tokens
    const limits = cfg.provider === 'openai' ? { max_completion_tokens: 2048 } : { temperature: 0, max_tokens: 2048 };
    return [`${base}/chat/completions`, { method: 'POST', headers,
      body: JSON.stringify({ model, ...limits, messages: [{ role: 'user', content: [{ type: 'text', text }, ...(b64 ? [{ type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } }] : [])] }] }) }];
  }

  function textOf(kind, j) {
    if (kind === 'gemini') return ((((j.candidates || [])[0] || {}).content || {}).parts || []).map(p => p.text || '').join('');
    if (kind === 'anthropic') return (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    const c = ((j.choices || [])[0] || {}).message || {};
    return typeof c.content === 'string' ? c.content : (c.content || []).map(p => p.text || '').join('');
  }

  function parseJSON(s) {
    s = String(s || '').replace(/```(?:json)?/gi, '');
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b < a) throw new AIError('format', 'The AI reply was not JSON.');
    return JSON.parse(s.slice(a, b + 1));
  }
  const num = v => { if (v == null || v === '') return null; const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^\d.]/g, '')); return n > 0 && n < 1e6 ? Math.round(n * 100) / 100 : null; };

  function normalise(o) {
    const mrp = num(o.mrp), buy = parseInt(o.buy), get = parseInt(o.get);
    const unit = ['kg', 'l', 'dz'].includes(String(o.unit || '').toLowerCase()) ? String(o.unit).toLowerCase() : 'pc';
    const offer = buy > 0 && get > 0 && buy < 10 && get < 10 ? `${buy}:${get}` : '0';
    let price = num(o.price); if (price == null && offer !== '0' && mrp != null) price = mrp;
    const conf = Math.max(0, Math.min(1, Number(o.confidence) || 0));
    const sane = price != null && (mrp == null || price <= mrp + 0.5);
    return { name: String(o.name || '').trim().slice(0, 120), price, mrp, unit, offer, sure: sane && conf >= 0.8, conf,
      why: String(o.basis || 'AI').slice(0, 60), source: 'ai' };
  }

  async function readLabel(cfg, blob, opts = {}) {
    const b64 = await toB64(blob);
    const [url, init] = request(cfg, b64, blob.type || 'image/jpeg', PROMPT);
    if (opts.signal) init.signal = opts.signal;
    const j = await http(url, init, opts.timeoutMs || 12000);
    return { ...normalise(parseJSON(textOf(kindOf(cfg), j))), provider: cfg.provider, model: modelOf(cfg) };
  }

  const LIST_PROMPT = `This is a photo of a shopping list, usually handwritten, in English, Hindi or Marathi (often mixed).
Return ONLY a JSON object: {"items": [{"name": string, "qty": number|null, "unit": "kg"|"g"|"l"|"ml"|"pc"|"dozen"|null}]}
One entry per item, in the order written. Keep each name in the language and script it is written in ("दूध" stays "दूध",
"Atta" stays "Atta"); fix only obvious spelling slips. qty and unit are the amount written next to the item
("5 kg", "½ किलो" → 0.5 kg, "2" → 2 pc, "1 डझन" → 1 dozen, "250 ग्रॅम" → 250 g); null when no amount is written.
Leave out headings ("Shopping list", "यादी", dates, shop names), prices and items that are crossed out.`;

  const UNITS = { kg: 'kg', g: 'g', l: 'l', ml: 'ml', pc: '', dozen: 'dozen' };
  // the AI's items → lines for the paste box ("Atta - 5 kg"), which the list parser reads like a typed list
  function listLines(o) {
    return (Array.isArray(o && o.items) ? o.items : []).map(it => {
      const name = String((it && it.name) || '').replace(/\s+/g, ' ').trim().slice(0, 60), q = num(it.qty), u = UNITS[String(it.unit || '').toLowerCase()];
      return !name ? '' : q && u != null ? `${name} - ${q}${u ? ' ' + u : ''}` : name;
    }).filter(Boolean).slice(0, 60).join('\n');
  }

  async function readList(cfg, blob, opts = {}) {
    const [url, init] = request(cfg, await toB64(blob), blob.type || 'image/jpeg', LIST_PROMPT);
    if (opts.signal) init.signal = opts.signal;
    return listLines(parseJSON(textOf(kindOf(cfg), await http(url, init, opts.timeoutMs || 30000))));
  }

  async function test(cfg) {
    try {
      const [url, init] = request(cfg, null, null, 'Reply with the JSON {"ok":true} and nothing else.');
      const j = await http(url, init, 15000);
      textOf(kindOf(cfg), j);
      return { ok: true, message: `Working: ${prov(cfg).name} · ${modelOf(cfg)}` };
    } catch (e) {
      const hint = e.code === 'blocked' ? ' Try OpenRouter instead.' : '';
      return { ok: false, code: e.code, message: (e.message || String(e)) + hint };
    }
  }

  root.AI = { providers: P, readLabel, readList, test, Error: AIError, PROMPT, LIST_PROMPT, modelOf, _request: request, _normalise: normalise, _parseJSON: parseJSON, _textOf: textOf, _listLines: listLines };
  if (typeof module !== 'undefined') module.exports = root.AI;
})(typeof self !== 'undefined' ? self : globalThis);
