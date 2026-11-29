# Questions & Assumptions

I couldn't ask the council anything, so this is the list I would take to a first meeting, and what I assumed in the meantime. Each assumption is a single setting or a single rule in `extractor.js`, so changing one is a small edit.

## Questions I would ask

**What "safe" means (the most important group)**
1. What is the cost of a wrong "safe to approve" compared with a wrong "needs a look"? (My build leans heavily towards the second.)
2. Which mistakes have actually hurt the council before: duplicate payments, wrong amounts, changed bank details, fake suppliers, late payment?
3. Who approves today, and what are the approval limits by role? Is there a value above which two people must sign?
4. Is "approve" in this tool a real approval, or a recommendation to whoever approves in the finance system?

**The invoices**
5. Roughly how many invoices a day or month, and what share arrive as text PDFs, scans, photos, or paper?
6. Do suppliers send e-invoices in a structured format (for example Peppol or UBL)? If so, we should read that and skip PDF guessing.
7. Which are the 20 suppliers that make up most of the volume? Can I have anonymised real examples, including the ones clerks hate?
8. Are there other currencies, other languages, or multi-page invoices with continuation pages?

**Rules to check against**
9. Is a purchase order mandatory ("no PO, no pay")? Is it two-way (PO to invoice) or three-way (PO, goods receipt, invoice) matching?
10. Which VAT cases occur: standard, reduced, exempt, reverse charge, Construction Industry Scheme deductions?
11. What are the payment terms policy and target (for example 30 days), and how are late invoices handled?
12. What is the duplicate rule in practice? Same supplier and number? Same supplier, date and amount?
13. Are there tolerances (for example, "within 50p is fine")?

**Systems and data**
14. Which finance system holds suppliers, POs and payments? Is there an API or only file import?
15. Can I get the supplier master list, including registered bank details, so the tool can flag unknown suppliers or a changed bank account?
16. Where do approved invoices go next, and in what format?

**Governance**
17. Data protection: can invoices leave the council's network? Is a third-party AI service acceptable, and where must data be hosted (UK only)?
18. What audit trail is needed (who approved, when, with what evidence), and for how long is it kept?
19. Accessibility: WCAG 2.2 AA is the usual public-sector requirement. Any assistive tech the clerks use?
20. Who owns the tool after handover, and who updates rules when policy changes?

## What I assumed instead

| # | Assumption | Where it lives |
|---|---|---|
| A1 | The tool **never approves on its own**. "Looks safe" only means "no reason found to stop"; a clerk still clicks. | `index.html` |
| A2 | Wrongly saying "safe" is far worse than wrongly saying "check". So anything uncertain is amber, and arithmetic that doesn't reconcile is red. | `extractor.js` flags |
| A3 | Three outcomes: **Looks safe**, **Needs a human look** (clerk may approve after ticking a box), **Don't approve yet** (approve button off). | `finish()` |
| A4 | Most invoices are text PDFs from UK suppliers in pounds, with VAT. Scans and photos are out of scope and are routed to a human. | no OCR |
| A5 | Numeric dates are day/month/year. If the day/month reading is impossible, the US reading is used and flagged amber. If both readings are possible, a note is shown. | `parseDate()` |
| A6 | Standard UK VAT rates are 0, 5 and 20%. Anything else is flagged. | `CONFIG.vatRates` |
| A7 | Rounding tolerance is 2p per comparison. | `CONFIG.tolerance` |
| A8 | Over £10,000 always needs a senior look. This number is invented. | `CONFIG.highValue` |
| A9 | Invoices older than 365 days, or dated in the future, are flagged. | `CONFIG.maxAgeDays` |
| A10 | A PO number is nice to have, not required (shown as a note only). | `no_po` flag |
| A11 | Duplicate = same supplier name (ignoring "Ltd") and invoice number, which is a hard stop. Same supplier, date and total with a different number is amber. History lives in the browser only, so it can't catch duplicates sent to a colleague. | `analyseLines()` |
| A12 | No supplier master is available, so the tool **can't tell a real supplier from a fake one or spot changed bank details**. It doesn't read bank details at all. | known limit |
| A13 | Credit notes (negative totals) are flagged amber, not handled as a separate flow. | `credit` flag |
| A14 | Privacy first: everything runs in the browser, with no server and no AI API, so no invoice data leaves the machine. The trade-off is lower flexibility on odd layouts than a language model would have. | architecture |
| A15 | Free hosting means static hosting (GitHub Pages). The PDF library and one font load from public CDNs. | `index.html` |
