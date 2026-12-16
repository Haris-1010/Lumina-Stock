"use server";

import { getReturnLedger } from "@/lib/return-data";
import { customerCode } from "@/lib/customer-code";
import { money, parseReturnNote } from "@/lib/returns-ledger";
import type { Prisma } from "@prisma/client";
import { revalidatePath, updateTag } from "next/cache";
import { db } from "@/lib/db";
import { requireActionPermission, requirePagePermission } from "@/lib/permissions";
import { checkAndCreateLowStockNotifications } from "@/lib/actions/notifications";
import { buildInvoiceNumber, highestPlainNumber, invoiceStatusFor, sixDigit } from "@/lib/invoice-number";

export type CashierSaleUnit = "UNIT" | "DOZEN" | "KG";

export interface CashierCatalogItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  currentStock: number;
  sellingPrice: number;
  costPrice: number;
}

export interface CashierCustomer {
  code: string;
  address: string | null;
  balance: number;
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  /** Default number of days before a credit (loan) bill is due */
  paymentTerms: number;
}

export interface CashierCheckoutLineInput {
  productId: string;
  quantity: number;
  unitPrice: number;
  saleUnit: CashierSaleUnit;
  /** 0–100 percentage discount applied to this line */
  discountPct?: number;
}

export interface CashierCheckoutInput {
  items: CashierCheckoutLineInput[];
  customerId?: string | null;
  /** Amount received now. Omitted = paid in full. Anything less becomes the customer's loan. */
  paidAmount?: number | null;
  /** When the unpaid remainder is due (YYYY-MM-DD). Defaults to the customer's payment terms. */
  dueDateIso?: string | null;
}

export interface CashierReceiptLine {
  productId: string;
  sku: string;
  name: string;
  quantity: number;
  saleUnit: CashierSaleUnit;
  stockUnitsDeducted: number;
  unitPrice: number;
  discountPct: number;
  discountAmount: number;
  lineTotal: number;
  remainingStock: number;
  /** Cost per stock unit at the time of sale */
  costPrice?: number;
  /** lineTotal minus cost of the stock units sold */
  profit?: number;
}

export interface CashierSaleReceipt {
  orderId: string;
  orderNumber: string;
  createdAtIso: string;
  /** Gross total before any discounts */
  subtotal: number;
  /** Total discount amount across all lines */
  discountTotal: number;
  /** Net total after discounts */
  totalAmount: number;
  returnedAmount?: number;
  netAmount?: number;
  itemCount: number;
  cashierName: string;
  customerName: string | null;
  customerId?: string | null;
  organizationName: string;
  currencyCode: string;
  items: CashierReceiptLine[];
  /** Gross profit of the bill (sale value minus cost) */
  profit?: number;
  /** Linked sales invoice, when one exists */
  invoiceId?: string | null;
  paidAmount?: number;
  balanceAmount?: number;
  dueDateIso?: string | null;
}

export interface CashierCheckoutResult {
  error?: string;
  receipt?: CashierSaleReceipt;
}

export interface GetPreviousPricesInput {
  customerId: string;
  productIds: string[];
}

export interface GetPreviousPricesResult {
  error?: string;
  prices?: Record<string, number>;
  /** ISO date of the sale each previous price came from */
  dates?: Record<string, string>;
}

function toMoney(value: number) {
  return Number(value.toFixed(2));
}

/** Next bill number: a 6-digit running number per store (000001, 000002 …). */
async function createDailyBillNumber(organizationId: string): Promise<string> {
  const recent = await db.salesOrder.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { orderNumber: true },
  });
  return sixDigit(highestPlainNumber(recent.map((r) => r.orderNumber)) + 1);
}

function normalizeSaleUnit(value: string | null | undefined): CashierSaleUnit {
  if (value === "KG") return "KG";
  if (value === "DOZEN") return "DOZEN";
  return "UNIT";
}

function saleUnitMultiplier(saleUnit: CashierSaleUnit) {
  if (saleUnit === "DOZEN") return 12;
  if (saleUnit === "KG") return 1; // 1 kg = 1 stock unit; stock is tracked in natural units
  return 1;
}

function toStockUnits(saleUnit: CashierSaleUnit, quantity: number) {
  if (saleUnit === "KG") {
    return Math.round(quantity * saleUnitMultiplier(saleUnit));
  }

  return Math.floor(quantity * saleUnitMultiplier(saleUnit));
}

function stockUnitsToEnteredQuantity(saleUnit: CashierSaleUnit, stockUnits: number) {
  const divisor = saleUnitMultiplier(saleUnit);
  if (saleUnit === "KG") {
    return Number((stockUnits / divisor).toFixed(3));
  }

  return Number((stockUnits / divisor).toFixed(0));
}

