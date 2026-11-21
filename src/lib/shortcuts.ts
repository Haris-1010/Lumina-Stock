import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

/**
 * Keyboard shortcuts used in the app.
 *
 * Shortcuts marked `editable` can be changed by the user on Settings → Keyboard Shortcuts.
 * Changes are kept in this browser (localStorage), so each counter/PC can have its own keys.
 */

export type ShortcutId = "cashier.focusSearch" | "cashier.checkout" | "cashier.holdBill" | "cashier.heldBills";

export interface ShortcutDefinition {
  id: ShortcutId;
  page: { en: string; ur: string };
  label: { en: string; ur: string };
  defaultCombo: string;
}

/** Fixed keys — listed for reference, not changeable. */
export interface FixedShortcut {
  page: { en: string; ur: string };
  keys: string;
  label: { en: string; ur: string };
}

const SALE = { en: "Create Sale", ur: "سیل بنائیں" };
const EVERYWHERE = { en: "Everywhere", ur: "ہر جگہ" };

export const EDITABLE_SHORTCUTS: ShortcutDefinition[] = [
  { id: "cashier.focusSearch", page: SALE, label: { en: "Go to product search / scan barcode", ur: "پروڈکٹ تلاش / بارکوڈ اسکین" }, defaultCombo: "F2" },
  { id: "cashier.checkout", page: SALE, label: { en: "Complete the sale (save)", ur: "سیل مکمل کریں (محفوظ کریں)" }, defaultCombo: "Ctrl+Enter" },
  { id: "cashier.holdBill", page: SALE, label: { en: "Hold the current bill", ur: "موجودہ بل ہولڈ کریں" }, defaultCombo: "Alt+H" },
  { id: "cashier.heldBills", page: SALE, label: { en: "Open / close held bills list", ur: "ہولڈ بلز کی فہرست کھولیں / بند کریں" }, defaultCombo: "Alt+R" },
];

export const FIXED_SHORTCUTS: FixedShortcut[] = [
  { page: SALE, keys: "Tab + Enter", label: { en: "Go to customer search (hold Tab, press Enter)", ur: "کسٹمر تلاش پر جائیں (Tab دبائے رکھیں، Enter دبائیں)" } },
  { page: SALE, keys: "Tab", label: { en: "Jump to customer box (when no box is selected)", ur: "کسٹمر باکس پر جائیں (جب کوئی باکس منتخب نہ ہو)" } },
  { page: SALE, keys: "↑ / ↓", label: { en: "Move through product / customer suggestions", ur: "پروڈکٹ / کسٹمر تجاویز میں اوپر نیچے جائیں" } },
  { page: SALE, keys: "Enter", label: { en: "Add the highlighted product (or create a new one if nothing matches)", ur: "منتخب پروڈکٹ شامل کریں (یا نئی بنائیں اگر کچھ نہ ملے)" } },
  { page: SALE, keys: "Tab / Enter", label: { en: "In a cart line: Price → Qty → Discount → back to search", ur: "کارٹ لائن میں: قیمت ← مقدار ← ڈسکاؤنٹ ← واپس تلاش" } },
  { page: SALE, keys: "Shift + Tab", label: { en: "Go back one box in a cart line", ur: "کارٹ لائن میں ایک باکس پیچھے جائیں" } },
  { page: SALE, keys: "Esc", label: { en: "Cancel a cost price change", ur: "لاگت کی تبدیلی منسوخ کریں" } },
  { page: EVERYWHERE, keys: "Esc", label: { en: "Close the open window / help panel", ur: "کھلی ونڈو / مدد بند کریں" } },
];

/** Keys the browser keeps for itself — they cannot be used as shortcuts. */
const RESERVED = new Set(["F5", "F11", "F12", "Ctrl+R", "Ctrl+W", "Ctrl+T", "Ctrl+N", "Ctrl+L", "Ctrl+P", "Ctrl+Tab", "Alt+F4", "Alt+D", "Alt+E", "Alt+F", "Ctrl+Shift+I", "Ctrl+Shift+J"]);

const STORAGE_KEY = "lumina.shortcuts.v1";
const CHANGE_EVENT = "lumina:shortcuts-changed";

function normalizeKey(key: string): string {
  if (key === " ") return "Space";
  if (key.length === 1) return key.toUpperCase();
  return key;
}

/** Turn a key press into a combo string like "Ctrl+Shift+S" or "F4". Returns null for a lone modifier key. */
export function comboFromEvent(event: KeyboardEvent | ReactKeyboardEvent): string | null {
  const key = event.key;
  if (["Control", "Shift", "Alt", "Meta", "AltGraph", "CapsLock", "Dead", "Unidentified"].includes(key)) return null;
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  // With Alt held, event.key can be a special character on some layouts — use the physical key instead
  let main = normalizeKey(key);
  if (event.altKey && /^Key[A-Z]$/.test(event.code)) main = event.code.slice(3);
  if (event.altKey && /^Digit[0-9]$/.test(event.code)) main = event.code.slice(5);
  parts.push(main);
  return parts.join("+");
}

export function matchesCombo(event: KeyboardEvent, combo: string): boolean {
  return comboFromEvent(event) === combo;
}

/** Why a combo cannot be used, or null if it is fine. */
export function validateCombo(combo: string, id: ShortcutId, bindings: Record<ShortcutId, string>): string | null {
  if (RESERVED.has(combo)) return "This key is used by the browser.";
  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(combo.split("+").pop() ?? "");
  const hasModifier = /^(Ctrl|Alt)\+/.test(combo);
  if (!isFunctionKey && !hasModifier) return "Use an F-key (F1–F12) or hold Ctrl / Alt with a key, so normal typing still works.";
  const clash = EDITABLE_SHORTCUTS.find((s) => s.id !== id && bindings[s.id] === combo);
  if (clash) return `Already used for "${clash.label.en}".`;
  return null;
}

export function getDefaultBindings(): Record<ShortcutId, string> {
  return Object.fromEntries(EDITABLE_SHORTCUTS.map((s) => [s.id, s.defaultCombo])) as Record<ShortcutId, string>;
}

export function loadBindings(): Record<ShortcutId, string> {
  const bindings = getDefaultBindings();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Record<ShortcutId, string>>;
      for (const s of EDITABLE_SHORTCUTS) {
        const combo = saved[s.id];
        if (typeof combo === "string" && combo) bindings[s.id] = combo;
      }
    }
  } catch {
    // storage blocked or bad data — use defaults
  }
  return bindings;
}

export function saveBindings(bindings: Record<ShortcutId, string>) {
  try {
    const defaults = getDefaultBindings();
    const changed = Object.fromEntries(Object.entries(bindings).filter(([id, combo]) => defaults[id as ShortcutId] !== combo));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(changed));
  } catch {
    // ignore — the change still applies until the page reloads
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Current shortcut keys; updates when they are changed in Settings (also in other tabs). */
export function useShortcutBindings(): Record<ShortcutId, string> {
  const [bindings, setBindings] = useState<Record<ShortcutId, string>>(getDefaultBindings);
  useEffect(() => {
    const refresh = () => setBindings(loadBindings());
    refresh();
    const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY) refresh(); };
    window.addEventListener(CHANGE_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return bindings;
}

/** "Ctrl+Enter" → "Ctrl + Enter" for display. */
export function formatCombo(combo: string): string {
  return combo.split("+").join(" + ");
}
