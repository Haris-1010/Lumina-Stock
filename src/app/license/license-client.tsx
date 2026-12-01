"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Copy, FileUp, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LuminaLogomark } from "@/components/brand/lumina-logo";
import { checkLicenseFile, installLicenseFile } from "@/lib/actions/license";
import type { LicenseState } from "@/lib/license/offline-license";

type Result = LicenseState | { error: string };

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="text-zinc-500 dark:text-zinc-400">{label}</span>
      <span className="text-right font-medium text-zinc-900 dark:text-zinc-100">{value}</span>
    </div>
  );
}

export function LicenseClient({ initialState, language }: { initialState: LicenseState; language: string }) {
  const isUr = language === "ur";
  const tx = (en: string, ur: string) => (isUr ? ur : en);
  const [state, setState] = useState(initialState);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  const expiryText = (s: LicenseState) =>
    s.expiresOn
      ? `${s.expiresOn}${s.daysLeft != null ? ` (${s.daysLeft} ${tx("days left", "دن باقی")})` : ""}`
      : tx("Lifetime (never expires)", "لائف ٹائم (کبھی ختم نہیں ہوگا)");

  async function copyId() {
    if (!state.installationId) return;
    try {
      await navigator.clipboard.writeText(state.installationId);
    } catch {
      // Plain http on a LAN address has no clipboard API: select the text instead.
      const el = document.getElementById("installation-id");
      if (el) window.getSelection()?.selectAllChildren(el);
      document.execCommand?.("copy");
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function onChoose(f: File | null) {
    setFile(f);
    setPreview(null);
    if (!f) return;
    const form = new FormData();
    form.set("license", f);
    startTransition(async () => setPreview(await checkLicenseFile(form)));
  }

  function onInstall() {
    if (!file) return;
    const form = new FormData();
    form.set("license", file);
    startTransition(async () => {
      const result = await installLicenseFile(form);
      if ("error" in result) {
        setPreview(result);
        return;
      }
      if (result.valid) {
        setState(result);
        setFile(null);
        setPreview(null);
        if (inputRef.current) inputRef.current.value = "";
      } else {
        setPreview(result);
      }
    });
  }

  if (!state.enforced) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-50 p-4 dark:bg-zinc-950">
        <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <ShieldCheck className="mx-auto h-10 w-10 text-emerald-600" />
          <h1 className="mt-3 text-xl font-bold">{tx("No license needed", "لائسنس کی ضرورت نہیں")}</h1>
          <p className="mt-2 text-sm text-zinc-500">
            {tx("This Lumina Stock installation does not use offline licenses.", "یہ انسٹالیشن آف لائن لائسنس استعمال نہیں کرتی۔")}
          </p>
          <Button asChild className="mt-6 w-full">
            <Link href="/dashboard">{tx("Open Lumina Stock", "لومینا اسٹاک کھولیں")}</Link>
          </Button>
        </div>
      </main>
    );
  }

  const previewState = preview && !("error" in preview) ? preview : null;
  const previewError = preview ? ("error" in preview ? preview.error : preview.valid ? null : preview.message) : null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 p-4 dark:bg-zinc-950">
      <div className="w-full max-w-lg space-y-5 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center gap-3">
          <LuminaLogomark size={36} />
          <div>
            <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">{tx("Lumina Stock License", "لومینا اسٹاک لائسنس")}</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">{tx("Offline installation", "آف لائن انسٹالیشن")}</p>
          </div>
        </div>

        {state.valid ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/40">
            <p className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
              <ShieldCheck className="h-5 w-5" /> {tx("Licensed", "لائسنس فعال ہے")}
            </p>
            <div className="mt-2 divide-y divide-emerald-100 dark:divide-emerald-900/60">
              <Detail label={tx("Licensed to", "لائسنس ہولڈر")} value={state.customerName ?? ""} />
              <Detail label={tx("Valid until", "میعاد")} value={expiryText(state)} />
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/40">
            <p className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300">
              <ShieldAlert className="h-5 w-5" /> {tx("Not licensed", "لائسنس موجود نہیں")}
            </p>
            <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">{state.message}</p>
          </div>
        )}

        {state.installationId && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{tx("Installation ID", "انسٹالیشن آئی ڈی")}</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {tx(
                "Send this to your Lumina Stock provider (WhatsApp is fine). You will receive a license file for this computer.",
                "یہ آئی ڈی اپنے لومینا اسٹاک فراہم کنندہ کو بھیجیں (واٹس ایپ پر بھی)۔ آپ کو اس کمپیوٹر کے لیے لائسنس فائل ملے گی۔"
              )}
            </p>
            <div className="flex items-stretch gap-2">
              <code
                id="installation-id"
                className="min-w-0 flex-1 break-all rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-800 select-all dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
              >
                {state.installationId}
              </code>
              <Button type="button" variant="outline" onClick={copyId} className="shrink-0">
                {copied ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                {copied ? tx("Copied", "کاپی ہوگیا") : tx("Copy", "کاپی")}
              </Button>
            </div>
          </div>
        )}

        <div className="space-y-3 border-t border-zinc-200 pt-5 dark:border-zinc-800">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            {state.valid ? tx("Install a new license (renewal)", "نیا لائسنس لگائیں (تجدید)") : tx("Install the license file", "لائسنس فائل لگائیں")}
          </p>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 px-4 py-4 text-sm text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
            <FileUp className="h-4 w-4" />
            {file ? file.name : tx("Choose license file (.json)", "لائسنس فائل منتخب کریں (.json)")}
            <input
              ref={inputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(e) => onChoose(e.target.files?.[0] ?? null)}
            />
          </label>

          {previewState?.valid && (
            <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-700">
              <Detail label={tx("Licensed to", "لائسنس ہولڈر")} value={previewState.customerName ?? ""} />
              <Detail label={tx("Valid until", "میعاد")} value={expiryText(previewState)} />
            </div>
          )}
          {previewError && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {previewError}
            </p>
          )}

          {previewState?.valid && (
            <Button type="button" onClick={onInstall} disabled={isPending} className="w-full">
              {isPending ? tx("Installing...", "لگایا جا رہا ہے...") : tx("Install license", "لائسنس لگائیں")}
            </Button>
          )}
          {isPending && !previewState && <p className="text-sm text-zinc-500">{tx("Checking...", "چیک ہو رہا ہے...")}</p>}
        </div>

        {state.valid && (
          <Button asChild className="w-full" variant={previewState ? "outline" : "default"}>
            <Link href="/sign-in">{tx("Continue to sign in", "سائن اِن کی طرف جائیں")}</Link>
          </Button>
        )}
      </div>
    </main>
  );
}
