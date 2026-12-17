// Family sync: phones paired once by QR share one list, cart, budget and trip history through the relay (relay/).
//
// · Pairing: one phone makes a 32-byte family key and shows it in a QR code (a link: …/#family=<key>.<name>, so the
//   phone's own camera app works too). Scanning it is the only time anyone scans. The key never leaves the phones.
// · Room: the relay room is SHA-256 of the key, so the relay can't learn the key. Every message is JSON, deflated and
//   sealed with AES-GCM (key derived from the family key by HKDF): the relay only ever sees random-looking bytes.
// · Messages: {t:'hi', dev, name} when a phone comes online; the others answer with {t:'state', …} (their whole shared
//   state, split into parts under the relay's size limit); after that each change goes out as {t:'put', …}.
//   {t:'away', dev} when a phone is locked / the app hidden, so the others say "Ravi's phone is locked", not an error.
// · merge(a, b): newest edit wins per item and per list entry (field `u`), deletions are remembered (tombstones,
//   forgotten after 90 days; list entries keep it in `ut`), budget by `budgetAt`, trips and learned list matches (`links`, newest `at`) are combined. Pure: the tests run it in Node.
// · connect(): one WebSocket to the relay, reconnecting with back-off (and at once when the page is visible or online
//   again). A locked phone leaves a dead socket behind, so a ping must get its pong (3 s on wake, 10 s every 25 s) or the
//   socket is replaced. Relay text {"peers":n} tells how many other family phones are online right now.
//
// Family = {newKey, link, parseLink, room, seal, open, merge, parts, connect}
(function (root) {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = u => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const C = root.crypto.subtle;

  const newKey = () => b64(root.crypto.getRandomValues(new Uint8Array(32)));
  const link = (base, key, name) => `${base}#family=${key}.${b64(enc.encode(name || ''))}`;
  function parseLink(text) {
    const m = String(text || '').match(/family=([A-Za-z0-9_-]{43})(?:\.([A-Za-z0-9_-]*))?/);
    if (!m) return null;
    let name = ''; try { name = dec.decode(unb64(m[2] || '')).slice(0, 40); } catch (e) {}
    return { key: m[1], name };
  }
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  async function room(key) { return hex(await C.digest('SHA-256', enc.encode('shelfscan-room:' + key))); }
  const AES = new Map();
  async function aes(key) {
    if (!AES.has(key)) AES.set(key, C.importKey('raw', unb64(key), 'HKDF', false, ['deriveKey'])
      .then(k => C.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('shelfscan'), info: enc.encode('family-sync-v1') }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])));
    return AES.get(key);
  }
  const zip = async (u, how) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(how)).arrayBuffer());
  async function seal(key, obj) {
    const iv = root.crypto.getRandomValues(new Uint8Array(12));
    const data = await zip(enc.encode(JSON.stringify(obj)), new CompressionStream('deflate-raw'));
    const ct = new Uint8Array(await C.encrypt({ name: 'AES-GCM', iv }, await aes(key), data));
    const out = new Uint8Array(13 + ct.length); out[0] = 1; out.set(iv, 1); out.set(ct, 13); return out;
  }
  async function open(key, bytes) {
    const u = new Uint8Array(bytes); if (u[0] !== 1) throw new Error('unknown message version');
    const data = await C.decrypt({ name: 'AES-GCM', iv: u.slice(1, 13) }, await aes(key), u.slice(13));
    return JSON.parse(dec.decode(await zip(new Uint8Array(data), new DecompressionStream('deflate-raw'))));
  }

  // ---- merging two copies of the shared state ----
  const DAY = 864e5;
  // f: the field holding the last-edit time (`u` for cart items, `ut` for list entries, whose `u` is the unit)
  function newest(as, bs, del, f) {
    const m = new Map();
    for (const x of [...(as || []), ...(bs || [])]) { const c = m.get(x.id); if (!c || (x[f] || 0) > (c[f] || 0)) m.set(x.id, x); }
    return [...m.values()].filter(x => !(del[x.id] >= (x[f] || 0)));
  }
  function tombs(a, b) {
    const d = { ...(a || {}) }; for (const [k, v] of Object.entries(b || {})) d[k] = Math.max(d[k] || 0, v);
    const cut = Date.now() - 90 * DAY; return Object.fromEntries(Object.entries(d).filter(([, v]) => v > cut));
  }
  // a: this phone's state, b: what arrived (may be partial: missing fields are left as they are)
  function merge(a, b) {
    const out = { ...a };
    if (b.items || b.deleted) {
      out.deleted = tombs(a.deleted, b.deleted);
      out.items = newest(a.items, b.items, out.deleted, 'u').sort((x, y) => (y.added || y.u || 0) - (x.added || x.u || 0));
    }
    if (b.list || b.listDel) {
      out.listDel = tombs(a.listDel, b.listDel);
      const order = new Map((a.list || []).map((e, i) => [e.id, i]));
      out.list = newest(a.list, b.list, out.listDel, 'ut').sort((x, y) => (order.has(x.id) && order.has(y.id) ? order.get(x.id) - order.get(y.id) : (x.at || 0) - (y.at || 0)));
    }
    if (b.budgetAt != null && (b.budgetAt || 0) > (a.budgetAt || 0)) { out.budget = b.budget; out.budgetAt = b.budgetAt; }
    if (b.links) { const k = new Map(); for (const l of [...(a.links || []), ...b.links]) { const id = l.e + '|' + l.i, o = k.get(id); if (!o || l.at > o.at) k.set(id, l); }
      out.links = [...k.values()].sort((x, y) => y.at - x.at).slice(0, 500); }
    if (b.trips) { const t = new Map(); for (const x of [...(a.trips || []), ...b.trips]) t.set(x.id, x); out.trips = [...t.values()].sort((x, y) => y.at - x.at).slice(0, 500); }
    return out;
  }
  // the whole shared state split into messages that stay under the relay's limit (thumbnails make items big)
  function parts(st, max = 150000) {
    const head = { list: st.list || [], listDel: st.listDel || {}, deleted: st.deleted || {}, budget: st.budget, budgetAt: st.budgetAt || 0, trips: st.trips || [], links: st.links || [] };
    const out = [{ ...head, items: [] }]; let size = JSON.stringify(head).length;
    for (const it of st.items || []) {
      const n = JSON.stringify(it).length;
      if (size + n > max && out[out.length - 1].items.length) { out.push({ items: [] }); size = 0; }
      out[out.length - 1].items.push(it); size += n;
    }
    return out;
  }

  // ---- the relay connection ----
  // opts: {relay, key, onMsg(obj), onPeers(n), onState('connecting'|'online'|'offline')}
  function connect(opts) {
    // A locked phone freezes the page; the socket often looks open afterwards but is dead. So on wake (visible, online,
    // pageshow, resume) and every 25 s, a ping must get its pong in time, else the socket is dropped and replaced at once.
    let ws = null, closed = false, wait = 1000, timer = null, ping = null, probe = null, peers = 0, pongAt = 0;
    const state = s => { try { opts.onState && opts.onState(s); } catch (e) {} };
    const setPeers = n => { if (n === peers) return; peers = n; try { opts.onPeers && opts.onPeers(n); } catch (e) {} };
    function drop() {   // forget a dead / stuck socket without waiting for its close, and dial again now
      const old = ws; ws = null; clearInterval(ping); clearTimeout(probe);
      if (old) { old.onopen = old.onclose = old.onmessage = old.onerror = null; try { old.close(); } catch (e) {} }
      setPeers(0); state('offline'); if (!closed) { wait = 1000; go(); }
    }
    function check(ms) {
      if (!ws || ws.readyState !== 1) return;
      const t = Date.now(); try { ws.send('ping'); } catch (e) { drop(); return; }
      clearTimeout(probe); probe = setTimeout(() => { if (pongAt < t) drop(); }, ms);
    }
    async function go() {
      if (closed || (ws && ws.readyState <= 1)) return;
      clearTimeout(timer); state('connecting');
      let url; try { url = opts.relay.replace(/^http/, 'ws').replace(/\/$/, '') + '/r/' + await room(opts.key); } catch (e) { return; }
      if (closed || (ws && ws.readyState <= 1)) return;
      const w = ws = new WebSocket(url); w.binaryType = 'arraybuffer';
      clearTimeout(probe); probe = setTimeout(() => { if (ws === w && w.readyState === 0) drop(); }, 8000);   // stuck dialling
      w.onopen = () => { clearTimeout(probe); wait = 1000; pongAt = Date.now(); state('online'); clearInterval(ping); ping = setInterval(() => check(10000), 25000); };
      w.onmessage = async e => {
        if (typeof e.data === 'string') {
          if (e.data === 'pong') { pongAt = Date.now(); clearTimeout(probe); return; }
          try { const m = JSON.parse(e.data); if (m.peers != null) setPeers(m.peers); } catch (x) {} return;
        }
        pongAt = Date.now();
        try { opts.onMsg(await open(opts.key, e.data)); } catch (x) {}   // not ours / damaged: ignore
      };
      w.onclose = () => { clearInterval(ping); clearTimeout(probe); if (ws !== w) return; ws = null; setPeers(0); state('offline'); if (!closed) { timer = setTimeout(go, wait); wait = Math.min(wait * 2, 30000); } };
      w.onerror = () => { try { w.close(); } catch (x) {} };
    }
    // woke up / back online: dial now if closed, else prove the socket still works (3 s)
    const kick = () => { if (closed) return; if (!ws || ws.readyState > 1) { wait = 1000; go(); } else if (ws.readyState === 1) check(3000); };
    if (root.addEventListener) { root.addEventListener('online', kick); root.addEventListener('pageshow', kick); root.addEventListener('focus', kick); }
    if (root.document) {
      root.document.addEventListener('visibilitychange', () => { if (root.document.visibilityState === 'visible') kick(); });
      root.document.addEventListener('resume', kick);
    }
    go();
    return {
      async send(obj) { if (!ws || ws.readyState !== 1) return false; try { ws.send(await seal(opts.key, obj)); return true; } catch (e) { return false; } },
      online: () => !!ws && ws.readyState === 1, peers: () => peers, kick,
      close() { closed = true; clearTimeout(timer); clearInterval(ping); clearTimeout(probe); if (ws) { ws.onclose = null; try { ws.close(); } catch (e) {} } ws = null; },
    };
  }

  root.Family = { newKey, link, parseLink, room, seal, open, merge, parts, connect };
  if (typeof module !== 'undefined') module.exports = root.Family;
})(typeof self !== 'undefined' ? self : globalThis);
