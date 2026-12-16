import { redirect } from "next/navigation";

// Labour is now a tab on the Expense page; old links and bookmarks go there.
export default function LabourPage() {
  redirect("/expenses?tab=labour");
}
