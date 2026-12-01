import { PurchaseOrdersClient } from "@/components/purchase-orders/po-client";
import { getPurchaseOrders } from "@/lib/actions/purchase-orders";
import { requireOrganization } from "@/lib/auth";
import { getServerTranslator } from "@/lib/i18n-server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHelp } from "@/components/ui/page-help";
import { db } from "@/lib/db";
import { Card, CardContent } from "@/components/ui/card";
import { ClipboardList, PackageCheck, ArrowRight } from "lucide-react";

export default async function PurchaseOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ supplier?: string }>;
}) {
  const { supplier: initialSupplierFilter } = await searchParams;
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

  return (
    <div className="space-y-6">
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
                "Each PO gets a short number (001, 002 …) shown with the supplier name.",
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
      {/* Workflow banner */}
      <Card className="border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30">
        <CardContent className="py-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
            Purchase flow
          </p>
          <div className="flex flex-wrap items-center gap-2 text-sm text-emerald-800 dark:text-emerald-300">
            <span className="flex items-center gap-1.5 rounded-md bg-emerald-100 px-2.5 py-1 font-medium dark:bg-emerald-900/50">
              <ClipboardList className="h-3.5 w-3.5" />
              Create PO
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-emerald-400" />
            <span className="flex items-center gap-1.5 rounded-md bg-emerald-100 px-2.5 py-1 font-medium dark:bg-emerald-900/50">
              <PackageCheck className="h-3.5 w-3.5" />
              Stock Updated
            </span>
          </div>
          <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">
            Saving a purchase order adds its quantities to stock straight away.
          </p>
        </CardContent>
      </Card>

      <PurchaseOrdersClient
        purchaseOrders={purchaseOrders}
        organizationId={org.id}
        canManagePurchaseOrders={canManagePurchaseOrders}
        suppliers={suppliers}
        products={products}
        initialSupplierFilter={initialSupplierFilter ?? "all"}
      />
    </div>
  );
}
