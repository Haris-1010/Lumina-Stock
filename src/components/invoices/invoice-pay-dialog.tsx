"use client";

import { useState, useTransition } from "react";
import { Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/utils";
import { recordManualInvoicePayment } from "@/lib/actions/invoices";
import type { InvoiceListItem } from "@/types";

type PaidResult = Pick<InvoiceListItem, "status" | "paidAmount" | "balanceAmount">;

const METHODS: Array<{ value: string; en: string; ur: string }> = [
  { value: "CASH", en: "Cash", ur: "نقد" },
  { value: "BANK_TRANSFER", en: "Bank Transfer", ur: "بینک ٹرانسفر" },
  { value: "CARD", en: "Card", ur: "کارڈ" },
  { value: "MOBILE_WALLET", en: "JazzCash / Easypaisa", ur: "جاز کیش / ایزی پیسہ" },
  { value: "OTHER", en: "Other", ur: "دیگر" },
];

function round2(n: number) {
  return Number(n.toFixed(2));
}

/**
 * Take a payment against an invoice: the amount received now is recorded,
 * whatever is still owed stays on the invoice as loan (balance).
 */
export function InvoicePayDialog({
  invoice,
  language,
  onClose,
  onPaid,
}: {
  invoice: InvoiceListItem | null;
  language: "en" | "ur";
  onClose: () => void;
  onPaid: (invoiceId: string, result: PaidResult) => void;
}) {
  const ur = language === "ur";
  // Remount per invoice so the form starts fresh with that invoice's balance
  return (
    <Dialog open={invoice !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md rounded-2xl">
        {invoice && <PayForm key={invoice.id} invoice={invoice} ur={ur} onClose={onClose} onPaid={onPaid} />}
      </DialogContent>
    </Dialog>
  );
}

function PayForm({
  invoice,
  ur,
  onClose,
  onPaid,
}: {
  invoice: InvoiceListItem;
  ur: boolean;
  onClose: () => void;
  onPaid: (invoiceId: string, result: PaidResult) => void;
}) {
  const [amount, setAmount] = useState(String(invoice.balanceAmount));
  const [method, setMethod] = useState("CASH");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const parsed = Number.parseFloat(amount);
  const payingNow = Number.isFinite(parsed) ? round2(parsed) : 0;
  const tooMuch = payingNow > invoice.balanceAmount;
  const invalid = !Number.isFinite(parsed) || payingNow <= 0 || tooMuch;
  const remaining = round2(Math.max(0, invoice.balanceAmount - payingNow));
  const isPurchase = invoice.type === "PURCHASE";

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (invalid) return;
    setError(null);
    const form = new FormData();
    form.set("invoiceId", invoice.id);
    form.set("amount", String(payingNow));
    form.set("method", method);
    if (reference.trim()) form.set("transactionRef", reference.trim());
    startTransition(async () => {
      const result = await recordManualInvoicePayment(form);
      if (result.error || !result.invoice) {
        setError(result.error ?? (ur ? "ادائیگی محفوظ نہیں ہو سکی۔" : "Could not record the payment."));
        return;
      }
      onPaid(invoice.id, result.invoice);
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-emerald-600" />
          {ur ? "ادائیگی" : "Take payment"} — {invoice.invoiceNumber}
        </DialogTitle>
        <DialogDescription>
          {isPurchase
            ? (ur ? "سپلائر کو جتنی رقم دی، وہ لکھیں۔ باقی رقم بقایا رہے گی۔" : "Enter what you paid the supplier. Anything left stays as balance due.")
            : (ur ? "کسٹمر نے جتنی رقم دی، وہ لکھیں۔ باقی رقم ادھار (لون) میں رہے گی۔" : "Enter what the customer paid. Anything left stays on their loan.")}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-center text-xs dark:border-zinc-700 dark:bg-zinc-800/40">
          <div>
            <p className="text-zinc-500">{ur ? "کل" : "Total"}</p>
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">{formatCurrency(invoice.totalAmount)}</p>
          </div>
          <div>
            <p className="text-zinc-500">{ur ? "ادا شدہ" : "Paid so far"}</p>
            <p className="font-semibold text-emerald-700 dark:text-emerald-400">{formatCurrency(invoice.paidAmount)}</p>
          </div>
          <div>
            <p className="text-zinc-500">{ur ? "بقایا" : "Owed now"}</p>
            <p className="font-semibold text-rose-600 dark:text-rose-400">{formatCurrency(invoice.balanceAmount)}</p>
          </div>
        </div>

        {error && (
          <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">{error}</p>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="pay-amount">{ur ? "ابھی ادا کی گئی رقم" : "Amount paid now"}</Label>
            <button type="button" onClick={() => setAmount(String(invoice.balanceAmount))} className="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400">
              {ur ? "پوری رقم" : "Full amount"}
            </button>
          </div>
          <Input
            id="pay-amount"
            type="number"
            min="0.01"
            step="0.01"
            max={invoice.balanceAmount}
            value={amount}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setAmount(e.target.value)}
            className="h-10 text-base"
          />
          {tooMuch && (
            <p className="text-xs text-rose-600">
              {ur ? "رقم بقایا سے زیادہ نہیں ہو سکتی۔" : `Can't be more than what is owed (${formatCurrency(invoice.balanceAmount)}).`}
            </p>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pay-method">{ur ? "طریقہ" : "Paid by"}</Label>
            <select
              id="pay-method"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="flex h-9 w-full rounded-md border border-zinc-200 bg-transparent px-3 py-1 text-sm shadow-sm dark:border-zinc-700 dark:bg-zinc-900"
            >
              {METHODS.map((m) => <option key={m.value} value={m.value}>{ur ? m.ur : m.en}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pay-ref">{ur ? "حوالہ (اختیاری)" : "Reference (optional)"}</Label>
            <Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} placeholder={ur ? "ٹرانزیکشن نمبر" : "Txn / slip no."} className="h-9" />
          </div>
        </div>

        <div className={`flex items-center justify-between rounded-xl border px-3 py-2 text-sm ${remaining > 0 ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200" : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300"}`}>
          <span>
            {remaining > 0
              ? (isPurchase ? (ur ? "باقی بقایا" : "Still owed") : (ur ? "باقی ادھار (لون)" : "Left on loan"))
              : (ur ? "پوری ادائیگی ہو جائے گی" : "Invoice will be fully paid")}
          </span>
          <strong>{formatCurrency(remaining)}</strong>
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isPending} className="rounded-xl">
            {ur ? "منسوخ" : "Cancel"}
          </Button>
          <Button type="submit" disabled={isPending || invalid} className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700">
            {isPending ? (ur ? "محفوظ ہو رہا ہے…" : "Saving…") : (ur ? "ادائیگی محفوظ کریں" : "Save payment")}
          </Button>
        </div>
      </form>
    </>
  );
}
