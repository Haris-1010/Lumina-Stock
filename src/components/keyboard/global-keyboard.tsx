"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  CornerDownLeft,
  Expand,
  Keyboard,
  Languages,
  LogOut,
  Maximize,
  Minimize,
  Moon,
  PanelLeft,
  Search,
  Settings,
  Sun,
  KeyRound,
  Network,
  type LucideIcon,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ShortcutHelp } from "@/components/shortcuts/shortcut-help";
import { useI18n } from "@/components/providers/i18n-provider";
import { useTheme } from "@/components/providers/theme-provider";
import { navigationHotkey, visibleNavigation } from "@/components/layout/sidebar";
import { setLanguagePreference } from "@/lib/actions/language";
import { signOut } from "@/lib/actions/auth";
import { EVERYWHERE, comboFromEvent, formatCombo, isBillScreen, matchesCombo, useShortcutBindings } from "@/lib/shortcuts";
import { enterFullscreen, forgetFullscreenIfLeft, useFullscreen, wantsFullscreen } from "@/lib/fullscreen";
import { isExpandablePath, useAppExpanded, useFocusMode } from "@/lib/focus-mode";
import type { PagePermissionMap } from "@/lib/permission-definitions";
import { cn } from "@/lib/utils";

/**
 * Keyboard layer for the whole app, so it can be used like a desktop program without a mouse:
 * full screen, a "Go to" list of every page and command, Alt + number for the side menu,
 * and ↑ ↓ ← → Enter in the tables of every page.
 *
 * Pages with their own keys (Sales, Purchase) handle them first: anything they used is skipped here.
 */

/** True when the key goes into a box the user types in (so letters / arrows belong to that box). */
export function isTypingTarget(element: Element | null) {
  if (!element || element === document.body) return false;
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
  if (element instanceof HTMLInputElement) return !["button", "submit", "checkbox", "radio", "reset"].includes(element.type);
  if ((element as HTMLElement).isContentEditable) return true;
  return Boolean(element.closest('[role="listbox"], [role="combobox"], [role="menu"], [role="slider"], [role="spinbutton"], [role="tablist"], [role="radiogroup"]'));
}

const isVisible = (element: HTMLElement) => element.offsetParent !== null || element.getClientRects().length > 0;

/** A window (dialog, alert, menu) is open: the page underneath should not react to keys. */
function overlayOpen() {
  return Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"][data-state="open"]'));
}

function pageRoot(): HTMLElement {
  return document.querySelector<HTMLElement>("main") ?? document.body;
}

/** Rows that ↑ ↓ move through: table body rows, or anything marked data-kbd-row. */
function rowsAround(active: Element | null): HTMLElement[] {
  const root = pageRoot();
  const own = active?.closest("table, [data-kbd-list]");
  const containers = own && root.contains(own)
    ? [own]
    : Array.from(root.querySelectorAll<HTMLElement>("table, [data-kbd-list]")).filter(isVisible);
  for (const container of containers) {
    const rows = Array.from(container.querySelectorAll<HTMLElement>("tbody > tr, [data-kbd-row]"))
      .filter((row) => isVisible(row) && (row.tagName !== "TR" || row.querySelector("td")));
    if (rows.length > 0) return rows;
  }
  return Array.from(root.querySelectorAll<HTMLElement>("[data-kbd-row]")).filter(isVisible);
}

