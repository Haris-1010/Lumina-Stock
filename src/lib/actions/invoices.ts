"use server";

import { addDays } from "date-fns";
import { revalidatePath } from "next/cache";
import { getCurrentUserWithPermissions, requireActionPermission } from "@/lib/permissions";
import { db } from "@/lib/db";
import { buildInvoiceNumber } from "@/lib/invoice-number";
import type {
  AccountTransactionEntry,
  InvoiceDetails,
  InvoiceListItem,
  InvoiceStatus,
  InvoiceType,
  PaymentMethodType,
} from "@/types";

const SALES_PREFIX = "SI";
const PURCHASE_PREFIX = "PI";
function deriveDisplayStatus(input: {
  status: InvoiceStatus;
  dueDate: Date | null;
  balanceAmount: number;
}): InvoiceStatus {
  const now = new Date();

  if (
    (input.status === "ISSUED" || input.status === "PARTIALLY_PAID") &&
    input.dueDate &&
    input.balanceAmount > 0 &&
    input.dueDate < now
  ) {
    return "OVERDUE";
  }

  return input.status;
}

async function requireInvoiceReadAccess() {
  const profile = await getCurrentUserWithPermissions();
  if (!profile) {
    throw new Error("Not authenticated.");
  }

  if (!profile.permissions.pages.invoices) {
    throw new Error("You do not have permission to access invoices.");
  }

  return profile.user;
}

