import { useSyncExternalStore } from "react";

/**
 * Who this computer is on the shop network: a fixed id plus a name the shop gives it
 * ("Counter 1", "Office"). Kept in this browser, so every PC keeps its own.
 */
const ID_KEY = "lumina.lan.device-id.v1";
const NAME_KEY = "lumina.lan.device-name.v1";
const CHANGE_EVENT = "lumina:lan-device-changed";

export function getDeviceId(): string {
  try {
    let id = window.localStorage.getItem(ID_KEY);
    if (!id) {
      id = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      window.localStorage.setItem(ID_KEY, id);
    }
    return id;
  } catch {
    return "no-storage-device";
  }
}

export function getDeviceName(): string {
  try {
    return window.localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setDeviceName(name: string) {
  try {
    const clean = name.trim().slice(0, 40);
    if (clean) window.localStorage.setItem(NAME_KEY, clean);
    else window.localStorage.removeItem(NAME_KEY);
  } catch {
    // storage blocked
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === NAME_KEY) onChange(); };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function useDeviceName(): string {
  return useSyncExternalStore(subscribe, getDeviceName, () => "");
}

/** This browser runs on the main computer itself (it opened localhost). */
export function isOnMainComputer(): boolean {
  if (typeof window === "undefined") return false;
  return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(window.location.hostname);
}
