// ShelfScan service worker.
//  · SHELL cache: the small app files, renamed on every release (VERSION).
//  · OCR cache: the ~48 MB offline reader. Its name changes only when those files change,
//    so app updates don't download it again.
//  · The page asks for {type:'precache'} once; progress is posted back so the user sees
//    "Downloading for offline use… 42%". After that the app works with no network at all.
//  · Updates wait for the user ("Update ready · Reload"), so a shopping trip is never interrupted.
const VERSION = '13';
const SHELL = 'cart-shell-v' + VERSION;
const OCR = 'cart-ocr-v1';
const SHELL_FILES = ['./', './index.html', './parser.js', './ocr-worker.js', './hybrid.js', './aim.js', './ai.js', './list.js', './family.js', './vendor/qrcode.js', './vendor/jsQR.js',
  './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png', './favicon-32.png'];
const OCR_FILES = [
  ['ocr/ocr.bundle.js', 10354524], ['ocr/ort-wasm-simd-threaded.mjs', 24738], ['ocr/ort-wasm-simd-threaded.wasm', 14848852],
  ['ocr/ch_PP-OCRv4_det_infer.onnx', 4745517], ['ocr/ch_PP-OCRv4_rec_infer.onnx', 10822323], ['ocr/ppocr_keys_v1.txt', 26249],
  ['ocr/tess/tesseract.min.js', 66695], ['ocr/tess/worker.min.js', 123724], ['ocr/tess/tesseract-core-simd-lstm.wasm.js', 3938657],
  ['ocr/tess/lang/hin.traineddata.gz', 1389692], ['ocr/tess/lang/mar.traineddata.gz', 1966154],
];
const isOCR = url => url.pathname.includes('/ocr/');

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await c.addAll(SHELL_FILES.map(u => new Request(u, { cache: 'reload' })));
    if (!self.registration.active) await self.skipWaiting();     // first install: take over at once
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keep = new Set([SHELL, OCR]);
    for (const k of await caches.keys()) if (!keep.has(k) && (k.startsWith('cart-') || k.startsWith('cart-total-'))) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function post(msg) { for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(msg); }

let precaching = null;
async function precache() {
  const c = await caches.open(OCR);
  const total = OCR_FILES.reduce((a, [, n]) => a + n, 0);
  let done = 0;
  for (const [u, size] of OCR_FILES) {
    const url = new URL(u, self.registration.scope).href;
    if (await c.match(url)) { done += size; continue; }
    const res = await fetch(url, { cache: 'reload' });
    if (!res.ok) throw new Error(`${u}: ${res.status}`);
    // stream it to report progress, then store
    const reader = res.body.getReader(), chunks = [];
    let got = 0, last = 0;
    for (;;) {
      const { done: end, value } = await reader.read(); if (end) break;
      chunks.push(value); got += value.length;
      if (got - last > 512 * 1024) { last = got; post({ type: 'precache-progress', done: done + got, total }); }
    }
    await c.put(url, new Response(new Blob(chunks), { headers: res.headers }));
    done += size; post({ type: 'precache-progress', done, total });
  }
  return { done: total, total };
}

self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type === 'skip-waiting') self.skipWaiting();
  if (d.type === 'precache') {
    precaching = precaching || precache().then(r => { post({ type: 'precache-done', ...r }); }, err => { post({ type: 'precache-error', message: String(err && err.message || err) }); }).finally(() => { precaching = null; });
  }
  if (d.type === 'version' && e.ports[0]) e.ports[0].postMessage({ version: VERSION });
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;              // AI services and Google: always network
  if (req.mode === 'navigate') {                                 // app pages: cached shell, works offline
    e.respondWith(caches.match('./index.html', { ignoreSearch: true }).then(hit => hit || fetch(req)));
    return;
  }
  const cacheName = isOCR(url) ? OCR : SHELL;
  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(cacheName).then(c => c.put(req, copy)); }
    return res;
  })().catch(() => caches.match('./index.html')));
});
