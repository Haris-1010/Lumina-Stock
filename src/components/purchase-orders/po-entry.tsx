"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, History, Keyboard, Maximize2, Minimize2, Search, Trash2, Truck, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ShortcutHelp } from "@/components/shortcuts/shortcut-help";
import { useI18n } from "@/components/providers/i18n-provider";
import { withUrduMeaning } from "@/lib/urdu-glossary";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import { PURCHASE_PAGE, formatCombo, matchesCombo, useShortcutBindings } from "@/lib/shortcuts";
import { useFocusMode } from "@/lib/focus-mode";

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
  suppliers,
  products,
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
  suppliers: Array<{ id: string; name: string }>;
  products: PurchaseEntryProduct[];
  lastPurchaseByProduct: Map<string, LastPurchase>;
  supplierId: string;
  onSupplierChange: (id: string) => void;
  lines: PurchaseEntryLine[];
  onLinesChange: (update: (prev: PurchaseEntryLine[]) => PurchaseEntryLine[]) => void;
  onSave: () => void;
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
  const [helpOpen, setHelpOpen] = useState(false);

  const [supplierSearch, setSupplierSearch] = useState("");
  const [editingSupplier, setEditingSupplier] = useState(!supplierId);
  const [showSupplierList, setShowSupplierList] = useState(false);
  const [highlightedSupplier, setHighlightedSupplier] = useState(0);

  const [search, setSearch] = useState("");
  const [showProductList, setShowProductList] = useState(false);
  const [highlightedProduct, setHighlightedProduct] = useState(0);
  const [keyboardSelection, setKeyboardSelection] = useState(false);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);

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
    return (q ? suppliers.filter((s) => s.name.toLowerCase().includes(q)) : suppliers).slice(0, 50);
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
    setShowSupplierList(false);
    if (supplierId) setEditingSupplier(false);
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
    setActiveProductId(product.id);
    onLinesChange((prev) => {
      const clean = prev.filter((l) => l.productId);
      const existing = clean.find((l) => l.productId === product.id);
      if (existing) return clean.map((l) => (l.productId === product.id ? { ...l, quantity: l.quantity + 1 } : l));
      return [...clean, { productId: product.id, quantity: 1, cost: product.costPrice ?? 0 }];
    });
    setSearch("");
    setHighlightedProduct(0);
    setKeyboardSelection(false);
    setShowProductList(false);
    // The new line renders after this update; focus its cost once it exists
    setTimeout(() => focusField(costRefs.current[product.id]), 30);
  }

  function updateLine(productId: string, patch: Partial<PurchaseEntryLine>) {
    onLinesChange((prev) => prev.map((l) => (l.productId === productId ? { ...l, ...patch } : l)));
  }

  function removeLine(productId: string) {
    onLinesChange((prev) => prev.filter((l) => l.productId !== productId));
    setActiveProductId(null);
    linesRef.current?.focus();
  }

  const visibleLinesCountRef = useRef(0);
  useEffect(() => { visibleLinesCountRef.current = visibleLines.length; });

  // Latest versions of the actions for the key listener
  const actionsRef = useRef({ save: onSave, cancel: onCancel, removeActive: () => {}, changeCost: () => {} });
  useEffect(() => {
    actionsRef.current = {
      save: onSave,
      cancel: onCancel,
      removeActive: () => { if (activeLine && !isPending) removeLine(activeLine.productId); },
      changeCost: () => { if (activeLine) focusField(costRefs.current[activeLine.productId]); },
    };
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector('[role="dialog"]')) return;
      if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        openProductPicker();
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
      else if (matchesCombo(event, shortcuts["po.removeLine"])) run(actions.removeActive);
      else if (matchesCombo(event, shortcuts["po.changeCost"])) run(actions.changeCost);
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

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={isPending} className="h-8 gap-1 rounded-lg px-2 text-xs" title="Esc">
            <ArrowLeft className="h-4 w-4" />
            {ur ? "واپس" : "Back"}
          </Button>
          <h2 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">{title}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setHelpOpen(true)} className="h-8 gap-1.5 rounded-lg text-xs">
            <Keyboard className="h-3.5 w-3.5" />
            {ur ? "کیز" : "Keys"} ({formatCombo(shortcuts["po.help"])})
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={toggleExpanded} className="hidden h-8 gap-1.5 rounded-lg text-xs md:inline-flex" title={formatCombo(shortcuts["po.expand"])}>
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            {expanded ? (ur ? "چھوٹا کریں" : "Exit full screen") : (ur ? "بڑا کریں" : "Expand")}
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">{error}</div>
      )}

      <fieldset disabled={isPending} className="min-w-0 space-y-3">
        <div className="grid gap-2.5 md:grid-cols-2">
          {/* ── Supplier ─────────────────────────────────────────────── */}
          <div className="h-[84px] space-y-1 rounded-xl border border-zinc-200/70 bg-zinc-50/60 p-2 dark:border-zinc-700/60 dark:bg-zinc-800/30">
            <p className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <Truck className="h-3.5 w-3.5" />
              {ur ? "سپلائر" : "Supplier"} <span className="text-zinc-400">({formatCombo(shortcuts["po.supplier"])})</span>
            </p>
            {supplier && !editingSupplier ? (
              <button
                type="button"
                onClick={openSupplierPicker}
                className="flex w-full items-center justify-between rounded-lg border border-zinc-200 bg-white px-3 py-2 text-left text-sm font-medium text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                <span className="truncate">{withUrduMeaning(supplier.name, language)}</span>
                <span className="text-xs text-zinc-400">{ur ? "تبدیل" : "change"}</span>
              </button>
            ) : (
              <div
                className="relative"
                onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setShowSupplierList(false); }}
              >
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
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
                    } else if (event.key === "Escape" && supplierId) {
                      event.preventDefault();
                      setEditingSupplier(false);
                      setShowSupplierList(false);
                    }
                  }}
                  placeholder={ur ? "سپلائر تلاش کریں · ↑ ↓ · Enter" : "Search supplier · ↑ ↓ select · Enter"}
                  className="h-8 pl-9 text-sm"
                />
                {showSupplierList && (
                  <div role="listbox" className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                    {filteredSuppliers.length === 0 ? (
                      <p className="px-2 py-3 text-center text-sm text-zinc-400">{ur ? "کوئی سپلائر نہیں ملا" : "No suppliers found"}</p>
                    ) : filteredSuppliers.map((s, index) => (
                      <div
                        key={s.id}
                        id={`po-supplier-${index}`}
                        role="option"
                        aria-selected={index === highlightedSupplier}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => chooseSupplier(s.id)}
                        className={cn("cursor-pointer truncate rounded-md px-2 py-1 text-sm", index === highlightedSupplier ? "bg-emerald-100 dark:bg-emerald-900/40" : "hover:bg-zinc-100 dark:hover:bg-zinc-800")}
                      >
                        {withUrduMeaning(s.name, language)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── Product picker ───────────────────────────────────────── */}
          <div
            className="relative h-[84px] rounded-xl border border-zinc-200/70 bg-zinc-50/60 p-2 dark:border-zinc-700/60 dark:bg-zinc-800/30"
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setShowProductList(false); }}
          >
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{ur ? "پروڈکٹ (Tab)" : "Product picker (Tab)"}</span>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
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
                    if (!showProductList) { setShowProductList(true); return; }
                    const next = Math.max(0, Math.min(filteredProducts.length - 1, highlightedProduct + (event.key === "ArrowDown" ? 1 : -1)));
                    setHighlightedProduct(next);
                    setKeyboardSelection(true);
                    document.getElementById(`po-product-${next}`)?.scrollIntoView({ block: "nearest" });
                  } else if (event.key === "Enter") {
                    event.preventDefault();
                    if (!showProductList) { setShowProductList(true); return; }
                    const match = filteredProducts[highlightedProduct];
                    if (match) addProduct(match);
                  } else if (event.key === "Escape" && showProductList) {
                    event.preventDefault();
                    setSearch("");
                    setShowProductList(false);
                  }
                }}
                placeholder={ur ? "نام یا SKU تلاش کریں · ↑ ↓ · Enter شامل" : "Search name or SKU · ↑ ↓ select · Enter add"}
                className="h-8 rounded-xl pl-9 text-sm"
              />
            </div>
            {showProductList && (
              <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                {filteredProducts.length === 0 ? (
                  <p className="py-4 text-center text-sm text-zinc-400">{ur ? "کوئی پروڈکٹ نہیں ملی۔" : "No products matched this search."}</p>
                ) : (
                  <>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto_64px] gap-3 border-b border-zinc-100 px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400 dark:border-zinc-800">
                      <span>{ur ? "پروڈکٹ" : "Product"}</span>
                      <span className="text-right">{ur ? "لاگت" : "Cost"}</span>
                      <span className="text-right">{ur ? "اسٹاک" : "Stock"}</span>
                    </div>
                    <div role="listbox" className="max-h-[440px] overflow-y-auto pr-1 custom-scrollbar">
                      {filteredProducts.map((p, index) => (
                        <div
                          key={p.id}
                          id={`po-product-${index}`}
                          role="option"
                          aria-selected={index === highlightedProduct}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => addProduct(p)}
                          className={cn(
                            "grid cursor-pointer grid-cols-[minmax(0,1fr)_auto_64px] items-center gap-3 rounded-md px-2 py-1 text-sm",
                            keyboardSelection && index === highlightedProduct ? "bg-emerald-100 dark:bg-emerald-900/40" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          )}
                        >
                          <p className="truncate">
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100">{withUrduMeaning(p.name, language)}</span>
                            <span className="ml-2 text-xs text-zinc-500 dark:text-zinc-400"><span className="font-mono">{p.sku}</span>{p.category ? ` · ${withUrduMeaning(p.category, language)}` : ""}</span>
                          </p>
                          <span className="text-right font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{formatCurrency(p.costPrice)}</span>
                          <span className="text-right text-xs font-semibold tabular-nums text-zinc-600 dark:text-zinc-400">{p.currentStock}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ── Purchase lines ─────────────────────────────────────────── */}
        <div ref={linesRef} tabIndex={-1} className="overflow-hidden rounded-2xl border border-zinc-200/60 bg-white/80 shadow-sm outline-none dark:border-zinc-700/60 dark:bg-zinc-900/80">
          <div className="flex items-center gap-2 border-b border-zinc-100 bg-zinc-50/80 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-800/40">
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{ur ? "خریداری آئٹمز" : "Purchase items"}</span>
            {visibleLines.length > 0 && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">{visibleLines.length}</span>}
          </div>
          <div className="space-y-2.5 p-2.5">
            {visibleLines.length === 0 ? (
              <p className="rounded-xl border border-zinc-100 bg-zinc-50/60 p-4 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/30 dark:text-zinc-400">
                {ur ? "ابھی کوئی آئٹم نہیں — پروڈکٹ لسٹ کے لیے Tab دبائیں۔" : "No items yet — press Tab for the product list."}
              </p>
            ) : (
              <div className="max-h-[calc(100dvh-320px)] min-h-[120px] overflow-auto pr-1.5 custom-scrollbar">
                <div className="min-w-[680px] space-y-1">
                  <div className="grid grid-cols-[minmax(180px,1fr)_minmax(150px,220px)_110px_90px_120px_32px] items-center gap-2 px-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                    <span>{ur ? "پروڈکٹ" : "Product"}</span>
                    <span>{ur ? "آخری خریداری" : "Last purchase"}</span>
                    <span className="text-center">{ur ? "لاگت" : "Cost"}</span>
                    <span className="text-center">{ur ? "مقدار" : "Qty"}</span>
                    <span className="text-right">{ur ? "کل" : "Total"}</span>
                    <span />
                  </div>
                  {visibleLines.map((line) => {
                    const product = productById.get(line.productId)!;
                    const last = lastPurchaseByProduct.get(line.productId);
                    const isActive = activeLine?.productId === line.productId;
                    return (
                      <div
                        key={line.productId}
                        onFocusCapture={() => setActiveProductId(line.productId)}
                        onPointerDown={() => setActiveProductId(line.productId)}
                        className={cn(
                          "grid grid-cols-[minmax(180px,1fr)_minmax(150px,220px)_110px_90px_120px_32px] items-center gap-2 rounded-lg border bg-zinc-50/60 px-2 py-1.5 dark:bg-zinc-800/30",
                          isActive ? "border-emerald-300 dark:border-emerald-800" : "border-zinc-200/70 dark:border-zinc-700/60"
                        )}
                      >
                        <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                          {withUrduMeaning(product.name, language)}
                          <span className="ml-2 text-xs font-normal text-zinc-400">{ur ? "اسٹاک" : "stock"} {product.currentStock}</span>
                        </p>
                        {last ? (
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => updateLine(line.productId, { cost: last.cost })}
                            title={`${last.poNumber} · ${last.status} — ${ur ? "یہ قیمت لگائیں" : "click to use this price"}`}
                            className="flex min-w-0 items-center gap-1 text-left text-xs text-amber-700 hover:underline dark:text-amber-400"
                          >
                            <History className="h-3 w-3 shrink-0" />
                            <span className="truncate"><strong>{formatCurrency(last.cost)}</strong> × {last.quantity} · {withUrduMeaning(last.supplierName, language)} · {formatDate(last.date)}</span>
                          </button>
                        ) : (
                          <span className="text-xs text-zinc-400">{ur ? "پہلی خریداری" : "Not bought before"}</span>
                        )}
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          ref={(el) => { costRefs.current[line.productId] = el; }}
                          value={line.cost}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => updateLine(line.productId, { cost: Math.max(0, parseFloat(e.target.value) || 0) })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") { e.preventDefault(); focusField(qtyRefs.current[line.productId]); }
                          }}
                          className="h-8 w-full px-2 text-center text-sm"
                          aria-label={ur ? "لاگت" : "Unit cost"}
                        />
                        <Input
                          type="number"
                          min="1"
                          step="1"
                          ref={(el) => { qtyRefs.current[line.productId] = el; }}
                          value={line.quantity}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => updateLine(line.productId, { quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                          onKeyDown={(e) => {
                            // Line finished. The product list opens with Tab, not by itself.
                            if (e.key === "Enter") { e.preventDefault(); linesRef.current?.focus(); }
                          }}
                          className="h-8 w-full px-1 text-center text-sm"
                          aria-label={ur ? "مقدار" : "Quantity"}
                        />
                        <span className="text-right text-sm font-semibold text-zinc-900 dark:text-zinc-100">{formatCurrency(line.quantity * line.cost)}</span>
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => removeLine(line.productId)}
                          aria-label={ur ? "ہٹائیں" : "Remove"}
                          title={formatCombo(shortcuts["po.removeLine"])}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between rounded-xl border border-zinc-200/70 bg-zinc-50/60 p-2.5 text-sm dark:border-zinc-700/60 dark:bg-zinc-800/30">
              <span className="text-zinc-600 dark:text-zinc-300">{ur ? "کل" : "Total"}</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">{formatCurrency(total)}</span>
            </div>

            {!isOnline && (
              <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-400">
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
                {ur ? "آف لائن موڈ — PO لوکل محفوظ ہو گا اور آن لائن آنے پر sync ہو گا۔" : "Offline mode — PO will be saved locally and synced when you reconnect."}
              </div>
            )}

            <Button
              type="button"
              onClick={onSave}
              disabled={isPending || visibleLines.length === 0 || !supplierId}
              className="h-9 w-full rounded-xl bg-emerald-600 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
            >
              {saveLabel} ({formatCombo(shortcuts["po.save"])})
            </Button>
          </div>
        </div>
      </fieldset>

      <ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} page={PURCHASE_PAGE} />
    </div>
  );
}
