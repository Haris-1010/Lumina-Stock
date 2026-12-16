import { canCurrentUserAccessPage } from "@/lib/permissions";
import { redirect } from "next/navigation";

export default async function ProfitLossLayout({ children }: { children: React.ReactNode }) {
  if (!(await canCurrentUserAccessPage("accounts"))) redirect("/dashboard");
  return <>{children}</>;
}
