import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { NetworkSettings } from "@/components/network/network-settings";
import { getServerLanguage } from "@/lib/i18n-server";
import { getLanServerInfo } from "@/lib/lan";

export const dynamic = "force-dynamic";

export default async function NetworkPage() {
  const language = await getServerLanguage();
  const ur = language === "ur";

  return (
    <div className="space-y-6">
      <div>
        <Link href="/settings" className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200">
          <ChevronLeft className="h-3.5 w-3.5" />
          {ur ? "سیٹنگز" : "Settings"}
        </Link>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">{ur ? "نیٹ ورک (LAN) — دوسرے کمپیوٹر" : "Network (LAN) — other computers"}</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          {ur
            ? "ایک کمپیوٹر (مین کمپیوٹر) پر Lumina چلتا ہے؛ باقی کمپیوٹر LAN سے اسی کو کھولتے ہیں۔ سب کا ڈیٹا ایک ہی ہوتا ہے۔"
            : "Lumina runs on one computer (the main computer); the other computers open it over the LAN. They all share the same data."}
        </p>
      </div>
      <NetworkSettings initialServer={getLanServerInfo()} />
    </div>
  );
}
