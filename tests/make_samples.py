"""Generate the synthetic sample invoices in ../samples.
All suppliers, addresses and numbers are invented. Run: python3 tests/make_samples.py
"""
import os, io
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(__file__), "..", "samples")
os.makedirs(OUT, exist_ok=True)
W, H = A4
R = 555  # right edge for numbers


def invoice(fname, vendor, addr, title="INVOICE", meta=None, layout="cells", header=("Description", "Qty", "Unit price", "Amount"),
            items=(), totals=(), footer=(), font="Helvetica", bill_to="Northfield Borough Council"):
    c = canvas.Canvas(os.path.join(OUT, fname), pagesize=A4)
    REG = "Times-Roman" if font == "Times" else font
    y = H - 50
    c.setFont(font + "-Bold", 16); c.drawString(40, y, vendor)
    c.setFont(font + "-Bold", 22); c.drawRightString(R, y, title)
    c.setFont(REG, 9)
    for a in addr:
        y -= 13; c.drawString(40, y, a)
    # meta block
    my = H - 80
    meta = meta or []
    if layout == "cells":
        for k, v in meta:
            my -= 14; c.setFont(REG, 10); c.drawString(350, my, k); c.drawString(450, my, v)
    elif layout == "colon":
        for k, v in meta:
            my -= 14; c.setFont(REG, 10); c.drawString(350, my, f"{k}: {v}")
    elif layout == "stacked":
        y2 = y - 30
        xs = [40 + i * 130 for i in range(len(meta))]
        for x, (k, v) in zip(xs, meta):
            c.setFont(font + "-Bold", 9); c.drawString(x, y2, k)
            c.setFont(REG, 10); c.drawString(x, y2 - 14, v)
    y = min(y, my) - 40 - (40 if layout == "stacked" else 0)
    c.setFont(font + "-Bold", 10); c.drawString(40, y, "Bill to"); y -= 13
    c.setFont(REG, 10); c.drawString(40, y, bill_to); y -= 13
    c.drawString(40, y, "Civic Centre, Northfield"); y -= 40
    if header:
        c.setFont(font + "-Bold", 10)
        c.drawString(40, y, header[0]); c.drawRightString(380, y, header[1]); c.drawRightString(470, y, header[2]); c.drawRightString(R, y, header[3])
        c.line(40, y - 4, R, y - 4); y -= 20
    c.setFont(REG, 10)
    for it in items:
        desc, qty, unit, amt = it
        lines = desc.split("\n")
        c.drawString(40, y, lines[0])
        if qty is not None: c.drawRightString(380, y, str(qty))
        if unit is not None: c.drawRightString(470, y, unit)
        c.drawRightString(R, y, amt)
        for extra in lines[1:]:
            y -= 12; c.drawString(40, y, extra)
        y -= 18
    y -= 10
    for label, val in totals:
        c.setFont(font + "-Bold" if label.lower().startswith(("total", "amount")) else REG, 10)
        c.drawString(380, y, label); c.drawRightString(R, y, val); y -= 16
    y -= 20
    c.setFont(REG, 9)
    for f in footer:
        c.drawString(40, y, f); y -= 12
    c.save()


# 1. Clean, everything reconciles ------------------------------------------------
invoice("01_clean.pdf", "Brightway Facilities Ltd", ["14 Mill Lane, Leeds LS1 4AB", "VAT Reg: GB 123 4567 89"],
        meta=[("Invoice No", "INV-2026-0412"), ("Invoice Date", "14/10/2026"), ("Due Date", "13/11/2026"), ("PO Number", "PO-77231")],
        items=[("Office cleaning, September", 4, "250.00", "1,000.00"), ("Consumables", 1, "120.50", "120.50"), ("Window cleaning", 2, "80.00", "160.00")],
        totals=[("Subtotal", "1,280.50"), ("VAT @ 20%", "256.10"), ("Total", "1,536.60")],
        footer=["Pay by BACS. Sort code 20-00-00, Account 12345678"])

# 2. Lines do not add up to the subtotal (typo in subtotal) ----------------------------
invoice("02_math_error.pdf", "Northern Print & Signage Ltd", ["Unit 7, Dockside Estate, Hull"],
        meta=[("Invoice Number", "NPS-20931"), ("Invoice Date", "12 October 2026"), ("Due Date", "11 November 2026")], layout="colon",
        items=[("Road closure signs (x10)", 10, "45.00", "450.00"), ("Banner printing", 2, "170.00", "340.00"), ("Delivery", 1, "300.00", "300.00")],
        totals=[("Subtotal", "1,190.00"), ("VAT (20%)", "238.00"), ("Total", "1,428.00")])

