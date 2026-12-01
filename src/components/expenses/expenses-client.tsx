"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CalendarDays, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/components/providers/i18n-provider";
import { createExpense, deleteExpense, updateExpense } from "@/lib/actions/accounts";
import { cn, formatCurrency } from "@/lib/utils";

export interface ExpenseRow {
  id: string;
  /** ISO timestamp; the calendar day is its UTC date (entries are saved at UTC midnight) */
  date: string;
  voucherNo: string;
  category: string;
  description: string;
  paidTo: string | null;
  amount: number;
  paymentMethod: string;
}

/** Categories offered for a shop, in the order they appear in the picker. */
const SHOP_CATEGORIES = [
  { value: "RENT", en: "Rent", ur: "کرایہ" },
  { value: "UTILITIES", en: "Electricity & Bills", ur: "بجلی و بل" },
  { value: "SALARY", en: "Salary", ur: "تنخواہ" },
  { value: "TRANSPORT", en: "Transport", ur: "ٹرانسپورٹ" },
  { value: "FUEL", en: "Fuel", ur: "پیٹرول" },
  { value: "MAINTENANCE", en: "Repair & Maintenance", ur: "مرمت" },
  { value: "OFFICE_EXPENSE", en: "Shop Supplies", ur: "دکان کا سامان" },
  { value: "MISCELLANEOUS", en: "Other", ur: "دیگر" },
] as const;

/** Older categories from the Accounts module — shown on existing entries, not offered for new ones. */
const OTHER_CATEGORY_LABELS: Record<string, { en: string; ur: string }> = {
  MATERIAL_PURCHASE: { en: "Material Purchase", ur: "میٹریل خریداری" },
  LABOUR_PAYMENT: { en: "Labour Payment", ur: "لیبر ادائیگی" },
  CONTRACTOR_PAYMENT: { en: "Contractor Payment", ur: "ٹھیکیدار ادائیگی" },
};

const CATEGORY_TONE: Record<string, string> = {
  RENT: "bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300",
  UTILITIES: "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  SALARY: "bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",
  TRANSPORT: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  FUEL: "bg-orange-100 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300",
  MAINTENANCE: "bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300",
};

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const dayKey = (iso: string) => iso.slice(0, 10);

function formatDay(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d))
  );
}

