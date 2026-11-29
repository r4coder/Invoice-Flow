# Verification log

## How I checked
- I generated 10 synthetic invoices with `tests/make_samples.py` (ReportLab). Each was built from known values, so I know the right answer for every field. Those answers are written by hand in `tests/expected.json`.
- `npm test` loads every PDF through the same `pdf.js` and `extractor.js` code the browser uses, and compares 10 values per invoice (supplier, number, PO, both dates, subtotal, VAT, total, line count, verdict). It also tests duplicate detection with a fake history.
- "Today" is fixed at 2026-11-29 so date checks don't drift.
- I also drove the real page with headless Chromium (Playwright): picked samples, ticked the "I've checked" box, approved, then re-uploaded the same invoice and confirmed it was stopped as a duplicate. No script errors.
- I read the "what to look at" messages for each invoice to check they were true and understandable, not only that the verdict matched.

## Results (final run: 100 of 100 values matched, plus 2 of 2 duplicate tests)

| # | Invoice | What's messy about it | Verdict | Right? |
|---|---|---|---|---|
| 01 | `01_clean.pdf` | Nothing. Baseline. | Looks safe | Yes |
| 02 | `02_math_error.pdf` | Lines add to 1,090.00; supplier's subtotal says 1,190.00. Dates written "12 October 2026". | Don't approve | Yes |
| 03 | `03_stacked_labels.pdf` | Labels sit above values; "7th October 2026"; descriptions wrap onto two lines; "Net total" and "Total due" wording. | Looks safe | Yes |
| 04 | `04_usd_discount.pdf` | Dollars; US dates (10/21/2026); negative discount line; no VAT. | Needs a look (currency, dates read as US) | Yes |
| 05 | `05_messy_minimal.pdf` | Sole trader. No table header, no VAT, "5.10.26", invoice number only in the title, no PO, different font. | Needs a look | Yes |
| 06 | `06_bad_dates_old_vat.pdf` | Invoice dated 25/12/2027; due date before invoice date; VAT at 17.5%. | Needs a look (3 checks) | Yes |
| 07 | `07_credit_note.pdf` | Credit note with negative amounts. | Needs a look (credit) | Yes (after fix below) |
| 08 | `08_scanned_image_only.pdf` | Page is a picture; no text layer. | Don't approve | Yes |
| 09 | `09_high_value.pdf` | £57,600; "Total (ex VAT)" / "Total (inc VAT)" labels; "Amount due" repeated; description ends in "2". | Needs a look (high value) | Yes |
| 10 | `10_line_math.pdf` | 8 × 45.00 shown as 460.00, but subtotal and total are consistent with the wrong line. | Needs a look (line maths) | Yes |
| D1 | 01 again, same supplier and number in history | Duplicate | Don't approve | Yes |
| D2 | 01 again, new number but same supplier, date and total | Possible duplicate | Needs a look | Yes |

## What the tool got wrong

1. **Credit note number missed (found by the first run).** Invoice 07 has "Credit Note No: CN-2026-0031", and the tool said "couldn't find an invoice number". It only knew the words "invoice" and "inv". Fixed by accepting "credit note" as a label. The test now passes. It's a good example of the kind of gap real invoices will keep finding ("Document No", "Ref", "Our reference"...).
2. **Description ending in a number (caught in review before the first full run).** The line "Footbridge resurfacing - phase 2" would have had its "2" swallowed as a quantity column. I changed the row parser to take at most three trailing numbers; invoice 09 now guards against this regression.
3. **Noise, not errors.** The US-date invoice raises the date warning twice (invoice and due date). Every sample without a "£" symbol gets a "no currency shown" note. Both are harmless but would annoy a clerk, and I'd tune them with real feedback.
4. **Weak spot I did not fix:** if a table has extra columns (for example a VAT-rate column in the middle) or amounts in the European format (1.234,56), line parsing will fail or mis-read. The checks should then flag "no line items" rather than pass, but I haven't tested that.

## What this log does not prove
- **The test set is mine.** I wrote the invoice generator and the extractor, so the samples contain layouts I thought of. 100 of 100 here says little about how it would do on real supplier PDFs. This is the biggest limit. Before any pilot, run 50 to 100 real, anonymised invoices and measure.
- **"Looks safe" means "internally consistent", not "true".** The tool can't catch a convincing fake supplier, changed bank details, goods never received, or a PO mismatch, because it has no supplier list, bank details or PO data (assumption A12).
- Not tested: multi-page invoices, rotated pages, password-protected PDFs, non-English invoices, OCR, mobile browsers, screen readers.
