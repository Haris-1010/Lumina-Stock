"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { lockProfitLoss, setProfitLossPin, unlockProfitLoss } from "@/lib/actions/profit-loss";
import type { ProfitLossReport } from "@/lib/profit-loss";
import { cn, formatCurrency } from "@/lib/utils";

const EXPENSE_LABELS: Record<string, string> = {
  RENT: "Rent",
  UTILITIES: "Electricity & Bills",
  SALARY: "Salary",
  MAINTENANCE: "Repair & Maintenance",
  MATERIAL_PURCHASE: "Material purchase",
  LABOUR_PAYMENT: "Labour payment",
  CONTRACTOR_PAYMENT: "Contractor payment",
  TRANSPORT: "Transport",
  FUEL: "Fuel",
  OFFICE_EXPENSE: "Office expense",
  MISCELLANEOUS: "Miscellaneous",
};

function PinInput({ value, onChange, autoFocus, label }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; label: string }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm text-zinc-600 dark:text-zinc-300">{label}</span>
      <Input
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={8}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        className="h-10 text-center text-lg tracking-[0.4em]"
      />
    </label>
  );
}

/** Locked page: enter the PIN (or, the first time, the owner creates one). */
export function PinGate({ mode }: { mode: "unlock" | "create" | "noPin" }) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (mode === "noPin") {
    return (
      <p className="max-w-md rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-zinc-400">
        No Profit &amp; Loss PIN has been set yet. Ask the owner to open this page and set one.
      </p>
    );
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (mode === "create" && pin !== confirm) { setError("The two PINs are not the same."); return; }
    startTransition(async () => {
      const result = mode === "create" ? await setProfitLossPin({ newPin: pin }) : await unlockProfitLoss(pin);
      if (result.error) { setError(result.error); setPin(""); return; }
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="max-w-xs space-y-3 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
      <div className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
        <Lock className="h-4 w-4" />
        {mode === "create" ? "Set a Profit & Loss PIN" : "Enter PIN"}
      </div>
      {mode === "create" && (
        <p className="text-xs text-zinc-500">4 to 8 digits. Anyone who opens this page will need it.</p>
      )}
      <PinInput label="PIN" value={pin} onChange={setPin} autoFocus />
      {mode === "create" && <PinInput label="PIN again" value={confirm} onChange={setConfirm} />}
      {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
      <Button type="submit" disabled={isPending || pin.length < 4} className="w-full bg-emerald-600 text-white hover:bg-emerald-700">
        {isPending ? "Checking…" : mode === "create" ? "Save PIN" : "Open"}
      </Button>
    </form>
  );
}

function ChangePin({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await setProfitLossPin({ currentPin: current, newPin: next });
          if (result.error) { setError(result.error); return; }
          onDone();
        });
      }}
      className="grid max-w-md gap-3 rounded-xl border border-zinc-200 bg-white p-4 sm:grid-cols-2 dark:border-zinc-700 dark:bg-zinc-900"
    >
      <PinInput label="Current PIN" value={current} onChange={setCurrent} autoFocus />
      <PinInput label="New PIN" value={next} onChange={setNext} />
      {error && <p role="alert" className="text-sm text-rose-600 sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={isPending || next.length < 4} className="bg-emerald-600 text-white hover:bg-emerald-700">
          {isPending ? "Saving…" : "Change PIN"}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

/** The report, once the PIN was entered. */
export function ProfitLossReportView({
  report,
  fromDay,
  toDay,
  currencyCode,
  canSetPin,
}: {
  report: ProfitLossReport;
  fromDay: string;
  toDay: string;
  currencyCode: string;
  canSetPin: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [changingPin, setChangingPin] = useState(false);
  const money = (n: number) => formatCurrency(n, currencyCode);

  const row = (label: string, amount: number, opts: { minus?: boolean; strong?: boolean; sub?: boolean } = {}) => (
    <div className={cn("flex items-center justify-between gap-4 px-4 py-2", opts.sub && "pl-8 text-sm text-zinc-500", opts.strong && "bg-zinc-50 font-bold dark:bg-zinc-800/60")}>
      <span>{label}</span>
      <span className={cn("tabular-nums", opts.minus && "text-rose-600 dark:text-rose-400")}>
        {opts.minus && amount !== 0 ? "− " : ""}{money(amount)}
      </span>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <form method="get" className="flex flex-wrap items-end gap-2">
          <label className="space-y-1 text-sm">
            <span className="block text-zinc-500">From</span>
            <Input type="date" name="from" defaultValue={fromDay} className="h-9 w-40" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="block text-zinc-500">To</span>
            <Input type="date" name="to" defaultValue={toDay} className="h-9 w-40" />
          </label>
          <Button type="submit" size="sm" variant="outline" className="h-9">Show</Button>
        </form>
        <div className="ml-auto flex gap-2">
          {canSetPin && !changingPin && (
            <Button type="button" size="sm" variant="outline" onClick={() => setChangingPin(true)}>Change PIN</Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isPending}
            onClick={() => startTransition(async () => { await lockProfitLoss(); router.refresh(); })}
            className="gap-1.5"
          >
            <Lock className="h-3.5 w-3.5" /> Lock
          </Button>
        </div>
      </div>

      {changingPin && <ChangePin onDone={() => setChangingPin(false)} />}

      <div className="max-w-2xl divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-700 dark:bg-zinc-900">
        {row(`Sales (${report.bills} bill${report.bills === 1 ? "" : "s"})`, report.sales)}
        {report.returns !== 0 && row("Customer returns", report.returns, { minus: true })}
        {row("Net sales", report.netSales, { strong: true })}
        {row("Cost of goods sold", report.costOfGoods, { minus: true })}
        {row("Gross profit", report.grossProfit, { strong: true })}
        {row("Expenses", report.expensesTotal, { minus: true })}
        {report.expenses.map((e) => <div key={e.category}>{row(EXPENSE_LABELS[e.category] ?? e.category, e.amount, { sub: true })}</div>)}
        {row("Labour wages", report.wages, { minus: true })}
        <div className={cn(
          "flex items-center justify-between gap-4 px-4 py-3 text-lg font-bold",
          report.netProfit >= 0 ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
        )}>
          <span>{report.netProfit >= 0 ? "Net profit" : "Net loss"}</span>
          <span className="tabular-nums">{money(Math.abs(report.netProfit))}</span>
        </div>
      </div>
      <p className="max-w-2xl text-xs text-zinc-500">
        Cost of goods uses each item&apos;s cost price at the time of sale. The page locks itself again after 30 minutes, or with Lock.
      </p>
    </div>
  );
}
