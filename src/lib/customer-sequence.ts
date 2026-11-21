import { db } from "@/lib/db";

/**
 * Next short customer code for an organization: C-001, C-002, C-003 …
 * Counts existing codes (any trailing digits) so custom codes like "VIP-12"
 * keep the sequence moving past them.
 */
export async function nextCustomerCode(organizationId: string): Promise<string> {
  const customers = await db.customer.findMany({
    where: { organizationId },
    select: { metadata: true },
  });

  let max = 0;
  for (const customer of customers) {
    const code = (customer.metadata as Record<string, unknown> | null)?.code;
    if (typeof code !== "string") continue;
    const match = /(\d+)\s*$/.exec(code.trim());
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }

  return `C-${String(max + 1).padStart(3, "0")}`;
}
