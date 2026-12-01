import { redirect } from "next/navigation";
import { requireOrganization } from "@/lib/auth";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { db } from "@/lib/db";
import { PageHelp } from "@/components/ui/page-help";
import { ExpensesClient, type ExpenseRow } from "@/components/expenses/expenses-client";

export default async function ExpensesPage() {
  let org;
  try {
    org = await requireOrganization();
  } catch {
    redirect("/sign-in");
  }

  const profile = await getCurrentUserWithPermissions();
  const canManage = Boolean(profile?.permissions.actions.accountsManage);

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
