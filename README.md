# ShelfScan: shopping list, shelf-label scanner and running cart total

Live: https://swapnil-bhamat.github.io/shelf-scan/ (install it from there: it works offline).

Make the shopping list at home, share it with family, then photograph shelf price labels in the store. The app reads
the label (**English, Hindi, Marathi**) on the phone itself, adds the item to the cart, ticks it off the list and keeps
a running total against your budget. No account, no sign-in, and your data stays on your phones.

| List and cart | Scan a label | Paper list | मराठी | Large text (हिन्दी) |
| --- | --- | --- | --- | --- |
| <img src="screens/list-cart.png" width="160"> | <img src="screens/scan.png" width="160"> | <img src="screens/paper-list.png" width="160"> | <img src="screens/marathi.png" width="160"> | <img src="screens/large-text-hindi.png" width="160"> |

## The shopping trip

```mermaid
flowchart TD
    subgraph HOME["🏠 At home"]
        A["Add items (name, quantity, unit)<br/>or paste a list · names can be general<br/>Butter - 500gm · Wheat - 10kg · दूध 1 लीटर"] --> B["One list: To buy"]
        B --> C["Estimate from past prices<br/>List estimate ₹2,450 · Budget ₹3,000"]
        C -. trim the list .-> A
    end

    subgraph FAMILY["👥 Family (optional, pair once)"]
        P1["Phone A: Share with family<br/>shows a QR code"] --> P2["Phone B: Join<br/>scans it with the back camera"]
        P2 --> P3["Both phones sync list, cart, budget<br/>whenever online, sealed end to end"]
    end

    C --> P1
    C --> S1
    P3 --> S1

    subgraph STORE["🛒 In the store"]
        S1["Tap Scan, put the dot on a label"] --> S2["Shutter: photo shows at once,<br/>label is read in the background"]
        S2 --> R{"Read sure?"}
        R -- yes --> S4["Item in cart"]
        R -- "unsure / far from last time's price" --> S3["Row shows one-tap prices<br/>₹134 read · ₹145 MRP · ₹45 last time · Type it"]
        S3 --> S4
        R -- "can't read<br/>(blurry / too dark)" --> S5["Retake, or type it"]
        S5 --> S4
        S4 --> M{"Matches the list?"}
        M -- sure --> T["Fills Butter: row shows Amul Butter 500 g, for Butter<br/>takes the planned amount: Soap ×5 (Undo)<br/>moves from To buy to In cart"]
        M -- unsure --> Q["For Shampoo on your list?<br/>Yes · No"]
        M -- no --> X["Extras: impulse buys, with their total"]
        Q -- Yes --> T
        Q -- No --> X
        T --> BU["Budget bar: ₹ in cart + about ₹ still to buy<br/>amber when the projection goes over, red when the cart does"]
        X --> BU
        BU --> S1
        T -. family phones see<br/>✓ Shampoo picked by Ravi .-> P3
    end

    BU --> D["✅ Done shopping"]

    subgraph DONE["📒 After the trip"]
        D --> H["Trip saved to history<br/>on every paired phone"]
        D --> N["Unbought items move<br/>to the next list"]
    end

    H -. past prices .-> C
    N -. next time .-> A
```

### 1. At home: make the list
- The list and the cart are **one list**: what you plan to buy sits under **To buy**, and fills in as you shop.
- **＋ Add item** opens a small form: name, quantity and unit (pcs / kg / g / L / ml / dozen). Leave the price empty and it goes
  on the list. Names can be general ("Butter", "Soap"): the scan fills in the brand and price later.
- **Paste a list** takes a whole list at once, one item per line ("Butter - 500gm", "Wheat - 10kg", "Shampoo - 2",
  "दूध 1 लीटर", "Bananas - 2 dozen"), split into the same fields. Tap any item to change it or remove it.
- **📷 Scan a list written on paper** (in the same sheet): photograph a handwritten or printed list. It's read on the
  phone; the lines land in the box to check and fix, then **Add to list**. Two-column lists, a heading and misread
  digits next to a unit ("5kg" read as "skg") are handled; check Hindi/Marathi names, handwriting reads less well.
- After a few trips the app estimates the list from past prices ("List estimate ₹990 · Budget ₹3,000"), so it can be
  trimmed at home rather than at the counter. Items never bought before show as "N items with no price yet".