function clampDiscountPct(raw: number | undefined | null): number {
  const n = Number(raw ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

function normalizeCheckoutItems(items: CashierCheckoutLineInput[]) {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: "Add at least one item to complete checkout." } as const;
  }

  const merged = new Map<
    string,
    { quantity: number; unitPrice: number; saleUnit: CashierSaleUnit; requiredStockUnits: number; discountPct: number }
  >();

  for (const rawItem of items.slice(0, 200)) {
    const productId = String(rawItem.productId || "").trim();
    const saleUnit = normalizeSaleUnit(rawItem.saleUnit);
    const quantityInput = Number(rawItem.quantity);
    const quantity =
      saleUnit === "KG"
        ? Number(quantityInput.toFixed(3))
        : Math.floor(quantityInput);
    const unitPrice = toMoney(Number(rawItem.unitPrice));
    const discountPct = clampDiscountPct(rawItem.discountPct);

    if (!productId) {
      return { error: "One of the selected products is invalid." } as const;
    }

    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { error: "Each line must have a quantity greater than 0." } as const;
    }

    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      return { error: "Each line must have a valid sale price." } as const;
    }

    const requiredStockUnits = toStockUnits(saleUnit, quantity);
    if (!Number.isFinite(requiredStockUnits) || requiredStockUnits <= 0) {
      return { error: "One of the line quantities is too small for stock tracking." } as const;
    }

    const mergeKey = `${productId}:${saleUnit}:${unitPrice.toFixed(2)}:${discountPct.toFixed(2)}`;
    const existing = merged.get(mergeKey);
    if (existing) {
      merged.set(mergeKey, {
        quantity:
          saleUnit === "KG"
            ? Number((existing.quantity + quantity).toFixed(3))
            : existing.quantity + quantity,
        unitPrice,
        saleUnit,
        requiredStockUnits: existing.requiredStockUnits + requiredStockUnits,
        discountPct,
      });
    } else {
      merged.set(mergeKey, {
        quantity,
        unitPrice,
        saleUnit,
        requiredStockUnits,
        discountPct,
      });
    }
  }

  const normalized = Array.from(merged.entries()).map(([key, value]) => ({
    productId: key.split(":")[0],
    quantity: value.quantity,
    unitPrice: value.unitPrice,
    saleUnit: value.saleUnit,
    requiredStockUnits: value.requiredStockUnits,
    discountPct: value.discountPct,
  }));

  if (normalized.length === 0) {
    return { error: "Add at least one item to complete checkout." } as const;
  }

  return { lines: normalized } as const;
}

