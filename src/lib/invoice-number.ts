import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

type DbClient = typeof db | Prisma.TransactionClient;

const MAX_INVOICE_NUMBER_RETRIES = 20;

/** Highest plain-digit number in a list ("000123" → 123). Older numbers like SI-20261211-001 count as 0. */
export function highestPlainNumber(values: Array<string | null | undefined>): number {
  return values.reduce<number>((max, value) => {
    const n = value && /^\d+$/.test(value) ? Number.parseInt(value, 10) : 0;
    return n > max ? n : max;
  }, 0);
}

/** A running number written with 6 digits: 1 → "000001". */
export function sixDigit(n: number): string {
  return String(n).padStart(6, "0");
}

/**
 * Invoice number: a 6-digit running number per store (000001, 000002 …), shared by sales and
 * purchase invoices because the number must be unique across both. `preferred` (e.g. the
 * bill's own number) is used when it is still free, so a bill and its invoice show the same code.
 * `prefix` and `type` are kept for callers; they no longer appear in the number.
 */
export async function buildInvoiceNumber(
  _prefix: string,
  organizationId: string,
  _type: "SALES" | "PURCHASE",
  client: DbClient = db,
  preferred?: string
): Promise<string> {
  if (preferred) {
    const taken = await client.invoice.findFirst({
      where: { invoiceNumber: preferred, organizationId },
      select: { id: true },
    });
    if (!taken) return preferred;
  }

  const recent = await client.invoice.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { invoiceNumber: true },
  });
  const start = highestPlainNumber(recent.map((r) => r.invoiceNumber)) + 1;

  for (let offset = 0; offset < MAX_INVOICE_NUMBER_RETRIES; offset++) {
    const candidate = sixDigit(start + offset);
    const exists = await client.invoice.findFirst({
      where: { invoiceNumber: candidate, organizationId },
      select: { id: true },
    });
    if (!exists) return candidate;
  }

  return sixDigit(start + MAX_INVOICE_NUMBER_RETRIES + Math.floor(Math.random() * 1000));
}

/** Invoice status that matches its paid/balance amounts. */
export function invoiceStatusFor(totalAmount: number, paidAmount: number) {
  const balance = Number(Math.max(0, totalAmount - paidAmount).toFixed(2));
  if (balance === 0) return "PAID" as const;
  if (paidAmount > 0) return "PARTIALLY_PAID" as const;
  return "ISSUED" as const;
}
