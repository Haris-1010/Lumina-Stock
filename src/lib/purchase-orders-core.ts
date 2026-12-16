import "server-only";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { createNotificationForOrganization } from "@/lib/actions/notifications";

export type POLine = { productId: string; quantity: number; cost: number };
type Tx = Prisma.TransactionClient;

/**
 * Next PO number for the store: a 6-digit running number (000001, 000002 …).
 * Deleted POs keep their number so it is never reused.
 */
export async function nextPONumber(tx: Tx, organizationId: string): Promise<string> {
  const rows = await tx.purchaseOrder.findMany({
    where: { organizationId },
    select: { poNumber: true },
  });
  const highest = rows.reduce((max, row) => {
    const n = /^\d+$/.test(row.poNumber) ? Number.parseInt(row.poNumber, 10) : 0;
    return n > max ? n : max;
  }, 0);
  return String(highest + 1).padStart(6, "0");
}

/** Add a PO's lines to stock and log each one. */
export async function receiveIntoStock(tx: Tx, organizationId: string, poNumber: string, items: POLine[]) {
  for (const item of items) {
    await tx.product.updateMany({
      where: { id: item.productId, organizationId },
      // The purchase price becomes the product's cost price, so Sales shows the right cost and profit
      data: {
        currentStock: { increment: item.quantity },
        ...(item.cost > 0 ? { costPrice: item.cost } : {}),
      },
    });
    await tx.inventoryLog.create({
      data: {
        organizationId,
        productId: item.productId,
        changeType: "RESTOCK",
        quantity: item.quantity,
        note: `Received from PO ${poNumber}`,
      },
    });
  }
}

export function revalidateStockPages() {
  revalidatePath("/purchase-orders");
  revalidatePath("/inventory");
  revalidatePath("/cashier");
  revalidatePath("/dashboard");
  revalidatePath("/forecasts");
}

/**
 * Create a PO. A purchase the shop enters by hand is goods already in hand, so it
 * is saved as RECEIVED and its stock is added straight away (`receive: true`).
 * Auto-generated reorder lists stay DRAFT until they are confirmed.
 */
export async function createPurchaseOrderRecord(
  organizationId: string,
  supplierId: string,
  rawItems: POLine[],
  { receive }: { receive: boolean }
) {
  const items = rawItems.map((item) => ({ ...item, quantity: Math.round(item.quantity) }));
  const totalCost = items.reduce((sum, item) => sum + item.quantity * item.cost, 0);

  // Two POs created at the same moment could pick the same number; the unique
  // index rejects the second one, so try again with the next number.
  for (let attempt = 0; ; attempt++) {
    try {
      const po = await db.$transaction(async (tx) => {
        const poNumber = await nextPONumber(tx, organizationId);
        const created = await tx.purchaseOrder.create({
          data: {
            organizationId,
            supplierId,
            poNumber,
            totalCost,
            status: receive ? "RECEIVED" : "DRAFT",
            items: {
              create: items.map((item) => ({
                productId: item.productId,
                quantity: item.quantity,
                cost: item.cost,
              })),
            },
          },
          include: {
            supplier: true,
            items: {
              include: { product: { select: { name: true, sku: true } } },
            },
          },
        });
        if (receive) await receiveIntoStock(tx, organizationId, poNumber, items);
        return created;
      });

      if (receive) {
        createNotificationForOrganization({
          organizationId,
          type: "PO_RECEIVED",
          title: "Purchase Received",
          body: `PO ${po.poNumber} (${po.supplier.name}) — ${items.length} product${items.length !== 1 ? "s" : ""} restocked.`,
          link: "/purchase-orders",
        }).catch(() => {});
      }

      revalidateStockPages();
      return po;
    } catch (err) {
      const duplicate = err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
      if (!duplicate || attempt >= 4) throw err;
    }
  }
}
