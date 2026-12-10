"use client";

import { useState } from "react";
import { EyeOff, FileText, Receipt, Store } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  getLastPrintFormat,
  getLastShowHeader,
  rememberPrintFormat,
  rememberShowHeader,
  type PrintFormat,
} from "@/lib/invoice-document";
import { cn } from "@/lib/utils";

/**
 * Before printing: store name on top (Yes / No), then which print — Thermal (80 mm) or A4.
 * Everything works with the buttons; keys too: Y / N store name · 1 / T thermal · 2 / A A4 ·
 * Enter the print used last · Esc cancel. Both choices are remembered on this computer.
 * `onChoose` runs inside the click / key press, so it may open the print window.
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
  onChoose: (format: PrintFormat, showHeader: boolean) => void;
  ur: boolean;
  title?: string;
}) {
  const [last] = useState<PrintFormat>(() => (typeof window === "undefined" ? "thermal" : getLastPrintFormat() ?? "thermal"));
  const [showHeader, setShowHeader] = useState<boolean>(() => (typeof window === "undefined" ? true : getLastShowHeader()));

  function choose(format: PrintFormat) {
    rememberPrintFormat(format);
    rememberShowHeader(showHeader);
    onChoose(format, showHeader);
  }

  const formats: Array<{ format: PrintFormat; key: string; label: string; hint: string; icon: typeof Receipt }> = [
    { format: "thermal", key: "1", label: ur ? "تھرمل (80 ملی میٹر)" : "Thermal (80 mm)", hint: ur ? "رسید پرنٹر" : "Receipt printer", icon: Receipt },
    { format: "a4", key: "2", label: "A4", hint: ur ? "عام پرنٹر، پورا صفحہ" : "Normal printer, full page", icon: FileText },
  ];
  const headerOptions: Array<{ value: boolean; key: string; label: string; icon: typeof Store }> = [
    { value: true, key: "Y", label: ur ? "ہاں — اسٹور کا نام اوپر" : "Yes — store name on top", icon: Store },
    { value: false, key: "N", label: ur ? "نہیں — نام کے بغیر" : "No — without store name", icon: EyeOff },
  ];

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent
        className="sm:max-w-md rounded-2xl"
        onKeyDown={(event) => {
          const k = event.key.toLowerCase();
          if (k === "y") { event.preventDefault(); setShowHeader(true); }
          else if (k === "n") { event.preventDefault(); setShowHeader(false); }
          else if (k === "1" || k === "t") { event.preventDefault(); choose("thermal"); }
          else if (k === "2" || k === "a") { event.preventDefault(); choose("a4"); }
          else if (k === "enter" && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); choose(last); }
        }}
      >
        <DialogHeader>
          <DialogTitle>{title ?? (ur ? "کون سا پرنٹ؟" : "Which print?")}</DialogTitle>
          <DialogDescription>
            {ur ? "بٹن دبائیں — یا Y / N نام، 1 تھرمل، 2 A4، Esc منسوخ" : "Click the buttons — or Y / N name, 1 Thermal, 2 A4, Esc cancel"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <p className="text-sm font-semibold">{ur ? "اسٹور کا نام اوپر لگانا ہے؟" : "Put the store name on top?"}</p>
          <div className="grid grid-cols-2 gap-2">
            {headerOptions.map((o) => (
              <button
                key={o.key}
                type="button"
                aria-pressed={showHeader === o.value}
                onClick={() => setShowHeader(o.value)}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500",
                  showHeader === o.value
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-zinc-200 hover:border-emerald-400 dark:border-zinc-700"
                )}
              >
                <o.icon className="h-4 w-4 shrink-0" />
                <span>{o.key} · {o.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-sm font-semibold">{ur ? "کون سا پرنٹ؟ (دبائیں تو پرنٹ ہو گا)" : "Which print? (click to print)"}</p>
          <div className="grid grid-cols-2 gap-3">
            {formats.map((o) => (
              <button
                key={o.format}
                type="button"
                autoFocus={o.format === last}
                onClick={() => choose(o.format)}
                className={cn(
                  "flex flex-col items-center gap-2 rounded-xl border-2 p-4 text-center transition-colors hover:border-emerald-500 hover:bg-emerald-50 focus:outline-none focus-visible:border-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:bg-emerald-950/30",
                  o.format === last ? "border-emerald-400" : "border-zinc-200 dark:border-zinc-700"
                )}
              >
                <o.icon className="h-7 w-7 text-emerald-600" />
                <span className="font-bold">{o.key} · {o.label}</span>
                <span className="text-xs text-zinc-500">{o.hint}</span>
              </button>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
