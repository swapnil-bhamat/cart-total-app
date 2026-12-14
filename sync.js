// Google Drive sync in the app's hidden folder (drive.appdata): no server, the user's own Drive.
// Works offline: changes are kept on the phone and pushed when the connection is back.
//   DriveSync.init({clientId, getLocal, applyMerged, onStatus})
//   DriveSync.connect() (needs a tap: opens Google's consent popup) · disconnect() · schedule() · syncNow()
//   DriveSync.merge(a, b) is pure and exported for tests.
(function (root) {
  const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const FILE = 'cart-total-data.json';
  const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
  const LS = 'cartTotal.drive.v1';
  let cfg = {}, token = null, tokenExp = 0, tokenClient = null, fileId = null, timer = null, busy = false, again = false;
  let st = { connected: false, lastSync: 0, error: '' };
  try { Object.assign(st, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) {}
  const persist = () => { try { localStorage.setItem(LS, JSON.stringify({ connected: st.connected, lastSync: st.lastSync, fileId })); } catch (e) {} };
  try { fileId = JSON.parse(localStorage.getItem(LS) || '{}').fileId || null; } catch (e) {}
  const status = (patch) => { Object.assign(st, patch || {}); persist(); cfg.onStatus && cfg.onStatus({ ...st, ready: !!token && Date.now() < tokenExp }); };

  // ---------- merge (last write wins per item, deletions as tombstones) ----------
  function merge(a, b) {
    a = a || {}; b = b || {};
    const out = {};
    const del = { ...(a.deleted || {}) };
    for (const [k, v] of Object.entries(b.deleted || {})) del[k] = Math.max(del[k] || 0, v);
    const items = new Map();
    for (const it of [...(a.items || []), ...(b.items || [])]) { const cur = items.get(it.id); if (!cur || (it.u || 0) > (cur.u || 0)) items.set(it.id, it); }
    out.items = [...items.values()].filter(it => !(del[it.id] >= (it.u || 0))).sort((x, y) => (y.added || y.u || 0) - (x.added || x.u || 0));
    const cutoff = Date.now() - 90 * 864e5;                       // forget tombstones after 90 days
    out.deleted = Object.fromEntries(Object.entries(del).filter(([, v]) => v > cutoff));
    const bA = a.budgetAt || 0, bB = b.budgetAt || 0;
    out.budget = bB > bA ? b.budget : a.budget; out.budgetAt = Math.max(bA, bB);
    const trips = new Map(); for (const t of [...(a.trips || []), ...(b.trips || [])]) trips.set(t.id, t);
    out.trips = [...trips.values()].sort((x, y) => y.at - x.at).slice(0, 500);
    const names = new Map(); for (const n of [...((b.memory || {}).names || []), ...((a.memory || {}).names || [])]) names.set(n.ocr, n);
    out.memory = { names: [...names.values()].slice(0, 400), priceWords: [...new Set([...((a.memory || {}).priceWords || []), ...((b.memory || {}).priceWords || [])])] };
    const tune = new Map(); for (const t of [...(a.tune || []), ...(b.tune || [])]) tune.set(t.at, t);
    out.tune = [...tune.values()].sort((x, y) => (x.at < y.at ? -1 : 1)).slice(-60);
    return out;
  }

  // ---------- Google sign-in (Google Identity Services, in the browser) ----------
  function loadGIS() {
    if (root.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    return new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok; s.onerror = () => no(new Error('Could not load Google sign-in (offline?)')); document.head.appendChild(s); });
  }
  async function getToken(interactive) {
    if (token && Date.now() < tokenExp - 60000) return token;
    if (!cfg.clientId) throw new Error('Google client ID is not set');
    await loadGIS();
    return new Promise((ok, no) => {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: cfg.clientId, scope: SCOPE,
        callback: r => { if (r && r.access_token) { token = r.access_token; tokenExp = Date.now() + (r.expires_in || 3600) * 1000; ok(token); } else no(new Error((r && r.error) || 'Google sign-in failed')); },
        error_callback: e => no(new Error((e && (e.message || e.type)) || 'Google sign-in was closed')),
      });
      tokenClient.requestAccessToken({ prompt: interactive ? 'consent' : '' });
    });
  }

  async function api(method, url, body, type) {
    const t = await getToken(false);
    const res = await fetch(url, { method, headers: { authorization: `Bearer ${t}`, ...(type ? { 'content-type': type } : {}) }, body });
    if (res.status === 401) { token = null; throw new Error('Google session expired'); }
    if (!res.ok) throw new Error(`Drive error ${res.status}`);
    return res;
  }
  async function findFile() {
    if (fileId) return fileId;
    const q = encodeURIComponent(`name='${FILE}'`);
    const j = await (await api('GET', `${API}/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&pageSize=5`)).json();
    fileId = (j.files && j.files[0] && j.files[0].id) || null; persist();
    return fileId;
  }
  async function download() {
    const id = await findFile(); if (!id) return null;
    try { return await (await api('GET', `${API}/files/${id}?alt=media`)).json(); }
    catch (e) { if (/404/.test(e.message)) { fileId = null; persist(); return null; } throw e; }
  }
  async function upload(data) {
    const json = JSON.stringify({ ...data, app: 'cart-total', savedAt: new Date().toISOString() });
    const id = await findFile();
    if (id) { await api('PATCH', `${UP}/files/${id}?uploadType=media`, json, 'application/json'); return; }
    const b = 'ct' + Math.random().toString(36).slice(2);
    const body = `--${b}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: FILE, parents: ['appDataFolder'] })}\r\n--${b}\r\ncontent-type: application/json\r\n\r\n${json}\r\n--${b}--`;
    const j = await (await api('POST', `${UP}/files?uploadType=multipart&fields=id`, body, `multipart/related; boundary=${b}`)).json();
    fileId = j.id; persist();
  }

  async function syncNow() {
    if (!st.connected) return;
    if (busy) { again = true; return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { status({ error: 'offline: will sync when back online' }); return; }
    busy = true; status({ syncing: true });
    try {
      const remote = await download();
      const local = cfg.getLocal();
      const merged = remote ? merge(local, remote) : local;
      cfg.applyMerged(merged);
      await upload(merged);
      status({ lastSync: Date.now(), error: '', syncing: false });
    } catch (e) {
      status({ error: /expired|sign-in|popup|closed/i.test(e.message) ? 'Tap “Sync now” to reconnect Google Drive' : e.message, syncing: false });
    } finally { busy = false; if (again) { again = false; schedule(1500); } }
  }
  function schedule(ms) { if (!st.connected) return; clearTimeout(timer); timer = setTimeout(syncNow, ms ?? 4000); }

  async function connect() {
    await getToken(true);                     // must run from a tap: Google shows its consent popup
    status({ connected: true, error: '' });
    await syncNow();
  }
  function disconnect() {
    try { if (token && root.google) google.accounts.oauth2.revoke(token, () => {}); } catch (e) {}
    token = null; tokenExp = 0; fileId = null; status({ connected: false, lastSync: 0, error: '' });
  }
  function init(c) {
    cfg = c || {};
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => schedule(1000));
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') syncNow(); });
    }
    status({});
  }
  async function resume() { if (st.connected) { try { await getToken(false); await syncNow(); } catch (e) { status({ error: 'Tap “Sync now” to reconnect Google Drive' }); } } }

  root.DriveSync = { init, connect, disconnect, schedule, syncNow, resume, merge, get state() { return { ...st }; }, FILE, SCOPE };
  if (typeof module !== 'undefined') module.exports = root.DriveSync;
})(typeof self !== 'undefined' ? self : globalThis);
