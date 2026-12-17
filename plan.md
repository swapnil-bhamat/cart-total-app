# **ShelfScan – Final feature implementation list**

Only work still to do is listed. Status: **Built** = done in the browser, waiting for your phone test (see Open points) · **Partial** = some of it exists · **New** = not started.
The agreed journey is in `user-journey.md`; update it when an item here is built.

## **1. Must have**

These are important for a reliable, easy-to-use family shopping experience.

| #   | Feature                                             | Status  | Notes                                                                                                                                                 |
| --- | --------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Reliable family sync with conflict-free merging     | Partial | Merge + internet relay done and tested on two phones. Left: mobile data on the live site, and the no-signal store (direct over a hotspot). |
| 2   | List matching by our own trained model              | Partial | Learning from the shopper's answers is built (synced). Next: a small model (~5–10 MB, offline) trained on our data. See note.                        |
| 3   | Shopping item assignment between family members     | New     | "For Asha" on a list entry; syncs like any list edit. Low priority: duplicate detection already stops double buys; decide after a real family trip.   |
| 4   | Support kg, grams, litres, pieces and dozen         | Built   | "dozen" in the quantity pickers; "₹48/dozen" labels; "Bananas - 2 dozen" fills ×2 dozen. Open point 1.                                               |
| 5   | Budget alerts                                       | Built   | Amber/red bar and a vibration when the cart first goes over budget.                                                                                   |

**List matching note (decided December 2026):** the hand-typed word groups in `list.js` don't scale. Matching a list
entry ("तूप", "sakhar 1kg") to a scanned name ("Patanjali Cow Ghee") moves to a small model we train ourselves:
- **What it learns:** spelling by sound (Devanagari ↔ Hinglish, from the open AI4Bharat Aksharantar transliteration
  data), ~2,000 grocery product types in English / Hinglish / Hindi / Marathi (built once, spot-checked by you), and
  reader-style typos (from our real OCR output).
- **What it doesn't need:** every brand. Names without a type word ("Vim", local brands) are asked once and learned
  from the shopper's answer (built, shared with the family).
- **Shape:** separate from the reader (photo → text stays PaddleOCR); text in, match score out; ONNX, cached once like
  the reader models; trained on the laptop CPU.
- **Gate:** ships only if it beats today's matching on a held-out test set (incl. real lists from the phone tests) and
  never matches confidently when wrong (ghee ≠ butter). The shopper's own answers always win over the model.

**Done and tested on phones (17 Dec 2026), removed from the list:** paper-list scan with the AI reader, Marathi/Hindi
interface, large text, data protection (now one short line in Settings). Reader on shelf labels: mostly right;
grid signs fixed; glare-hit labels (3 of 18 real photos) say "check" instead of guessing.

## **2. Good to have**

These improve convenience, intelligence and long-term usefulness.

| #   | Feature                                                               | Status  | Notes                                                                            |
| --- | --------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------- |
| 1   | Smart item suggestions while creating lists (incl. frequently bought) | New     | `list.js` word groups + items from past trips.                                   |
| 2   | Repeat a past list (monthly shopping template)                        | Partial | Unbought items carry over. Add one tap in history: "Copy this trip to the list". |
| 3   | Show who purchased an item and when                                   | Partial | Who (`by`) is shown; add when.                                                   |
| 4   | Stale past-price note                                                 | New     | Show the age of a past price in the estimate ("₹270, 4 months ago").             |

## **3. Skipped for now**

- **Pack MRP when the shelf label is missing** (built, phone test December 2026): each product prints its MRP
  differently, so it often fails on real packs. The code stays (it never takes a date or batch number as the price,
  it says "No price found"); revisit with more real pack photos.
- **Voice input** (Marathi/Hindi lists, "घेतले" confirmation): browser speech recognition sends audio to Google/Apple
  and doesn't work offline, which breaks "everything stays on the phone". The paper-list scan (with the AI reader) covers list entry instead.
- **Barcode scanning** (and a barcode → product/price cache): a barcode holds only the product's ID, never its
  price, so it can't save typing the price. Free product lookups (Open Food Facts, no key) give name/brand/size but
  no prices, cover few Indian products, and send what's being bought off the phone. Pack MRP (skipped, above) was meant to cover
  the no-label case instead.
- **Voice feedback / audio guidance**: possible offline (`speechSynthesis`), revisit after the Marathi/Hindi interface.

## **Implementation order**

0. **Merge the branch** (PR), then sync over **mobile data** on the live site (Wi-Fi off on both phones).
1. **No-signal store sync:** run `/pair-test/` (hotspot) on the two phones; if direct linking works, build it
   (must-have 1).
2. **List matching model** (must-have 2): test set first, then training data, train, measure, ship if it wins.
3. Item assignment, if a real family trip shows it's needed (must-have 3).
4. Good-to-have features.

**One important rule:** Keep all essential shopping operations free of mandatory cloud AI, offline-capable and simple enough for your parents to use without assistance.

## **Open points: test by hand on your phone**

1. **Dozen unit:** scan a real "per dozen" label (bananas, eggs) in a store. Check it shows "/dozen", and that
   "Bananas - 2 dozen" on the list fills with ×2 dozen (not ×24).
2. **Sync over mobile data** (after the merge): Wi-Fi off on both phones; add, tick, lock one phone, unlock.
3. **`/pair-test/`** on the two phones over a hotspot, no internet: does the direct link connect and survive walking
   apart? Decides how the no-signal sync is built.
4. **`/gpu-test/`** on both phones: decides whether the faster graphics-chip (WebGPU) mode ships.
5. **Torch and zoom buttons** on the camera, and the second-frame retry on a blurry photo, in a store.
6. **Large text on your parents' phone:** nothing cut off, buttons easy to tap.
7. **Marathi / Hindi wording:** note any word your parents find odd during a real trip (all texts in `lang.js`).
