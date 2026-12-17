# **ShelfScan – Final feature implementation list**

Only work still to do is listed. Status: **Built** = done in the browser, waiting for your phone test (see Open points) · **Partial** = some of it exists · **New** = not started.
The agreed journey is in `user-journey.md`; update it when an item here is built.

## **1. Must have**

These are important for a reliable, easy-to-use family shopping experience.

| #   | Feature                                                        | Status  | Notes                                                                                                                                               |
| --- | -------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Scan a handwritten / printed paper list into the shopping list | Built   | In the paste sheet, read by the AI reader (your own key): the offline reader failed on real handwriting. Open point 2. |
| 2   | Reliable family sync with conflict-free merging                | Partial | Merge + internet relay done. Left: no-signal store (direct over hotspot), after the two-phone test.                                                 |
| 3   | Shopping item assignment between family members                | New     | "For Asha" on a list entry; syncs like any list edit. Low priority: duplicate detection already stops double buys; decide after a real family trip. |
| 4   | Budget alerts                                                  | Built   | Amber/red bar and a vibration when the cart first goes over budget (already there).                                                                 |
| 5   | Pack MRP when the shelf label is missing                       | Built   | Pack backs read only the printed MRP (dates, batch, helpline ignored); row says "MRP on pack". Open point 3.                                        |
| 6   | Support kg, grams, litres, pieces and dozen                    | Built   | "dozen" in the quantity pickers; "₹48/dozen" labels; "Bananas - 2 dozen" fills ×2 dozen.                                                            |
| 7   | Large-text and large-button accessibility mode                 | Built   | Settings → "Large text and buttons". Open point 5.                                                                                                  |
| 8   | Simple Marathi/Hindi interface for non-technical users         | Built   | Settings → English · हिन्दी · मराठी (default: phone language); 304 texts each. Open point 4.                                                         |
| 9   | Keep stored data safe from browser clean-up                    | Built   | Settings says whether the browser protects the data; install bar says installing keeps it safe. Open point 6.                                       |
| 10  | List matching by our own trained model                         | Partial | Learning from the shopper's answers is built (synced). Next: a small model (~5–10 MB, offline) trained on our data. See note. |

**Paper list note:** the offline reader (PP-OCRv4 + Devanagari model) is trained on printed text and didn't read real
handwriting well enough (tested by hand, December 2026), so paper lists are read by the AI reader only: the scan button
is off until a key is set in Settings, and it needs internet. The AI model is picked by the app per vendor (no model
choice for the user). The lines still land in the paste sheet for checking, never straight into the list.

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

## **2. Good to have**

These improve convenience, intelligence and long-term usefulness.

| #   | Feature                                                               | Status  | Notes                                                                            |
| --- | --------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------- |
| 1   | Smart item suggestions while creating lists (incl. frequently bought) | New     | `list.js` word groups + items from past trips.                                   |
| 2   | Repeat a past list (monthly shopping template)                        | Partial | Unbought items carry over. Add one tap in history: "Copy this trip to the list". |
| 3   | Show who purchased an item and when                                   | Partial | Who (`by`) is shown; add when.                                                   |
| 4   | Stale past-price note                                                 | New     | Show the age of a past price in the estimate ("₹270, 4 months ago").             |

## **3. Skipped for now**

- **Voice input** (Marathi/Hindi lists, "घेतले" confirmation): browser speech recognition sends audio to Google/Apple
  and doesn't work offline, which breaks "everything stays on the phone". The paper-list scan covers list entry instead.
- **Barcode scanning** (and a barcode → product/price cache): a barcode holds only the product's ID, never its
  price, so it can't save typing the price. Free product lookups (Open Food Facts, no key) give name/brand/size but
  no prices, cover few Indian products, and send what's being bought off the phone. Pack MRP (must-have 5) covers
  the no-label case instead.
- **Voice feedback / audio guidance**: possible offline (`speechSynthesis`), revisit after the Marathi/Hindi interface.

## **Implementation order**

0. **Two-phone test on the family's Android phones.** Done 17 Dec 2026 on home Wi-Fi (branch served from the laptop,
   test relay on the laptop): QR pairing, add / tick / same-item edit / delete / budget, one phone offline then back,
   locked phone catching up, learned matches crossing phones: all passed. Left: mobile data on the live relay (after
   the merge), `/pair-test/` hotspot, `/gpu-test/`, torch/zoom.
1. Family sync reliability: the no-signal (hotspot) case, using the test results.
2. Dozen unit; item assignment if the family trip shows it's needed.
3. Paper list scan (must-have 1).
4. Marathi/Hindi interface + large text.
5. No-label fallback: read the pack MRP.
6. Budget vibration and data safety (must-have 4, 9).
7. List matching model (must-have 10): training data + test set, train, measure, ship if it wins.
8. Good-to-have features.

**One important rule:** Keep all essential shopping operations free of mandatory cloud AI, offline-capable and simple enough for your parents to use without assistance.

## **Open points: test by hand on your phone**

Phone test results, 17 Dec 2026: reader on shelf labels mostly right; pack MRP unreliable (print differs per product:
skipped for now); Marathi/Hindi fine; paper list via Gemini reads well, but "तूप" didn't tick "Patanjali Cow Ghee"
(fixed: vowel length + learning; the model in must-have 10 is the lasting fix); data-protection and install texts are
too long: make them one short line with details a tap away (to do).

1. **Dozen unit:** scan a real "per dozen" label (bananas, eggs) in a store. Check it shows "/dozen", and that
   "Bananas - 2 dozen" on the list fills with ×2 dozen (not ×24).
2. **Paper list (now with the AI reader):** Settings → AI reader → Google Gemini, paste a key from
   aistudio.google.com (free tier), Test key. Then write lists by hand (English, Hindi, Marathi, one in two columns)
   and Paste or scan a list → 📷 Scan a list written on paper. Check:
   - without a key the button is greyed out and says it needs the AI reader;
   - how many lines needed fixing before Add to list, and how long the read takes on mobile data;
   - the same with Claude or OpenAI if you have those keys (the model is fixed by the app).
3. **Pack MRP** (skipped for now, December 2026): in a store, photograph the back of 5–10 packs (biscuits, oil, salt, a Marathi/Hindi pack) where the
   MRP is printed. Check the price is the MRP, the row says "MRP on pack", and a pack with no MRP visible says
   "No price found" (never a date or batch number as the price).
4. **Marathi / Hindi wording:** Settings → मराठी, then हिन्दी. Use the app for a trip in each and note any word that
   sounds odd or that your parents don't understand; I wrote the translations and they need a native speaker's check
   (all texts are in `lang.js`, one line each). Also check: on a phone set to Hindi or Marathi, a fresh install opens
   in that language without touching Settings.
5. **Large text:** Settings → Large text and buttons, on your parents' phone. Check nothing is cut off and the
   buttons are easy to tap, especially the bottom bar and the quantity − / + buttons.
6. **Data protection:** on your phone and your parents', open Settings and read the line under "Your cart, budget and
   history stay on this phone". After installing to the home screen it should say "Protected"; tell me if it doesn't.

