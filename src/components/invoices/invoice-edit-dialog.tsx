"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/utils";
import {
  getInvoiceDetailsForCurrentOrganization,
  updateInvoiceForCurrentOrganization,
} from "@/lib/actions/invoices";
import type { InvoiceDetails, InvoiceListItem } from "@/types";

type SavedInvoice = Pick<InvoiceListItem, "status" | "issueDate" | "dueDate" | "totalAmount" | "paidAmount" | "balanceAmount">;

interface LineDraft {
  id: string;
  description: string;
  quantity: string;
  unitPrice: string;
}

function toDateInput(value: Date | string | null | undefined) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function num(value: string) {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Edit an invoice's dates, notes, discount and line quantities/prices.
 * Payments already received stay; the remaining balance is recalculated.
 */
export function InvoiceEditDialog({
  invoiceId,
  open,
  onOpenChange,
  onSaved,
}: {
  invoiceId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (invoiceId: string, invoice: SavedInvoice) => void;
}) {
  const router = useRouter();
  const [details, setDetails] = useState<InvoiceDetails | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [issueDate, setIssueDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [discount, setDiscount] = useState("0");
  const [lines, setLines] = useState<LineDraft[]>([]);

  useEffect(() => {
    if (!open || !invoiceId) return;
    let cancelled = false;
    getInvoiceDetailsForCurrentOrganization(invoiceId)
      .then((d) => {
        if (cancelled) return;
        if (!d) {
          setLoadError("Invoice not found.");
          return;
        }
        setLoadError(null);
        setError(null);
        setDetails(d);
        setIssueDate(toDateInput(d.issueDate));
        setDueDate(toDateInput(d.dueDate));
        setNotes(d.notes ?? "");
        setDiscount(String(d.discountAmount ?? 0));
        setLines(
          d.items.map((item) => ({
            id: item.id,
            description: item.description,
            quantity: String(item.quantity),
            unitPrice: String(item.unitPrice),
          }))
        );
      })
      .catch(() => {
        if (!cancelled) setLoadError("Could not load the invoice.");
      });
    return () => {
      cancelled = true;
    };
  }, [open, invoiceId]);

  const subtotal = lines.reduce((sum, l) => sum + num(l.quantity) * num(l.unitPrice), 0);
  const total = Math.max(0, subtotal - num(discount));
  const paid = details?.paidAmount ?? 0;
  const balance = total - paid;
  const currency = details?.currency;

  function updateLine(id: string, patch: Partial<LineDraft>) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (!details) return;
    setError(null);
    startTransition(async () => {
      const result = await updateInvoiceForCurrentOrganization({
        invoiceId: details.id,
        issueDate,
        dueDate: dueDate || null,
        notes,
        discountAmount: num(discount),
        items: lines.map((l) => ({
          id: l.id,
          description: l.description,
          quantity: num(l.quantity),
          unitPrice: num(l.unitPrice),
        })),
      });
      if (result.error || !result.invoice) {
        setError(result.error ?? "Could not save the invoice.");
        return;
      }
      onSaved?.(details.id, result.invoice);
      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit invoice {details?.invoiceNumber ?? ""}</DialogTitle>
          <DialogDescription>
            Change dates, notes, discount or line prices. Payments already received are kept and the balance is recalculated.
            Stock is not changed — use Returns for goods coming back.
          </DialogDescription>
        </DialogHeader>

        {loadError ? (
          <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{loadError}</p>
        ) : !details || details.id !== invoiceId ? (
          <p className="py-8 text-center text-sm text-zinc-500">Loading invoice…</p>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            {error && <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">{error}</p>}

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="inv-issue">Invoice date</Label>
                <Input id="inv-issue" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="inv-due">Due date</Label>
                <Input id="inv-due" type="date" value={dueDate} min={issueDate || undefined} onChange={(e) => setDueDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="inv-discount">Discount (amount)</Label>
                <Input id="inv-discount" type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-700">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-zinc-50 text-left text-[11px] uppercase tracking-wide text-zinc-500 dark:bg-zinc-800/50">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Item</th>
                    <th className="w-24 px-2 py-2 text-right font-semibold">Qty</th>
                    <th className="w-32 px-2 py-2 text-right font-semibold">Unit price</th>
                    <th className="w-32 px-3 py-2 text-right font-semibold">Line total</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line) => (
                    <tr key={line.id} className="border-t border-zinc-100 dark:border-zinc-800">
                      <td className="px-3 py-1.5">
                        <Input value={line.description} onChange={(e) => updateLine(line.id, { description: e.target.value })} className="h-8" aria-label="Item description" required />
                      </td>
                      <td className="px-2 py-1.5">
                        <Input type="number" min="0" step="any" value={line.quantity} onChange={(e) => updateLine(line.id, { quantity: e.target.value })} className="h-8 text-right" aria-label="Quantity" required />
                      </td>
                      <td className="px-2 py-1.5">
                        <Input type="number" min="0" step="0.01" value={line.unitPrice} onChange={(e) => updateLine(line.id, { unitPrice: e.target.value })} className="h-8 text-right" aria-label="Unit price" required />
                      </td>
                      <td className="px-3 py-1.5 text-right font-medium">{formatCurrency(num(line.quantity) * num(line.unitPrice), currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="ml-auto max-w-xs space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-zinc-500">Subtotal</span><span>{formatCurrency(subtotal, currency)}</span></div>
              <div className="flex justify-between"><span className="text-zinc-500">Discount</span><span>-{formatCurrency(num(discount), currency)}</span></div>
              <div className="flex justify-between font-semibold"><span>Total</span><span>{formatCurrency(total, currency)}</span></div>
              <div className="flex justify-between"><span className="text-zinc-500">Already paid</span><span className="text-emerald-700">{formatCurrency(paid, currency)}</span></div>
              <div className={`flex justify-between font-semibold ${balance < 0 ? "text-red-600" : balance > 0 ? "text-rose-600" : ""}`}>
                <span>Balance</span><span>{formatCurrency(balance, currency)}</span>
              </div>
              {balance < 0 && <p className="text-xs text-red-600">The total can&apos;t be less than what was already paid.</p>}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="inv-notes">Notes</Label>
              <Textarea id="inv-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000} />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>Cancel</Button>
              <Button type="submit" disabled={isPending || balance < 0} className="bg-emerald-600 text-white hover:bg-emerald-700">
                {isPending ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Button + dialog, for pages that show a single invoice. */
export function InvoiceEditButton({ invoiceId, label = "Edit" }: { invoiceId: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} className="gap-1.5">
        <Pencil className="h-3.5 w-3.5" />
        {label}
      </Button>
      <InvoiceEditDialog invoiceId={invoiceId} open={open} onOpenChange={setOpen} />
    </>
  );
}