/** Due date for a credit bill: the requested YYYY-MM-DD, else today + payment terms. */
function resolveDueDate(requested: string | null | undefined, paymentTermsDays: number): Date {
  if (requested && /^\d{4}-\d{2}-\d{2}$/.test(requested)) {
    const parsed = new Date(`${requested}T23:59:59`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const due = new Date();
  due.setDate(due.getDate() + Math.max(0, Math.round(paymentTermsDays || 0)));
  due.setHours(23, 59, 59, 0);
  return due;
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function mapSalesOrderToReceipt(input: {
  order: {
    id: string;
    orderNumber: string;
    date: Date;
    totalAmount: number;
    customer?: { id: string; name: string } | null;
    items: Array<{
      productId: string;
      quantity: number;
      price: number;
      metadata: unknown;
      product: {
        sku: string;
        name: string;
        costPrice?: number;
      };
    }>;
    invoices?: Array<{ id: string; paidAmount: number; balanceAmount: number; dueDate: Date | null }>;
  };
  organizationName: string;
  currencyCode: string;
}): CashierSaleReceipt {
  const items: CashierReceiptLine[] = input.order.items.map((item) => {
    const metadata = asObject(item.metadata);
    const saleUnit = normalizeSaleUnit(
      typeof metadata.saleUnit === "string" ? metadata.saleUnit : null
    );
    const enteredQuantityRaw = Number(metadata.enteredQuantity);
    const enteredQuantity =
      Number.isFinite(enteredQuantityRaw) && enteredQuantityRaw > 0
        ? saleUnit === "KG"
          ? Number(enteredQuantityRaw.toFixed(3))
          : Math.floor(enteredQuantityRaw)
        : stockUnitsToEnteredQuantity(saleUnit, item.quantity);

    const discountPct = clampDiscountPct(
      typeof metadata.discountPct === "number" ? metadata.discountPct : 0
    );
    const lineGross = toMoney(enteredQuantity * item.price);
    const discountAmount = toMoney(lineGross * discountPct / 100);
    const lineTotal = toMoney(lineGross - discountAmount);
    // Cost is captured at checkout; older sales fall back to the product's current cost.
    const costPrice = toMoney(
      typeof metadata.costPrice === "number" ? metadata.costPrice : item.product.costPrice ?? 0
    );

    return {
      productId: item.productId,
      sku: item.product.sku,
      name: item.product.name,
      quantity: enteredQuantity,
      saleUnit,
      stockUnitsDeducted: item.quantity,
      unitPrice: toMoney(item.price),
      discountPct,
      discountAmount,
      lineTotal,
      remainingStock: 0,
      costPrice,
      profit: toMoney(lineTotal - costPrice * item.quantity),
    };
  });

  const firstItemMeta = asObject(input.order.items[0]?.metadata);
  const cashierName =
    typeof firstItemMeta.cashierName === "string" && firstItemMeta.cashierName.trim()
      ? firstItemMeta.cashierName.trim()
      : "—";

  const subtotal = toMoney(items.reduce((sum, l) => sum + toMoney(l.quantity * l.unitPrice), 0));
  const discountTotal = toMoney(items.reduce((sum, l) => sum + l.discountAmount, 0));
  const invoice = input.order.invoices?.[0];

  return {
    orderId: input.order.id,
    orderNumber: input.order.orderNumber,
    createdAtIso: input.order.date.toISOString(),
    subtotal,
    discountTotal,
    totalAmount: toMoney(input.order.totalAmount),
    itemCount: Number(items.reduce((count, item) => count + item.quantity, 0).toFixed(3)),
    cashierName,
    customerName: input.order.customer?.name ?? null,
    customerId: input.order.customer?.id ?? null,
    organizationName: input.organizationName,
    currencyCode: input.currencyCode,
    items,
    profit: toMoney(items.reduce((sum, l) => sum + (l.profit ?? 0), 0)),
    invoiceId: invoice?.id ?? null,
    paidAmount: invoice ? toMoney(invoice.paidAmount) : undefined,
    balanceAmount: invoice ? toMoney(invoice.balanceAmount) : undefined,
    dueDateIso: invoice?.dueDate ? invoice.dueDate.toISOString() : null,
  };
}

export async function getCashierPageDataForCurrentOrganization(mode: "pos" | "history" = "pos") {
  const profile = await requirePagePermission(mode === "history" ? "sales" : "cashier");

  // Sequential: PgBouncer connection_limit=1 — parallel queries risk pool timeout.
  const products = mode === "history" ? [] : await db.product.findMany({
    where: { organizationId: profile.user.organizationId, deletedAt: null },
    select: {
      id: true,
      sku: true,
      name: true,
      category: true,
      currentStock: true,
      sellingPrice: true,
      costPrice: true,
    },
    orderBy: { name: "asc" },
  });

  // Products bought before purchases set the cost price still have cost 0:
  // take the cost from their latest received purchase and save it on the product.
  const noCostIds = products.filter((p) => !(p.costPrice > 0)).map((p) => p.id);
  if (noCostIds.length > 0) {
    const lastBought = await db.purchaseOrderItem.findMany({
      where: {
        productId: { in: noCostIds },
        cost: { gt: 0 },
        purchaseOrder: { organizationId: profile.user.organizationId, deletedAt: null, status: "RECEIVED" },
      },
      orderBy: { purchaseOrder: { createdAt: "desc" } },
      select: { productId: true, cost: true },
    });
    const costById = new Map<string, number>();
    for (const row of lastBought) if (!costById.has(row.productId)) costById.set(row.productId, row.cost);
    for (const product of products) {
      const cost = costById.get(product.id);
      if (cost === undefined) continue;
      product.costPrice = cost;
      await db.product.updateMany({
        where: { id: product.id, organizationId: profile.user.organizationId, costPrice: { lte: 0 } },
        data: { costPrice: cost },
      });
    }
  }

  const salesOrders = mode === "pos" ? [] : await db.salesOrder.findMany({
    where: { organizationId: profile.user.organizationId, deletedAt: null },
    select: {
      id: true,
      orderNumber: true,
      date: true,
      totalAmount: true,
      customer: {
        select: { id: true, name: true },
      },
      items: {
        select: {
          productId: true,
          quantity: true,
          price: true,
          metadata: true,
          product: {
            select: {
              sku: true,
              name: true,
              costPrice: true,
            },
          },
        },
      },
      invoices: {
        where: { type: "SALES", deletedAt: null, status: { not: "CANCELLED" } },
        select: { id: true, paidAmount: true, balanceAmount: true, dueDate: true },
        orderBy: { createdAt: "asc" },
        take: 1,
      },
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });
  const customerRecords = mode === "history" ? [] : await db.customer.findMany({
    where: { organizationId: profile.user.organizationId, deletedAt: null },
    select: { id: true, name: true, phone: true, email: true, address: true, metadata: true, paymentTerms: true },
    orderBy: { name: "asc" },
  });

  const unpaidInvoices = mode === "history" ? [] : await db.invoice.findMany({
    where: { organizationId: profile.user.organizationId, deletedAt: null, type: "SALES", status: { not: "CANCELLED" }, salesOrder: { customerId: { not: null }, deletedAt: null } },
    select: { balanceAmount: true, salesOrder: { select: { customerId: true } } },
  });
  const balances = new Map<string, number>();
  for (const invoice of unpaidInvoices) {
    const id = invoice.salesOrder?.customerId;
    if (id) balances.set(id, money((balances.get(id) ?? 0) + invoice.balanceAmount));
  }
  const customers: CashierCustomer[] = customerRecords.map(c => ({ id: c.id, name: c.name, phone: c.phone, email: c.email, address: c.address, code: customerCode(c), balance: balances.get(c.id) ?? 0, paymentTerms: c.paymentTerms }));

  const ledger = mode === "pos" ? [] : await getReturnLedger(profile.user.organizationId);
  const returnedAmounts = new Map<string, number>();
  for (const log of ledger) if (log.record?.salesOrderId) returnedAmounts.set(log.record.salesOrderId, money((returnedAmounts.get(log.record.salesOrderId) ?? 0) + log.record.refundAmount));
  const saleHistory = salesOrders.map((order) =>
    mapSalesOrderToReceipt({
      order,
      organizationName: profile.user.organization.name,
      currencyCode: profile.user.organization.currencyCode,
    })
  );

  const org = profile.user.organization as {
    name: string;
    currencyCode: string;
    logoUrl?: string | null;
    address?: string | null;
    phone?: string | null;
  };

  const isAdmin = profile.user.role === "OWNER" || profile.user.role === "ADMIN";

  return {
    products,
    saleHistory: saleHistory.map(receipt => ({ ...receipt, returnedAmount: returnedAmounts.get(receipt.orderId) ?? 0, netAmount: money(receipt.totalAmount - (returnedAmounts.get(receipt.orderId) ?? 0)) })),
    customers,
    canCheckout: profile.permissions.actions.cashierCheckout,
    canEditInventory: profile.permissions.actions.inventoryEdit,
    isAdmin,
    cashierName: profile.user.name,
    organizationName: org.name,
    currencyCode: org.currencyCode,
    orgLogoUrl: org.logoUrl ?? null,
    orgAddress: org.address ?? null,
    orgPhone: org.phone ?? null,
  };
}

export async function completeCashierSaleForCurrentOrganization(
  input: CashierCheckoutInput
): Promise<CashierCheckoutResult> {
  let profile: Awaited<ReturnType<typeof requireActionPermission>>;

  try {
    profile = await requireActionPermission("cashierCheckout");
  } catch {
    return { error: "You do not have permission to complete cashier sales." };
  }

  const parsed = normalizeCheckoutItems(input.items);
  if ("error" in parsed) {
    return { error: parsed.error };
  }

  const lines = parsed.lines;

  // Validate customer belongs to this org (if provided)
  let resolvedCustomer: { id: string; name: string; paymentTerms: number } | null = null;
  if (input.customerId) {
    const found = await db.customer.findFirst({
      where: {
        id: input.customerId,
        organizationId: profile.user.organizationId,
        deletedAt: null,
      },
      select: { id: true, name: true, paymentTerms: true },
    });
    if (!found) {
      return { error: "Selected customer not found." };
    }
    resolvedCustomer = found;
  }

  let orderNumber: string;
  try {
    orderNumber = await createDailyBillNumber(profile.user.organizationId);
  } catch {
    return { error: "Unable to generate bill number. Please try again." };
  }

  try {
    const receipt = await db.$transaction(async (tx) => {
      const productIds = Array.from(new Set(lines.map((line) => line.productId)));
      const products = await tx.product.findMany({
        where: {
          organizationId: profile.user.organizationId,
          id: { in: productIds },
        },
        select: {
          id: true,
          sku: true,
          name: true,
          currentStock: true,
          costPrice: true,
        },
      }) as Array<{ id: string; sku: string; name: string; currentStock: number; costPrice: number }>;

      if (products.length !== productIds.length) {
        throw new Error("Some selected products no longer exist in your inventory.");
      }

      const productById = new Map(products.map((product) => [product.id, product]));
      const requiredStockByProductId = new Map<string, number>();

      for (const line of lines) {
        const existingRequired = requiredStockByProductId.get(line.productId) || 0;
        requiredStockByProductId.set(
          line.productId,
          existingRequired + line.requiredStockUnits
        );
      }

      // ── Stock decrement ─────────────────────────────────────────
      // A bill is never blocked by low stock: the shop has already handed
      // the goods over, so stock may go negative until the next purchase.
      for (const [productId, requiredQty] of requiredStockByProductId) {
        await tx.product.updateMany({
          where: { id: productId, organizationId: profile.user.organizationId },
          data: { currentStock: { decrement: requiredQty } },
        });
      }

      // Re-read products to get the post-decrement stock values for the receipt
      const updatedProducts = await tx.product.findMany({
        where: { id: { in: productIds }, organizationId: profile.user.organizationId },
        select: { id: true, sku: true, name: true, currentStock: true },
      }) as Array<{ id: string; sku: string; name: string; currentStock: number }>;

      const updatedById = new Map(updatedProducts.map((p) => [p.id, p]));

      let grossSubtotal = 0;
      let discountTotal = 0;
      const receiptLines: CashierReceiptLine[] = [];

      for (const line of lines) {
        const product = updatedById.get(line.productId);
        if (!product) {
          throw new Error("A selected product could not be found.");
        }

        const nextRemaining = product.currentStock;

        const discountPct = line.discountPct ?? 0;
        const lineGross = toMoney(line.quantity * line.unitPrice);
        const lineDiscountAmt = toMoney(lineGross * discountPct / 100);
        const lineTotal = toMoney(lineGross - lineDiscountAmt);

        grossSubtotal = toMoney(grossSubtotal + lineGross);
        discountTotal = toMoney(discountTotal + lineDiscountAmt);

        receiptLines.push({
          productId: product.id,
          sku: product.sku,
          name: product.name,
          quantity: line.quantity,
          saleUnit: line.saleUnit,
          stockUnitsDeducted: line.requiredStockUnits,
          unitPrice: line.unitPrice,
          discountPct,
          discountAmount: lineDiscountAmt,
          lineTotal,
          remainingStock: nextRemaining,
          costPrice: toMoney(productById.get(product.id)?.costPrice ?? 0),
          profit: toMoney(lineTotal - (productById.get(product.id)?.costPrice ?? 0) * line.requiredStockUnits),
        });
      }

      const totalAmount = toMoney(grossSubtotal - discountTotal);

      // -- Payment: anything not paid now becomes the customer's loan --
      const requestedPaid = input.paidAmount;
      const paidAmount =
        requestedPaid === null || requestedPaid === undefined || !Number.isFinite(Number(requestedPaid))
          ? totalAmount
          : toMoney(Math.min(totalAmount, Math.max(0, Number(requestedPaid))));
      const balanceAmount = toMoney(totalAmount - paidAmount);
      if (balanceAmount > 0 && !resolvedCustomer) {
        throw new Error("Select a customer to sell on credit (loan). Walk-in sales must be paid in full.");
      }
      const dueDate = balanceAmount > 0 ? resolveDueDate(input.dueDateIso, resolvedCustomer?.paymentTerms ?? 30) : null;

      const order = await tx.salesOrder.create({
        data: {
          organizationId: profile.user.organizationId,
          orderNumber,
          date: new Date(),
          totalAmount,
          customerId: resolvedCustomer?.id ?? null,
        },
      });

      await tx.orderItem.createMany({
        data: receiptLines.map((line, index) => ({
          salesOrderId: order.id,
          productId: line.productId,
          quantity: line.stockUnitsDeducted,
          price: line.unitPrice,
          metadata: {
            saleUnit: line.saleUnit,
            enteredQuantity: line.quantity,
            stockUnitsDeducted: line.stockUnitsDeducted,
            discountPct: line.discountPct,
            costPrice: line.costPrice ?? 0,
            ...(index === 0 ? { cashierName: profile.user.name } : {}),
          } as object,
        })),
      });

      for (const line of receiptLines) {
        // Stock already decremented atomically above — only create the log entry
        await tx.inventoryLog.create({
          data: {
            organizationId: profile.user.organizationId,
            productId: line.productId,
            changeType: "SALE",
            quantity: line.stockUnitsDeducted,
            note: `Cashier checkout ${orderNumber} (${line.quantity} ${line.saleUnit})${line.discountPct > 0 ? ` [${line.discountPct}% disc]` : ""}`,
          },
        });
      }

      // Every bill gets a sales invoice, so paid amounts and loans are tracked per bill.
      const currency = profile.user.organization.currencyCode;
      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber: await buildInvoiceNumber("SI", profile.user.organizationId, "SALES", tx, orderNumber),
          type: "SALES",
          status: invoiceStatusFor(totalAmount, paidAmount),
          issueDate: order.date,
          dueDate: dueDate ?? order.date,
          subtotal: grossSubtotal,
          discountAmount: discountTotal,
          totalAmount,
          paidAmount,
          balanceAmount,
          currency,
          notes: `Cashier bill ${orderNumber}`,
          organizationId: profile.user.organizationId,
          salesOrderId: order.id,
          createdByUserId: profile.user.id,
          items: {
            create: receiptLines.map((line) => ({
              description: line.name,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              lineTotal: line.lineTotal,
              productId: line.productId,
            })),
          },
        },
        select: { id: true, invoiceNumber: true },
      });

      if (paidAmount > 0) {
        const payment = await tx.invoicePayment.create({
          data: {
            invoiceId: invoice.id,
            organizationId: profile.user.organizationId,
            amount: paidAmount,
            currency,
            method: "CASH",
            gateway: "MANUAL",
            status: "COMPLETED",
            paidAt: order.date,
            createdByUserId: profile.user.id,
            metadata: { source: "CASHIER_CHECKOUT" },
          },
          select: { id: true },
        });
        await tx.accountTransaction.create({
          data: {
            organizationId: profile.user.organizationId,
            invoiceId: invoice.id,
            invoicePaymentId: payment.id,
            source: "INVOICE_PAYMENT",
            direction: "INCOMING",
            gateway: "MANUAL",
            method: "CASH",
            status: "COMPLETED",
            amount: paidAmount,
            currency,
            description: `Payment at counter for ${orderNumber} (${invoice.invoiceNumber})`,
            occurredAt: order.date,
          },
        });
      }

      return {
        orderId: order.id,
        orderNumber,
        createdAtIso: order.date.toISOString(),
        subtotal: grossSubtotal,
        discountTotal,
        totalAmount,
        itemCount: Number(
          receiptLines.reduce((count, line) => count + line.quantity, 0).toFixed(3)
        ),
        cashierName: profile.user.name,
        customerName: resolvedCustomer?.name ?? null,
        customerId: resolvedCustomer?.id ?? null,
        organizationName: profile.user.organization.name,
        currencyCode: profile.user.organization.currencyCode,
        items: receiptLines,
        profit: toMoney(receiptLines.reduce((sum, line) => sum + (line.profit ?? 0), 0)),
        invoiceId: invoice.id,
        paidAmount,
        balanceAmount,
        dueDateIso: dueDate ? dueDate.toISOString() : null,
      } satisfies CashierSaleReceipt;
    }, { maxWait: 10_000, timeout: 30_000 });

    for (const tag of ["inventory", "dashboard", "analytics"]) updateTag(tag);
    const pathsToRefresh = [
      "/invoices",
      "/loans",
      "/customers",
      "/returns",
      "/sales",
      "/dashboard",
      "/cashier",
      "/inventory",
      "/analytics",
      "/forecasts",
      "/search",
    ];

    for (const path of pathsToRefresh) {
      revalidatePath(path);
    }

    // Fire-and-forget low stock notification check
    checkAndCreateLowStockNotifications(profile.user.organizationId).catch(() => {});

    return { receipt };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "Unable to complete checkout. Please try again.",
    };
  }
}

