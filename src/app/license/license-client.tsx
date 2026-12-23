"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type DragEvent } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  FileUp,
  KeyRound,
  Loader2,
  MessageCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { LuminaLogomark } from "@/components/brand/lumina-logo";
import { checkLicenseFile, installLicenseFile } from "@/lib/actions/license";
import type { LicenseState } from "@/lib/license/offline-license";
import { cn } from "@/lib/utils";

type Result = LicenseState | { error: string };
type Source = { kind: "file"; file: File } | { kind: "text"; text: string };

/** "a1b2c3d4e5f6..." -> "A1B2C3D4 E5F6...": easier to read out over the phone. */
function groupId(id: string) {
  return id.toUpperCase().match(/.{1,8}/g) ?? [id];
}

function toForm(source: Source) {
  const form = new FormData();
  if (source.kind === "file") form.set("license", source.file);
  else form.set("licenseText", source.text);
  return form;
}

function looksLikeLicense(text: string) {
  return /"?payload"?\s*:/.test(text) && /"?signature"?\s*:/.test(text);
}

function Background() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-emerald-950 via-zinc-950 to-zinc-950" />
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.6) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          maskImage: "radial-gradient(ellipse at 30% 20%, black 20%, transparent 70%)",
        }}
      />
      <div className="absolute -left-40 -top-40 h-[34rem] w-[34rem] rounded-full bg-emerald-500/25 blur-3xl" />
      <div className="absolute -bottom-48 right-[-10rem] h-[30rem] w-[30rem] rounded-full bg-teal-400/10 blur-3xl" />
    </div>
  );
}

function Step({ n, title, text, active, done }: { n: number; title: string; text: string; active: boolean; done: boolean }) {
  return (
    <li className="flex gap-4">
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-sm font-bold transition-colors",
          done
            ? "border-emerald-400 bg-emerald-400 text-emerald-950"
            : active
              ? "border-emerald-400 bg-emerald-400/10 text-emerald-300"
              : "border-white/15 text-white/40"
        )}
      >
        {done ? <CheckCircle2 className="h-5 w-5" /> : n}
      </span>
      <div className="pt-1">
        <p className={cn("font-semibold", active || done ? "text-white" : "text-white/50")}>{title}</p>
        <p className="mt-0.5 text-sm leading-relaxed text-white/50">{text}</p>
      </div>
    </li>
  );
}

function LicenseCard({ state, tx, expiryText }: { state: LicenseState; tx: (en: string, ur: string) => string; expiryText: (s: LicenseState) => string }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-emerald-400/30 bg-gradient-to-br from-emerald-500/15 via-emerald-500/5 to-transparent p-5">
      <KeyRound className="absolute -right-4 -top-4 h-24 w-24 rotate-12 text-emerald-400/10" />
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-300/80">{tx("Lumina Stock License", "لومینا اسٹاک لائسنس")}</p>
      <div className="mt-3 space-y-2.5">
        <p className="flex items-center gap-2.5 text-white">
          <UserRound className="h-4 w-4 text-emerald-300" />
          <span className="text-white/50">{tx("Licensed to", "لائسنس ہولڈر")}</span>
          <span className="ml-auto text-right font-semibold">{state.customerName}</span>
        </p>
        <p className="flex items-center gap-2.5 text-white">
          <CalendarClock className="h-4 w-4 text-emerald-300" />
          <span className="text-white/50">{tx("Valid until", "میعاد")}</span>
          <span className="ml-auto text-right font-semibold">{expiryText(state)}</span>
        </p>
      </div>
    </div>
  );
}

