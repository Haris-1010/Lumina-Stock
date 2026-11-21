"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { customerCode } from "@/lib/customer-code";
import { invoiceStatusFor } from "@/lib/invoice-number";
import { requireActionPermission, requirePagePermission } from "@/lib/permissions";

/**
 * Loan book (khata): what each customer owes from credit sales.
 *
 * A customer's loan is the unpaid balance of their sales invoices. Bills are
 * created at checkout (see completeCashierSaleForCurrentOrganization) with the
 * amount paid at the counter; the rest is due on the invoice's due date.
 */

const LOAN_METHODS = ["CASH", "BANK_TRANSFER", "MOBILE_WALLET", "JAZZCASH", "EASYPAISA", "CARD", "OTHER"] as const;
export type LoanPaymentMethod = (typeof LOAN_METHODS)[number];

export interface LoanCustomerRow {
  customerId: string;
  code: string;
  name: string;
  phone: string | null;
  address: string | null;
  billCount: number;
  openBillCount: number;
  billedTotal: number;
  paidTotal: number;
  balance: number;
  overdueAmount: number;
  nextDueDateIso: string | null;
  lastPaymentIso: string | null;
}

export interface LoanBook {
  currencyCode: string;
  canRecordPayments: boolean;
  canEditInvoices: boolean;
  customers: LoanCustomerRow[];
  totals: { outstanding: number; overdue: number; customersOwing: number };
}

export interface LoanBill {
  invoiceId: string;
  invoiceNumber: string;
  orderId: string | null;
  orderNumber: string | null;
  issueDateIso: string;
  dueDateIso: string | null;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  status: "PAID" | "PARTIALLY_PAID" | "UNPAID" | "OVERDUE";
}

export interface LoanPayment {
  paymentId: string;
  invoiceId: string;
  invoiceNumber: string;
  orderNumber: string | null;
  amount: number;
  method: string;
  paidAtIso: string;
  note: string | null;
  atCounter: boolean;
}

export interface LoanLedgerEntry {
  key: string;
  dateIso: string;
  kind: "BILL" | "PAYMENT";
  description: string;
  debit: number;
  credit: number;
  runningBalance: number;
  invoiceId: string;
}

export interface CustomerLoanLedger {
  customer: { id: string; code: string; name: string; phone: string | null; address: string | null; paymentTerms: number };
  currencyCode: string;
  canRecordPayments: boolean;
  canEditInvoices: boolean;
  bills: LoanBill[];
  payments: LoanPayment[];
  ledger: LoanLedgerEntry[];
  totals: { billed: number; paid: number; balance: number; overdue: number };
}

