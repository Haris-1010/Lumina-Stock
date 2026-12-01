"use client";

import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";

export function LicenseExpiryBanner({ daysLeft }: { daysLeft: number }) {
  const { language } = useI18n();
  const isUr = language === "ur";
  const when =
    daysLeft <= 0
      ? isUr ? "آج ختم ہو رہا ہے" : "expires today"
      : isUr ? `${daysLeft} دن میں ختم ہو جائے گا` : `expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`;

  return (
    <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
      <ShieldAlert className="h-4 w-4 shrink-0" />
      <span className="min-w-0">
        {isUr ? `لائسنس ${when}۔ تجدید کے لیے اپنے فراہم کنندہ سے رابطہ کریں۔` : `The Lumina Stock license ${when}. Contact your provider to renew it.`}
      </span>
      <Link href="/license" className="ml-auto shrink-0 font-medium underline underline-offset-2">
        {isUr ? "لائسنس" : "License"}
      </Link>
    </div>
  );
}
