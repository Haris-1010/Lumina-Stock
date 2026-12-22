"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Copy, Monitor, RefreshCw, Server, Wifi, XCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/components/providers/i18n-provider";
import { getDeviceId, isOnMainComputer, setDeviceName, useDeviceName } from "@/lib/lan-device";
import type { LanDevice, LanServerInfo } from "@/lib/lan";

type Device = LanDevice & { online: boolean };

function timeAgo(ms: number, ur: boolean) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return ur ? "ابھی" : "just now";
  const m = Math.round(s / 60);
  if (m < 60) return ur ? `${m} منٹ پہلے` : `${m} min ago`;
  const h = Math.round(m / 60);
  return ur ? `${h} گھنٹے پہلے` : `${h} h ago`;
}

function QrImage({ text }: { text: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    import("qrcode")
      .then((mod) => (mod.default ?? mod) as { toDataURL: (t: string, o: object) => Promise<string> })
      .then((QRCode) => QRCode.toDataURL(text, { width: 160, margin: 1, errorCorrectionLevel: "M" }))
      .then((url) => { if (alive) setSrc(url); })
      .catch(() => {});
    return () => { alive = false; };
  }, [text]);
  // eslint-disable-next-line @next/next/no-img-element -- data URL made in the browser
  return src ? <img src={src} alt={text} width={120} height={120} className="rounded-md border border-zinc-200 dark:border-zinc-700" /> : <div className="h-[120px] w-[120px] rounded-md bg-zinc-100 dark:bg-zinc-800" />;
}

