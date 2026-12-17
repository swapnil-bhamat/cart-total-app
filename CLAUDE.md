# CLAUDE.md

ShelfScan (formerly Cart Total): an offline PWA that reads Indian shelf price labels (English, Hindi, Marathi) with the phone camera and
keeps a running cart total against a budget. Plain static site: no framework, no bundler for the app, no package.json.
README.md is the user-facing doc; this file covers what you need when changing the code.

## Product direction
All user data stays on the phone: no accounts, no app server holding user data. Read `user-journey.md` (the agreed
journey: shopping list, QR-paired family sync via a sealed relay that stores nothing, offline reader first; cloud AI
only as an opt-in power-user extra) before adding features.

## Layout

| File | Role |
| --- | --- |
| `index.html` | The whole UI + app logic in one inline `<script>`: camera + shutter → capture preview (qty/unit/price) → background reading queue (`JOBS`, `pump`, `runJob`, `applyRead`), cart rows (keyed re-render), item sheet, budget, start-of-visit continue/new prompt, history, settings, tuning samples, SW registration/update bar. Exposes `window.__shelfscan` test hooks. Loads `parser.js`, `hybrid.js`, `aim.js`, `ai.js`, `list.js`, `family.js` as classic scripts (`vendor/qrcode.js`, `vendor/jsQR.js` lazily). Family sync UI: `famStart`, `famMsg`, `famFlush` (changes collected by `stamp()` in `OUT`). One list (`render`: To buy = open `S.list` entries, In cart = items, Extras; list entries edit in the item sheet via `openSheet(null, entry)`, no price = to buy), `autoMatch` + `planQty` (a match takes the planned amount unless `user.qty`), `carryList`, paste sheet `#pSheet` (also ``#pFile`: a photo of a paper list → `AI.readList` (needs the AI reader; the scan button is off without it) → the box, never straight into the list). |
| `lang.js` | App language (English · हिन्दी · मराठी) `I18N`: English text is the key; `tx('…')` plain, `t\`…${x}…\`` built from pieces (`{0}` placeholders; Hindi/Marathi may drop the plural `s`), `dom()` translates the page's fixed text at start (`[data-t]` = whole innerHTML, `[data-nt]` = leave alone). Loaded first. Browser + Node. |
| `aim.js` | `Aim.cell(imageData, ax, ay)`: finds the printed cell (label frame / dividers) around the aim point *before* OCR, because PaddleOCR merges text across neighbouring labels. Then `parser.split`/`pick` choose the label inside the cell. Browser + Node. |
| `ocr-worker.js` | Runs `ocr/ocr.bundle.js` in a Web Worker so the UI never blocks during OCR; shims `Image` (→ createImageBitmap) and `document.createElement('canvas')` (→ OffscreenCanvas). `index.html` falls back to page-thread OCR if it fails. Tesseract (Hindi/Marathi) already runs in its own worker. |
| `parser.js` | Label understanding engine. `parse(lines, memory?)` → `{name, price, mrp, offer, sure, why, alts}`; `learn(memory, result, item)` learns from user corrections. Pack mode: text from the back of a pack (≥2 `PACK_RE` markers, no `SHELF_RE` selling words) takes only the printed MRP (`why` 'MRP printed on the pack'), so dates / batch / helpline numbers never become a price. `split` first runs `unmerge`: a grid of labels read as one cell comes back as joined lines ("279 185", "MRP 379/ MRP 235/-"); where ≥2 lines repeat an anchor (MRP/Only/bare price) at the same x, every line crossing that x is cut there. UMD-style IIFE: sets `self.parseLabel/learnLabel` in the browser, `module.exports = {parse, learn}` in Node. |
| `hybrid.js` | Hybrid OCR glue: PaddleOCR finds/reads lines, a second reader re-reads suspect/Devanagari lines in two phases (`run(..., {paddle:true})` + `fixRupee` for the Paddle Devanagari model). Runs in browser and Node. |
| `devarec.js` | PP-OCRv5 Devanagari line reader (pre/post-processing only: 48 px BGR input, CTC decode). Used in `ocr-worker.js` (`rec` message), the page fallback and `tools/hybrid-run.mjs` (`REC=dir`). Browser + Node. |
| `list.js` | Shopping list engine `ShopList`: `parseLines` ("Wheat - 10kg" → {name, q:10000, u:'g'}), `score` (list entry vs scanned name: EN/Hinglish/HI/MR word groups + OCR-typo tolerance; ≥`SURE` ticks, ≥`ASK` asks), `pack`/`got`/`remain`/`cost` (a dozen = 12 pc), `teach` (the shopper's Yes / No / hand-picked entry, kept in `S.links` `{e, i, y, at}` and synced; `score(entry, item, links)` follows it), Browser + Node. |
| `family.js` | Family sync `Family`: pairing link/key (`newKey`, `link`, `parseLink`), relay room = SHA-256 of key, `seal`/`open` (deflate + AES-GCM, HKDF from key), pure `merge` (newest `u` per item, `ut` per list entry, tombstones), `parts` (split under relay limit), `connect` (WebSocket, back-off reconnect). Browser + Node. |
| `ai.js` | Optional BYOK AI reader (`AI.readLabel/readList/test`, provider registry `AI.providers`: Gemini, Anthropic, OpenAI, OpenRouter). The app fixes the model per vendor (`model`; the shopper never picks one, a stored `model` is ignored); only vendors we can preselect a vision model for are listed. Paper lists are read only this way (handwriting is beyond the offline reader). Calls vendors directly from the browser. |
| `sw.js` | Service worker. Two caches: `SHELL` (`cart-shell-v${VERSION}`) for app files, `OCR` (`cart-ocr-v1`) for the ~48 MB models. Updates wait for the user to tap Reload. |
| `ocr/` | Vendored binaries: `ocr.bundle.js` (PaddleOCR PP-OCRv4 via @gutenye/ocr-browser + onnxruntime-web), ONNX det/rec models, `ppocr_keys_v1.txt` (recognizer charset), `devanagari_PP-OCRv5_mobile_rec.onnx` + `devanagari_dict.txt` (Hindi/Marathi lines). Don't hand-edit. |
| `relay/` | Cloudflare Worker + one Durable Object per room (`worker.js`, `wrangler.toml`): forwards sealed binary messages between paired phones, stores nothing, sends `{"peers":n}`. Not served by Pages (not in `dist.sh`). Local: `npx wrangler@4 dev --port 8787 --ip 127.0.0.1`; test `tools/e2e/relay.py`. |
| `tools/pair-test/` | Dev page: QR-paired WebRTC over a hotspot with a walk-away log (vendored qrcode-generator MIT, jsQR Apache-2.0). Not deployed. |
| `tools/gpu-test/` | Dev page (published at `/gpu-test/`): times the app's models on CPU vs WebGPU on a real phone (runtime from jsDelivr, models from `ocr/`). Decides whether WebGPU ships. |
| `screens/` · `marketing/` | Phone screenshots (`manifest.webmanifest` install screenshots + README; served) · LinkedIn demo videos (not served). Made from the real app with a seeded sample trip. |
| `tools/` | Node/Python dev tooling: tests, eval, label generator, OCR bundle build. Not served to users (not in SW caches). |

## Commands

- Unit tests (must stay green, currently 138/138): `node tools/test-suite.cjs` (includes `tools/i18n-check.cjs`: every English text in index.html needs Hindi + Marathi in `lang.js`; `node tools/i18n-check.cjs keys` lists them)
- Parser accuracy on a fixture set: `node tools/evalset.cjs tools/fixtures/syn_hold` (add `all` or a format name as 2nd arg for verbose misses).
  Hindi/Marathi: `OCRF=ocr_hybrid.json node tools/evalset.cjs tools/fixtures/deva5_hold` (OCR from the app's reader: PaddleOCR + the
  Devanagari model; tune on `deva5_train`). `deva_hold`/`deva_train` hold older Tesseract-era OCR output, kept for comparison.
  Watch the `!! SURE-WRONG` lines: a confident wrong price is the worst failure.
- Local serve: `python3 -m http.server` (localhost counts as secure for camera/SW). E2E scripts expect port **8765**.
- Browser E2E (Playwright, mocked services): `python3 tools/e2e/scan-flow.py` is the self-contained regression test for the scan flow (asserts, exit code, needs pillow/numpy/ffmpeg).
  `python3 tools/e2e/family-flow.py`: two browsers pair by QR (fake camera) and sync via the relay (needs `wrangler dev` on :8787 or `RELAY=https://…`; ffmpeg).
  `python3 tools/e2e/list-flow.py`: shopping list (paste, estimate, auto-tick, ask, extras, carry-over), asserts + exit code, no camera.
  `python3 tools/e2e/reader-flow.py`: past-price flag + one-tap price choices, second-frame fallback (blurry / unreadable), torch/zoom buttons; asserts, no camera.
  The others (`scan-english.py`, `scan-hindi-marathi.py`, `ai-vendors.py`, `pwa-install-offline-update.py`) read fake camera video from `/tmp/<name>.y4m` and print results to eyeball. Shared scan step: `tools/e2e/scan_helper.py`.
- Multi-label accuracy: `node tools/multi-eval.cjs DIR [verbose]` (DIR/ocr.json `{key:{aim|wide:{W,H,target,lines}}}` + truth.json);
  `SPLIT=1 node tools/evalset.cjs …` runs single-label sets through split+pick to check they don't regress.
- Field data: `node tools/import-tuning.cjs export.json field/` then `node tools/evalset.cjs field/`.
- Generate synthetic labels: `python3 tools/gen-labels.py out <seed> <count> [deva]`, then `REC=dir node tools/hybrid-run.mjs out` (dir = `inference.onnx` + `dict.txt` of the Devanagari model; needs ocr-node, onnxruntime-node, sharp, @napi-rs/canvas installed ad hoc; without REC: Tesseract, for comparison).
- Compare OCR model sets on real photos: `node tools/ocr-compare.mjs` (see its header).

## Deploy (GitHub Pages)

- Live: https://swapnil-bhamat.github.io/shelf-scan/ (repo `swapnil-bhamat/shelf-scan`, Settings → Pages → Source: GitHub Actions).
- `.github/workflows/pages.yml` runs on every push to `main`: `sh tools/dist.sh` copies only the served files into `dist/`
  (no tools/fixtures/docs, never `ocr/test-images/`) and publishes it. No manual deploy step.
- **Production comes only from `main`** (owner's rule: testing must never touch the live site). The workflow refuses other
  branches. Test a branch locally (`python3 -m http.server`); never push untested work to `main`.
- **`main` is locked: changes reach it only through a pull request** (GitHub ruleset "Protect main": PR required,
  no direct or force pushes). Work on a branch, test locally, push the branch, open a PR; the owner merges it.
  Never push to `main` and never merge PRs yourself.
- The app lives under `/shelf-scan/`: keep every path relative (`sw.js`, manifest `start_url`/`scope` are `./`).
- GitHub Pages can't set headers: every file gets `Cache-Control: max-age=600`. Fine: browsers re-check `sw.js` for
  updates regardless, and the app caches the OCR models itself (`cart-ocr-v1`).
- If you add a served file, add it to `tools/dist.sh` too (and `SHELL_FILES` in `sw.js`).
- Old host https://shelfscan-india.netlify.app is retired.

## Conventions and gotchas
- Item shape: `{id, name, price, mrp, qty, qu, unit, offer, thumb?, box?, status?, err?, check?, why?, alts?, ai?, user?, added, u}`.
  `box` = the read label's outline, 0..1 of the photo. `dupOk` = "Keep both" on a flagged duplicate. `by` = first name of who added it, `dev` = device id of the phone reading it (only that phone marks it interrupted after a reload). `alts` may hold `{price, why:'last time'}` (from `pastFor`: same name + pack size on an earlier trip; ×/÷`PAST_OFF` away sets `check`). `li` = the list entry it fills (`'x'` = shopper said not on the list), `ask` = unsure match awaiting Yes/No.
  `S.list` entries: `{id, name, q, u:'pc'|'g'|'ml', ut (last edit), done?, by?}` (careful: `u` is the unit here, not the edit time); deletions in `S.listDel`; learned list matches in `S.links` (list.js `teach`) (`done` true/false only when ticked by hand; otherwise progress is counted from the cart). `u` (last edit time)
  and `S.deleted` (tombstones) are kept so paired phones can merge later. Full photos are in IndexedDB `shelfscan-photos` (store `p`, key = item id);
  `prunePhotos` drops ones whose item is gone. Tap-to-re-read (`reaim`) re-queues the job with a new aim point.
  `unit` is the price basis (`pc` | `kg` | `l` | `dz`); `qu` is the quantity unit (`pc` | `kg` | `g` | `l` | `ml` | `dz`), so 500 g of a
  ₹42/kg item is `{price:42, unit:'kg', qty:500, qu:'g'}`. `status`: `reading` | `ai` | `failed` (absent = done).
  `user` marks fields the shopper typed while the label was being read; `applyRead` never overwrites those.
- Responsiveness rules: never do OCR or other heavy work on the page thread (use the worker / queue); the shutter must
  show the preview immediately (it currently takes ~70–100 ms); AI calls never hold up the reading queue.
- Blur threshold `BLUR_MIN` (index.html) was calibrated on synthetic labels: reads hold up to a score of ~700 and fail
  below ~190. Recalibrate with real phone photos if it flags too often or too rarely.

- **Releasing:** bump `VERSION` in `sw.js` on any change to shell files. If you add a shell file, add it to `SHELL_FILES`.
  If you change anything in `ocr/`, bump the `OCR` cache name **and** update byte sizes in `OCR_FILES` (used for download progress).
- Keep `parser.js`, `hybrid.js`, `aim.js`, `list.js`, `family.js` runnable in Node (no DOM access) since the tests/eval require them directly.
- Tuning workflow: tune on `*_train` fixtures, measure on `*_hold`; never tune against the hold-out sets.
  Fixture files hold real PaddleOCR output (`ocr.json` / `ocr_hybrid.json`) plus `truth.json`; OCR line shape is `{text, box:[[x,y]×4], mean}`.
- `list.js` word groups: keep English, Hinglish, Hindi and Marathi spellings together when adding products.
- `parser.js` matches English plus Hindi/Marathi price words and Devanagari digits (०-९); keep both when adding keywords.
- localStorage keys (all prefixed `cartTotal.`): `v1` (cart/budget/history), `memory.v1` (learned names/price words),
  `tuning.v1` (saved samples), `ai.v1` (AI settings + key), `family.v1` (family key, member names, `seen`: last sync time per phone), `name`, `device`, `awake` (keep the screen on), `relay` (test override), `offline`, `dismiss.*`, `lang` (`en`|`hi`|`mr`), `big` (large text). (`gcid`, `drive.v1`, `share.v1`, `dev` belonged to the
  removed Drive sync; the app deletes them on start.)
  Changing a stored shape needs a migration or a new versioned key.
- AI keys stay on-device and go only to the chosen vendor. Anthropic browser calls need the
  `anthropic-dangerous-direct-browser-access` header.
- Rebuilding the OCR bundle (`cd tools && node build.mjs`, see README): `build.mjs` patches @gutenye's Recognition.js so
  the 0.5 confidence cut-off reads `globalThis.OCR_MIN_MEAN` (low-confidence lines hide Devanagari).
- **Every user-visible text goes through `tx`/`t`** and gets Hindi + Marathi in `lang.js` (the test suite fails otherwise). Keep `t`/`tx` free: a local variable named `t` or `tx` in a function that translates breaks it (`Zoom()` pans with its own `tx`, so it uses `I18N.tx`).
- Code style: compact, dense JS (short helpers, long lines, few comments except a header block per module explaining
  the design). Match it.