function focusRow(row: HTMLElement | undefined) {
  if (!row) return;
  if (!row.hasAttribute("tabindex")) row.tabIndex = -1;
  row.dataset.kbdRow = row.dataset.kbdRow ?? "";
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function rowControls(row: HTMLElement) {
  return Array.from(row.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isVisible);
}

/** Search box of the page (the first one inside the page, or the one in the top bar). */
function findSearchBox(): HTMLInputElement | null {
  const root = pageRoot();
  const candidates = Array.from(root.querySelectorAll<HTMLInputElement>(
    '[data-kbd="search"], input[type="search"], input[placeholder*="earch" i], input[placeholder*="تلاش"], input[placeholder*="Find" i]'
  )).filter((input) => isVisible(input) && !input.disabled);
  return candidates[0] ?? document.querySelector<HTMLInputElement>('header input[name="q"]');
}

/** Pages without their own New button: Alt+N goes where new work of that kind starts. */
const NEW_ROUTES: Record<string, string> = {
  "/dashboard": "/cashier",
  "/sales": "/cashier",
  "/loans": "/cashier",
  "/analytics": "/cashier",
};

const NEW_TEXT = /^\s*(\+\s*)?(new|add|create|record)\b|^\s*\+|نیا|نئی|شامل کریں/i;

/** The page's main "New / Add" button. */
function findNewButton(): HTMLElement | null {
  const root = pageRoot();
  const marked = Array.from(root.querySelectorAll<HTMLElement>('[data-kbd="new"]')).find(isVisible);
  if (marked) return marked;
  return Array.from(root.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]"))
    .filter((el) => isVisible(el) && !el.closest("table, [data-kbd-row], [role=dialog]"))
    .find((el) => NEW_TEXT.test((el.textContent ?? "").trim())) ?? null;
}

/**
 * Laptops: the F-keys often need Fn held down (or do volume / brightness instead).
 * Ctrl + Shift + 1 … 9, 0 work as F1 … F10 everywhere, so no page needs Fn.
 * The physical number keys are used, so it works on any keyboard layout (Urdu too).
 */
export function functionKeyFromDigit(event: KeyboardEvent): string | null {
  if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) return null;
  const match = /^Digit([0-9])$/.exec(event.code);
  if (!match) return null;
  const digit = Number(match[1]);
  return `F${digit === 0 ? 10 : digit}`;
}

/** Linux browsers keep Alt + number for their tabs: Ctrl + Alt + number opens the menu pages there too. */
function isLinux() {
  return typeof navigator !== "undefined" && /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent);
}

type Command = {
  id: string;
  label: string;
  hint?: string;
  keys?: string;
  icon?: LucideIcon;
  run: () => void;
};