### 2. Share with family (optional)
- **Pair once:** Settings → **Share with family** shows a QR code; on the other phone Settings → **Join a family** and
  scan it with the back camera (the phone's own camera app works too). Each phone asks for a first name once.
- From then on the phones sync by themselves whenever both are online (mobile data or Wi-Fi, same room or across
  town): list, cart, budget and finished trips. No scanning again.
- "✓ Shampoo picked by Ravi" pops up, and the list shows who's getting what, so nobody buys it twice.
- The header chip shows who you're connected to; a bar says "Not connected to Asha · will sync when back online".
  Both phones keep working offline and catch up later.
- **Locked phones:** a phone's browser stops all connections while the screen is locked (that's the phone saving
  battery; no web app can stay connected then). So a phone tells the others before it sleeps ("Ravi's phone is locked
  or ShelfScan is closed", chip "👥 Ravi · asleep"), and on unlock it checks its connection within ~3 s, reconnects if
  needed and swaps all changes. Nothing is lost while a phone sleeps. To stay live the whole trip, turn on
  Settings → **Keep the screen on while ShelfScan is open** (uses more battery).
- **Before a trip:** the relay keeps nothing, so phones catch up only while both have ShelfScan open. Open it on both
  phones for a moment before you go. If you open it alone, the bar says who isn't online and when you last synced
  ("Ravi is not online. Ask them to open ShelfScan to get their latest changes. Last synced with Ravi Wed 6:40 pm").
- **Private:** the family key exists only on the paired phones. Everything is encrypted before it leaves the phone; the
  relay that passes it on can't read it and stores nothing. Settings → **Stop family sharing** any time; each phone keeps
  its own copy. Not shared: learned names, tuning samples, AI key, full-size photos.

How pairing and sync work:

```mermaid
sequenceDiagram
    autonumber
    participant A as 📱 Asha's phone
    participant R as ☁️ Relay (stores nothing)
    participant B as 📱 Ravi's phone
    Note over A,B: Pair once, side by side
    A->>A: Share with family: make a secret key, show it as a QR code
    B->>A: Join: scan the QR code with the back camera
    Note over A,B: Both phones now hold the same key. The relay never sees it.
    A->>R: connect to room = hash of the key
    B->>R: connect to the same room
    R-->>A: peers: 2
    R-->>B: peers: 2
    Note over A,B: From now on, whenever both are online
    A->>A: scan Shampoo → seal the change with the key
    A->>R: sealed update (unreadable to the relay)
    R->>B: passes it on, keeps nothing
    B->>B: open with the key → merge (newest edit wins)
    B-->>B: "✓ Shampoo picked by Asha"
    Note over B: Ravi goes offline: both phones keep working
    B->>R: back online: send own changes
    R->>A: passes them on
    A->>R: sends its changes too
    R->>B: passes them on
    Note over A,B: Both phones end up the same. No scanning again.
```

### 3. In the store: scan
- Tap **Scan**, put the **dot** on the label you want (shelf tags are often side by side) and press the shutter. The
  photo shows at once; set the quantity (pieces, or kg / g / L / ml for loose items) and tap Add. The camera is
  ready for the next label while labels are read in the background, in order.
- The app reads the name, final price, MRP and offers ("Buy 1 Get 1", "2 for ₹99"). Loose items are charged by weight
  (500 g × ₹42/kg = ₹21), bananas and eggs by the dozen (₹48/dozen).
- **No shelf label?** Photograph the **MRP printed on the pack**: on the back of a pack only the MRP counts (dates,
  batch and helpline numbers are ignored), and the row says "MRP on pack", since the store may charge less.
- **Fewer typed prices:**
  - each shot keeps a second frame from a moment later, used when the first is blurry or reads unsure;
  - a price far from what the same product cost last trip (more than 1.5× either way) is flagged;
  - an unsure row shows its price choices for one tap: read · MRP · last time · Type it;
  - **torch** and **zoom** buttons appear when the phone offers them (Android Chrome), and a dark shelf gets a
    "turn on the torch" hint.
- Picked the wrong label? Tap the one you want on the preview → **Read this label** (works later from the cart too).
- Tap an item's thumbnail for the full photo (pinch to zoom) and fix anything right there.
- The same product scanned twice is flagged with **Remove** / **Keep both**; nothing is merged without asking.

### 4. One list while shopping: To buy · In cart · Extras
- A scanned label **fills its list item**: the row moves from **To buy** to **In cart** and shows what you actually
  took, "Amul Butter 500 g · for Butter" (with Undo). It works across languages (butter = मक्खन = लोणी,
  wheat = atta = गेहूं = पीठ…) and despite OCR typos.
- It takes the **planned amount**: one scan of a Lux label fills "Soap - 5" with ×5; a 5 kg atta bag fills
  "Wheat - 10kg" with ×2. Change it on the row if you take fewer, or set the quantity on the photo before adding
  (a quantity you set always wins). If you take fewer, the rest stays under To buy ("3/5").
- Unsure matches ask on the row ("For *Milk* on your list? Yes / No"). Items not on the list go under **Extras** with
  their total: that's where overspending shows.
- Tick a To buy item by hand if you got it without scanning, or tap it and type the price.
- The header shows "₹1,210 in cart + about ₹1,770 to buy = ₹2,980 of ₹3,000". It turns amber when the projected total
  goes over budget (or the cart passes 85 % of it) and red when the cart itself is over.

### 5. Done shopping
- **Done shopping** saves the trip (total, savings, items) to history on every paired phone and empties the cart.
- Whatever wasn't bought (or what's left of it) moves to the next list.
- The clock icon shows monthly totals and each trip's items. Opening the app with items in the cart asks: continue
  this trip, or start a new one.

