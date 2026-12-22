"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Unplug, PlugZap } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { getDeviceId, getDeviceName, isOnMainComputer } from "@/lib/lan-device";

const EVERY_MS = 30_000;

/**
 * Tells the main computer (server) "this computer is here" every 30 seconds, and shows a red bar
 * when the main computer cannot be reached (LAN cable out, main PC off, Wi-Fi changed).
 * Selling needs the main computer, so the cashier should know at once — not when saving a bill.
 */
export function LanHeartbeat() {
  const { language } = useI18n();
  const ur = language === "ur";
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  const [failures, setFailures] = useState(0);
  const [backAt, setBackAt] = useState<number | null>(null);
  const failuresRef = useRef(0);

  useEffect(() => { pathRef.current = pathname; }, [pathname]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const ping = async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      let ok = false;
      try {
        const response = await fetch("/api/lan/ping", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify({
            deviceId: getDeviceId(),
            deviceName: getDeviceName(),
            openedAt: window.location.host,
            page: pathRef.current,
          }),
        });
        // Signed out / no permission still means the main computer answered
        ok = response.status < 500;
      } catch {
        ok = false;
      } finally {
        clearTimeout(timeout);
      }
      if (stopped) return;
      if (ok) {
        if (failuresRef.current >= 2) setBackAt(Date.now());
        failuresRef.current = 0;
      } else {
        failuresRef.current += 1;
      }
      setFailures(failuresRef.current);
      // Lost: try again sooner, so the bar goes away soon after the cable is back
      timer = setTimeout(ping, failuresRef.current > 0 ? 5000 : EVERY_MS);
    };

    timer = setTimeout(ping, 1500);
    const onFocus = () => { clearTimeout(timer); void ping(); };
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, []);

  useEffect(() => {
    if (backAt == null) return;
    const t = setTimeout(() => setBackAt(null), 4000);
    return () => clearTimeout(t);
  }, [backAt]);

  if (failures >= 2) {
    const main = isOnMainComputer();
    return (
      <div role="alert" className="flex flex-shrink-0 items-center gap-2 bg-rose-600 px-4 py-1.5 text-sm font-medium text-white">
        <Unplug className="h-4 w-4 shrink-0" />
        <span>
          {main
            ? (ur ? "Lumina سرور جواب نہیں دے رہا۔ چند سیکنڈ انتظار کریں، یا کمپیوٹر ری اسٹارٹ کریں۔" : "The Lumina server is not answering. Wait a few seconds, or restart this computer.")
            : (ur
                ? "مین کمپیوٹر (سرور) سے رابطہ ٹوٹ گیا — LAN کیبل / وائی فائی اور مین کمپیوٹر آن ہے یا نہیں، دیکھیں۔ بل ابھی محفوظ نہیں ہوں گے۔"
                : "Lost connection to the main computer (server) — check the LAN cable / Wi-Fi and that the main computer is on. Bills cannot be saved until it is back.")}
        </span>
        <span className="ml-auto shrink-0 text-xs opacity-80">{ur ? "دوبارہ کوشش ہو رہی ہے…" : "Trying again…"}</span>
      </div>
    );
  }
  if (backAt != null) {
    return (
      <div role="status" className="flex flex-shrink-0 items-center gap-2 bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white">
        <PlugZap className="h-4 w-4 shrink-0" />
        {ur ? "مین کمپیوٹر سے دوبارہ جڑ گیا۔" : "Connected to the main computer again."}
      </div>
    );
  }
  return null;
}
