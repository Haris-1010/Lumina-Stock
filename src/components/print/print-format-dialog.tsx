"use client";

import { useState } from "react";
import { FileText, Receipt } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getLastPrintFormat, rememberPrintFormat, type PrintFormat } from "@/lib/invoice-document";
import { cn } from "@/lib/utils";

/**
 * "Which print?" — Thermal (80 mm receipt printer) or A4 page.
 * Keys: 1 / T thermal · 2 / A A4 · Enter the one used last · Esc cancel.
 * `onChoose` runs inside the key press / click, so it may open the print window.
 */
export function PrintFormatDialog({
  open,
  onClose,
  onChoose,
  ur,
  title,
}: {
  open: boolean;
  onClose: () => void;
  onChoose: (format: PrintFormat) => void;
  ur: boolean;
  title?: string;
}) {
  const [last] = useState<PrintFormat>(() => (typeof window === "undefined" ? "thermal" : getLastPrintFormat() ?? "thermal"));

  function choose(format: PrintFormat) {
    rememberPrintFormat(format);
    onChoose(format);
  }

  const options: Array<{ format: PrintFormat; key: string; label: string; hint: string; icon: typeof Receipt }> = [
    { format: "thermal", key: "1", label: ur ? "تھرمل (80 ملی میٹر)" : "Thermal (80 mm)", hint: ur ? "رسید پرنٹر" : "Receipt printer", icon: Receipt },
    { format: "a4", key: "2", label: "A4", hint: ur ? "عام پرنٹر، پورا صفحہ" : "Normal printer, full page", icon: FileText },
  ];

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent
        className="sm:max-w-md rounded-2xl"
        onKeyDown={(event) => {
          const k = event.key.toLowerCase();
          if (k === "1" || k === "t") { event.preventDefault(); choose("thermal"); }
          else if (k === "2" || k === "a") { event.preventDefault(); choose("a4"); }
          else if (k === "enter") { event.preventDefault(); choose(last); }
        }}
      >
        <DialogHeader>
          <DialogTitle>{title ?? (ur ? "کون سا پرنٹ؟" : "Which print?")}</DialogTitle>
          <DialogDescription>
            {ur ? "1 تھرمل · 2 A4 · Enter پچھلا والا · Esc منسوخ" : "1 Thermal · 2 A4 · Enter = last used · Esc cancel"}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {options.map((o) => (
            <button
              key={o.format}
              type="button"
              autoFocus={o.format === last}
              onClick={() => choose(o.format)}
              className={cn(
                "flex flex-col items-center gap-2 rounded-xl border-2 p-4 text-center transition-colors hover:border-emerald-500 hover:bg-emerald-50 focus:outline-none focus-visible:border-emerald-600 dark:hover:bg-emerald-950/30",
                o.format === last ? "border-emerald-400" : "border-zinc-200 dark:border-zinc-700"
              )}
            >
              <o.icon className="h-7 w-7 text-emerald-600" />
              <span className="font-bold">{o.key} · {o.label}</span>
              <span className="text-xs text-zinc-500">{o.hint}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
