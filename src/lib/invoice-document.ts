import type { InvoiceDetails } from "@/types";

/**
 * One invoice, laid out for paper:
 *  - "a4": full page for a normal (laser / inkjet) printer
 *  - "thermal": 80 mm roll for a receipt printer
 * Plus a real PDF download (A4).
 */

export type PrintFormat = "a4" | "thermal";

export interface InvoiceBranding {
  name: string;
  address?: string | null;
  phone?: string | null;
  logoUrl?: string | null;
}

const PRINT_FORMAT_KEY = "lumina.invoicePrintFormat";

const PRINT_HEADER_KEY = "lumina.printStoreHeader";

/** Print the store name / logo / address on top? Remembered on this computer (default yes). */
export function getLastShowHeader(): boolean {
  try { return window.localStorage.getItem(PRINT_HEADER_KEY) !== "0"; } catch { return true; }
}

export function rememberShowHeader(show: boolean) {
  try { window.localStorage.setItem(PRINT_HEADER_KEY, show ? "1" : "0"); } catch { /* not important */ }
}

export function getLastPrintFormat(): PrintFormat | null {
  try {
    const v = window.localStorage.getItem(PRINT_FORMAT_KEY);
    return v === "a4" || v === "thermal" ? v : null;
  } catch {
    return null;
  }
}

export function rememberPrintFormat(format: PrintFormat) {
  try { window.localStorage.setItem(PRINT_FORMAT_KEY, format); } catch { /* not important */ }
}

function money(n: number) {
  return new Intl.NumberFormat("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0);
}

function moneyWithCode(n: number) {
  return `PKR ${money(n)}`;
}

function shortDate(d: Date | string | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "numeric" });
}

