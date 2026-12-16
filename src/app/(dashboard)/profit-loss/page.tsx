import { redirect } from "next/navigation";
import { requireOrganization } from "@/lib/auth";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { buildProfitLoss, getPinHash, isUnlocked } from "@/lib/profit-loss";
import { PinGate, ProfitLossReportView } from "@/components/profit-loss/profit-loss-client";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function dayInput(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Profit & Loss, behind its own PIN. */
export default async function ProfitLossPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  let org;
  try {
    org = await requireOrganization();
  } catch {
    redirect("/sign-in");
  }
  const profile = await getCurrentUserWithPermissions();
  const canSetPin = profile?.user.role === "OWNER" || profile?.user.role === "ADMIN";
  const hash = await getPinHash(org.id);

  const heading = (
    <div>
      <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Profit &amp; Loss</h1>
      <p className="text-sm text-zinc-500 dark:text-zinc-400">Sales, cost of goods, expenses and wages — what the shop really earned.</p>
    </div>
  );

  if (hash === "missing-table") {
    return (
      <div className="space-y-6">
        {heading}
        <p className="max-w-xl rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          This page needs a small database update before it can be used. Run the file
          <code className="mx-1 rounded bg-white/70 px-1 dark:bg-black/30">prisma/migrations/20261216000000_organization_settings/migration.sql</code>
          in Supabase → SQL Editor, then open this page again.
        </p>
      </div>
    );
  }

  if (!hash || !(await isUnlocked(org.id, hash))) {
    return (
      <div className="space-y-6">
        {heading}
        <PinGate mode={hash ? "unlock" : canSetPin ? "create" : "noPin"} />
      </div>
    );
  }

  const { from: fromParam, to: toParam } = await searchParams;
  const now = new Date();
  const fromDay = fromParam && DAY.test(fromParam) ? fromParam : dayInput(new Date(now.getFullYear(), now.getMonth(), 1));
  const toDay = toParam && DAY.test(toParam) ? toParam : dayInput(now);
  const from = new Date(`${fromDay}T00:00:00`);
  const to = new Date(`${toDay}T23:59:59.999`);
  const report = await buildProfitLoss(org.id, from, to);

  return (
    <div className="space-y-6">
      {heading}
      <ProfitLossReportView report={report} fromDay={fromDay} toDay={toDay} currencyCode={org.currencyCode} canSetPin={canSetPin} />
    </div>
  );
}
