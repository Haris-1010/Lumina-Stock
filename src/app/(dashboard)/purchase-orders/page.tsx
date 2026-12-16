import { PurchaseOrdersClient } from "@/components/purchase-orders/po-client";
import { getPurchaseOrders } from "@/lib/actions/purchase-orders";
import { requireOrganization } from "@/lib/auth";
import { getServerTranslator } from "@/lib/i18n-server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHelp } from "@/components/ui/page-help";
import { db } from "@/lib/db";

export default async function PurchaseOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ supplier?: string; from?: string }>;
}) {
  const { supplier: initialSupplierFilter, from } = await searchParams;
  const t = await getServerTranslator();

  let org;
  try {
    org = await requireOrganization();
  } catch {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">{t("purchaseOrders.title")}</h1>
        <EmptyState
          title={t("purchaseOrders.noOrgTitle")}
          description={t("purchaseOrders.noOrgDescription")}
          showSampleCsv
        />
      </div>
    );
  }

  const [purchaseOrders, permissionProfile, suppliers, products] = await Promise.all([
    getPurchaseOrders(org.id),
    getCurrentUserWithPermissions(),
    db.supplier.findMany({
      where: { organizationId: org.id, deletedAt: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.product.findMany({
      where: { organizationId: org.id, deletedAt: null },
      select: { id: true, sku: true, name: true, category: true, costPrice: true, currentStock: true, supplierId: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const canManagePurchaseOrders = Boolean(
    permissionProfile?.permissions.actions.purchaseOrdersManage
  );
  const canEditInventory = Boolean(permissionProfile?.permissions.actions.inventoryEdit);

  return (
    // While a purchase is being entered, its own Purchase Invoice bar replaces this heading
    <div className="space-y-6 [&:has([data-po-entry])>*]:mt-0 [&:has([data-po-entry])>div:first-child]:hidden">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">{t("purchaseOrders.title")}</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">{t("purchaseOrders.subtitle")}</p>
        </div>
        <PageHelp
          title="Purchase Orders Guide"
          purpose="A Purchase Order (PO) records the stock you bought from a supplier — what, from whom, how many and at what price. Saving it adds the stock straight away."
          sections={[
            {
              title: "How to record a purchase",
              items: [
                "Click 'Create PO' and select the supplier.",
                "Add the products, quantities and unit costs you bought.",
                "Save — stock is added immediately and the PO is marked RECEIVED.",
                "Each PO gets a 6-digit number (000001, 000002 …) shown with the supplier name.",
              ],
            },
            {
              title: "Auto-generated POs",
              items: [
                "'Auto-generate' makes DRAFT reorder lists for products at or below their reorder point.",
                "Open a draft with Edit, adjust it to what actually arrived, then 'Save & Receive Stock'.",
              ],
            },
          ]}
          aiTips={[
            "Which products need restocking this week?",
            "Who are my suppliers for electronics?",
            "Show me all pending purchase orders",
          ]}
        />
      </div>
      <PurchaseOrdersClient
        purchaseOrders={purchaseOrders}
        organizationId={org.id}
        canManagePurchaseOrders={canManagePurchaseOrders}
        suppliers={suppliers}
        products={products}
        canEditInventory={canEditInventory}
        initialSupplierFilter={initialSupplierFilter ?? "all"}
        fromSale={from === "sale"}
      />
    </div>
  );
}