function esc(s: string | null | undefined) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function qty(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

function statusLabel(status: string, ur: boolean) {
  const urdu: Record<string, string> = { PAID: "ادا شدہ", PARTIALLY_PAID: "جزوی ادا", OVERDUE: "بقایاجات", ISSUED: "جاری شدہ", DRAFT: "ڈرافٹ", CANCELLED: "منسوخ" };
  return ur ? urdu[status] ?? status : status.replaceAll("_", " ");
}

function partyOf(d: InvoiceDetails) {
  return d.type === "PURCHASE" ? d.supplierName : d.customerName;
}

function totalsOf(d: InvoiceDetails) {
  const itemsTotal = d.items.reduce((s, i) => s + i.lineTotal, 0);
  const subtotal = d.subtotal ?? itemsTotal;
  const discount = d.discountAmount ?? 0;
  const tax = d.taxAmount ?? 0;
  return { subtotal, discount, tax };
}

/** Full HTML document for the print window. `showHeader: false` leaves out the store name, logo, address and phone. */
export function invoicePrintHtml(d: InvoiceDetails, b: InvoiceBranding, format: PrintFormat, ur: boolean, showHeader = true) {
  return format === "thermal" ? thermalHtml(d, b, ur, showHeader) : a4Html(d, b, ur, showHeader);
}

function a4Html(d: InvoiceDetails, b: InvoiceBranding, ur: boolean, showHeader = true) {
  const { subtotal, discount, tax } = totalsOf(d);
  const party = partyOf(d);
  const orderRef = d.salesOrderNumber || d.purchaseOrderNumber;
  const statusColor = d.status === "PAID" ? "#059669" : d.status === "OVERDUE" ? "#dc2626" : d.status === "PARTIALLY_PAID" ? "#d97706" : "#52525b";
  const logo = b.logoUrl
    ? `<img src="${esc(b.logoUrl)}" alt="" style="max-height:64px;max-width:180px;object-fit:contain;display:block;margin-bottom:8px;" />`
    : "";
  const rows = d.items.map((item, i) => `
      <tr>
        <td class="c">${i + 1}</td>
        <td>${esc(item.description)}${item.sku ? `<div class="sku">${esc(item.sku)}</div>` : ""}</td>
        <td class="r">${qty(item.quantity)}</td>
        <td class="r">${money(item.unitPrice)}</td>
        <td class="r b">${money(item.lineTotal)}</td>
      </tr>`).join("");

  return `<!DOCTYPE html>
<html lang="${ur ? "ur" : "en"}" dir="${ur ? "rtl" : "ltr"}">
<head>
<meta charset="UTF-8" />
<title>${esc(d.invoiceNumber)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: "Segoe UI", system-ui, -apple-system, Arial, sans-serif; color: #18181b; font-size: 12.5px; line-height: 1.45; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .wrap { max-width: 182mm; margin: 0 auto; }
  .head { display: flex; justify-content: space-between; gap: 24px; padding-bottom: 14px; border-bottom: 2px solid #18181b; }
  .org { font-size: 19px; font-weight: 800; }
  .muted { color: #52525b; font-size: 11.5px; }
  .doc { text-align: ${ur ? "left" : "right"}; }
  .doc h1 { font-size: 22px; letter-spacing: 1px; font-weight: 800; }
  .pill { display: inline-block; margin-top: 6px; padding: 2px 10px; border-radius: 999px; border: 1px solid ${statusColor}; color: ${statusColor}; font-size: 10.5px; font-weight: 700; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 14px 0 16px; }
  .meta .k { font-size: 10px; text-transform: uppercase; letter-spacing: .6px; color: #71717a; font-weight: 600; }
  .meta .v { font-size: 12.5px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  thead th { background: #f4f4f5; font-size: 10.5px; text-transform: uppercase; letter-spacing: .5px; color: #3f3f46; padding: 7px 8px; text-align: ${ur ? "right" : "left"}; border-bottom: 1px solid #d4d4d8; }
  tbody td { padding: 7px 8px; border-bottom: 1px solid #e4e4e7; vertical-align: top; }
  tr { page-break-inside: avoid; }
  .r { text-align: ${ur ? "left" : "right"} !important; white-space: nowrap; }
  .c { text-align: center !important; color: #71717a; width: 28px; }
  .b { font-weight: 700; }
  .sku { font-size: 10px; color: #71717a; font-family: Consolas, monospace; }
  .totals { margin-${ur ? "right" : "left"}: auto; width: 250px; margin-top: 12px; }
  .totals div { display: flex; justify-content: space-between; padding: 3px 0; }
  .totals .grand { border-top: 2px solid #18181b; margin-top: 4px; padding-top: 6px; font-size: 15px; font-weight: 800; }
  .totals .due { font-weight: 700; color: ${d.balanceAmount > 0 ? "#dc2626" : "#059669"}; }
  .notes { margin-top: 16px; padding: 8px 10px; border: 1px solid #e4e4e7; border-radius: 6px; font-size: 11.5px; color: #3f3f46; }
  .foot { margin-top: 28px; display: flex; justify-content: space-between; font-size: 10.5px; color: #71717a; }
  .sign { margin-top: 36px; width: 180px; border-top: 1px solid #a1a1aa; padding-top: 4px; font-size: 10.5px; color: #52525b; text-align: center; }
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div>
      ${showHeader ? `${logo}
      <div class="org">${esc(b.name)}</div>
      ${b.address ? `<div class="muted">${esc(b.address)}</div>` : ""}
      ${b.phone ? `<div class="muted">${esc(b.phone)}</div>` : ""}` : ""}
    </div>
    <div class="doc">
      <h1>${d.type === "PURCHASE" ? (ur ? "خریداری انوائس" : "PURCHASE INVOICE") : (ur ? "انوائس" : "INVOICE")}</h1>
      <div class="b">${esc(d.invoiceNumber)}</div>
      <span class="pill">${esc(statusLabel(d.status, ur))}</span>
    </div>
  </div>

  <div class="meta">
    <div><div class="k">${ur ? "تاریخ" : "Date"}</div><div class="v">${shortDate(d.issueDate)}</div></div>
    <div><div class="k">${ur ? "آخری تاریخ" : "Due date"}</div><div class="v">${shortDate(d.dueDate)}</div></div>
    <div><div class="k">${d.type === "PURCHASE" ? (ur ? "سپلائر" : "Supplier") : (ur ? "کسٹمر" : "Customer")}</div><div class="v">${esc(party || (d.type === "PURCHASE" ? "—" : ur ? "واک اِن" : "Walk-in"))}</div>${d.customerPhone ? `<div class="muted">${esc(d.customerPhone)}</div>` : ""}</div>
    <div><div class="k">${ur ? "حوالہ" : "Reference"}</div><div class="v">${esc(orderRef || "—")}</div></div>
  </div>

  <table>
    <thead><tr><th class="c">#</th><th>${ur ? "آئٹم" : "Item"}</th><th class="r">${ur ? "مقدار" : "Qty"}</th><th class="r">${ur ? "قیمت" : "Price"}</th><th class="r">${ur ? "رقم" : "Amount"}</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="totals">
    <div><span>${ur ? "ذیلی کل" : "Subtotal"}</span><span>${money(subtotal)}</span></div>
    ${discount > 0 ? `<div><span>${ur ? "ڈسکاؤنٹ" : "Discount"}</span><span>-${money(discount)}</span></div>` : ""}
    ${tax > 0 ? `<div><span>${ur ? "ٹیکس" : "Tax"}</span><span>${money(tax)}</span></div>` : ""}
    <div class="grand"><span>${ur ? "کل رقم" : "Total"}</span><span>${moneyWithCode(d.totalAmount)}</span></div>
    <div><span>${ur ? "ادا شدہ" : "Paid"}</span><span>${money(d.paidAmount)}</span></div>
    <div class="due"><span>${ur ? "بقایا" : "Balance due"}</span><span>${moneyWithCode(d.balanceAmount)}</span></div>
  </div>

  ${d.notes ? `<div class="notes"><strong>${ur ? "نوٹ:" : "Note:"}</strong> ${esc(d.notes)}</div>` : ""}

  <div class="sign">${ur ? "دستخط" : "Authorised signature"}</div>
  <div class="foot"><span>${ur ? "شکریہ!" : "Thank you for your business!"}</span><span>${ur ? "پرنٹ" : "Printed"} ${shortDate(new Date())}</span></div>
</div>
</body>
</html>`;
}

function thermalHtml(d: InvoiceDetails, b: InvoiceBranding, ur: boolean, showHeader = true) {
  const { subtotal, discount, tax } = totalsOf(d);
  const party = partyOf(d);
  const rows = d.items.map((item) => `
    <div class="item">
      <div class="name">${esc(item.description)}</div>
      <div class="line"><span>${qty(item.quantity)} × ${money(item.unitPrice)}</span><span class="b">${money(item.lineTotal)}</span></div>
    </div>`).join("");

  return `<!DOCTYPE html>
<html lang="${ur ? "ur" : "en"}" dir="${ur ? "rtl" : "ltr"}">
<head>
<meta charset="UTF-8" />
<title>${esc(d.invoiceNumber)}</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 80mm; }
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; color: #000; font-size: 12px; line-height: 1.35; padding: 3mm 4mm 6mm; }
  .center { text-align: center; }
  .org { font-size: 16px; font-weight: 800; }
  .small { font-size: 10.5px; }
  .b { font-weight: 700; }
  hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
  .row { display: flex; justify-content: space-between; gap: 6px; }
  .item { padding: 3px 0; }
  .item .name { font-weight: 600; word-break: break-word; }
  .line { display: flex; justify-content: space-between; }
  .grand { font-size: 15px; font-weight: 800; border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 4px 0; margin: 4px 0; }
  img { max-width: 40mm; max-height: 18mm; object-fit: contain; filter: grayscale(1); display: block; margin: 0 auto 4px; }
</style>
</head>
<body>
  ${showHeader ? `<div class="center">
    ${b.logoUrl ? `<img src="${esc(b.logoUrl)}" alt="" />` : ""}
    <div class="org">${esc(b.name)}</div>
    ${b.address ? `<div class="small">${esc(b.address)}</div>` : ""}
    ${b.phone ? `<div class="small">${esc(b.phone)}</div>` : ""}
  </div>
  <hr />` : ""}
  <div class="center b">${d.type === "PURCHASE" ? (ur ? "خریداری انوائس" : "PURCHASE INVOICE") : (ur ? "انوائس" : "INVOICE")}</div>
  <div class="row small"><span>${ur ? "نمبر" : "No."}</span><span class="b">${esc(d.invoiceNumber)}</span></div>
  <div class="row small"><span>${ur ? "تاریخ" : "Date"}</span><span>${shortDate(d.issueDate)}</span></div>
  ${d.salesOrderNumber || d.purchaseOrderNumber ? `<div class="row small"><span>${ur ? "حوالہ" : "Ref"}</span><span>${esc(d.salesOrderNumber || d.purchaseOrderNumber)}</span></div>` : ""}
  <div class="row small"><span>${d.type === "PURCHASE" ? (ur ? "سپلائر" : "Supplier") : (ur ? "کسٹمر" : "Customer")}</span><span>${esc(party || (ur ? "واک اِن" : "Walk-in"))}</span></div>
  <hr />
  ${rows}
  <hr />
  <div class="row"><span>${ur ? "ذیلی کل" : "Subtotal"}</span><span>${money(subtotal)}</span></div>
  ${discount > 0 ? `<div class="row"><span>${ur ? "ڈسکاؤنٹ" : "Discount"}</span><span>-${money(discount)}</span></div>` : ""}
  ${tax > 0 ? `<div class="row"><span>${ur ? "ٹیکس" : "Tax"}</span><span>${money(tax)}</span></div>` : ""}
  <div class="row grand"><span>${ur ? "کل" : "TOTAL"}</span><span>${moneyWithCode(d.totalAmount)}</span></div>
  <div class="row"><span>${ur ? "ادا شدہ" : "Paid"}</span><span>${money(d.paidAmount)}</span></div>
  ${d.balanceAmount > 0 ? `<div class="row b"><span>${ur ? "بقایا (ادھار)" : "Balance (loan)"}</span><span>${money(d.balanceAmount)}</span></div>` : ""}
  ${d.balanceAmount > 0 && d.dueDate ? `<div class="row small"><span>${ur ? "ادائیگی کی تاریخ" : "Pay by"}</span><span>${shortDate(d.dueDate)}</span></div>` : ""}
  <hr />
  <div class="center small">${ur ? "شکریہ! دوبارہ تشریف لائیں" : "Thank you! Please visit again."}</div>
</body>
</html>`;
}

/** Open the browser print dialog with the invoice in the chosen layout. `popup` must be opened during the click. */
export async function printInvoiceInWindow(popup: Window, d: InvoiceDetails, b: InvoiceBranding, format: PrintFormat, ur: boolean) {
  popup.document.open();
  popup.document.write(invoicePrintHtml(d, b, format, ur));
  popup.document.close();
  popup.onafterprint = () => popup.close();
  await Promise.all(Array.from(popup.document.images).map((img) => img.decode().catch(() => {})));
  if (!popup.closed) {
    popup.focus();
    popup.print();
  }
}

async function imageAsDataUrl(url: string): Promise<{ data: string; w: number; h: number } | null> {
  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) return null;
    const blob = await res.blob();
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const size = await new Promise<{ w: number; h: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = reject;
      img.src = data;
    });
    return { data, ...size };
  } catch {
    return null;
  }
}