## Language and large text
Settings → **English · हिन्दी · मराठी** (the first time it follows the phone's language) and **Large text and buttons**.
Prices and numbers stay in English digits, as printed on labels.

## Install as an app (PWA)
- **Android (Chrome, Edge, Samsung Internet):** open the site → tap **Install** in the app's banner (or browser menu →
  Install app). It gets its own icon, opens full screen, and long-pressing the icon offers **Scan / Add item / History**.
- **iPhone / iPad (Safari):** Share → **Add to Home Screen** (the app shows this hint once).
- **Desktop Chrome/Edge:** install icon in the address bar.
- First open downloads the offline reader (~48 MB) once with a progress note; then "ready offline" shows and everything,
  including Hindi/Marathi reading, works in airplane mode. App updates don't download the reader again.
- New versions install in the background; a "New version ready · Reload" bar appears (never in the middle of a scan).

## Your data stays on your phone
```mermaid
flowchart LR
    subgraph PHONE["📱 Your phone"]
        D1["List, cart, budget,<br/>trip history"]
        D2["Label photos"]
        D3["What the reader learned,<br/>tuning samples"]
        D4["AI key (if any)"]
    end
    PHONE <-- "sealed updates<br/>(only if paired)" --> RL["☁️ Family relay<br/>can't read · stores nothing"]
    RL <--> FP["📱 Family phones"]
    PHONE -- "label photo<br/>(only if AI is turned on)" --> AI["🤖 AI service you chose"]
    PHONE -. "never" .-x US["🚫 No app server,<br/>no account"]
```

No account and no app server holding your data: the list, cart, budget, trip history, what the reader learned and the
label photos are stored only on the phone (localStorage + IndexedDB). Only two things ever leave it:
- **Family sync** (if you pair): sealed updates to your paired phones through the relay, which can't read or keep them.
- **AI double-check** (if you turn it on): the label photo, to the AI service you chose, with your own key.

The app asks the browser to keep its storage from being cleared automatically. There is no backup file: a lost
phone starts fresh (a paired phone still has the shared data).

## Optional: AI double-check with your own key (power users)
The offline reader always works without it. Settings (gear icon) → AI double-check: choose a service, paste your key,
tap **Test key**. **Load models** fetches the service's current model list (OpenRouter's is filtered to models that read
images).

| Service | Notes |
|---|---|
| Google Gemini | default `gemini-3.5-flash-lite`; key from aistudio.google.com |
| Anthropic Claude | default `claude-haiku-5-5`; browser calls use the `anthropic-dangerous-direct-browser-access` header |
| OpenAI | default `gpt-5.4-mini`; if the browser call is blocked, use OpenRouter with an OpenAI model |
| OpenRouter | one key for many vendors (OpenAI, Google, Anthropic, Meta…) |
| Mistral · Groq · xAI · Together | OpenAI-compatible; pick a vision model with Load models |
| Other | any OpenAI-compatible URL that allows browser (CORS) calls and accepts images |

Modes: **Off** · **Only when the offline reader is unsure** (default) · **Double-check every scan** (the item is added
at once; if the AI reads a different price the row shows "Gemini reads ₹129: use it"). If both agree, the price counts
as confirmed. The key is stored only on that phone and sent only to the chosen service; use one with a monthly
spending limit. AI-assisted scans are saved as labelled tuning samples for improving the offline reader.

---

## For developers

Plain static site: no framework, no bundler for the app, no package.json. See `CLAUDE.md` for the file map and
conventions, and `user-journey.md` for the agreed product journey and its status.

### Run and deploy
- Local: `python3 -m http.server 8765` and open http://localhost:8765 (localhost counts as secure for camera and
  service worker).
- Deploy: every push to `main` publishes to GitHub Pages through `.github/workflows/pages.yml` (`tools/dist.sh` copies
  only the served files). Test other branches locally; production comes only from `main`.
