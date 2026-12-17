# ShelfScan: user journey

Everything stays on the shopper's phones. No accounts, no sign-in, and nobody else (including us) can read the
shopper's lists, carts or history.
- Family phones sync through a small relay that only passes **sealed** updates between phones paired with each other.
  They are locked with a key that only those phones have, so the relay can't read them, and it stores nothing.
- The only other thing that leaves the phone is the optional AI reader for power users (their own key, sent only
  to the AI service they pick): it double-checks labels and reads handwritten paper lists.

## The whole trip at a glance

```mermaid
flowchart TD
    subgraph HOME["🏠 At home"]
        A["Add items (name, quantity, unit)<br/>or paste a list, or scan a paper list · names can be general<br/>Butter - 500gm · Wheat - 10kg · दूध 1 लीटर"] --> B["One list: To buy"]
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

## 1. At home: make the list

- **One list for the whole trip.** The shopping list and the cart are the same list: planned items sit under
  **To buy**, scanned ones under **In cart**, unplanned ones under **Extras**.
- **Add item** is a small form: name, quantity and unit (pcs / kg / g / L / ml), price left empty. Names can be
  general ("Butter", "Soap"); the scan in the store fills in the brand and the price.
- **Paste a list** for many at once, one item per line:
  - "Butter - 500gm"
  - "Wheat - 10kg"
  - "Shampoo - 2"
  - "दूध 1 लीटर"
- **Scan a paper list** (with the AI reader): for anyone who'd rather write the list by hand, photograph the paper.
  The AI service reads it (the offline reader can't read handwriting well enough); the lines fill the same paste box
  to check and fix before adding, never straight into the list. Without an AI key the button is off; typing or pasting
  always works.
- The app splits each line into item, size and quantity. Any item can be fixed with a tap.
- **Estimate before leaving:** after a few trips, the app uses past prices to show
  "List estimate ₹2,450 · Budget ₹3,000", so the list can be trimmed at home rather than at the counter.
  Items never bought before show as "3 items with no price yet".
- Items not bought last time are already on the list (see step 5).

## 2. Share with family (pair once with a QR code)

- **Pair once, with one scan:** phone A taps **Share with family** and shows a QR code. Phone B taps **Join** and
  scans it with the normal back camera. Both phones say "Connected to Asha" / "Connected to Ravi".
  That's the only time anyone scans.
- The first time, the app asks "Your name?" so the other phone can show who added or ticked what.
- From then on the phones stay paired and sync by themselves whenever both have internet (mobile data or Wi-Fi),
  in the same room or across town. So the list can be made together at home, even when one person is still at work.
- Both phones see the same list, cart and budget, and either one can add or edit. A third phone joins by scanning
  the QR code on any paired phone.
- **If a phone is locked:** phones can't stay connected while locked, so the locked phone says so first and the
  others show "Ravi's phone is locked" (not an error). On unlock it reconnects within seconds and catches up.
  Optional setting: keep the screen on while ShelfScan is open, so the phones stay live during the trip.
- **If a phone goes offline:** a bar says "Not connected to Asha · will sync when back online". Both phones keep working
  on their own, and their changes are combined the moment both are online again, whether that's after 1 minute or
  1 hour. No scanning again.
- **Store with no mobile signal at all:** one phone turns on its hotspot and the other joins it. The phones then
  sync directly over the hotspot. In that case only, if the phones are apart (out of hotspot range) for more than
  about 30 seconds, the app asks to scan the QR code once more. Everything syncs anyway once both are back online.
- **Unpair** any time in Settings; the other phone keeps its own copy.

## 3. In the store: scan and auto-tick

- Scan a label: **Butter** fills in. The row moves from To buy to In cart and shows "Amul Butter 500 g ₹270 ·
  for Butter" (with Undo in case it's wrong).
- **Planned amounts:** one scan takes the planned quantity: a Lux label fills "Soap - 5" with ×5, a 5 kg atta bag
  fills "Wheat - 10kg" with ×2. A quantity set on the photo wins; if fewer are taken, the rest stays to buy ("3/5").
- **Hindi/Marathi matching:** a built-in word list links butter / मक्खन / लोणी, wheat / atta / गेहूं / आटा / पीठ,
  sugar / चीनी / साखर, and other common groceries; spelling doesn't matter (तूप = तुप). Names the shopper corrects
  are remembered. Next: a small offline model of our own replaces the word list (see 7 below).
- **Learns from answers:** a Yes to "For तूप on your list?", a list entry picked by hand, a No or an Undo is
  remembered, so "Patanjali Cow Ghee" ticks तूप by itself next time. The family's phones share what was learned.
- **Unsure matches ask:** "For *Shampoo* on your list?" with one-tap answers: Yes · No (No = it's an extra, not on the list).
- **No duplicates:** when Asha picks the shampoo, the other phone's list shows "Shampoo ✓ by Asha",
  so nobody picks a second bottle. Scanning the same item twice by mistake is flagged as "In the cart twice".

## 4. Stay within budget while shopping

- **Projected total:** the budget bar shows "₹1,210 in cart + about ₹1,770 still to buy = ₹2,980 of ₹3,000".
  It turns amber, then red, as the total gets close to the budget, so trouble shows before the last aisle,
  not at checkout.
- **Extras section:** items bought that weren't on the list ("Extras: 3 items, ₹420") make impulse buys visible,
  since that's where the overspending happens.

## 5. Done shopping

- **Done shopping** saves the trip to history (total, savings, items) and empties the cart.
- Anything on the list that wasn't bought moves to the next list automatically ("2 items moved to your next list").
- The trip is saved on every paired phone.

## Reading labels

**Goal: almost every label goes into the cart with no typing, on every phone, offline, without an AI key.**
Most shoppers will never add a key, so the offline reader has to be as good as we can make it.

- **Best available on-device reader.** The offline reader works on every phone with no signal. It is small on-device
  AI, downloaded once, that reads English, Hindi and Marathi labels.
  - English stays on **PP-OCRv4**: the newer PP-OCRv5 models were tested on real shelf photos and did worse
    (v5 general: same prices, worse names; v5 English: 5/7 prices with one confidently wrong). Re-test when there are
    more real photos.
  - Hindi/Marathi: PP-OCRv5's **Devanagari reading model** (about 8 MB) replaced Tesseract (done): prices 77% → 83%
    on the Devanagari test labels, twice as fast per line, English unchanged.
  - Graphics chip (WebGPU): same reading quality, only speed. On a laptop, finding text and reading Hindi lines are about
    2× faster on the graphics chip, but English lines are slower, so the best mix makes English labels ~17% and Hindi
    labels ~33% faster. It costs ~15 MB more download. **Ships only if the phone test page (`/gpu-test/`) shows a clear
    gain on real phones**; phones without WebGPU keep the normal way.
  - Each upgrade ships only if it measurably reads more labels right on our test labels, and never gets more prices
    confidently wrong. Marathi especially must be checked on real labels.
- **Better photos, fewer misreads.** A hint when the shelf or photo is too dark ("turn on the torch") or shaky, a torch
  button, and zoom (1× · 2× · 3×) for labels on high or low shelves (torch/zoom where the phone allows it: Android
  Chrome, not iPhone). Every shot keeps a second frame from a moment later: it's used when the first is blurry, or when
  the first read is unsure and the second one is sure. (Not "only when both agree": two frames of the same label tend
  to make the same mistake, so agreement proves little.)
- **Use what the app already knows:**
  - **The shopping list:** when the list says "Butter", a half-read "Amu Buttr" is matched as butter.
  - **Past prices:** butter was ₹270 last trip, so a read of "₹27.0" or "₹2,700" is flagged, not trusted.
  - **The shopper's own corrections:** names and price words they fixed once are read right next time.
- **When unsure, one tap instead of typing.** The cart row shows its best guesses as buttons
  ("₹134 read · ₹145 MRP · ₹45 last time · Type it"); typing is the last resort.
- **Optional cloud double-check for power users:** with their own AI key, a cloud AI service checks the label when the
  phone is online. The key stays on the phone and goes only to that service. Without a key, nothing leaves the phone.

## Settings

- A plain note: "Your lists, cart and history stay on this phone."
- **AI reader (your own key).** Pick a service and paste its key; the app chooses the model. It double-checks labels
  and reads paper lists. The offline reader always works for labels without it.

## Removed

- Google Drive backup & sync, and the Google Drive shared cart (no Google account needed any more).
- Invite links (WhatsApp or other): pairing is by QR code only, done once, together.

## Decisions

1. **No backup file.** History isn't sensitive or must-have data, so a lost phone simply starts fresh.
2. **Where the list lives:** list and cart are one list, grouped To buy · In cart · Extras (Dec 2026; replaced the
   separate list with a "List 4/12" bar). A scan takes the planned quantity; a filled item shows the product name with
   "for Butter" under it.
3. **Order of work:** remove Drive first (shown for review), then the shopping list, then QR sharing (starting with a
   quick test on two real phones over a hotspot), then the better reader.
4. **The relay never holds data, not even sealed copies** (Dec 2026). Phones swap changes only while both have
   ShelfScan open at the same moment; nothing waits on the relay while an app is closed. So a list edited on Wednesday
   reaches the other phone the next time both apps are open together (for example, both open it briefly before the
   trip). To make that visible, a phone opened alone says who isn't online and when it last synced with them
   ("Last synced with Ravi Wed 6:40 pm"). Pairing itself lasts until the phone's data is cleared or sharing is stopped; install the app on both phones
   (iPhone Safari deletes a website's data after ~7 days unused unless it's on the Home Screen).
5. **No voice for now** (Dec 2026): no spoken list entry, no "घेतले" voice confirmation, no spoken feedback.
   Speech recognition in the browser sends the audio to Google or Apple and doesn't work offline, which breaks
   "everything stays on the phone". Writing the list on paper and scanning it covers list entry instead. Spoken
   feedback could work offline; revisit it after the Marathi/Hindi interface. Full feature list and order: `plan.md`.
6. **Paper lists need the AI reader; the app picks the AI model** (Dec 2026). The offline reader didn't read real
   handwriting well enough, so the paper-list scan works only with an AI key (opt-in, the photo goes to that service)
   and is greyed out otherwise. The shopper chooses only the service and pastes a key; ShelfScan sets the model for
   each service (one that reads images and handwriting, fast and cheap), so nobody has to know model names.

7. **List matching by our own model** (Dec 2026). The word list can't cover every spelling and product. A small
   model (a few MB, offline, trained on our data: spelling by sound, grocery product types in four ways of writing,
   reader typos) replaces it; brands without a product word are learned from the shopper's answers. It ships only if
   it beats today's matching on a test set and never matches confidently when wrong.

## Status (Dec 2026)

- **Built and tested in the browser:** steps 1 (with the paper-list scan), 3, 4, 5; the Marathi/Hindi interface and large text;
  the dozen unit; the pack-MRP fallback; step 2 over the internet relay (pair once by QR, sync,
  offline bar, unpair); the reader items above except WebGPU.
- **Tested on two phones** (17 Dec 2026, home Wi-Fi): QR pairing and sync (add, tick, edit, delete, budget,
  offline catch-up, locked phone), learned matches; Marathi/Hindi interface, large text, data-protection line.
- **Still to test on phones:**
  - Sync over mobile data on the live site (after the merge).
  - The no-signal store case (direct sync over a hotspot, asking to scan again after ~30 s apart): test with
    `/pair-test/` first, then build.
  - `/gpu-test/` on both phones to decide on WebGPU.
  - Torch, zoom, second frame and Marathi on real labels.

