import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

/**
 * Keyboard shortcuts used in the app.
 *
 * Shortcuts marked `editable` can be changed by the user on Settings → Keyboard Shortcuts.
 * Changes are kept in this browser (localStorage), so each counter/PC can have its own keys.
 */

export type ShortcutId =
  | "app.palette"
  | "app.fullscreen"
  | "app.sidebar"
  | "app.search"
  | "app.new"
  | "app.expand"
  | "cashier.help"
  | "cashier.checkout"
  | "cashier.holdBill"
  | "cashier.heldBills"
  | "cashier.customer"
  | "cashier.removeLine"
  | "cashier.changeRate"
  | "cashier.paidNow"
  | "cashier.showProfit"
  | "cashier.showCost"
  | "cashier.showPrevious"
  | "cashier.expand"
  | "cashier.purchase"
  | "cashier.newProduct"
  | "po.help"
  | "po.new"
  | "po.save"
  | "po.supplier"
  | "po.removeLine"
  | "po.changeCost"
  | "po.newProduct"
  | "po.expand";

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

export const SALE_PAGE = { en: "Create Sale", ur: "سیل بنائیں" };
export const PURCHASE_PAGE = { en: "Purchase (PO)", ur: "خریداری (PO)" };
export const EVERYWHERE = { en: "Everywhere", ur: "ہر جگہ" };

export const EDITABLE_SHORTCUTS: ShortcutDefinition[] = [
  { id: "app.palette", page: EVERYWHERE, label: { en: "Go to any page / command (type to find)", ur: "کسی بھی صفحے / کام پر جائیں (لکھ کر تلاش کریں)" }, defaultCombo: "Ctrl+K" },
  { id: "app.fullscreen", page: EVERYWHERE, label: { en: "Full screen on / off (like a desktop program)", ur: "فل اسکرین آن / آف (ڈیسک ٹاپ پروگرام کی طرح)" }, defaultCombo: "Alt+Enter" },
  { id: "app.sidebar", page: EVERYWHERE, label: { en: "Go to the side menu (↑ ↓ then Enter)", ur: "سائیڈ مینو پر جائیں (↑ ↓ پھر Enter)" }, defaultCombo: "Alt+M" },
  { id: "app.search", page: EVERYWHERE, label: { en: "Go to the search box of this page", ur: "اس صفحے کے سرچ باکس پر جائیں" }, defaultCombo: "Ctrl+F" },
  { id: "app.new", page: EVERYWHERE, label: { en: "New / Add on this page (new product, customer, expense …)", ur: "اس صفحے پر نیا / شامل کریں (نئی پروڈکٹ، کسٹمر، خرچہ …)" }, defaultCombo: "Alt+N" },
  { id: "app.expand", page: EVERYWHERE, label: { en: "Hide / show the side menu and top bar (more room)", ur: "سائیڈ مینو اور اوپر والی پٹی چھپائیں / دکھائیں" }, defaultCombo: "Ctrl+B" },

  { id: "cashier.help", page: SALE_PAGE, label: { en: "Show all keys (this list)", ur: "تمام کیز دکھائیں" }, defaultCombo: "F1" },
  { id: "cashier.holdBill", page: SALE_PAGE, label: { en: "Save bill in memory (hold)", ur: "بل میموری میں محفوظ کریں (ہولڈ)" }, defaultCombo: "F2" },
  { id: "cashier.heldBills", page: SALE_PAGE, label: { en: "Recall bill from memory (held bills)", ur: "میموری سے بل واپس لائیں (ہولڈ بلز)" }, defaultCombo: "F3" },
  { id: "cashier.checkout", page: SALE_PAGE, label: { en: "Save bill & print (asks store name, Thermal or A4)", ur: "بل محفوظ اور پرنٹ (اسٹور کا نام، تھرمل یا A4 پوچھے گا)" }, defaultCombo: "F4" },
  { id: "cashier.expand", page: SALE_PAGE, label: { en: "Expand screen (hide / show side menu)", ur: "اسکرین بڑی کریں (سائیڈ مینو چھپائیں / دکھائیں)" }, defaultCombo: "F7" },
  { id: "cashier.purchase", page: SALE_PAGE, label: { en: "Go to Purchase (Esc comes back to this bill)", ur: "خریداری پر جائیں (Esc سے اسی بل پر واپس)" }, defaultCombo: "F6" },
  { id: "cashier.customer", page: SALE_PAGE, label: { en: "Change customer (bill header)", ur: "کسٹمر تبدیل کریں (بل ہیڈر)" }, defaultCombo: "Alt+H" },
  { id: "cashier.removeLine", page: SALE_PAGE, label: { en: "Remove the selected line (Alt + R also works)", ur: "منتخب لائن ہٹائیں (Alt + R بھی)" }, defaultCombo: "Ctrl+R" },
  { id: "cashier.changeRate", page: SALE_PAGE, label: { en: "Change rate of the selected line", ur: "منتخب لائن کا ریٹ تبدیل کریں" }, defaultCombo: "Alt+C" },
  { id: "cashier.paidNow", page: SALE_PAGE, label: { en: "Go to amount paid now", ur: "ادا شدہ رقم پر جائیں" }, defaultCombo: "Alt+A" },
  { id: "cashier.showProfit", page: SALE_PAGE, label: { en: "Show / hide profit", ur: "منافع دکھائیں / چھپائیں" }, defaultCombo: "Alt+P" },
  { id: "cashier.showCost", page: SALE_PAGE, label: { en: "Show / hide cost price (in the Pack row)", ur: "لاگت دکھائیں / چھپائیں (پیک والی لائن میں)" }, defaultCombo: "Alt+I" },
  { id: "cashier.showPrevious", page: SALE_PAGE, label: { en: "Show / hide customer's last rate", ur: "کسٹمر کا پچھلا ریٹ دکھائیں / چھپائیں" }, defaultCombo: "Alt+L" },
  { id: "cashier.newProduct", page: SALE_PAGE, label: { en: "New item (add a product)", ur: "نیا آئٹم (پروڈکٹ شامل کریں)" }, defaultCombo: "F8" },

  { id: "po.help", page: PURCHASE_PAGE, label: { en: "Show all keys (this list)", ur: "تمام کیز دکھائیں" }, defaultCombo: "F1" },
  { id: "po.new", page: PURCHASE_PAGE, label: { en: "New purchase", ur: "نئی خریداری" }, defaultCombo: "F2" },
  { id: "po.save", page: PURCHASE_PAGE, label: { en: "Save purchase & print (stock is added; asks store name, Thermal or A4)", ur: "خریداری محفوظ اور پرنٹ (اسٹاک شامل؛ اسٹور کا نام، تھرمل یا A4 پوچھے گا)" }, defaultCombo: "F4" },
  { id: "po.expand", page: PURCHASE_PAGE, label: { en: "Expand screen (hide / show side menu)", ur: "اسکرین بڑی کریں (سائیڈ مینو چھپائیں / دکھائیں)" }, defaultCombo: "F7" },
  { id: "po.supplier", page: PURCHASE_PAGE, label: { en: "Change supplier", ur: "سپلائر تبدیل کریں" }, defaultCombo: "Alt+S" },
  { id: "po.removeLine", page: PURCHASE_PAGE, label: { en: "Remove the selected line (Alt + R also works)", ur: "منتخب لائن ہٹائیں (Alt + R بھی)" }, defaultCombo: "Ctrl+R" },
  { id: "po.changeCost", page: PURCHASE_PAGE, label: { en: "Change cost of the selected line", ur: "منتخب لائن کی لاگت تبدیل کریں" }, defaultCombo: "Alt+C" },
  { id: "po.newProduct", page: PURCHASE_PAGE, label: { en: "New item (add a product)", ur: "نیا آئٹم (پروڈکٹ شامل کریں)" }, defaultCombo: "F8" },
];

