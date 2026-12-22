"use client";

import { useEffect } from "react";
import { Keyboard } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/components/providers/i18n-provider";
import { shortcutsForPage, useShortcutBindings } from "@/lib/shortcuts";

/** F1 panel: every key for this screen. Any key closes it, like the old counter software. */
export function ShortcutHelp({
  open,
  onClose,
  page,
}: {
  open: boolean;
  onClose: () => void;
  page: { en: string; ur: string };
}) {
  const { language } = useI18n();
  const ur = language === "ur";
  const bindings = useShortcutBindings();
  const rows = shortcutsForPage(page, bindings);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    // Listen from the next frame, so the key that opened the panel does not close it again
    const frame = requestAnimationFrame(() => window.addEventListener("keydown", onKey, true));
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, onClose]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl p-0 sm:max-w-xl">
        <div className="rounded-t-2xl bg-emerald-600 px-5 py-3 text-white">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <Keyboard className="h-4 w-4" />
            {ur ? `${page.ur} — تمام کیز` : `${page.en} — List of keys`}
          </DialogTitle>
          <DialogDescription className="text-xs text-emerald-50">
            {ur ? "کیز سیٹنگز → کی بورڈ شارٹ کٹس میں تبدیل ہو سکتی ہیں۔" : "Keys can be changed in Settings → Keyboard Shortcuts."}
          </DialogDescription>
        </div>
        <ul className="divide-y divide-zinc-100 px-5 py-1 dark:divide-zinc-800">
          {rows.map((row, i) => (
            <li key={i} className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-3 py-1.5">
              <kbd className="w-fit rounded-md border border-zinc-300 bg-zinc-50 px-2 py-0.5 font-mono text-xs font-semibold text-zinc-800 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100">
                {row.keys}
              </kbd>
              <span className="text-sm text-zinc-800 dark:text-zinc-200">{ur ? row.label.ur : row.label.en}</span>
            </li>
          ))}
        </ul>
        <p className="border-t border-zinc-100 px-5 py-1.5 text-center text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
          {ur
            ? "لیپ ٹاپ: Fn کے بغیر — Ctrl + Shift + 1 = F1، Ctrl + Shift + 2 = F2 … Ctrl + Shift + 0 = F10"
            : "Laptop without Fn: Ctrl + Shift + 1 = F1, Ctrl + Shift + 2 = F2 … Ctrl + Shift + 0 = F10"}
        </p>
        <p className="rounded-b-2xl border-t border-zinc-100 bg-amber-50 px-5 py-2 text-center text-xs font-medium text-amber-800 dark:border-zinc-800 dark:bg-amber-950/30 dark:text-amber-300">
          {ur ? "واپس جانے کے لیے کوئی بھی کی دبائیں" : "Press any key to return"}
        </p>
      </DialogContent>
    </Dialog>
  );
}
