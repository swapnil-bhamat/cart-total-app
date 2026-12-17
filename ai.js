// Cloud label reading with the shopper's own API key (BYOK). Many vendors, called straight from the phone.
// The key never leaves this device except to the vendor it belongs to.
//
//   AI.providers               registry (id → {name, kind, base, defaultModel, keyUrl, note})
//   AI.readLabel(cfg, blob)    → {name, price, mrp, offer, sure, why, raw}   (throws AI.Error)
//   AI.listModels(cfg)         → [model ids]
//   AI.test(cfg)               → {ok, message}
(function (root) {
  const P = {
    gemini:     { name: 'Google Gemini', kind: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-3.5-flash-lite', keyUrl: 'https://aistudio.google.com/apikey' },
    anthropic:  { name: 'Anthropic Claude', kind: 'anthropic', base: 'https://api.anthropic.com/v1', defaultModel: 'claude-haiku-5-5', keyUrl: 'https://console.anthropic.com/settings/keys' },
    openai:     { name: 'OpenAI', kind: 'openai', base: 'https://api.openai.com/v1', defaultModel: 'gpt-5.4-mini', keyUrl: 'https://platform.openai.com/api-keys', note: 'OpenAI may block calls from a browser. If “Test” says so, use OpenRouter with an OpenAI model.' },
    openrouter: { name: 'OpenRouter (many vendors, one key)', kind: 'openai', base: 'https://openrouter.ai/api/v1', defaultModel: 'openrouter/auto', keyUrl: 'https://openrouter.ai/keys' },
    mistral:    { name: 'Mistral', kind: 'openai', base: 'https://api.mistral.ai/v1', defaultModel: '', keyUrl: 'https://console.mistral.ai/api-keys', note: 'Pick a vision model with “Load models”.' },
    groq:       { name: 'Groq', kind: 'openai', base: 'https://api.groq.com/openai/v1', defaultModel: '', keyUrl: 'https://console.groq.com/keys', note: 'Pick a vision model with “Load models”.' },
    xai:        { name: 'xAI Grok', kind: 'openai', base: 'https://api.x.ai/v1', defaultModel: '', keyUrl: 'https://console.x.ai', note: 'Pick a vision model with “Load models”.' },
    together:   { name: 'Together AI', kind: 'openai', base: 'https://api.together.xyz/v1', defaultModel: '', keyUrl: 'https://api.together.ai/settings/api-keys', note: 'Pick a vision model with “Load models”.' },
    custom:     { name: 'Other (OpenAI-compatible)', kind: 'openai', base: '', defaultModel: '', keyUrl: '', note: 'Any OpenAI-compatible endpoint that allows browser calls (CORS) and accepts images.' },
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
  const baseOf = cfg => (cfg.base || (P[cfg.provider] || {}).base || '').replace(/\/+$/, '');
  const kindOf = cfg => (P[cfg.provider] || P.custom).kind;
  const modelOf = cfg => cfg.model || (P[cfg.provider] || {}).defaultModel || '';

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
    if (!model) throw new AIError('nomodel', 'Choose a model first.');
    if (!base) throw new AIError('nobase', 'Enter the service URL.');
    const k = kindOf(cfg);
    if (k === 'gemini') return [`${base}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text }, ...(b64 ? [{ inline_data: { mime_type: mime, data: b64 } }] : [])] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 2048 } }) }];
    if (k === 'anthropic') return [`${base}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model, max_tokens: 1024, temperature: 0, messages: [{ role: 'user', content: [...(b64 ? [{ type: 'image', source: { type: 'base64', media_type: mime, data: b64 } }] : []), { type: 'text', text }] }] }) }];
    const headers = { 'content-type': 'application/json', authorization: `Bearer ${key}` };
    if (cfg.provider === 'openrouter' && typeof location !== 'undefined') { headers['HTTP-Referer'] = location.origin; headers['X-Title'] = 'ShelfScan'; }
    // api.openai.com's newer models reject custom temperature and use max_completion_tokens
    const limits = cfg.provider === 'openai' ? { max_completion_tokens: 2048 } : { temperature: 0, max_tokens: 1024 };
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

  async function listModels(cfg) {
    const base = baseOf(cfg), k = kindOf(cfg);
    if (!cfg.key) throw new AIError('nokey', 'No API key set.');
    if (k === 'gemini') {
      const j = await http(`${base}/models?pageSize=200`, { headers: { 'x-goog-api-key': cfg.key } });
      return (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => String(m.name).replace(/^models\//, ''));
    }
    if (k === 'anthropic') {
      const j = await http(`${base}/models?limit=100`, { headers: { 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } });
      return (j.data || []).map(m => m.id);
    }
    const j = await http(`${base}/models`, { headers: { authorization: `Bearer ${cfg.key}` } });
    let ms = (j.data || []).map(m => ({ id: m.id, vision: /image/.test(JSON.stringify((m.architecture || {}).input_modalities || m.input_modalities || '')) }));
    if (ms.some(m => m.vision)) ms = ms.filter(m => m.vision);                  // OpenRouter tells us which accept images
    return ms.map(m => m.id).sort();
  }

  async function test(cfg) {
    try {
      const [url, init] = request(cfg, null, null, 'Reply with the JSON {"ok":true} and nothing else.');
      const j = await http(url, init, 15000);
      textOf(kindOf(cfg), j);
      return { ok: true, message: `Working: ${(P[cfg.provider] || P.custom).name} · ${modelOf(cfg)}` };
    } catch (e) {
      const hint = e.code === 'blocked' ? (cfg.provider === 'openai' ? ' Try OpenRouter with an OpenAI model instead.' : ' This service may not allow browser calls; try OpenRouter.') : '';
      return { ok: false, code: e.code, message: (e.message || String(e)) + hint };
    }
  }

  root.AI = { providers: P, readLabel, listModels, test, Error: AIError, PROMPT, _request: request, _normalise: normalise, _parseJSON: parseJSON, _textOf: textOf };
  if (typeof module !== 'undefined') module.exports = root.AI;
})(typeof self !== 'undefined' ? self : globalThis);