- Release: bump `VERSION` in `sw.js` on any change to app files. If you change files in `ocr/`, also bump the `OCR`
  cache name and the sizes in `OCR_FILES`.
- Dev pages published with the site: `/pair-test/` (QR-paired WebRTC over a phone hotspot) and `/gpu-test/` (CPU vs
  WebGPU speed of the reader on a real phone).

### How a label is read

```mermaid
flowchart LR
    F["Shutter<br/>photo + 2nd frame"] --> AIM["aim.js<br/>cut out the label<br/>under the dot"]
    AIM --> DET["PaddleOCR PP-OCRv4<br/>find + read lines<br/>(Web Worker)"]
    DET --> DV{"Devanagari or<br/>unreadable lines?"}
    DV -- yes --> HI["PP-OCRv5 Devanagari model<br/>re-reads them (hybrid.js)"]
    DV -- no --> PA
    HI --> PA["parser.js<br/>name, price, MRP, offer,<br/>sure or unsure"]
    PA --> CK["checks: last trip's price,<br/>2nd frame, optional AI"]
    CK --> CART["cart row + list match<br/>(list.js)"]
```

- `ocr/`: PaddleOCR PP-OCRv4 (text detection + recognition, ONNX) run by onnxruntime-web (WASM), plus the PP-OCRv5
  Devanagari line model.
- `ocr-worker.js`: runs the reader in a Web Worker, so the camera, buttons and cart never freeze while a label is read.
  Browsers that can't do this fall back to reading on the page.
- `aim.js`: shelf tags printed side by side get merged by OCR ("MRP 890/-MRP 950/-MRP 1020/-"), so the aimed label is
  cut out *before* OCR: on a 480-px grey copy it finds long near-vertical/horizontal lines (frames, dividers) beside
  the aim point and keeps the cell between the nearest ones. Then `parser.split` groups the lines inside the cell into
  labels and `parser.pick` takes the one at the aim point. ~10 ms per photo. On 63 printed labels: 94% right when
  aimed, 90% in a wide shot, and every price it marked as sure was right (`node tools/multi-eval.cjs DIR`).
- `parser.js`: the label "understanding" engine, offline and layout-independent:
  1. Every number gets role scores (MRP / final price / discount ₹ / discount % / per-kg / size) from nearby words
     ("MRP", "Our/Deal/Special/DMart Price", "Only", "Off", "Save", "per kg", "ml"…) and text size.
  2. Every reading is scored; ones where the maths agrees win (MRP − off = price, MRP × (1 − %) = price,
     "2 for ₹99", price ≤ MRP). The gap to the runner-up is the confidence.
  3. Name = the most product-like text anywhere; wrapped lines are joined.
  4. Learns from your corrections: garbled OCR name → your name; new price words ("Smart Buy ₹89").
  5. Offers: Buy X Get Y, BxGy, 1+1, N for ₹X.
- Scan flow: the shutter freezes the label inside the guide box and reading starts at once. Added items show
  "Reading label…"; anything you change meanwhile is kept when the read finishes. Blur (Laplacian variance) and
  darkness (mean brightness) are checked on the photo; a label with no readable price becomes a red row with
  Retake / Type it.
- WebGPU isn't used yet: same quality, and only partly faster (text finding and Hindi lines ~2× on a laptop, English
  lines slower). `/gpu-test/` measures it on real phones before we decide.
- Storage: cart and budget in localStorage (with a small thumbnail per item); full photos (1600 px JPEG) in IndexedDB
  (`shelfscan-photos`). `sw.js` serves everything cache-first, so the app and models work offline after the first load.

#### Hindi / Marathi (hybrid OCR)
- PaddleOCR finds every text line and reads English and numbers. Lines it can't read (Devanagari) are straightened,
  cropped and re-read by PaddleOCR's PP-OCRv5 Devanagari model (`ocr/devanagari_PP-OCRv5_mobile_rec.onnx`, 8 MB,
  Apache-2.0, run by `devarec.js` in the OCR worker), see `hybrid.js`: phase 1 re-reads suspect lines; only if
  Devanagari is found does phase 2 re-read the rest, the words next to the headline number, and cross-check English
  price rows. The model reads ₹ as ३/२/र now and then; `hybridOCR.fixRupee` repairs that from the main model's text.
  It replaced Tesseract (Dec 2026): on the Devanagari hold-out set price 77→83 %, name 72→74 %, half the re-read time.
