"use client";

import { useState, useTransition, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/components/providers/i18n-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createProductForCurrentOrganization,
  updateProductForCurrentOrganization,
  getNextSkuForCurrentOrganization,
  getProductForEdit,
  type ProductFormInput,
} from "@/lib/actions/inventory";
import { cn } from "@/lib/utils";

interface Supplier {
  id: string;
  name: string;
}

interface ProductFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The product to edit (only its id is used: the screen loads everything itself). Empty = new item. */
  product?: { id: string } | null;
  suppliers: Supplier[];
  onSuccess: (product: { id: string; isNew: boolean }, values: ProductFormInput) => void;
  /** Pre-fills the name of a new product (e.g. what was typed in the sales product search) */
  initialName?: string;
}

/** Everything is text while typing: empty boxes show a placeholder, not a made-up 0. */
type FormState = {
  category: string;
  generic: string;
  sku: string;
  name: string;
  packSize: string;
  sellingPrice: string;
  tradePct: string;
  costPrice: string;
  saleOnRetail: string;
  wholesalePct: string;
  wholesalePrice: string;
  bonusBuy: string;
  bonusFree: string;
  saleDiscountPct: string;
  saleTax: string;
  saleTaxOnBonus: string;
  itemCategory: string;
  itemType: string;
  expiryMonths: string;
  unitsPerCase: string;
  reorderPoint: string;
  location: string;
  supplierId: string;
  currentStock: string;
  niche: string;
  expiresAt: string;
  description: string;
  leadTimeDays: string;
};

const EMPTY: FormState = {
  category: "", generic: "", sku: "", name: "", packSize: "",
  sellingPrice: "", tradePct: "", costPrice: "", saleOnRetail: "N",
  wholesalePct: "", wholesalePrice: "", bonusBuy: "", bonusFree: "",
  saleDiscountPct: "", saleTax: "", saleTaxOnBonus: "Y",
  itemCategory: "", itemType: "", expiryMonths: "", unitsPerCase: "", reorderPoint: "", location: "",
  supplierId: "", currentStock: "", niche: "", expiresAt: "", description: "", leadTimeDays: "",
};

const num = (value: string) => (value.trim() === "" ? null : Number.parseFloat(value));
const str = (value: number | null | undefined) => (value == null || !Number.isFinite(value) ? "" : String(value));
const round2 = (value: number) => Math.round(value * 100) / 100;

/** Price that is `pct` % below the retail price. */
function priceFromPct(retail: string, pct: string) {
  const r = num(retail);
  const p = num(pct);
  if (r == null || p == null || !Number.isFinite(r) || !Number.isFinite(p)) return null;
  return round2(r * (1 - p / 100));
}

/** How many % a price is below the retail price. */
function pctFromPrice(retail: string, price: string) {
  const r = num(retail);
  const v = num(price);
  if (r == null || v == null || !Number.isFinite(r) || !Number.isFinite(v) || r <= 0) return "";
  return String(round2((1 - v / r) * 100));
}

/** Box look of the old Add Item screen: label on the left, box on the right. */
const BOX =
  "h-7 w-full rounded-md border border-zinc-300 bg-white px-1.5 text-sm tabular-nums outline-none placeholder:text-zinc-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/40 dark:border-zinc-600 dark:bg-zinc-900";

/**
 * Add / Edit Item. Laid out like the old "New Items (Entry)" screen.
 * Keys: Enter or ↓ next box, ↑ previous box, Enter on the last box (or Ctrl+Enter) saves, Esc closes.
 */
