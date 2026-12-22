"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { WifiOff, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ShortcutHelp } from "@/components/shortcuts/shortcut-help";
import type { PrintChoice } from "@/components/print/print-format-dialog";
import { SavePrintPanel } from "@/components/print/save-print-panel";
import { useI18n } from "@/components/providers/i18n-provider";
import { withUrduMeaning } from "@/lib/urdu-glossary";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import { PURCHASE_PAGE, formatCombo, matchesCombo, useShortcutBindings } from "@/lib/shortcuts";
import { setFocusMode, useFocusMode } from "@/lib/focus-mode";
import { ProductFormDialog } from "@/components/inventory/product-form-dialog";
import type { ProductFormInput } from "@/lib/actions/inventory";

/** Shown when a purchase has no supplier; the server saves it under this name */
const WALK_IN_SUPPLIER = "Walk-in Supplier";

/** Compact boxes on the counter-style screen (same look as the Sale Invoice). */
const BOX =
  "h-7 rounded-md bg-white px-1.5 py-0 text-sm shadow-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:bg-zinc-900 dark:focus-visible:ring-emerald-500";

/** Rate / Qty boxes in a purchase line: large digits, no border or padding around them. */
const LINE_BOX =
  "h-8 rounded-sm border-0 bg-transparent px-0.5 py-0 text-lg font-bold tabular-nums text-zinc-950 dark:text-white shadow-none selection:bg-transparent selection:text-inherit focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-emerald-500 dark:focus-visible:bg-zinc-900 dark:focus-visible:ring-emerald-500";

/** Product list columns: product · company · cost · stock, with clear space between them. */
const PICKER_COLUMNS = "grid grid-cols-[minmax(0,1fr)_minmax(120px,220px)_110px_90px] gap-x-8";

/** Columns of the purchase: wide gaps so Rate / Qty / Net value stand apart. */
const LINE_GRID = "grid items-center gap-x-6 px-3";

/** Coloured box of an empty column on the new line (like the old counter screen). */
const NEW_LINE_BOX = "block h-8 rounded-sm border-0 bg-cyan-200 dark:bg-cyan-900/60";

const noSubscribe = () => () => {};
function todayDdMmYyyy() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

export interface PurchaseEntryProduct {
  id: string;
  sku: string;
  name: string;
  category?: string | null;
  costPrice: number;
  currentStock: number;
  supplierId: string | null;
}

export interface PurchaseEntryLine {
  productId: string;
  quantity: number;
  cost: number;
}

export interface LastPurchase {
  cost: number;
  quantity: number;
  supplierName: string;
  date: Date;
  poNumber: string;
  status: string;
}

/**
 * Purchase entry, laid out and driven like the Sales screen:
 * Alt+S supplier · Tab product list · Enter Cost → Qty → done · F4 save · F1 all keys.
 */
