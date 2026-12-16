"use client";

import { cn } from "@/lib/utils";

/**
 * Small yes / no question in the middle of the screen, in the app's colours.
 * Keys: Y / N, ← → to move, Enter to press, Esc = No.
 * role="dialog" so the page's own shortcut keys stay quiet while it is open.
 */
export function YesNoPopup({
  question,
  detail,
  yesLabel,
  noLabel,
  focus = "yes",
  tone = "default",
  hint,
  onYes,
  onNo,
}: {
  question: string;
  detail?: React.ReactNode;
  yesLabel: string;
  noLabel: string;
  /** Which button has the cursor when it opens */
  focus?: "yes" | "no";
  tone?: "default" | "warning";
  hint?: string;
  onYes: () => void;
  onNo: () => void;
}) {
  const button =
    "whitespace-nowrap rounded-lg border px-2 py-1 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900";
  const primary = "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700";
  const plain = "border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800";

  return (
    <div
      role="dialog"
      aria-label={question}
      className={cn(
        "fixed left-1/2 top-1/2 z-50 w-96 max-w-[92vw] -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-white p-3 shadow-xl dark:bg-zinc-900",
        tone === "warning" ? "border-rose-200 dark:border-rose-900/60" : "border-zinc-200 dark:border-zinc-700"
      )}
      onKeyDown={(event) => {
        const key = event.key.toUpperCase();
        if (event.key === "Escape" || key === "N") { event.preventDefault(); event.stopPropagation(); onNo(); return; }
        if (key === "Y") { event.preventDefault(); event.stopPropagation(); onYes(); return; }
        if (event.key.startsWith("Arrow")) {
          event.preventDefault();
          const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons[(index + 1) % buttons.length]?.focus();
        }
      }}
    >
      <p className="font-semibold text-zinc-900 dark:text-zinc-100">{question}</p>
      {detail && <p className="mt-1 text-xs text-zinc-500">{detail}</p>}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" autoFocus={focus === "yes"} onClick={onYes} className={cn(button, focus === "yes" ? primary : plain)}>
          Y · {yesLabel}
        </button>
        <button type="button" autoFocus={focus === "no"} onClick={onNo} className={cn(button, focus === "no" ? primary : plain)}>
          N · {noLabel}
        </button>
      </div>
      {hint && <p className="mt-2 text-[11px] text-zinc-400">{hint}</p>}
    </div>
  );
}
