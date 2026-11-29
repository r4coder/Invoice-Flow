# Invoice Flow: <Your name>

Upload an invoice, see the fields pulled out of it, and see at a glance what is safe to approve and what needs a human look.

**Live link:** `<paste your Vercel link here, e.g. https://invoice-flow.vercel.app>`  
**Screen recording (if the live link doesn't work for you, or as a backup):** `<paste link here>`  
**Repo checklist:** this README · [QUESTIONS_AND_ASSUMPTIONS.md](QUESTIONS_AND_ASSUMPTIONS.md) · [VERIFICATION_LOG.md](VERIFICATION_LOG.md) · live link or recording

## The problem, in my words
A council accounts-payable clerk handles a steady stream of supplier invoices. Most are fine. A few are wrong in ways that cost money: lines that don't add up, a duplicate, a changed VAT rate, a date that doesn't make sense. Today the clerk has to re-key and eyeball every one. Invoice Flow should do the typing and the arithmetic, and tell the clerk **where to spend their attention**.

The key design decision: the tool is allowed to be cautious, never confident without evidence. A wrong "safe" costs money; a wrong "check" costs thirty seconds. So it never approves anything by itself, and every extracted value shows the line of the invoice it came from.

## Questions I asked (and the answers), and questions I'd still ask
I had no way to ask the council, so there are no answers yet. The 20 questions I'd take to a first meeting, grouped by theme, are in [QUESTIONS_AND_ASSUMPTIONS.md](QUESTIONS_AND_ASSUMPTIONS.md). The three that would change the design most:
1. What does "safe to approve" need to include: arithmetic only, or also PO matching and supplier/bank checks?
2. Can invoice data go to a third-party AI service, or must it stay in-house? (I assumed it must not leave the machine.)
3. Can I have 50 real, anonymised invoices, especially the ones clerks find painful?

## Assumptions I made
Full table with where each lives in the code: [QUESTIONS_AND_ASSUMPTIONS.md](QUESTIONS_AND_ASSUMPTIONS.md). The main ones: UK suppliers and pounds; day/month dates; VAT at 0, 5 or 20%; over £10,000 always needs a senior look (invented number); no supplier master or PO data available; scans are out of scope and sent to a human.

## What I built and how to run it
A static web page. No server, no database, no AI API.

```
index.html     UI: upload, results, decision buttons
extractor.js   all the logic: text -> fields -> checks -> verdict
samples/       10 synthetic test invoices (PDF)
tests/         sample generator, ground truth, test runner
```

**How it works.** `pdf.js` reads the text and its positions from the PDF. Text pieces on the same row are joined into lines; wide gaps become column breaks. From those lines the code finds labelled fields ("Invoice No: …", or labels above values), the line item table, and the totals block. Then it runs checks and sets a verdict:

| Verdict | Meaning | Clerk can… |
|---|---|---|
| **Looks safe to approve** | All key fields found; lines, subtotal, VAT and total reconcile; dates sensible; no duplicate | Approve |
| **Needs a human look** | Something is uncertain: missing field, odd VAT rate, foreign currency, date read ambiguously, line maths off, over £10k, credit note | Approve only after ticking "I've checked the flagged items" |
| **Don't approve yet** | Something is wrong: totals don't reconcile, no total found, duplicate, scan with no text | Send to supervisor only |

Checks run: required fields present; line qty × price; lines vs subtotal; subtotal + VAT vs total; VAT rate plausibility; conflicting totals; dates (future, stale, due before invoice, day/month ambiguity); currency; credit notes; high value; duplicates against what was handled earlier in the same browser.

**Run locally**
```bash
npm install          # only needed for tests (pdfjs-dist)
python3 -m http.server 8123        # then open http://localhost:8123
npm test             # runs all 10 samples + duplicate tests
npm run samples      # regenerate sample PDFs (needs python3, reportlab, pillow)
```

**Deploy (free, on Vercel).** The app is plain static files, so there is no build step.
1. Push the repo to GitHub.
2. On vercel.com, click **Add New → Project** and import the repo.
3. Set **Framework Preset** to **Other**. Leave **Build Command** and **Output Directory** empty, and **Root Directory** as `./`.
4. Click **Deploy**. You get a link like `https://invoice-flow.vercel.app`. Every push to `main` redeploys it automatically.
5. Open the link and click a sample button to check that the PDFs load.

## How I checked it works
10 invoices, including 6 deliberately messy ones, tested against hand-written ground truth, plus duplicate tests and a headless-browser run of the real UI. All 100 values matched after one fix (credit-note numbers). Full detail, including what went wrong and what the tests do **not** prove, is in [VERIFICATION_LOG.md](VERIFICATION_LOG.md). The important caveat: I wrote both the samples and the extractor, so real invoices will be harder.

## How I used AI tools
<Edit this to be true for you.> I used Claude to draft the extractor, UI, sample generator and documents, then ran and checked them. Things I verified myself: that the tests execute against the real PDFs and not a mock; that each flag message is true for its sample; that the approve button is genuinely disabled on a "Don't approve" verdict; that nothing is sent to any server. I chose not to use an LLM for extraction, for privacy and because every value needs a traceable source line and deterministic checks; an LLM could be added later for the "extraction" step only, with the same checks on top.

## Known limits
- Text PDFs only. Scans and photos are flagged, not read (no OCR).
- Rule-based: unusual layouts (extra columns, European number format, multi-column pages, multi-page tables) will fall through to "needs a look" or be mis-read. Measure on real invoices before trusting it.
- "Looks safe" means internally consistent, not genuine. No supplier list, bank details, PO or goods-received checks.
- Duplicate history is stored in the browser's local storage only: per device, not shared, not an audit trail.
- Not tested with screen readers or on mobile; accessibility basics only (labels, focus, text not colour alone).
- PDF library and one font load from public CDNs, so the page needs internet.

## What I'd do next with more time
1. Get real anonymised invoices from the council and measure field accuracy and, more importantly, how often "safe" is wrong.
2. Read structured e-invoices (UBL / Peppol) directly where suppliers send them.
3. Add OCR (Tesseract in the browser keeps data local) with a visible "lower confidence" state.
4. Connect to the supplier master and PO data: unknown supplier, bank-detail change, PO and goods-received matching.
5. A proper audit trail and shared duplicate check (server side, UK-hosted).
6. Click a value to highlight where it sits on the PDF preview.
7. Accessibility audit against WCAG 2.2 AA, with clerks in the room.

## Demo: live link and short screen recording

**Live link:** `<paste your Vercel link here, e.g. https://invoice-flow.vercel.app>`
The site is plain static files, so it deploys free on Vercel (steps in "What I built and how to run it"). Use the sample buttons under the upload box to try it without any files.

**Screen recording:** `<paste link here>`
Include this if deployment isn't possible, and it's a good backup either way. Keep it to 3 to 5 minutes. Suggested run:
1. Upload `01_clean.pdf`: "Looks safe to approve". Point at the checklist and the "From:" source lines.
2. Upload `02_math_error.pdf`: red, "Don't approve yet". The lines don't add up to the subtotal.
3. Upload `05_messy_minimal.pdf`: amber, with no table header and no VAT.
4. Upload `08_scanned_image_only.pdf`: red, because a scan can't be read and goes to a person.
5. Open `10_line_math.pdf`, tick the box and approve it. Upload it again to show the duplicate stop.
6. Say in one sentence what the tool can't do: it checks that an invoice is consistent, not that it is genuine.