function money(value: number) {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** YYYY-MM-DD in the server's local time zone */
function localDayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function billStatus(balance: number, paid: number, dueDate: Date | null, now: Date): LoanBill["status"] {
  if (balance <= 0) return "PAID";
  if (dueDate && dueDate < now) return "OVERDUE";
  return paid > 0 ? "PARTIALLY_PAID" : "UNPAID";
}

const customerInvoiceWhere = (organizationId: string) => ({
  organizationId,
  type: "SALES" as const,
  deletedAt: null,
  status: { not: "CANCELLED" as const },
  salesOrder: { customerId: { not: null }, deletedAt: null },
});

export async function getLoanBookForCurrentOrganization(): Promise<LoanBook> {
  const profile = await requirePagePermission("customers");
  const organizationId = profile.user.organizationId;
  const now = new Date();

  // Sequential: PgBouncer connection_limit=1.
  const invoices = await db.invoice.findMany({
    where: customerInvoiceWhere(organizationId),
    select: {
      id: true,
      totalAmount: true,
      paidAmount: true,
      balanceAmount: true,
      dueDate: true,
      salesOrder: { select: { customerId: true } },
      payments: {
        where: { status: "COMPLETED" },
        select: { paidAt: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  const customers = await db.customer.findMany({
    where: { organizationId, deletedAt: null },
    select: { id: true, name: true, phone: true, address: true, metadata: true },
  });

  const rows = new Map<string, LoanCustomerRow>();
  for (const c of customers) {
    rows.set(c.id, {
      customerId: c.id,
      code: customerCode(c),
      name: c.name,
      phone: c.phone,
      address: c.address,
      billCount: 0,
      openBillCount: 0,
      billedTotal: 0,
      paidTotal: 0,
      balance: 0,
      overdueAmount: 0,
      nextDueDateIso: null,
      lastPaymentIso: null,
    });
  }

  for (const inv of invoices) {
    const row = inv.salesOrder?.customerId ? rows.get(inv.salesOrder.customerId) : undefined;
    if (!row) continue;
    row.billCount += 1;
    row.billedTotal = money(row.billedTotal + inv.totalAmount);
    row.paidTotal = money(row.paidTotal + inv.paidAmount);
    if (inv.balanceAmount > 0) {
      row.openBillCount += 1;
      row.balance = money(row.balance + inv.balanceAmount);
      if (inv.dueDate && inv.dueDate < now) row.overdueAmount = money(row.overdueAmount + inv.balanceAmount);
      const dueIso = inv.dueDate?.toISOString() ?? null;
      if (dueIso && (!row.nextDueDateIso || dueIso < row.nextDueDateIso)) row.nextDueDateIso = dueIso;
    }
    const last = inv.payments[0];
    const lastIso = last ? (last.paidAt ?? last.createdAt).toISOString() : null;
    if (lastIso && (!row.lastPaymentIso || lastIso > row.lastPaymentIso)) row.lastPaymentIso = lastIso;
  }

  const list = Array.from(rows.values())
    .filter((r) => r.billCount > 0)
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));

  return {
    currencyCode: profile.user.organization.currencyCode,
    canRecordPayments: profile.permissions.actions.invoicePaymentsManage,
    canEditInvoices: profile.permissions.actions.invoicesManage,
    customers: list,
    totals: {
      outstanding: money(list.reduce((s, r) => s + r.balance, 0)),
      overdue: money(list.reduce((s, r) => s + r.overdueAmount, 0)),
      customersOwing: list.filter((r) => r.balance > 0).length,
    },
  };
}

export async function getCustomerLoanLedger(customerId: string): Promise<CustomerLoanLedger | null> {
  const profile = await requirePagePermission("customers");
  const organizationId = profile.user.organizationId;
  const now = new Date();

  const customer = await db.customer.findFirst({
    where: { id: String(customerId || ""), organizationId, deletedAt: null },
    select: { id: true, name: true, phone: true, address: true, metadata: true, paymentTerms: true },
  });
  if (!customer) return null;

  const invoices = await db.invoice.findMany({
    where: { ...customerInvoiceWhere(organizationId), salesOrder: { customerId: customer.id, deletedAt: null } },
    select: {
      id: true,
      invoiceNumber: true,
      issueDate: true,
      dueDate: true,
      totalAmount: true,
      paidAmount: true,
      balanceAmount: true,
      salesOrder: { select: { id: true, orderNumber: true, date: true } },
      payments: {
        where: { status: "COMPLETED" },
        select: { id: true, amount: true, method: true, paidAt: true, createdAt: true, transactionRef: true, metadata: true },
      },
    },
    orderBy: { issueDate: "asc" },
  });

  const bills: LoanBill[] = invoices.map((inv) => ({
    invoiceId: inv.id,
    invoiceNumber: inv.invoiceNumber,
    orderId: inv.salesOrder?.id ?? null,
    orderNumber: inv.salesOrder?.orderNumber ?? null,
    issueDateIso: (inv.salesOrder?.date ?? inv.issueDate).toISOString(),
    dueDateIso: inv.dueDate?.toISOString() ?? null,
    totalAmount: money(inv.totalAmount),
    paidAmount: money(inv.paidAmount),
    balanceAmount: money(inv.balanceAmount),
    status: billStatus(inv.balanceAmount, inv.paidAmount, inv.dueDate, now),
  }));

  const payments: LoanPayment[] = invoices.flatMap((inv) =>
    inv.payments.map((p) => {
      const meta = asObject(p.metadata);
      return {
        paymentId: p.id,
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        orderNumber: inv.salesOrder?.orderNumber ?? null,
        amount: money(p.amount),
        method: p.method,
        paidAtIso: (p.paidAt ?? p.createdAt).toISOString(),
        note: typeof meta.note === "string" && meta.note ? meta.note : p.transactionRef,
        atCounter: meta.source === "CASHIER_CHECKOUT",
      };
    })
  );
  payments.sort((a, b) => b.paidAtIso.localeCompare(a.paidAtIso));

  // Ledger: bills add to what is owed, payments reduce it. Oldest first, with a running balance.
  const entries: Omit<LoanLedgerEntry, "runningBalance">[] = [
    ...bills.map((b) => ({
      key: `bill-${b.invoiceId}`,
      dateIso: b.issueDateIso,
      kind: "BILL" as const,
      description: `Bill ${b.orderNumber ?? b.invoiceNumber}`,
      debit: b.totalAmount,
      credit: 0,
      invoiceId: b.invoiceId,
    })),
    ...payments.map((p) => ({
      key: `pay-${p.paymentId}`,
      dateIso: p.paidAtIso,
      kind: "PAYMENT" as const,
      description: `${p.atCounter ? "Paid at counter" : "Payment received"} · ${p.orderNumber ?? p.invoiceNumber}${p.note ? ` · ${p.note}` : ""}`,
      debit: 0,
      credit: p.amount,
      invoiceId: p.invoiceId,
    })),
  ].sort((a, b) => {
    // Same day: bills first, then payments — a payment can't come before the bill it pays.
    const dayA = localDayKey(new Date(a.dateIso));
    const dayB = localDayKey(new Date(b.dateIso));
    if (dayA !== dayB) return dayA.localeCompare(dayB);
    if (a.kind !== b.kind) return a.kind === "BILL" ? -1 : 1;
    return a.dateIso.localeCompare(b.dateIso);
  });

  let running = 0;
  const ledger: LoanLedgerEntry[] = entries.map((e) => {
    running = money(running + e.debit - e.credit);
    return { ...e, runningBalance: running };
  });

  return {
    customer: {
      id: customer.id,
      code: customerCode(customer),
      name: customer.name,
      phone: customer.phone,
      address: customer.address,
      paymentTerms: customer.paymentTerms,
    },
    currencyCode: profile.user.organization.currencyCode,
    canRecordPayments: profile.permissions.actions.invoicePaymentsManage,
    canEditInvoices: profile.permissions.actions.invoicesManage,
    bills: bills.slice().reverse(),
    payments,
    ledger: ledger.reverse(),
    totals: {
      billed: money(bills.reduce((s, b) => s + b.totalAmount, 0)),
      paid: money(bills.reduce((s, b) => s + b.paidAmount, 0)),
      balance: money(bills.reduce((s, b) => s + b.balanceAmount, 0)),
      overdue: money(bills.filter((b) => b.status === "OVERDUE").reduce((s, b) => s + b.balanceAmount, 0)),
    },
  };
}

export interface RecordLoanPaymentInput {
  customerId: string;
  amount: number;
  method?: string;
  /** YYYY-MM-DD the money was received; defaults to today */
  paidOn?: string | null;
  note?: string | null;
  /** Pay this bill only; otherwise the oldest open bills are cleared first */
  invoiceId?: string | null;
}

/**
 * Record money a customer paid against their loan. The amount clears the
 * selected bill, or the oldest unpaid bills first (by due date, then bill date).
 */
export async function recordCustomerLoanPayment(
  input: RecordLoanPaymentInput
): Promise<{ error?: string; applied?: Array<{ invoiceNumber: string; amount: number }> }> {
  let profile: Awaited<ReturnType<typeof requireActionPermission>>;
  try {
    profile = await requireActionPermission("invoicePaymentsManage");
  } catch {
    return { error: "You do not have permission to record payments." };
  }
  const organizationId = profile.user.organizationId;

  const amount = money(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter an amount greater than zero." };

  const method: LoanPaymentMethod = (LOAN_METHODS as readonly string[]).includes(String(input.method))
    ? (input.method as LoanPaymentMethod)
    : "CASH";

  let paidAt = new Date();
  if (input.paidOn) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paidOn)) return { error: "Payment date is not valid." };
    const parsed = new Date(`${input.paidOn}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) return { error: "Payment date is not valid." };
    if (parsed.getTime() > Date.now() + 24 * 60 * 60 * 1000) return { error: "Payment date cannot be in the future." };
    // Paid today → keep the real time so it lands after today's bills in the statement.
    if (localDayKey(parsed) !== localDayKey(new Date())) paidAt = parsed;
  }
  const note = (input.note ?? "").trim().slice(0, 200) || null;

  const customer = await db.customer.findFirst({
    where: { id: String(input.customerId || ""), organizationId, deletedAt: null },
    select: { id: true, name: true },
  });
  if (!customer) return { error: "Customer not found." };

  try {
    const applied = await db.$transaction(
      async (tx) => {
        const open = await tx.invoice.findMany({
          where: {
            ...customerInvoiceWhere(organizationId),
            salesOrder: { customerId: customer.id, deletedAt: null },
            balanceAmount: { gt: 0 },
            ...(input.invoiceId ? { id: input.invoiceId } : {}),
          },
          select: { id: true, invoiceNumber: true, totalAmount: true, paidAmount: true, balanceAmount: true, currency: true },
          orderBy: [{ dueDate: "asc" }, { issueDate: "asc" }],
        });
        const outstanding = money(open.reduce((s, inv) => s + inv.balanceAmount, 0));
        if (outstanding <= 0) throw new Error(input.invoiceId ? "This bill is already paid." : `${customer.name} has no unpaid bills.`);
        if (amount > outstanding) {
          throw new Error(`Amount is more than what is owed (${outstanding.toFixed(2)}).`);
        }

        let remaining = amount;
        const result: Array<{ invoiceNumber: string; amount: number }> = [];
        for (const inv of open) {
          if (remaining <= 0) break;
          const part = money(Math.min(remaining, inv.balanceAmount));
          if (part <= 0) continue;
          remaining = money(remaining - part);

          const payment = await tx.invoicePayment.create({
            data: {
              invoiceId: inv.id,
              organizationId,
              amount: part,
              currency: inv.currency,
              method,
              gateway: "MANUAL",
              status: "COMPLETED",
              transactionRef: note,
              paidAt,
              createdByUserId: profile.user.id,
              metadata: { source: "LOAN_PAYMENT", note },
            },
            select: { id: true },
          });

          const nextPaid = money(inv.paidAmount + part);
          await tx.invoice.update({
            where: { id: inv.id },
            data: {
              paidAmount: nextPaid,
              balanceAmount: money(Math.max(0, inv.totalAmount - nextPaid)),
              status: invoiceStatusFor(inv.totalAmount, nextPaid),
            },
          });

          await tx.accountTransaction.create({
            data: {
              organizationId,
              invoiceId: inv.id,
              invoicePaymentId: payment.id,
              source: "INVOICE_PAYMENT",
              direction: "INCOMING",
              gateway: "MANUAL",
              method,
              status: "COMPLETED",
              amount: part,
              currency: inv.currency,
              senderName: customer.name,
              description: `Loan payment from ${customer.name} for ${inv.invoiceNumber}`,
              transactionRef: note,
              occurredAt: paidAt,
            },
          });

          result.push({ invoiceNumber: inv.invoiceNumber, amount: part });
        }
        return result;
      },
      { maxWait: 10_000, timeout: 30_000 }
    );

    for (const path of ["/loans", "/invoices", "/customers", "/cashier", "/sales", "/accounts"]) revalidatePath(path);
    return { applied };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not record the payment." };
  }
}
