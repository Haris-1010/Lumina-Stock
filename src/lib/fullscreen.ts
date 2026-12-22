import { useCallback, useSyncExternalStore } from "react";

/**
 * Full screen for the whole app (like a desktop program): the browser's tabs and address bar go away.
 *
 * Browsers only allow full screen right after a key press or click, so after a reload the app cannot
 * go full screen by itself. When the user turned it on, it is remembered on this computer and the
 * first key press (or click) after a reload brings it back.
 */
const STORAGE_KEY = "lumina.fullscreen.v1";

export function isFullscreen(): boolean {
  return typeof document !== "undefined" && Boolean(document.fullscreenElement);
}

export function fullscreenSupported(): boolean {
  return typeof document !== "undefined" && Boolean(document.documentElement.requestFullscreen);
}

function subscribe(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

export function wantsFullscreen(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function remember(on: boolean) {
  try {
    if (on) window.localStorage.setItem(STORAGE_KEY, "1");
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // storage blocked — full screen still works until the page reloads
  }
}

export async function enterFullscreen() {
  if (isFullscreen() || !fullscreenSupported()) return;
  try {
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
  } catch {
    // refused (no key press / click just now) — the next key press tries again
  }
}

export async function toggleFullscreen() {
  if (isFullscreen()) {
    remember(false);
    try { await document.exitFullscreen(); } catch { /* already left */ }
  } else {
    remember(true);
    await enterFullscreen();
  }
}

/** The user left full screen with Esc / F11: stop bringing it back after a reload. */
export function forgetFullscreenIfLeft() {
  if (!isFullscreen()) remember(false);
}

/** [full screen now, toggle] */
export function useFullscreen(): [boolean, () => void] {
  const on = useSyncExternalStore(subscribe, isFullscreen, () => false);
  const toggle = useCallback(() => { void toggleFullscreen(); }, []);
  return [on, toggle];
}
