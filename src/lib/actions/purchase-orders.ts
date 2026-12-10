"use server";

import { db } from "@/lib/db";
import { getCurrentUserWithPermissions, requireActionPermission } from "@/lib/permissions";
import { revalidatePath } from "next/cache";
import { createPurchaseOrderRecord, receiveIntoStock, revalidateStockPages, type POLine } from "@/lib/purchase-orders-core";

async function autoGeneratePOsInternal(organizationId: string) {
  const products = await db.product.findMany({
    where: {
      organizationId,
      deletedAt: null,
      supplierId: { not: null },
      supplier: { deletedAt: null },
    },
  });

  const needsReorder = products.filter((p) => p.currentStock <= p.reorderPoint);

  const supplierGroups = new Map<string, typeof needsReorder>();
  for (const product of needsReorder) {
    if (!product.supplierId) continue;
    const group = supplierGroups.get(product.supplierId) || [];
    group.push(product);
    supplierGroups.set(product.supplierId, group);
  }

  const createdPOs: unknown[] = [];
  for (const [supplierId, prods] of supplierGroups) {
    const items = prods.map((p) => ({
      productId: p.id,
      quantity: Math.max(p.reorderPoint * 2 - p.currentStock, 1),
      cost: p.costPrice,
    }));

    const po = await createPurchaseOrderRecord(organizationId, supplierId, items, { receive: false });
    createdPOs.push(po);
  }

  return createdPOs;
}