- `parser.js` knows एमआरपी / एम.आर.पी., डीमार्ट मूल्य/किंमत, हमारा मूल्य, आमची किंमत, विक्री किंमत, केवल/सिर्फ/फक्त,
  छूट/सूट/बचत, 1 पर 1 मुफ्त / 1 वर 1 मोफत / खरीदें 1 पाएं 1, कोई भी 2 ₹199 में, Devanagari digits ०-९.

#### Shopping list and family sync
- `list.js`: splits list lines, matches list entries to scanned names (English / Hinglish / Hindi / Marathi word groups
  plus OCR-typo tolerance), counts pack sizes and estimates cost from past trips.
- `family.js`: pairing key and link, sealing (deflate + AES-GCM, key from HKDF), merging (newest edit wins per item
  and list entry, deletions kept), splitting big updates, and the WebSocket connection with reconnect.

### Family sync relay (set up once, by whoever hosts the app)
Paired phones sync through a tiny Cloudflare Worker in `relay/`. It passes sealed (end-to-end encrypted) messages
between phones paired with each other and stores nothing: no database, request logs off. The free plan is plenty.
1. Create a free account at https://dash.cloudflare.com/sign-up (no card needed for the free plan).
2. In a terminal: `cd relay && npx wrangler@4 login` → the browser opens → **Allow**.
3. `npx wrangler@4 deploy`. The first time it asks for a `workers.dev` subdomain (any free name). It prints the relay
   address, e.g. `https://shelfscan-relay.<name>.workers.dev`.
4. Put that address in `RELAY` in `index.html` (for testing, `localStorage['cartTotal.relay']` overrides it).

Pages allowed to connect are listed in `relay/wrangler.toml` (`ORIGINS`); add your site there if you host elsewhere.
Test locally without an account: `npx wrangler@4 dev --port 8787 --ip 127.0.0.1`, then `python3 tools/e2e/relay.py`.

### Tests and measurement
- Unit tests: `node tools/test-suite.cjs` (parser on real and synthetic OCR, list matching, paper lists, family
  sealing/merging, Devanagari reader, translations). `node tools/i18n-check.cjs` lists any English text in the app
  that has no Hindi/Marathi yet (`keys` as argument prints them all).
- Browser tests (Playwright, serve on :8765, mocked services, no keys needed):
  - `tools/e2e/scan-flow.py`: the whole scan flow (draws its own labels; needs pillow, numpy, ffmpeg). The two-labels /
    tap-to-pick part runs only when the private sheet photo in `ocr/test-images/` is present.
  - `tools/e2e/list-flow.py`: shopping list. `tools/e2e/reader-flow.py`: past-price flag, one-tap prices, second frame,
    dark hint, torch/zoom. No camera needed.
  - `tools/e2e/family-flow.py`: two browsers pair by QR (fake camera) and sync through a relay (local `wrangler dev`
    or `RELAY=https://…`).
  - `tools/e2e/pwa-install-offline-update.py`: install, offline scan, update (env `URL`, `VIDEO`, `HTTPLOG`).
  - The others play label videos from `/tmp/<name>.y4m` and print results to eyeball: offline English and
    Hindi/Marathi scans, every AI vendor's request format and flows.
- Reader accuracy (watch the `!! SURE-WRONG` lines: a confidently wrong price is the worst failure):
  - English: `node tools/evalset.cjs tools/fixtures/syn_hold`
  - Hindi/Marathi: `OCRF=ocr_hybrid.json node tools/evalset.cjs tools/fixtures/deva5_hold` (`deva_*` are older
    Tesseract-era sets).
  - Tune on `*_train`, measure on `*_hold`; never tune on the hold-out sets.
  - Synthetic labels: `python3 tools/gen-labels.py out <seed> <count> [deva]` renders photo-like labels in 14 Indian
    retail formats with glare, tilt, blur and JPEG noise, then `REC=dir node tools/hybrid-run.mjs out` reads them
    (dir = the Devanagari model as `inference.onnx` + `dict.txt`; needs ocr-node, onnxruntime-node, sharp,
    @napi-rs/canvas; without `REC` it uses Tesseract, for comparison).
  - Model sets on real photos: `node tools/ocr-compare.mjs DIR`.
- Field data: the app keeps labels it was unsure about or that you corrected (photo + OCR + your values). Tap
  "N labels saved to improve scanning" → Export, then `node tools/import-tuning.cjs export.json field/` and
  `node tools/evalset.cjs field/` to measure and tune on your own stores' labels.

### Rebuild the OCR bundle

```sh
cd tools && npm i @gutenye/ocr-browser onnxruntime-web esbuild && node build.mjs
```
Copy `ort-wasm-simd-threaded.{wasm,mjs}` from `onnxruntime-web/dist` and the models from
`@gutenye/ocr-models/assets` into `../ocr`.
