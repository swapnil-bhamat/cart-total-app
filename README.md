# ShelfScan: offline shelf-label scanner + running cart total

Live: https://swapnil-bhamat.github.io/shelf-scan/ (install it from there: it works offline).

Reads labels in **English, Hindi and Marathi**.

Tap **Scan** and photograph a shelf price label. Set the quantity (pieces, or kg / g / L / ml for loose items) and tap Add:
the camera is ready for the next label at once, while labels are read in the background in the order you took them.
The app reads the item name, final price, MRP and any "Buy X Get Y" offer on the phone itself (no internet), and keeps a
running total against your budget (₹5,000 until you set one). Loose items priced per kg or litre ("Wheat ₹42/kg")
are charged by the weight you enter (500 g × ₹42/kg = ₹21).

## Install as an app (PWA)
- **Android (Chrome, Edge, Samsung Internet):** open the site → tap **Install** in the app's banner (or browser menu →
  Install app). It gets its own icon, opens full screen, and long-pressing the icon offers **Scan / Add item / History**.
- **iPhone / iPad (Safari):** Share → **Add to Home Screen** (the app shows this hint once).
- **Desktop Chrome/Edge:** install icon in the address bar.
- First open downloads the offline reader (~48 MB) once with a progress note; then "ready offline" shows and everything,
  including Hindi/Marathi reading, works in airplane mode. App updates don't download the reader again (separate cache).
- New versions install in the background; a "New version ready · Reload" bar appears (never in the middle of a scan).
- The app asks the browser to keep its storage (cart, history, learned data) from being cleared automatically.
- Re-release: bump `VERSION` in `sw.js`. If you change files in `ocr/`, also bump the `OCR` cache name and sizes list.

## Run it
The camera and offline mode need HTTPS:
1. Push this folder to a GitHub repo → Settings → Pages → deploy from branch.
2. Open the Pages URL once in Chrome on your phone (downloads about 40 MB of OCR models, once).
3. Menu → "Add to Home screen". From then on it works with no network.

Local dev: `python3 -m http.server` and open http://localhost:8000 (localhost counts as secure).

## Optional: AI double-check with your own key
Settings (gear icon) → AI double-check. Choose a service, paste your key, tap **Test key**. **Load models** fetches the
service's current model list (OpenRouter's list is filtered to models that read images).

| Service | Notes |
|---|---|
| Google Gemini | default `gemini-3.5-flash-lite`; key from aistudio.google.com |
| Anthropic Claude | default `claude-haiku-5-5`; browser calls use the `anthropic-dangerous-direct-browser-access` header |
| OpenAI | default `gpt-5.4-mini`; if the browser call is blocked, use OpenRouter with an OpenAI model |
| OpenRouter | one key for many vendors (OpenAI, Google, Anthropic, Meta…) |
| Mistral · Groq · xAI · Together | OpenAI-compatible; pick a vision model with Load models |
| Other | any OpenAI-compatible URL that allows browser (CORS) calls and accepts images |

Modes: **Off** (offline only) · **Only when the offline reader is unsure** (default) · **Double-check every scan**
(item is added at once; if the AI reads a different price the cart row shows "Gemini reads ₹129: use it").
If both readers agree, the price counts as confirmed. The key is stored only on that phone and is sent
only to the chosen service. Use a key with a monthly spending limit. Every AI-assisted scan is saved as a labelled
tuning sample, so the offline reader can be improved from real labels.

## Shopping list
- **At home:** with an empty cart the home screen is the list. Type or paste it, one item per line
  ("Butter - 500gm", "Wheat - 10kg", "Shampoo - 2", "दूध 1 लीटर"); the app splits each line into item and amount.
  After a few trips it estimates the list from past prices: "List estimate ₹990 · Budget ₹3,000".
- **In the store:** a scanned label ticks its list item by itself ("✓ Butter"), also across languages
  (butter = मक्खन = लोणी, wheat = atta = गेहूं = पीठ…, see `list.js`) and with OCR typos. Amounts count up: "Soap - 5"
  shows 3/5, "Wheat - 10kg" is done after two 5 kg bags. Unsure matches ask on the cart row ("For *Milk* on your list?
  Yes / No"); items not on the list are grouped under **Extras** with their total. Tap **List 4/12** above the cart to
  see or edit the list; tap a circle to tick an item by hand.
- **Budget:** the header shows "₹1,210 in cart + about ₹1,770 to buy = ₹2,980 of ₹3,000" and turns amber when the
  projected total goes over budget.
- **Done shopping:** what wasn't bought (or what's left of it) stays on the list for next time.