# 3. Labels above values, ordinal dates, wrapped descriptions -------------------------
invoice("03_stacked_labels.pdf", "Oakhill Grounds Maintenance Ltd", ["Oakhill Farm, Wetherby"], layout="stacked",
        meta=[("Invoice No", "OGM/2026/188"), ("Invoice Date", "7th October 2026"), ("Due Date", "6th November 2026"), ("PO Number", "PO-80015")],
        items=[("Grass cutting - Northfield Park\nAll zones, two visits", 2, "310.00", "620.00"), ("Hedge trimming - Civic Centre\nIncludes waste removal", 1, "275.00", "275.00")],
        totals=[("Net total", "895.00"), ("VAT 20%", "179.00"), ("Total due", "1,074.00")])

# 4. US supplier: dollars, month/day date, discount line, no VAT ------------------------
invoice("04_usd_discount.pdf", "Meridian Software Inc", ["500 Market St, Austin TX"],
        meta=[("Invoice #", "MS-55102"), ("Date", "10/21/2026"), ("Due", "11/20/2026")], layout="colon",
        items=[("Annual licence", 12, "$200.00", "$2,400.00"), ("Volume discount", 1, "-$240.00", "-$240.00")],
        totals=[("Subtotal", "$2,160.00"), ("Total", "$2,160.00")])

# 5. Messy and minimal: sole trader, no table header, no VAT, 2-digit year ----------------
invoice("05_messy_minimal.pdf", "J Patel Plumbing", ["07700 900123"], title="Invoice 1187", header=None, layout="colon",
        meta=[("Date", "5.10.26")],
        items=[("Call out and repair, Town Hall boiler", None, None, "145.00"), ("Parts", None, None, "62.30"), ("Labour 3 hrs @ 35.00", None, None, "105.00")],
        totals=[("Total", "312.30")], font="Times")

# 6. Bad dates and an old VAT rate ------------------------------------------------------------
invoice("06_bad_dates_old_vat.pdf", "Harbour Stationery Ltd", ["3 Quay Street, Grimsby"],
        meta=[("Invoice No", "HS-3310"), ("Invoice Date", "25/12/2027"), ("Due Date", "01/12/2026")],
        items=[("A4 paper, 40 boxes", 40, "6.00", "240.00"), ("Toner cartridges", 2, "80.00", "160.00")],
        totals=[("Subtotal", "400.00"), ("VAT (17.5%)", "70.00"), ("Total", "470.00")])

# 7. Credit note ---------------------------------------------------------------------------------------
invoice("07_credit_note.pdf", "Brightway Facilities Ltd", ["14 Mill Lane, Leeds LS1 4AB"], title="CREDIT NOTE",
        meta=[("Credit Note No", "CN-2026-0031"), ("Date", "20/10/2026")],
        items=[("Refund - missed visit 9 Oct", 1, "-100.00", "-100.00")],
        totals=[("Subtotal", "-100.00"), ("VAT @ 20%", "-20.00"), ("Total", "-120.00")])

# 8. Scanned: text is only pixels inside an image ---------------------------------------------------------
img = Image.new("RGB", (1240, 1754), "white"); d = ImageDraw.Draw(img)
try: f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 34)
except Exception: f = ImageFont.load_default()
for i, t in enumerate(["Castle Joinery Ltd", "INVOICE  CJ-0099", "Date: 02/10/2026", "Door repairs   1   410.00", "VAT 20%   82.00", "Total   492.00"]):
    d.text((100, 120 + i * 70), t, fill="black", font=f)
buf = io.BytesIO(); img.save(buf, "PNG"); buf.seek(0)
from reportlab.lib.utils import ImageReader
c = canvas.Canvas(os.path.join(OUT, "08_scanned_image_only.pdf"), pagesize=A4); c.drawImage(ImageReader(buf), 0, 0, W, H); c.save()

# 9. High value, "Total (ex VAT)" / "Total (inc VAT)" labels, amount due repeated ----------------------------
invoice("09_high_value.pdf", "Stonegate Civil Engineering plc", ["Stonegate House, York"],
        meta=[("Invoice No", "SCE-7781"), ("Invoice Date", "30/10/2026"), ("Due Date", "29/11/2026"), ("PO Number", "PO-79002")],
        items=[("Footbridge resurfacing - phase 2", 1, "36,000.00", "36,000.00"), ("Traffic management", 1, "12,000.00", "12,000.00")],
        totals=[("Total (ex VAT)", "48,000.00"), ("VAT @ 20%", "9,600.00"), ("Total (inc VAT)", "57,600.00"), ("Amount due", "57,600.00")])

# 10. Line maths wrong (qty x price), but subtotal/total consistent with the wrong line -------------------
invoice("10_line_math.pdf", "Greenfield Landscaping", ["Rose Cottage, Ripon"],
        meta=[("Invoice No", "GL-452"), ("Invoice Date", "15/10/2026"), ("Due Date", "14/11/2026")],
        items=[("Topsoil, tonnes", 8, "45.00", "460.00"), ("Turf rolls", 50, "3.20", "160.00")],
        totals=[("Subtotal", "620.00"), ("VAT @ 20%", "124.00"), ("Total", "744.00")])

print("samples written to", os.path.abspath(OUT))
