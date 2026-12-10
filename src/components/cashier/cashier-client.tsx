"use client";

import { getCurrentOrganizationBranding } from "@/lib/actions/organization-settings";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { Clock, Keyboard, Maximize2, Minimize2, Pause, Play, Plus, Printer, Search, Trash2, TrendingUp, WifiOff, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TablePagination } from "@/components/ui/table-pagination";
import {
  completeCashierSaleForCurrentOrganization,
  updateCashierSaleForCurrentOrganization,
  type CashierSaleForEdit,
  getPreviousPricesForCustomer,
  updateProductCostPriceFromCashier,
  type CashierCustomer,
  type CashierSaleReceipt,
  type CashierSaleUnit,
} from "@/lib/actions/cashier";
import { useI18n } from "@/components/providers/i18n-provider";
import { withUrduMeaning } from "@/lib/urdu-glossary";
import { cn, formatCurrency } from "@/lib/utils";
import {
  saveProductsCache,
  queuePendingSale,
  getPendingSales,
  removePendingSale,
  generatePendingId,
} from "@/lib/offline-storage";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { SALE_PAGE, formatCombo, matchesCombo, useShortcutBindings } from "@/lib/shortcuts";
import { setFocusMode, useFocusMode } from "@/lib/focus-mode";
import { ShortcutHelp } from "@/components/shortcuts/shortcut-help";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ProductFormDialog } from "@/components/inventory/product-form-dialog";
import { getSupplierOptionsForCurrentOrganization, type ProductFormInput } from "@/lib/actions/inventory";

interface CashierProduct {
  id: string;
  sku: string;
  name: string;
  category: string;
  currentStock: number;
  sellingPrice: number;
  costPrice?: number;
}

interface CartLine {
  productId: string;
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
  /** Product cost/purchase price per base stock unit */
  costPrice: number;
  saleUnit: CashierSaleUnit;
  maxStock: number;
  /** Percentage discount for this line (0 = none, 1–100 = %) */
  discountPct: number;
}

function toMoney(value: number) {
  return Number(value.toFixed(2));
}

/** A bill parked for a customer who hasn't decided yet (kept on this device). */
interface HeldBill {
  id: string;
  savedAtIso: string;
  customer: CashierCustomer | null;
  cart: CartLine[];
}

const HELD_BILLS_KEY = "lumina-held-bills:v1";

function readHeldBills(key: string): HeldBill[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? (parsed as HeldBill[]).filter((bill) => bill && typeof bill.id === "string" && Array.isArray(bill.cart))
      : [];
  } catch {
    return [];
  }
}

function writeHeldBills(key: string, bills: HeldBill[]) {
  try {
    localStorage.setItem(key, JSON.stringify(bills));
    return true;
  } catch {
    return false;
  }
}

/** YYYY-MM-DD in local time, for <input type="date"> */
function toDateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Compact boxes on the counter-style sale screen. */
const DOS_INPUT =
  "h-7 rounded-md bg-white px-1.5 py-0 text-sm shadow-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:bg-zinc-900 dark:focus-visible:ring-emerald-500";

const noSubscribe = () => () => {};
function todayDdMmYyyy() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