## Family sharing
- **Pair once:** Settings → **Share with family** shows a code; on the other phone Settings → **Join a family** and
  scan it (the phone's own camera app works too). Both phones ask for a first name, shown next to what each person adds.
- After that the phones sync by themselves whenever both are online: list, cart, budget and finished trips. "✓ Shampoo
  picked by Ravi" pops up so nobody buys it twice. A phone that was offline or closed catches up when it's back.
  The header chip shows who you're connected to; a bar says when you're not.
- **Private:** the family key is only in the code on the phones. Everything is encrypted on the phone before it goes
  to the relay (see below), which can't read it and stores nothing. Settings → **Stop family sharing** any time; each
  phone keeps its own copy. Not shared: learned names, tuning samples, AI key, full-size photos.

## Your data stays on your phone
No account, no sign-in, no server: the cart, budget, trip history, what the reader learned and the label photos are
stored only on the phone (localStorage + IndexedDB). Nothing is sent anywhere unless you turn on the AI double-check,
which sends the label photo to the AI service you chose. (Google Drive sync and the Drive shared cart were removed;
the app forgets their settings on first start.)

The same product scanned twice (same price, nearly the same name) is flagged on both rows with **Remove** /
**Keep both**; nothing is merged without asking.

Shopping history: "Done shopping" saves the trip; the clock icon shows monthly totals and each trip's items.

### Several labels in one photo
Shelf tags are often printed side by side, so the camera sees two or three at once. Put the **dot in the middle of the
viewfinder on the label you want**; that one is read and outlined on the preview. Picked the wrong one? Tap the label you
want on the preview, then **Read this label** (works later from the cart too).

### Photo of each item
Tap an item's thumbnail in the cart to open it with the full photo you took: pinch or double-tap to zoom, drag to pan,
⤢ for full screen. Check the label against what was read and fix the name, price or MRP right there. Full photos stay
on the phone (IndexedDB, removed with the trip they belong to).

## Family sync relay (setup once, by whoever hosts the app)
Paired phones sync through a tiny Cloudflare Worker in `relay/`. It passes sealed (end-to-end encrypted) messages
between phones paired with each other and stores nothing: no database, request logs off. Free plan is plenty.
1. Create a free account at https://dash.cloudflare.com/sign-up (no card needed for the free plan).
2. In a terminal: `cd relay && npx wrangler@4 login` → the browser opens → **Allow**.
3. `npx wrangler@4 deploy`. The first time it asks for a `workers.dev` subdomain (any free name). It prints the relay
   address, e.g. `https://shelfscan-relay.<name>.workers.dev`.
4. Put that address in `RELAY` in `index.html` (for testing, `localStorage['cartTotal.relay']` overrides it).
Pages allowed to connect are listed in `relay/wrangler.toml` (`ORIGINS`); add your site there if you host elsewhere.
Test locally without an account: `npx wrangler@4 dev --port 8787 --ip 127.0.0.1`, then `python3 tools/e2e/relay.py`.

## How it works
- `ocr/`: PaddleOCR PP-OCRv4 (text detection + recognition, ONNX) run by onnxruntime-web (WASM).
- `ocr-worker.js`: runs that reader in a Web Worker (with small shims for the page-only APIs the bundle uses), so the
  camera, buttons and cart never freeze while a label is read. Browsers that can't do this fall back to reading on the page.
- `parser.js`: the label "understanding" engine, offline and layout-independent:
  1. Every number on the label gets role scores (MRP / final price / discount ₹ / discount % / per-kg / size)
     from nearby words ("MRP", "Our/Deal/Special/DMart Price", "Only", "Off", "Save", "per kg", "ml"…) and text size.
  2. Every reading (MRP, price, discount) is scored; ones where the maths agrees win
     (MRP − off = price, MRP × (1 − %) = price, "2 for ₹99", price ≤ MRP). The gap to the runner-up = confidence.
  3. Name = most product-like text anywhere (sizes like "200 ml", proper words); wrapped lines are joined.
  4. Learns from your corrections: garbled OCR name → your name; new price words ("Smart Buy ₹89").
  5. Offers: Buy X Get Y, BxGy, 1+1, N for ₹X.
- Fewer typed prices: the shutter keeps a second frame a moment later and reads it when the first is blurry, or when the
  first read is unsure and the second is sure. A read price more than 1.5× away from what the same product (same pack
  size) cost on an earlier trip is flagged, and an unsure row shows its price choices (read, MRP, last time) for one tap.
  Torch and zoom buttons appear in the camera when the phone offers them (Android Chrome); a dark shelf gets a
  "turn on the torch" hint.
- WebGPU (graphics chip) isn't used yet: same quality, and only partly faster (text finding and Hindi lines ~2× on a
  laptop, English lines slower). `/gpu-test/` (`tools/gpu-test/`) measures it on a real phone before we decide.
- `tools/test-suite.cjs`: unit tests (real OCR from shelf photos + synthetic layouts + loose items per kg/litre). Run: `node tools/test-suite.cjs`
- `tools/gen-labels.py`: renders photo-like shelf labels in 14 Indian retail formats (DMart Off/Only cards, Buy X Get Y,
  shelf strips with You Save / % OFF, Our/Special/Deal Price, multi-buy, combo, kirana rate cards, selling-price stickers)
  with glare, tilt, blur and JPEG noise, plus ground truth. `tools/fixtures/syn_train` (tuning) and `syn_hold` (never tuned on)
  hold their real PaddleOCR output. Score: `node tools/evalset.cjs tools/fixtures/syn_hold`