/**
 * Retrieve the latest selling price for each product in a customer's transaction history.
 * Returns a Record<productId, lastSoldPrice> for products that have been previously
 * sold to this customer. Products with no history are omitted from the record.
 *
 * Sequential queries match the PgBouncer connection_limit=1 constraint used throughout
 * the cashier module.
 */
export async function getPreviousPricesForCustomer(
  input: GetPreviousPricesInput
): Promise<GetPreviousPricesResult> {
  let profile: Awaited<ReturnType<typeof requirePagePermission>>;

  try {
    profile = await requirePagePermission("cashier");
  } catch {
    return { error: "You do not have permission to view previous prices." };
  }

  const customerId = String(input.customerId || "").trim();
  if (!customerId) {
    return { prices: {} };
  }

  const productIds = Array.isArray(input.productIds)
    ? input.productIds.map((id) => String(id || "").trim()).filter(Boolean).slice(0, 50)
    : [];

  if (productIds.length === 0) {
    return { prices: {} };
  }

  // Sequential: PgBouncer connection_limit=1 — parallel queries risk pool timeout.
  const prices: Record<string, number> = {};
  const dates: Record<string, string> = {};

  for (const productId of productIds) {
    const lastItem = await db.orderItem.findFirst({
      where: {
        productId,
        salesOrder: {
          // "walk-in": the last price on a bill that had no customer
          customerId: customerId === "walk-in" ? null : customerId,
          organizationId: profile.user.organizationId,
          deletedAt: null,
        },
      },
      orderBy: { salesOrder: { date: "desc" } },
      select: { price: true, salesOrder: { select: { date: true } } },
    });

    if (lastItem) {
      prices[productId] = toMoney(lastItem.price);
      dates[productId] = lastItem.salesOrder.date.toISOString();
    }
  }

  return { prices, dates };
}

