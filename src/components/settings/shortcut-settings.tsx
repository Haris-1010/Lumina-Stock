"use client";

import { useEffect, useState } from "react";
import { Keyboard, Pencil, RotateCcw, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/components/providers/i18n-provider";
import {
  EDITABLE_SHORTCUTS,
  FIXED_SHORTCUTS,
  comboFromEvent,
  formatCombo,
  getDefaultBindings,
  saveBindings,
  useShortcutBindings,
  validateCombo,
  type ShortcutId,
} from "@/lib/shortcuts";

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[2rem] items-center justify-center rounded-md border border-zinc-300 bg-zinc-50 px-2 py-0.5 font-mono text-xs font-semibold text-zinc-800 shadow-[0_1px_0_rgba(0,0,0,0.08)] dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100">
      {children}
    </kbd>
  );
}

export function ShortcutSettings() {
  const { language } = useI18n();
  const ur = language === "ur";
  // Stays in sync with saveBindings() below (and other tabs)
  const bindings = useShortcutBindings();
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const [error, setError] = useState<{ id: ShortcutId; message: string } | null>(null);
  const [saved, setSaved] = useState<ShortcutId | null>(null);

  // While "recording", the next key press becomes the new shortcut
  useEffect(() => {
    if (!recording) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape" && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        setRecording(null);
        setError(null);
        return;
      }
      const combo = comboFromEvent(event);
      if (!combo) return; // only a modifier so far — wait for the main key
      const problem = validateCombo(combo, recording, bindings);
      if (problem) {
        setError({ id: recording, message: `${formatCombo(combo)}: ${problem}` });
        return;
      }
      const next = { ...bindings, [recording]: combo };
      saveBindings(next);
      setSaved(recording);
      setRecording(null);
      setError(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, bindings]);

  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(null), 1800);
    return () => window.clearTimeout(timer);
  }, [saved]);

  function resetOne(id: ShortcutId) {
    const def = EDITABLE_SHORTCUTS.find((s) => s.id === id)!.defaultCombo;
    const problem = validateCombo(def, id, bindings);
    if (problem) {
      setError({ id, message: `${formatCombo(def)}: ${problem}` });
      return;
    }
    const next = { ...bindings, [id]: def };
    saveBindings(next);
    setError(null);
  }

  function resetAll() {
    const defaults = getDefaultBindings();
    saveBindings(defaults);
    setRecording(null);
    setError(null);
  }

  const isChanged = EDITABLE_SHORTCUTS.some((s) => bindings[s.id] !== s.defaultCombo);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-zinc-200/60 bg-white/80 shadow-sm dark:border-zinc-700/60 dark:bg-zinc-900/80">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Keyboard className="h-4 w-4 text-emerald-600" />
              {ur ? "قابلِ تبدیلی شارٹ کٹس" : "Shortcuts you can change"}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {ur
                ? "\"تبدیل کریں\" دبائیں پھر نئی کی دبائیں۔ یہ اس کمپیوٹر/براؤزر پر محفوظ ہوتی ہیں۔"
                : "Click Change, then press the new key. Saved on this computer / browser."}
            </p>
            <p className="mt-1.5 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
              {ur
                ? "لیپ ٹاپ پر F کیز کے لیے Fn دبانا پڑے تو: Ctrl + Shift + 1 … 0 ہمیشہ F1 … F10 کا کام کرتی ہیں۔ یا یہاں کسی کام کو Ctrl / Alt والی کی دے دیں۔ (اکثر لیپ ٹاپ پر Fn + Esc دبانے سے Fn لاک ہو جاتا ہے۔)"
                : "Laptop where F-keys need Fn: Ctrl + Shift + 1 … 0 always work as F1 … F10. Or give a job a Ctrl / Alt key here instead. (On many laptops Fn + Esc turns on Fn Lock.)"}
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={resetAll} disabled={!isChanged} className="h-8 gap-1.5 rounded-lg text-xs">
            <RotateCcw className="h-3.5 w-3.5" />
            {ur ? "سب ڈیفالٹ پر" : "Reset all"}
          </Button>
        </div>
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {EDITABLE_SHORTCUTS.map((s) => {
            const combo = bindings[s.id];
            const isRecording = recording === s.id;
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-[200px] flex-1">
                  <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{ur ? s.label.ur : s.label.en}</p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {ur ? s.page.ur : s.page.en}
                    {combo !== s.defaultCombo && <> · {ur ? "ڈیفالٹ" : "default"} {formatCombo(s.defaultCombo)}</>}
                  </p>
                  {error?.id === s.id && <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">{error.message}</p>}
                </div>
                {isRecording ? (
                  <span className="animate-pulse rounded-md border border-emerald-400 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                    {ur ? "نئی کی دبائیں… (Esc منسوخ)" : "Press the new key… (Esc to cancel)"}
                  </span>
                ) : (
                  <Kbd>{formatCombo(combo)}</Kbd>
                )}
                {saved === s.id && <span className="text-xs font-medium text-emerald-600">{ur ? "محفوظ ✓" : "Saved ✓"}</span>}
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => { setError(null); setRecording(isRecording ? null : s.id); }}
                    className="h-8 gap-1.5 rounded-lg text-xs"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {isRecording ? (ur ? "منسوخ" : "Cancel") : (ur ? "تبدیل کریں" : "Change")}
                  </Button>
                  {combo !== s.defaultCombo && !isRecording && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => resetOne(s.id)} className="h-8 rounded-lg px-2 text-xs" title={ur ? "ڈیفالٹ پر واپس" : "Back to default"}>
                      <RotateCcw className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="rounded-2xl border border-zinc-200/60 bg-white/80 shadow-sm dark:border-zinc-700/60 dark:bg-zinc-900/80">
        <div className="border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            <Lock className="h-4 w-4 text-zinc-400" />
            {ur ? "دیگر کیز (مقرر)" : "Other keys (fixed)"}
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            {ur ? "یہ کیز ٹائپنگ اور فارم کے لیے ہیں اور تبدیل نہیں ہوتیں۔" : "These keys are part of typing and moving between boxes, so they stay the same."}
          </p>
        </div>
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {FIXED_SHORTCUTS.map((s, i) => (
            <li key={i} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
              <div className="min-w-[200px] flex-1">
                <p className="text-sm text-zinc-800 dark:text-zinc-200">{ur ? s.label.ur : s.label.en}</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">{ur ? s.page.ur : s.page.en}</p>
              </div>
              <Kbd>{s.keys}</Kbd>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