export async function listInvoicesForCurrentOrganization(params?: {
  type?: InvoiceType | "ALL";
  status?: InvoiceStatus | "ALL";
  search?: string;
}): Promise<InvoiceListItem[]> {
  const user = await requireInvoiceReadAccess();

  const query = params?.search?.trim();

  const invoices = await db.invoice.findMany({
    where: {
      organizationId: user.organizationId,
      deletedAt: null,
      ...(params?.type && params.type !== "ALL" ? { type: params.type } : {}),
      ...(params?.status && params.status !== "ALL" && params.status !== "OVERDUE"
        ? { status: params.status }
        : {}),
      ...(query
        ? {
            OR: [
              { invoiceNumber: { contains: query, mode: "insensitive" } },
              { supplier: { name: { contains: query, mode: "insensitive" } } },
              { salesOrder: { orderNumber: { contains: query, mode: "insensitive" } } },
              { purchaseOrder: { poNumber: { contains: query, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    include: {
      supplier: { select: { name: true } },
      salesOrder: { select: { orderNumber: true } },
      purchaseOrder: { select: { poNumber: true } },
    },
    orderBy: { issueDate: "desc" },
  });

  const mapped = invoices.map((invoice): InvoiceListItem => ({
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    type: invoice.type,
    status: deriveDisplayStatus({
      status: invoice.status,
      dueDate: invoice.dueDate,
      balanceAmount: invoice.balanceAmount,
    }),
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    totalAmount: invoice.totalAmount,
    paidAmount: invoice.paidAmount,
    balanceAmount: invoice.balanceAmount,
    currency: invoice.currency,
    salesOrderNumber: invoice.salesOrder?.orderNumber ?? null,
    salesOrderId: invoice.salesOrderId ?? null,
    purchaseOrderNumber: invoice.purchaseOrder?.poNumber ?? null,
    supplierName: invoice.supplier?.name ?? null,
  }));

  if (params?.status === "OVERDUE") {
    return mapped.filter((invoice) => invoice.status === "OVERDUE");
  }

  return mapped;
}

export async function listRecentAccountTransactionsForCurrentOrganization(
  limit = 25
): Promise<AccountTransactionEntry[]> {
  const user = await requireInvoiceReadAccess();

  const entries = await db.accountTransaction.findMany({
    where: {
      organizationId: user.organizationId,
    },
    include: {
      invoice: {
        select: {
          invoiceNumber: true,
        },
      },
    },
    orderBy: { occurredAt: "desc" },
    take: Math.max(1, Math.min(limit, 100)),
  });

  return entries.map((entry) => ({
    id: entry.id,
    source: entry.source,
    direction: entry.direction,
    gateway: entry.gateway,
    method: entry.method,
    status: entry.status,
    amount: entry.amount,
    currency: entry.currency,
    senderName: entry.senderName,
    senderAccount: entry.senderAccount,
    receiverName: entry.receiverName,
    receiverAccount: entry.receiverAccount,
    description: entry.description,
    transactionRef: entry.transactionRef,
    externalTransactionId: entry.externalTransactionId,
    isRead: entry.isRead,
    occurredAt: entry.occurredAt,
    invoiceId: entry.invoiceId,
    invoiceNumber: entry.invoice?.invoiceNumber || null,
  }));
}

export async function getInvoiceDetailsForCurrentOrganization(
  invoiceId: string
): Promise<InvoiceDetails | null> {
  const user = await requireInvoiceReadAccess();

  const invoice = await db.invoice.findFirst({
    where: { id: invoiceId, organizationId: user.organizationId },
    include: {
      supplier: { select: { name: true } },
      salesOrder: { select: { orderNumber: true, customer: { select: { name: true, phone: true } } } },
      purchaseOrder: { select: { poNumber: true } },
      items: {
        include: {
          product: { select: { name: true, sku: true } },
        },
        orderBy: { createdAt: "asc" },
      },
      payments: {
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!invoice) return null;

  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    type: invoice.type,
    status: deriveDisplayStatus({
      status: invoice.status,
      dueDate: invoice.dueDate,
      balanceAmount: invoice.balanceAmount,
    }),
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    totalAmount: invoice.totalAmount,
    paidAmount: invoice.paidAmount,
    balanceAmount: invoice.balanceAmount,
    currency: invoice.currency,
    salesOrderNumber: invoice.salesOrder?.orderNumber ?? null,
    salesOrderId: invoice.salesOrderId ?? null,
    purchaseOrderNumber: invoice.purchaseOrder?.poNumber ?? null,
    supplierName: invoice.supplier?.name ?? null,
    customerName: invoice.salesOrder?.customer?.name ?? null,
    customerPhone: invoice.salesOrder?.customer?.phone ?? null,
    notes: invoice.notes ?? null,
    discountAmount: invoice.discountAmount,
    subtotal: invoice.subtotal,
    taxAmount: invoice.taxAmount,
    items: invoice.items.map((item) => ({
      id: item.id,
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
      sku: item.product?.sku ?? null,
      productName: item.product?.name ?? null,
    })),
    payments: invoice.payments.map((payment) => ({
      id: payment.id,
      amount: payment.amount,
      currency: payment.currency,
      method: payment.method,
      gateway: payment.gateway,
      status: payment.status,
      transactionRef: payment.transactionRef ?? null,
      providerPaymentId: payment.providerPaymentId ?? null,
      paidAt: payment.paidAt ?? null,
      createdAt: payment.createdAt,
    })),
  };
}

export async function generateMissingSalesInvoices() {
  const profile = await requireActionPermission("invoicesManage");
  const user = profile.user;

  const pendingOrders = await db.salesOrder.findMany({
    where: {
      organizationId: user.organizationId,
      invoices: { none: { type: "SALES" } },
    },
    include: {
      items: {
        include: {
          product: { select: { id: true, name: true, sku: true } },
        },
      },
    },
    orderBy: { date: "asc" },
    take: 300,
  });

  let created = 0;

  for (const order of pendingOrders) {
    // Cashier lines store the entered quantity (e.g. dozens) and a % discount in metadata;
    // the order total is already net of discounts.
    const lines = order.items.map((item) => {
      const meta = (item.metadata && typeof item.metadata === "object" && !Array.isArray(item.metadata)
        ? item.metadata
        : {}) as Record<string, unknown>;
      const entered = Number(meta.enteredQuantity);
      const quantity = Number.isFinite(entered) && entered > 0 ? entered : item.quantity;
      const discountPct = Number(meta.discountPct) || 0;
      const gross = quantity * item.price;
      return { item, quantity, lineTotal: Number((gross - (gross * discountPct) / 100).toFixed(2)) };
    });
    const total = Number(order.totalAmount.toFixed(2));

    await db.invoice.create({
      data: {
        invoiceNumber: await buildInvoiceNumber(SALES_PREFIX, user.organizationId, "SALES"),
        type: "SALES",
        status: "ISSUED",
        issueDate: new Date(),
        dueDate: addDays(new Date(), 14),
        subtotal: total,
        totalAmount: total,
        balanceAmount: total,
        currency: user.organization?.currencyCode ?? "PKR",
        organizationId: user.organizationId,
        salesOrderId: order.id,
        createdByUserId: user.id,
        items: {
          create: lines.map(({ item, quantity, lineTotal }) => ({
            description: item.product.name,
            quantity,
            unitPrice: item.price,
            lineTotal,
            productId: item.productId,
          })),
        },
      },
    });

    created += 1;
  }

  revalidatePath("/invoices");
  return { success: true, created };
}

export async function generateMissingPurchaseInvoices() {
  const profile = await requireActionPermission("invoicesManage");
  const user = profile.user;

  const pendingPurchaseOrders = await db.purchaseOrder.findMany({
    where: {
      organizationId: user.organizationId,
      invoices: { none: { type: "PURCHASE" } },
    },
    include: {
      supplier: { select: { id: true, name: true } },
      items: {
        include: {
          product: { select: { id: true, name: true, sku: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
    take: 300,
  });

  let created = 0;

  for (const po of pendingPurchaseOrders) {
    const subtotal = po.items.reduce((sum, item) => sum + item.quantity * item.cost, 0);
    const total = Number(subtotal.toFixed(2));

    await db.invoice.create({
      data: {
        invoiceNumber: await buildInvoiceNumber(PURCHASE_PREFIX, user.organizationId, "PURCHASE"),
        type: "PURCHASE",
        status: "ISSUED",
        issueDate: new Date(),
        dueDate: addDays(new Date(), 21),
        subtotal: total,
        totalAmount: total,
        balanceAmount: total,
        currency: user.organization?.currencyCode ?? "PKR",
        organizationId: user.organizationId,
        purchaseOrderId: po.id,
        supplierId: po.supplier.id,
        createdByUserId: user.id,
        items: {
          create: po.items.map((item) => ({
            description: item.product.name,
            quantity: item.quantity,
            unitPrice: item.cost,
            lineTotal: Number((item.quantity * item.cost).toFixed(2)),
            productId: item.productId,
          })),
        },
      },
    });

    created += 1;
  }

  revalidatePath("/invoices");
  return { success: true, created };
}

export async function recordManualInvoicePayment(formData: FormData): Promise<{
  error?: string;
  success?: boolean;
  invoice?: Pick<InvoiceListItem, "status" | "paidAmount" | "balanceAmount">;
}> {
  let user: Awaited<ReturnType<typeof requireActionPermission>>["user"];
  try {
    user = (await requireActionPermission("invoicePaymentsManage")).user;
  } catch {
    return { error: "You do not have permission to record payments." };
  }

  const invoiceId = String(formData.get("invoiceId") || "").trim();
  const amountRaw = String(formData.get("amount") || "").trim();
  const methodRaw = String(formData.get("method") || "BANK_TRANSFER").trim().toUpperCase();
  const transactionRef = String(formData.get("transactionRef") || "").trim();

  const amount = Number.parseFloat(amountRaw);

  if (!invoiceId) return { error: "Invoice id is required." };
  if (!Number.isFinite(amount) || amount <= 0) {
    return { error: "Payment amount must be greater than zero." };
  }

  const allowedMethods: PaymentMethodType[] = [
    "BANK_TRANSFER",
    "CASH",
    "CARD",
    "WALLET",
    "MOBILE_WALLET",
    "OTHER",
  ];

  const method = allowedMethods.includes(methodRaw as PaymentMethodType)
    ? (methodRaw as PaymentMethodType)
    : "BANK_TRANSFER";

  const invoice = await db.invoice.findFirst({
    where: { id: invoiceId, organizationId: user.organizationId, deletedAt: null },
    select: {
      id: true,
      invoiceNumber: true,
      type: true,
      dueDate: true,
      totalAmount: true,
      paidAmount: true,
      balanceAmount: true,
      status: true,
      currency: true,
    },
  });

  if (!invoice) {
    return { error: "Invoice not found." };
  }

  if (invoice.status === "CANCELLED") return { error: "Cancelled invoices cannot take payments." };
  if (invoice.status === "PAID" || invoice.balanceAmount <= 0) {
    return { error: "Invoice is already paid." };
  }

  if (amount > invoice.balanceAmount) {
    return {
      error: `Payment amount cannot exceed remaining balance (${invoice.balanceAmount.toFixed(2)}).`,
    };
  }

  const nextPaid = Number((invoice.paidAmount + amount).toFixed(2));
  const nextBalance = Number(Math.max(0, invoice.totalAmount - nextPaid).toFixed(2));
  const nextStatus: InvoiceStatus = nextBalance === 0 ? "PAID" : "PARTIALLY_PAID";

  try {
  await db.$transaction(async (tx) => {
    // Only apply if nobody else paid in between (two counters paying the same bill)
    const locked = await tx.invoice.updateMany({
      where: { id: invoice.id, paidAmount: invoice.paidAmount },
      data: { paidAmount: nextPaid, balanceAmount: nextBalance, status: nextStatus },
    });
    if (locked.count === 0) throw new Error("This invoice was just paid from somewhere else. Reload and try again.");

    const payment = await tx.invoicePayment.create({
      data: {
        invoiceId: invoice.id,
        organizationId: user.organizationId,
        amount: Number(amount.toFixed(2)),
        currency: invoice.currency,
        method,
        gateway: "MANUAL",
        status: "COMPLETED",
        transactionRef: transactionRef || null,
        paidAt: new Date(),
        createdByUserId: user.id,
      },
    });

    await tx.accountTransaction.create({
      data: {
        organizationId: user.organizationId,
        invoiceId: invoice.id,
        invoicePaymentId: payment.id,
        source: "INVOICE_PAYMENT",
        direction: invoice.type === "SALES" ? "INCOMING" : "OUTGOING",
        gateway: "MANUAL",
        method,
        status: "COMPLETED",
        amount: Number(amount.toFixed(2)),
        currency: invoice.currency,
        description: `Payment for invoice ${invoice.invoiceNumber}`,
        transactionRef: transactionRef || null,
        occurredAt: new Date(),
      },
    });
  });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not record the payment." };
  }

  revalidatePath("/invoices");
  revalidatePath(`/invoices/${invoiceId}`);
  revalidatePath("/loans");
  revalidatePath("/customers");
  revalidatePath("/cashier");

  return {
    success: true,
    invoice: {
      status: deriveDisplayStatus({ status: nextStatus, dueDate: invoice.dueDate, balanceAmount: nextBalance }),
      paidAmount: nextPaid,
      balanceAmount: nextBalance,
    },
  };
}

export async function deleteInvoiceForCurrentOrganization(invoiceId: string) {
  let user: Awaited<ReturnType<typeof requireActionPermission>>["user"];
  try {
    const profile = await requireActionPermission("invoicesDelete");
    user = profile.user;
  } catch {
    return { error: "You do not have permission to delete invoices." };
  }

  const normalizedInvoiceId = invoiceId.trim();
  if (!normalizedInvoiceId) {
    return { error: "Invoice id is required." };
  }

  const invoice = await db.invoice.findFirst({
    where: {
      id: normalizedInvoiceId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      invoiceNumber: true,
      status: true,
      paidAmount: true,
      _count: {
        select: {
          payments: true,
        },
      },
    },
  });

  if (!invoice) {
    return { error: "Invoice not found." };
  }

  if (
    invoice.paidAmount > 0 ||
    invoice.status === "PAID" ||
    invoice.status === "PARTIALLY_PAID"
  ) {
    return {
      error:
        "Paid or partially paid invoices cannot be deleted. Use a cancellation workflow instead.",
    };
  }

  const completedPayments = await db.invoicePayment.count({
    where: {
      invoiceId: invoice.id,
      status: "COMPLETED",
    },
  });

  if (completedPayments > 0) {
    return {
      error:
        "This invoice has completed payments and cannot be deleted.",
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (db as any).invoice.update({
    where: { id: invoice.id },
    data: { deletedAt: new Date() },
  });

  revalidatePath("/invoices");
  revalidatePath(`/invoices/${invoice.id}`);
  revalidatePath("/recycle-bin");

  return {
    success: true,
    invoiceNumber: invoice.invoiceNumber,
  };
}

export interface InvoiceEditInput {
  invoiceId: string;
  /** YYYY-MM-DD */
  issueDate: string;
  /** YYYY-MM-DD, or empty for no due date */
  dueDate?: string | null;
  notes?: string | null;
  discountAmount?: number;
  items: Array<{ id: string; description: string; quantity: number; unitPrice: number }>;
}

/**
 * Edit an invoice's dates, notes, discount and line prices/quantities.
 * Totals and the remaining balance are recalculated; payments already received stay.
 * Stock is not touched — use Returns for goods coming back.
 */
export async function updateInvoiceForCurrentOrganization(
  input: InvoiceEditInput
): Promise<{
  error?: string;
  success?: boolean;
  invoice?: Pick<InvoiceListItem, "status" | "issueDate" | "dueDate" | "totalAmount" | "paidAmount" | "balanceAmount">;
}> {
  let profile: Awaited<ReturnType<typeof requireActionPermission>>;
  try {
    profile = await requireActionPermission("invoicesManage");
  } catch {
    return { error: "You do not have permission to edit invoices." };
  }
  const organizationId = profile.user.organizationId;

  const parseDay = (value: string | null | undefined, endOfDay: boolean) => {
    if (!value) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const d = new Date(`${value}T${endOfDay ? "23:59:59" : "12:00:00"}`);
    return Number.isNaN(d.getTime()) ? undefined : d;
  };

  const issueDate = parseDay(input.issueDate, false);
  if (!issueDate) return { error: "Enter a valid invoice date." };
  const dueDate = parseDay(input.dueDate, true);
  if (dueDate === undefined) return { error: "Enter a valid due date." };
  if (dueDate && dueDate < issueDate) return { error: "Due date cannot be before the invoice date." };

  const invoice = await db.invoice.findFirst({
    where: { id: String(input.invoiceId || ""), organizationId, deletedAt: null },
    select: {
      id: true,
      status: true,
      paidAmount: true,
      taxAmount: true,
      items: { select: { id: true } },
    },
  });
  if (!invoice) return { error: "Invoice not found." };
  if (invoice.status === "CANCELLED") return { error: "Cancelled invoices cannot be edited." };

  const knownIds = new Set(invoice.items.map((i) => i.id));
  const items = Array.isArray(input.items) ? input.items : [];
  if (items.length !== knownIds.size || items.some((i) => !knownIds.has(i.id))) {
    return { error: "Invoice lines changed while editing. Reload and try again." };
  }

  const cleaned: Array<{ id: string; description: string; quantity: number; unitPrice: number; lineTotal: number }> = [];
  for (const item of items) {
    const description = String(item.description ?? "").trim().slice(0, 200);
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    if (!description) return { error: "Every line needs a description." };
    if (!Number.isFinite(quantity) || quantity <= 0) return { error: `Quantity for "${description}" must be more than 0.` };
    if (!Number.isFinite(unitPrice) || unitPrice < 0) return { error: `Price for "${description}" cannot be negative.` };
    cleaned.push({
      id: item.id,
      description,
      quantity: Number(quantity.toFixed(3)),
      unitPrice: Number(unitPrice.toFixed(2)),
      lineTotal: Number((quantity * unitPrice).toFixed(2)),
    });
  }

  const subtotal = Number(cleaned.reduce((s, i) => s + i.lineTotal, 0).toFixed(2));
  const discountAmount = Number(Math.max(0, Number(input.discountAmount) || 0).toFixed(2));
  if (discountAmount > subtotal) return { error: "Discount cannot be more than the subtotal." };
  const totalAmount = Number((subtotal - discountAmount + invoice.taxAmount).toFixed(2));
  if (totalAmount < invoice.paidAmount) {
    return {
      error: `New total (${totalAmount.toFixed(2)}) is less than what was already paid (${invoice.paidAmount.toFixed(2)}).`,
    };
  }
  const balanceAmount = Number((totalAmount - invoice.paidAmount).toFixed(2));
  const status: InvoiceStatus =
    invoice.status === "DRAFT"
      ? "DRAFT"
      : balanceAmount === 0
        ? "PAID"
        : invoice.paidAmount > 0
          ? "PARTIALLY_PAID"
          : "ISSUED";

  await db.$transaction(async (tx) => {
    for (const item of cleaned) {
      await tx.invoiceItem.update({
        where: { id: item.id },
        data: { description: item.description, quantity: item.quantity, unitPrice: item.unitPrice, lineTotal: item.lineTotal },
      });
    }
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        issueDate,
        dueDate,
        notes: (input.notes ?? "").trim().slice(0, 1000) || null,
        subtotal,
        discountAmount,
        totalAmount,
        balanceAmount,
        status,
      },
    });
  });

  revalidatePath("/invoices");
  revalidatePath(`/invoices/${invoice.id}`);
  revalidatePath("/loans");
  revalidatePath("/cashier");
  return {
    success: true,
    invoice: {
      status: deriveDisplayStatus({ status, dueDate, balanceAmount }),
      issueDate,
      dueDate,
      totalAmount,
      paidAmount: invoice.paidAmount,
      balanceAmount,
    },
  };
}
