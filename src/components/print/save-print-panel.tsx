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

/** Printer letters typed in the T/L box */
const PRINTER_LETTERS: Record<string, PrintFormat> = { T: "thermal", L: "a4", A: "a4" };

/**
 * Save / print questions shown in small boxes at the bottom of the bill (like the old counter
 * software), one after another:
 *   Save this invoice? yes / no  →  Print this invoice? yes / no (no = save only)
 *   →  T/L  [T]  (T Thermal 80 mm · L Laser / A4)  →  Print title? [Y]  (store name on top)
 * Buttons and keys both work: Y / N, ← → ↑ ↓ to move / switch, type the letter, Enter, Esc cancels.
 * `onDone` runs inside the last key press / click, so it may open the print window.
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
  const [printer, setPrinter] = useState(() => ((getLastPrintFormat() ?? "thermal") === "a4" ? "L" : "T"));
  const [title, setTitle] = useState(() => (getLastShowHeader() ? "Y" : "N"));
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  /** ← → ↑ ↓: move between yes / no, or switch T ↔ L and Y ↔ N in the boxes */
  function onArrow(direction: 1 | -1) {
    if (step === "printer") { setPrinter((p) => (p === "L" ? "T" : "L")); setError(null); return; }
    if (step === "title") { setTitle((t) => (t === "Y" ? "N" : "Y")); setError(null); return; }
    const buttons = Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>(`[data-step="${step}"]`) ?? []);
    if (buttons.length === 0) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(index + direction + buttons.length) % buttons.length]?.focus();
  }

  const thing = what === "invoice" ? (ur ? "بل" : "invoice") : (ur ? "خریداری" : "purchase");
  const reached = (s: Step) => (["save", "print", "printer", "title"] as Step[]).indexOf(step) >= (["save", "print", "printer", "title"] as Step[]).indexOf(s);

  function confirmPrinter() {
    const format = PRINTER_LETTERS[printer.trim().toUpperCase()];
    if (!format) { setError(ur ? "T (تھرمل) یا L (لیزر / A4) لکھیں" : "Type T (Thermal) or L (Laser / A4)"); return; }
    setError(null);
    setPrinter(printer.trim().toUpperCase() === "A" ? "L" : printer.trim().toUpperCase());
    setStep("title");
  }

  function confirmTitle(value = title) {
    const v = value.trim().toUpperCase();
    if (v !== "Y" && v !== "N") { setError(ur ? "Y (ہاں) یا N (نہیں) لکھیں" : "Type Y (yes) or N (no)"); return; }
    const format = PRINTER_LETTERS[printer.toUpperCase()] ?? "thermal";
    rememberPrintFormat(format);
    rememberShowHeader(v === "Y");
    onDone({ format, showHeader: v === "Y" });
  }

  const box = "rounded-md border-2 border-red-500 bg-white px-2.5 py-1.5 text-red-700 shadow-lg dark:bg-zinc-950 dark:text-red-400";
  const yesNo = (selected: boolean) =>
    cn(
      "min-w-14 rounded border-2 px-2.5 py-0.5 font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950",
      selected ? "border-red-600 bg-red-600 text-white" : "border-red-500 bg-white hover:bg-red-50 dark:bg-zinc-950 dark:hover:bg-red-950/40"
    );
  const field = "h-7 w-10 rounded border-2 border-red-500 bg-white text-center text-base font-bold uppercase text-red-700 focus:outline-none focus:ring-2 focus:ring-red-400 dark:bg-zinc-900";

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={ur ? "محفوظ / پرنٹ" : "Save / print"}
      className="pointer-events-none absolute inset-x-3 bottom-1 z-40 flex items-end justify-between gap-3"
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); return; }
        if (event.key.startsWith("Arrow")) {
          event.preventDefault();
          onArrow(event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1);
          return;
        }
        const k = event.key.toUpperCase();
        if (step === "save" && (k === "Y" || k === "N")) { event.preventDefault(); if (k === "Y") setStep("print"); else onCancel(); }
        else if (step === "print" && (k === "Y" || k === "N")) { event.preventDefault(); if (k === "Y") setStep("printer"); else onDone(null); }
      }}
    >
      {/* Left: printer and print title */}
      <div className={cn("pointer-events-auto w-56 space-y-1.5", !reached("printer") && "invisible")}>
        {reached("printer") && (
          <>
            <label className={cn(box, "flex items-center justify-between gap-2")}>
              <span title={ur ? "T تھرمل (80 ملی میٹر) · L لیزر / A4" : "T Thermal (80 mm) · L Laser / A4"}>T/L {ur ? "(پرنٹر)" : "(printer)"}</span>
              <input
                autoFocus={step === "printer"}
                maxLength={1}
                value={printer}
                readOnly={step !== "printer"}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => { setPrinter(e.target.value.toUpperCase()); setError(null); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confirmPrinter(); } }}
                className={field}
                aria-label="T / L"
              />
            </label>
            {reached("title") && (
              <label className={cn(box, "flex items-center justify-between gap-2")}>
                <span>{ur ? "اسٹور کا نام (ٹائٹل)؟" : "Print title?"}</span>
                <input
                  autoFocus
                  maxLength={1}
                  value={title}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => { setTitle(e.target.value.toUpperCase()); setError(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confirmTitle(); } }}
                  className={field}
                  aria-label="Y / N"
                />
              </label>
            )}
            <div className="flex gap-1.5">
              {step === "printer" ? (
                <>
                  <button type="button" onClick={() => { setPrinter("T"); setStep("title"); }} className={cn(yesNo(printer === "T"), "flex-1 text-xs")}>T · {ur ? "تھرمل" : "Thermal"}</button>
                  <button type="button" onClick={() => { setPrinter("L"); setStep("title"); }} className={cn(yesNo(printer === "L"), "flex-1 text-xs")}>L · {ur ? "لیزر / A4" : "Laser / A4"}</button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => confirmTitle("Y")} className={cn(yesNo(title === "Y"), "flex-1 text-xs")}>Y · {ur ? "نام کے ساتھ" : "With title"}</button>
                  <button type="button" onClick={() => confirmTitle("N")} className={cn(yesNo(title === "N"), "flex-1 text-xs")}>N · {ur ? "بغیر نام" : "No title"}</button>
                </>
              )}
            </div>
            {error && <p className="rounded bg-red-600 px-2 py-1 text-xs font-semibold text-white">{error}</p>}
          </>
        )}
      </div>

      {/* Right: print?, and save? at the bottom */}
      <div className="pointer-events-auto w-[min(100%,22rem)] space-y-1.5">
        {reached("print") && (
          <div className={cn(box, "flex items-center justify-between gap-3")}>
            <span className="font-medium">{ur ? `یہ ${thing} پرنٹ کرنا ہے؟` : `Print this ${thing}?`}</span>
            <div className="flex gap-2">
              <button type="button" data-step="print" autoFocus={step === "print"} disabled={step !== "print"} onClick={() => setStep("printer")} className={yesNo(reached("printer"))}>{ur ? "ہاں" : "yes"}</button>
              <button type="button" data-step="print" disabled={step !== "print"} onClick={() => onDone(null)} className={cn(yesNo(false), "disabled:opacity-40")}>{ur ? "نہیں" : "no"}</button>
            </div>
          </div>
        )}
        <div className={cn(box, "flex items-center justify-between gap-3")}>
          <span className="font-medium">{ur ? `یہ ${thing} محفوظ کرنا ہے؟` : `Save this ${thing}?`}</span>
          <div className="flex gap-2">
            <button type="button" data-step="save" autoFocus={step === "save"} disabled={step !== "save"} onClick={() => setStep("print")} className={yesNo(reached("print"))}>{ur ? "ہاں" : "yes"}</button>
            <button type="button" data-step="save" disabled={step !== "save"} onClick={onCancel} className={cn(yesNo(false), "disabled:opacity-40")}>{ur ? "نہیں" : "no"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
