import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

type DbClient = typeof db | Prisma.TransactionClient;

const MAX_INVOICE_NUMBER_RETRIES = 20;

/**
 * Build a daily-sequential invoice number: SI-YYYYMMDD-001 (resets at midnight).
 * Retries with increasing offsets to avoid collisions. Accepts a transaction
 * client so it can run inside the same transaction that creates the invoice.
 */
export async function buildInvoiceNumber(
  prefix: string,
  organizationId: string,
  type: "SALES" | "PURCHASE",
  client: DbClient = db
): Promise<string> {
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const dayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;

  const count = await client.invoice.count({
    where: { organizationId, type, issueDate: { gte: dayStart, lte: dayEnd } },
  });

  for (let offset = 0; offset < MAX_INVOICE_NUMBER_RETRIES; offset++) {
    const seq = String(count + 1 + offset).padStart(3, "0");
    const candidate = `${prefix}-${dateStr}-${seq}`;
    const exists = await client.invoice.findFirst({
      where: { invoiceNumber: candidate, organizationId },
      select: { id: true },
    });
    if (!exists) return candidate;
  }

  return `${prefix}-${dateStr}-${Date.now()}`;
}

/** Invoice status that matches its paid/balance amounts. */
export function invoiceStatusFor(totalAmount: number, paidAmount: number) {
  const balance = Number(Math.max(0, totalAmount - paidAmount).toFixed(2));
  if (balance === 0) return "PAID" as const;
  if (paidAmount > 0) return "PARTIALLY_PAID" as const;
  return "ISSUED" as const;
}