export function LicenseClient({ initialState, language }: { initialState: LicenseState; language: string }) {
  const isUr = language === "ur";
  const tx = useCallback((en: string, ur: string) => (isUr ? ur : en), [isUr]);
  const [state, setState] = useState(initialState);
  const [mode, setMode] = useState<"file" | "text">("file");
  const [source, setSource] = useState<Source | null>(null);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const [isPending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  const expiryText = useCallback(
    (s: LicenseState) =>
      s.expiresOn
        ? `${s.expiresOn}${s.daysLeft != null ? ` · ${s.daysLeft} ${tx("days left", "دن باقی")}` : ""}`
        : tx("Lifetime", "لائف ٹائم"),
    [tx]
  );

  const check = useCallback((next: Source | null) => {
    setSource(next);
    setPreview(null);
    if (!next) return;
    startTransition(async () => setPreview(await checkLicenseFile(toForm(next))));
  }, []);

  // Ctrl+V anywhere on the page (not inside a text box) with a license in the clipboard.
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
      const pasted = e.clipboardData?.getData("text") ?? "";
      if (!looksLikeLicense(pasted)) return;
      e.preventDefault();
      setMode("text");
      setText(pasted);
      check({ kind: "text", text: pasted });
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [check]);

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

  async function pasteFromClipboard() {
    try {
      const pasted = await navigator.clipboard.readText();
      setText(pasted);
      if (pasted.trim()) check({ kind: "text", text: pasted });
    } catch {
      document.getElementById("license-text")?.focus();
    }
  }

  function onDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setMode("file");
      check({ kind: "file", file });
      return;
    }
    const dropped = e.dataTransfer.getData("text");
    if (dropped) {
      setMode("text");
      setText(dropped);
      check({ kind: "text", text: dropped });
    }
  }

  function onInstall() {
    if (!source) return;
    startTransition(async () => {
      const result = await installLicenseFile(toForm(source));
      if ("error" in result || !result.valid) {
        setPreview(result);
        return;
      }
      setState(result);
      setSource(null);
      setPreview(null);
      setText("");
      setJustInstalled(true);
      if (inputRef.current) inputRef.current.value = "";
    });
  }

  const whatsappHref = state.installationId
    ? `https://wa.me/?text=${encodeURIComponent(
        `${tx("Lumina Stock - Installation ID", "لومینا اسٹاک - انسٹالیشن آئی ڈی")}:\n${state.installationId}`
      )}`
    : "#";

  if (!state.enforced) {
    return (
      <main dir={isUr ? "rtl" : "ltr"} className="relative flex min-h-screen items-center justify-center p-4 text-white">
        <Background />
        <div className="relative w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.04] p-8 text-center shadow-2xl backdrop-blur-xl">
          <ShieldCheck className="mx-auto h-12 w-12 text-emerald-400" />
          <h1 className="mt-4 text-2xl font-bold">{tx("No license needed", "لائسنس کی ضرورت نہیں")}</h1>
          <p className="mt-2 text-sm text-white/60">
            {tx("This Lumina Stock installation does not use offline licenses.", "یہ انسٹالیشن آف لائن لائسنس استعمال نہیں کرتی۔")}
          </p>
          <Link
            href="/dashboard"
            className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 font-semibold text-emerald-950 hover:bg-emerald-400"
          >
            {tx("Open Lumina Stock", "لومینا اسٹاک کھولیں")} <ArrowRight className="h-4 w-4 rtl:rotate-180" />
          </Link>
        </div>
      </main>
    );
  }

  const previewState = preview && !("error" in preview) ? preview : null;
  const previewError = preview ? ("error" in preview ? preview.error : preview.valid ? null : preview.message) : null;
  const hasCandidate = Boolean(previewState?.valid);

  return (
    <main dir={isUr ? "rtl" : "ltr"} className="relative flex min-h-screen items-center justify-center p-4 text-white sm:p-8">
      <Background />

      <div className="relative grid w-full max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-zinc-950/60 shadow-[0_40px_120px_-20px_rgba(16,185,129,0.25)] backdrop-blur-xl lg:grid-cols-[1fr_1.25fr]">
        {/* ── Left: brand + steps ─────────────────────────────────────────── */}
        <aside className="relative flex flex-col gap-10 border-b border-white/10 bg-gradient-to-b from-emerald-500/10 to-transparent p-8 lg:border-b-0 lg:border-e lg:p-10">
          <div className="flex items-center gap-3">
            <LuminaLogomark size={44} />
            <div>
              <p className="text-lg font-bold leading-tight">Lumina Stock</p>
              <p className="text-sm text-white/50">{tx("Product activation", "پروڈکٹ ایکٹیویشن")}</p>
            </div>
          </div>

          <div>
            <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
              {state.valid ? tx("You're all set.", "سب تیار ہے۔") : tx("Activate this computer", "اس کمپیوٹر کو ایکٹیویٹ کریں")}
            </h1>
            <p className="mt-3 max-w-sm text-white/60">
              {state.valid
                ? tx("This copy of Lumina Stock is licensed and ready to use.", "لومینا اسٹاک کی یہ کاپی لائسنس شدہ ہے اور استعمال کے لیے تیار ہے۔")
                : tx(
                    "Three quick steps. Your license is locked to this computer, so keep the ID handy.",
                    "تین آسان مراحل۔ لائسنس صرف اسی کمپیوٹر کے لیے ہوتا ہے۔"
                  )}
            </p>
          </div>

          <ol className="space-y-6">
            <Step
              n={1}
              title={tx("Copy the Installation ID", "انسٹالیشن آئی ڈی کاپی کریں")}
              text={tx("It is unique to this computer.", "یہ اس کمپیوٹر کی اپنی آئی ڈی ہے۔")}
              active={!state.valid && !copied}
              done={state.valid || copied}
            />
            <Step
              n={2}
              title={tx("Send it to your provider", "اپنے فراہم کنندہ کو بھیجیں")}
              text={tx("WhatsApp is fine. You get a license file back.", "واٹس ایپ پر بھیج دیں، آپ کو لائسنس فائل مل جائے گی۔")}
              active={!state.valid && copied}
              done={state.valid}
            />
            <Step
              n={3}
              title={tx("Drop or paste the license", "لائسنس ڈالیں یا پیسٹ کریں")}
              text={tx("The .json file, or its text from the chat.", "‎.json فائل، یا چیٹ سے اس کا متن۔")}
              active={!state.valid && hasCandidate}
              done={state.valid}
            />
          </ol>

          <p className="mt-auto flex items-center gap-2 text-xs text-white/35">
            <ShieldCheck className="h-3.5 w-3.5" />
            {tx("Works fully offline. Nothing is sent from this page.", "مکمل آف لائن۔ اس صفحے سے کچھ نہیں بھیجا جاتا۔")}
          </p>
        </aside>

        {/* ── Right: status, ID, license input ───────────────────────────── */}
        <section className="flex flex-col gap-6 p-6 sm:p-8 lg:p-10">
          {state.valid ? (
            <div className="space-y-5">
              <div className="flex items-center gap-4">
                <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-400/15">
                  {justInstalled && <span className="absolute inset-0 animate-ping rounded-2xl bg-emerald-400/20" />}
                  <ShieldCheck className="h-7 w-7 text-emerald-300" />
                </span>
                <div>
                  <p className="text-xl font-bold">{justInstalled ? tx("Activated!", "ایکٹیویٹ ہو گیا!") : tx("Licensed", "لائسنس فعال ہے")}</p>
                  <p className="text-sm text-white/50">{tx("Lumina Stock is unlocked on this computer.", "اس کمپیوٹر پر لومینا اسٹاک کھل گیا ہے۔")}</p>
                </div>
              </div>
              <LicenseCard state={state} tx={tx} expiryText={expiryText} />
              <Link
                href="/sign-in"
                autoFocus
                className="group inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3.5 text-base font-semibold text-emerald-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
              >
                {tx("Continue to sign in", "سائن اِن کی طرف جائیں")}
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5 rtl:rotate-180" />
              </Link>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] p-4">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <p className="font-semibold text-amber-200">{tx("Not activated yet", "ابھی ایکٹیویٹ نہیں ہوا")}</p>
                <p className="mt-0.5 text-sm text-amber-100/70">{state.message}</p>
              </div>
            </div>
          )}

          {state.installationId && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-white/45">{tx("Installation ID", "انسٹالیشن آئی ڈی")}</p>
              <div className="rounded-2xl border border-white/10 bg-black/40 p-4">
                <code id="installation-id" dir="ltr" className="sr-only select-all">
                  {state.installationId}
                </code>
                <div dir="ltr" aria-hidden className="grid grid-cols-4 gap-x-3 gap-y-2 font-mono text-[15px] font-semibold tracking-wider text-emerald-200 sm:text-base">
                  {groupId(state.installationId).map((g, i) => (
                    <span key={i} className="rounded-md bg-white/[0.04] px-2 py-1 text-center">
                      {g}
                    </span>
                  ))}
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={copyId}
                    className={cn(
                      "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300",
                      copied ? "bg-emerald-400 text-emerald-950" : "bg-white/10 text-white hover:bg-white/15"
                    )}
                  >
                    {copied ? <CheckCircle2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copied ? tx("Copied", "کاپی ہوگیا") : tx("Copy ID", "آئی ڈی کاپی کریں")}
                  </button>
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setCopied(true)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#25D366]/15 px-4 py-2.5 text-sm font-semibold text-[#5df59a] transition hover:bg-[#25D366]/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    {tx("Send on WhatsApp", "واٹس ایپ پر بھیجیں")}
                  </a>
                </div>
              </div>
            </div>
          )}

          <div className={cn("space-y-3", state.valid && "border-t border-white/10 pt-6")}>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/45">
                {state.valid ? tx("Renew / replace license", "لائسنس کی تجدید") : tx("Your license", "آپ کا لائسنس")}
              </p>
              <div role="tablist" className="flex rounded-lg bg-white/5 p-1 text-xs font-semibold">
                {(["file", "text"] as const).map((m) => (
                  <button
                    key={m}
                    role="tab"
                    type="button"
                    aria-selected={mode === m}
                    onClick={() => {
                      setMode(m);
                      check(null);
                    }}
                    className={cn("rounded-md px-3 py-1.5 transition", mode === m ? "bg-white/15 text-white" : "text-white/50 hover:text-white/80")}
                  >
                    {m === "file" ? tx("File", "فائل") : tx("Paste text", "متن پیسٹ")}
                  </button>
                ))}
              </div>
            </div>

            {mode === "file" ? (
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={cn(
                  "group flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition",
                  dragging ? "border-emerald-400 bg-emerald-400/10" : "border-white/15 hover:border-emerald-400/60 hover:bg-white/[0.03]"
                )}
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-400/10 text-emerald-300 transition group-hover:scale-105">
                  <FileUp className="h-6 w-6" />
                </span>
                <span className="font-semibold text-white">
                  {source?.kind === "file" ? source.file.name : tx("Drop the license file here", "لائسنس فائل یہاں چھوڑیں")}
                </span>
                <span className="text-sm text-white/45">{tx("or click to choose a .json file", "یا ‎.json فائل منتخب کرنے کے لیے کلک کریں")}</span>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".json,application/json,text/plain"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    check(f ? { kind: "file", file: f } : null);
                  }}
                />
              </label>
            ) : (
              <div className="space-y-2" onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
                <textarea
                  id="license-text"
                  dir="ltr"
                  value={text}
                  autoFocus
                  spellCheck={false}
                  onChange={(e) => {
                    setText(e.target.value);
                    check(null);
                  }}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData("text");
                    if (pasted) {
                      e.preventDefault();
                      setText(pasted);
                      check({ kind: "text", text: pasted });
                    }
                  }}
                  placeholder={'{ "payload": "…", "signature": "…" }'}
                  rows={5}
                  className="w-full resize-none rounded-2xl border border-white/15 bg-black/40 p-4 font-mono text-xs leading-relaxed text-emerald-100 placeholder:text-white/25 focus:border-emerald-400/70 focus:outline-none focus:ring-2 focus:ring-emerald-400/20"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={pasteFromClipboard}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm font-semibold hover:bg-white/15"
                  >
                    <ClipboardPaste className="h-4 w-4" /> {tx("Paste from clipboard", "کلپ بورڈ سے پیسٹ کریں")}
                  </button>
                  <button
                    type="button"
                    disabled={!text.trim() || isPending}
                    onClick={() => check({ kind: "text", text })}
                    className="rounded-xl border border-white/15 px-4 py-2.5 text-sm font-semibold text-white/80 hover:bg-white/5 disabled:opacity-40"
                  >
                    {tx("Check", "چیک کریں")}
                  </button>
                </div>
              </div>
            )}

            {isPending && !hasCandidate && (
              <p className="flex items-center gap-2 text-sm text-white/50">
                <Loader2 className="h-4 w-4 animate-spin" /> {tx("Checking the license...", "لائسنس چیک ہو رہا ہے...")}
              </p>
            )}

            {previewError && (
              <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/10 p-3 text-sm text-red-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> {previewError}
              </p>
            )}

            {previewState?.valid && (
              <div className="space-y-3">
                <LicenseCard state={previewState} tx={tx} expiryText={expiryText} />
                <button
                  type="button"
                  autoFocus
                  onClick={onInstall}
                  disabled={isPending}
                  className="group inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3.5 text-base font-semibold text-emerald-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 disabled:opacity-60"
                >
                  {isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
                  {isPending ? tx("Activating...", "ایکٹیویٹ ہو رہا ہے...") : tx("Activate Lumina Stock", "لومینا اسٹاک ایکٹیویٹ کریں")}
                </button>
              </div>
            )}

            {!source && !state.valid && (
              <p className="text-center text-xs text-white/35">
                {tx("Tip: copy the license text in WhatsApp and press Ctrl+V on this page.", "ٹپ: واٹس ایپ سے لائسنس کا متن کاپی کریں اور اس صفحے پر Ctrl+V دبائیں۔")}
              </p>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
