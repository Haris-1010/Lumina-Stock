"use client";

import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  getLastPrintFormat,
  getLastShowHeader,
  rememberPrintFormat,
  rememberShowHeader,
  type PrintFormat,
} from "@/lib/invoice-document";
import { cn } from "@/lib/utils";

export type PrintChoice = { format: PrintFormat; showHeader: boolean };

type Step = "save" | "print" | "printer" | "header";

/**
 * Saving (mode "save"), one question at a time:
 *   1. Save this bill?  Yes / No      2. Print it?  Yes / No (No = save without printing)
 *   3. Which printer?   Thermal / A4  4. Store name on top?  Yes / No → saved and printed
 * Reprinting (mode "print") starts at step 3.
 * Everything works with the buttons; keys too: Y / N, 1 / 2, Enter = highlighted button, Esc = cancel.
 * `onDone` runs inside the last click / key press, so it may open the print window.
 */
export function PrintFormatDialog({
  open,
  onClose,
  onDone,
  ur,
  mode,
  title,
}: {
  open: boolean;
  onClose: () => void;
  /** null = save without printing (only in mode "save") */
  onDone: (print: PrintChoice | null) => void;
  ur: boolean;
  mode: "save" | "print";
  title?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      {open && <Steps onDone={onDone} onClose={onClose} ur={ur} mode={mode} title={title} />}
    </Dialog>
  );
}

function Steps({ onDone, onClose, ur, mode, title }: { onDone: (print: PrintChoice | null) => void; onClose: () => void; ur: boolean; mode: "save" | "print"; title?: string }) {
  const [step, setStep] = useState<Step>(mode === "save" ? "save" : "printer");
  const [format, setFormat] = useState<PrintFormat>(() => getLastPrintFormat() ?? "thermal");
  const lastHeader = useState(() => getLastShowHeader())[0];

  function finish(showHeader: boolean) {
    rememberPrintFormat(format);
    rememberShowHeader(showHeader);
    onDone({ format, showHeader });
  }

  const gridRef = useRef<HTMLDivElement>(null);
  const steps: Step[] = mode === "save" ? ["save", "print", "printer", "header"] : ["printer", "header"];
  const stepNo = steps.indexOf(step) + 1;

  let question = "";
  let options: Array<{ key: string; label: string; hint?: string; primary: boolean; run: () => void }> = [];
  if (step === "save") {
    question = ur ? "یہ بل محفوظ کرنا ہے؟" : "Save this bill?";
    options = [
      { key: "Y", label: ur ? "ہاں، محفوظ کریں" : "Yes, save", primary: true, run: () => setStep("print") },
      { key: "N", label: ur ? "نہیں، واپس" : "No, go back", primary: false, run: onClose },
    ];
  } else if (step === "print") {
    question = ur ? "پرنٹ کرنا ہے؟" : "Print it?";
    options = [
      { key: "Y", label: ur ? "ہاں، پرنٹ کریں" : "Yes, print", primary: true, run: () => setStep("printer") },
      { key: "N", label: ur ? "نہیں، صرف محفوظ" : "No, only save", primary: false, run: () => onDone(null) },
    ];
  } else if (step === "printer") {
    question = ur ? "کون سا پرنٹر؟" : "Which printer?";
    options = [
      { key: "1", label: ur ? "تھرمل (80 ملی میٹر)" : "Thermal (80 mm)", hint: ur ? "رسید پرنٹر" : "Receipt printer", primary: format === "thermal", run: () => { setFormat("thermal"); setStep("header"); } },
      { key: "2", label: "A4", hint: ur ? "عام پرنٹر، پورا صفحہ" : "Normal printer, full page", primary: format === "a4", run: () => { setFormat("a4"); setStep("header"); } },
    ];
  } else {
    question = ur ? "اسٹور کا نام اوپر لگانا ہے؟" : "Put the store name on top?";
    options = [
      { key: "Y", label: ur ? "ہاں، نام کے ساتھ" : "Yes, with store name", primary: lastHeader, run: () => finish(true) },
      { key: "N", label: ur ? "نہیں، نام کے بغیر" : "No, without name", primary: !lastHeader, run: () => finish(false) },
    ];
  }

  return (
    <DialogContent
      className="gap-3 p-4 sm:max-w-xs rounded-xl"
      onKeyDown={(event) => {
        if (event.key.startsWith("Arrow")) {
          // ← → ↑ ↓ move between the buttons; Enter presses the one in focus
          event.preventDefault();
          const buttons = Array.from(gridRef.current?.querySelectorAll("button") ?? []);
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const dir = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
          buttons[(index + dir + buttons.length) % buttons.length]?.focus();
          return;
        }
        const k = event.key.toUpperCase();
        const match = options.find((o) => o.key === k || (k === "T" && o.key === "1") || (k === "A" && o.key === "2"));
        if (match) { event.preventDefault(); match.run(); }
      }}
    >
      <DialogHeader className="space-y-0.5">
        <DialogTitle className="text-sm">{title ?? (ur ? "پرنٹ" : "Print")} · {stepNo}/{steps.length}</DialogTitle>
        <DialogDescription className="text-xs">
          {ur ? "← → اور Enter، یا " : "← → and Enter, or "}{options.map((o) => o.key).join(" / ")} · Esc
        </DialogDescription>
      </DialogHeader>
      <p className="font-semibold">{question}</p>
      <div ref={gridRef} className="grid grid-cols-2 gap-2">
        {options.map((o) => (
          <button
            key={`${step}-${o.key}`}
            type="button"
            autoFocus={o.primary}
            onClick={o.run}
            className={cn(
              "flex flex-col items-center rounded-lg border-2 px-2 py-1.5 text-center text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900",
              o.primary
                ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700"
                : "border-zinc-200 hover:border-emerald-400 hover:bg-emerald-50 dark:border-zinc-700 dark:hover:bg-emerald-950/30"
            )}
          >
            <span>{o.key} · {o.label}</span>
            {o.hint && <span className={cn("text-[11px] font-normal", o.primary ? "text-white/80" : "text-zinc-500")}>{o.hint}</span>}
          </button>
        ))}
      </div>
    </DialogContent>
  );
}
