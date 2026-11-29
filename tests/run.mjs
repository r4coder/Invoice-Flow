// Runs every sample PDF through the same code the browser uses and compares with hand-written ground truth.
// Usage: npm test
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const pdfjs = require("pdfjs-dist/legacy/build/pdf.js");
const X = require("../extractor.js");

const dir = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "samples");
const expected = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "expected.json"), "utf8"));
const TODAY = "2026-11-29"; // fixed so results don't drift
const val = (f) => (f ? f.value : null);
let wrong = 0, total = 0;

for (const file of Object.keys(expected)) {
  const { pages } = await X.readPdf(pdfjs, new Uint8Array(fs.readFileSync(path.join(dir, file))));
  const r = X.analysePages(pages, { today: TODAY });
  const got = { vendor: val(r.fields.vendor), invoiceNumber: val(r.fields.invoiceNumber), poNumber: val(r.fields.poNumber),
    invoiceDate: r.fields.invoiceDate ? r.fields.invoiceDate.iso : null, dueDate: r.fields.dueDate ? r.fields.dueDate.iso : null,
    subtotal: r.totals.subtotal ?? null, tax: r.totals.tax ?? null, total: r.totals.total ?? null, lines: r.items.length, verdict: r.verdict };
  const bad = Object.keys(expected[file]).filter((k) => JSON.stringify(got[k]) !== JSON.stringify(expected[file][k]));
  total += Object.keys(expected[file]).length; wrong += bad.length;
  console.log(`\n${bad.length ? "✗" : "✓"} ${file}  → ${r.verdict.toUpperCase()}`);
  for (const k of bad) console.log(`    ${k}: expected ${JSON.stringify(expected[file][k])}, got ${JSON.stringify(got[k])}`);
  for (const f of r.flags) console.log(`    [${f.level}] ${f.code}: ${f.message}`);
}

// Duplicate detection (needs history, so it can't come from a single file)
const { pages } = await X.readPdf(pdfjs, new Uint8Array(fs.readFileSync(path.join(dir, "01_clean.pdf"))));
const once = X.analysePages(pages, { today: TODAY });
const hist = [{ vendorKey: X.normVendor(once.fields.vendor.value), numberKey: X.normNum(once.fields.invoiceNumber.value), number: "INV-2026-0412", when: "earlier today", total: once.totals.total, invoiceDate: once.fields.invoiceDate.iso }];
const dup = X.analysePages(pages, { today: TODAY, history: hist });
const resub = X.analysePages(pages, { today: TODAY, history: [{ ...hist[0], numberKey: "inv20260999", number: "INV-2026-0999" }] });
const dupOk = dup.verdict === "hold" && dup.flags.some((f) => f.code === "duplicate");
const maybeOk = resub.verdict === "review" && resub.flags.some((f) => f.code === "maybe_dup");
console.log(`\n${dupOk ? "✓" : "✗"} duplicate (same supplier + number) → ${dup.verdict.toUpperCase()}`);
console.log(`${maybeOk ? "✓" : "✗"} possible duplicate (same supplier + date + total, new number) → ${resub.verdict.toUpperCase()}`);
if (!dupOk || !maybeOk) wrong++;

console.log(`\n${total - wrong + (dupOk && maybeOk ? 0 : 0)} / ${total} fields matched; ${wrong} mismatches.`);
process.exit(wrong ? 1 : 0);
