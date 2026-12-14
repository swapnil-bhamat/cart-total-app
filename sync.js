// Google Drive sync in the app's hidden folder (drive.appdata): no server, the user's own Drive.
// Works offline: changes are kept on the phone and pushed when the connection is back.
//   DriveSync.init({clientId, getLocal, applyMerged, onStatus})
//   DriveSync.connect() (needs a tap: opens Google's consent popup) · disconnect() · schedule() · syncNow()
//   DriveSync.merge(a, b) is pure and exported for tests.
// Shared cart (family / team): DriveSync.share. One JSON file in the owner's own Drive (drive.file scope: the app
// sees only files it made or the user picked), shared by Drive permission with each member's Google account.
// Every phone polls the file's version every few seconds while the app is open; on a change it downloads, merges
// (same merge: newest edit per item, tombstones) and writes back only if its merge adds something. Two phones
// writing at once can overwrite each other's write, but the loser still has its items and re-writes them on its
// next poll, so everyone converges. Shared: items, deletions, budget and trips finished in this shared cart.
//   share.create(name) · invite(email) · members() · join(fileId) · leave() · link() · syncNow() · state
(function (root) {
  const SCOPE = 'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file';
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
    if (!res.ok) { const e = new Error(`Drive error ${res.status}`); e.status = res.status; throw e; }
    return res;
  }
  const multipart = (meta, json) => { const b = 'ct' + Math.random().toString(36).slice(2); return [`--${b}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\ncontent-type: application/json\r\n\r\n${json}\r\n--${b}--`, `multipart/related; boundary=${b}`]; };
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
    const [body, type] = multipart({ name: FILE, parents: ['appDataFolder'] }, json);
    const j = await (await api('POST', `${UP}/files?uploadType=multipart&fields=id`, body, type)).json();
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

  // ---------- shared cart ----------
  const SLS = 'cartTotal.share.v1', POLL = 5000;
  let sh = { id: null, name: '', owner: false, version: '', lastSync: 0, me: null, members: [], error: '', syncing: false };
  try { Object.assign(sh, JSON.parse(localStorage.getItem(SLS) || '{}'), { error: '', syncing: false }); } catch (e) {}
  let sBusy = false, sAgain = false, sDirty = false, sTimer = null, poller = null;
  const sSave = () => { try { localStorage.setItem(SLS, JSON.stringify({ id: sh.id, name: sh.name, owner: sh.owner, version: sh.version, lastSync: sh.lastSync, me: sh.me, members: sh.members })); } catch (e) {} };
  const sStatus = (p) => { Object.assign(sh, p || {}); sSave(); cfg.onShare && cfg.onShare({ ...sh, ready: !!token && Date.now() < tokenExp }); };
  // what goes into the shared file: the current cart, not this phone's learned names or personal history
  const pick = (d, id) => ({ app: 'shelfscan-shared', name: sh.name, items: d.items || [], deleted: d.deleted || {}, budget: d.budget || 0, budgetAt: d.budgetAt || 0, trips: (d.trips || []).filter(t => t.shared === id) });
  const canon = d => JSON.stringify([(d.items || []).map(i => i.id + ':' + (i.u || 0)).sort(), Object.keys(d.deleted || {}).sort(), d.budget || 0, d.budgetAt || 0, (d.trips || []).map(t => t.id).sort()]);
  const errText = e => /expired|sign-in|popup|closed/i.test(e.message) ? 'Tap to reconnect Google' : e.status === 404 || e.status === 403 ? 'You no longer have access to this shared cart' : e.message;
  async function whoAmI() {
    if (sh.me) return sh.me;
    const j = await (await api('GET', `${API}/about?fields=user(displayName,emailAddress)`)).json();
    sh.me = { name: (j.user && j.user.displayName) || '', email: (j.user && j.user.emailAddress) || '' }; sSave(); return sh.me;
  }
  async function sharedSync() {
    if (!sh.id) return;
    if (sBusy) { sAgain = true; return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { sStatus({ error: 'offline: your items are kept and shared when back online' }); return; }
    sBusy = true; sStatus({ syncing: true });
    try {
      const id = sh.id, meta = await (await api('GET', `${API}/files/${id}?fields=version,name`)).json();
      if (meta.version !== sh.version || sDirty) {
        sDirty = false;
        const remote = meta.version === sh.version ? null : await (await api('GET', `${API}/files/${id}?alt=media`)).json();
        const local = cfg.getLocal(), merged = remote ? merge(local, remote) : local;
        if (remote) cfg.applyMerged(merged);
        let version = meta.version;
        if (!remote || canon(pick(merged, id)) !== canon(remote)) {
          const j = await (await api('PATCH', `${UP}/files/${id}?uploadType=media&fields=version`, JSON.stringify(pick(merged, id)), 'application/json')).json();
          version = j.version;
        }
        sh.version = version;
      }
      sStatus({ lastSync: Date.now(), error: '', syncing: false });
    } catch (e) { sStatus({ error: errText(e), syncing: false }); }
    finally { sBusy = false; if (sAgain) { sAgain = false; setTimeout(sharedSync, 300); } }
  }
  // local change: push soon. Poll while the app is on screen.
  function sSchedule(ms) { if (!sh.id) return; sDirty = true; clearTimeout(sTimer); sTimer = setTimeout(sharedSync, ms ?? 800); }
  function sPoll() {
    clearInterval(poller); poller = null;
    if (!sh.id || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    poller = setInterval(() => { if (token && Date.now() < tokenExp - 60000) sharedSync(); }, POLL);
  }
  function link(id) { const l = root.location || {}; return `${l.origin || ''}${l.pathname || '/'}#join=${id || sh.id}`; }
  async function create(name) {
    await getToken(true);
    name = (name || 'Family').trim().slice(0, 40) || 'Family';
    const me = await whoAmI();
    sh.name = name;
    const local = cfg.getLocal(), [body, type] = multipart({ name: `ShelfScan shared cart: ${name}.json`, mimeType: 'application/json', description: 'Shared shopping cart used by the ShelfScan app. Editing it by hand can break the cart.' }, JSON.stringify(pick(local, 'none')));
    const j = await (await api('POST', `${UP}/files?uploadType=multipart&fields=id,version`, body, type)).json();
    sStatus({ id: j.id, name, owner: true, version: j.version, lastSync: Date.now(), members: [{ name: me.name, email: me.email, role: 'owner' }], error: '' });
    sPoll(); return j.id;
  }
  async function invite(email) {
    if (!sh.id) throw new Error('Create or join a shared cart first');
    email = String(email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a Google account email');
    const msg = `Join our ShelfScan cart "${sh.name}": open ${link()} on your phone and sign in with this Google account.`;
    await api('POST', `${API}/files/${sh.id}/permissions?sendNotificationEmail=true&emailMessage=${encodeURIComponent(msg)}`, JSON.stringify({ type: 'user', role: 'writer', emailAddress: email }), 'application/json');
    await members().catch(() => {});
  }
  async function members() {
    if (!sh.id) return [];
    const j = await (await api('GET', `${API}/files/${sh.id}?fields=name,permissions(displayName,emailAddress,role)`)).json();
    const m = (j.permissions || []).filter(p => p.emailAddress).map(p => ({ name: p.displayName || '', email: p.emailAddress, role: p.role }));
    sStatus({ members: m }); return m;
  }
  // Google's file picker, limited to the invited file: with drive.file, a file someone else made is reachable
  // only after the user picks it once (needs CART_CONFIG.googleApiKey; app id = the client id's project number)
  function loadPicker() {
    if (root.google && google.picker) return Promise.resolve();
    return new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://apis.google.com/js/api.js'; s.onload = () => gapi.load('picker', { callback: ok, onerror: () => no(new Error('Could not load the Google file picker')) }); s.onerror = () => no(new Error('Could not load the Google file picker (offline?)')); document.head.appendChild(s); });
  }
  async function pickFile(id) {
    await loadPicker();
    return new Promise((ok, no) => {
      const view = new google.picker.DocsView(google.picker.ViewId.DOCS).setFileIds(id).setMode(google.picker.DocsViewMode.LIST);
      let b = new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setTitle('Tap the shared cart, then Select')
        .setCallback(d => { if (d.action === google.picker.Action.PICKED) ok(); else if (d.action === google.picker.Action.CANCEL) no(new Error('Joining was cancelled')); });
      const app = String(cfg.clientId || '').split('-')[0];
      if (/^\d+$/.test(app)) b = b.setAppId(app);
      if (cfg.apiKey) b = b.setDeveloperKey(cfg.apiKey);
      b.build().setVisible(true);
    });
  }
  async function join(id) {
    id = String(id || '').replace(/^.*[#&?]join=/, '').replace(/[^\w-]/g, '');
    if (!id) throw new Error('That invite link is not complete');
    await getToken(true);
    let meta;
    try { meta = await (await api('GET', `${API}/files/${id}?fields=name,version`)).json(); }
    catch (e) {
      if (e.status !== 404 && e.status !== 403) throw e;
      await pickFile(id);
      try { meta = await (await api('GET', `${API}/files/${id}?fields=name,version`)).json(); }
      catch (e2) { throw new Error(e2.status === 404 || e2.status === 403 ? 'This Google account was not invited to that cart. Ask for an invite to this email.' : e2.message); }
    }
    await whoAmI();
    const name = String(meta.name || '').replace(/^ShelfScan shared cart: /, '').replace(/\.json$/, '') || 'Shared';
    sStatus({ id, name, owner: false, version: '', lastSync: 0, error: '' });
    await sharedSync(); members().catch(() => {}); sPoll();
  }
  function leave() { clearInterval(poller); poller = null; sStatus({ id: null, name: '', owner: false, version: '', lastSync: 0, members: [], error: '' }); }
  async function sResume() { if (!sh.id) return; sPoll(); try { await getToken(false); await sharedSync(); } catch (e) { sStatus({ error: 'Tap to reconnect Google' }); } }
  async function reconnect() { await getToken(true); sStatus({ error: '' }); await sharedSync(); sPoll(); }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { sPoll(); if (document.visibilityState === 'visible' && token) sharedSync(); });
  const share = { create, invite, members, join, leave, link, reconnect, resume: sResume, syncNow: sharedSync, schedule: sSchedule, pick, get state() { return { ...sh }; } };

  root.DriveSync = { init, connect, disconnect, schedule, syncNow, resume, merge, share, get state() { return { ...st }; }, FILE, SCOPE };
  if (typeof module !== 'undefined') module.exports = root.DriveSync;
})(typeof self !== 'undefined' ? self : globalThis);
