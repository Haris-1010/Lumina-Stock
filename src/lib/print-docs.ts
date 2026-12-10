import type { InvoiceDetails } from "@/types";
import type { CashierSaleReceipt } from "@/lib/actions/cashier";
import { invoicePrintHtml, type InvoiceBranding, type PrintFormat } from "@/lib/invoice-document";

/**
 * Sale bills and purchases printed with the same Thermal (80 mm) / A4 layouts as the Invoices page.
 */

export function saleReceiptAsInvoice(r: CashierSaleReceipt): InvoiceDetails {
  const balance = r.balanceAmount ?? 0;
  return {
    id: r.orderId,
    invoiceNumber: r.orderNumber,
    type: "SALES",
    status: balance > 0 ? (r.paidAmount ? "PARTIALLY_PAID" : "ISSUED") : "PAID",
    issueDate: new Date(r.createdAtIso),
    dueDate: r.dueDateIso ? new Date(r.dueDateIso) : null,
    totalAmount: r.totalAmount,
    paidAmount: r.paidAmount ?? r.totalAmount,
    balanceAmount: balance,
    currency: r.currencyCode,
    salesOrderNumber: null,
    customerName: r.customerName,
    notes: null,
    subtotal: r.subtotal,
    discountAmount: r.discountTotal,
    items: r.items.map((line, i) => ({
      id: `${r.orderId}-${i}`,
      description: line.discountPct > 0 ? `${line.name} (-${line.discountPct}%)` : line.name,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      lineTotal: line.lineTotal,
      sku: line.sku,
      productName: line.name,
    })),
    payments: [],
  };
}

export interface PrintablePurchase {
  id: string;
  poNumber: string;
  status: string;
  totalCost: number;
  createdAt: Date | string;
  supplier: { name: string };
  items: Array<{ quantity: number; cost: number; product: { name: string; sku: string } }>;
}

export function purchaseAsInvoice(po: PrintablePurchase): InvoiceDetails {
  const total = po.items.reduce((sum, item) => sum + item.quantity * item.cost, 0) || po.totalCost;
  return {
    id: po.id,
    invoiceNumber: po.poNumber,
    type: "PURCHASE",
    status: po.status === "RECEIVED" ? "ISSUED" : "DRAFT",
    issueDate: new Date(po.createdAt),
    dueDate: null,
    totalAmount: total,
    paidAmount: total,
    balanceAmount: 0,
    currency: "PKR",
    purchaseOrderNumber: null,
    supplierName: po.supplier.name,
    notes: null,
    items: po.items.map((item, i) => ({
      id: `${po.id}-${i}`,
      description: item.product.name,
      quantity: item.quantity,
      unitPrice: item.cost,
      lineTotal: item.quantity * item.cost,
      sku: item.product.sku,
      productName: item.product.name,
    })),
    payments: [],
  };
}

/** Write the document into a window opened during the key press / click, then print it. */
export async function printDocInWindow(
  popup: Window,
  doc: InvoiceDetails,
  branding: InvoiceBranding,
  format: PrintFormat,
  ur: boolean,
  showHeader: boolean,
  onDone?: () => void
) {
  popup.document.open();
  popup.document.write(invoicePrintHtml(doc, branding, format, ur, showHeader));
  popup.document.close();
  popup.onafterprint = () => {
    popup.close();
    window.focus();
    onDone?.();
  };
  await Promise.all(Array.from(popup.document.images).map((img) => img.decode().catch(() => {})));
  if (!popup.closed) {
    popup.focus();
    popup.print();
  }
}

/** Open the print window. Call this inside the key press / click, or the browser blocks it. */
export function openPrintWindow(format: PrintFormat) {
  const popup = window.open("", "_blank", format === "thermal" ? "width=420,height=760" : "width=900,height=900");
  if (popup) popup.document.body.textContent = "Preparing print…";
  return popup;
}
