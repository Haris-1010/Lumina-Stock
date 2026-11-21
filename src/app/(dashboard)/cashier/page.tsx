import { CashierClient } from "@/components/cashier/cashier-client";
import { getCashierPageDataForCurrentOrganization, getCashierSaleForEdit } from "@/lib/actions/cashier";
import { getServerLanguage } from "@/lib/i18n-server";

export default async function CashierPage({
  searchParams,
}: {
  searchParams: Promise<{ editSale?: string }>;
}) {
  const { editSale: editSaleId } = await searchParams;
  const [language, data] = await Promise.all([
    getServerLanguage(),
    getCashierPageDataForCurrentOrganization(),
  ]);
  // Opened from Invoices → Edit: load that bill into the sale screen
  const edit = editSaleId ? await getCashierSaleForEdit(editSaleId) : null;

  const title = language === "ur" ? "فروخت" : "Sales";

  return (
    <div className="space-y-2">
      <CashierClient
        title={title}
        initialProducts={data.products}
        initialSaleHistory={data.saleHistory}
        customers={data.customers}
        currencyCode={data.currencyCode}
        canCheckout={data.canCheckout}
        canEditInventory={data.canEditInventory}
        isAdmin={data.isAdmin}
        cashierName={data.cashierName}
        organizationName={data.organizationName}
        orgLogoUrl={data.orgLogoUrl}
        orgAddress={data.orgAddress}
        orgPhone={data.orgPhone}
        editSale={edit?.sale ?? null}
        editError={edit?.error ?? null}
        key={editSaleId ?? "new"}
      />
    </div>
  );
}
