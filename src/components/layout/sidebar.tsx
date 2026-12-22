"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Users,
  RotateCcw,
  FileText,
  ReceiptText,
  Building2,
  ScrollText,
  Settings,
  Truck,
  Database,
  Wallet,
  Banknote,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { LuminaLogomark } from "@/components/brand/lumina-logo";
import { useI18n } from "@/components/providers/i18n-provider";
import type { PagePermissionKey, PagePermissionMap } from "@/lib/permission-definitions";
import type { TranslationKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type NavigationItem = {
  key: TranslationKey;
  label?: string;
  href: string;
  icon: LucideIcon;
  /** Shown when the user may open any one of these pages */
  permissionKey?: PagePermissionKey | PagePermissionKey[];
};

export const navigation: NavigationItem[] = [
  { key: "nav.dashboard", href: "/dashboard", icon: LayoutDashboard },
  { key: "nav.inventory", href: "/inventory", icon: Package, permissionKey: "inventory" },
  { key: "nav.sales", href: "/cashier", icon: ShoppingCart, permissionKey: "cashier" },
  { key: "nav.salesHistory", href: "/sales", icon: ScrollText, permissionKey: "sales" },
  { key: "nav.returns", href: "/returns", icon: RotateCcw, permissionKey: "returns" },
  { key: "nav.customers", href: "/customers", icon: Users, permissionKey: "customers" },
  { key: "nav.loans", href: "/loans", icon: Wallet, permissionKey: "customers" },
  { key: "nav.suppliers", href: "/suppliers", icon: Truck, permissionKey: "inventory" },
  { key: "nav.purchases", label: "Purchases", href: "/purchase-orders", icon: FileText, permissionKey: "purchaseOrders" },
  { key: "nav.invoices", href: "/invoices", icon: ReceiptText, permissionKey: "invoices" },
  { key: "nav.settings", href: "/settings", icon: Settings, permissionKey: "settings" },
  // Labour is a tab on the Expense page
  { key: "nav.expenses", href: "/expenses", icon: Banknote, permissionKey: ["accounts", "labour"] },
  { key: "nav.profitLoss", href: "/profit-loss", icon: TrendingUp, permissionKey: "accounts" },
];

const platformNavigation = [
  { key: "nav.tenantControl", href: "/platform/tenants", icon: Building2 },
  { key: "nav.enterpriseAudit", href: "/platform/audit", icon: ScrollText },
  { key: "nav.tenantControl", label: "Database", href: "/platform/database", icon: Database },
] satisfies NavigationItem[];

/** Side menu pages this user may open, in menu order (Alt+1 is the first). */
export function visibleNavigation(pagePermissions?: PagePermissionMap, showEnterprise?: boolean): NavigationItem[] {
  const items = navigation.filter((item) => {
    const keys = item.permissionKey ? ([] as PagePermissionKey[]).concat(item.permissionKey) : [];
    return !(keys.length > 0 && pagePermissions && !keys.some((key) => pagePermissions[key]));
  });
  const tenants = pagePermissions ? pagePermissions.platformTenants : Boolean(showEnterprise);
  const audit = pagePermissions ? pagePermissions.platformAudit : Boolean(showEnterprise);
  return [
    ...items,
    ...platformNavigation.filter((item) => (item.href === "/platform/audit" ? audit : tenants)),
  ];
}

/** "Alt+1" … "Alt+9", "Alt+0" for the first ten menu pages. */
export function navigationHotkey(index: number): string | null {
  if (index > 9) return null;
  return `Alt+${(index + 1) % 10}`;
}

/** ↑ ↓ Home End inside the side menu; Esc goes back to the page. */
function onNavKeyDown(event: React.KeyboardEvent<HTMLElement>) {
  const links = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>("a[href]"));
  const index = links.indexOf(document.activeElement as HTMLAnchorElement);
  let next = -1;
  if (event.key === "ArrowDown") next = index < 0 ? 0 : Math.min(links.length - 1, index + 1);
  else if (event.key === "ArrowUp") next = index < 0 ? 0 : Math.max(0, index - 1);
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = links.length - 1;
  else if (event.key === "Escape") {
    event.preventDefault();
    (document.querySelector<HTMLElement>("main") ?? document.body).focus();
    return;
  }
  if (next < 0) return;
  event.preventDefault();
  links[next]?.focus();
}

