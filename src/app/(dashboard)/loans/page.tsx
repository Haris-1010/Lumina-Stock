import { LoansClient } from "@/components/loans/loans-client";
import { getCustomerLoanLedger, getLoanBookForCurrentOrganization } from "@/lib/actions/loans";
import { getServerLanguage } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export default async function LoansPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawCustomer = params.customer;
  const customerId = (Array.isArray(rawCustomer) ? rawCustomer[0] : rawCustomer) ?? null;

  // Sequential: PgBouncer connection_limit=1.
  const language = await getServerLanguage();
  const book = await getLoanBookForCurrentOrganization();
  const ledger = customerId ? await getCustomerLoanLedger(customerId) : null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
          {language === "ur" ? "ادھار کھاتہ" : "Loans (Khata)"}
        </h1>
        <p className="text-sm text-zinc-500">
          {language === "ur"
            ? "کس کسٹمر نے ادائیگی کی، کس کا بقایا ہے، کب ادا ہوا اور کب ادا کرنا ہے۔"
            : "Who has paid, who still owes, how much is left, when it was paid and when it is due."}
        </p>
      </div>
      <LoansClient key={customerId ?? "none"} book={book} ledger={ledger} selectedCustomerId={customerId} />
    </div>
  );
}
