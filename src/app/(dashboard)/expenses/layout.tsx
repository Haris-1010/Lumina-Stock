import { canCurrentUserAccessPage } from "@/lib/permissions";
import { redirect } from "next/navigation";

export default async function ExpensesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const canAccess = await canCurrentUserAccessPage("accounts");
  if (!canAccess) {
    redirect("/dashboard");
  }

  return <>{children}</>;
}