export function NetworkSettings({ initialServer }: { initialServer: LanServerInfo }) {
  const { language } = useI18n();
  const ur = language === "ur";
  const savedName = useDeviceName();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [server, setServer] = useState(initialServer);
  const [devices, setDevices] = useState<Device[]>([]);
  const [myId, setMyId] = useState("");
  const [onMain, setOnMain] = useState(false);
  const [origin, setOrigin] = useState("");
  const [test, setTest] = useState<{ ok: boolean; ms: number } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    // Read on the client only: localStorage and the address in the browser bar
    const id = requestAnimationFrame(() => { setMyId(getDeviceId()); setOnMain(isOnMainComputer()); setOrigin(window.location.origin); });
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch("/api/lan", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as { server: LanServerInfo; devices: Device[] };
        if (!alive) return;
        setServer(data.server);
        setDevices(data.devices);
      } catch {
        // main computer not reachable — the red bar at the top says so
      }
    };
    void load();
    const timer = setInterval(load, 10_000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  async function runTest() {
    const start = performance.now();
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      setTest({ ok: response.ok, ms: Math.round(performance.now() - start) });
    } catch {
      setTest({ ok: false, ms: 0 });
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // clipboard blocked on plain http — the address is on screen to type
    }
  }

  const lanAddresses = server.addresses.filter((a) => a.isPrivate);
  const shown = lanAddresses.length > 0 ? lanAddresses : server.addresses;
  const name = nameDraft ?? savedName;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Main computer */}
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Server className="h-4 w-4 text-emerald-600" />{ur ? "مین کمپیوٹر (سرور)" : "Main computer (server)"}</CardTitle>
          <CardDescription>
            {ur
              ? `کمپیوٹر کا نام: ${server.computerName} · پورٹ: ${server.port}. دوسرے کمپیوٹر پر Chrome / Edge میں نیچے والا ایڈریس لکھیں (یا موبائل سے QR اسکین کریں)۔`
              : `Computer name: ${server.computerName} · port ${server.port}. On another computer type the address below in Chrome / Edge (or scan the QR code with a phone).`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {server.cloud ? (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
              {ur
                ? `یہ آن لائن (کلاؤڈ) ورژن ہے — LAN کی ضرورت نہیں۔ کسی بھی کمپیوٹر یا موبائل پر انٹرنیٹ سے یہی ایڈریس کھولیں: ${origin}`
                : `This is the online (cloud) version — no LAN needed. Open this same address on any computer or phone with internet: ${origin}`}
            </p>
          ) : shown.length === 0 ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
              {ur
                ? "اس کمپیوٹر کا کوئی نیٹ ورک ایڈریس نہیں ملا — LAN کیبل لگائیں یا وائی فائی سے جوڑیں، پھر یہ صفحہ دوبارہ کھولیں۔"
                : "No network address found on this computer — plug in the LAN cable or join the Wi-Fi, then open this page again."}
            </p>
          ) : (
            <div className="flex flex-wrap gap-4">
              {shown.map((a) => (
                <div key={a.url} className="flex items-center gap-3 rounded-xl border border-zinc-200 p-3 dark:border-zinc-700">
                  <QrImage text={a.url} />
                  <div className="space-y-1.5">
                    <p className="font-mono text-lg font-bold text-zinc-900 dark:text-zinc-100">{a.url.replace("http://", "")}</p>
                    <p className="text-xs text-zinc-500">{a.name}{a.isPrivate ? "" : (ur ? " (شاپ نیٹ ورک نہیں)" : " (not a shop network)")}</p>
                    <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={() => copy(a.url)}>
                      <Copy className="h-3.5 w-3.5" />
                      {copied === a.url ? (ur ? "کاپی ہو گیا" : "Copied") : (ur ? "کاپی کریں" : "Copy")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
            {ur
              ? "راؤٹر میں اس کمپیوٹر کو فکسڈ IP دیں (DHCP reservation)، ورنہ ایڈریس بدل سکتا ہے۔"
              : "Give this computer a fixed IP in the router (DHCP reservation), otherwise the address can change."}
          </p>
        </CardContent>
      </Card>

      {/* This computer */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Monitor className="h-4 w-4 text-emerald-600" />{ur ? "یہ کمپیوٹر" : "This computer"}</CardTitle>
          <CardDescription>
            {onMain
              ? (ur ? "آپ مین کمپیوٹر پر ہیں۔" : "You are on the main computer.")
              : (ur ? "یہ کمپیوٹر LAN سے مین کمپیوٹر کو استعمال کر رہا ہے۔" : "This computer uses the main computer over the LAN.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            className="flex gap-2"
            onSubmit={(event) => { event.preventDefault(); setDeviceName(name); setNameDraft(null); }}
          >
            <Input
              value={name}
              onChange={(event) => setNameDraft(event.target.value)}
              maxLength={40}
              placeholder={ur ? "نام دیں، مثلاً کاؤنٹر 1" : "Give it a name, e.g. Counter 1"}
              aria-label={ur ? "اس کمپیوٹر کا نام" : "Name of this computer"}
            />
            <Button type="submit" disabled={nameDraft == null}>{ur ? "محفوظ" : "Save"}</Button>
          </form>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={runTest}>
              <Wifi className="h-4 w-4" />
              {ur ? "کنکشن ٹیسٹ کریں" : "Test connection"}
            </Button>
            {test && (test.ok ? (
              <span className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-4 w-4" />{ur ? `ٹھیک ہے (${test.ms} ms)` : `OK (${test.ms} ms)`}</span>
            ) : (
              <span className="flex items-center gap-1 text-sm text-rose-600"><XCircle className="h-4 w-4" />{ur ? "مین کمپیوٹر نہیں ملا" : "Main computer not reached"}</span>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Computers using Lumina */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between gap-2 text-base">
            <span className="flex items-center gap-2"><RefreshCw className="h-4 w-4 text-emerald-600" />{ur ? "Lumina استعمال کرنے والے کمپیوٹر" : "Computers using Lumina"}</span>
            <span className="text-xs font-normal text-zinc-500">{devices.filter((d) => d.online).length} {ur ? "آن لائن" : "online"}</span>
          </CardTitle>
          <CardDescription>{ur ? "ہر 10 سیکنڈ میں تازہ ہوتا ہے۔" : "Updates every 10 seconds."}</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-zinc-500 dark:border-zinc-800">
                <th className="px-4 py-2 font-medium">{ur ? "کمپیوٹر" : "Computer"}</th>
                <th className="px-4 py-2 font-medium">IP</th>
                <th className="px-4 py-2 font-medium">{ur ? "یوزر" : "User"}</th>
                <th className="px-4 py-2 font-medium">{ur ? "آخری بار" : "Last seen"}</th>
              </tr>
            </thead>
            <tbody>
              {devices.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-zinc-400">{ur ? "ابھی کوئی نہیں" : "None yet"}</td></tr>
              )}
              {devices.map((d) => (
                <tr key={d.deviceId} className="border-b last:border-0 dark:border-zinc-800">
                  <td className="px-4 py-2">
                    <span className={`mr-2 inline-block h-2 w-2 rounded-full ${d.online ? "bg-emerald-500" : "bg-zinc-300"}`} />
                    {d.deviceName || (ur ? "بغیر نام" : "No name")}
                    {d.deviceId === myId && <span className="ml-1 text-xs text-emerald-600">({ur ? "یہ" : "this one"})</span>}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs">{d.ip}</td>
                  <td className="px-4 py-2">{d.userName}</td>
                  <td className="px-4 py-2 text-xs text-zinc-500">{timeAgo(d.lastSeen, ur)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Steps */}
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">{ur ? "دوسرا کمپیوٹر کیسے جوڑیں" : "How to connect another computer"}</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="list-decimal space-y-1.5 ps-5 text-sm text-zinc-700 dark:text-zinc-300">
            {(ur
              ? [
                  "دونوں کمپیوٹر ایک ہی راؤٹر / سوئچ سے LAN کیبل (یا ایک ہی وائی فائی) سے جوڑیں۔",
                  "مین کمپیوٹر آن رکھیں — Lumina اس کے ساتھ خود چلتا ہے (Windows: Task Scheduler، Linux: systemd)۔",
                  "دوسرے کمپیوٹر پر Chrome یا Edge کھولیں اور اوپر والا ایڈریس لکھیں (مثلاً 192.168.1.10:3000)۔",
                  "اپنی ای میل اور پاس ورڈ سے سائن ان کریں — ہر کیشیئر کا اپنا یوزر بہتر ہے (سیٹنگز → ٹیم)۔",
                  "اس صفحے پر کمپیوٹر کو نام دیں (کاؤنٹر 2)، پھر براؤزر مینو سے Install / Create shortcut → Open as window کریں اور Alt + Enter سے فل اسکرین۔",
                  "نہ کھلے تو: مین کمپیوٹر کا فائر وال پورٹ کھلا ہو (انسٹالر خود کھولتا ہے)، اور Windows میں نیٹ ورک Private ہو۔",
                ]
              : [
                  "Connect both computers to the same router / switch with a LAN cable (or the same Wi-Fi).",
                  "Keep the main computer on — Lumina starts with it by itself (Windows: Task Scheduler, Linux: systemd).",
                  "On the other computer open Chrome or Edge and type the address above (e.g. 192.168.1.10:3000).",
                  "Sign in with an email and password — better one user per cashier (Settings → Team).",
                  "Give the computer a name on this page (Counter 2), then in the browser menu choose Install / Create shortcut → Open as window, and Alt + Enter for full screen.",
                  "Does not open? The main computer's firewall port must be open (the installer does it) and in Windows the network must be set to Private.",
                ]
            ).map((step) => <li key={step}>{step}</li>)}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
