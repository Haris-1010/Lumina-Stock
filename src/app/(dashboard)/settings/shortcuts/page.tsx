import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { ShortcutSettings } from "@/components/settings/shortcut-settings";
import { getServerLanguage } from "@/lib/i18n-server";

export default async function KeyboardShortcutsPage() {
  const language = await getServerLanguage();
  const ur = language === "ur";

  return (
    <div className="space-y-6">
      <div>
        <Link href="/settings" className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200">
          <ChevronLeft className="h-3.5 w-3.5" />
          {ur ? "سیٹنگز" : "Settings"}
        </Link>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">{ur ? "کی بورڈ شارٹ کٹس" : "Keyboard Shortcuts"}</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          {ur ? "تمام شارٹ کٹ کیز اور ان کا کام — اپنی مرضی کی کیز بھی لگائیں۔" : "Every shortcut key and what it does — and set your own keys."}
        </p>
      </div>
      <ShortcutSettings />
    </div>
  );
}