export function Sidebar({
  showEnterprise,
  pagePermissions,
  onClose,
}: {
  showEnterprise?: boolean;
  pagePermissions?: PagePermissionMap;
  orgName?: string;
  orgLogoUrl?: string;
  orgWebsiteUrl?: string;
  businessType?: "RETAIL" | "WHOLESALE" | "BOTH";
  activeMode?: "RETAIL" | "WHOLESALE";
  canUseVoiceAgent?: boolean;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const { t, language } = useI18n();
  const canShowPlatformTenants = pagePermissions
    ? pagePermissions.platformTenants
    : Boolean(showEnterprise);
  const canShowPlatformAudit = pagePermissions
    ? pagePermissions.platformAudit
    : Boolean(showEnterprise);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  const navLinkClass = (href: string) =>
    cn(
      "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-all duration-150 select-none",
      isActive(href)
        ? "accent-bg dark:accent-bg-dark accent-text dark:accent-text-dark scale-[0.98]"
        : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 active:scale-[0.97] active:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 dark:active:bg-zinc-700"
    );

  const iconClass = (href: string) =>
    cn("h-4 w-4 shrink-0", isActive(href) ? "accent-icon" : "text-zinc-400");

  const handleNav = () => { onClose?.(); };

  return (
    <aside className="flex h-full w-[185px] flex-col border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      {/* Brand / Org header */}
      <div className="flex h-16 items-center gap-2 border-b border-zinc-200 px-3 dark:border-zinc-800">
        <LuminaLogomark size={28} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-zinc-900 dark:text-zinc-100 leading-tight">
            Lumina Stock
          </p>
        </div>
      </div>

      <nav
        data-app-sidebar
        aria-label={language === "ur" ? "مینو" : "Menu"}
        onKeyDown={onNavKeyDown}
        className="flex-1 overflow-y-auto space-y-0.5 px-2 py-3 custom-scrollbar"
      >
        {visibleNavigation(pagePermissions, showEnterprise).filter((item) => !item.href.startsWith("/platform/")).map((item, index) => {
          const hotkey = navigationHotkey(index);
          return (
            <Link
              key={item.key}
              href={item.href}
              onClick={() => handleNav()}
              className={navLinkClass(item.href)}
              aria-keyshortcuts={hotkey ?? undefined}
              title={hotkey ? hotkey.replace("+", " + ") : undefined}
            >
              <item.icon className={iconClass(item.href)} />
              <span className="min-w-0 flex-1 truncate">{language === "ur" ? t(item.key) : (item.label ?? t(item.key))}</span>
              {hotkey && (
                <kbd className="hidden shrink-0 rounded border border-zinc-200 px-1 font-mono text-[9px] leading-4 text-zinc-400 md:inline dark:border-zinc-700 dark:text-zinc-500">
                  {hotkey.slice(4)}
                </kbd>
              )}
            </Link>
          );
        })}

        {(canShowPlatformTenants || canShowPlatformAudit) && (
          <div className="mt-2 space-y-0.5">
            <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
              Platform
            </p>

            {canShowPlatformTenants && (
              <Link
                href="/platform/tenants"
                onClick={() => handleNav()}
                className={navLinkClass("/platform/tenants")}
              >
                <Building2 className={iconClass("/platform/tenants")} />
                {t("nav.tenantControl")}
              </Link>
            )}

            {canShowPlatformAudit && (
              <Link
                href="/platform/audit"
                onClick={() => handleNav()}
                className={navLinkClass("/platform/audit")}
              >
                <ScrollText className={iconClass("/platform/audit")} />
                {t("nav.enterpriseAudit")}
              </Link>
            )}

            {canShowPlatformTenants && (
              <Link
                href="/platform/database"
                onClick={() => handleNav()}
                className={navLinkClass("/platform/database")}
              >
                <Database className={iconClass("/platform/database")} />
                Database
              </Link>
            )}
          </div>
        )}
      </nav>
    </aside>
  );
}