/**
 * Update a product's cost (purchase) price straight from the sales screen,
 * so the shop doesn't have to leave a bill to fix it in Inventory.
 */
export async function updateProductCostPriceFromCashier(
  productId: string,
  costPrice: number
): Promise<{ error?: string; costPrice?: number }> {
  let profile: Awaited<ReturnType<typeof requireActionPermission>>;
  try {
    profile = await requireActionPermission("inventoryEdit");
  } catch {
    return { error: "You do not have permission to change cost prices." };
  }

  const value = toMoney(Number(costPrice));
  if (!Number.isFinite(value) || value < 0) {
    return { error: "Cost price must be zero or more." };
  }

  const updated = await db.product.updateMany({
    where: { id: String(productId || ""), organizationId: profile.user.organizationId, deletedAt: null },
    data: { costPrice: value },
  });
  if (updated.count === 0) return { error: "Product not found." };

  updateTag("inventory");
  revalidatePath("/inventory");
  return { costPrice: value };
}

// ─── Edit a saved bill on the sale screen ────────────────────────────────────

export interface CashierSaleForEdit {
  orderId: string;
  orderNumber: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  customerId: string | null;
  totalAmount: number;
  paidAmount: number;
  dueDateIso: string | null;
  lines: Array<{
    productId: string;
    sku: string;
    name: string;
    quantity: number;
    saleUnit: CashierSaleUnit;
    unitPrice: number;
    discountPct: number;
    costPrice: number;
    /** Stock units this bill already took — they count as available while editing */
    stockUnitsInBill: number;
  }>;
}

