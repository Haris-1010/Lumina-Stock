"use client";

import { useRef, useState } from "react";
import {
  getLastPrintFormat,
  getLastShowHeader,
  rememberPrintFormat,
  rememberShowHeader,
  type PrintFormat,
} from "@/lib/invoice-document";
import type { PrintChoice } from "@/components/print/print-format-dialog";
import { cn } from "@/lib/utils";

type Step = "save" | "print" | "printer" | "title";

/**
 * F4: one small popup at the bottom of the bill. It asks one question at a time and moves on
 * only when that one is answered:
 *   Save this invoice?  →  Print it? (No = save only)  →  Printer: T Thermal / L Laser  →  Store name on top?
 * Buttons, or keys: Y / N, T / L, ← → to move, Enter to press, Esc to close.
 * `onDone` runs inside the last click / key press, so it may open the print window.
 */
export function SavePrintPanel({
  onCancel,
  onDone,
  ur,
  what,
}: {
  onCancel: () => void;
  onDone: (print: PrintChoice | null) => void;
  ur: boolean;
  /** "invoice" on Sales, "purchase" on Purchase */
  what: "invoice" | "purchase";
}) {
  const [step, setStep] = useState<Step>("save");
  const [format, setFormat] = useState<PrintFormat>(() => getLastPrintFormat() ?? "thermal");
  const lastHeader = useState(() => getLastShowHeader())[0];
  const boxRef = useRef<HTMLDivElement>(null);

  const thing = what === "invoice" ? (ur ? "بل" : "invoice") : (ur ? "خریداری" : "purchase");
  const steps: Step[] = ["save", "print", "printer", "title"];

  function finish(showHeader: boolean) {
    rememberPrintFormat(format);
    rememberShowHeader(showHeader);
    onDone({ format, showHeader });
  }

  let question = "";
  let options: Array<{ key: string; label: string; primary: boolean; run: () => void }> = [];
  if (step === "save") {
    question = ur ? `یہ ${thing} محفوظ کرنا ہے؟` : `Save this ${thing}?`;
    options = [
      { key: "Y", label: ur ? "ہاں" : "Yes", primary: true, run: () => setStep("print") },
      { key: "N", label: ur ? "نہیں" : "No", primary: false, run: onCancel },
    ];
  } else if (step === "print") {
    question = ur ? "پرنٹ کرنا ہے؟" : "Print it?";
    options = [
      { key: "Y", label: ur ? "ہاں" : "Yes", primary: true, run: () => setStep("printer") },
      { key: "N", label: ur ? "نہیں، صرف محفوظ" : "No, only save", primary: false, run: () => onDone(null) },
    ];
  } else if (step === "printer") {
    question = ur ? "کون سا پرنٹر؟" : "Which printer?";
    options = [
      { key: "T", label: ur ? "تھرمل" : "Thermal", primary: format === "thermal", run: () => { setFormat("thermal"); setStep("title"); } },
      { key: "L", label: ur ? "لیزر" : "Laser", primary: format === "a4", run: () => { setFormat("a4"); setStep("title"); } },
    ];
  } else {
    question = ur ? "اسٹور کا نام اوپر لگانا ہے؟" : "Store name on top?";
    options = [
      { key: "Y", label: ur ? "ہاں" : "Yes", primary: lastHeader, run: () => finish(true) },
      { key: "N", label: ur ? "نہیں" : "No", primary: !lastHeader, run: () => finish(false) },
    ];
  }

  return (
    <div
      ref={boxRef}
      role="dialog"
      aria-label={question}
      className="fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 w-72 rounded-xl border border-zinc-200 bg-white p-3 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); return; }
        if (event.key.startsWith("Arrow")) {
          event.preventDefault();
          const buttons = Array.from(boxRef.current?.querySelectorAll("button") ?? []);
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const dir = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
          buttons[(index + dir + buttons.length) % buttons.length]?.focus();
          return;
        }
        const match = options.find((o) => o.key === event.key.toUpperCase());
        if (match) { event.preventDefault(); match.run(); }
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-semibold text-zinc-900 dark:text-zinc-100">{question}</p>
        <span className="shrink-0 text-[11px] text-zinc-400">{steps.indexOf(step) + 1}/{steps.length}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {options.map((o) => (
          <button
            key={`${step}-${o.key}`}
            type="button"
            autoFocus={o.primary}
            onClick={o.run}
            className={cn(
              "rounded-lg border px-2 py-1 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900",
              o.primary
                ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700"
                : "border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
            )}
          >
            {o.key} · {o.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-zinc-400">{ur ? "← → اور Enter · Esc بند" : "← → and Enter · Esc to close"}</p>
    </div>
  );
}
