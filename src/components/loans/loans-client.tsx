"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ExternalLink, Pencil, Search, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InvoiceEditDialog } from "@/components/invoices/invoice-edit-dialog";
import { useI18n } from "@/components/providers/i18n-provider";
import { cn, formatCurrency } from "@/lib/utils";
import {
  recordCustomerLoanPayment,
  type CustomerLoanLedger,
  type LoanBill,
  type LoanBook,
} from "@/lib/actions/loans";

function formatDay(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

function todayInput() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const METHOD_LABELS: Record<string, { en: string; ur: string }> = {
  CASH: { en: "Cash", ur: "نقد" },
  BANK_TRANSFER: { en: "Bank transfer", ur: "بینک ٹرانسفر" },
  MOBILE_WALLET: { en: "Mobile wallet", ur: "موبائل والٹ" },
  JAZZCASH: { en: "JazzCash", ur: "جاز کیش" },
  EASYPAISA: { en: "EasyPaisa", ur: "ایزی پیسہ" },
  CARD: { en: "Card", ur: "کارڈ" },
  OTHER: { en: "Other", ur: "دیگر" },
};

function StatusBadge({ status, ur }: { status: LoanBill["status"]; ur: boolean }) {
  const map = {
    PAID: { en: "Paid", ur: "ادا شدہ", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" },
    PARTIALLY_PAID: { en: "Part paid", ur: "جزوی ادا", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300" },
    UNPAID: { en: "Unpaid", ur: "غیر ادا شدہ", cls: "bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300" },
    OVERDUE: { en: "Overdue", ur: "تاخیر", cls: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300" },
  }[status];
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold", map.cls)}>{ur ? map.ur : map.en}</span>;
}

export function LoansClient({
  book,
  ledger,
  selectedCustomerId,
}: {
  book: LoanBook;
  ledger: CustomerLoanLedger | null;
  selectedCustomerId: string | null;
}) {
  const { language } = useI18n();
  const ur = language === "ur";
  const router = useRouter();
  const money = (amount: number) => formatCurrency(amount, book.currencyCode);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"OWING" | "ALL">("OWING");
  const [tab, setTab] = useState<"BILLS" | "PAYMENTS" | "STATEMENT">("BILLS");
  const [showPayForm, setShowPayForm] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("CASH");
  const [paidOn, setPaidOn] = useState(todayInput());
  const [note, setNote] = useState("");
  const [applyTo, setApplyTo] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const visibleCustomers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return book.customers.filter((c) => {
      if (filter === "OWING" && c.balance <= 0) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        (c.phone ?? "").includes(q) ||
        (c.address ?? "").toLowerCase().includes(q)
      );
    });
  }, [book.customers, query, filter]);

  const openBills = ledger?.bills.filter((b) => b.balanceAmount > 0) ?? [];
  const maxPayable = applyTo
    ? openBills.find((b) => b.invoiceId === applyTo)?.balanceAmount ?? 0
    : ledger?.totals.balance ?? 0;

  function selectCustomer(id: string) {
    router.push(`/loans?customer=${encodeURIComponent(id)}`, { scroll: false });
  }

  function startPayment(bill?: LoanBill) {
    setFeedback(null);
    setShowPayForm(true);
    setApplyTo(bill?.invoiceId ?? "");
    setAmount(String(bill ? bill.balanceAmount : ledger?.totals.balance ?? ""));
    setPaidOn(todayInput());
  }

  function submitPayment(event: React.FormEvent) {
    event.preventDefault();
    if (!ledger) return;
    const value = Number.parseFloat(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setFeedback({ type: "error", message: ur ? "درست رقم درج کریں۔" : "Enter an amount greater than zero." });
      return;
    }
    if (value > maxPayable + 0.001) {
      setFeedback({ type: "error", message: ur ? "رقم بقایا سے زیادہ ہے۔" : `Amount is more than what is owed (${money(maxPayable)}).` });
      return;
    }
    startTransition(async () => {
      const result = await recordCustomerLoanPayment({
        customerId: ledger.customer.id,
        amount: value,
        method,
        paidOn,
        note,
        invoiceId: applyTo || null,
      });
      if (result.error) {
        setFeedback({ type: "error", message: result.error });
        return;
      }
      const applied = result.applied ?? [];
      setFeedback({
        type: "success",
        message: ur
          ? `${money(value)} وصول ہو گئے۔`
          : `${money(value)} received from ${ledger.customer.name}${applied.length > 1 ? ` — applied to ${applied.length} bills` : ""}.`,
      });
      setShowPayForm(false);
      setAmount("");
      setNote("");
      setApplyTo("");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-200/70 bg-white/80 p-3 dark:border-zinc-700/60 dark:bg-zinc-900/80">
          <p className="text-xs font-medium text-zinc-500">{ur ? "کل بقایا" : "Total outstanding"}</p>
          <p className="mt-1 text-xl font-bold text-rose-600 dark:text-rose-400">{money(book.totals.outstanding)}</p>
        </div>
        <div className="rounded-xl border border-zinc-200/70 bg-white/80 p-3 dark:border-zinc-700/60 dark:bg-zinc-900/80">
          <p className="text-xs font-medium text-zinc-500">{ur ? "تاخیر شدہ" : "Overdue"}</p>
          <p className="mt-1 text-xl font-bold text-red-700 dark:text-red-400">{money(book.totals.overdue)}</p>
        </div>
        <div className="rounded-xl border border-zinc-200/70 bg-white/80 p-3 dark:border-zinc-700/60 dark:bg-zinc-900/80">
          <p className="text-xs font-medium text-zinc-500">{ur ? "مقروض کسٹمرز" : "Customers who owe"}</p>
          <p className="mt-1 text-xl font-bold text-zinc-900 dark:text-zinc-100">{book.totals.customersOwing}</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)] lg:items-start">
        {/* Customer list */}
        <div className="rounded-2xl border border-zinc-200/60 bg-white/80 shadow-sm dark:border-zinc-700/60 dark:bg-zinc-900/80">
          <div className="space-y-2 border-b border-zinc-100 p-3 dark:border-zinc-800">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={ur ? "نام، کوڈ یا فون سے تلاش" : "Search name, code or phone"} className="h-8 pl-9 text-sm" />
            </div>
            <div className="flex gap-1 rounded-lg bg-zinc-100 p-0.5 text-xs dark:bg-zinc-800">
              {(["OWING", "ALL"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={cn("flex-1 rounded-md px-2 py-1 font-medium", filter === f ? "bg-white shadow-sm dark:bg-zinc-900" : "text-zinc-500")}
                >
                  {f === "OWING" ? (ur ? "بقایا والے" : "Owing") : ur ? "سب" : "All with bills"}
                </button>
              ))}
            </div>
          </div>
          {visibleCustomers.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-zinc-500">
              {filter === "OWING" ? (ur ? "کسی کا بقایا نہیں۔" : "No one owes anything right now.") : ur ? "کوئی کسٹمر نہیں ملا۔" : "No customers found."}
            </p>
          ) : (
            <ul className="max-h-[65vh] divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800">
              {visibleCustomers.map((c) => {
                const active = c.customerId === selectedCustomerId;
                return (
                  <li key={c.customerId}>
                    <button
                      type="button"
                      onClick={() => selectCustomer(c.customerId)}
                      className={cn("flex w-full items-start justify-between gap-3 px-4 py-2.5 text-left transition-colors", active ? "bg-emerald-50/70 dark:bg-emerald-950/20" : "hover:bg-zinc-50 dark:hover:bg-zinc-800/40")}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{c.name}</p>
                        <p className="truncate text-[11px] text-zinc-500">{c.code}{c.phone ? ` · ${c.phone}` : ""}</p>
                        {c.balance > 0 && c.nextDueDateIso && (
                          <p className={cn("text-[11px]", c.overdueAmount > 0 ? "font-semibold text-red-600" : "text-zinc-500")}>
                            {c.overdueAmount > 0 ? (ur ? "تاخیر" : "Overdue") : ur ? "آخری تاریخ" : "Due"} {formatDay(c.nextDueDateIso)}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={cn("text-sm font-bold", c.balance > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600")}>{money(c.balance)}</p>
                        <p className="text-[11px] text-zinc-400">{c.openBillCount}/{c.billCount} {ur ? "بل" : "open"}</p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Customer record */}
        <div className="min-w-0 rounded-2xl border border-zinc-200/60 bg-white/80 shadow-sm dark:border-zinc-700/60 dark:bg-zinc-900/80">
          {!ledger ? (
            <div className="flex flex-col items-center gap-2 px-6 py-16 text-center text-sm text-zinc-500">
              <Wallet className="h-8 w-8 text-zinc-300" />
              {selectedCustomerId
                ? ur ? "کسٹمر نہیں ملا۔" : "Customer not found."
                : ur ? "کھاتہ دیکھنے کے لیے کسٹمر منتخب کریں۔" : "Select a customer to see their bills, payments and balance."}
            </div>
          ) : (
            <div className="space-y-4 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-bold text-zinc-900 dark:text-zinc-100">{ledger.customer.code} · {ledger.customer.name}</h2>
                  <p className="text-xs text-zinc-500">
                    {[ledger.customer.phone, ledger.customer.address].filter(Boolean).join(" · ") || "—"}
                    {" · "}{ur ? "مدت" : "Terms"}: {ledger.customer.paymentTerms} {ur ? "دن" : "days"}
                  </p>
                </div>
                {ledger.canRecordPayments && ledger.totals.balance > 0 && (
                  <Button type="button" onClick={() => (showPayForm ? setShowPayForm(false) : startPayment())} className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700">
                    <Wallet className="h-4 w-4" />
                    {ur ? "ادائیگی وصول کریں" : "Receive payment"}
                  </Button>
                )}
              </div>

              <div className="grid gap-2 sm:grid-cols-4">
                {[
                  { label: ur ? "کل بل" : "Billed", value: ledger.totals.billed, cls: "text-zinc-900 dark:text-zinc-100" },
                  { label: ur ? "ادا شدہ" : "Paid", value: ledger.totals.paid, cls: "text-emerald-700 dark:text-emerald-400" },
                  { label: ur ? "بقایا" : "Remaining", value: ledger.totals.balance, cls: "text-rose-600 dark:text-rose-400" },
                  { label: ur ? "تاخیر شدہ" : "Overdue", value: ledger.totals.overdue, cls: "text-red-700 dark:text-red-400" },
                ].map((t) => (
                  <div key={t.label} className="rounded-xl border border-zinc-100 bg-zinc-50/60 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-800/30">
                    <p className="text-[11px] font-medium text-zinc-500">{t.label}</p>
                    <p className={cn("text-base font-bold", t.cls)}>{money(t.value)}</p>
                  </div>
                ))}
              </div>

              {feedback && (
                <p className={cn("rounded-lg border px-3 py-2 text-sm", feedback.type === "error" ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300" : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300")}>
                  {feedback.message}
                </p>
              )}

              {showPayForm && ledger.canRecordPayments && (
                <form onSubmit={submitPayment} className="grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="loan-amount">{ur ? "رقم" : "Amount received"}</Label>
                    <Input id="loan-amount" type="number" min="0.01" step="0.01" max={maxPayable} value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus />
                    <p className="text-[11px] text-zinc-500">{ur ? "زیادہ سے زیادہ" : "Up to"} {money(maxPayable)}</p>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="loan-date">{ur ? "ادائیگی کی تاریخ" : "Paid on"}</Label>
                    <Input id="loan-date" type="date" value={paidOn} max={todayInput()} onChange={(e) => setPaidOn(e.target.value)} required />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="loan-method">{ur ? "طریقہ" : "Method"}</Label>
                    <select id="loan-method" value={method} onChange={(e) => setMethod(e.target.value)} className="flex h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900">
                      {Object.entries(METHOD_LABELS).map(([key, l]) => (
                        <option key={key} value={key}>{ur ? l.ur : l.en}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1 sm:col-span-2 lg:col-span-1">
                    <Label htmlFor="loan-apply">{ur ? "کس بل پر" : "Apply to"}</Label>
                    <select
                      id="loan-apply"
                      value={applyTo}
                      onChange={(e) => {
                        setApplyTo(e.target.value);
                        const bill = openBills.find((b) => b.invoiceId === e.target.value);
                        setAmount(String(bill ? bill.balanceAmount : ledger.totals.balance));
                      }}
                      className="flex h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      <option value="">{ur ? "پرانے بل پہلے" : "Oldest bills first"}</option>
                      {openBills.map((b) => (
                        <option key={b.invoiceId} value={b.invoiceId}>
                          {(b.orderNumber ?? b.invoiceNumber)} — {money(b.balanceAmount)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="loan-note">{ur ? "نوٹ" : "Note (optional)"}</Label>
                    <Input id="loan-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={ur ? "مثلاً: بیٹے کے ہاتھ بھیجے" : "e.g. received by Ali, cheque no."} />
                  </div>
                  <div className="flex items-end justify-end gap-2 sm:col-span-2 lg:col-span-3">
                    <Button type="button" variant="outline" onClick={() => setShowPayForm(false)} disabled={isPending}>{ur ? "منسوخ" : "Cancel"}</Button>
                    <Button type="submit" disabled={isPending} className="bg-emerald-600 text-white hover:bg-emerald-700">{isPending ? "…" : ur ? "محفوظ کریں" : "Save payment"}</Button>
                  </div>
                </form>
              )}

              <div className="flex gap-1 border-b border-zinc-100 text-sm dark:border-zinc-800">
                {([
                  ["BILLS", ur ? "بل" : "Bills"],
                  ["PAYMENTS", ur ? "ادائیگیاں" : "Payments"],
                  ["STATEMENT", ur ? "کھاتہ" : "Statement"],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={cn("-mb-px border-b-2 px-3 py-1.5 font-medium", tab === key ? "border-emerald-600 text-emerald-700 dark:text-emerald-400" : "border-transparent text-zinc-500 hover:text-zinc-700")}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {tab === "BILLS" && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-sm">
                    <thead className="text-left text-[11px] uppercase tracking-wide text-zinc-400">
                      <tr>
                        <th className="py-2 pr-2 font-semibold">{ur ? "بل" : "Bill"}</th>
                        <th className="py-2 pr-2 font-semibold">{ur ? "تاریخ" : "Date"}</th>
                        <th className="py-2 pr-2 font-semibold">{ur ? "آخری تاریخ" : "Due"}</th>
                        <th className="py-2 pr-2 text-right font-semibold">{ur ? "کل" : "Total"}</th>
                        <th className="py-2 pr-2 text-right font-semibold">{ur ? "ادا" : "Paid"}</th>
                        <th className="py-2 pr-2 text-right font-semibold">{ur ? "بقایا" : "Left"}</th>
                        <th className="py-2 pr-2 font-semibold">{ur ? "حالت" : "Status"}</th>
                        <th className="py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {ledger.bills.length === 0 ? (
                        <tr><td colSpan={8} className="py-8 text-center text-zinc-500">{ur ? "کوئی بل نہیں۔" : "No bills yet."}</td></tr>
                      ) : ledger.bills.map((b) => (
                        <tr key={b.invoiceId} className="border-t border-zinc-100 dark:border-zinc-800">
                          <td className="py-2 pr-2">
                            <p className="font-medium text-zinc-900 dark:text-zinc-100">{b.orderNumber ?? b.invoiceNumber}</p>
                            {b.orderNumber && <p className="text-[11px] text-zinc-400">{b.invoiceNumber}</p>}
                          </td>
                          <td className="py-2 pr-2 text-zinc-600 dark:text-zinc-300">{formatDay(b.issueDateIso)}</td>
                          <td className={cn("py-2 pr-2", b.status === "OVERDUE" ? "font-semibold text-red-600" : "text-zinc-600 dark:text-zinc-300")}>
                            {b.balanceAmount > 0 ? formatDay(b.dueDateIso) : "—"}
                            {b.status === "OVERDUE" && <AlertTriangle className="ml-1 inline h-3.5 w-3.5" />}
                          </td>
                          <td className="py-2 pr-2 text-right">{money(b.totalAmount)}</td>
                          <td className="py-2 pr-2 text-right text-emerald-700 dark:text-emerald-400">{money(b.paidAmount)}</td>
                          <td className={cn("py-2 pr-2 text-right font-semibold", b.balanceAmount > 0 ? "text-rose-600 dark:text-rose-400" : "text-zinc-400")}>{money(b.balanceAmount)}</td>
                          <td className="py-2 pr-2"><StatusBadge status={b.status} ur={ur} /></td>
                          <td className="py-2">
                            <div className="flex justify-end gap-1">
                              {ledger.canRecordPayments && b.balanceAmount > 0 && (
                                <button type="button" onClick={() => startPayment(b)} className="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:text-emerald-400">
                                  {ur ? "وصول" : "Pay"}
                                </button>
                              )}
                              {ledger.canEditInvoices && (
                                <button type="button" onClick={() => setEditingInvoiceId(b.invoiceId)} title={ur ? "بل میں ترمیم / آخری تاریخ" : "Edit bill / due date"} className="rounded-lg px-1.5 py-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <Link href={`/invoices/${b.invoiceId}`} title={ur ? "انوائس دیکھیں" : "Open invoice"} className="rounded-lg px-1.5 py-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
                                <ExternalLink className="h-3.5 w-3.5" />
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {tab === "PAYMENTS" && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead className="text-left text-[11px] uppercase tracking-wide text-zinc-400">
                      <tr>
                        <th className="py-2 pr-2 font-semibold">{ur ? "تاریخ" : "Paid on"}</th>
                        <th className="py-2 pr-2 text-right font-semibold">{ur ? "رقم" : "Amount"}</th>
                        <th className="py-2 pr-2 font-semibold">{ur ? "طریقہ" : "Method"}</th>
                        <th className="py-2 pr-2 font-semibold">{ur ? "بل" : "Bill"}</th>
                        <th className="py-2 font-semibold">{ur ? "نوٹ" : "Note"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledger.payments.length === 0 ? (
                        <tr><td colSpan={5} className="py-8 text-center text-zinc-500">{ur ? "ابھی تک کوئی ادائیگی نہیں۔" : "No payments yet."}</td></tr>
                      ) : ledger.payments.map((p) => (
                        <tr key={p.paymentId} className="border-t border-zinc-100 dark:border-zinc-800">
                          <td className="py-2 pr-2 text-zinc-600 dark:text-zinc-300">{formatDay(p.paidAtIso)}</td>
                          <td className="py-2 pr-2 text-right font-semibold text-emerald-700 dark:text-emerald-400">{money(p.amount)}</td>
                          <td className="py-2 pr-2 text-zinc-600 dark:text-zinc-300">{METHOD_LABELS[p.method] ? (ur ? METHOD_LABELS[p.method].ur : METHOD_LABELS[p.method].en) : p.method}{p.atCounter ? (ur ? " · کاؤنٹر پر" : " · at counter") : ""}</td>
                          <td className="py-2 pr-2 text-zinc-600 dark:text-zinc-300">{p.orderNumber ?? p.invoiceNumber}</td>
                          <td className="py-2 text-zinc-500">{p.note ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {tab === "STATEMENT" && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead className="text-left text-[11px] uppercase tracking-wide text-zinc-400">
                      <tr>
                        <th className="py-2 pr-2 font-semibold">{ur ? "تاریخ" : "Date"}</th>
                        <th className="py-2 pr-2 font-semibold">{ur ? "تفصیل" : "Details"}</th>
                        <th className="py-2 pr-2 text-right font-semibold">{ur ? "بل (+)" : "Bill (+)"}</th>
                        <th className="py-2 pr-2 text-right font-semibold">{ur ? "وصول (−)" : "Paid (−)"}</th>
                        <th className="py-2 text-right font-semibold">{ur ? "بقایا" : "Balance"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledger.ledger.length === 0 ? (
                        <tr><td colSpan={5} className="py-8 text-center text-zinc-500">{ur ? "کوئی اندراج نہیں۔" : "No entries yet."}</td></tr>
                      ) : ledger.ledger.map((e) => (
                        <tr key={e.key} className="border-t border-zinc-100 dark:border-zinc-800">
                          <td className="py-2 pr-2 text-zinc-600 dark:text-zinc-300">{formatDay(e.dateIso)}</td>
                          <td className="py-2 pr-2 text-zinc-700 dark:text-zinc-300">{e.description}</td>
                          <td className="py-2 pr-2 text-right">{e.debit ? money(e.debit) : ""}</td>
                          <td className="py-2 pr-2 text-right text-emerald-700 dark:text-emerald-400">{e.credit ? money(e.credit) : ""}</td>
                          <td className={cn("py-2 text-right font-semibold", e.runningBalance > 0 ? "text-rose-600 dark:text-rose-400" : "text-zinc-500")}>{money(e.runningBalance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-[11px] text-zinc-400">{ur ? "تازہ ترین اوپر۔" : "Newest first. Balance is what the customer owed after each entry."}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <InvoiceEditDialog
        invoiceId={editingInvoiceId}
        open={editingInvoiceId !== null}
        onOpenChange={(open) => { if (!open) setEditingInvoiceId(null); }}
      />
    </div>
  );
}
