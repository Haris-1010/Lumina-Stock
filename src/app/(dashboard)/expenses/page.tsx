import { redirect } from "next/navigation";
import { requireOrganization } from "@/lib/auth";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { db } from "@/lib/db";
import { PageHelp } from "@/components/ui/page-help";
import { ExpensesClient, type ExpenseRow } from "@/components/expenses/expenses-client";
import { LabourClient } from "@/components/labour/labour-client";
import { getWorkersForCurrentOrganization, getLabourStats } from "@/lib/actions/labour";
import { canCurrentUserAccessPage } from "@/lib/permissions";
import Link from "next/link";
import { cn } from "@/lib/utils";

/** Expense page: shop expenses, and Labour (workers, attendance, wages) as a second tab. */
export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  let org;
  try {
    org = await requireOrganization();
  } catch {
    redirect("/sign-in");
  }

  const profile = await getCurrentUserWithPermissions();
  const canManage = Boolean(profile?.permissions.actions.accountsManage);
  const canSeeExpenses = await canCurrentUserAccessPage("accounts");
  const canSeeLabour = await canCurrentUserAccessPage("labour");
  const { tab: requestedTab } = await searchParams;
  const tab: "expenses" | "labour" = (requestedTab === "labour" && canSeeLabour) || !canSeeExpenses ? "labour" : "expenses";

  if (tab === "labour") {
    const [workers, stats] = await Promise.all([getWorkersForCurrentOrganization(), getLabourStats(org.id)]);
    return (
      <div className="space-y-6">
        <ExpenseTabs active="labour" showExpenses={canSeeExpenses} showLabour={canSeeLabour} />
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Labour</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Manage workers, mark attendance, and record wage payments.</p>
        </div>
        <LabourClient
          initialWorkers={workers}
          stats={stats}
          currencyCode={org.currencyCode}
          canEdit={Boolean(profile?.permissions.actions.labourManage)}
        />
      </div>
    );
  }

  const expenses: ExpenseRow[] = canManage
    ? (
        await db.expenseEntry.findMany({
          where: { organizationId: org.id },
          select: { id: true, date: true, voucherNo: true, category: true, description: true, paidTo: true, amount: true, paymentMethod: true },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        })
      ).map((e) => ({ ...e, date: e.date.toISOString() }))
    : [];

  return (
    <div className="space-y-6">
      <ExpenseTabs active="expenses" showExpenses={canSeeExpenses} showLabour={canSeeLabour} />
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Expense</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Record shop expenses — rent, bills, salaries, transport and more — and see what you spend each month.
          </p>
        </div>
        <PageHelp
          title="Expense Guide"
          purpose="Keep a simple expense book for the shop. Every expense is also listed under Accounts."
          sections={[
            {
              title: "How to use",
              items: [
                "Click 'Add expense', pick a category, enter the amount and a short note.",
                "Choose the month at the top to see that month's expenses and total.",
                "Filter by category to see, for example, all electricity bills.",
                "Use the pencil to fix a mistake, or the bin to delete an entry.",
              ],
            },
          ]}
          aiTips={["How much did we spend this month?", "What was the electricity bill last month?"]}
        />
      </div>

      {canManage ? (
        <ExpensesClient initialExpenses={expenses} currencyCode={org.currencyCode} />
      ) : (
        <p className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-zinc-400">
          You do not have permission to manage expenses. Ask the store owner to enable &ldquo;Manage Accounts &amp; Expenses&rdquo; for you.
        </p>
      )}
    </div>
  );
}

function ExpenseTabs({ active, showExpenses, showLabour }: { active: "expenses" | "labour"; showExpenses: boolean; showLabour: boolean }) {
  if (!(showExpenses && showLabour)) return null;
  const tab = (key: "expenses" | "labour", href: string, label: string) => (
    <Link
      href={href}
      aria-current={active === key ? "page" : undefined}
      className={cn(
        "rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors",
        active === key
          ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
          : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
      )}
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label="Expense sections" className="inline-flex gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
      {tab("expenses", "/expenses", "Expenses")}
      {tab("labour", "/expenses?tab=labour", "Labour")}
    </nav>
  );
}
