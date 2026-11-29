/*
 * Invoice extractor + checker.
 * Pure functions, no network, no AI model. Runs in the browser and in Node (tests).
 *
 * Pipeline:  PDF text items -> lines -> labelled fields / line items / totals -> checks -> verdict
 * Every extracted value keeps the source line it came from ("evidence") so a clerk can verify it.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.InvoiceExtractor = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---- Tunable assumptions (see QUESTIONS_AND_ASSUMPTIONS.md) ----------
  const CONFIG = {
    tolerance: 0.02, // pounds; allows for rounding on a line
    vatRates: [0, 5, 20], // UK VAT rates treated as normal
    highValue: 10000, // above this, always needs a human (assumed approval limit)
    maxAgeDays: 365, // older than this -> check
    currencySymbols: { "£": "GBP", $: "USD", "€": "EUR" },
  };

  // ---- small helpers --------------------------------------------------------
  const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const close = (a, b) => Math.abs(a - b) <= CONFIG.tolerance;
  const cells = (line) =>
    line
      .split(/\s{2,}|\t/)
      .map((s) => s.trim())
      .filter(Boolean);

  // A money amount must have exactly two decimals. This keeps quantities, dates and
  // percentages from being mistaken for money.
  const MONEY_RE = /(?<![\d.,])\(?-?[£$€]?\s?-?\d[\d,]*\.\d{2}(?!\d)(?!\.\d)\)?/g;
  const moneyMatches = (s) => [...s.matchAll(MONEY_RE)];
  function toNumber(s) {
    const neg = /^\s*\(.*\)\s*$/.test(s) || /-/.test(s);
    const n = parseFloat(String(s).replace(/[^\d.]/g, ""));
    return Number.isNaN(n) ? null : neg ? -n : n;
  }

  // ---- 1. PDF text items -> visual lines -----------------------------------
  // pages: [[{str, x, y, w}]]  (PDF coordinates: y grows upwards)
  function pagesToLines(pages) {
    const lines = [];
    for (const items of pages) {
      const sorted = items
        .filter((it) => it.str && it.str.trim())
        .sort((a, b) => b.y - a.y || a.x - b.x);
      let group = [],
        lineY = null;
      const flush = () => {
        if (!group.length) return;
        group.sort((a, b) => a.x - b.x);
        let out = "",
          prevEnd = null;
        for (const it of group) {
          if (prevEnd !== null) {
            const gap = it.x - prevEnd;
            out += gap > 12 ? "  " : gap > 1.5 ? " " : "";
          }
          out += it.str.trim();
          prevEnd = it.x + it.w;
        }
        lines.push(out);
        group = [];
      };
      for (const it of sorted) {
        if (lineY === null || Math.abs(it.y - lineY) > 2.5) {
          flush();
          lineY = it.y;
        }
        group.push(it);
      }
      flush();
    }
    return lines;
  }

  async function readPdf(pdfjsLib, data) {
    const doc = await pdfjsLib.getDocument({ data }).promise;
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      pages.push(
        tc.items.map((it) => ({
          str: it.str,
          x: it.transform[4],
          y: it.transform[5],
          w: it.width,
        })),
      );
    }
    return { doc, pages };
  }

  // ---- 2. dates -------------------------------------------------------------
  const MONTHS = {
    jan: 1,
    january: 1,
    feb: 2,
    february: 2,
    mar: 3,
    march: 3,
    apr: 4,
    april: 4,
    may: 5,
    jun: 6,
    june: 6,
    jul: 7,
    july: 7,
    aug: 8,
    august: 8,
    sep: 9,
    sept: 9,
    september: 9,
    oct: 10,
    october: 10,
    nov: 11,
    november: 11,
    dec: 12,
    december: 12,
  };
  const validYMD = (y, m, d) => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  };
  const isoOf = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

  // Numeric dates are read day-first (UK). If both parts are <=12 and differ, the date is
  // marked ambiguous so the UI can say so.
  function parseDate(str) {
    if (!str) return null;
    let m;
    if ((m = str.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)) && validYMD(+m[1], +m[2], +m[3]))
      return { iso: isoOf(+m[1], +m[2], +m[3]), raw: m[0], ambiguous: false };
    if ((m = str.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/))) {
      const mo = MONTHS[m[2].toLowerCase()];
      if (mo && validYMD(+m[3], mo, +m[1]))
        return { iso: isoOf(+m[3], mo, +m[1]), raw: m[0], ambiguous: false };
    }
    if ((m = str.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/))) {
      const mo = MONTHS[m[1].toLowerCase()];
      if (mo && validYMD(+m[3], mo, +m[2]))
        return { iso: isoOf(+m[3], mo, +m[2]), raw: m[0], ambiguous: false };
    }
    if ((m = str.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/))) {
      const a = +m[1],
        b = +m[2];
      let y = +m[3];
      if (y < 100) y += 2000;
      if (validYMD(y, b, a))
        return { iso: isoOf(y, b, a), raw: m[0], ambiguous: a <= 12 && a !== b };
      if (validYMD(y, a, b))
        return { iso: isoOf(y, a, b), raw: m[0], ambiguous: true, swapped: true };
    }
    return null;
  }

  // ---- 3. "Label: value" pairs ---------------------------------------------
  const LABEL_VOCAB =
    /\b(invoice|inv|date|due|terms|po|purchase|order|ref|reference|vat|reg|account|tax|number|no|from|supplier|vendor)\b/i;
  function labelPairs(lines) {
    const pairs = [];
    lines.forEach((line, i) => {
      const cs = cells(line);
      for (const c of cs) {
        // "Invoice Date: 12 March 2026"
        const m = c.match(/^([A-Za-z][A-Za-z .\/&-]{1,30}?)\s*[:#]+\s*(\S.*)$/);
        if (m) pairs.push({ label: m[1].trim(), value: m[2].trim(), line, i });
      }
      for (let k = 0; k + 1 < cs.length; k++) {
        // "Invoice Date   12/03/2026"
        if (
          !/\d/.test(cs[k]) &&
          LABEL_VOCAB.test(cs[k]) &&
          !/:\s*\S/.test(cs[k]) &&
          /\d/.test(cs[k + 1])
        )
          pairs.push({ label: cs[k].replace(/:$/, ""), value: cs[k + 1], line, i });
      }
      // labels on one row, values on the next row
      if (
        i + 1 < lines.length &&
        cs.length >= 2 &&
        cs.every((c) => !/\d/.test(c) && LABEL_VOCAB.test(c))
      ) {
        const ns = cells(lines[i + 1]);
        if (ns.length === cs.length)
          cs.forEach((c, k) =>
            pairs.push({
              label: c.replace(/:$/, ""),
              value: ns[k],
              line: line + "  /  " + lines[i + 1],
              i,
              stacked: true,
            }),
          );
      }
    });
    return pairs;
  }

  const NUM_LABEL =
    /^(tax\s+)?(invoice|inv|credit\s*note)\.?(\s*(no|number|num|nr|ref(erence)?))?\.?$/i;
  const PO_LABEL = /^(po|purchase\s*order)(\s*(no|number|num|ref))?\.?$/i;
  const INV_DATE_LABEL =
    /^(invoice\s*date|inv\.?\s*date|date\s*of\s*issue|issue\s*date|tax\s*point|date)$/i;
  const DUE_LABEL = /^(due\s*date|payment\s*due(\s*date)?|due\s*by|pay\s*by|due)$/i;
  const COMPANY_SUFFIX =
    /\b(ltd|limited|llp|plc|inc|llc|gmbh|co\.?|company|services|group|partners|solutions)\b/i;

  function findInvoiceNumber(lines, pairs) {
    for (const p of pairs) {
      if (!NUM_LABEL.test(p.label)) continue;
      const tok = p.value.split(/\s+/)[0].replace(/[,;]$/, "");
      if (/\d/.test(tok) && tok.length >= 2)
        return { value: tok, evidence: p.line, confidence: "high" };
    }
    for (const line of lines) {
      const m = line.match(
        /\b(?:invoice|inv|credit\s*note)\.?\s*(?:no\.?|number|num|nr\.?|#)\s*[:.]?\s*([A-Za-z0-9][\w\-\/]*\d[\w\-\/]*)/i,
      );
      if (m) return { value: m[1], evidence: line, confidence: "high" };
    }
    for (const line of lines.slice(0, 12)) {
      for (const c of cells(line)) {
        const m = c.match(/^(?:tax\s+)?invoice\s+([A-Za-z0-9][\w\-\/]*\d[\w\-\/]*)$/i);
        if (m) return { value: m[1], evidence: line, confidence: "low" };
      }
    }
    return null;
  }

  function findDate(lines, pairs, labelRe) {
    for (const p of pairs) {
      if (!labelRe.test(p.label)) continue;
      const d = parseDate(p.value);
      if (d) return { ...d, evidence: p.line, confidence: "high" };
    }
    return null;
  }

  function findVendor(lines, pairs) {
    for (const p of pairs)
      if (/^(from|supplier|vendor|issued\s*by)$/i.test(p.label) && /[A-Za-z]{3}/.test(p.value))
        return { value: p.value, evidence: p.line, confidence: "high" };
    for (const line of lines.slice(0, 10)) {
      for (const c of cells(line)) {
        if (/^(tax\s+)?invoice$|^credit\s*note$|^statement$/i.test(c)) continue;
        if (!/[A-Za-z]{3}/.test(c) || /^\d/.test(c)) continue;
        if (
          /^(page|date|bill|invoice|tel|phone|email|www|vat|company\s*(no|reg)|reg)/i.test(c) ||
          /@|https?:|www\./i.test(c)
        )
          continue;
        return { value: c, evidence: line, confidence: COMPANY_SUFFIX.test(c) ? "high" : "medium" };
      }
    }
    return null;
  }

  // ---- 4. line items --------------------------------------------------------
  const NUMERIC_TOKEN = /^\(?-?[£$€]?-?[\d,]+(?:\.\d+)?%?\)?$/;
  const TOTAL_START =
    /^(sub[\s-]?total|net\s*(total|amount|value)?\b|total|grand\s*total|vat|tax|gst|sales\s*tax|amount\s*(due|payable)|balance\s*(due|payable)|payment\s*due)/i;

  function parseRow(line) {
    if (!moneyMatches(line).length) return null;
    const toks = line.trim().split(/\s+/);
    // Take at most three trailing numbers (qty, unit price, amount) plus any % tokens, so a
    // description that ends in a number ("phase 2") keeps it.
    const nums = [];
    let count = 0;
    while (toks.length > 1 && NUMERIC_TOKEN.test(toks[toks.length - 1])) {
      const pct = toks[toks.length - 1].endsWith("%");
      if (!pct && count >= 3) break;
      if (!pct) count++;
      nums.unshift(toks.pop());
    }
    if (!nums.length || !/\.\d{2}$/.test(nums[nums.length - 1].replace(/\)$/, ""))) return null;
    const values = nums.filter((n) => !n.endsWith("%")).map(toNumber);
    const amount = values[values.length - 1];
    let qty = null,
      unit = null;
    if (values.length >= 3) {
      qty = values[values.length - 3];
      unit = values[values.length - 2];
    } else if (values.length === 2) {
      if (values[0] === values[1]) {
        qty = 1;
        unit = values[0];
      } else qty = values[0];
    }
    return { description: toks.join(" "), qty, unit, amount, evidence: line, flags: [] };
  }

  function findLineItems(lines) {
    let h = lines.findIndex((l) => {
      const cs = cells(l);
      return (
        cs.some((c) => /^(description|item|details|service|particulars)/i.test(c)) &&
        cs.some((c) => /(amount|total|price|net|value|cost)/i.test(c)) &&
        !moneyMatches(l).length
      );
    });
    const headerFound = h >= 0;
    const items = [];
    let end = lines.length;
    for (let j = headerFound ? h + 1 : 0; j < lines.length; j++) {
      const line = lines[j];
      if (TOTAL_START.test(line.trim()) && moneyMatches(line).length) {
        end = j;
        break;
      }
      const row = parseRow(line);
      if (row) {
        if (headerFound || j > 4) items.push(row);
      } else if (
        headerFound &&
        items.length &&
        !/^(page\s+\d|payment|bank|sort\s*code|account)/i.test(line.trim())
      )
        items[items.length - 1].description += " " + line.trim();
    }
    return { items, end, headerFound };
  }

  // ---- 5. totals ------------------------------------------------------------
  function findTotals(lines, from) {
    const found = { subtotal: [], tax: [], total: [], amountDue: [] };
    for (let i = from; i < lines.length; i++) {
      const m = moneyMatches(lines[i]);
      if (!m.length) continue;
      const label = lines[i]
        .slice(0, m[0].index)
        .replace(/[:\s]+$/, "")
        .toLowerCase();
      const value = toNumber(m[m.length - 1][0]);
      const rec = { value, evidence: lines[i] };
      if (
        /^(sub[\s-]?total|net\s*(total|amount|value)?$|total\s*\(?\s*(net|excl|ex\b|before)|goods\s*total)/.test(
          label,
        )
      )
        found.subtotal.push(rec);
      else if (/^(total\s*)?(vat|tax|gst)|^sales\s*tax/.test(label)) {
        const r = lines[i].match(/(\d+(?:\.\d+)?)\s*%/);
        found.tax.push({ ...rec, rate: r ? parseFloat(r[1]) : null });
      } else if (
        /^(amount|balance)\s*(due|payable)|^payment\s*due|^total\s*(due|payable)/.test(label)
      )
        found.amountDue.push(rec);
      else if (/^(grand\s*total|invoice\s*total|total)\b/.test(label)) found.total.push(rec);
    }
    return found;
  }

  // ---- 6. orchestration + checks -------------------------------------------
  const normVendor = (v) =>
    (v || "")
      .toLowerCase()
      .replace(/\b(ltd|limited|plc|llp|inc|the)\b/g, "")
      .replace(/[^a-z0-9]/g, "");
  const normNum = (v) => (v || "").toLowerCase().replace(/[^a-z0-9]/g, "");

  function analyseLines(lines, opts = {}) {
    const today = opts.today ? new Date(opts.today) : new Date();
    const history = opts.history || [];
    const flags = [];
    const add = (level, field, code, message) => flags.push({ level, field, code, message });
    const text = lines.join("\n");

    if (text.replace(/\s/g, "").length < 40) {
      add(
        "stop",
        "document",
        "no_text",
        "No readable text found. This looks like a scan or photo. This prototype can’t read images, so a person needs to key it in.",
      );
      return finish({ lines, fields: {}, items: [], totals: {}, currency: null }, flags);
    }

    const pairs = labelPairs(lines);
    const fields = {
      vendor: findVendor(lines, pairs),
      invoiceNumber: findInvoiceNumber(lines, pairs),
      poNumber: null,
      invoiceDate: findDate(lines, pairs, INV_DATE_LABEL),
      dueDate: findDate(lines, pairs, DUE_LABEL),
    };
    const po = pairs.find((p) => PO_LABEL.test(p.label) && /\d/.test(p.value));
    if (po)
      fields.poNumber = { value: po.value.split(/\s+/)[0], evidence: po.line, confidence: "high" };

    const { items, end, headerFound } = findLineItems(lines);
    const found = findTotals(lines, headerFound ? end : 0);
    const last = (arr) => (arr.length ? arr[arr.length - 1] : null);
    const subtotal = last(found.subtotal),
      tax = last(found.tax),
      totalRec = last(found.total) || last(found.amountDue);
    const totals = {
      subtotal: subtotal && subtotal.value,
      tax: tax ? tax.value : null,
      taxRate: tax && tax.rate,
      total: totalRec && totalRec.value,
      amountDue: last(found.amountDue) && last(found.amountDue).value,
      evidence: {
        subtotal: subtotal && subtotal.evidence,
        tax: tax && tax.evidence,
        total: totalRec && totalRec.evidence,
      },
    };
    if (totals.subtotal == null) totals.subtotal = null;
    if (totals.total == null) totals.total = null;

    const sym = (text.match(/[£$€]/g) || []).reduce((a, s) => ((a[s] = (a[s] || 0) + 1), a), {});
    const topSym = Object.keys(sym).sort((a, b) => sym[b] - sym[a])[0];
    const code = (text.match(/\b(GBP|USD|EUR)\b/) || [])[1];
    const currency = code || (topSym ? CONFIG.currencySymbols[topSym] : null);

    // -- presence checks
    if (!fields.vendor) add("check", "vendor", "no_vendor", "Couldn’t find the supplier name.");
    else if (fields.vendor.confidence === "medium")
      add(
        "note",
        "vendor",
        "vendor_guess",
        "Supplier name was taken from the top of the page. Confirm it matches the supplier record.",
      );
    if (!fields.invoiceNumber)
      add("check", "invoiceNumber", "no_number", "Couldn’t find an invoice number.");
    else if (fields.invoiceNumber.confidence === "low")
      add(
        "check",
        "invoiceNumber",
        "number_guess",
        "Invoice number was guessed from the page title. Confirm it.",
      );
    if (!fields.invoiceDate)
      add("check", "invoiceDate", "no_date", "Couldn’t find an invoice date.");
    if (!fields.dueDate)
      add(
        "note",
        "dueDate",
        "no_due",
        "No due date found. Payment terms will need to be applied by hand.",
      );
    if (!fields.poNumber) add("note", "poNumber", "no_po", "No purchase order number found.");
    if (totals.total == null)
      add(
        "stop",
        "total",
        "no_total",
        "Couldn’t find a total, so there is nothing to approve yet.",
      );
    if (!currency) add("note", "currency", "no_currency", "No currency shown. Assumed pounds.");
    else if (currency !== "GBP")
      add("check", "currency", "foreign", `Amounts look like ${currency}, not pounds.`);

    // -- arithmetic
    const lineSum = items.length ? round2(items.reduce((s, r) => s + r.amount, 0)) : null;
    const fmt = (n) => n.toFixed(2);
    if (!headerFound && items.length)
      add(
        "check",
        "lines",
        "no_header",
        "Couldn’t recognise the line item table, so some lines may be missing.",
      );
    if (!items.length)
      add(
        "check",
        "lines",
        "no_lines",
        "No line items found, so the total can’t be checked against them.",
      );
    let expectedTotal = null;
    if (totals.total != null) {
      if (totals.subtotal != null) {
        expectedTotal = round2(totals.subtotal + (totals.tax || 0));
        if (!close(expectedTotal, totals.total))
          add(
            totals.tax == null ? "check" : "stop",
            "total",
            "total_math",
            `Subtotal ${fmt(totals.subtotal)} plus VAT ${fmt(totals.tax || 0)} is ${fmt(expectedTotal)}, but the invoice says ${fmt(totals.total)}.`,
          );
      } else if (lineSum != null) {
        expectedTotal = round2(lineSum + (totals.tax || 0));
        if (!close(expectedTotal, totals.total))
          add(
            totals.tax == null ? "check" : "stop",
            "total",
            "total_vs_lines",
            `Lines${totals.tax != null ? " plus VAT" : ""} come to ${fmt(expectedTotal)}, but the invoice total is ${fmt(totals.total)}.`,
          );
      }
    }
    if (lineSum != null && totals.subtotal != null && !close(lineSum, totals.subtotal))
      add(
        "stop",
        "lines",
        "lines_vs_subtotal",
        `Line items add up to ${fmt(lineSum)}, but the subtotal says ${fmt(totals.subtotal)}.`,
      );
    items.forEach((r, k) => {
      if (r.qty != null && r.unit != null && !close(round2(r.qty * r.unit), r.amount)) {
        r.flags.push(
          `${r.qty} × ${fmt(r.unit)} is ${fmt(round2(r.qty * r.unit))}, not ${fmt(r.amount)}`,
        );
        add(
          "check",
          "lines",
          "line_math",
          `Line ${k + 1}: ${r.qty} × ${fmt(r.unit)} is ${fmt(round2(r.qty * r.unit))}, but the line says ${fmt(r.amount)}.`,
        );
      }
    });
    if (totals.tax != null) {
      const base =
        totals.subtotal ??
        lineSum ??
        (totals.total != null ? round2(totals.total - totals.tax) : null);
      if (base > 0) {
        const rate = (totals.tax / base) * 100;
        if (!CONFIG.vatRates.some((r) => Math.abs(rate - r) <= 0.6))
          add(
            "check",
            "total",
            "vat_rate",
            `VAT is ${rate.toFixed(1)}% of the net amount, which isn’t a standard UK rate (0, 5 or 20%).`,
          );
        else if (totals.taxRate != null && Math.abs(rate - totals.taxRate) > 0.6)
          add(
            "check",
            "total",
            "vat_label",
            `Invoice says VAT at ${totals.taxRate}%, but the amounts work out at ${rate.toFixed(1)}%.`,
          );
      }
    }
    if (
      found.total.length &&
      found.amountDue.length &&
      !close(last(found.total).value, last(found.amountDue).value)
    )
      add(
        "check",
        "total",
        "due_vs_total",
        `Total is ${fmt(last(found.total).value)} but amount due is ${fmt(last(found.amountDue).value)}. Part-payments or credits?`,
      );
    const distinct = new Set(found.total.map((t) => t.value));
    if (distinct.size > 1)
      add(
        "check",
        "total",
        "multi_total",
        `More than one different total appears on the invoice (${[...distinct].map(fmt).join(", ")}).`,
      );

    // -- value / sign
    if (totals.total != null) {
      if (totals.total < 0)
        add(
          "check",
          "total",
          "credit",
          "Negative total. This looks like a credit note, not an invoice.",
        );
      else if (totals.total === 0) add("check", "total", "zero", "Total is zero.");
      else if (totals.total > CONFIG.highValue)
        add(
          "check",
          "total",
          "high_value",
          `Over ${CONFIG.highValue.toLocaleString("en-GB")}. Assumed to need a senior approver.`,
        );
    }

    // -- dates
    const inv = fields.invoiceDate,
      due = fields.dueDate;
    if (inv) {
      const age = (today - new Date(inv.iso + "T00:00:00Z")) / 864e5;
      if (age < -1) add("check", "invoiceDate", "future", "Invoice date is in the future.");
      else if (age > CONFIG.maxAgeDays)
        add("check", "invoiceDate", "stale", `Invoice is ${Math.round(age)} days old.`);
      if (inv.swapped)
        add(
          "check",
          "invoiceDate",
          "date_swapped",
          `“${inv.raw}” only works as month/day, so it was read the US way. Check it.`,
        );
      else if (inv.ambiguous)
        add(
          "note",
          "invoiceDate",
          "date_ambiguous",
          `“${inv.raw}” was read as day/month (UK). It could be month/day.`,
        );
    }
    if (due) {
      if (inv && due.iso < inv.iso)
        add(
          "check",
          "dueDate",
          "due_before",
          "Due date is before the invoice date. One of them may have been misread.",
        );
      if (due.swapped)
        add(
          "check",
          "dueDate",
          "date_swapped",
          `“${due.raw}” only works as month/day, so it was read the US way. Check it.`,
        );
    }

    // -- duplicates (against decisions made earlier in this browser)
    if (fields.vendor && fields.invoiceNumber) {
      const vk = normVendor(fields.vendor.value),
        nk = normNum(fields.invoiceNumber.value);
      const exact = history.find((h) => h.vendorKey === vk && h.numberKey === nk);
      if (exact)
        add(
          "stop",
          "invoiceNumber",
          "duplicate",
          `Same supplier and invoice number as one already handled (${exact.when}).`,
        );
      else {
        const maybe = history.find(
          (h) =>
            h.vendorKey === vk && h.total === totals.total && h.invoiceDate === (inv && inv.iso),
        );
        if (maybe)
          add(
            "check",
            "invoiceNumber",
            "maybe_dup",
            `Same supplier, date and total as invoice ${maybe.number} handled earlier. Possible duplicate with a changed number.`,
          );
      }
    }

    return finish({ lines, fields, items, totals, currency, lineSum, expectedTotal }, flags);
  }

  function finish(res, flags) {
    const rank = { stop: 0, check: 1, note: 2 };
    flags.sort((a, b) => rank[a.level] - rank[b.level]);
    res.flags = flags;
    res.verdict = flags.some((f) => f.level === "stop")
      ? "hold"
      : flags.some((f) => f.level === "check")
        ? "review"
        : "ready";
    return res;
  }

  const analysePages = (pages, opts) => analyseLines(pagesToLines(pages), opts);
  const analyseText = (text, opts) =>
    analyseLines(
      text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
      opts,
    );

  return {
    analysePages,
    analyseText,
    analyseLines,
    pagesToLines,
    readPdf,
    parseDate,
    normVendor,
    normNum,
    CONFIG,
  };
});