export function GlobalKeyboard({
  pagePermissions,
  showEnterprise,
}: {
  pagePermissions?: PagePermissionMap;
  showEnterprise?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { t, language } = useI18n();
  const ur = language === "ur";
  const { theme, toggleTheme } = useTheme();
  const bindings = useShortcutBindings();
  const [fullscreen, toggleFullscreen] = useFullscreen();
  const [, toggleFocusMode] = useFocusMode();
  const [, toggleAppExpanded] = useAppExpanded();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [, startTransition] = useTransition();

  const pages = useMemo(() => visibleNavigation(pagePermissions, showEnterprise), [pagePermissions, showEnterprise]);
  const pageLabel = useCallback(
    (item: (typeof pages)[number]) => (ur ? t(item.key) : (item.label ?? t(item.key))),
    [t, ur]
  );

  const toggleExpand = useCallback(() => {
    if (isExpandablePath(pathname)) toggleFocusMode();
    else toggleAppExpanded();
  }, [pathname, toggleFocusMode, toggleAppExpanded]);

  const focusSidebar = useCallback(() => {
    const nav = document.querySelector<HTMLElement>("[data-app-sidebar]");
    if (!nav || !isVisible(nav)) {
      // Side menu is hidden (more room / sale screen): the Go to list does the same job
      setPaletteOpen(true);
      return;
    }
    const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>("a[href]"));
    const current = links.find((link) => pathname === link.getAttribute("href") || pathname.startsWith(`${link.getAttribute("href")}/`));
    (current ?? links[0])?.focus();
  }, [pathname]);

  // Leaving full screen with Esc / F11 means "no full screen" next time too
  useEffect(() => {
    const onChange = () => forgetFullscreenIfLeft();
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Full screen was on before a reload: the first key press or click turns it on again
  useEffect(() => {
    if (!wantsFullscreen()) return;
    const resume = () => {
      if (wantsFullscreen()) void enterFullscreen();
      window.removeEventListener("keydown", resume, true);
      window.removeEventListener("pointerdown", resume, true);
    };
    window.addEventListener("keydown", resume, true);
    window.addEventListener("pointerdown", resume, true);
    return () => {
      window.removeEventListener("keydown", resume, true);
      window.removeEventListener("pointerdown", resume, true);
    };
  }, []);

  // New page: put the keyboard on the page itself, so ↑ ↓ and the keys work at once
  useEffect(() => {
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("[data-app-sidebar]")) return;
    document.querySelector<HTMLElement>("main")?.focus({ preventScroll: true });
  }, [pathname]);

  // Ctrl + Shift + number → F-key (laptops without Fn). Runs before every page's own keys.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const fKey = functionKeyFromDigit(event);
      if (!fKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const target = document.activeElement ?? document.body;
      const init: KeyboardEventInit = { key: fKey, code: fKey, bubbles: true, cancelable: true, composed: true, repeat: event.repeat };
      target.dispatchEvent(new KeyboardEvent("keydown", init));
      target.dispatchEvent(new KeyboardEvent("keyup", init));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Sale / Purchase: Ctrl+R (remove line) and F5 must never reload the page and lose the bill.
  // Only the browser's reload is stopped here; the screen's own key handler still runs.
  useEffect(() => {
    if (!isBillScreen(pathname)) return;
    const onKey = (event: KeyboardEvent) => {
      const combo = comboFromEvent(event);
      if (combo === "Ctrl+R" || combo === "Ctrl+Shift+R" || combo === "F5" || combo === "Ctrl+F5") event.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pathname]);

  // Full screen works everywhere, even while typing in a box
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || !matchesCombo(event, bindings["app.fullscreen"])) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) toggleFullscreen();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [bindings, toggleFullscreen]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      const run = (action: () => void) => {
        event.preventDefault();
        if (!event.repeat) action();
      };

      if (matchesCombo(event, bindings["app.palette"])) { run(() => setPaletteOpen((open) => !open)); return; }
      if (overlayOpen()) return;

      // Alt + 1 … 9, 0: pages of the side menu (physical number keys, so it works on any layout)
      if (event.altKey && (!event.ctrlKey || isLinux()) && !event.metaKey && !event.shiftKey && /^Digit[0-9]$/.test(event.code)) {
        const digit = Number(event.code.slice(5));
        const item = pages[digit === 0 ? 9 : digit - 1];
        if (item) run(() => router.push(item.href));
        return;
      }
      if (matchesCombo(event, bindings["app.sidebar"])) { run(focusSidebar); return; }
      if (matchesCombo(event, bindings["app.expand"])) { run(toggleExpand); return; }
      if (matchesCombo(event, bindings["app.search"])) {
        const box = findSearchBox();
        if (box) run(() => { box.focus(); box.select(); });
        return; // no search box on this page: the browser's own Find opens
      }
      if (matchesCombo(event, bindings["app.new"])) {
        const button = findNewButton();
        const route = NEW_ROUTES[pathname];
        if (button) run(() => button.click());
        else if (route) run(() => router.push(route));
        return;
      }
      if (event.key === "F1" && !event.ctrlKey && !event.altKey && !event.shiftKey) { run(() => setHelpOpen(true)); return; }

      const active = document.activeElement;
      const plain = !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;

      // Esc in a search / filter box: leave the box (the page keys work again)
      if (event.key === "Escape" && plain && active instanceof HTMLElement && isTypingTarget(active) && pageRoot().contains(active)
        && !isExpandablePath(pathname) && pathname !== "/cashier") {
        event.preventDefault();
        const row = active.closest<HTMLElement>("tr, [data-kbd-row]");
        if (row) focusRow(row);
        else { active.blur(); pageRoot().focus({ preventScroll: true }); }
        return;
      }

      if (!plain || isTypingTarget(active)) return;
      if (active && active !== document.body && !pageRoot().contains(active)) return; // header / side menu keep their keys

      // ↑ ↓ Home End: rows of the table on this page
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        const rows = rowsAround(active);
        if (rows.length === 0) return; // no table: the page scrolls as usual
        const currentRow = active?.closest<HTMLElement>("tr, [data-kbd-row]");
        const index = currentRow ? rows.indexOf(currentRow) : -1;
        let next: number;
        if (event.key === "Home") next = 0;
        else if (event.key === "End") next = rows.length - 1;
        else if (index < 0) next = event.key === "ArrowDown" ? 0 : rows.length - 1;
        else next = Math.max(0, Math.min(rows.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
        event.preventDefault();
        focusRow(rows[next]);
        return;
      }

      // ← →: the buttons of the selected row (Edit, Delete, Pay …)
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        const row = active?.closest<HTMLElement>("tr, [data-kbd-row]");
        if (!row || !pageRoot().contains(row)) return;
        const controls = rowControls(row);
        if (controls.length === 0) return;
        const index = controls.indexOf(active as HTMLElement);
        event.preventDefault();
        if (event.key === "ArrowRight") controls[index < 0 ? 0 : Math.min(controls.length - 1, index + 1)]?.focus();
        else if (index <= 0) focusRow(row);
        else controls[index - 1]?.focus();
        return;
      }

      // Enter on a row: open it (its first link), or put the cursor on its first button
      if (event.key === "Enter" && active instanceof HTMLElement && active.matches("tr, [data-kbd-row]")) {
        const link = active.querySelector<HTMLAnchorElement>("a[href]");
        const controls = rowControls(active);
        event.preventDefault();
        if (link) link.click();
        else if (controls[0]) controls[0].focus();
        else active.click();
        return;
      }

      // PgDn / PgUp: next / previous page of the table
      if (event.key === "PageDown" || event.key === "PageUp") {
        const next = event.key === "PageDown";
        const buttons = Array.from(pageRoot().querySelectorAll<HTMLButtonElement>("button")).filter((el) => isVisible(el) && !el.disabled);
        const button = buttons.find((el) => el.dataset.kbd === (next ? "next-page" : "prev-page"))
          ?? buttons.find((el) => (next ? /^\s*(next|اگلا)\b/i : /^\s*(prev(ious)?|پچھلا)\b/i).test(el.textContent ?? "")
            || el.getAttribute("aria-label")?.match(next ? /next page/i : /previous page/i));
        if (button) { event.preventDefault(); button.click(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bindings, pages, router, focusSidebar, toggleExpand, pathname]);

  const commands = useMemo<Command[]>(() => {
    const go = (href: string) => () => router.push(href);
    const list: Command[] = pages.map((item, index) => ({
      id: `page:${item.href}`,
      label: pageLabel(item),
      hint: ur ? "صفحہ" : "Page",
      keys: navigationHotkey(index) ?? undefined,
      icon: item.icon,
      run: go(item.href),
    }));
    list.push(
      { id: "page:/settings/shortcuts", label: ur ? "کی بورڈ شارٹ کٹس (کیز تبدیل کریں)" : "Keyboard shortcuts (change keys)", hint: ur ? "صفحہ" : "Page", icon: Keyboard, run: go("/settings/shortcuts") },
      { id: "page:/settings/network", label: ur ? "نیٹ ورک (LAN) — دوسرے کمپیوٹر جوڑیں" : "Network (LAN) — connect other computers", hint: ur ? "صفحہ" : "Page", icon: Network, run: go("/settings/network") },
      { id: "page:/account/password", label: ur ? "پاس ورڈ تبدیل کریں" : "Change password", hint: ur ? "صفحہ" : "Page", icon: KeyRound, run: go("/account/password") },
      { id: "cmd:fullscreen", label: fullscreen ? (ur ? "فل اسکرین بند کریں" : "Leave full screen") : (ur ? "فل اسکرین" : "Full screen"), hint: ur ? "کام" : "Command", keys: bindings["app.fullscreen"], icon: fullscreen ? Minimize : Maximize, run: toggleFullscreen },
      { id: "cmd:expand", label: ur ? "سائیڈ مینو چھپائیں / دکھائیں" : "Hide / show side menu", hint: ur ? "کام" : "Command", keys: bindings["app.expand"], icon: PanelLeft, run: toggleExpand },
      { id: "cmd:theme", label: theme === "dark" ? (ur ? "لائٹ موڈ" : "Light mode") : (ur ? "ڈارک موڈ" : "Dark mode"), hint: ur ? "کام" : "Command", icon: theme === "dark" ? Sun : Moon, run: toggleTheme },
      {
        id: "cmd:language",
        label: ur ? "English میں دیکھیں" : "اردو میں دیکھیں (Urdu)",
        hint: ur ? "کام" : "Command",
        icon: Languages,
        run: () => startTransition(async () => { await setLanguagePreference(ur ? "en" : "ur"); router.refresh(); }),
      },
      { id: "cmd:keys", label: ur ? "تمام کیز کی لسٹ" : "List of keys", hint: ur ? "کام" : "Command", keys: "F1", icon: Keyboard, run: () => setHelpOpen(true) },
      { id: "cmd:settings", label: ur ? "سیٹنگز" : "Settings", hint: ur ? "صفحہ" : "Page", icon: Settings, run: go("/settings") },
      { id: "cmd:signout", label: t("header.signOut"), hint: ur ? "کام" : "Command", icon: LogOut, run: () => void signOut() },
    );
    return list;
  }, [pages, pageLabel, ur, router, fullscreen, bindings, toggleFullscreen, toggleExpand, theme, toggleTheme, t]);

  // The sale screen uses every line of the screen and has its own key bar
  const showStatusBar = pathname !== "/cashier";

  return (
    <>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={commands}
        ur={ur}
        onSearch={(query) => router.push(`/search?q=${encodeURIComponent(query)}`)}
      />
      <ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} page={EVERYWHERE} />
      {showStatusBar && (
        <KeyStatusBar
          ur={ur}
          items={[
            { keys: "F1", label: ur ? "کیز" : "Keys", run: () => setHelpOpen(true) },
            { keys: bindings["app.palette"], label: ur ? "کہیں بھی جائیں" : "Go to", run: () => setPaletteOpen(true) },
            { keys: bindings["app.new"], label: ur ? "نیا" : "New", run: () => findNewButton()?.click() },
            { keys: bindings["app.search"], label: ur ? "تلاش" : "Search", run: () => { const box = findSearchBox(); box?.focus(); box?.select(); } },
            { keys: bindings["app.sidebar"], label: ur ? "مینو" : "Menu", run: focusSidebar },
            { keys: bindings["app.expand"], label: ur ? "زیادہ جگہ" : "More room", run: toggleExpand },
            { keys: bindings["app.fullscreen"], label: fullscreen ? (ur ? "فل اسکرین بند" : "Exit full screen") : (ur ? "فل اسکرین" : "Full screen"), run: toggleFullscreen },
          ]}
        />
      )}
    </>
  );
}

function KeyStatusBar({ items, ur }: { items: Array<{ keys: string; label: string; run: () => void }>; ur: boolean }) {
  return (
    <div
      dir={ur ? "rtl" : "ltr"}
      className="hidden h-7 flex-shrink-0 items-center gap-1 overflow-hidden border-t border-zinc-200 bg-white px-3 text-[11px] text-zinc-500 md:flex dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400"
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          tabIndex={-1}
          onClick={item.run}
          className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
        >
          <kbd className="rounded border border-zinc-300 bg-zinc-50 px-1 font-mono text-[10px] font-semibold text-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200">
            {formatCombo(item.keys)}
          </kbd>
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Ctrl+K: type part of a page or command name, ↑ ↓ to choose, Enter to open. */
function CommandPalette({
  open,
  onClose,
  commands,
  ur,
  onSearch,
}: {
  open: boolean;
  onClose: () => void;
  commands: Command[];
  ur: boolean;
  onSearch: (query: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const results = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matched = words.length === 0
      ? commands
      : commands.filter((command) => {
          const text = `${command.label} ${command.hint ?? ""} ${command.id}`.toLowerCase();
          return words.every((word) => text.includes(word));
        });
    const items = [...matched];
    if (query.trim()) {
      items.push({
        id: "search",
        label: ur ? `"${query.trim()}" ہر جگہ تلاش کریں` : `Search everything for "${query.trim()}"`,
        hint: ur ? "تلاش" : "Search",
        icon: Search,
        run: () => onSearch(query.trim()),
      });
    }
    return items;
  }, [commands, query, ur, onSearch]);

  const choose = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    setQuery("");
    setHighlighted(0);
    // Let the window close first, so the new page / command gets the keyboard
    requestAnimationFrame(() => command.run());
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) { onClose(); setQuery(""); setHighlighted(0); }
      }}
    >
      <DialogContent className="top-[18%] max-w-xl translate-y-0 gap-0 overflow-hidden rounded-2xl p-0 data-[state=open]:slide-in-from-top-[10%]">
        <DialogTitle className="sr-only">{ur ? "کہیں بھی جائیں" : "Go to"}</DialogTitle>
        <DialogDescription className="sr-only">
          {ur ? "صفحے یا کام کا نام لکھیں، ↑ ↓ سے چنیں، Enter دبائیں" : "Type a page or command, choose with ↑ ↓, press Enter"}
        </DialogDescription>
        <div className="flex items-center gap-2 border-b border-zinc-200 px-4 dark:border-zinc-800">
          <Search className="h-4 w-4 shrink-0 text-zinc-400" />
          <input
            autoFocus
            value={query}
            onChange={(event) => { setQuery(event.target.value); setHighlighted(0); }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const next = (highlighted + (event.key === "ArrowDown" ? 1 : -1) + results.length) % Math.max(1, results.length);
                setHighlighted(next);
                listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
              } else if (event.key === "Enter") {
                event.preventDefault();
                choose(results[highlighted]);
              }
            }}
            placeholder={ur ? "صفحہ یا کام لکھیں… (مثلاً سیل، کسٹمر، فل اسکرین)" : "Type a page or command… (e.g. sales, customers, full screen)"}
            className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-zinc-400"
            aria-label={ur ? "تلاش" : "Search"}
          />
        </div>
        <ul ref={listRef} role="listbox" className="max-h-[50vh] overflow-y-auto p-1.5">
          {results.map((command, index) => {
            const Icon = command.icon ?? Expand;
            return (
              <li
                key={command.id}
                data-index={index}
                role="option"
                aria-selected={index === highlighted}
                onMouseMove={() => setHighlighted(index)}
                onClick={() => choose(command)}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm",
                  index === highlighted ? "accent-bg dark:accent-bg-dark accent-text dark:accent-text-dark" : "text-zinc-700 dark:text-zinc-200"
                )}
              >
                <Icon className="h-4 w-4 shrink-0 opacity-70" />
                <span className="min-w-0 flex-1 truncate">{command.label}</span>
                {command.keys && (
                  <kbd className="shrink-0 rounded border border-zinc-300 bg-white px-1.5 font-mono text-[10px] font-semibold text-zinc-600 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                    {formatCombo(command.keys)}
                  </kbd>
                )}
                <span className="w-16 shrink-0 text-right text-[11px] text-zinc-400">{command.hint}</span>
              </li>
            );
          })}
          {results.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-zinc-400">{ur ? "کچھ نہیں ملا" : "Nothing found"}</li>
          )}
        </ul>
        <div className="flex items-center gap-3 border-t border-zinc-200 bg-zinc-50 px-4 py-1.5 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
          <span>↑ ↓ {ur ? "چنیں" : "choose"}</span>
          <span className="flex items-center gap-1"><CornerDownLeft className="h-3 w-3" /> {ur ? "کھولیں" : "open"}</span>
          <span>Esc {ur ? "بند" : "close"}</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
