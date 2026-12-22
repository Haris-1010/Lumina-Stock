import { useCallback, useSyncExternalStore } from "react";

/**
 * "Expand screen" for the Sales and Purchase screens: hides the side menu so the bill gets the
 * whole width. Remembered on this computer, so a counter PC stays expanded after a reload.
 */
const STORAGE_KEY = "lumina.focus-mode.v1";
const CHANGE_EVENT = "lumina:focus-mode-changed";

function read(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY) onChange(); };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function setFocusMode(on: boolean) {
  try {
    if (on) window.localStorage.setItem(STORAGE_KEY, "1");
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // storage blocked — nothing to remember
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** [expanded, toggle] */
export function useFocusMode(): [boolean, () => void] {
  const on = useSyncExternalStore(subscribe, read, () => false);
  const toggle = useCallback(() => setFocusMode(!read()), []);
  return [on, toggle];
}

/** Pages that can be expanded. */
export function isExpandablePath(pathname: string) {
  return pathname === "/cashier" || pathname === "/purchase-orders";
}

/**
 * The same "more room" for every other page (Ctrl+B): hides the side menu and the top bar.
 * Kept apart from the Sales / Purchase setting, because the sale screen always opens expanded.
 */
const APP_KEY = "lumina.app-expand.v1";

function readApp(): boolean {
  try {
    return window.localStorage.getItem(APP_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeApp(onChange: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === APP_KEY) onChange(); };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function setAppExpanded(on: boolean) {
  try {
    if (on) window.localStorage.setItem(APP_KEY, "1");
    else window.localStorage.removeItem(APP_KEY);
  } catch {
    // storage blocked
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** [expanded, toggle] for pages other than Sales / Purchase */
export function useAppExpanded(): [boolean, () => void] {
  const on = useSyncExternalStore(subscribeApp, readApp, () => false);
  const toggle = useCallback(() => setAppExpanded(!readApp()), []);
  return [on, toggle];
}
