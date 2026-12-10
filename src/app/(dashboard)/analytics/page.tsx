import { redirect } from "next/navigation";

// The Analytics page was removed; old links and bookmarks go to the dashboard.
export default function AnalyticsPage() {
  redirect("/dashboard");
}