- Field data: the app keeps labels it was unsure about or that you corrected (photo + OCR + your values).
  Tap "N labels saved to improve scanning" → Export. Then `node tools/import-tuning.cjs export.json field/`
  and `node tools/evalset.cjs field/` to measure and tune on your own stores' labels.
- Scan flow: the shutter freezes the label inside the guide box and reading starts immediately; the preview panel takes
  the quantity, unit and (optionally) a price you type. Added items show "Reading label…" until done; anything you
  change meanwhile (name, price, quantity) is kept when the read finishes. A blurred photo (Laplacian-variance check)
  shows "Image not clear, please retake photo"; a label with no readable price becomes a red row with Retake / Type it.
- `aim.js`: several labels in one photo. OCR merges text across neighbouring labels ("MRP 890/-MRP 950/-MRP 1020/-"),
  so the aimed label is cut out *before* OCR: on a 480-px grey copy it finds long, unbroken near-vertical/horizontal lines
  (frames, dividers) running beside the aim point and keeps the cell between the nearest ones. Then `parser.split`
  groups the lines inside that cell into labels and `parser.pick` takes the one at the aim point. ~10 ms per photo.
  Measured on 63 printed labels: 94% right when aimed, 90% in a wide shot of several labels, and every price it marked
  as sure was right (`node tools/multi-eval.cjs DIR`; `SPLIT=1 node tools/evalset.cjs …` checks single labels still read the same).
- Opening the app with items in the cart asks: continue this trip, or start new (saves the old trip to history).
- `sw.js`: cache-first service worker, so everything (incl. models) is served offline after first load.
- Cart + budget live in localStorage on the phone (with a small photo thumbnail per scanned item); full-size photos
  (1600 px JPEG) live in IndexedDB (`shelfscan-photos`).

## Hindi / Marathi (hybrid OCR)
- PaddleOCR finds every text line and reads English + numbers. Lines it can't read (Devanagari) are straightened,
  cropped and re-read by PaddleOCR's PP-OCRv5 Devanagari model (`ocr/devanagari_PP-OCRv5_mobile_rec.onnx`, 8 MB,
  Apache-2.0, run by `devarec.js` in the OCR worker), see `hybrid.js`: phase 1 re-reads suspect lines; only if
  Devanagari is found does phase 2 re-read the rest, the words next to the headline number, and cross-check English
  price rows. The model reads ₹ as ३/२/र now and then; `hybridOCR.fixRupee` repairs that from the main model's text.
  It replaced Tesseract (Dec 2026): on the Devanagari hold-out set price 77→83 %, name 72→74 %, half the re-read time.
- `parser.js` knows एमआरपी / एम.आर.पी., डीमार्ट मूल्य/किंमत, हमारा मूल्य, आमची किंमत, विक्री किंमत, केवल/सिर्फ/फक्त,
  छूट/सूट/बचत, 1 पर 1 मुफ्त / 1 वर 1 मोफत / खरीदें 1 पाएं 1, कोई भी 2 ₹199 में, Devanagari digits ०-९.
- Test sets: `tools/fixtures/deva5_train`, `deva5_hold` (Hindi, Marathi, bilingual; OCR from the current reader). Score: `OCRF=ocr_hybrid.json node tools/evalset.cjs tools/fixtures/deva5_hold`.
  `deva_train`/`deva_hold` are older sets read with Tesseract.
- Re-run OCR on generated labels: `python3 tools/gen-labels.py out 5 110 deva` then `REC=dir node tools/hybrid-run.mjs out`, where dir holds the model as `inference.onnx` + `dict.txt` (needs ocr-node, onnxruntime-node, sharp, @napi-rs/canvas; without REC it uses Tesseract via tesseract.js, for comparison)

## Browser tests (mocked services, no keys needed)
`tools/e2e/list-flow.py` checks the shopping list and `tools/e2e/reader-flow.py` the reader helpers (past-price flag, one-tap prices, second frame, torch/zoom); no camera needed. `tools/e2e/family-flow.py` pairs two browsers by QR (fake camera) and checks sync through a relay (local `wrangler dev` or `RELAY=https://…`). `tools/e2e/scan-flow.py` is self-contained (draws its own labels; needs pillow, numpy, ffmpeg) and checks the whole scan
flow with pass/fail and an exit code (the two-labels / tap-to-pick / photo zoom part runs only when the private sheet
photo in `ocr/test-images/` is present). The other `tools/e2e/*.py` (Playwright, serve this folder on :8765) play real label videos from `/tmp/<name>.y4m`: offline English and Hindi/Marathi scans, every AI vendor's
request format and flows (unsure → AI fills in, always → cart flag, blocked OpenAI → OpenRouter hint).

## Rebuild the OCR bundle
cd tools && npm i @gutenye/ocr-browser onnxruntime-web esbuild && node build.mjs
(copy ort-wasm-simd-threaded.{wasm,mjs} from onnxruntime-web/dist and the models from @gutenye/ocr-models/assets into ../ocr)