export function PurchaseEntry({
  title,
  lastNumber,
  suppliers,
  products,
  canEditInventory = false,
  onProductSaved,
  lastPurchaseByProduct,
  supplierId,
  onSupplierChange,
  lines,
  onLinesChange,
  onSave,
  onCancel,
  isPending,
  error,
  isOnline,
  saveLabel,
}: {
  title: string;
  /** Number of the most recent purchase, shown as Last# */
  lastNumber?: string | null;
  suppliers: Array<{ id: string; name: string }>;
  products: PurchaseEntryProduct[];
  /** May add (F8) and edit (Tab in the list) products */
  canEditInventory?: boolean;
  /** A product was added or changed from this screen */
  onProductSaved?: (product: PurchaseEntryProduct) => void;
  lastPurchaseByProduct: Map<string, LastPurchase>;
  supplierId: string;
  onSupplierChange: (id: string) => void;
  lines: PurchaseEntryLine[];
  onLinesChange: (update: (prev: PurchaseEntryLine[]) => PurchaseEntryLine[]) => void;
  /** Save; with a print choice (from F4's Which print? dialog) the purchase is printed too. */
  onSave: (print?: PrintChoice) => void;
  onCancel: () => void;
  isPending: boolean;
  error: string | null;
  isOnline: boolean;
  saveLabel: string;
}) {
  const { language } = useI18n();
  const ur = language === "ur";
  const shortcuts = useShortcutBindings();
  const [expanded, toggleExpanded] = useFocusMode();
  // Reload / closing the window with lines on the purchase: the browser asks first
  const hasLines = lines.length > 0;
  useEffect(() => {
    if (!hasLines) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasLines]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [askPrint, setAskPrint] = useState(false);
  // The purchase screen always opens expanded (no side menu). F7 still shows the menu for this visit.
  useEffect(() => { setFocusMode(true); }, []);
  const todayLabel = useSyncExternalStore(noSubscribe, todayDdMmYyyy, () => "");
  // "This product has been entered at line N" — shown for a moment when a product is added again
  const [dupWarning, setDupWarning] = useState<{ productId: string; lineNumber: number } | null>(null);
  useEffect(() => {
    if (!dupWarning) return;
    const timer = setTimeout(() => setDupWarning(null), 2500);
    return () => clearTimeout(timer);
  }, [dupWarning]);

  const [supplierSearch, setSupplierSearch] = useState("");
  const [editingSupplier, setEditingSupplier] = useState(!supplierId);
  const [showSupplierList, setShowSupplierList] = useState(false);
  const [highlightedSupplier, setHighlightedSupplier] = useState(0);

  const [search, setSearch] = useState("");
  const [showProductList, setShowProductList] = useState(false);
  const [highlightedProduct, setHighlightedProduct] = useState(0);
  const [keyboardSelection, setKeyboardSelection] = useState(false);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  // Add / edit item screen: open, and which product (null = new)
  const [itemForm, setItemForm] = useState<{ productId: string | null; name: string } | null>(null);
  const justAddedRef = useRef<string | null>(null);
  // Rate / Qty being typed: the line (and NET) changes only when the box is finished (Enter / leaving it)
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // Where the cursor was before Tab opened the product list — it goes back there if the product is already added
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const supplierRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const linesRef = useRef<HTMLDivElement>(null);
  const costRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const supplier = suppliers.find((s) => s.id === supplierId) ?? null;
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const visibleLines = lines.filter((l) => l.productId && productById.has(l.productId));
  const activeLine = visibleLines.find((l) => l.productId === activeProductId) ?? visibleLines[visibleLines.length - 1] ?? null;
  const total = visibleLines.reduce((sum, l) => sum + (l.quantity || 0) * (l.cost || 0), 0);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    const named = suppliers.filter((s) => s.name !== WALK_IN_SUPPLIER);
    const list = (q ? named.filter((s) => s.name.toLowerCase().includes(q)) : named).slice(0, 50);
    // Like the walk-in customer on Sales: a purchase can be saved without a supplier
    const walkIn = { id: "", name: WALK_IN_SUPPLIER };
    return !q || WALK_IN_SUPPLIER.toLowerCase().includes(q) ? [walkIn, ...list] : list;
  }, [suppliers, supplierSearch]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? products.filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || (p.category ?? "").toLowerCase().includes(q))
      : products;
    return list.slice(0, 200);
  }, [products, search]);

  function focusField(field: HTMLInputElement | null | undefined) {
    field?.focus();
    field?.select();
  }

  function openSupplierPicker() {
    setShowProductList(false);
    setEditingSupplier(true);
    setShowSupplierList(true);
    setHighlightedSupplier(0);
    requestAnimationFrame(() => focusField(supplierRef.current));
  }

  function openProductPicker() {
    const current = document.activeElement;
    if (current instanceof HTMLElement && current !== searchRef.current && current !== document.body) {
      returnFocusRef.current = current;
    } else if (current !== searchRef.current) {
      returnFocusRef.current = null;
    }
    setShowSupplierList(false);
    setEditingSupplier(false);
    setShowProductList(true);
    focusField(searchRef.current);
  }

  function chooseSupplier(id: string) {
    onSupplierChange(id);
    setSupplierSearch("");
    setEditingSupplier(false);
    setShowSupplierList(false);
    requestAnimationFrame(() => openProductPicker());
  }

  function addProduct(product: PurchaseEntryProduct) {
    setSearch("");
    setHighlightedProduct(0);
    setKeyboardSelection(false);
    setShowProductList(false);
    const existingIndex = visibleLines.findIndex((l) => l.productId === product.id);
    if (existingIndex >= 0) {
      // Already added: only the message shows; the quantity stays and the cursor goes back to where it was
      setDupWarning({ productId: product.id, lineNumber: existingIndex + 1 });
      const back = returnFocusRef.current;
      returnFocusRef.current = null;
      requestAnimationFrame(() => {
        if (back && back.isConnected) {
          back.focus();
          if (back instanceof HTMLInputElement) back.select();
        } else {
          focusField(searchRef.current);
        }
      });
      return;
    }
    returnFocusRef.current = null;
    setActiveProductId(product.id);
    onLinesChange((prev) => [...prev.filter((l) => l.productId), { productId: product.id, quantity: 1, cost: product.costPrice ?? 0 }]);
    // The new line renders after this update; focus its cost once it exists
    setTimeout(() => focusField(costRefs.current[product.id]), 30);
  }

  /** Saved from the item screen: update the list; a new product also goes on this purchase. */
  function handleItemSaved(result: { id: string; isNew: boolean }, values: ProductFormInput) {
    const saved: PurchaseEntryProduct = {
      id: result.id,
      sku: values.sku.trim(),
      name: values.name.trim(),
      category: values.category,
      costPrice: Number(values.costPrice) || 0,
      currentStock: Math.max(0, Math.floor(Number(values.currentStock) || 0)),
      supplierId: values.supplierId ?? null,
    };
    onProductSaved?.(saved);
    setSearch("");
    if (result.isNew) {
      justAddedRef.current = saved.id;
      setActiveProductId(saved.id);
      onLinesChange((prev) => [...prev.filter((l) => l.productId), { productId: saved.id, quantity: 1, cost: saved.costPrice }]);
      setTimeout(() => focusField(costRefs.current[saved.id]), 80);
    }
    // An edited product's lines keep their typed cost; only the list shows the new details
  }

  /** ↑ / ↓ in a line: same box on the line above / below. Below the last line is the new empty line. */
  function moveToLine(productId: string, direction: -1 | 1, refs: React.RefObject<Record<string, HTMLInputElement | null>>) {
    const index = visibleLines.findIndex((l) => l.productId === productId);
    const target = visibleLines[index + direction];
    if (target) {
      setActiveProductId(target.productId);
      focusField(refs.current[target.productId]);
      refs.current[target.productId]?.scrollIntoView({ block: "nearest" });
    } else if (direction === 1) {
      setActiveProductId(null);
      setShowProductList(false);
      focusField(searchRef.current);
      searchRef.current?.scrollIntoView({ block: "nearest" });
    }
  }

  function updateLine(productId: string, patch: Partial<PurchaseEntryLine>) {
    onLinesChange((prev) => prev.map((l) => (l.productId === productId ? { ...l, ...patch } : l)));
  }

  const draftsRef = useRef<Record<string, string>>({});
  function setDraft(key: string, value: string | undefined) {
    const next = { ...draftsRef.current };
    if (value === undefined) delete next[key];
    else next[key] = value;
    draftsRef.current = next;
    setDrafts(next);
  }

  /** A Rate or Qty box is finished: put what was typed on the line. */
  function commitDraft(productId: string, field: "cost" | "quantity") {
    const key = `${field}:${productId}`;
    const draft = draftsRef.current[key];
    if (draft === undefined) return;
    setDraft(key, undefined);
    if (draft.trim() === "") return;
    if (field === "cost") {
      const parsed = Number.parseFloat(draft);
      if (Number.isFinite(parsed)) updateLine(productId, { cost: Math.max(0, parsed) });
    } else {
      const parsed = Number.parseInt(draft, 10);
      if (Number.isFinite(parsed)) updateLine(productId, { quantity: Math.max(1, parsed) });
    }
  }

  /** Before saving: put every half-typed box on its line. */
  function flushDrafts() {
    for (const key of Object.keys(draftsRef.current)) {
      const [field, productId] = key.split(":") as ["cost" | "quantity", string];
      commitDraft(productId, field);
    }
  }

  function removeLine(productId: string) {
    onLinesChange((prev) => prev.filter((l) => l.productId !== productId));
    setActiveProductId(null);
    linesRef.current?.focus();
  }

  const visibleLinesCountRef = useRef(0);
  useEffect(() => { visibleLinesCountRef.current = visibleLines.length; });

  // Latest versions of the actions for the key listener
  const actionsRef = useRef({ save: () => {}, cancel: onCancel, removeActive: () => {}, changeCost: () => {}, tab: () => {}, newProduct: () => {} });
  useEffect(() => {
    actionsRef.current = {
      // F4: save & print — first asks store name on top, Thermal or A4
      save: () => { flushDrafts(); if (!isPending && visibleLines.length > 0) setAskPrint(true); else onSave(); },
      cancel: onCancel,
      removeActive: () => { if (activeLine && !isPending) removeLine(activeLine.productId); },
      changeCost: () => { if (activeLine) focusField(costRefs.current[activeLine.productId]); },
      tab: () => {
        const highlighted = filteredProducts[highlightedProduct];
        if (showProductList && canEditInventory && highlighted) {
          setShowProductList(false);
          setItemForm({ productId: highlighted.id, name: "" });
        } else {
          openProductPicker();
        }
      },
      newProduct: () => {
        if (!canEditInventory || isPending) return;
        setShowProductList(false);
        setItemForm({ productId: null, name: search.trim() });
      },
    };
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector('[role="dialog"]')) return;
      if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        // List already open: Tab edits the highlighted product
        actionsRef.current.tab();
        return;
      }
      const run = (action: () => void) => {
        event.preventDefault();
        if (!event.repeat) action();
      };
      const actions = actionsRef.current;
      if (matchesCombo(event, shortcuts["po.save"])) run(actions.save);
      else if (matchesCombo(event, shortcuts["po.help"])) run(() => setHelpOpen(true));
      else if (matchesCombo(event, shortcuts["po.expand"])) run(toggleExpanded);
      else if (matchesCombo(event, shortcuts["po.supplier"])) run(openSupplierPicker);
      else if (matchesCombo(event, shortcuts["po.removeLine"]) || matchesCombo(event, "Alt+R")) run(actions.removeActive);
      else if (matchesCombo(event, shortcuts["po.changeCost"])) run(actions.changeCost);
      else if (matchesCombo(event, shortcuts["po.newProduct"])) run(actions.newProduct);
      else if (event.key === "Escape" && !event.defaultPrevented) {
        // Esc in a list closes the list (handled there); otherwise it leaves the purchase screen
        run(() => {
          if (visibleLinesCountRef.current === 0 || window.confirm(ur ? "خریداری اسکرین چھوڑیں؟ شامل کیے گئے آئٹم محفوظ نہیں ہوں گے۔" : "Leave this purchase? The items you added will not be saved.")) {
            actions.cancel();
          }
        });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- actions are read through actionsRef
  }, [shortcuts, toggleExpanded, ur]);

  // Start on the supplier box for a new purchase, else on the product search
  useEffect(() => {
    if (!supplierId) openSupplierPicker();
    else searchRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the screen opens
  }, []);

  const totalQty = visibleLines.reduce((sum, l) => sum + (l.quantity || 0), 0);
  const activeProduct = activeLine ? productById.get(activeLine.productId) ?? null : null;
  const activeLast = activeLine ? lastPurchaseByProduct.get(activeLine.productId) : undefined;
  const gridColumns = "minmax(240px,1fr) 140px 110px 160px";

  return (
    <div className="space-y-3" data-po-entry>
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">{error}</div>
      )}

      <fieldset disabled={isPending} className="min-w-0">
        {/* ══ Counter-style purchase invoice, laid out like the Sale Invoice ══ */}
        <div
          ref={linesRef}
          tabIndex={-1}
          className="relative flex min-h-[calc(100dvh-7rem)] flex-col md:min-h-[calc(100dvh-2rem)] overflow-hidden rounded-xl border border-zinc-200 bg-white text-sm text-zinc-900 shadow-sm outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        >
          {/* ── Top bar ── */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-indigo-700 px-3 py-1.5 text-white">
            <span>Last#: <span className="font-bold">{lastNumber ?? "—"}</span></span>
            <span className="font-bold tracking-wide">{title}</span>
            <span>Date: <span className="rounded bg-white/20 px-1.5 font-semibold">{todayLabel}</span></span>
            <button type="button" tabIndex={-1} onClick={onCancel} className="hover:underline" title="Esc">
              Esc-{ur ? "واپس" : "Back"}
            </button>
          </div>

          {/* ── Line being worked on ── */}
          <div className="flex min-h-[26px] items-center border-b border-zinc-200 bg-zinc-50 px-3 py-0.5 font-semibold dark:border-zinc-700 dark:bg-zinc-800/60">
            <span className="truncate uppercase">{activeProduct ? withUrduMeaning(activeProduct.name, language) : ""}</span>
          </div>

          {/* ── Supplier ── */}
          <div className="grid gap-x-4 gap-y-1 px-3 py-1.5 md:grid-cols-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0">{ur ? "سپلائر:" : "Supplier:"}</span>
              {!editingSupplier ? (
                <button
                  type="button"
                  onClick={openSupplierPicker}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                  title={formatCombo(shortcuts["po.supplier"])}
                >
                  <span className="min-w-0 truncate font-bold uppercase">{supplier ? withUrduMeaning(supplier.name, language) : ur ? "واک اِن سپلائر" : WALK_IN_SUPPLIER}</span>
                  <span className="shrink-0 text-xs text-zinc-500">{formatCombo(shortcuts["po.supplier"])} {ur ? "تبدیل" : "change"}</span>
                </button>
              ) : (
                <div
                  className="relative min-w-0 flex-1"
                  onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setShowSupplierList(false); }}
                >
                  <Input
                    ref={supplierRef}
                    role="combobox"
                    aria-label="Search suppliers"
                    aria-expanded={showSupplierList}
                    value={supplierSearch}
                    onChange={(e) => { setSupplierSearch(e.target.value); setHighlightedSupplier(0); setShowSupplierList(true); }}
                    onClick={() => setShowSupplierList(true)}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
                      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        event.preventDefault();
                        setShowSupplierList(true);
                        const next = Math.max(0, Math.min(filteredSuppliers.length - 1, highlightedSupplier + (event.key === "ArrowDown" ? 1 : -1)));
                        setHighlightedSupplier(next);
                        document.getElementById(`po-supplier-${next}`)?.scrollIntoView({ block: "nearest" });
                      } else if (event.key === "Enter") {
                        event.preventDefault();
                        const match = filteredSuppliers[highlightedSupplier];
                        if (match) chooseSupplier(match.id);
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        setEditingSupplier(false);
                        setShowSupplierList(false);
                      }
                    }}
                    placeholder={ur ? "سپلائر تلاش کریں · ↑ ↓ · Enter" : "Search supplier · ↑ ↓ select · Enter"}
                    className={BOX}
                  />
                  {showSupplierList && (
                    <div role="listbox" className="absolute left-0 right-0 top-full z-50 mt-0.5 max-h-64 overflow-y-auto rounded-lg border border-zinc-200 bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                      {filteredSuppliers.length === 0 ? (
                        <p className="px-2 py-3 text-center text-zinc-500">{ur ? "کوئی سپلائر نہیں ملا" : "No suppliers found"}</p>
                      ) : filteredSuppliers.map((s, index) => (
                        <div
                          key={s.id || "walk-in"}
                          id={`po-supplier-${index}`}
                          role="option"
                          aria-selected={index === highlightedSupplier}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => chooseSupplier(s.id)}
                          className={cn("cursor-pointer truncate px-2 py-1", index === highlightedSupplier ? "bg-emerald-100 dark:bg-emerald-900/40" : "hover:bg-zinc-100 dark:hover:bg-zinc-800")}
                        >
                          {withUrduMeaning(s.name, language)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ── Purchase lines ── */}
          <div className="relative flex min-h-[160px] flex-1 flex-col overflow-x-auto">
            <div className="flex min-w-[680px] flex-1 flex-col">
              <div style={{ gridTemplateColumns: gridColumns }} className={cn(LINE_GRID, "bg-zinc-200 py-1.5 text-lg font-bold tracking-wide text-zinc-900 dark:bg-zinc-800 dark:text-white")}>
                <span>{ur ? "پروڈکٹ" : "PRODUCT"}</span>
                <span className="text-right">{ur ? "ریٹ" : "RATE"}</span>
                <span className="text-center">{ur ? "تعداد" : "QTY"}</span>
                <span className="text-right">{ur ? "رقم" : "NET VALUE"}</span>
              </div>
              <div className="max-h-[calc(100dvh-340px)] min-h-[120px] flex-1 overflow-y-auto custom-scrollbar">
                {visibleLines.map((line) => {
                  const product = productById.get(line.productId)!;
                  const isActive = activeLine?.productId === line.productId;
                  const isWorking = activeProductId === line.productId;
                  return (
                    <div
                      key={line.productId}
                      onFocusCapture={() => setActiveProductId(line.productId)}
                      onPointerDown={() => setActiveProductId(line.productId)}
                      style={{ gridTemplateColumns: gridColumns }}
                      className={cn(
                        LINE_GRID, "py-0.5",
                        isWorking && "bg-sky-100 dark:bg-sky-900/40",
                        dupWarning?.productId === line.productId && "bg-purple-100 dark:bg-purple-900/40"
                      )}
                    >
                      <p className="min-w-0 truncate text-base">
                        <span className={cn("rounded px-1 font-mono font-semibold", isActive && !isWorking && "bg-emerald-100 dark:bg-emerald-900/40")}>{product.sku || "—"}</span>{" "}
                        <span className="font-bold uppercase text-zinc-950 dark:text-white">{withUrduMeaning(product.name, language)}</span>
                      </p>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        ref={(el) => { costRefs.current[line.productId] = el; }}
                        value={drafts[`cost:${line.productId}`] ?? line.cost}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setDraft(`cost:${line.productId}`, e.target.value)}
                        onBlur={() => commitDraft(line.productId, "cost")}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); moveToLine(line.productId, e.key === "ArrowUp" ? -1 : 1, costRefs); return; }
                          if (e.key === "Enter") { e.preventDefault(); commitDraft(line.productId, "cost"); focusField(qtyRefs.current[line.productId]); }
                        }}
                        className={cn(LINE_BOX, "text-right")}
                        aria-label={ur ? "لاگت" : "Unit cost"}
                      />
                      <Input
                        type="number"
                        min="1"
                        step="1"
                        ref={(el) => { qtyRefs.current[line.productId] = el; }}
                        value={drafts[`quantity:${line.productId}`] ?? line.quantity}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setDraft(`quantity:${line.productId}`, e.target.value)}
                        onBlur={() => commitDraft(line.productId, "quantity")}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); moveToLine(line.productId, e.key === "ArrowUp" ? -1 : 1, qtyRefs); return; }
                          // Line finished: go to the new empty line below for the next product
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitDraft(line.productId, "quantity");
                            setActiveProductId(null);
                            setShowProductList(false);
                            focusField(searchRef.current);
                            searchRef.current?.scrollIntoView({ block: "nearest" });
                          }
                        }}
                        className={cn(LINE_BOX, "text-center")}
                        aria-label={ur ? "مقدار" : "Quantity"}
                      />
                      <span className="text-right text-lg font-bold tabular-nums">{formatCurrency(line.quantity * line.cost)}</span>
                    </div>
                  );
                })}

                {/* New line: type here to add a product (Enter on Qty lands here) */}
                <div
                  className={cn(
                    "flex min-w-0 gap-2",
                    showProductList
                      ? "fixed inset-0 z-50 flex-col bg-white p-4 dark:bg-zinc-950"
                      : cn(LINE_GRID, "relative py-1 focus-within:bg-sky-100 dark:focus-within:bg-sky-900/40")
                  )}
                  style={showProductList ? undefined : { gridTemplateColumns: gridColumns }}
                  onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setShowProductList(false); }}
                >
                  {/* Product cell: number + search box (the list view lays these out by itself) */}
                  <div className={showProductList ? "contents" : "flex min-w-0 items-center gap-2"}>
                  <div className="flex shrink-0 items-center justify-between gap-2">
                    <span className={cn("shrink-0", showProductList ? "text-base font-bold" : "w-8 text-xs text-zinc-500")}>{showProductList ? (ur ? "پروڈکٹ:" : "Product:") : `${visibleLines.length + 1}.`}</span>
                    {showProductList && (
                      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => setShowProductList(false)} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label={ur ? "بند کریں" : "Close"}>
                        Esc <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <Input
                    ref={searchRef}
                    role="combobox"
                    aria-label="Search products"
                    aria-expanded={showProductList}
                    value={search}
                    onChange={(e) => { setSearch(e.target.value); setHighlightedProduct(0); setKeyboardSelection(false); setShowProductList(true); }}
                    onClick={() => setShowProductList(true)}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
                      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        event.preventDefault();
                        // List closed: ↑ goes up to the last line, ↓ stays here
                        if (!showProductList) {
                          const last = visibleLines[visibleLines.length - 1];
                          if (event.key === "ArrowUp" && last) {
                            setActiveProductId(last.productId);
                            focusField(costRefs.current[last.productId]);
                          }
                          return;
                        }
                        const next = Math.max(0, Math.min(filteredProducts.length - 1, highlightedProduct + (event.key === "ArrowDown" ? 1 : -1)));
                        setHighlightedProduct(next);
                        setKeyboardSelection(true);
                        document.getElementById(`po-product-${next}`)?.scrollIntoView({ block: "nearest" });
                      } else if (event.key === "Enter") {
                        event.preventDefault();
                        // Only Tab (or typing) opens the product list; Enter does not
                        if (!showProductList) return;
                        const match = filteredProducts[highlightedProduct];
                        if (match) addProduct(match);
                      } else if (event.key === "Escape" && showProductList) {
                        event.preventDefault();
                        setSearch("");
                        setShowProductList(false);
                      }
                    }}
                    placeholder={ur ? "نئی لائن — پروڈکٹ کا نام یا کوڈ لکھیں" : "New line — type product name or code"}
                    className={cn(BOX, !showProductList && cn(NEW_LINE_BOX, "h-8 max-w-md text-base font-semibold"))}
                  />
                  </div>
                  {/* Empty boxes of the new line, one per column */}
                  {!showProductList && (
                    <>
                      <span aria-hidden="true" className={NEW_LINE_BOX} />
                      <span aria-hidden="true" className={NEW_LINE_BOX} />
                      <span aria-hidden="true" className={NEW_LINE_BOX} />
                    </>
                  )}
                  {showProductList && (
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
                      {filteredProducts.length === 0 ? (
                        <p className="py-4 text-center text-zinc-500">{ur ? "کوئی پروڈکٹ نہیں ملی۔" : "No products matched this search."}</p>
                      ) : (
                        <>
                          <div className={cn(PICKER_COLUMNS, "bg-zinc-100 px-2 py-1 text-xs font-bold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300")}>
                            <span>{ur ? "پروڈکٹ" : "PRODUCT"}</span>
                            <span>{ur ? "کمپنی" : "COMPANY"}</span>
                            <span className="text-right">{ur ? "لاگت" : "COST"}</span>
                            <span className="text-right">{ur ? "اسٹاک" : "STOCK"}</span>
                          </div>
                          <div role="listbox" className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
                            {filteredProducts.map((p, index) => (
                              <div
                                key={p.id}
                                id={`po-product-${index}`}
                                role="option"
                                aria-selected={index === highlightedProduct}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => addProduct(p)}
                                className={cn(
                                  PICKER_COLUMNS,
                                  "cursor-pointer items-center border-b border-zinc-100 px-2 py-1 dark:border-zinc-800",
                                  keyboardSelection && index === highlightedProduct ? "bg-emerald-100 dark:bg-emerald-900/40" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
                                )}
                              >
                                <p className="truncate">
                                  <span className="font-mono">{p.sku}</span>{" "}
                                  <span className="font-bold uppercase">{withUrduMeaning(p.name, language)}</span>
                                </p>
                                <span className="truncate text-zinc-600 dark:text-zinc-300">{p.category ? withUrduMeaning(p.category, language) : "—"}</span>
                                <span className="text-right font-bold tabular-nums">{formatCurrency(p.costPrice)}</span>
                                <span className="text-right font-bold tabular-nums">{p.currentStock}</span>
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Same product entered twice: say on which line it already is */}
            {dupWarning && (
              <div role="alert" className="pointer-events-none absolute left-1/2 top-8 z-40 w-[min(92%,560px)] -translate-x-1/2 rounded-lg border-2 border-purple-300 bg-purple-600 px-4 py-2 text-white shadow-[6px_6px_0_rgba(0,0,0,0.6)]">
                {ur
                  ? `یہ پروڈکٹ پہلے ہی درج ہے... لائن ${dupWarning.lineNumber} پر`
                  : `This Product Code Has Been Entered... AT ${dupWarning.lineNumber}`}
              </div>
            )}
          </div>

          {/* ── F4: save? print? printer? title? — boxes at the bottom of the purchase ── */}
          {askPrint && (
            <div className="relative">
              <SavePrintPanel
                what="purchase"
                ur={ur}
                onCancel={() => { setAskPrint(false); focusField(searchRef.current); }}
                onDone={(print) => { setAskPrint(false); onSave(print ?? undefined); }}
              />
            </div>
          )}

          {/* ── Totals ── */}
          <div className="mt-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-1 bg-amber-100 px-3 py-1.5 font-bold text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">
            <span>{ur ? "آئٹم" : "ITEMS"}= <span className="text-zinc-900 dark:text-zinc-100">{visibleLines.length}</span></span>
            <span>QTY= <span className="text-zinc-900 dark:text-zinc-100">{totalQty}</span></span>
            <span className="text-base">NET= <span className="text-zinc-900 dark:text-zinc-100">{formatCurrency(total)}</span></span>
          </div>

          {!isOnline && (
            <div className="flex items-center gap-1 bg-amber-50 px-3 py-0.5 font-bold text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              {ur ? "آف لائن — PO لوکل محفوظ ہو گا اور بعد میں sync ہو گا" : "OFFLINE — PO will be saved locally and synced later"}
            </div>
          )}

          {/* ── Info row of the current line: last purchase · stock ── */}
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 bg-zinc-100 px-3 py-1 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
              <span>
                {ur ? "پچھلی خریداری:" : "Last bought:"}{" "}
                {!activeLine ? null : activeLast ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => updateLine(activeLine.productId, { cost: activeLast.cost })}
                    title={`${activeLast.poNumber} · ${activeLast.status} — ${ur ? "یہ قیمت لگائیں" : "click to use this price"}`}
                    className="hover:underline"
                  >
                    <strong>{formatCurrency(activeLast.cost)}</strong> × {activeLast.quantity} · {withUrduMeaning(activeLast.supplierName, language)} · {ur ? "بتاریخ" : "on"} <strong>{formatDate(activeLast.date)}</strong>
                  </button>
                ) : (
                  <span className="text-zinc-500">{ur ? "پہلی خریداری" : "first time"}</span>
                )}
              </span>
              <span>{ur ? "دستیاب اسٹاک" : "Stock Available"} ⟶ <span className="font-bold">{activeProduct ? activeProduct.currentStock : ""}</span></span>
            </div>

          {/* ── Function keys ── */}
          <div className="flex flex-wrap items-center gap-x-1 border-t border-zinc-200 bg-zinc-50 px-1 py-1 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300">
            {[
              { key: formatCombo(shortcuts["po.help"]), label: ur ? "کیز" : "Help Keys", onClick: () => setHelpOpen(true) },
              { key: "Tab", label: ur ? "پروڈکٹ" : "Products", onClick: openProductPicker },
              { key: formatCombo(shortcuts["po.supplier"]), label: ur ? "سپلائر" : "Supplier", onClick: openSupplierPicker },
              { key: formatCombo(shortcuts["po.expand"]), label: expanded ? (ur ? "مینو" : "Menu") : (ur ? "بڑی اسکرین" : "Expand"), onClick: toggleExpanded },
              ...(canEditInventory ? [{ key: formatCombo(shortcuts["po.newProduct"]), label: ur ? "نیا آئٹم" : "New Item", onClick: () => actionsRef.current.newProduct() }] : []),
              { key: "Esc", label: ur ? "واپس" : "Exit", onClick: onCancel },
            ].map((item) => (
              <button key={item.key + item.label} type="button" tabIndex={-1} onClick={item.onClick} className="rounded px-2 py-0.5 hover:bg-zinc-200 dark:hover:bg-zinc-700">
                <span className="font-bold">{item.key}</span>-{item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setAskPrint(true)}
              disabled={isPending || visibleLines.length === 0}
              className="ml-auto rounded-lg bg-emerald-600 px-4 py-1 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {formatCombo(shortcuts["po.save"])}-{saveLabel}
            </button>
          </div>
        </div>
      </fieldset>

      <ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} page={PURCHASE_PAGE} />

      {canEditInventory && (
        <ProductFormDialog
          open={itemForm !== null}
          onOpenChange={(open) => {
            if (open) return;
            const wasEditing = itemForm?.productId ?? null;
            setItemForm(null);
            if (justAddedRef.current) { justAddedRef.current = null; return; }
            // Back to the product list after an edit, else to the new line
            if (wasEditing) requestAnimationFrame(() => openProductPicker());
            else requestAnimationFrame(() => focusField(searchRef.current));
          }}
          product={itemForm?.productId ? { id: itemForm.productId } : null}
          suppliers={suppliers.filter((s) => s.name !== WALK_IN_SUPPLIER)}
          initialName={itemForm?.name ?? ""}
          onSuccess={(result, values) => handleItemSaved(result, values)}
        />
      )}
    </div>
  );
}
