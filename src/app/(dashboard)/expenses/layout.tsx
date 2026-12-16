import { canCurrentUserAccessPage } from "@/lib/permissions";
import { redirect } from "next/navigation";

export default async function ExpensesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Expense page also holds the Labour tab
  const canAccess = (await canCurrentUserAccessPage("accounts")) || (await canCurrentUserAccessPage("labour"));
  if (!canAccess) {
    redirect("/dashboard");
  }

  return <>{children}</>;
}