export const FIXED_SHORTCUTS: FixedShortcut[] = [
  { page: SALE_PAGE, keys: "Tab", label: { en: "Open the product list · in the open list: edit the highlighted product", ur: "پروڈکٹ لسٹ کھولیں · کھلی لسٹ میں: منتخب پروڈکٹ میں ترمیم" } },
  { page: SALE_PAGE, keys: "↑ / ↓", label: { en: "Move through product / customer list · in the bill: line above / below", ur: "پروڈکٹ / کسٹمر لسٹ میں اوپر نیچے · بل میں: اوپر / نیچے والی لائن" } },
  { page: SALE_PAGE, keys: "Enter", label: { en: "Add the highlighted product (or create a new one if nothing matches)", ur: "منتخب پروڈکٹ شامل کریں (یا نئی بنائیں اگر کچھ نہ ملے)" } },
  { page: SALE_PAGE, keys: "Enter", label: { en: "In a cart line: Price → Qty → Discount → new line", ur: "کارٹ لائن میں: قیمت ← مقدار ← ڈسکاؤنٹ ← نئی لائن" } },
  { page: SALE_PAGE, keys: "Ctrl + Enter", label: { en: "Save bill & print (same as F4)", ur: "بل محفوظ اور پرنٹ (F4 کی طرح)" } },
  { page: SALE_PAGE, keys: "Esc", label: { en: "Close the list / cancel a cost change", ur: "لسٹ بند کریں / لاگت کی تبدیلی منسوخ" } },
  { page: PURCHASE_PAGE, keys: "Tab", label: { en: "Open the product list · in the open list: edit the highlighted product", ur: "پروڈکٹ لسٹ کھولیں · کھلی لسٹ میں: منتخب پروڈکٹ میں ترمیم" } },
  { page: PURCHASE_PAGE, keys: "↑ / ↓", label: { en: "Move through product / supplier list · in the bill: line above / below", ur: "پروڈکٹ / سپلائر لسٹ میں اوپر نیچے · بل میں: اوپر / نیچے والی لائن" } },
  { page: PURCHASE_PAGE, keys: "Enter", label: { en: "Add the highlighted product · in a line: Cost → Qty → new line", ur: "منتخب پروڈکٹ شامل کریں · لائن میں: لاگت ← مقدار ← نئی لائن" } },
  { page: PURCHASE_PAGE, keys: "Esc", label: { en: "Close the list / leave the purchase screen", ur: "لسٹ بند کریں / خریداری اسکرین سے باہر" } },
  { page: EVERYWHERE, keys: "F1", label: { en: "List of keys for this page", ur: "اس صفحے کی کیز کی لسٹ" } },
  { page: EVERYWHERE, keys: "Alt + 1 … 9, 0", label: { en: "Open the page at that number in the side menu (Linux: Ctrl + Alt + number)", ur: "سائیڈ مینو میں اس نمبر والا صفحہ کھولیں (لینکس: Ctrl + Alt + نمبر)" } },
  { page: EVERYWHERE, keys: "Ctrl + Shift + 1 … 0", label: { en: "Same as F1 … F10 — for laptops where F-keys need Fn", ur: "F1 … F10 کی جگہ — لیپ ٹاپ جہاں F کیز کے لیے Fn دبانا پڑے" } },
  { page: EVERYWHERE, keys: "↑ / ↓", label: { en: "In a list / table: row above / below", ur: "لسٹ / ٹیبل میں: اوپر / نیچے والی لائن" } },
  { page: EVERYWHERE, keys: "← / →", label: { en: "In a table row: move between its buttons", ur: "ٹیبل لائن میں: اس کے بٹنوں میں آگے پیچھے" } },
  { page: EVERYWHERE, keys: "Enter", label: { en: "Open the selected row / press the selected button", ur: "منتخب لائن کھولیں / منتخب بٹن دبائیں" } },
  { page: EVERYWHERE, keys: "Home / End", label: { en: "In a table: first / last row", ur: "ٹیبل میں: پہلی / آخری لائن" } },
  { page: EVERYWHERE, keys: "PgDn / PgUp", label: { en: "Next / previous page of the table", ur: "ٹیبل کا اگلا / پچھلا صفحہ" } },
  { page: EVERYWHERE, keys: "Tab / Shift + Tab", label: { en: "Next / previous box or button", ur: "اگلا / پچھلا باکس یا بٹن" } },
  { page: EVERYWHERE, keys: "Esc", label: { en: "Close the open window / help panel · leave the search box", ur: "کھلی ونڈو / مدد بند کریں · سرچ باکس سے باہر" } },
];