function formatShortDate(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getFullYear()).slice(-2)}`;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function saleUnitMultiplier(saleUnit: CashierSaleUnit) {
  if (saleUnit === "DOZEN") return 12;
  if (saleUnit === "KG") return 1;
  return 1;
}

function quantityStepForSaleUnit(saleUnit: CashierSaleUnit) {
  if (saleUnit === "KG") return 0.25;
  return 1;
}

function normalizeEnteredQuantity(saleUnit: CashierSaleUnit, quantity: number) {
  if (saleUnit === "KG") {
    return Number(Math.max(0, quantity).toFixed(3));
  }

  return Math.max(0, Math.floor(quantity));
}

function toStockUnits(saleUnit: CashierSaleUnit, quantity: number) {
  if (saleUnit === "KG") {
    return Math.round(quantity * saleUnitMultiplier(saleUnit));
  }

  return Math.floor(quantity * saleUnitMultiplier(saleUnit));
}

function formatNumber(value: number, maxFractionDigits = 3) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFractionDigits,
  }).format(value);
}

function formatDateTimeStable(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const year = String(date.getUTCFullYear());
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  const seconds = String(date.getUTCSeconds()).padStart(2, "0");

  return `${day}/${month}/${year}, ${hours}:${minutes}:${seconds} UTC`;
}

/** Arrow keys on money fields move to the next whole rupee and drop paisa (629.88 ↑ → 630, ↓ → 629). */
function stepWholeRupee(value: string | number, key: "ArrowUp" | "ArrowDown") {
  const current = Number.parseFloat(String(value)) || 0;
  return Math.max(0, key === "ArrowUp" ? Math.floor(current) + 1 : Math.ceil(current) - 1);
}

export function CashierClient({
  mode = "pos",
  initialProducts,
  initialSaleHistory,
  customers,
  currencyCode,
  canCheckout,
  canEditInventory = false,
  isAdmin = true,
  title,
  cashierName: propCashierName,
  organizationName: propOrganizationName,
  orgLogoUrl: initialLogoUrl,
  orgAddress: initialAddress,
  orgPhone: initialPhone,
  editSale = null,
  editError = null,
}: {
  mode?: "pos" | "history";
  initialProducts: CashierProduct[];
  initialSaleHistory: CashierSaleReceipt[];
  customers: CashierCustomer[];
  currencyCode: string;
  canCheckout: boolean;
  /** May change cost prices and add new products from the sales screen */
  canEditInventory?: boolean;
  isAdmin?: boolean;
  /** Page title shown at the top-left, with the sale tools at the top-right */
  title?: string;
  cashierName?: string;
  organizationName?: string;
  orgLogoUrl?: string | null;
  orgAddress?: string | null;
  orgPhone?: string | null;
  /** A saved bill opened from Invoices → Edit; saving updates it instead of making a new bill */
  editSale?: CashierSaleForEdit | null;
  /** Why the bill asked for could not be opened for editing */
  editError?: string | null;
}) {
  const { language } = useI18n();
  const router = useRouter();
  const [editingSale, setEditingSale] = useState<CashierSaleForEdit | null>(editSale);
  const [products, setProducts] = useState<CashierProduct[]>(initialProducts);
  const [saleHistory, setSaleHistory] = useState<CashierSaleReceipt[]>(initialSaleHistory);
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | null>(
    initialSaleHistory[0]?.orderId || null
  );
  const [tenderedByOrderId, setTenderedByOrderId] = useState<Record<string, number>>({});
  const [historySearch, setHistorySearch] = useState("");
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(10);

  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>(() =>
    (editSale?.lines ?? []).map((line) => ({
      productId: line.productId,
      sku: line.sku,
      name: line.name,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      costPrice: line.costPrice,
      saleUnit: line.saleUnit,
      // What this bill already took counts as available while editing it
      maxStock: (initialProducts.find((p) => p.id === line.productId)?.currentStock ?? 0) + line.stockUnitsInBill,
      discountPct: line.discountPct,
    }))
  );
  const [quantityDraftByProductId, setQuantityDraftByProductId] = useState<
    Record<string, string>
  >({});


  // Customer selector
  const [selectedCustomer, setSelectedCustomer] = useState<CashierCustomer | null>(
    () => (editSale?.customerId ? customers.find((c) => c.id === editSale.customerId) ?? null : null)
  );
  const [customerSearch, setCustomerSearch] = useState("");
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [showProductDropdown, setShowProductDropdown] = useState(false);

  // Previous price lookup
  const [previousPrices, setPreviousPrices] = useState<Record<string, number>>({});
  const [previousPriceDates, setPreviousPriceDates] = useState<Record<string, string>>({});
  const [previousPricesLoading, setPreviousPricesLoading] = useState(false);
  const previousPricesGenerationRef = useRef(0);

  // Cart line the cashier last worked on — its cost and profit show in the cart's corner
  const [activeLineId, setActiveLineId] = useState<string | null>(null);
  const [costDrafts, setCostDrafts] = useState<Record<string, string>>({});
  const [savingCostId, setSavingCostId] = useState<string | null>(null);

  // Payment: amount received now; the rest becomes the customer's loan
  const [paidNowInput, setPaidNowInput] = useState(() =>
    editSale && editSale.paidAmount < editSale.totalAmount ? String(editSale.paidAmount) : ""
  );
  const [dueDateInput, setDueDateInput] = useState(() =>
    editSale?.dueDateIso && editSale.paidAmount < editSale.totalAmount ? editSale.dueDateIso.slice(0, 10) : ""
  );

  // Held bills for waiting customers
  const heldBillsKey = `${HELD_BILLS_KEY}:${propOrganizationName ?? "default"}`;
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const [showHeldBills, setShowHeldBills] = useState(false);
  // Held bill that is open in the cart right now. It stays saved until the sale is completed
  // or the cashier deletes it on purpose (two confirmations) — held bills can wait for days.
  const [activeHeldBillId, setActiveHeldBillId] = useState<string | null>(null);
  const [deleteHeld, setDeleteHeld] = useState<{ id: string; step: 1 | 2; typed: string } | null>(null);

  // Information the customer should not see on the screen — hidden until the cashier presses its key
  const [showProfit, setShowProfit] = useState(false);
  const [showInfoRow, setShowInfoRow] = useState(false);
  const [showPrevious, setShowPrevious] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [expanded, toggleExpanded] = useFocusMode();
  // The sale screen always opens expanded (no side menu). F7 still shows the menu for this visit.
  useEffect(() => { setFocusMode(true); }, []);
  // Date on the counter screen — read on the client only, so it is the shop PC's date
  const todayLabel = useSyncExternalStore(noSubscribe, todayDdMmYyyy, () => "");
  // "This product has been entered at line N" — shown for a moment when a product is added again
  const [dupWarning, setDupWarning] = useState<{ productId: string; lineNumber: number; quantity: number } | null>(null);
  useEffect(() => {
    if (!dupWarning) return;
    const timer = setTimeout(() => setDupWarning(null), 2500);
    return () => clearTimeout(timer);
  }, [dupWarning]);

  // Add a product that isn't in inventory yet, straight from the product search
  const [addProductOpen, setAddProductOpen] = useState(false);
  const [addProductName, setAddProductName] = useState("");
  const [supplierOptions, setSupplierOptions] = useState<Array<{ id: string; name: string }>>([]);
  const justAddedProductRef = useRef<string | null>(null);

  const [feedback, setFeedback] = useState<
    { type: "success" | "error"; message: string } | null
  >(editError ? { type: "error", message: editError } : null);
  const [isPending, startTransition] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);
  const quantityRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const priceRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const discountRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const checkoutLock = useRef(false);
  const paidNowRef = useRef<HTMLInputElement>(null);
  // Latest versions of the keyboard actions, so the key listener never uses stale cart data
  const keyActionsRef = useRef<{ checkout: () => void; hold: () => void; removeLine: () => void; changeRate: () => void }>({
    checkout: () => {},
    hold: () => {},
    removeLine: () => {},
    changeRate: () => {},
  });
  // Keys the user picked on Settings → Keyboard Shortcuts
  const shortcuts = useShortcutBindings();
  const [highlightedProduct, setHighlightedProduct] = useState(0);
  const [productKeyboardSelection, setProductKeyboardSelection] = useState(false);
  const customerSearchRef = useRef<HTMLInputElement>(null);
  const [editingCustomer, setEditingCustomer] = useState(false);
  const [highlightedCustomer, setHighlightedCustomer] = useState(0);

  useEffect(() => {
    if (mode !== "pos") return;
    let tabHeld = false;
    const onShortcut = (event: KeyboardEvent) => {
      if (event.key === "Tab") tabHeld = true;
      if (event.key !== "Enter" || !tabHeld || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing || document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat || checkoutLock.current) return;
      setEditingCustomer(true);
      setShowCustomerDropdown(true);
      setHighlightedCustomer(0);
      requestAnimationFrame(() => focusField(customerSearchRef.current));
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Tab") tabHeld = false;
    };
    const onBlur = () => { tabHeld = false; };
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector('[role="dialog"]')) return;
      // Tab always opens the product list (it no longer moves between boxes in the cart)
      if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        openProductPicker();
        return;
      }
      const run = (action: () => void) => {
        event.preventDefault();
        if (!event.repeat) action();
      };
      const actions = keyActionsRef.current;
      if (matchesCombo(event, shortcuts["cashier.checkout"]) || matchesCombo(event, "Ctrl+Enter")) run(actions.checkout);
      else if (matchesCombo(event, shortcuts["cashier.help"])) run(() => setHelpOpen(true));
      else if (matchesCombo(event, shortcuts["cashier.holdBill"])) run(actions.hold);
      else if (matchesCombo(event, shortcuts["cashier.heldBills"])) run(() => setShowHeldBills((v) => !v));
      else if (matchesCombo(event, shortcuts["cashier.expand"])) run(toggleExpanded);
      else if (matchesCombo(event, shortcuts["cashier.customer"])) run(() => {
        setEditingCustomer(true);
        setShowCustomerDropdown(true);
        setHighlightedCustomer(0);
        requestAnimationFrame(() => focusField(customerSearchRef.current));
      });
      else if (matchesCombo(event, shortcuts["cashier.removeLine"])) run(actions.removeLine);
      else if (matchesCombo(event, shortcuts["cashier.changeRate"])) run(actions.changeRate);
      else if (matchesCombo(event, shortcuts["cashier.paidNow"])) run(() => focusField(paidNowRef.current));
      else if (matchesCombo(event, shortcuts["cashier.showProfit"])) run(() => setShowProfit((v) => !v));
      else if (matchesCombo(event, shortcuts["cashier.infoRow"])) run(() => setShowInfoRow((v) => !v));
      else if (matchesCombo(event, shortcuts["cashier.showPrevious"])) run(() => setShowPrevious((v) => !v));
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("keydown", onShortcut, true);
    document.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("keydown", onShortcut, true);
      document.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- actions are read through keyActionsRef
  }, [mode, shortcuts, toggleExpanded]);

  // Sales History: Alt+P shows / hides profit, F1 lists the keys
  useEffect(() => {
    if (mode !== "history") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector('[role="dialog"]')) return;
      if (matchesCombo(event, shortcuts["cashier.showProfit"])) {
        event.preventDefault();
        if (!event.repeat) setShowProfit((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mode, shortcuts]);

  useEffect(() => {
    if (mode === "pos" && !isPending && cart.length === 0 && selectedReceiptId) {
      customerSearchRef.current?.focus();
    }
  }, [mode, isPending, cart.length, selectedReceiptId]);

  function focusField(field: HTMLInputElement | null | undefined) {
    field?.focus();
    field?.select();
  }

  /** Tab: open the product list. It never opens by itself after a line is finished. */
  function openProductPicker() {
    setShowHeldBills(false);
    setShowCustomerDropdown(false);
    setEditingCustomer(false);
    setShowProductDropdown(true);
    focusField(searchRef.current);
  }

  function chooseCustomer(customer: CashierCustomer | null) {
    setSelectedCustomer(customer);
    setCustomerSearch("");
    setEditingCustomer(false);
    setShowCustomerDropdown(false);
    focusField(searchRef.current);
  }

  function selectProduct(product: CashierProduct) {
    if (checkoutLock.current) return;
    addProductToCart(product);
    setSearch("");
    setHighlightedProduct(0);
    setProductKeyboardSelection(false);
    setShowProductDropdown(false);
    requestAnimationFrame(() => focusField(priceRefs.current[product.id]));
  }
  const cartSectionRef = useRef<HTMLDivElement>(null);

  // ── Offline: sync pending sales when coming back online ────────────────────
  const syncPendingSales = useCallback(() => {
    const pendingSales = getPendingSales();
    if (pendingSales.length === 0) return;

    startTransition(async () => {
      for (const sale of pendingSales) {
        try {
          const result = await completeCashierSaleForCurrentOrganization({
            items: sale.items,
            customerId: sale.customerId ?? null,
            paidAmount: sale.paidAmount ?? null,
            dueDateIso: sale.dueDateIso ?? null,
          });
          if (!result.error && result.receipt) {
            removePendingSale(sale.id);
            setSaleHistory((prev) =>
              prev.map((entry) =>
                entry.orderId === sale.tempReceipt.orderId ? result.receipt! : entry
              )
            );
          }
        } catch {
          // leave for next retry
        }
      }
    });
  }, []);

  // ── Previous price lookup ────────────────────────────────────────────
  const fetchPreviousPrices = useCallback(async (customerId: string, productIds: string[]) => {
    if (!customerId || productIds.length === 0) {
      setPreviousPrices({});
      setPreviousPriceDates({});
      return;
    }
    const gen = ++previousPricesGenerationRef.current;
    setPreviousPricesLoading(true);
    try {
      const result = await getPreviousPricesForCustomer({ customerId, productIds });
      if (gen !== previousPricesGenerationRef.current) return; // stale
      setPreviousPrices(result.prices ?? {});
      setPreviousPriceDates(result.dates ?? {});
    } catch {
      if (gen !== previousPricesGenerationRef.current) return;
      setPreviousPrices({});
      setPreviousPriceDates({});
    } finally {
      if (gen === previousPricesGenerationRef.current) setPreviousPricesLoading(false);
    }
  }, []);

  const cartProductIds = cart.map(line => line.productId).join(",");
  useEffect(() => {
    if (!selectedCustomer) {
      setPreviousPrices({});
      setPreviousPriceDates({});
      return;
    }
    const productIds = cartProductIds ? cartProductIds.split(",") : [];
    fetchPreviousPrices(selectedCustomer.id, productIds);
  }, [selectedCustomer, cartProductIds, fetchPreviousPrices]);

  const isOnline = useOnlineStatus(syncPendingSales);

  useEffect(() => {
    if (mode !== "pos") return;
    setHeldBills(readHeldBills(heldBillsKey));
  }, [mode, heldBillsKey]);

  useEffect(() => {
    if (products.length > 0) {
      saveProductsCache(products);
    }
  }, [products]);

  const labels = useMemo(
    () =>
      language === "ur"
        ? {
            searchPlaceholder:
              "SKU یا نام لکھیں، Enter دبائیں، پہلا آئٹم فوراً شامل ہو جائے گا",
            pickerTitle: "مصنوعات منتخب کریں",
            pickerHint:
              "سادہ فلو: آئٹم شامل کریں، یونٹ/درجن/کلو منتخب کریں، مقدار سیٹ کریں، سیل مکمل کریں۔",
            add: "شامل کریں",
            stock: "اسٹاک",
            outOfStock: "ختم",
            cartTitle: "سیل کارٹ",
            cartEmpty: "ابھی کوئی آئٹم شامل نہیں کیا گیا۔",
            unitPrice: "فی سیل یونٹ قیمت",
            saleUnit: "سیل یونٹ",
            saleUnitUnit: "یونٹ",
            saleUnitDozen: "درجن",
            saleUnitKg: "کلو",
            discount: "رعایت %",
            discountOff: "رعایت",
            grossTotal: "مجموعی",
            totalDiscount: "کل رعایت",
            subtotal: "کل رقم",
            estimatedProfit: "تخمینی منافع",
            cashReceived: "موصول رقم (اختیاری)",
            changeDue: "واپس رقم",
            amountDue: "باقی رقم",
            stockUsed: "استعمال شدہ اسٹاک",
            remainingAfterSale: "باقی اسٹاک",
            completeSale: "سیل مکمل کریں اور سلپ بنائیں",
            processing: "سیل محفوظ ہو رہی ہے...",
            noCheckoutPermission: "آپ کے پاس سیل مکمل کرنے کی اجازت نہیں ہے۔",
            remove: "ہٹائیں",
            qty: "مقدار",
            receiptTitle: "سیلز سلپ",
            printSlip: "سلپ پرنٹ کریں",
            orderNumber: "آرڈر نمبر",
            soldAt: "وقت",
            soldBy: "کیشیئر",
            soldUnits: "فروخت شدہ مقدار",
            saleSaved: "سیل محفوظ ہو گئی اور انوینٹری اپ ڈیٹ ہو گئی۔",
            addAtLeastOne: "چیک آؤٹ کے لیے کم از کم ایک آئٹم شامل کریں۔",
            inventoryUpdated: "انوینٹری خودکار طور پر اپ ڈیٹ ہو گئی۔",
            noSlipSelected: "کسی سیلز سلپ کو دیکھنے کے لیے ہسٹری سے منتخب کریں۔",
            noSlipHistory: "ابھی تک کوئی سیلز سلپ موجود نہیں ہے۔",
            historyTitle: "سیلز سلپ ہسٹری",
            historySearchPlaceholder: "بل، کسٹمر کے نام، SKU یا آئٹم سے تلاش کریں",
            historyOrder: "آرڈر",
            historyDate: "تاریخ",
            historyItems: "آئٹمز",
            historyTotal: "کل",
            historyAction: "کارروائی",
            viewSlip: "سلپ دیکھیں",
            showing: "دکھایا جا رہا ہے",
            of: "میں سے",
            rowsPerPage: "قطاریں",
            page: "صفحہ",
            previous: "پچھلا",
            next: "اگلا",
            dozenRequiresStock:
              "درجن میں فروخت کے لیے کم از کم 12 اسٹاک یونٹس درکار ہیں۔",
            customerLabel: "کسٹمر (اختیاری)",
            customerSearchPlaceholder: "نام یا فون سے تلاش کریں...",
            walkIn: "واک ان (کوئی کسٹمر نہیں)",
            noCustomersFound: "کوئی کسٹمر نہیں ملا",
            clearCustomer: "کسٹمر ہٹائیں",
            previousPrice: "پچھلی قیمت",
            usePreviousPrice: "یہ قیمت استعمال کریں",
            noPreviousPrice: "کوئی پچھلی قیمت نہیں",
            loadingPreviousPrice: "پچھلی قیمت لوڈ ہو رہی ہے...",
          }
        : {
            searchPlaceholder:
              "Search name or SKU · ↑ ↓ select · Enter add",
            pickerTitle: "Product Picker",
            pickerHint:
              "Search, select a product with Enter, then Tab through quantity, price and discount.",
            add: "Add",
            stock: "Stock",
            outOfStock: "Out",
            cartTitle: "Sale Cart",
            cartEmpty: "No items added yet.",
            unitPrice: "Price Per Sale Unit",
            saleUnit: "Sale Unit",
            saleUnitUnit: "unit",
            saleUnitDozen: "dozen",
            saleUnitKg: "kg",
            discount: "Disc %",
            discountOff: "off",
            grossTotal: "Gross",
            totalDiscount: "Discount",
            subtotal: "Total",
            estimatedProfit: "Estimated Profit",
            cashReceived: "Cash Received (optional)",
            changeDue: "Change Due",
            amountDue: "Amount Due",
            stockUsed: "Stock Used",
            remainingAfterSale: "Stock After Sale",
            completeSale: "Complete Sale & Print Slip",
            processing: "Saving sale...",
            noCheckoutPermission: "You do not have permission to complete sales.",
            remove: "Remove",
            qty: "Qty",
            receiptTitle: "Sale Slip",
            printSlip: "Print Slip",
            orderNumber: "Order #",
            soldAt: "Sold At",
            soldBy: "Cashier",
            soldUnits: "Sold Quantity",
            saleSaved: "Sale saved and inventory updated automatically.",
            addAtLeastOne: "Add at least one item before checkout.",
            inventoryUpdated: "Inventory is now updated in real time.",
            noSlipSelected: "Select a sale slip from history to view its details.",
            noSlipHistory: "No sale slips available yet.",
            historyTitle: "Sales Slip History",
            historySearchPlaceholder: "Search by bill, customer name, SKU, or item",
            historyOrder: "Order",
            historyDate: "Date",
            historyItems: "Items",
            historyTotal: "Total",
            historyAction: "Action",
            viewSlip: "View Slip",
            showing: "Showing",
            of: "of",
            rowsPerPage: "Rows",
            page: "Page",
            previous: "Previous",
            next: "Next",
            dozenRequiresStock:
              "At least 12 stock units are required to sell by dozen.",
            customerLabel: "Customer (optional)",
            customerSearchPlaceholder: "Search by code, name, address or phone...",
            walkIn: "Walk-in (no customer)",
            noCustomersFound: "No customers found",
            clearCustomer: "Clear customer",
            previousPrice: "Previous",
            usePreviousPrice: "Use this price",
            noPreviousPrice: "No previous price",
            loadingPreviousPrice: "Loading previous price...",
          },
    [language]
  );

  function saleUnitLabel(saleUnit: CashierSaleUnit) {
    if (saleUnit === "DOZEN") return labels.saleUnitDozen;
    if (saleUnit === "KG") return labels.saleUnitKg;
    return labels.saleUnitUnit;
  }

  function formatSaleQuantity(quantity: number, saleUnit: CashierSaleUnit) {
    const digits = saleUnit === "KG" ? 3 : 0;
    return `${formatNumber(quantity, digits)} ${saleUnitLabel(saleUnit)}`;
  }

  function formatMoney(amount: number) {
    return formatCurrency(amount, currencyCode);
  }

  function clearQuantityDraft(productId: string) {
    setQuantityDraftByProductId((prev) => {
      if (!(productId in prev)) return prev;
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  }

  function getQuantityInputValue(line: CartLine) {
    const draft = quantityDraftByProductId[line.productId];
    if (typeof draft === "string") return draft;

    if (line.saleUnit === "KG") {
      return line.quantity.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
    }

    return String(Math.floor(line.quantity));
  }

  const filteredProducts = useMemo(() => {
    const normalized = search.trim().toLowerCase();
    const list = normalized
      ? products.filter(
          (product) =>
            product.name.toLowerCase().includes(normalized) ||
            product.sku.toLowerCase().includes(normalized)
        )
      : products;

    return list.slice(0, 200);
  }, [products, search]);

  const filteredCustomers = useMemo(() => {
    if (!customerSearch.trim()) return customers.slice(0, 20);
    const q = customerSearch.toLowerCase();
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          (c.address ?? "").toLowerCase().includes(q) ||
          (c.phone && c.phone.includes(q)) ||
          (c.email && c.email.toLowerCase().includes(q))
      )
      .slice(0, 20);
  }, [customers, customerSearch]);

  // Gross total (before discounts)
  const grossTotal = useMemo(
    () => toMoney(cart.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0)),
    [cart]
  );

  // Total discount amount
  const totalDiscount = useMemo(
    () =>
      toMoney(
        cart.reduce(
          (sum, line) => sum + toMoney(line.quantity * line.unitPrice * line.discountPct / 100),
          0
        )
      ),
    [cart]
  );

  // Net total (after discounts) — used for change/amount-due calculations
  const subtotal = toMoney(grossTotal - totalDiscount);

  // Total purchase/cost price of all items in cart based on stock units
  const totalCost = useMemo(
    () =>
      toMoney(
        cart.reduce(
          (sum, line) =>
            sum + toStockUnits(line.saleUnit, line.quantity) * (line.costPrice || 0),
          0
        )
      ),
    [cart]
  );

  // Estimated profit = net selling price (subtotal) - total purchase/cost price
  const estimatedProfit = useMemo(
    () => toMoney(subtotal - totalCost),
    [subtotal, totalCost]
  );

  // Cost and profit of the line the cashier is working on (falls back to the last line added)
  const activeLine = cart.find((line) => line.productId === activeLineId) ?? cart[cart.length - 1] ?? null;
  const activeLineCost = activeLine ? toMoney(toStockUnits(activeLine.saleUnit, activeLine.quantity) * activeLine.costPrice) : 0;
  const activeLineProfit = activeLine
    ? toMoney(toMoney(activeLine.quantity * activeLine.unitPrice * (1 - activeLine.discountPct / 100)) - activeLineCost)
    : 0;

  const activeLineStockLeft = activeLine ? activeLine.maxStock : null;

  // Product · (Previous) · Price · Qty · Disc · Total
  const cartGridColumns = ["minmax(180px,1fr)", ...(showPrevious ? ["110px"] : []), "110px", "80px", "90px", "120px"].join(" ");

  const paidNowParsed = paidNowInput.trim() === "" ? null : Number.parseFloat(paidNowInput);
  const paidNowInvalid =
    paidNowParsed !== null && (!Number.isFinite(paidNowParsed) || paidNowParsed < 0 || paidNowParsed > subtotal);
  const paidNow =
    paidNowParsed === null || !Number.isFinite(paidNowParsed)
      ? subtotal
      : toMoney(Math.min(subtotal, Math.max(0, paidNowParsed)));
  const loanAmount = toMoney(Math.max(0, subtotal - paidNow));
  const defaultDueDate = (() => {
    const due = new Date();
    due.setDate(due.getDate() + Math.max(0, selectedCustomer?.paymentTerms ?? 30));
    return toDateInputValue(due);
  })();
  const effectiveDueDate = dueDateInput || defaultDueDate;

  const selectedReceipt = useMemo(
    () => saleHistory.find((entry) => entry.orderId === selectedReceiptId) || null,
    [saleHistory, selectedReceiptId]
  );

  // Profit on bills stays hidden (a customer may be looking at the screen) until Alt+P
  const showBillProfit = isAdmin && showProfit;

  const historyGridColumns = showBillProfit
    ? "minmax(150px,1.3fr) minmax(150px,1.4fr) 60px 130px 110px 90px"
    : "minmax(150px,1.3fr) minmax(150px,1.4fr) 60px 130px 90px";
  const receiptGridColumns = [
    "80px",
    "minmax(0,1fr)",
    "100px",
    "100px",
    ...(selectedReceipt && selectedReceipt.discountTotal > 0 ? ["60px"] : []),
    "100px",
    ...(showBillProfit ? ["90px"] : []),
  ].join(" ");

  const selectedTenderedAmount =
    selectedReceipt && selectedReceipt.orderId in tenderedByOrderId
      ? tenderedByOrderId[selectedReceipt.orderId]
      : null;

  const receiptChangeDue =
    selectedReceipt && selectedTenderedAmount !== null
      ? Math.max(0, toMoney(selectedTenderedAmount - selectedReceipt.totalAmount))
      : null;
  const receiptAmountDue =
    selectedReceipt && selectedTenderedAmount !== null
      ? Math.max(0, toMoney(selectedReceipt.totalAmount - selectedTenderedAmount))
      : null;

  const filteredSaleHistory = useMemo(() => {
    const normalized = historySearch.trim().toLowerCase();
    if (!normalized) return saleHistory;

    return saleHistory.filter((entry) => {
      // Bill / order number
      if (entry.orderNumber.toLowerCase().includes(normalized)) return true;

      // Customer name (e.g. "Ahmed", "ali khan")
      if (entry.customerName?.toLowerCase().includes(normalized)) return true;

      // Cashier name — handy when several people run the counter
      if (entry.cashierName?.toLowerCase().includes(normalized)) return true;

      return entry.items.some(
        (item) =>
          item.sku.toLowerCase().includes(normalized) ||
          item.name.toLowerCase().includes(normalized)
      );
    });
  }, [saleHistory, historySearch]);

  const totalHistoryPages = Math.max(
    1,
    Math.ceil(filteredSaleHistory.length / historyPageSize)
  );
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const visibleHistoryRows = useMemo(() => {
    const start = (safeHistoryPage - 1) * historyPageSize;
    return filteredSaleHistory.slice(start, start + historyPageSize);
  }, [filteredSaleHistory, safeHistoryPage, historyPageSize]);

  function addProductToCart(product: CashierProduct) {
    const existing = cart.find((line) => line.productId === product.id);
    setActiveLineId(product.id);
    if (!existing) {
      setFeedback(null);
      setCart((prev) => [
        ...prev,
        {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          quantity: 1,
          unitPrice: toMoney(product.sellingPrice),
          costPrice: toMoney(product.costPrice ?? 0),
          saleUnit: "UNIT",
          maxStock: product.currentStock + (editingSale?.lines.find((l) => l.productId === product.id)?.stockUnitsInBill ?? 0),
          discountPct: 0,
        },
      ]);
      return;
    }

    const step = quantityStepForSaleUnit(existing.saleUnit);
    const nextQuantity = normalizeEnteredQuantity(
      existing.saleUnit,
      existing.quantity + step
    );

    const nextStockUsed = toStockUnits(existing.saleUnit, nextQuantity);
    setFeedback(null);
    setDupWarning({ productId: product.id, lineNumber: cart.indexOf(existing) + 1, quantity: nextQuantity });
    clearQuantityDraft(product.id);
    setCart((prev) =>
      prev.map((line) =>
        line.productId === product.id ? { ...line, quantity: nextQuantity } : line
      )
    );
  }

  /** ↑/↓ in the qty box: one step up or down (starting from whatever is typed), never below one step. */
  function stepQuantityWithArrow(productId: string, direction: 1 | -1) {
    setActiveLineId(productId);
    const current = cart.find((line) => line.productId === productId);
    if (!current) return;

    const step = quantityStepForSaleUnit(current.saleUnit);
    const draft = Number.parseFloat(quantityDraftByProductId[productId] ?? "");
    const base = Number.isFinite(draft) ? draft : current.quantity;
    const nextQuantity = normalizeEnteredQuantity(current.saleUnit, Math.max(step, base + direction * step));

    setFeedback(null);
    clearQuantityDraft(productId);
    setCart((prev) =>
      prev.map((line) =>
        line.productId === productId ? { ...line, quantity: nextQuantity } : line
      )
    );
  }

  function updateQuantityDraft(productId: string, value: string) {
    setQuantityDraftByProductId((prev) => ({
      ...prev,
      [productId]: value,
    }));
  }

  function commitQuantityDraft(productId: string) {
    const current = cart.find((line) => line.productId === productId);
    if (!current) return;

    const draft = quantityDraftByProductId[productId];
    if (draft === undefined) return;

    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      clearQuantityDraft(productId);
      return;
    }

    const parsed = Number.parseFloat(trimmed);
    if (!Number.isFinite(parsed)) {
      clearQuantityDraft(productId);
      return;
    }

    const normalized = normalizeEnteredQuantity(current.saleUnit, parsed);
    const minimumAllowed = current.saleUnit === "KG" ? 0.001 : 1;
    if (normalized < minimumAllowed) {
      clearQuantityDraft(productId);
      return;
    }

    const stockUsed = toStockUnits(current.saleUnit, normalized);
    setFeedback(null);
    clearQuantityDraft(productId);
    setCart((prev) =>
      prev.map((line) =>
        line.productId === productId ? { ...line, quantity: normalized } : line
      )
    );
  }

  function updateUnitPrice(productId: string, value: string) {
    const parsed = Number.parseFloat(value);
    const normalized = Number.isFinite(parsed) ? toMoney(Math.max(0, parsed)) : 0;

    setCart((prev) =>
      prev.map((line) =>
        line.productId === productId ? { ...line, unitPrice: normalized } : line
      )
    );
  }

  function applyPreviousPrice(productId: string) {
    const price = previousPrices[productId];
    if (price == null) return;
    setCart((prev) =>
      prev.map((line) =>
        line.productId === productId ? { ...line, unitPrice: toMoney(price) } : line
      )
    );
  }

  function updateDiscountPct(productId: string, value: string) {
    const parsed = Number.parseFloat(value);
    const normalized = Number.isFinite(parsed)
      ? Math.min(100, Math.max(0, Math.round(parsed)))
      : 0;

    setCart((prev) =>
      prev.map((line) =>
        line.productId === productId ? { ...line, discountPct: normalized } : line
      )
    );
  }

  function removeFromCart(productId: string) {
    clearQuantityDraft(productId);
    setCart((prev) => prev.filter((line) => line.productId !== productId));
  }

  function resetSaleForm() {
    setCart([]);
    setSearch("");
    setHighlightedProduct(0);
    setProductKeyboardSelection(false);
    setQuantityDraftByProductId({});
    setSelectedCustomer(null);
    setEditingCustomer(false);
    setCustomerSearch("");
    setPaidNowInput("");
    setDueDateInput("");
    setCostDrafts({});
    setActiveLineId(null);
    setActiveHeldBillId(null);
  }

  /** Stop editing a saved bill and go back to a fresh sale. */
  function leaveEditMode() {
    setEditingSale(null);
    resetSaleForm();
    router.replace("/cashier");
  }

  /** Save a new cost price for a cart product — updates Inventory too. */
  function commitCostDraft(productId: string) {
    const draft = costDrafts[productId];
    if (draft === undefined) return;
    setCostDrafts((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });

    const line = cart.find((l) => l.productId === productId);
    if (!line || draft.trim() === "") return;
    const parsed = Number.parseFloat(draft);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setFeedback({ type: "error", message: language === "ur" ? "لاگت درست درج کریں۔" : "Enter a valid cost price (0 or more)." });
      return;
    }
    const value = toMoney(parsed);
    const previous = line.costPrice;
    if (value === previous) return;

    const applyCost = (cost: number) => {
      setCart((prev) => prev.map((l) => (l.productId === productId ? { ...l, costPrice: cost } : l)));
      setProducts((prev) => prev.map((p) => (p.id === productId ? { ...p, costPrice: cost } : p)));
    };
    applyCost(value);
    setSavingCostId(productId);
    void updateProductCostPriceFromCashier(productId, value)
      .then((result) => {
        if (result.error) {
          applyCost(previous);
          setFeedback({ type: "error", message: result.error });
        } else {
          setFeedback({
            type: "success",
            message: language === "ur" ? `${line.name} کی لاگت انوینٹری میں اپڈیٹ ہو گئی۔` : `Cost price of ${line.name} updated in inventory.`,
          });
        }
      })
      .catch(() => {
        applyCost(previous);
        setFeedback({ type: "error", message: "Could not save the cost price. Check your connection." });
      })
      .finally(() => setSavingCostId(null));
  }

  function persistHeldBills(next: HeldBill[]) {
    setHeldBills(next);
    if (!writeHeldBills(heldBillsKey, next)) {
      setFeedback({ type: "error", message: "Could not save held bills in this browser." });
    }
  }

  /** Drop one held bill, reading the saved list fresh (safe inside async checkout). */
  function forgetHeldBill(id: string) {
    persistHeldBills(readHeldBills(heldBillsKey).filter((b) => b.id !== id));
  }

  function currentBillAsHeld(): HeldBill {
    return {
      // Holding an opened held bill again updates it instead of making a copy
      id: activeHeldBillId ?? generatePendingId("HOLD"),
      savedAtIso: new Date().toISOString(),
      customer: selectedCustomer,
      cart: cart.map((line) => {
        const draft = quantityDraftByProductId[line.productId];
        const parsed = draft !== undefined ? Number.parseFloat(draft) : NaN;
        return Number.isFinite(parsed) && parsed > 0 ? { ...line, quantity: normalizeEnteredQuantity(line.saleUnit, parsed) } : line;
      }),
    };
  }

  /** Park this bill for a waiting customer and start a fresh one. */
  function holdCurrentBill() {
    if (cart.length === 0) {
      setFeedback({ type: "error", message: language === "ur" ? "ہولڈ کرنے سے پہلے آئٹم شامل کریں۔" : "Add items before holding a bill." });
      return;
    }
    const bill = currentBillAsHeld();
    persistHeldBills([bill, ...heldBills.filter((b) => b.id !== bill.id)]);
    resetSaleForm();
    setFeedback({
      type: "success",
      message:
        language === "ur"
          ? `بل ہولڈ ہو گیا (${bill.customer?.name ?? "واک اِن"})۔ "ہولڈ بل" سے واپس کھولیں۔`
          : `Bill held for ${bill.customer?.name ?? "walk-in customer"}. Open it again from Held bills (${formatCombo(shortcuts["cashier.heldBills"])}).`,
    });
    focusField(customerSearchRef.current ?? searchRef.current);
  }

  /**
   * Bring a held bill back into the cart. It stays in the held list until the sale is completed
   * or it is deleted, so nothing is lost if the page is closed. Whatever is in the cart now is held.
   */
  function recallHeldBill(id: string) {
    const bill = heldBills.find((b) => b.id === id);
    if (!bill || id === activeHeldBillId) return;

    if (cart.length > 0) {
      const current = currentBillAsHeld();
      persistHeldBills([current, ...heldBills.filter((b) => b.id !== current.id)]);
    }

    const productById = new Map(products.map((p) => [p.id, p]));
    const restored = bill.cart
      .filter((line) => productById.has(line.productId))
      .map((line) => {
        const product = productById.get(line.productId)!;
        return { ...line, maxStock: product.currentStock, costPrice: toMoney(product.costPrice ?? line.costPrice) };
      });
    const dropped = bill.cart.length - restored.length;

    setCart(restored);
    setActiveHeldBillId(bill.id);
    setActiveLineId(null);
    setQuantityDraftByProductId({});
    setPaidNowInput("");
    setDueDateInput("");
    setSelectedCustomer(bill.customer ? customers.find((c) => c.id === bill.customer!.id) ?? bill.customer : null);
    setEditingCustomer(false);
    setCustomerSearch("");
    setShowHeldBills(false);
    setFeedback(
      dropped > 0
        ? { type: "error", message: `${dropped} item(s) on this bill are no longer in inventory and were removed.` }
        : { type: "success", message: language === "ur" ? "ہولڈ بل کھل گیا۔" : `Held bill for ${bill.customer?.name ?? "walk-in customer"} opened.` }
    );
  }

  /** Second confirmation passed: delete the held bill that is open in the cart. */
  function confirmDeleteHeldBill() {
    if (!deleteHeld) return;
    const bill = heldBills.find((b) => b.id === deleteHeld.id);
    forgetHeldBill(deleteHeld.id);
    setDeleteHeld(null);
    resetSaleForm();
    setFeedback({
      type: "success",
      message: language === "ur" ? "ہولڈ بل ڈیلیٹ ہو گیا۔" : `Held bill for ${bill?.customer?.name ?? "walk-in customer"} deleted.`,
    });
  }

  function openAddProduct() {
    setAddProductName(search.trim());
    setShowProductDropdown(false);
    setAddProductOpen(true);
    if (supplierOptions.length === 0) {
      getSupplierOptionsForCurrentOrganization()
        .then((options) => setSupplierOptions(options))
        .catch(() => { /* supplier is optional */ });
    }
  }

  function handleProductCreated(created: { id: string }, values: ProductFormInput) {
    const product: CashierProduct = {
      id: created.id,
      sku: values.sku.trim(),
      name: values.name.trim(),
      category: values.category,
      currentStock: Math.max(0, Math.floor(Number(values.currentStock) || 0)),
      sellingPrice: toMoney(Number(values.sellingPrice) || 0),
      costPrice: toMoney(Number(values.costPrice) || 0),
    };
    setProducts((prev) => [...prev.filter((p) => p.id !== product.id), product].sort((a, b) => a.name.localeCompare(b.name)));
    setSearch("");
    if (product.currentStock > 0) {
      addProductToCart(product);
      setFeedback({ type: "success", message: `${product.name} added to inventory and to this bill.` });
      // The cart row renders after this update; focus its price once it exists.
      justAddedProductRef.current = product.id;
      setTimeout(() => focusField(priceRefs.current[product.id]), 80);
    } else {
      setFeedback({ type: "error", message: `${product.name} was added to inventory with 0 stock. Add stock before selling it.` });
      requestAnimationFrame(() => focusField(searchRef.current));
    }
  }

  function handleQuickAddFromSearch(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!showProductDropdown) { setShowProductDropdown(true); return; }
      const next = Math.max(0, Math.min(filteredProducts.length - 1, highlightedProduct + (event.key === "ArrowDown" ? 1 : -1)));
      setHighlightedProduct(next);
      setProductKeyboardSelection(true);
      document.getElementById(`product-option-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!showProductDropdown) { setShowProductDropdown(true); return; }
      const match = filteredProducts[highlightedProduct];
      if (match) selectProduct(match);
      else if (canEditInventory && search.trim()) openAddProduct();
    } else if (event.key === "Escape") {
      setSearch("");
      setHighlightedProduct(0);
      setProductKeyboardSelection(false);
      setShowProductDropdown(false);
    }
  }

  function handleCheckout() {
    if (checkoutLock.current || isPending) return;
    if (cart.length === 0) {
      setFeedback({ type: "error", message: labels.addAtLeastOne });
      return;
    }

    if (!canCheckout) {
      setFeedback({ type: "error", message: labels.noCheckoutPermission });
      return;
    }

    setFeedback(null);

    const saleItems = cart.map((line) => ({
      productId: line.productId,
      quantity: quantityDraftByProductId[line.productId] !== undefined
        ? Number(quantityDraftByProductId[line.productId]) : line.quantity,
      unitPrice: line.unitPrice,
      saleUnit: line.saleUnit,
      discountPct: line.discountPct,
    }));
    const invalidIndex = saleItems.findIndex((item, i) => !Number.isFinite(item.quantity) || item.quantity < 1 || !Number.isInteger(item.quantity));
    if (invalidIndex >= 0) {
      setFeedback({ type: "error", message: "Enter a valid quantity before printing." });
      focusField(quantityRefs.current[saleItems[invalidIndex].productId]);
      return;
    }
    if (paidNowInvalid) {
      setFeedback({ type: "error", message: language === "ur" ? "ادا شدہ رقم 0 اور کل رقم کے درمیان ہونی چاہیے۔" : "Paid amount must be between 0 and the bill total." });
      return;
    }
    if (loanAmount > 0 && !selectedCustomer) {
      setFeedback({ type: "error", message: language === "ur" ? "ادھار کے لیے کسٹمر منتخب کریں۔" : "Select a customer to give this bill on loan (credit)." });
      focusField(customerSearchRef.current);
      return;
    }
    const heldBillToClose = activeHeldBillId;
    const checkoutPaidAmount = loanAmount > 0 ? paidNow : null;
    const checkoutDueDate = loanAmount > 0 ? effectiveDueDate : null;
    // Reserve the window during the keyboard/click gesture, before saving asynchronously.
    const printWindow = window.open("", "_blank", "width=420,height=760");
    if (!printWindow) {
      setFeedback({ type: "error", message: "Allow pop-ups for this site, then try again. The sale has not been saved." });
      return;
    }
    printWindow.document.body.textContent = "Preparing receipt…";
    checkoutLock.current = true;
    const tenderedAmount = 0;

    if (editingSale && !isOnline) {
      printWindow.close();
      checkoutLock.current = false;
      setFeedback({ type: "error", message: language === "ur" ? "بل میں تبدیلی کے لیے انٹرنیٹ ضروری ہے۔" : "You need to be online to save changes to a bill." });
      return;
    }

    // ── Offline path ──────────────────────────────────────────────────────
    if (!isOnline) {
      try {
      const checkoutCart = cart.map((line, i) => ({ ...line, quantity: saleItems[i].quantity }));
      const checkoutGross = toMoney(checkoutCart.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0));
      const checkoutDiscount = toMoney(checkoutCart.reduce((sum, line) => sum + toMoney(line.quantity * line.unitPrice * line.discountPct / 100), 0));
      const pendingId = generatePendingId("PEND");
      const tempReceipt: CashierSaleReceipt = {
        orderId: pendingId,
        orderNumber: pendingId,
        createdAtIso: new Date().toISOString(),
        subtotal: checkoutGross,
        discountTotal: checkoutDiscount,
        totalAmount: toMoney(checkoutGross - checkoutDiscount),
        itemCount: checkoutCart.reduce((n, l) => n + l.quantity, 0),
        cashierName: propCashierName ?? (language === "ur" ? "آف لائن" : "Offline"),
        customerName: selectedCustomer?.name ?? null,
        organizationName: propOrganizationName ?? "",
        currencyCode,
        customerId: selectedCustomer?.id ?? null,
        paidAmount: checkoutPaidAmount ?? toMoney(checkoutGross - checkoutDiscount),
        balanceAmount: checkoutPaidAmount === null ? 0 : toMoney(checkoutGross - checkoutDiscount - checkoutPaidAmount),
        dueDateIso: checkoutDueDate ? new Date(`${checkoutDueDate}T23:59:59`).toISOString() : null,
        items: checkoutCart.map((line) => {
          const lineGross = toMoney(line.quantity * line.unitPrice);
          const discountAmount = toMoney(lineGross * line.discountPct / 100);
          return {
            productId: line.productId,
            sku: line.sku,
            name: line.name,
            quantity: line.quantity,
            saleUnit: line.saleUnit,
            stockUnitsDeducted: toStockUnits(line.saleUnit, line.quantity),
            unitPrice: line.unitPrice,
            discountPct: line.discountPct,
            discountAmount,
            lineTotal: toMoney(lineGross - discountAmount),
            remainingStock: line.maxStock - toStockUnits(line.saleUnit, line.quantity),
          };
        }),
      };

      queuePendingSale({
        id: pendingId,
        createdAtIso: new Date().toISOString(),
        items: saleItems,
        tenderedAmount,
        customerName: selectedCustomer?.name ?? null,
        customerId: selectedCustomer?.id ?? null,
        paidAmount: checkoutPaidAmount,
        dueDateIso: checkoutDueDate,
        tempReceipt,
      });

      if (!getPendingSales().some(sale => sale.id === pendingId)) {
        throw new Error("Offline storage unavailable");
      }

      setProducts((prev) =>
        prev.map((product) => {
          const cartLine = checkoutCart.find((l) => l.productId === product.id);
          if (!cartLine) return product;
          const deducted = toStockUnits(cartLine.saleUnit, cartLine.quantity);
          return { ...product, currentStock: product.currentStock - deducted };
        })
      );

      if (heldBillToClose) forgetHeldBill(heldBillToClose);
      setSaleHistory((prev) => [tempReceipt, ...prev]);
      setSelectedReceiptId(tempReceipt.orderId);
      setHistoryPage(1);

      if (tenderedAmount > 0) {
        setTenderedByOrderId((prev) => ({ ...prev, [tempReceipt.orderId]: tenderedAmount }));
      }

      resetSaleForm();
      setFeedback({
        type: "success",
        message:
          language === "ur"
            ? "سیل آف لائن محفوظ ہو گئی۔ انٹرنیٹ بحال ہونے پر خودکار sync ہو گا۔"
            : "Sale saved offline. It will sync automatically when you reconnect.",
      });
      checkoutLock.current = false;
      void handlePrintSlip(tempReceipt, printWindow);
      focusField(searchRef.current);
      return;
      } catch {
        printWindow.close();
        setFeedback({ type: "error", message: "Could not save the offline sale. Your cart has been kept." });
      } finally {
        checkoutLock.current = false;
      }
      return;
    }

    // ── Online path ───────────────────────────────────────────────────────
    startTransition(async () => {
      try {
      const checkoutInput = {
        items: saleItems,
        customerId: selectedCustomer?.id ?? null,
        paidAmount: checkoutPaidAmount,
        dueDateIso: checkoutDueDate,
      };
      const savingEdit = editingSale;
      const result = savingEdit
        ? await updateCashierSaleForCurrentOrganization(savingEdit.orderId, checkoutInput)
        : await completeCashierSaleForCurrentOrganization(checkoutInput);

      if (result.error || !result.receipt) {
        printWindow.close();
        setFeedback({
          type: "error",
          message:
            result.error ||
            (language === "ur"
              ? "سیل مکمل نہیں ہو سکی۔ دوبارہ کوشش کریں۔"
              : "Unable to complete sale. Please try again."),
        });
        return;
      }

      const completedReceipt = result.receipt;
      if (heldBillToClose) forgetHeldBill(heldBillToClose);

      const remainingStockByProduct = new Map<string, number>();
      for (const line of completedReceipt.items) {
        remainingStockByProduct.set(line.productId, line.remainingStock);
      }

      setProducts((prev) =>
        prev.map((product) => {
          const remaining = remainingStockByProduct.get(product.id);
          if (remaining === undefined) return product;
          return { ...product, currentStock: remaining };
        })
      );

      setSaleHistory((prev) => [
        completedReceipt,
        ...prev.filter((entry) => entry.orderId !== completedReceipt.orderId),
      ]);
      setSelectedReceiptId(completedReceipt.orderId);
      setHistoryPage(1);

      setTenderedByOrderId((prev) => {
        const next = { ...prev };
        if (tenderedAmount > 0) {
          next[completedReceipt.orderId] = tenderedAmount;
        } else {
          delete next[completedReceipt.orderId];
        }
        return next;
      });

      resetSaleForm();
      if (savingEdit) {
        setEditingSale(null);
        router.replace("/cashier");
        setFeedback({
          type: "success",
          message: language === "ur"
            ? `بل ${savingEdit.orderNumber} اپ ڈیٹ ہو گیا اور اسٹاک درست کر دیا گیا۔`
            : `Bill ${savingEdit.orderNumber} updated and stock adjusted.`,
        });
      } else {
        setFeedback({ type: "success", message: labels.saleSaved });
      }
      await handlePrintSlip(completedReceipt, printWindow);
      focusField(searchRef.current);
      } catch {
        printWindow.close();
        setFeedback({ type: "error", message: "Checkout could not be confirmed. Check Sales History before retrying." });
      } finally {
        checkoutLock.current = false;
      }
    });
  }

  useEffect(() => {
    keyActionsRef.current = {
      checkout: handleCheckout,
      hold: () => { if (cart.length > 0 && !isPending && !editingSale) holdCurrentBill(); },
      removeLine: () => {
        if (!activeLine || isPending) return;
        removeFromCart(activeLine.productId);
        setActiveLineId(null);
        cartSectionRef.current?.focus();
      },
      changeRate: () => { if (activeLine) focusField(priceRefs.current[activeLine.productId]); },
    };
  });

  async function handlePrintSlip(targetReceipt: CashierSaleReceipt, reservedWindow?: Window) {
    const targetTenderedAmount =
      targetReceipt.orderId in tenderedByOrderId
        ? tenderedByOrderId[targetReceipt.orderId]
        : null;

    const popup = reservedWindow ?? window.open("", "_blank", "width=420,height=760");
    if (!popup || popup.closed) {
      setFeedback({ type: "error", message: "The receipt is saved. Use Sales History to print it." });
      return;
    }
    let branding = { name: propOrganizationName ?? targetReceipt.organizationName, logoUrl: initialLogoUrl, address: initialAddress, phone: initialPhone };
    if (isOnline) {
      try { branding = await getCurrentOrganizationBranding(); }
      catch { /* Use branding already loaded with the page. */ }
    }
    const { logoUrl: orgLogoUrl, address: orgAddress, phone: orgPhone } = branding;


    const printReceiptChangeDue =
      targetTenderedAmount !== null
        ? Math.max(0, toMoney(targetTenderedAmount - targetReceipt.totalAmount))
        : null;
    const printReceiptAmountDue =
      targetTenderedAmount !== null
        ? Math.max(0, toMoney(targetReceipt.totalAmount - targetTenderedAmount))
        : null;

    const hasDiscount = targetReceipt.items.some((l) => l.discountPct > 0);

    const rowMarkup = targetReceipt.items
      .map(
        (line) => `
          <tr>
            <td>${escapeHtml(line.sku)}</td>
            <td>${escapeHtml(line.name)}</td>
            <td style="text-align:right;">${escapeHtml(formatSaleQuantity(line.quantity, line.saleUnit))}</td>
            <td style="text-align:right;">${escapeHtml(formatMoney(line.unitPrice))}</td>
            ${hasDiscount ? `<td style="text-align:right;">${line.discountPct > 0 ? `${line.discountPct}%` : "—"}</td>` : ""}
            <td style="text-align:right;">${escapeHtml(formatMoney(line.lineTotal))}</td>
          </tr>
        `
      )
      .join("");

    const logoHtml = orgLogoUrl
      ? `<div style="text-align:center;margin-bottom:10px;"><img src="${escapeHtml(orgLogoUrl)}" alt="Logo" style="max-height:64px;max-width:180px;object-fit:contain;" /></div>`
      : "";
    const addressHtml = orgAddress
      ? `<p class="meta" style="text-align:center;">${escapeHtml(orgAddress)}</p>`
      : "";
    const phoneHtml = orgPhone
      ? `<p class="meta" style="text-align:center;">${escapeHtml(orgPhone)}</p>`
      : "";
    const customerHtml = targetReceipt.customerName
      ? `<div class="customer-box">
          <p class="meta"><strong>${language === "ur" ? "کسٹمر" : "Customer"}:</strong> ${escapeHtml(targetReceipt.customerName)}</p>
         </div>`
      : "";

    popup.document.write(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${escapeHtml(targetReceipt.orderNumber)}</title>
          <style>
            body { font-family: Arial, sans-serif; margin: 20px; color: #111827; }
            h1 { margin: 0 0 4px; font-size: 17px; text-align: center; }
            .org-header { text-align: center; margin-bottom: 10px; border-bottom: 1px solid #d1d5db; padding-bottom: 10px; }
            .meta { font-size: 12px; color: #374151; margin: 2px 0; }
            .customer-box { margin: 8px 0; padding: 6px 8px; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 4px; }
            table { width: 100%; border-collapse: collapse; margin-top: 14px; }
            th, td { border-bottom: 1px solid #e5e7eb; padding: 6px 0; font-size: 12px; }
            th { text-align: left; font-weight: 700; }
            .totals { margin-top: 12px; font-size: 12px; }
            .totals .line { display: flex; justify-content: space-between; margin-top: 4px; }
            .totals .discount { color: #059669; }
            .footer { margin-top: 18px; text-align: center; font-size: 11px; color: #9ca3af; border-top: 1px solid #e5e7eb; padding-top: 8px; }
          </style>
        </head>
        <body>
          <div class="org-header">
            ${logoHtml}
            <h1>${escapeHtml(branding.name)}</h1>
            ${addressHtml}
            ${phoneHtml}
          </div>

          <p class="meta" style="text-align:center;font-weight:600;font-size:13px;">${escapeHtml(labels.receiptTitle)}</p>
          <p class="meta">${escapeHtml(labels.orderNumber)}: <strong>${escapeHtml(targetReceipt.orderNumber)}</strong></p>
          <p class="meta">${escapeHtml(labels.soldAt)}: ${escapeHtml(formatDateTimeStable(targetReceipt.createdAtIso))}</p>
          <p class="meta">${escapeHtml(labels.soldBy)}: ${escapeHtml(targetReceipt.cashierName)}</p>
          ${customerHtml}

          <table>
            <thead>
              <tr>
                <th>SKU</th>
                <th>${language === "ur" ? "آئٹم" : "Item"}</th>
                <th style="text-align:right;">${escapeHtml(labels.qty)}</th>
                <th style="text-align:right;">${escapeHtml(labels.unitPrice)}</th>
                ${hasDiscount ? `<th style="text-align:right;">${escapeHtml(labels.discount)}</th>` : ""}
                <th style="text-align:right;">${escapeHtml(labels.subtotal)}</th>
              </tr>
            </thead>
            <tbody>
              ${rowMarkup}
            </tbody>
          </table>

          <div class="totals">
            <div class="line"><span>${escapeHtml(labels.soldUnits)}</span><strong>${escapeHtml(formatNumber(targetReceipt.itemCount))}</strong></div>
            ${hasDiscount ? `<div class="line"><span>${escapeHtml(labels.grossTotal)}</span><strong>${escapeHtml(formatMoney(targetReceipt.subtotal))}</strong></div>` : ""}
            ${hasDiscount ? `<div class="line discount"><span>${escapeHtml(labels.totalDiscount)}</span><strong>-${escapeHtml(formatMoney(targetReceipt.discountTotal))}</strong></div>` : ""}
            <div class="line"><span>${escapeHtml(labels.subtotal)}</span><strong>${escapeHtml(formatMoney(targetReceipt.totalAmount))}</strong></div>
            ${
              targetTenderedAmount !== null
                ? `<div class="line"><span>${escapeHtml(labels.cashReceived)}</span><strong>${escapeHtml(formatMoney(targetTenderedAmount))}</strong></div>`
                : ""
            }
            ${
              targetTenderedAmount !== null && printReceiptAmountDue !== null && printReceiptAmountDue > 0
                ? `<div class="line"><span>${escapeHtml(labels.amountDue)}</span><strong>${escapeHtml(formatMoney(printReceiptAmountDue))}</strong></div>`
                : ""
            }
            ${
              targetTenderedAmount !== null && printReceiptChangeDue !== null && (printReceiptAmountDue === null || printReceiptAmountDue === 0)
                ? `<div class="line"><span>${escapeHtml(labels.changeDue)}</span><strong>${escapeHtml(formatMoney(printReceiptChangeDue))}</strong></div>`
                : ""
            }
            ${
              (targetReceipt.balanceAmount ?? 0) > 0
                ? `<div class="line"><span>${language === "ur" ? "ادا شدہ" : "Paid"}</span><strong>${escapeHtml(formatMoney(targetReceipt.paidAmount ?? 0))}</strong></div>
                   <div class="line" style="color:#b91c1c;"><span>${language === "ur" ? "بقایا (ادھار)" : "Remaining (loan)"}</span><strong>${escapeHtml(formatMoney(targetReceipt.balanceAmount ?? 0))}</strong></div>
                   ${targetReceipt.dueDateIso ? `<div class="line"><span>${language === "ur" ? "ادائیگی کی تاریخ" : "Pay by"}</span><strong>${escapeHtml(formatShortDate(targetReceipt.dueDateIso))}</strong></div>` : ""}`
                : ""
            }
          </div>
          <div class="footer">Thank you for your business!</div>
        </body>
      </html>
    `);

    popup.onafterprint = () => {
      popup.close();
      window.focus();
      if (mode === "pos") focusField(searchRef.current);
    };
    popup.document.close();
    await Promise.all(Array.from(popup.document.images).map(img => img.decode().catch(() => {})));
    if (!popup.closed) {
      popup.focus();
      popup.print();
    }
  }

  return (
    <div className="space-y-4">
      {/* ── Title + sale tools (top-right) ─────────────────────────── */}
      {mode === "pos" && (
      <div className="flex flex-wrap items-center justify-between gap-2">
        {title ? <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">{title}</h1> : <span />}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setHelpOpen(true)} className="h-8 gap-1.5 rounded-lg text-xs" title={language === "ur" ? "تمام شارٹ کٹ کیز" : "All shortcut keys"}>
            <Keyboard className="h-3.5 w-3.5" />
            {language === "ur" ? "کیز" : "Keys"} ({formatCombo(shortcuts["cashier.help"])})
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={toggleExpanded} className="hidden h-8 gap-1.5 rounded-lg text-xs md:inline-flex" title={`${language === "ur" ? "سائیڈ مینو چھپائیں / دکھائیں" : "Hide / show the side menu"} (${formatCombo(shortcuts["cashier.expand"])})`}>
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            {expanded ? (language === "ur" ? "چھوٹا کریں" : "Exit full screen") : (language === "ur" ? "بڑا کریں" : "Expand")}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={holdCurrentBill} disabled={cart.length === 0 || isPending || !!editingSale} className="h-8 gap-1.5 rounded-lg text-xs" title={`${language === "ur" ? "یہ بل انتظار میں رکھیں" : "Keep this bill aside while the customer decides"} (${formatCombo(shortcuts["cashier.holdBill"])})`}>
            <Pause className="h-3.5 w-3.5" />
            {language === "ur" ? "بل ہولڈ کریں" : "Hold bill"} ({formatCombo(shortcuts["cashier.holdBill"])})
          </Button>
          <div className="relative">
            <Button type="button" variant="outline" size="sm" onClick={() => setShowHeldBills((v) => !v)} aria-expanded={showHeldBills} className="h-8 gap-1.5 rounded-lg text-xs">
              <Clock className="h-3.5 w-3.5" />
              {language === "ur" ? "ہولڈ بل" : "Held bills"} ({formatCombo(shortcuts["cashier.heldBills"])})
              {heldBills.length > 0 && <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">{heldBills.length}</span>}
            </Button>
            {showHeldBills && (
              <div className="absolute right-0 top-full z-50 mt-1 w-[min(92vw,360px)] rounded-xl border border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                {heldBills.length === 0 ? (
                  <p className="px-2 py-4 text-center text-sm text-zinc-500">{language === "ur" ? "کوئی ہولڈ بل نہیں۔" : "No bills on hold."}</p>
                ) : (
                  <ul className="max-h-80 space-y-1.5 overflow-y-auto">
                    {heldBills.map((bill) => {
                      const billTotal = toMoney(bill.cart.reduce((sum, l) => sum + toMoney(l.quantity * l.unitPrice * (1 - l.discountPct / 100)), 0));
                      const isOpenNow = bill.id === activeHeldBillId;
                      return (
                        <li key={bill.id} className="flex items-center gap-2 rounded-lg border border-zinc-200/70 px-2.5 py-2 dark:border-zinc-700/60">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{bill.customer ? bill.customer.name : (language === "ur" ? "واک اِن کسٹمر" : "Walk-in customer")}</p>
                            <p className="truncate text-xs text-zinc-500">{bill.cart.length} {language === "ur" ? "آئٹم" : bill.cart.length === 1 ? "item" : "items"} · {formatMoney(billTotal)} · {language === "ur" ? "ہولڈ" : "held"} {formatShortDate(bill.savedAtIso)} {new Date(bill.savedAtIso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
                          </div>
                          {isOpenNow ? (
                            <span className="rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">{language === "ur" ? "کھلا ہے" : "Open now"}</span>
                          ) : (
                            <Button type="button" size="sm" onClick={() => recallHeldBill(bill.id)} className="h-7 gap-1 rounded-lg bg-emerald-600 px-2 text-xs text-white hover:bg-emerald-700">
                              <Play className="h-3 w-3" />{language === "ur" ? "کھولیں" : "Open"}
                            </Button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {heldBills.length > 0 && (
                  <p className="mt-2 px-1 text-[11px] text-zinc-500">
                    {language === "ur"
                      ? "ہولڈ بل سیل مکمل ہونے تک محفوظ رہتے ہیں۔ ڈیلیٹ کرنے کے لیے بل کھولیں۔"
                      : "Held bills stay saved until the sale is completed. To delete one, open it first."}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* ── A held bill is open in the cart ─────────────────────────── */}
      {mode === "pos" && activeHeldBillId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
          <span>
            {language === "ur"
              ? `ہولڈ بل کھلا ہے — سیل مکمل کریں (${formatCombo(shortcuts["cashier.checkout"])}) یا دوبارہ ہولڈ کریں (${formatCombo(shortcuts["cashier.holdBill"])})۔`
              : `Held bill is open — complete the sale (${formatCombo(shortcuts["cashier.checkout"])}) or hold it again (${formatCombo(shortcuts["cashier.holdBill"])}).`}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => setDeleteHeld({ id: activeHeldBillId, step: 1, typed: "" })} disabled={isPending} className="h-7 gap-1 rounded-lg border-red-200 text-xs text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400">
            <Trash2 className="h-3.5 w-3.5" />
            {language === "ur" ? "ہولڈ بل ڈیلیٹ کریں" : "Delete held bill"}
          </Button>
        </div>
      )}

      {/* ── Feedback banner ─────────────────────────────────────────── */}
      {feedback && (
        <div className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium ${
          feedback.type === "error"
            ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
        }`}>
          {feedback.message}
        </div>
      )}

      {/* ── Editing a saved bill ─────────────────────────────────────── */}
      {mode === "pos" && editingSale && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
          <span>
            <strong>{language === "ur" ? "بل میں ترمیم" : "Editing bill"} {editingSale.orderNumber}</strong>
            {editingSale.invoiceNumber ? ` · ${editingSale.invoiceNumber}` : ""}
            {" — "}
            {language === "ur"
              ? "آئٹم شامل کریں، ہٹائیں یا بدلیں، پھر محفوظ کریں۔ اسٹاک خود درست ہو جائے گا۔"
              : "add, remove or change items, then save. Stock is adjusted for you."}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={leaveEditMode} disabled={isPending} className="h-7 rounded-lg text-xs">
            {language === "ur" ? "ترمیم منسوخ" : "Cancel edit"}
          </Button>
        </div>
      )}

      {/* ══════════════ HISTORY TAB ════════════════════════════════ */}
      {mode === "history" && (
        <div className="space-y-5">
          {selectedReceipt ? (
        <div className="rounded-2xl border border-zinc-200/60 dark:border-zinc-700/60 bg-white/80 dark:bg-zinc-900/80 backdrop-blur-sm shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-800/40">
            <span className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">{labels.receiptTitle}</span>
            <Button
              type="button"
              variant="outline"
              onClick={() => handlePrintSlip(selectedReceipt)}
              className="rounded-xl h-8 text-xs gap-1.5 border-zinc-200 dark:border-zinc-700"
            >
              <Printer className="h-3.5 w-3.5" />
              {labels.printSlip}
            </Button>
          </div>
          <div className="p-5 space-y-4">
            <div className="grid gap-2 rounded-xl border border-zinc-100 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-800/30 p-3 text-sm sm:grid-cols-2">
              <p>
                <span className="text-zinc-500 dark:text-zinc-400">{labels.orderNumber}: </span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {selectedReceipt.orderNumber}
                </span>
              </p>
              <p>
                <span className="text-zinc-500 dark:text-zinc-400">{labels.soldAt}: </span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatDateTimeStable(selectedReceipt.createdAtIso)}
                </span>
              </p>
              <p>
                <span className="text-zinc-500 dark:text-zinc-400">{labels.soldBy}: </span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {selectedReceipt.cashierName}
                </span>
              </p>
              <p>
                <span className="text-zinc-500 dark:text-zinc-400">{labels.soldUnits}: </span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatNumber(selectedReceipt.itemCount)}
                </span>
              </p>
              {selectedReceipt.customerName && (
                <p className="sm:col-span-2">
                  <span className="text-zinc-500 dark:text-zinc-400">{labels.customerLabel.replace(" (optional)", "").replace(" (اختیاری)", "")}: </span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {selectedReceipt.customerName}
                  </span>
                  {selectedReceipt.customerId && (
                    <Link href={`/loans?customer=${selectedReceipt.customerId}`} className="ml-2 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400">
                      {language === "ur" ? "کھاتہ دیکھیں" : "Open loan record"}
                    </Link>
                  )}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-zinc-100 dark:border-zinc-800 overflow-hidden">
              <div className="overflow-x-auto">
                <div className={selectedReceipt.discountTotal > 0 ? "min-w-[720px]" : "min-w-[640px]"}>
                  <div style={{ gridTemplateColumns: receiptGridColumns }} className="grid px-3 py-2 bg-zinc-50/80 dark:bg-zinc-800/40 border-b border-zinc-100 dark:border-zinc-800">
                    {["SKU", language === "ur" ? "آئٹم" : "Item", labels.qty, labels.unitPrice, ...(selectedReceipt.discountTotal > 0 ? [labels.discount] : []), labels.subtotal, ...(showBillProfit ? [language === "ur" ? "منافع" : "Profit"] : [])].map((h, i) => (
                      <span key={i} className={`text-[11px] font-semibold uppercase tracking-wide text-zinc-400 ${i >= 2 ? "text-right" : ""}`}>{h}</span>
                    ))}
                  </div>
                  {selectedReceipt.items.map((line) => (
                    <div
                      key={`${selectedReceipt.orderId}-${line.productId}-${line.saleUnit}`}
                      style={{ gridTemplateColumns: receiptGridColumns }}
                      className="grid items-center px-3 py-2.5 border-b border-zinc-100/60 dark:border-zinc-800/40 last:border-0 hover:bg-zinc-50/50 dark:hover:bg-zinc-800/20 transition-colors"
                    >
                      <span className="font-mono text-[11px] text-zinc-400 bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded w-fit">{line.sku}</span>
                      <span className="text-sm text-zinc-700 dark:text-zinc-300 truncate pr-2">{withUrduMeaning(line.name, language)}</span>
                      <span className="text-sm text-right text-zinc-600 dark:text-zinc-400">{formatSaleQuantity(line.quantity, line.saleUnit)}</span>
                      <span className="text-sm text-right text-zinc-600 dark:text-zinc-400">{formatMoney(line.unitPrice)}</span>
                      {selectedReceipt.discountTotal > 0 && (
                        <span className="text-sm text-right text-emerald-600 dark:text-emerald-400">
                          {line.discountPct > 0 ? `${line.discountPct}%` : "—"}
                        </span>
                      )}
                      <span className="text-sm text-right font-semibold text-zinc-900 dark:text-zinc-100">{formatMoney(line.lineTotal)}</span>
                      {showBillProfit && (
                        <span className={`text-sm text-right font-medium ${(line.profit ?? 0) >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                          {line.profit === undefined ? "—" : formatMoney(line.profit)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-zinc-100 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-800/30 p-3 text-sm">
              {selectedReceipt.discountTotal > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500 dark:text-zinc-400">{labels.grossTotal}</span>
                  <span className="text-zinc-700 dark:text-zinc-300">{formatMoney(selectedReceipt.subtotal)}</span>
                </div>
              )}
              {selectedReceipt.discountTotal > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-emerald-700 dark:text-emerald-400">{labels.totalDiscount}</span>
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">-{formatMoney(selectedReceipt.discountTotal)}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">{labels.subtotal}</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatMoney(selectedReceipt.totalAmount)}
                  {(selectedReceipt.returnedAmount ?? 0) > 0 && <span className="block text-sm font-normal text-amber-600">Returned: {formatMoney(selectedReceipt.returnedAmount ?? 0)} · Net: {formatMoney(selectedReceipt.netAmount ?? selectedReceipt.totalAmount)}</span>}
                </span>
              </div>
              {selectedReceipt.paidAmount !== undefined && (
                <div className="flex items-center justify-between">
                  <span className="text-zinc-600 dark:text-zinc-300">{language === "ur" ? "ادا شدہ" : "Paid"}</span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">{formatMoney(selectedReceipt.paidAmount)}</span>
                </div>
              )}
              {(selectedReceipt.balanceAmount ?? 0) > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-rose-700 dark:text-rose-400">
                    {language === "ur" ? "بقایا (ادھار)" : "Remaining (loan)"}
                    {selectedReceipt.dueDateIso && <span className="ml-1 text-xs text-zinc-500">· {language === "ur" ? "آخری تاریخ" : "due"} {formatShortDate(selectedReceipt.dueDateIso)}</span>}
                  </span>
                  <span className="font-semibold text-rose-700 dark:text-rose-400">{formatMoney(selectedReceipt.balanceAmount ?? 0)}</span>
                </div>
              )}
              {showBillProfit && selectedReceipt.profit !== undefined && (
                <div className="flex items-center justify-between border-t border-dashed border-zinc-200 pt-2 dark:border-zinc-700">
                  <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300"><TrendingUp className="h-3.5 w-3.5 text-emerald-600" />{language === "ur" ? "منافع" : "Profit"}</span>
                  <span className={`font-semibold ${selectedReceipt.profit >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>{formatMoney(selectedReceipt.profit)}</span>
                </div>
              )}
              {selectedTenderedAmount !== null && (
                <div className="flex items-center justify-between">
                  <span className="text-zinc-600 dark:text-zinc-300">{labels.cashReceived}</span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {formatMoney(selectedTenderedAmount)}
                  </span>
                </div>
              )}
              {selectedTenderedAmount !== null && receiptAmountDue !== null && receiptAmountDue > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-zinc-600 dark:text-zinc-300">{labels.amountDue}</span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {formatMoney(receiptAmountDue)}
                  </span>
                </div>
              )}
              {selectedTenderedAmount !== null && receiptChangeDue !== null && (receiptAmountDue === null || receiptAmountDue === 0) && (
                <div className="flex items-center justify-between">
                  <span className="text-zinc-600 dark:text-zinc-300">{labels.changeDue}</span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {formatMoney(receiptChangeDue)}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-zinc-200/60 dark:border-zinc-700/60 bg-white/80 dark:bg-zinc-900/80 backdrop-blur-sm shadow-sm overflow-hidden">
          <div className="px-5 py-4">
            <p className="rounded-xl border border-zinc-100 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-800/30 p-4 text-sm text-zinc-600 dark:text-zinc-300">
              {labels.noSlipSelected}
            </p>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-zinc-200/60 dark:border-zinc-700/60 bg-white/80 dark:bg-zinc-900/80 backdrop-blur-sm shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-800/40">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{labels.historyTitle}</span>
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400 pointer-events-none" />
            <Input
              value={historySearch}
              onChange={(e) => { setHistorySearch(e.target.value); setHistoryPage(1); }}
              placeholder={labels.historySearchPlaceholder}
              className="pl-9 h-8 w-full rounded-xl border-zinc-200 dark:border-zinc-700 bg-white/80 dark:bg-zinc-800/80 text-sm"
            />
          </div>
        </div>

        {visibleHistoryRows.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-zinc-400 dark:text-zinc-500">{labels.noSlipHistory}</div>
        ) : (
          <div>
            <div className="overflow-x-auto">
              <div className="min-w-[720px]">
                <div style={{ gridTemplateColumns: historyGridColumns }} className="grid gap-3 px-5 py-2 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/20">
                  {[language === "ur" ? "کسٹمر / بل" : "Customer / Bill", labels.historyDate, labels.historyItems, language === "ur" ? "خالص رقم" : "Net Total", ...(showBillProfit ? [language === "ur" ? "منافع" : "Profit"] : []), ""].map((h, i) => (
                    <span key={i} className={`text-[11px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500 ${i >= 2 ? "text-right" : ""}`}>{h}</span>
                  ))}
                </div>
                {visibleHistoryRows.map((entry) => {
                  const isSelected = selectedReceipt?.orderId === entry.orderId;
                  return (
                    <div
                      key={entry.orderId}
                      style={{ gridTemplateColumns: historyGridColumns }}
                      className={`group grid gap-3 items-center px-5 py-3 border-b border-zinc-100/60 dark:border-zinc-800/40 last:border-0 transition-colors ${isSelected ? "bg-emerald-50/60 dark:bg-emerald-950/20" : "hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"}`}
                    >
                      <div className="min-w-0">
                        {entry.customerName && entry.customerId ? (
                          <Link
                            href={`/loans?customer=${entry.customerId}`}
                            title={language === "ur" ? "کھاتہ دیکھیں" : "Open loan record"}
                            className={`block truncate font-semibold text-sm hover:underline ${isSelected ? "text-emerald-700 dark:text-emerald-400" : "text-zinc-900 dark:text-zinc-100"}`}
                          >
                            {entry.customerName}
                          </Link>
                        ) : (
                          <span className={`block truncate text-sm ${entry.customerName ? "font-semibold text-zinc-900 dark:text-zinc-100" : "italic text-zinc-500 dark:text-zinc-400"}`}>
                            {entry.customerName ?? labels.walkIn}
                          </span>
                        )}
                        <span className={`block truncate text-[11px] ${isSelected ? "text-emerald-700/80 dark:text-emerald-400/80" : "text-zinc-400 dark:text-zinc-500"}`}>{entry.orderNumber}</span>
                      </div>
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">{formatDateTimeStable(entry.createdAtIso)}</span>
                      <span className="text-sm text-right text-zinc-600 dark:text-zinc-400">{formatNumber(entry.itemCount)}</span>
                      <span className="text-sm text-right font-semibold text-zinc-900 dark:text-zinc-100">
                        {formatMoney(entry.netAmount ?? entry.totalAmount)}
                        {(entry.returnedAmount ?? 0) > 0 && <span className="block text-xs font-normal text-amber-600">Returned: {formatMoney(entry.returnedAmount ?? 0)}</span>}
                        {(entry.balanceAmount ?? 0) > 0 && <span className="block text-xs font-medium text-rose-600 dark:text-rose-400">{language === "ur" ? "بقایا" : "Due"}: {formatMoney(entry.balanceAmount ?? 0)}</span>}
                      </span>
                      {showBillProfit && (
                        <span className={`text-sm text-right font-medium ${(entry.profit ?? 0) >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                          {entry.profit === undefined ? "—" : formatMoney(entry.profit)}
                        </span>
                      )}
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setSelectedReceiptId(entry.orderId)}
                          className={`inline-flex items-center rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${isSelected ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400" : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-700"}`}
                        >
                          {labels.viewSlip}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="px-5 py-3 border-t border-zinc-100 dark:border-zinc-800">
              <TablePagination
                page={safeHistoryPage}
                pageSize={historyPageSize}
                totalItems={filteredSaleHistory.length}
                totalPages={totalHistoryPages}
                onPageChange={setHistoryPage}
                onPageSizeChange={(size) => { setHistoryPageSize(size); setHistoryPage(1); }}
                labels={{ showing: labels.showing, of: labels.of, rowsPerPage: labels.rowsPerPage, page: labels.page, previous: labels.previous, next: labels.next }}
              />
            </div>
          </div>
        )}
      </div>
      </div>
      )}

      {/* ══════════════ POS TAB ════════════════════════════════════ */}
      {mode === "pos" && (
      <>
      <fieldset disabled={isPending} className="min-w-0">
        {/* ══ Classic counter screen (blue, like the old DOS sale invoice) ══ */}
        <div
          ref={cartSectionRef}
          tabIndex={-1}
          className="relative flex min-h-[calc(100dvh-120px)] flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white text-sm text-zinc-900 shadow-sm outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        >
          {/* ── Top bar: last bill · title · date · bills in memory ── */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-emerald-700 px-3 py-1.5 text-white">
            <span>Last#: <span className="font-bold">{saleHistory[0]?.orderNumber ?? "—"}</span></span>
            <span className="font-bold tracking-wide">{editingSale ? `${language === "ur" ? "بل میں ترمیم" : "Edit Invoice"} ${editingSale.orderNumber}` : (language === "ur" ? "سیل انوائس" : "Sale Invoice")}</span>
            <span>Date: <span className="rounded bg-white/20 px-1.5 font-semibold">{todayLabel}</span></span>
            <button type="button" tabIndex={-1} onClick={() => setShowHeldBills((v) => !v)} className="hover:underline" title={language === "ur" ? "میموری میں ہولڈ بل" : "Bills held in memory"}>
              MEM: {heldBills.length}
            </button>
          </div>

          {/* ── Line being worked on ── */}
          <div className="flex min-h-[26px] flex-wrap items-center justify-between gap-x-3 border-b border-zinc-200 bg-zinc-50 px-3 py-0.5 font-semibold dark:border-zinc-700 dark:bg-zinc-800/60">
            <span className="truncate uppercase">{activeLine ? withUrduMeaning(activeLine.name, language) : ""}</span>
            {activeLine && showProfit && (
              <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs">
                {showProfit && <>
                  <span title={language === "ur" ? "اس آئٹم کا منافع" : "Profit on this item"}>
                    <span className="text-amber-600">{language === "ur" ? "منافع" : "PROFIT"}</span>{" "}
                    <span className={activeLineProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}>{activeLineProfit >= 0 ? "+" : ""}{formatMoney(activeLineProfit)}</span>
                  </span>
                  <span title={labels.estimatedProfit}>
                    <span className="text-amber-600">{language === "ur" ? "کل" : "BILL"}</span>{" "}
                    <span className={cn("font-bold", estimatedProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>{estimatedProfit >= 0 ? "+" : ""}{formatMoney(estimatedProfit)}</span>
                  </span>
                </>}
              </div>
            )}
          </div>

          {/* ── Customer ── */}
          <div className="grid gap-x-4 gap-y-1 px-3 py-1.5 md:grid-cols-2">
            {/* Customer */}
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0">{language === "ur" ? "کسٹمر:" : "Customer:"}</span>
              {selectedCustomer && !editingCustomer ? (
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="shrink-0 rounded bg-zinc-100 px-1.5 font-mono dark:bg-zinc-800">{selectedCustomer.code}</span>
                  <span className="min-w-0 truncate font-bold uppercase">{selectedCustomer.name}{selectedCustomer.address ? `, ${selectedCustomer.address}` : ""}</span>
                  <Link href={`/loans?customer=${selectedCustomer.id}`} title={language === "ur" ? "کھاتہ دیکھیں" : "Open loan record"} className="ml-auto shrink-0 text-xs hover:underline" aria-live="polite">
                    {language === "ur" ? "بقایا" : "Bal"}: <span className={selectedCustomer.balance > 0 ? "font-bold text-rose-600 dark:text-rose-400" : ""}>{formatMoney(selectedCustomer.balance)}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => { setSelectedCustomer(null); setCustomerSearch(""); }}
                    className="shrink-0 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                    aria-label={labels.clearCustomer}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <div
                  className="relative min-w-0 flex-1"
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setShowCustomerDropdown(false);
                    }
                  }}
                >
                  <Input
                    ref={customerSearchRef}
                    aria-label="Search customers"
                    role="combobox"
                    aria-expanded={showCustomerDropdown}
                    aria-controls="customer-results"
                    aria-activedescendant={showCustomerDropdown ? `customer-option-${highlightedCustomer}` : undefined}
                    value={customerSearch}
                    onChange={(e) => { setCustomerSearch(e.target.value); setHighlightedCustomer(0); setShowCustomerDropdown(true); }}
                    onFocus={() => setShowCustomerDropdown(true)}
                    onKeyDown={event => {
                      if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
                      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        event.preventDefault();
                        const next = Math.max(-1, Math.min(filteredCustomers.length - 1, highlightedCustomer + (event.key === "ArrowDown" ? 1 : -1)));
                        setHighlightedCustomer(next);
                        document.getElementById(`customer-option-${next}`)?.scrollIntoView({ block: "nearest" });
                      } else if (event.key === "Enter") {
                        event.preventDefault();
                        if (highlightedCustomer === -1) chooseCustomer(null);
                        else if (filteredCustomers[highlightedCustomer]) chooseCustomer(filteredCustomers[highlightedCustomer]);
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        setEditingCustomer(false);
                        setShowCustomerDropdown(false);
                        focusField(searchRef.current);
                      }
                    }}
                    placeholder={language === "ur" ? "کاؤنٹر سیل — کسٹمر تلاش کریں" : "COUNTER SALE — search customer"}
                    className={cn(DOS_INPUT, "")}
                  />
                  {showCustomerDropdown && (
                    <div id="customer-results" role="listbox" aria-label="Customers" className="absolute left-0 right-0 top-full z-50 mt-0.5 max-h-56 overflow-y-auto rounded-lg border border-zinc-200 bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                      <div aria-hidden="true" className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.7fr)] gap-3 bg-zinc-100 px-2 py-1 text-xs font-bold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"><span>CODE / CUSTOMER</span><span>ADDRESS</span><span>CONTACT</span></div>
                      <button
                        type="button"
                        tabIndex={-1}
                        id="customer-option--1" role="option" aria-selected={highlightedCustomer === -1}
                        onClick={() => chooseCustomer(null)}
                        className={cn("w-full px-2 py-1 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800", highlightedCustomer === -1 && "bg-emerald-100 dark:bg-emerald-900/40")}
                      >
                        {labels.walkIn}
                      </button>
                      {filteredCustomers.length === 0 ? (
                        <p className="px-2 py-2 text-center text-zinc-500">{labels.noCustomersFound}</p>
                      ) : (
                        filteredCustomers.map((c, index) => (
                          <button
                            key={c.id}
                            type="button"
                            tabIndex={-1}
                            id={`customer-option-${index}`} role="option" aria-selected={highlightedCustomer === index}
                            onClick={() => chooseCustomer(c)}
                            className={cn("grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.7fr)] items-center gap-3 px-2 py-1 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800", highlightedCustomer === index && "bg-emerald-100 dark:bg-emerald-900/40")}
                          >
                            <span className="truncate font-bold">{c.code} · {c.name}</span>
                            <span className="break-words text-xs">{c.address || "—"}</span>
                            <span className="break-words text-xs">{c.phone || "—"}</span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

          </div>

          {/* ── Bill lines ── */}
          <div className="relative flex min-h-[160px] flex-1 flex-col overflow-x-auto">
            <div className="flex min-w-[640px] flex-1 flex-col">
              <div style={{ gridTemplateColumns: cartGridColumns }} className="grid items-center gap-2 bg-zinc-100 px-3 py-1 text-xs font-bold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                <span>{language === "ur" ? "پروڈکٹ" : "PRODUCT"}</span>
                {showPrevious && <span className="text-center">{language === "ur" ? "پچھلا" : "LAST"}</span>}
                <span className="text-center">{language === "ur" ? "ریٹ" : "RATE"}</span>
                <span className="text-center">{language === "ur" ? "تعداد" : "QTY"}</span>
                <span className="text-center">DISC%</span>
                <span className="text-right">{language === "ur" ? "رقم" : "NET VALUE"}</span>
              </div>
              {(
                <div className="max-h-[calc(100dvh-380px)] min-h-[120px] flex-1 overflow-y-auto custom-scrollbar">
                  {cart.map((line) => {
                    const lineGross = toMoney(line.quantity * line.unitPrice);
                    const lineDiscountAmt = toMoney(lineGross * line.discountPct / 100);
                    const lineNet = toMoney(lineGross - lineDiscountAmt);
                    const isActive = activeLine?.productId === line.productId;

                    return (
                      <div
                        key={line.productId}
                        onFocusCapture={() => setActiveLineId(line.productId)}
                        onPointerDown={() => setActiveLineId(line.productId)}
                        style={{ gridTemplateColumns: cartGridColumns }}
                        className={cn("grid items-center gap-2 px-3 py-0.5", dupWarning?.productId === line.productId && "bg-purple-100 dark:bg-purple-900/40")}
                      >
                        <p className="min-w-0 truncate">
                          <span className={cn("px-1", isActive ? "bg-emerald-100 dark:bg-emerald-900/40" : "")}>{line.sku || "—"}</span>{" "}
                          <span className="font-bold uppercase">{withUrduMeaning(line.name, language)}</span>
                        </p>

                        {!showPrevious ? null : selectedCustomer && line.productId in previousPrices ? (
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => applyPreviousPrice(line.productId)}
                            className="flex h-7 w-full flex-col items-center justify-center rounded bg-zinc-100 px-1 leading-none hover:bg-emerald-50 dark:bg-zinc-800"
                            aria-label={`${labels.previousPrice}: ${formatMoney(previousPrices[line.productId])}${previousPriceDates[line.productId] ? `, ${formatShortDate(previousPriceDates[line.productId])}` : ""}`}
                            title={language === "ur" ? "یہ قیمت لگائیں" : "Use this price"}
                          >
                            <span className="text-xs">{formatMoney(previousPrices[line.productId])}</span>
                            {previousPriceDates[line.productId] && (
                              <span className="text-[10px] text-zinc-500">{formatShortDate(previousPriceDates[line.productId])}</span>
                            )}
                          </button>
                        ) : (
                          <div className="flex h-7 w-full items-center justify-center text-zinc-400" aria-label={labels.previousPrice} title={labels.previousPrice}>—</div>
                        )}

                        <Input
                          type="number"
                          min="0"
                          step="1"
                          ref={el => { priceRefs.current[line.productId] = el; }}
                          onFocus={event => event.currentTarget.select()}
                          onKeyDown={event => {
                            if (event.ctrlKey || event.metaKey) return;
                            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                              event.preventDefault();
                              updateUnitPrice(line.productId, String(stepWholeRupee(line.unitPrice, event.key)));
                              return;
                            }
                            if (event.key === "Enter") {
                              event.preventDefault();
                              focusField(quantityRefs.current[line.productId]);
                            }
                          }}
                          value={line.unitPrice}
                          onChange={(event) => updateUnitPrice(line.productId, event.target.value)}
                          className={cn(DOS_INPUT, "text-right")}
                          aria-label={labels.unitPrice}
                          title={labels.unitPrice}
                        />

                        <Input
                          type="text"
                          ref={el => { quantityRefs.current[line.productId] = el; }}
                          onFocus={event => event.currentTarget.select()}
                          inputMode={line.saleUnit === "KG" ? "decimal" : "numeric"}
                          value={getQuantityInputValue(line)}
                          onChange={(event) => updateQuantityDraft(line.productId, event.target.value)}
                          onBlur={() => commitQuantityDraft(line.productId)}
                          onKeyDown={(event) => {
                            if (event.ctrlKey || event.metaKey) return;
                            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                              event.preventDefault();
                              stepQuantityWithArrow(line.productId, event.key === "ArrowUp" ? 1 : -1);
                              return;
                            }
                            if (event.key === "Enter") {
                              event.preventDefault();
                              focusField(discountRefs.current[line.productId]);
                            }
                          }}
                          className={cn(DOS_INPUT, "text-center")}
                          aria-label={labels.qty}
                        />

                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          ref={el => { discountRefs.current[line.productId] = el; }}
                          onFocus={event => event.currentTarget.select()}
                          onKeyDown={(event) => {
                            if (event.ctrlKey || event.metaKey) return;
                            if (event.key === "Enter") {
                              // Line finished: go to the new empty line below to enter the next product
                              event.preventDefault();
                              setActiveLineId(null);
                              setShowProductDropdown(false);
                              focusField(searchRef.current);
                              searchRef.current?.scrollIntoView({ block: "nearest" });
                            }
                          }}
                          value={line.discountPct > 0 ? line.discountPct : ""}
                          placeholder="0.00%"
                          onChange={(event) => updateDiscountPct(line.productId, event.target.value)}
                          className={cn(DOS_INPUT, "text-center ")}
                          aria-label={labels.discount}
                          title={labels.discount}
                        />

                        <div className="text-right leading-tight tabular-nums">
                          {line.discountPct > 0 && (
                            <p className="text-[10px] text-zinc-500 line-through">{formatMoney(lineGross)}</p>
                          )}
                          <p className="font-bold">{formatMoney(lineNet)}</p>
                        </div>

                      </div>
                    );
                  })}
            {/* New line: type here to add a product (Enter on Disc% lands here) */}
            <div
              className={cn(
                "flex min-w-0 gap-2",
                showProductDropdown
                  ? "fixed inset-0 z-50 flex-col bg-white p-4 dark:bg-zinc-950"
                  : "relative items-center bg-emerald-50/70 px-3 py-1 dark:bg-emerald-950/20"
              )}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setShowProductDropdown(false);
                }
              }}
            >
              <div className="flex shrink-0 items-center justify-between gap-2">
                <span className={cn("shrink-0", showProductDropdown ? "text-base font-bold" : "w-8 text-xs text-zinc-500")}>{showProductDropdown ? (language === "ur" ? "پروڈکٹ:" : "Product:") : `${cart.length + 1}.`}</span>
                {showProductDropdown && (
                  <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => setShowProductDropdown(false)} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label={language === "ur" ? "بند کریں" : "Close"}>
                    Esc <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <Input
                ref={searchRef}
                role="combobox"
                aria-label="Search products"
                aria-autocomplete="list"
                aria-expanded={showProductDropdown}
                aria-controls="product-results"
                aria-activedescendant={filteredProducts[highlightedProduct] ? `product-option-${highlightedProduct}` : undefined}
                value={search}
                onChange={(e) => { setSearch(e.target.value); setHighlightedProduct(0); setProductKeyboardSelection(false); setShowProductDropdown(true); }}
                onClick={() => setShowProductDropdown(true)}
                onKeyDown={(event) => {
                  if (event.key === "Tab" && event.shiftKey) {
                    event.preventDefault();
                    if (customerSearchRef.current) {
                      focusField(customerSearchRef.current);
                    }
                    return;
                  }
                  handleQuickAddFromSearch(event);
                }}
                placeholder={language === "ur" ? "نئی لائن — پروڈکٹ کا نام یا کوڈ لکھیں" : "New line — type product name or code"}
                className={cn(DOS_INPUT, !showProductDropdown && "max-w-md")}
              />
              {showProductDropdown && (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
                  {filteredProducts.length > 0 && (
                    <div className="grid grid-cols-[minmax(0,1fr)_auto_64px] gap-3 bg-zinc-100 px-2 py-1 text-xs font-bold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                      <span>{language === "ur" ? "پروڈکٹ" : "PRODUCT"}</span>
                      <span className="text-right">{language === "ur" ? "قیمت" : "RATE"}</span>
                      <span className="text-right">{language === "ur" ? "اسٹاک" : "STOCK"}</span>
                    </div>
                  )}
                  {filteredProducts.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 py-4">
                      <p className="text-center text-zinc-500">{language === "ur" ? "اس تلاش سے کوئی پروڈکٹ نہیں ملی۔" : "No products matched this search."}</p>
                      {canEditInventory && search.trim() && (
                        <button
                          type="button"
                          onClick={openAddProduct}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1 font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300"
                        >
                          <Plus className="h-4 w-4" />
                          {language === "ur" ? `نیا آئٹم شامل کریں "${search.trim()}"` : `Add new item "${search.trim()}"`}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div id="product-results" role="listbox" aria-label="Products" className="min-h-0 flex-1 overflow-y-auto custom-scrollbar [scrollbar-gutter:stable]">
                      {filteredProducts.map((product, index) => {
                        const isOut = product.currentStock <= 0;
                        const isHighlighted = productKeyboardSelection && index === highlightedProduct;
                        return (
                          <div
                            key={product.id}
                            id={`product-option-${index}`}
                            role="option"
                            aria-selected={index === highlightedProduct}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => selectProduct(product)}
                            className={cn(
                              "grid cursor-pointer grid-cols-[minmax(0,1fr)_auto_64px] items-center gap-3 border-b border-zinc-100 px-2 py-1 dark:border-zinc-800",
                              isHighlighted ? "bg-emerald-100 dark:bg-emerald-900/40" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
                            )}
                          >
                            <p className="truncate">
                              <span className="font-mono">{product.sku}</span>{" "}
                              <span className="font-bold uppercase">{withUrduMeaning(product.name, language)}</span>
                              <span className={cn("ml-2 text-xs", isHighlighted ? "text-zinc-500" : "text-zinc-500")}>{withUrduMeaning(product.category, language)}</span>
                            </p>
                            <span className="text-right font-bold tabular-nums">{formatMoney(product.sellingPrice)}</span>
                            <span className={cn("text-right font-bold tabular-nums", isOut ? ("text-rose-600 dark:text-rose-400") : "")} title={labels.stock}>
                              {product.currentStock}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
                </div>
              )}
            </div>

            {/* Same product entered twice: say on which line it already is */}
            {dupWarning && (
              <div role="alert" className="pointer-events-none absolute left-1/2 top-8 z-40 w-[min(92%,560px)] -translate-x-1/2 border-2 rounded-lg border-purple-300 bg-purple-600 px-4 py-2 text-white shadow-[6px_6px_0_rgba(0,0,0,0.6)]">
                {language === "ur"
                  ? `یہ پروڈکٹ پہلے ہی درج ہے... لائن ${dupWarning.lineNumber} پر — تعداد ${dupWarning.quantity} کر دی گئی`
                  : `This Product Code Has Been Entered... AT ${dupWarning.lineNumber}  (qty now ${dupWarning.quantity})`}
              </div>
            )}
          </div>

          {/* ── Totals ── */}
          <div className="mt-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-1 bg-amber-100 px-3 py-1.5 font-bold text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">
            <span>GROSS= <span className="text-zinc-900 dark:text-zinc-100">{formatMoney(grossTotal)}</span></span>
            <span>DISC= <span className="text-zinc-900 dark:text-zinc-100">{formatMoney(totalDiscount)}</span></span>
            <span>{language === "ur" ? "آئٹم" : "ITEMS"}= <span className="text-zinc-900 dark:text-zinc-100">{cart.length}</span></span>
            <span className="text-base">NET= <span className="text-zinc-900 dark:text-zinc-100">{formatMoney(subtotal)}</span></span>
          </div>

          {/* ── Paid now / loan ── */}
          {cart.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-3 py-1">
              <label className="flex items-center gap-2">
                <span>{language === "ur" ? "ابھی ادا کیے:" : "Paid now:"}</span>
                <Input
                  ref={paidNowRef}
                  type="number"
                  min="0"
                  step="1"
                  inputMode="decimal"
                  value={paidNowInput}
                  onChange={(event) => setPaidNowInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                      event.preventDefault();
                      setPaidNowInput(String(stepWholeRupee(paidNowInput === "" ? subtotal : paidNowInput, event.key)));
                    }
                  }}
                  onFocus={(event) => event.currentTarget.select()}
                  placeholder={language === "ur" ? `پوری رقم (${subtotal})` : `Full (${subtotal})`}
                  className={cn(DOS_INPUT, "w-36 text-right ", paidNowInvalid && "border border-rose-400")}
                  aria-invalid={paidNowInvalid}
                />
              </label>
              <span>
                {language === "ur" ? "بقایا (ادھار):" : "Remaining (loan):"}{" "}
                <span className={cn("font-bold", loanAmount > 0 ? "text-rose-600 dark:text-rose-400" : "text-zinc-500")}>{formatMoney(loanAmount)}</span>
              </span>
              {loanAmount > 0 && selectedCustomer ? (
                <label className="flex items-center gap-2">
                  <span>{language === "ur" ? "آخری تاریخ:" : "Due date:"}</span>
                  <Input type="date" value={effectiveDueDate} min={toDateInputValue(new Date())} onChange={(event) => setDueDateInput(event.target.value)} className={cn(DOS_INPUT, "w-40")} />
                </label>
              ) : loanAmount > 0 ? (
                <span className="rounded bg-amber-100 px-1.5 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                  {language === "ur" ? "ادھار کے لیے کسٹمر منتخب کریں۔" : "Select a customer to give the remaining amount on loan."}
                </span>
              ) : null}
            </div>
          )}

          {/* ── Notices that must always show ── */}
          {(!canCheckout || !isOnline) && (
            <div className="flex flex-wrap items-center gap-x-6 bg-amber-50 px-3 py-0.5 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              {!canCheckout && <span className="font-bold text-red-600">{labels.noCheckoutPermission}</span>}
              {!isOnline && (
                <span className="flex items-center gap-1 font-bold">
                  <WifiOff className="h-3.5 w-3.5 shrink-0" />
                  {language === "ur" ? "آف لائن — بعد میں sync ہو گی" : "OFFLINE — will sync later"}
                </span>
              )}
            </div>
          )}

          {/* ── Info row of the current line: pack · cost · customer's last sale · stock (hidden until its key) ── */}
          {showInfoRow && (
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 bg-zinc-100 px-3 py-1 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            <span>Pack: {activeLine ? (activeLine.saleUnit === "KG" ? "KG" : language === "ur" ? "عدد" : "UNIT") : ""}</span>
            {activeLine && (
                <span className="flex items-center gap-1" title={language === "ur" ? "اس آئٹم کی لاگت" : "Cost of this item"}>
                  <span>{language === "ur" ? "لاگت:" : "Cost:"}</span>
                  {canEditInventory ? (
                    <Input
                      type="number"
                      min="0"
                      step="1"
                      tabIndex={-1}
                      value={costDrafts[activeLine.productId] ?? String(activeLine.costPrice)}
                      onFocus={(event) => event.currentTarget.select()}
                      onChange={(event) => setCostDrafts((prev) => ({ ...prev, [activeLine.productId]: event.target.value }))}
                      onBlur={() => commitCostDraft(activeLine.productId)}
                      onKeyDown={(event) => {
                        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                          // Arrow keys move to the next whole rupee and drop any paisa (629.88 ↑ → 630, not 629.89)
                          event.preventDefault();
                          const next = stepWholeRupee(costDrafts[activeLine.productId] ?? activeLine.costPrice, event.key);
                          setCostDrafts((prev) => ({ ...prev, [activeLine.productId]: String(next) }));
                        }
                        if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
                        if (event.key === "Escape") { setCostDrafts((prev) => { const next = { ...prev }; delete next[activeLine.productId]; return next; }); }
                      }}
                      disabled={savingCostId === activeLine.productId}
                      className={cn(DOS_INPUT, "h-6 w-24 text-right")}
                      aria-label={`Cost price per unit of ${activeLine.name}`}
                      title={language === "ur" ? "فی یونٹ لاگت — تبدیل کریں تو انوینٹری میں بھی محفوظ ہو گی" : "Cost per unit — change it here and it is saved to Inventory too"}
                    />
                  ) : (
                    <span>{formatMoney(activeLine.costPrice)}</span>
                  )}
                  {activeLine.quantity !== 1 && <span>= {formatMoney(activeLineCost)}</span>}
                </span>
            )}
            {activeLine && (
              <span title={language === "ur" ? "اس کسٹمر کو یہ آئٹم پچھلی دفعہ" : "What this customer paid for this item last time"}>
                {language === "ur" ? "پچھلی دفعہ:" : "Last sold:"}{" "}
                {!selectedCustomer ? (
                  <span className="text-zinc-500">{language === "ur" ? "کسٹمر منتخب نہیں" : "no customer selected"}</span>
                ) : activeLine.productId in previousPrices ? (
                  <>
                    <span className="font-bold">{formatMoney(previousPrices[activeLine.productId])}</span>
                    {previousPriceDates[activeLine.productId] && (
                      <> {language === "ur" ? "بتاریخ" : "on"} <span className="font-bold">{formatShortDate(previousPriceDates[activeLine.productId])}</span></>
                    )}
                  </>
                ) : (
                  <span className="text-zinc-500">{language === "ur" ? "پہلی دفعہ" : "first time"}</span>
                )}
              </span>
            )}
            <span>{language === "ur" ? "دستیاب اسٹاک" : "Stock Available"} ⟶ <span className="font-bold">{activeLineStockLeft ?? ""}</span></span>
          </div>
          )}

          {/* ── Function keys ── */}
          <div className="flex flex-wrap items-center gap-x-1 border-t border-zinc-200 bg-zinc-50 px-1 py-1 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300">
            {[
              { key: formatCombo(shortcuts["cashier.help"]), label: language === "ur" ? "کیز" : "Help Keys", onClick: () => setHelpOpen(true) },
              { key: "Tab", label: language === "ur" ? "پروڈکٹ" : "Products", onClick: openProductPicker },
              { key: formatCombo(shortcuts["cashier.holdBill"]), label: language === "ur" ? "ہولڈ" : "Hold", onClick: holdCurrentBill, disabled: cart.length === 0 || !!editingSale },
              { key: formatCombo(shortcuts["cashier.heldBills"]), label: language === "ur" ? "میموری" : "Recall", onClick: () => setShowHeldBills((v) => !v) },
              { key: formatCombo(shortcuts["cashier.expand"]), label: expanded ? (language === "ur" ? "مینو" : "Menu") : (language === "ur" ? "بڑی اسکرین" : "Expand"), onClick: toggleExpanded },
            ].map((item) => (
              <button key={item.key + item.label} type="button" tabIndex={-1} onClick={item.onClick} disabled={item.disabled} className="rounded px-2 py-0.5 hover:bg-zinc-200 disabled:opacity-50 dark:hover:bg-zinc-700">
                <span className="font-bold">{item.key}</span>-{item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={handleCheckout}
              disabled={cart.length === 0 || !canCheckout || isPending}
              className="ml-auto rounded-lg bg-emerald-600 px-4 py-1 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {isPending
                ? labels.processing
                : `${formatCombo(shortcuts["cashier.checkout"])}-${editingSale ? (language === "ur" ? "تبدیلیاں محفوظ کریں" : "Save Changes") : (language === "ur" ? "بل محفوظ کریں" : "Save Invoice")}`}
            </button>
          </div>
        </div>
      </fieldset>
      <ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} page={SALE_PAGE} />

      {/* ── Delete a held bill: two confirmations ───────────────────── */}
      <Dialog open={!!deleteHeld} onOpenChange={(open) => { if (!open) setDeleteHeld(null); }}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>{language === "ur" ? "ہولڈ بل ڈیلیٹ کریں؟" : "Delete this held bill?"}</DialogTitle>
            <DialogDescription>
              {deleteHeld?.step === 1
                ? (language === "ur"
                    ? `${selectedCustomer?.name ?? "واک اِن"} کا بل (${cart.length} آئٹم، ${formatMoney(subtotal)}) ہمیشہ کے لیے ہٹ جائے گا۔`
                    : `The bill for ${selectedCustomer?.name ?? "walk-in customer"} (${cart.length} item${cart.length === 1 ? "" : "s"}, ${formatMoney(subtotal)}) will be removed for good.`)
                : (language === "ur"
                    ? "یہ واپس نہیں ہو سکتا۔ تصدیق کے لیے DELETE لکھیں۔"
                    : "This cannot be undone. Type DELETE to confirm.")}
            </DialogDescription>
          </DialogHeader>
          {deleteHeld?.step === 2 && (
            <Input
              autoFocus
              value={deleteHeld.typed}
              onChange={(event) => setDeleteHeld((prev) => (prev ? { ...prev, typed: event.target.value } : prev))}
              onKeyDown={(event) => {
                if (event.key === "Enter" && deleteHeld.typed.trim().toUpperCase() === "DELETE") {
                  event.preventDefault();
                  confirmDeleteHeldBill();
                }
              }}
              placeholder="DELETE"
              className="h-9"
              aria-label="Type DELETE to confirm"
            />
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleteHeld(null)} className="rounded-xl">
              {language === "ur" ? "منسوخ" : "Keep bill"}
            </Button>
            {deleteHeld?.step === 1 ? (
              <Button variant="destructive" onClick={() => setDeleteHeld((prev) => (prev ? { ...prev, step: 2 } : prev))} className="rounded-xl">
                {language === "ur" ? "ہاں، آگے" : "Yes, continue"}
              </Button>
            ) : (
              <Button variant="destructive" onClick={confirmDeleteHeldBill} disabled={deleteHeld?.typed.trim().toUpperCase() !== "DELETE"} className="rounded-xl">
                {language === "ur" ? "ڈیلیٹ کریں" : "Delete held bill"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {canEditInventory && (
        <ProductFormDialog
          open={addProductOpen}
          onOpenChange={(open) => {
            setAddProductOpen(open);
            if (open) return;
            if (justAddedProductRef.current) {
              justAddedProductRef.current = null;
              return;
            }
            requestAnimationFrame(() => focusField(searchRef.current));
          }}
          suppliers={supplierOptions}
          initialName={addProductName}
          onSuccess={handleProductCreated}
        />
      )}
      </>
      )}
    </div>
  );
}