async function findLinkedReturn(
  client: Prisma.TransactionClient,
  organizationId: string,
  orderId: string,
  productIds: string[]
) {
  if (productIds.length === 0) return false;
  const logs = await client.inventoryLog.findMany({
    where: { organizationId, changeType: "RETURN", productId: { in: productIds } },
    select: { note: true },
  });
  return logs.some((log) => parseReturnNote(log.note)?.salesOrderId === orderId);
}

/** Load a saved bill so it can be opened on the sale screen and changed. */
export async function getCashierSaleForEdit(
  orderId: string
): Promise<{ error?: string; sale?: CashierSaleForEdit }> {
  let profile: Awaited<ReturnType<typeof requireActionPermission>>;
  try {
    profile = await requireActionPermission("invoicesManage");
  } catch {
    return { error: "You do not have permission to edit invoices." };
  }
  const organizationId = profile.user.organizationId;

  const order = await db.salesOrder.findFirst({
    where: { id: String(orderId || ""), organizationId, deletedAt: null },
    select: {
      id: true,
      orderNumber: true,
      totalAmount: true,
      customerId: true,
      items: {
        select: {
          productId: true,
          quantity: true,
          price: true,
          metadata: true,
          product: { select: { sku: true, name: true, costPrice: true } },
        },
      },
      invoices: {
        where: { type: "SALES", deletedAt: null, status: { not: "CANCELLED" } },
        select: { id: true, invoiceNumber: true, paidAmount: true, dueDate: true },
        orderBy: { createdAt: "asc" },
        take: 1,
      },
    },
  });
  if (!order) return { error: "This bill was not found. It may have been deleted." };

  if (await findLinkedReturn(db, organizationId, order.id, order.items.map((i) => i.productId))) {
    return { error: `Bill ${order.orderNumber} has items returned against it, so it cannot be edited. Use Returns instead.` };
  }

  const invoice = order.invoices[0] ?? null;
  return {
    sale: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      invoiceId: invoice?.id ?? null,
      invoiceNumber: invoice?.invoiceNumber ?? null,
      customerId: order.customerId,
      totalAmount: toMoney(order.totalAmount),
      paidAmount: toMoney(invoice?.paidAmount ?? order.totalAmount),
      dueDateIso: invoice?.dueDate ? invoice.dueDate.toISOString() : null,
      lines: order.items.map((item) => {
        const metadata = asObject(item.metadata);
        const saleUnit = normalizeSaleUnit(typeof metadata.saleUnit === "string" ? metadata.saleUnit : null);
        const entered = Number(metadata.enteredQuantity);
        const quantity =
          Number.isFinite(entered) && entered > 0
            ? saleUnit === "KG" ? Number(entered.toFixed(3)) : Math.floor(entered)
            : stockUnitsToEnteredQuantity(saleUnit, item.quantity);
        return {
          productId: item.productId,
          sku: item.product.sku,
          name: item.product.name,
          quantity,
          saleUnit,
          unitPrice: toMoney(item.price),
          discountPct: clampDiscountPct(typeof metadata.discountPct === "number" ? metadata.discountPct : 0),
          costPrice: toMoney(item.product.costPrice ?? 0),
          stockUnitsInBill: item.quantity,
        };
      }),
    },
  };
}

/**
 * Save changes to a bill opened from Invoices → Edit.
 * Items can be added, removed or changed: stock is put back for what was taken out
 * and taken for what was added. The bill keeps its number and its sales invoice;
 * the invoice lines and totals are rebuilt. Money: extra paid now is recorded as a
 * payment, and money given back (total went below what was paid) is recorded as a refund.
 */