export function ProductFormDialog({
  open,
  onOpenChange,
  product,
  suppliers,
  onSuccess,
  initialName,
}: ProductFormDialogProps) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<Set<keyof FormState>>(new Set());
  const [form, setForm] = useState<FormState>(EMPTY);
  const [loading, setLoading] = useState(false);
  const { language } = useI18n();
  const ur = language === "ur";
  // Once the user types their own SKU, never overwrite it with the auto value.
  const skuTouchedRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const productId = product?.id ?? null;
  const isEditing = Boolean(productId);

  // Open: a new item starts empty (placeholders only); an item being edited is loaded in full
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    skuTouchedRef.current = false;
    const reset = () => {
      setError(null);
      setMissing(new Set());
    };
    if (!productId) {
      Promise.resolve().then(() => {
        if (cancelled) return;
        reset();
        setForm({ ...EMPTY, name: initialName ?? "" });
      });
      getNextSkuForCurrentOrganization()
        .then(({ sku }) => {
          if (cancelled || !sku || skuTouchedRef.current) return;
          setForm((prev) => ({ ...prev, sku }));
        })
        .catch(() => { /* non-fatal — the code can be typed */ });
    } else {
      Promise.resolve().then(() => {
        if (cancelled) return;
        reset();
        setLoading(true);
      });
      getProductForEdit(productId)
        .then((result) => {
          if (cancelled) return;
          if ("error" in result || !result.product) {
            setError(("error" in result && result.error) || "Could not load this product.");
            return;
          }
          const p = result.product;
          const d = p.details ?? {};
          setForm({
            category: p.category ?? "",
            generic: d.generic ?? "",
            sku: p.sku,
            name: p.name,
            packSize: d.packSize ?? "",
            sellingPrice: str(p.sellingPrice),
            tradePct: str(d.tradePct ?? null),
            costPrice: str(p.costPrice),
            saleOnRetail: d.saleOnRetail ? "Y" : "N",
            wholesalePct: str(d.wholesalePct ?? null),
            wholesalePrice: str(p.wholesalePrice),
            bonusBuy: str(d.bonusBuy ?? null),
            bonusFree: str(d.bonusFree ?? null),
            saleDiscountPct: str(d.saleDiscountPct ?? null),
            saleTax: str(d.saleTax ?? null),
            saleTaxOnBonus: d.saleTaxOnBonus === false ? "N" : "Y",
            itemCategory: d.itemCategory ?? "",
            itemType: d.itemType ?? "",
            expiryMonths: str(d.expiryMonths ?? null),
            unitsPerCase: p.unitsPerCase > 1 ? String(p.unitsPerCase) : "",
            reorderPoint: str(p.reorderPoint),
            location: d.location ?? "",
            supplierId: p.supplierId ?? "",
            currentStock: str(p.currentStock),
            niche: p.niche ?? "",
            expiresAt: p.expiresAt ?? "",
            description: p.description ?? "",
            leadTimeDays: str(p.leadTimeDays),
          });
        })
        .catch(() => { if (!cancelled) setError("Could not load this product."); })
        .finally(() => { if (!cancelled) setLoading(false); });
    }
    return () => { cancelled = true; };
  }, [open, productId, initialName]);

  function set<K extends keyof FormState>(key: K, value: string) {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      // Purchase and wholesale price follow their % (below retail), and the % follows the price
      if (key === "tradePct") { const v = priceFromPct(next.sellingPrice, value); if (v != null) next.costPrice = String(v); }
      if (key === "costPrice") next.tradePct = pctFromPrice(next.sellingPrice, value);
      if (key === "wholesalePct") { const v = priceFromPct(next.sellingPrice, value); if (v != null) next.wholesalePrice = String(v); }
      if (key === "wholesalePrice") next.wholesalePct = pctFromPrice(next.sellingPrice, value);
      if (key === "sellingPrice") {
        if (prev.tradePct.trim()) { const v = priceFromPct(value, prev.tradePct); if (v != null) next.costPrice = String(v); }
        if (prev.wholesalePct.trim()) { const v = priceFromPct(value, prev.wholesalePct); if (v != null) next.wholesalePrice = String(v); }
      }
      return next;
    });
    if (missing.has(key)) setMissing((prev) => { const next = new Set(prev); next.delete(key); return next; });
  }

  /** Required boxes must really be filled in. Returns the first one that is not. */
  function check(): keyof FormState | null {
    const need: Array<keyof FormState> = [];
    if (!form.category.trim()) need.push("category");
    if (!form.sku.trim()) need.push("sku");
    if (!form.name.trim()) need.push("name");
    const retail = num(form.sellingPrice);
    if (retail == null || !Number.isFinite(retail) || retail <= 0) need.push("sellingPrice");
    const cost = num(form.costPrice);
    if (cost == null || !Number.isFinite(cost) || cost < 0) need.push("costPrice");
    setMissing(new Set(need));
    return need[0] ?? null;
  }

  function submit() {
    if (isPending || loading) return;
    setError(null);
    const first = check();
    if (first) {
      setError(ur ? "ستارے (*) والے خانے بھرنا ضروری ہیں۔" : "Fill in the boxes marked * first.");
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    const n = (v: string) => { const x = num(v); return x != null && Number.isFinite(x) ? x : null; };
    const values: ProductFormInput = {
      sku: form.sku.trim(),
      name: form.name.trim(),
      description: form.description.trim(),
      category: form.category.trim(),
      niche: form.niche.trim() || null,
      currentStock: Math.max(0, Math.floor(n(form.currentStock) ?? 0)),
      costPrice: n(form.costPrice) ?? 0,
      sellingPrice: n(form.sellingPrice) ?? 0,
      reorderPoint: Math.max(0, Math.floor(n(form.reorderPoint) ?? 10)),
      leadTimeDays: Math.max(1, Math.floor(n(form.leadTimeDays) ?? 7)),
      supplierId: form.supplierId || null,
      expiresAt: form.expiresAt || null,
      wholesalePrice: n(form.wholesalePrice),
      unitsPerCase: Math.max(1, Math.floor(n(form.unitsPerCase) ?? 1)),
      details: {
        generic: form.generic,
        packSize: form.packSize,
        tradePct: n(form.tradePct),
        wholesalePct: n(form.wholesalePct),
        bonusBuy: n(form.bonusBuy),
        bonusFree: n(form.bonusFree),
        saleDiscountPct: n(form.saleDiscountPct),
        saleTax: n(form.saleTax),
        saleOnRetail: form.saleOnRetail === "Y",
        saleTaxOnBonus: form.saleTaxOnBonus === "Y",
        itemCategory: form.itemCategory,
        itemType: form.itemType,
        expiryMonths: n(form.expiryMonths),
        location: form.location,
      },
    };
    startTransition(async () => {
      const result = productId
        ? await updateProductForCurrentOrganization(productId, values)
        : await createProductForCurrentOrganization(values);
      if (result.error) {
        setError(result.error);
        return;
      }
      onSuccess({ id: result.productId!, isNew: !productId }, values);
      onOpenChange(false);
    });
  }

  /** Enter / ↓ next box, ↑ previous box; Enter on the last box or Ctrl+Enter saves. */
  function onFormKeyDown(event: React.KeyboardEvent<HTMLFormElement>) {
    const target = event.target as HTMLElement;
    if (event.nativeEvent.isComposing || target.tagName === "BUTTON") return;
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); submit(); return; }
    const forward = event.key === "ArrowDown" || (event.key === "Enter" && !event.shiftKey);
    const back = event.key === "ArrowUp" || (event.key === "Enter" && event.shiftKey);
    if (!forward && !back) return;
    const boxes = Array.from(formRef.current?.querySelectorAll<HTMLElement>("[data-nav]") ?? []);
    const index = boxes.indexOf(target);
    if (index < 0) return;
    event.preventDefault();
    if (forward && index === boxes.length - 1) {
      if (event.key === "Enter") submit();
      return;
    }
    const next = boxes[index + (forward ? 1 : -1)];
    if (!next) return;
    next.focus();
    if (next instanceof HTMLInputElement) next.select();
  }

  const box = (key: keyof FormState, extra?: string) => cn(BOX, missing.has(key) && "border-rose-500 ring-2 ring-rose-500/30", extra);

  function text(key: keyof FormState, placeholder: string, opts: { numeric?: boolean; extra?: string; maxLength?: number; autoFocus?: boolean } = {}) {
    return (
      <input
        data-nav
        name={key}
        value={form[key]}
        autoFocus={opts.autoFocus}
        onChange={(e) => {
          if (key === "sku") skuTouchedRef.current = true;
          set(key, e.target.value);
        }}
        onFocus={(e) => e.currentTarget.select()}
        inputMode={opts.numeric ? "decimal" : undefined}
        placeholder={placeholder}
        maxLength={opts.maxLength}
        aria-invalid={missing.has(key)}
        className={box(key, cn(opts.numeric && "text-right", opts.extra))}
      />
    );
  }

  /** One-letter Y / N box */
  function yesNo(key: "saleOnRetail" | "saleTaxOnBonus") {
    return (
      <input
        data-nav
        name={key}
        value={form[key]}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const c = e.target.value.slice(-1).toUpperCase();
          if (c === "Y" || c === "N") set(key, c);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === " ") {
            e.preventDefault();
            set(key, form[key] === "Y" ? "N" : "Y");
          }
        }}
        maxLength={2}
        className={cn(BOX, "w-10 text-center font-bold uppercase")}
        aria-label={key}
      />
    );
  }

  const label = (children: React.ReactNode, req?: boolean) => (
    <span className="whitespace-nowrap text-right text-sm text-zinc-700 dark:text-zinc-300">
      {children}{req && <span className="text-rose-600"> *</span>}:
    </span>
  );

  const row = "grid grid-cols-[150px_minmax(0,1fr)] items-center gap-x-2";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? (ur ? "آئٹم میں ترمیم" : "Edit Item") : (ur ? "نیا آئٹم" : "New Item")}
          </DialogTitle>
          <DialogDescription>
            {ur
              ? "Enter یا ↓ اگلا خانہ · ↑ پچھلا خانہ · آخری خانے پر Enter یا Ctrl+Enter محفوظ · Esc بند"
              : "Enter or ↓ next box · ↑ previous box · Enter on the last box or Ctrl+Enter saves · Esc closes"}
          </DialogDescription>
        </DialogHeader>

        <form
          ref={formRef}
          onSubmit={(e) => { e.preventDefault(); submit(); }}
          onKeyDown={onFormKeyDown}
          className="space-y-3"
        >
          {error && (
            <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}
          {loading && <p className="text-sm text-zinc-500">{ur ? "لوڈ ہو رہا ہے…" : "Loading…"}</p>}

          <fieldset disabled={loading || isPending} className="space-y-1.5">
            <div className={row}>{label(ur ? "کمپنی" : "Company", true)}<div className="max-w-xs">{text("category", ur ? "مثال: GSK" : "e.g. GSK", { autoFocus: true })}</div></div>
            <div className={row}>{label(ur ? "جنرک" : "Generic")}<div className="max-w-xs">{text("generic", ur ? "مثال: پیراسیٹامول" : "e.g. Paracetamol")}</div></div>

            <div className="my-2 border-t border-zinc-200 dark:border-zinc-700" />

            <div className={row}>{label(ur ? "آئٹم کوڈ" : "Item Code", true)}<div className="max-w-[10rem]">{text("sku", ur ? "خودکار" : "auto", { extra: "font-mono" })}</div></div>
            <div className={row}>{label(ur ? "آئٹم کا نام" : "Item Name", true)}{text("name", ur ? "مثال: پیناڈول 500mg" : "e.g. Panadol 500mg")}</div>
            <div className={row}>{label(ur ? "پیک سائز" : "Pack Size")}<div className="max-w-xs">{text("packSize", ur ? "مثال: 10x10" : "e.g. 10x10")}</div></div>

            <div className={row}>
              {label(ur ? "ریٹیل قیمت" : "Retail Price", true)}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <div className="w-32">{text("sellingPrice", "0.00", { numeric: true })}</div>
                <span className="flex items-center gap-1.5 text-sm text-zinc-700 dark:text-zinc-300">{ur ? "ریٹیل پر سیل" : "Sale On Retail"}: {yesNo("saleOnRetail")}</span>
              </div>
            </div>
            <div className={row}>
              {label(ur ? "خرید / ٹریڈ قیمت" : "Purchase/Trade Price", true)}
              <div className="flex items-center gap-2">
                <div className="relative w-24">{text("tradePct", "0.00", { numeric: true, extra: "pr-5" })}<span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400">%</span></div>
                <span className="text-zinc-400">—</span>
                <div className="w-32">{text("costPrice", "0.00", { numeric: true })}</div>
              </div>
            </div>
            <div className={row}>
              {label(ur ? "ہول سیل قیمت" : "Whole Sale Price")}
              <div className="flex items-center gap-2">
                <div className="relative w-24">{text("wholesalePct", "0.00", { numeric: true, extra: "pr-5" })}<span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400">%</span></div>
                <span className="text-zinc-400">—</span>
                <div className="w-32">{text("wholesalePrice", "0.00", { numeric: true })}</div>
              </div>
            </div>
            <div className={row}>
              {label(ur ? "سیل پر بونس" : "Bonus on Sale")}
              <div className="flex items-center gap-1.5">
                <div className="w-16">{text("bonusBuy", "0", { numeric: true })}</div>
                <span className="font-bold">+</span>
                <div className="w-16">{text("bonusFree", "0", { numeric: true })}</div>
              </div>
            </div>
            <div className={row}>
              {label(ur ? "سیل ڈسکاؤنٹ" : "Sale Discount")}
              <div className="relative w-24">{text("saleDiscountPct", "0.00", { numeric: true, extra: "pr-5" })}<span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400">%</span></div>
            </div>
            <div className={row}>
              {label(ur ? "سیلز ٹیکس" : "Sale Tax")}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <div className="w-24">{text("saleTax", "0.00", { numeric: true })}</div>
                <span className="flex items-center gap-1.5 text-sm text-zinc-700 dark:text-zinc-300">{ur ? "بونس پر ٹیکس" : "S.Tax on Bon"}: {yesNo("saleTaxOnBonus")}</span>
              </div>
            </div>
            <div className={row}>{label(ur ? "کیٹیگری" : "Category")}<div className="max-w-xs">{text("itemCategory", ur ? "مثال: ٹیبلٹ" : "e.g. Tablet")}</div></div>
            <div className={row}>{label(ur ? "قسم" : "Type")}<div className="max-w-xs">{text("itemType", ur ? "مثال: OTC" : "e.g. OTC")}</div></div>
            <div className={row}>
              {label(ur ? "میعاد کی حد (مہینے)" : "Expiry Months Limit")}
              <div className="flex items-center gap-1.5"><div className="w-16">{text("expiryMonths", "6", { numeric: true })}</div><span className="text-sm text-zinc-500">{ur ? "مہینے" : "Months"}</span></div>
            </div>
            <div className={row}>
              {label(ur ? "کارٹن / باکس تعداد" : "Crtn/Box Qty")}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <div className="w-20">{text("unitsPerCase", "0", { numeric: true })}</div>
                <span className="flex items-center gap-1.5 text-sm text-zinc-700 dark:text-zinc-300">{ur ? "آرڈر لیول" : "Order Level"}: <span className="w-20">{text("reorderPoint", "10", { numeric: true })}</span></span>
              </div>
            </div>
            <div className={row}>{label(ur ? "جگہ" : "Location")}<div className="max-w-[10rem]">{text("location", ur ? "مثال: A-3" : "e.g. A-3")}</div></div>

            <div className="my-2 border-t border-zinc-200 dark:border-zinc-700" />

            <div className={row}>
              {label(ur ? "سپلائر" : "Supplier")}
              <select
                data-nav
                name="supplierId"
                value={form.supplierId}
                onChange={(e) => set("supplierId", e.target.value)}
                className={cn(BOX, "max-w-xs")}
              >
                <option value="">{ur ? "کوئی سپلائر نہیں" : "No supplier"}</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className={row}>{label(ur ? "موجودہ اسٹاک" : "Opening Stock")}<div className="w-24">{text("currentStock", "0", { numeric: true })}</div></div>
            <div className={row}>{label(ur ? "ملک" : "Niche")}<div className="max-w-xs">{text("niche", ur ? "مثال: لوکل، چائنا" : "e.g. Local, China")}</div></div>
            <div className={row}>
              {label(ur ? "میعاد ختم" : "Expiry Date")}
              <input data-nav name="expiresAt" type="date" value={form.expiresAt} onChange={(e) => set("expiresAt", e.target.value)} className={cn(BOX, "max-w-[11rem]")} />
            </div>
            <div className={row}>{label(ur ? "تفصیل" : "Description")}{text("description", ur ? "مختصر تفصیل…" : "Short description…")}</div>
          </fieldset>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={isPending}>
              {ur ? "منسوخ" : "Exit"}
            </Button>
            <Button type="submit" size="sm" disabled={isPending || loading} className="bg-emerald-600 text-white hover:bg-emerald-700">
              {isPending ? (ur ? "محفوظ ہو رہا ہے…" : "Saving…") : (ur ? "محفوظ کریں" : "Save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
