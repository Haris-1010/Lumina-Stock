import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { secureCookiesEnabled } from "@/lib/cookie-security";
import { getReturnLedger } from "@/lib/return-data";

/** Key of the hashed Profit & Loss PIN in OrganizationSetting. */
export const PIN_SETTING_KEY = "profitLossPin";
export const UNLOCK_COOKIE = "lumina-pl-unlock";
/** The page locks itself again after this long. */
export const UNLOCK_MINUTES = 30;

function secret() {
  return process.env.AUTH_SECRET || "lumina-stock-dev-secret";
}

/** The stored PIN hash, null when no PIN is set, or "missing-table" before the database update was run. */
export async function getPinHash(organizationId: string): Promise<string | null | "missing-table"> {
  try {
    const row = await db.organizationSetting.findUnique({
      where: { organizationId_key: { organizationId, key: PIN_SETTING_KEY } },
      select: { value: true },
    });
    const value = row?.value as { hash?: unknown } | null | undefined;
    return typeof value?.hash === "string" ? value.hash : null;
  } catch {
    return "missing-table";
  }
}

/** Unlock token for this store; changing the PIN makes old tokens useless. */
function sign(organizationId: string, pinHash: string, expires: number) {
  return createHmac("sha256", secret()).update(`${organizationId}:${pinHash}:${expires}`).digest("hex");
}

export async function setUnlockCookie(organizationId: string, pinHash: string) {
  const expires = Date.now() + UNLOCK_MINUTES * 60_000;
  const store = await cookies();
  store.set(UNLOCK_COOKIE, `${expires}.${sign(organizationId, pinHash, expires)}`, {
    httpOnly: true,
    secure: secureCookiesEnabled(),
    sameSite: "strict",
    maxAge: UNLOCK_MINUTES * 60,
    path: "/",
  });
}

export async function clearUnlockCookie() {
  const store = await cookies();
  store.delete(UNLOCK_COOKIE);
}

export async function isUnlocked(organizationId: string, pinHash: string): Promise<boolean> {
  const store = await cookies();
  const raw = store.get(UNLOCK_COOKIE)?.value;
  if (!raw) return false;
  const [expiresText, mac] = raw.split(".");
  const expires = Number(expiresText);
  if (!Number.isFinite(expires) || expires < Date.now() || !mac) return false;
  const expected = Buffer.from(sign(organizationId, pinHash, expires));
  const given = Buffer.from(mac);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export interface ProfitLossReport {
  from: string;
  to: string;
  bills: number;
  sales: number;
  returns: number;
  netSales: number;
  costOfGoods: number;
  grossProfit: number;
  expenses: Array<{ category: string; amount: number }>;
  expensesTotal: number;
  wages: number;
  netProfit: number;
}

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function lineCost(metadata: unknown, productCost: number | null | undefined) {
  const meta = metadata && typeof metadata === "object" ? (metadata as { costPrice?: unknown }) : {};
  return typeof meta.costPrice === "number" ? meta.costPrice : productCost ?? 0;
}

/**
 * Profit & Loss for [from, to] (whole days, shop time):
 * sales − customer returns = net sales; − cost of the goods sold = gross profit;
 * − expenses − labour wages = net profit.
 */
export async function buildProfitLoss(organizationId: string, from: Date, to: Date): Promise<ProfitLossReport> {
  const range = { gte: from, lte: to };

  const orders = await db.salesOrder.findMany({
    where: { organizationId, deletedAt: null, date: range },
    select: {
      totalAmount: true,
      items: { select: { quantity: true, metadata: true, product: { select: { costPrice: true } } } },
    },
  });
  let sales = 0;
  let costOfGoods = 0;
  for (const order of orders) {
    sales += order.totalAmount;
    for (const item of order.items) costOfGoods += item.quantity * lineCost(item.metadata, item.product?.costPrice);
  }

  // Customer returns in the period: the refund comes off sales; goods put back on the shelf come off the cost
  let returns = 0;
  const ledger = await getReturnLedger(organizationId, db, range);
  const returnedItems = new Map<string, number>();
  for (const entry of ledger) {
    const record = entry.record;
    if (!record || record.returnType !== "CUSTOMER_RETURN") continue;
    returns += record.refundAmount;
    if (record.stockDelta > 0) {
      for (const a of record.allocations) returnedItems.set(a.orderItemId, (returnedItems.get(a.orderItemId) ?? 0) + a.quantity);
    }
  }
  if (returnedItems.size > 0) {
    const items = await db.orderItem.findMany({
      where: { id: { in: Array.from(returnedItems.keys()) } },
      select: { id: true, metadata: true, product: { select: { costPrice: true } } },
    });
    for (const item of items) costOfGoods -= (returnedItems.get(item.id) ?? 0) * lineCost(item.metadata, item.product?.costPrice);
  }

  const expenseRows = await db.expenseEntry.groupBy({
    by: ["category"],
    where: { organizationId, date: range },
    _sum: { amount: true },
  });
  const expenses = expenseRows
    .map((row) => ({ category: row.category as string, amount: round(row._sum.amount ?? 0) }))
    .filter((row) => row.amount !== 0)
    .sort((a, b) => b.amount - a.amount);
  const expensesTotal = expenses.reduce((sum, row) => sum + row.amount, 0);

  const wageSum = await db.labourPayment.aggregate({
    where: { organizationId, date: range },
    _sum: { totalAmount: true },
  });
  const wages = wageSum._sum.totalAmount ?? 0;

  const netSales = sales - returns;
  const grossProfit = netSales - costOfGoods;
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    bills: orders.length,
    sales: round(sales),
    returns: round(returns),
    netSales: round(netSales),
    costOfGoods: round(costOfGoods),
    grossProfit: round(grossProfit),
    expenses,
    expensesTotal: round(expensesTotal),
    wages: round(wages),
    netProfit: round(grossProfit - expensesTotal - wages),
  };
}
