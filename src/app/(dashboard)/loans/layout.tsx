import { canCurrentUserAccessPage } from "@/lib/permissions";
import { redirect } from "next/navigation";

export default async function LoansLayout({ children }: { children: React.ReactNode }) {
  if (!(await canCurrentUserAccessPage("customers"))) redirect("/dashboard");
  return <>{children}</>;
}