function formatMonth(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

type FormState = {
  date: string;
  category: string;
  amount: string;
  description: string;
  paidTo: string;
  paymentMethod: "CASH" | "BANK";
};

const emptyForm = (): FormState => ({
  date: todayKey(),
  category: "RENT",
  amount: "",
  description: "",
  paidTo: "",
  paymentMethod: "CASH",
});

export function ExpensesClient({
  initialExpenses,
  currencyCode,
}: {
  initialExpenses: ExpenseRow[];
  currencyCode: string;
}) {
  const router = useRouter();
  const { language } = useI18n();
  const ur = language === "ur";
  // The list comes from the server; router.refresh() after a change re-renders it.
  const expenses = initialExpenses;

  const [month, setMonth] = useState(() => todayKey().slice(0, 7));
  const [category, setCategory] = useState("ALL");
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ExpenseRow | null>(null);

  const money = (n: number) => formatCurrency(n, currencyCode);
  const categoryLabel = (value: string) => {
    const found = SHOP_CATEGORIES.find((c) => c.value === value) ?? OTHER_CATEGORY_LABELS[value];
    return found ? (ur ? found.ur : found.en) : value;
  };

  const monthExpenses = useMemo(
    () => expenses.filter((e) => !month || dayKey(e.date).startsWith(month)),
    [expenses, month]
  );
  const visible = useMemo(
    () => monthExpenses.filter((e) => category === "ALL" || e.category === category),
    [monthExpenses, category]
  );

  const monthTotal = monthExpenses.reduce((sum, e) => sum + e.amount, 0);
  const visibleTotal = visible.reduce((sum, e) => sum + e.amount, 0);
  const today = todayKey();
  const todayTotal = expenses.filter((e) => dayKey(e.date) === today).reduce((sum, e) => sum + e.amount, 0);

  const byCategory = useMemo(() => {
    const totals = new Map<string, number>();
    for (const e of monthExpenses) totals.set(e.category, (totals.get(e.category) ?? 0) + e.amount);
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [monthExpenses]);

  // Categories present in the data that are not in the shop list still need a filter entry
  const extraFilterCategories = useMemo(
    () => [...new Set(expenses.map((e) => e.category))].filter((c) => !SHOP_CATEGORIES.some((s) => s.value === c)),
    [expenses]
  );

  function openAdd() {
    setEditing(null);
    setForm({ ...emptyForm(), date: month && month !== today.slice(0, 7) ? `${month}-01` : today });
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(expense: ExpenseRow) {
    setEditing(expense);
    setForm({
      date: dayKey(expense.date),
      category: expense.category,
      amount: String(expense.amount),
      description: expense.description,
      paidTo: expense.paidTo ?? "",
      paymentMethod: expense.paymentMethod === "BANK" ? "BANK" : "CASH",
    });
    setFormError(null);
    setFormOpen(true);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const amount = Number.parseFloat(form.amount);
    if (!form.date) return setFormError(ur ? "تاریخ درج کریں۔" : "Enter the date.");
    if (!Number.isFinite(amount) || amount <= 0) return setFormError(ur ? "رقم صفر سے زیادہ ہونی چاہیے۔" : "Enter an amount greater than zero.");
    const description = form.description.trim() || categoryLabel(form.category);

    const input = {
      date: form.date,
      category: form.category,
      description,
      paidTo: form.paidTo,
      amount,
      paymentMethod: form.paymentMethod,
    };

    startTransition(async () => {
      const result = editing ? await updateExpense(editing.id, input) : await createExpense(input);
      if (result.error) {
        setFormError(result.error);
        return;
      }
      setFormOpen(false);
      setMonth(form.date.slice(0, 7));
      setFeedback({ type: "success", message: editing ? "Expense updated." : `Expense of ${money(amount)} added.` });
      router.refresh();
    });
  }

  function handleDelete() {
    if (!deleting) return;
    const target = deleting;
    startTransition(async () => {
      const result = await deleteExpense(target.id);
      setDeleting(null);
      if (result.error) {
        setFeedback({ type: "error", message: result.error });
        return;
      }
      setFeedback({ type: "success", message: "Expense deleted." });
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      {/* ── Summary ─────────────────────────────────────────────────── */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-zinc-200/60 bg-white/80 p-4 shadow-sm dark:border-zinc-700/60 dark:bg-zinc-900/80">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            {month ? formatMonth(month) : ur ? "تمام اخراجات" : "All time"}
          </p>
          <p className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-100">{money(monthTotal)}</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {monthExpenses.length} {monthExpenses.length === 1 ? "entry" : "entries"}
          </p>
        </div>
        <div className="rounded-2xl border border-zinc-200/60 bg-white/80 p-4 shadow-sm dark:border-zinc-700/60 dark:bg-zinc-900/80">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{ur ? "آج" : "Today"}</p>
          <p className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-100">{money(todayTotal)}</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">{formatDay(today)}</p>
        </div>
        <div className="rounded-2xl border border-zinc-200/60 bg-white/80 p-4 shadow-sm dark:border-zinc-700/60 dark:bg-zinc-900/80">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            {ur ? "سب سے بڑا خرچ" : "Biggest category"}
          </p>
          {byCategory.length > 0 ? (
            <>
              <p className="mt-1 truncate text-2xl font-bold text-zinc-900 dark:text-zinc-100">{categoryLabel(byCategory[0][0])}</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">{money(byCategory[0][1])}</p>
            </>
          ) : (
            <p className="mt-1 text-2xl font-bold text-zinc-300 dark:text-zinc-600">—</p>
          )}
        </div>
      </div>

      {/* ── Toolbar ─────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2.5">
          <div className="space-y-1">
            <Label htmlFor="expense-month" className="text-xs text-zinc-500">{ur ? "مہینہ" : "Month"}</Label>
            <div className="flex items-center gap-1.5">
              <Input
                id="expense-month"
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="h-9 w-[170px] rounded-xl text-sm"
              />
              {month && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setMonth("")} className="h-9 rounded-xl text-xs">
                  {ur ? "تمام" : "All months"}
                </Button>
              )}
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-zinc-500">{ur ? "قسم" : "Category"}</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="h-9 w-[190px] rounded-xl text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="ALL">{ur ? "تمام اقسام" : "All categories"}</SelectItem>
                {SHOP_CATEGORIES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>{ur ? c.ur : c.en}</SelectItem>
                ))}
                {extraFilterCategories.map((c) => (
                  <SelectItem key={c} value={c}>{categoryLabel(c)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <Button onClick={openAdd} className="h-9 gap-1.5 rounded-xl bg-emerald-600 text-sm text-white hover:bg-emerald-700">
          <Plus className="h-4 w-4" />
          {ur ? "خرچ شامل کریں" : "Add expense"}
        </Button>
      </div>

      {byCategory.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {byCategory.map(([cat, total]) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(category === cat ? "ALL" : cat)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                category === cat
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
              )}
            >
              {categoryLabel(cat)} <span className="font-semibold">{money(total)}</span>
            </button>
          ))}
        </div>
      )}

      {feedback && (
        <div
          className={cn(
            "rounded-xl border px-4 py-2.5 text-sm font-medium",
            feedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
          )}
        >
          {feedback.message}
        </div>
      )}

      {/* ── List ────────────────────────────────────────────────────── */}
      <div className="overflow-hidden rounded-2xl border border-zinc-200/60 bg-white/80 shadow-sm dark:border-zinc-700/60 dark:bg-zinc-900/80">
        <div className="flex items-center justify-between border-b border-zinc-100 bg-zinc-50/80 px-5 py-3.5 dark:border-zinc-800 dark:bg-zinc-800/40">
          <div className="flex items-center gap-2">
            <Banknote className="h-4 w-4 text-zinc-400" />
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              {ur ? "اخراجات" : "Expenses"}
            </span>
          </div>
          <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{money(visibleTotal)}</span>
        </div>

        {visible.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-zinc-400 dark:text-zinc-500">
            <CalendarDays className="mx-auto mb-2 h-6 w-6" />
            {expenses.length === 0
              ? ur ? "ابھی کوئی خرچ درج نہیں۔ 'خرچ شامل کریں' دبائیں۔" : "No expenses yet. Click 'Add expense' to record the first one."
              : ur ? "اس مہینے یا قسم میں کوئی خرچ نہیں۔" : "No expenses for this month or category."}
          </div>
        ) : (
          visible.map((expense) => (
            <div
              key={expense.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-zinc-100/60 px-5 py-3 last:border-0 hover:bg-zinc-50/80 dark:border-zinc-800/40 dark:hover:bg-zinc-800/40"
            >
              <span className="w-[96px] shrink-0 text-xs text-zinc-500 dark:text-zinc-400">{formatDay(dayKey(expense.date))}</span>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  CATEGORY_TONE[expense.category] ?? "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                )}
              >
                {categoryLabel(expense.category)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">{expense.description}</p>
                <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                  {expense.paidTo ? `${ur ? "ادا کیا" : "Paid to"} ${expense.paidTo} · ` : ""}
                  {expense.paymentMethod === "BANK" ? (ur ? "بینک" : "Bank") : (ur ? "نقد" : "Cash")} · {expense.voucherNo}
                </p>
              </div>
              <span className="shrink-0 text-sm font-bold text-zinc-900 dark:text-zinc-100">{money(expense.amount)}</span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEdit(expense)}
                  disabled={isPending}
                  title={ur ? "ترمیم" : "Edit"}
                  className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-700"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleting(expense)}
                  disabled={isPending}
                  title={ur ? "حذف کریں" : "Delete"}
                  className="rounded-lg p-1.5 text-red-500 transition-colors hover:bg-red-50 disabled:opacity-40 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* ── Add / edit dialog ───────────────────────────────────────── */}
      <Dialog open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? (ur ? "خرچ میں ترمیم" : "Edit expense") : (ur ? "نیا خرچ" : "Add expense")}</DialogTitle>
            <DialogDescription>
              {ur ? "قسم، رقم اور مختصر تفصیل درج کریں۔" : "Pick a category and enter the amount. The note is optional."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4 pt-1">
            {formError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {formError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="expense-date">{ur ? "تاریخ" : "Date"}</Label>
                <Input
                  id="expense-date"
                  type="date"
                  value={form.date}
                  onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                  className="rounded-xl"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expense-amount">{ur ? "رقم" : "Amount"} ({currencyCode})</Label>
                <Input
                  id="expense-amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={form.amount}
                  onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                  className="rounded-xl"
                  autoFocus
                  required
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{ur ? "قسم" : "Category"}</Label>
              <Select value={form.category} onValueChange={(v) => setForm((f) => ({ ...f, category: v }))}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {SHOP_CATEGORIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>{ur ? c.ur : c.en}</SelectItem>
                  ))}
                  {editing && OTHER_CATEGORY_LABELS[editing.category] && (
                    <SelectItem value={editing.category}>{categoryLabel(editing.category)}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-description">{ur ? "تفصیل" : "Note"}</Label>
              <Input
                id="expense-description"
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder={ur ? "مثلاً نومبر کا بجلی کا بل" : "e.g. November electricity bill"}
                maxLength={200}
                className="rounded-xl"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="expense-paid-to">{ur ? "کس کو ادا کیا" : "Paid to"}</Label>
                <Input
                  id="expense-paid-to"
                  value={form.paidTo}
                  onChange={(e) => setForm((f) => ({ ...f, paidTo: e.target.value }))}
                  placeholder={ur ? "اختیاری" : "Optional"}
                  maxLength={120}
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label>{ur ? "ادائیگی" : "Paid by"}</Label>
                <Select value={form.paymentMethod} onValueChange={(v) => setForm((f) => ({ ...f, paymentMethod: v as "CASH" | "BANK" }))}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    <SelectItem value="CASH">{ur ? "نقد" : "Cash"}</SelectItem>
                    <SelectItem value="BANK">{ur ? "بینک" : "Bank"}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={isPending} className="rounded-xl">
                {ur ? "منسوخ" : "Cancel"}
              </Button>
              <Button type="submit" disabled={isPending} className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700">
                {isPending ? (ur ? "محفوظ ہو رہا ہے…" : "Saving…") : editing ? (ur ? "محفوظ کریں" : "Save changes") : (ur ? "خرچ شامل کریں" : "Add expense")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Delete confirmation ─────────────────────────────────────── */}
      <Dialog open={!!deleting} onOpenChange={(open) => { if (!open) setDeleting(null); }}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{ur ? "خرچ حذف کریں" : "Delete expense"}</DialogTitle>
            <DialogDescription>
              {deleting && (
                <>
                  Delete <strong>{deleting.description}</strong> ({money(deleting.amount)}, {formatDay(dayKey(deleting.date))})? This cannot be undone.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleting(null)} disabled={isPending} className="rounded-xl">
              {ur ? "منسوخ" : "Cancel"}
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={isPending} className="rounded-xl">
              {isPending ? (ur ? "حذف ہو رہا ہے…" : "Deleting…") : (ur ? "حذف کریں" : "Delete")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
