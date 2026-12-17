# **ShelfScan – Final feature implementation list**

Only work still to do is listed. Status: **Partial** = some of it exists · **New** = not started.
The agreed journey is in `user-journey.md`; update it when an item here is built.

## **1. Must have**

These are important for a reliable, easy-to-use family shopping experience.

| #   | Feature                                                        | Status  | Notes                                                                                                                                               |
| --- | -------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Scan a handwritten / printed paper list into the shopping list | New     | Photo → reader → lines fill the paste sheet to check and fix → `ShopList.parseLines`. See note below.                                               |
| 2   | Reliable family sync with conflict-free merging                | Partial | Merge + internet relay done. Left: no-signal store (direct over hotspot), after the two-phone test.                                                 |
| 3   | Shopping item assignment between family members                | New     | "For Asha" on a list entry; syncs like any list edit. Low priority: duplicate detection already stops double buys; decide after a real family trip. |
| 4   | Budget alerts                                                  | Partial | Amber/red bar exists. Add a vibration when the cart crosses the budget. No threshold settings (keep it simple).                                     |
| 5   | Pack MRP when the shelf label is missing                       | New     | Photograph the pack; the reader already reads MRP. Cheapest no-label fallback.                                                                      |
| 6   | Support kg, grams, litres, pieces and dozen                    | Partial | kg/g/L/ml/pc done. Add dozen.                                                                                                                       |
| 7   | Large-text and large-button accessibility mode                 | New     | Do together with 8.                                                                                                                                 |
| 8   | Simple Marathi/Hindi interface for non-technical users         | New     | UI is English-only today; needs a translation layer.                                                                                                |
| 9   | Keep stored data safe from browser clean-up                    | Partial | `storage.persist()` is requested. Add: tell the user if refused; nudge to install on the Home Screen.                                               |

**Paper list note:** the reader (PP-OCRv4 + Devanagari model) is trained on printed text, so handwriting,
especially Devanagari, may read poorly. That's why the lines always land in the paste sheet for checking, never
straight into the list. Measure on real handwritten lists (English, Hindi, Marathi) before promising it.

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

0. **Two-phone test on the family's Android phones** (QR pairing on the live relay, `/pair-test/` hotspot,
   `/gpu-test/`, torch/zoom, Marathi on real labels). A gate for everything below, not a feature.
1. Family sync reliability: the no-signal (hotspot) case, using the test results.
2. Dozen unit; item assignment if the family trip shows it's needed.
3. Paper list scan (must-have 1).
4. Marathi/Hindi interface + large text.
5. No-label fallback: read the pack MRP.
6. Budget vibration and data safety (must-have 4, 9).
7. Good-to-have features.

**One important rule:** Keep all essential shopping operations free of mandatory cloud AI, offline-capable and simple enough for your parents to use without assistance.