/** Every key for one page, in the order shown on the F1 help screen. */
export function shortcutsForPage(page: { en: string }, bindings: Record<ShortcutId, string>) {
  return [
    ...EDITABLE_SHORTCUTS.filter((s) => s.page.en === page.en).map((s) => ({ keys: formatCombo(bindings[s.id]), label: s.label })),
    ...FIXED_SHORTCUTS.filter((s) => s.page.en === page.en).map((s) => ({ keys: s.keys, label: s.label })),
  ];
}

/** Keys the browser keeps for itself — they cannot be used as shortcuts. */
// Ctrl+R is not here: on the Sale / Purchase screens it removes the selected line (the page never reloads there)
const RESERVED = new Set(["F5", "F11", "F12", "Ctrl+W", "Ctrl+T", "Ctrl+N", "Ctrl+L", "Ctrl+P", "Ctrl+Tab", "Alt+F4", "Alt+D", "Alt+E", "Alt+F", "Ctrl+Shift+I", "Ctrl+Shift+J"]);

// v2: the sale keys were re-mapped to match the old counter software (F2 hold, F3 recall, F4 save …)
const STORAGE_KEY = "lumina.shortcuts.v2";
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

/** Pages where a reload would throw away the bill being typed: Ctrl+R / F5 never reload them. */
export function isBillScreen(pathname: string) {
  return pathname === "/cashier" || pathname === "/purchase-orders";
}

/** Why a combo cannot be used, or null if it is fine. */
export function validateCombo(combo: string, id: ShortcutId, bindings: Record<ShortcutId, string>): string | null {
  if (/^Alt\+[0-9]$/.test(combo)) return "Alt + number keys open the pages of the side menu.";
  if (RESERVED.has(combo)) return "This key is used by the browser.";
  if (combo === "Ctrl+R" && !id.endsWith(".removeLine")) return "Ctrl + R reloads the page — only Remove line may use it.";
  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(combo.split("+").pop() ?? "");
  const hasModifier = /^(Ctrl|Alt)\+/.test(combo);
  if (!isFunctionKey && !hasModifier) return "Use an F-key (F1–F12) or hold Ctrl / Alt with a key, so normal typing still works.";
  // The same key may do different jobs on different pages (F4 saves a sale and a purchase)
  // Keys for "Everywhere" must not clash with any page; page keys must not clash with "Everywhere"
  const page = EDITABLE_SHORTCUTS.find((s) => s.id === id)?.page.en;
  const clash = EDITABLE_SHORTCUTS.find((s) => s.id !== id && bindings[s.id] === combo
    && (s.page.en === page || s.page.en === EVERYWHERE.en || page === EVERYWHERE.en));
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
