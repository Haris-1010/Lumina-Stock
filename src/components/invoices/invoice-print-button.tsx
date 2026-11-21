"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Printer, Receipt, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getCurrentOrganizationBranding } from "@/lib/actions/organization-settings";
import { getInvoiceDetailsForCurrentOrganization } from "@/lib/actions/invoices";
import {
  downloadInvoicePdf,
  getLastPrintFormat,
  printInvoiceInWindow,
  rememberPrintFormat,
  type PrintFormat,
} from "@/lib/invoice-document";
import type { InvoiceDetails } from "@/types";

async function loadInvoice(invoiceId: string, details?: InvoiceDetails | null) {
  const [loaded, branding] = await Promise.all([
    details ? Promise.resolve(details) : getInvoiceDetailsForCurrentOrganization(invoiceId),
    getCurrentOrganizationBranding(),
  ]);
  if (!loaded) throw new Error("Invoice not found.");
  return { details: loaded, branding };
}

/**
 * Print button: asks Thermal (80 mm receipt printer) or Printer (A4 page),
 * then prints the invoice laid out for that paper.
 */
export function InvoicePrintButton({
  invoiceId,
  details,
  language,
  label,
  compact = false,
}: {
  invoiceId: string;
  /** Already-loaded invoice (detail page); the list loads it on click */
  details?: InvoiceDetails | null;
  language: string;
  label?: string;
  /** Small text button for table rows */
  compact?: boolean;
}) {
  const ur = language === "ur";
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<PrintFormat | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  // The menu is placed on screen (fixed) so table rows with scrolling don't cut it off
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onScroll = () => setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  function toggle(event: React.MouseEvent<HTMLButtonElement>) {
    setError(null);
    setLast(getLastPrintFormat());
    const r = event.currentTarget.getBoundingClientRect();
    const menuW = 224;
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, ur ? r.left : r.right - menuW));
    const top = r.bottom + 4 + 130 > window.innerHeight ? r.top - 4 - 130 : r.bottom + 4;
    setMenuPos({ top, left });
    setOpen((v) => !v);
  }

  async function print(format: PrintFormat) {
    setOpen(false);
    setError(null);
    rememberPrintFormat(format);
    // Open the window during the click, or the browser blocks it
    const popup = window.open("", "_blank", format === "thermal" ? "width=420,height=760" : "width=900,height=760");
    if (!popup) {
      setError(ur ? "پاپ اپ کی اجازت دیں اور دوبارہ کوشش کریں۔" : "Allow pop-ups for this site and try again.");
      return;
    }
    popup.document.body.textContent = ur ? "تیار ہو رہا ہے…" : "Preparing…";
    setBusy(true);
    try {
      const { details: d, branding } = await loadInvoice(invoiceId, details);
      await printInvoiceInWindow(popup, d, branding, format, ur);
    } catch {
      popup.close();
      setError(ur ? "انوائس پرنٹ نہیں ہو سکی۔" : "Could not print the invoice. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const options: Array<{ format: PrintFormat; icon: typeof Receipt; title: string; hint: string }> = [
    { format: "thermal", icon: Receipt, title: ur ? "تھرمل پرنٹر" : "Thermal printer", hint: ur ? "80 ملی میٹر رسید" : "80 mm receipt roll" },
    { format: "a4", icon: FileText, title: ur ? "عام پرنٹر (A4)" : "Printer (A4)", hint: ur ? "پورا صفحہ" : "Full page" },
  ];

  return (
    <div ref={boxRef} className="relative inline-block">
      {compact ? (
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          aria-expanded={open}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-zinc-700"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Printer className="h-3 w-3" />}
          {label ?? (ur ? "پرنٹ" : "Print")}
        </button>
      ) : (
        <Button type="button" variant="outline" onClick={toggle} disabled={busy} aria-expanded={open} className="gap-2">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
          {label ?? (ur ? "پرنٹ" : "Print")}
        </Button>
      )}

      {open && menuPos && (
        <div style={{ top: menuPos.top, left: menuPos.left }} className="fixed z-[60] w-56 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
          <p className="px-2 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{ur ? "کس پر پرنٹ کریں؟" : "Print on"}</p>
          {options.map(({ format, icon: Icon, title, hint }) => (
            <button
              key={format}
              type="button"
              onClick={() => void print(format)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800",
                last === format && "bg-emerald-50 dark:bg-emerald-950/30"
              )}
            >
              <Icon className="h-4 w-4 shrink-0 text-emerald-600" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">{title}</span>
                <span className="block text-[11px] text-zinc-500">{hint}{last === format ? (ur ? " · پچھلی بار" : " · last used") : ""}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="absolute z-40 mt-1 w-48 text-xs text-red-600">{error}</p>}
    </div>
  );
}

/** Download the invoice as a real PDF (A4). */
export function InvoicePdfButton({
  invoiceId,
  details,
  compact = false,
}: {
  invoiceId: string;
  details?: InvoiceDetails | null;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setError(null);
    setBusy(true);
    try {
      const { details: d, branding } = await loadInvoice(invoiceId, details);
      await downloadInvoicePdf(d, branding);
    } catch {
      setError("Could not make the PDF. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="relative inline-block">
      {compact ? (
        <button
          type="button"
          onClick={() => void download()}
          disabled={busy}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-zinc-700"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
          PDF
        </button>
      ) : (
        <Button type="button" variant="outline" onClick={() => void download()} disabled={busy} className="gap-2">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          PDF
        </Button>
      )}
      {error && <span role="alert" className="absolute left-0 top-full z-40 mt-1 w-44 text-xs text-red-600">{error}</span>}
    </span>
  );
}