/** Build a real A4 PDF of the invoice and save it. */
export async function downloadInvoicePdf(d: InvoiceDetails, b: InvoiceBranding) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const left = 14;
  const right = pageW - 14;
  let y = 14;

  const logo = b.logoUrl ? await imageAsDataUrl(b.logoUrl) : null;
  if (logo) {
    const h = 16;
    const w = Math.min(50, (logo.w / logo.h) * h);
    const fmt = logo.data.startsWith("data:image/png") ? "PNG" : "JPEG";
    try { doc.addImage(logo.data, fmt, left, y, w, h); y += h + 3; } catch { /* unsupported image type — skip */ }
  }

  doc.setFont("helvetica", "bold").setFontSize(15).text(b.name || "", left, y + 4);
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(90);
  let infoY = y + 9;
  if (b.address) { doc.text(doc.splitTextToSize(b.address, 100), left, infoY); infoY += 4 * Math.min(2, doc.splitTextToSize(b.address, 100).length); }
  if (b.phone) { doc.text(b.phone, left, infoY); infoY += 4; }

  doc.setTextColor(20).setFont("helvetica", "bold").setFontSize(17);
  doc.text(d.type === "PURCHASE" ? "PURCHASE INVOICE" : "INVOICE", right, y + 4, { align: "right" });
  doc.setFontSize(10).text(d.invoiceNumber, right, y + 10, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(9).text(d.status.replaceAll("_", " "), right, y + 15, { align: "right" });

  y = Math.max(infoY, y + 18) + 2;
  doc.setDrawColor(20).setLineWidth(0.6).line(left, y, right, y);
  y += 7;

  const party = partyOf(d) || (d.type === "PURCHASE" ? "—" : "Walk-in");
  const meta: Array<[string, string]> = [
    ["Date", shortDate(d.issueDate)],
    ["Due date", shortDate(d.dueDate)],
    [d.type === "PURCHASE" ? "Supplier" : "Customer", party],
    ["Reference", d.salesOrderNumber || d.purchaseOrderNumber || "—"],
  ];
  const colW = (right - left) / meta.length;
  meta.forEach(([k, v], i) => {
    const x = left + i * colW;
    doc.setFontSize(8).setTextColor(115).text(k.toUpperCase(), x, y);
    doc.setFontSize(10).setTextColor(20).setFont("helvetica", "bold").text(doc.splitTextToSize(v, colW - 3)[0] ?? "", x, y + 5);
    doc.setFont("helvetica", "normal");
  });
  y += 11;

  autoTable(doc, {
    startY: y,
    margin: { left, right: 14 },
    head: [["#", "Item", "Qty", "Price", "Amount"]],
    body: d.items.map((item, i) => [
      String(i + 1),
      item.sku ? `${item.description}\n${item.sku}` : item.description,
      qty(item.quantity),
      money(item.unitPrice),
      money(item.lineTotal),
    ]),
    theme: "grid",
    styles: { fontSize: 9, cellPadding: 2, lineColor: [228, 228, 231], lineWidth: 0.2 },
    headStyles: { fillColor: [244, 244, 245], textColor: [40, 40, 46], fontStyle: "bold" },
    columnStyles: {
      0: { halign: "center", cellWidth: 9 },
      2: { halign: "right", cellWidth: 18 },
      3: { halign: "right", cellWidth: 28 },
      4: { halign: "right", cellWidth: 32, fontStyle: "bold" },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 6;
  const { subtotal, discount, tax } = totalsOf(d);
  const lines: Array<[string, string, boolean?]> = [["Subtotal", money(subtotal)]];
  if (discount > 0) lines.push(["Discount", `-${money(discount)}`]);
  if (tax > 0) lines.push(["Tax", money(tax)]);
  lines.push(["Total", moneyWithCode(d.totalAmount), true]);
  lines.push(["Paid", money(d.paidAmount)]);
  lines.push(["Balance due", moneyWithCode(d.balanceAmount), true]);

  const boxLeft = right - 70;
  if (y > doc.internal.pageSize.getHeight() - 50) { doc.addPage(); y = 20; }
  for (const [k, v, strong] of lines) {
    if (k === "Total") { doc.setDrawColor(20).setLineWidth(0.4).line(boxLeft, y - 4, right, y - 4); }
    doc.setFont("helvetica", strong ? "bold" : "normal").setFontSize(strong ? 11 : 9.5);
    if (k === "Balance due") doc.setTextColor(d.balanceAmount > 0 ? 200 : 5, d.balanceAmount > 0 ? 30 : 120, d.balanceAmount > 0 ? 30 : 80);
    else doc.setTextColor(20);
    doc.text(k, boxLeft, y);
    doc.text(v, right, y, { align: "right" });
    y += strong ? 6.5 : 5.5;
  }
  doc.setTextColor(20);

  if (d.notes) {
    y += 3;
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(70);
    doc.text(doc.splitTextToSize(`Note: ${d.notes}`, right - left), left, y);
  }

  const pageH = doc.internal.pageSize.getHeight();
  doc.setFontSize(8.5).setTextColor(120);
  doc.text("Thank you for your business!", left, pageH - 10);
  doc.text(`Printed ${shortDate(new Date())}`, right, pageH - 10, { align: "right" });

  doc.save(`${d.invoiceNumber}.pdf`);
}