export async function getPurchaseOrders(organizationId: string) {
  const profile = await getCurrentUserWithPermissions();
  if (!profile) {
    throw new Error("Not authenticated.");
  }

  if (!profile.permissions.pages.purchaseOrders) {
    throw new Error("You do not have permission to access purchase orders.");
  }

  if (profile.user.organizationId !== organizationId) {
    throw new Error("You can only access purchase orders in your own organization.");
  }

  return db.purchaseOrder.findMany({
    where: { organizationId, deletedAt: null },
    include: {
      supplier: { select: { name: true } },
      items: {
        include: { product: { select: { name: true, sku: true } } },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

/** Name of the supplier used when a purchase is saved without one (like the walk-in customer on Sales) */
const WALK_IN_SUPPLIER_NAME = "Walk-in Supplier";

/** No supplier chosen: use this shop's walk-in supplier, made the first time it is needed. */
async function walkInSupplierId(organizationId: string) {
  const existing = await db.supplier.findFirst({
    where: { organizationId, name: WALK_IN_SUPPLIER_NAME, deletedAt: null },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await db.supplier.create({
    data: { organizationId, name: WALK_IN_SUPPLIER_NAME },
    select: { id: true },
  });
  return created.id;
}

/** Check the supplier and products belong to the store and drop empty lines. No supplier = walk-in supplier. */
async function validatePOInput(organizationId: string, requestedSupplierId: string, items: POLine[]) {
  const lines = items
    .filter((item) => item.productId && Number.isFinite(item.quantity) && item.quantity > 0 && Number.isFinite(item.cost) && item.cost >= 0)
    .map((item) => ({ ...item, quantity: Math.round(item.quantity) }))
    .filter((item) => item.quantity > 0);
  if (lines.length === 0) return { error: "Add at least one line item with a product and quantity." } as const;
  const supplierId = requestedSupplierId || (await walkInSupplierId(organizationId));

  const [supplier, productCount] = await Promise.all([
    db.supplier.findFirst({ where: { id: supplierId, organizationId, deletedAt: null }, select: { id: true } }),
    db.product.count({
      where: { id: { in: [...new Set(lines.map((l) => l.productId))] }, organizationId, deletedAt: null },
    }),
  ]);
  if (!supplier) return { error: "Supplier not found." } as const;
  if (productCount !== new Set(lines.map((l) => l.productId)).size) return { error: "One or more products were not found." } as const;
  return { lines, supplierId } as const;
}

/** Record a purchase: saved as RECEIVED and its stock is added straight away. */
export async function generatePurchaseOrder(
  organizationId: string,
  supplierId: string,
  items: POLine[]
) {
  const profile = await requireActionPermission("purchaseOrdersManage");
  if (profile.user.organizationId !== organizationId) {
    throw new Error("You can only create purchase orders in your own organization.");
  }

  const checked = await validatePOInput(organizationId, supplierId, items);
  if ("error" in checked) throw new Error(checked.error);

  return createPurchaseOrderRecord(organizationId, checked.supplierId, checked.lines, { receive: true });
}

export async function autoGeneratePOs(organizationId: string) {
  const profile = await requireActionPermission("purchaseOrdersManage");
  if (profile.user.organizationId !== organizationId) {
    throw new Error("You can only manage purchase orders in your own organization.");
  }

  return autoGeneratePOsInternal(organizationId);
}

export async function autoGeneratePOsForApi(organizationId: string) {
  return autoGeneratePOsInternal(organizationId);
}

/**
 * Change the supplier and lines of a PO that has not been received yet (an
 * auto-generated reorder list). Saving it confirms the purchase: the PO becomes
 * RECEIVED and its stock is added.
 */
export async function updatePurchaseOrderForCurrentOrganization(
  poId: string,
  supplierId: string,
  items: POLine[]
) {
  const profile = await requireActionPermission("purchaseOrdersManage");
  const organizationId = profile.user.organizationId;

  const po = await db.purchaseOrder.findFirst({
    where: { id: poId, organizationId, deletedAt: null },
    select: { id: true, status: true, poNumber: true },
  });
  if (!po) return { error: "Purchase order not found." };
  if (po.status === "RECEIVED") {
    return { error: "Received purchase orders cannot be edited — they have already updated stock." };
  }

  const checked = await validatePOInput(organizationId, supplierId, items);
  if ("error" in checked) return { error: checked.error };
  const lines = checked.lines;
  const resolvedSupplierId = checked.supplierId;
  const totalCost = lines.reduce((sum, item) => sum + item.quantity * item.cost, 0);

  try {
    await db.$transaction(async (tx) => {
      // Only a PO that is still not received may change (guards against a double save)
      const locked = await tx.purchaseOrder.updateMany({
        where: { id: poId, organizationId, deletedAt: null, status: { not: "RECEIVED" } },
        data: { supplierId: resolvedSupplierId, totalCost, status: "RECEIVED" },
      });
      if (locked.count === 0) throw new Error("This purchase order was already received.");

      await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: poId } });
      await tx.purchaseOrderItem.createMany({
        data: lines.map((item) => ({
          purchaseOrderId: poId,
          productId: item.productId,
          quantity: item.quantity,
          cost: item.cost,
        })),
      });
      await receiveIntoStock(tx, organizationId, po.poNumber, lines);
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to update purchase order." };
  }

  const updated = await db.purchaseOrder.findFirst({
    where: { id: poId },
    include: {
      supplier: { select: { name: true } },
      items: { include: { product: { select: { name: true, sku: true } } } },
    },
  });

  revalidateStockPages();
  return { success: true, purchaseOrder: updated };
}

export async function deletePurchaseOrderForCurrentOrganization(poId: string) {
  const profile = await requireActionPermission("purchaseOrdersManage");

  const po = await db.purchaseOrder.findFirst({
    where: { id: poId, organizationId: profile.user.organizationId, deletedAt: null },
    select: { id: true, status: true },
  });

  if (!po) return { error: "Purchase order not found." };
  if (po.status === "RECEIVED") {
    return { error: "Received purchase orders cannot be deleted — they have updated stock." };
  }

  await db.purchaseOrder.update({
    where: { id: poId },
    data: { deletedAt: new Date() },
  });

  revalidatePath("/purchase-orders");
  revalidatePath("/recycle-bin");
  return { success: true };
}