export async function updateCashierSaleForCurrentOrganization(
  orderId: string,
  input: CashierCheckoutInput
): Promise<CashierCheckoutResult> {
  let profile: Awaited<ReturnType<typeof requireActionPermission>>;
  try {
    profile = await requireActionPermission("invoicesManage");
  } catch {
    return { error: "You do not have permission to edit invoices." };
  }
  const organizationId = profile.user.organizationId;

  const parsed = normalizeCheckoutItems(input.items);
  if ("error" in parsed) return { error: parsed.error };
  const lines = parsed.lines;

  let resolvedCustomer: { id: string; name: string; paymentTerms: number } | null = null;
  if (input.customerId) {
    resolvedCustomer = await db.customer.findFirst({
      where: { id: input.customerId, organizationId, deletedAt: null },
      select: { id: true, name: true, paymentTerms: true },
    });
    if (!resolvedCustomer) return { error: "Selected customer not found." };
  }

  try {
    const receipt = await db.$transaction(async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: String(orderId || ""), organizationId, deletedAt: null },
        select: {
          id: true,
          orderNumber: true,
          date: true,
          items: { select: { productId: true, quantity: true, metadata: true } },
          invoices: {
            where: { type: "SALES", deletedAt: null, status: { not: "CANCELLED" } },
            select: { id: true, invoiceNumber: true, paidAmount: true, taxAmount: true, status: true },
            orderBy: { createdAt: "asc" },
            take: 1,
          },
        },
      });
      if (!order) throw new Error("This bill was not found. It may have been deleted.");

      const oldUnits = new Map<string, number>();
      for (const item of order.items) oldUnits.set(item.productId, (oldUnits.get(item.productId) ?? 0) + item.quantity);
      const newUnits = new Map<string, number>();
      for (const line of lines) newUnits.set(line.productId, (newUnits.get(line.productId) ?? 0) + line.requiredStockUnits);

      const allProductIds = Array.from(new Set([...oldUnits.keys(), ...newUnits.keys()]));
      if (await findLinkedReturn(tx, organizationId, order.id, allProductIds)) {
        throw new Error(`Bill ${order.orderNumber} has items returned against it, so it cannot be edited. Use Returns instead.`);
      }

      const products = await tx.product.findMany({
        where: { organizationId, id: { in: Array.from(newUnits.keys()) } },
        select: { id: true, sku: true, name: true, costPrice: true },
      });
      if (products.length !== newUnits.size) throw new Error("Some selected products no longer exist in your inventory.");
      const productById = new Map(products.map((p) => [p.id, p]));

      // ── Stock: only the difference moves ──────────────────────────────
      for (const productId of allProductIds) {
        const delta = (newUnits.get(productId) ?? 0) - (oldUnits.get(productId) ?? 0);
        if (delta > 0) {
          // Low stock never blocks an edit; stock may go negative.
          await tx.product.updateMany({
            where: { id: productId, organizationId },
            data: { currentStock: { decrement: delta } },
          });
          await tx.inventoryLog.create({
            data: { organizationId, productId, changeType: "SALE", quantity: delta, note: `Bill ${order.orderNumber} edited — ${delta} more sold` },
          });
        } else if (delta < 0) {
          await tx.product.updateMany({
            where: { id: productId, organizationId },
            data: { currentStock: { increment: -delta } },
          });
          await tx.inventoryLog.create({
            data: { organizationId, productId, changeType: "MANUAL", quantity: -delta, note: `Stock restored — bill ${order.orderNumber} edited` },
          });
        }
      }

      const updatedProducts = await tx.product.findMany({
        where: { organizationId, id: { in: Array.from(newUnits.keys()) } },
        select: { id: true, currentStock: true },
      });
      const stockById = new Map(updatedProducts.map((p) => [p.id, p.currentStock]));

      // Keep each line's original cost when the product was already on the bill
      const oldCostByProduct = new Map<string, number>();
      for (const item of order.items) {
        const meta = asObject(item.metadata);
        if (typeof meta.costPrice === "number") oldCostByProduct.set(item.productId, meta.costPrice);
      }
      const firstMeta = asObject(order.items[0]?.metadata);
      const cashierName = typeof firstMeta.cashierName === "string" && firstMeta.cashierName.trim() ? firstMeta.cashierName.trim() : profile.user.name;

      let grossSubtotal = 0;
      let discountTotal = 0;
      const receiptLines: CashierReceiptLine[] = lines.map((line) => {
        const product = productById.get(line.productId)!;
        const lineGross = toMoney(line.quantity * line.unitPrice);
        const lineDiscountAmt = toMoney(lineGross * (line.discountPct ?? 0) / 100);
        const lineTotal = toMoney(lineGross - lineDiscountAmt);
        grossSubtotal = toMoney(grossSubtotal + lineGross);
        discountTotal = toMoney(discountTotal + lineDiscountAmt);
        const costPrice = toMoney(oldCostByProduct.get(product.id) ?? product.costPrice ?? 0);
        return {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          quantity: line.quantity,
          saleUnit: line.saleUnit,
          stockUnitsDeducted: line.requiredStockUnits,
          unitPrice: line.unitPrice,
          discountPct: line.discountPct ?? 0,
          discountAmount: lineDiscountAmt,
          lineTotal,
          remainingStock: stockById.get(product.id) ?? 0,
          costPrice,
          profit: toMoney(lineTotal - costPrice * line.requiredStockUnits),
        };
      });

      const totalAmount = toMoney(grossSubtotal - discountTotal);
      const existingInvoice = order.invoices[0] ?? null;
      const alreadyPaid = toMoney(existingInvoice?.paidAmount ?? 0);

      const requestedPaid = input.paidAmount;
      const paidAmount =
        requestedPaid === null || requestedPaid === undefined || !Number.isFinite(Number(requestedPaid))
          ? totalAmount
          : toMoney(Math.min(totalAmount, Math.max(0, Number(requestedPaid))));
      const balanceAmount = toMoney(totalAmount - paidAmount);
      if (balanceAmount > 0 && !resolvedCustomer) {
        throw new Error("Select a customer to leave part of this bill on credit (loan). Walk-in bills must be paid in full.");
      }
      const dueDate = balanceAmount > 0 ? resolveDueDate(input.dueDateIso, resolvedCustomer?.paymentTerms ?? 30) : null;

      await tx.salesOrder.update({
        where: { id: order.id },
        data: { totalAmount, customerId: resolvedCustomer?.id ?? null },
      });
      await tx.orderItem.deleteMany({ where: { salesOrderId: order.id } });
      await tx.orderItem.createMany({
        data: receiptLines.map((line, index) => ({
          salesOrderId: order.id,
          productId: line.productId,
          quantity: line.stockUnitsDeducted,
          price: line.unitPrice,
          metadata: {
            saleUnit: line.saleUnit,
            enteredQuantity: line.quantity,
            stockUnitsDeducted: line.stockUnitsDeducted,
            discountPct: line.discountPct,
            costPrice: line.costPrice ?? 0,
            ...(index === 0 ? { cashierName, editedBy: profile.user.name, editedAtIso: new Date().toISOString() } : {}),
          } as object,
        })),
      });

      const currency = profile.user.organization.currencyCode;
      const invoiceItems = receiptLines.map((line) => ({
        description: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
        productId: line.productId,
      }));

      let invoiceId: string;
      let invoiceNumber: string;
      if (existingInvoice) {
        invoiceId = existingInvoice.id;
        invoiceNumber = existingInvoice.invoiceNumber;
        await tx.invoiceItem.deleteMany({ where: { invoiceId } });
        await tx.invoice.update({
          where: { id: invoiceId },
          data: {
            subtotal: grossSubtotal,
            discountAmount: discountTotal,
            taxAmount: 0,
            totalAmount,
            paidAmount,
            balanceAmount,
            status: invoiceStatusFor(totalAmount, paidAmount),
            dueDate: dueDate ?? order.date,
            items: { create: invoiceItems },
          },
        });
      } else {
        const created = await tx.invoice.create({
          data: {
            invoiceNumber: await buildInvoiceNumber("SI", organizationId, "SALES", tx, order.orderNumber),
            type: "SALES",
            status: invoiceStatusFor(totalAmount, paidAmount),
            issueDate: order.date,
            dueDate: dueDate ?? order.date,
            subtotal: grossSubtotal,
            discountAmount: discountTotal,
            totalAmount,
            paidAmount,
            balanceAmount,
            currency,
            notes: `Cashier bill ${order.orderNumber}`,
            organizationId,
            salesOrderId: order.id,
            createdByUserId: profile.user.id,
            items: { create: invoiceItems },
          },
          select: { id: true, invoiceNumber: true },
        });
        invoiceId = created.id;
        invoiceNumber = created.invoiceNumber;
      }

      // ── Money difference ─────────────────────────────────────────────
      const moneyDelta = toMoney(paidAmount - alreadyPaid);
      if (moneyDelta > 0) {
        const payment = await tx.invoicePayment.create({
          data: {
            invoiceId, organizationId, amount: moneyDelta, currency, method: "CASH", gateway: "MANUAL",
            status: "COMPLETED", paidAt: new Date(), createdByUserId: profile.user.id,
            metadata: { source: "CASHIER_BILL_EDIT" },
          },
          select: { id: true },
        });
        await tx.accountTransaction.create({
          data: {
            organizationId, invoiceId, invoicePaymentId: payment.id, source: "INVOICE_PAYMENT", direction: "INCOMING",
            gateway: "MANUAL", method: "CASH", status: "COMPLETED", amount: moneyDelta, currency,
            description: `Extra payment after editing ${order.orderNumber} (${invoiceNumber})`, occurredAt: new Date(),
          },
        });
      } else if (moneyDelta < 0) {
        await tx.accountTransaction.create({
          data: {
            organizationId, invoiceId, source: "MANUAL_ENTRY", direction: "OUTGOING",
            gateway: "MANUAL", method: "CASH", status: "COMPLETED", amount: -moneyDelta, currency,
            description: `Refund to customer after editing ${order.orderNumber} (${invoiceNumber})`, occurredAt: new Date(),
          },
        });
      }

      return {
        orderId: order.id,
        orderNumber: order.orderNumber,
        createdAtIso: order.date.toISOString(),
        subtotal: grossSubtotal,
        discountTotal,
        totalAmount,
        itemCount: Number(receiptLines.reduce((count, line) => count + line.quantity, 0).toFixed(3)),
        cashierName,
        customerName: resolvedCustomer?.name ?? null,
        customerId: resolvedCustomer?.id ?? null,
        organizationName: profile.user.organization.name,
        currencyCode: currency,
        items: receiptLines,
        profit: toMoney(receiptLines.reduce((sum, line) => sum + (line.profit ?? 0), 0)),
        invoiceId,
        paidAmount,
        balanceAmount,
        dueDateIso: dueDate ? dueDate.toISOString() : null,
      } satisfies CashierSaleReceipt;
    }, { maxWait: 10_000, timeout: 30_000 });

    for (const tag of ["inventory", "dashboard", "analytics"]) updateTag(tag);
    for (const path of ["/invoices", `/invoices/${receipt.invoiceId}`, "/loans", "/customers", "/sales", "/dashboard", "/cashier", "/inventory", "/analytics", "/accounts"]) {
      revalidatePath(path);
    }
    checkAndCreateLowStockNotifications(organizationId).catch(() => {});
    return { receipt };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save the changes. Please try again." };
  }
}
