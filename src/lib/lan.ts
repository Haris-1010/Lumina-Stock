import "server-only";
import os from "node:os";

/**
 * LAN (local network) mode: one shop PC runs Lumina Stock (the "main computer" / server) and the
 * other PCs open it in Chrome / Edge at http://<main computer's IP>:<port>. All PCs share the same
 * database, so a sale on one counter shows on the other at once.
 *
 * This file tells the Network page which addresses the other PCs can use, and keeps a short list
 * of the computers that are using the app right now (each one says "I'm here" every 30 seconds).
 * The list lives in the server's memory only: it is empty again after the server restarts.
 */

export interface LanAddress {
  name: string;
  address: string;
  url: string;
  /** 192.168.x.x / 10.x.x.x / 172.16-31.x.x — the addresses a shop network uses */
  isPrivate: boolean;
}

export interface LanServerInfo {
  computerName: string;
  port: string;
  addresses: LanAddress[];
  platform: string;
  /** Online (cloud) install, e.g. Vercel: there is no shop LAN — any computer opens the site's own address. */
  cloud: boolean;
}

export interface LanDevice {
  deviceId: string;
  deviceName: string;
  userName: string;
  ip: string;
  /** Address this computer typed to reach the server, e.g. 192.168.1.10:3000 */
  openedAt: string;
  page: string;
  lastSeen: number;
  firstSeen: number;
}

function isPrivateIPv4(address: string) {
  return /^10\./.test(address) || /^192\.168\./.test(address) || /^172\.(1[6-9]|2[0-9]|3[01])\./.test(address);
}

export function getLanServerInfo(): LanServerInfo {
  const port = process.env.PORT || "3000";
  const addresses: LanAddress[] = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      // 169.254.x.x = no network cable / no router answer yet
      if (entry.address.startsWith("169.254.")) continue;
      addresses.push({ name, address: entry.address, url: `http://${entry.address}:${port}`, isPrivate: isPrivateIPv4(entry.address) });
    }
  }
  // Shop network (Ethernet / Wi-Fi) first, then anything else (VPN, Docker …)
  addresses.sort((a, b) => Number(b.isPrivate) - Number(a.isPrivate) || a.address.localeCompare(b.address));
  const cloud = Boolean(process.env.VERCEL) || process.env.LUMINA_CLOUD === "true";
  return { computerName: os.hostname(), port, addresses: cloud ? [] : addresses, platform: process.platform, cloud };
}

/** Computers not heard from for this long are no longer listed. */
const ONLINE_FOR_MS = 2 * 60 * 1000;

type Registry = Map<string, Map<string, LanDevice>>;
const globalForLan = globalThis as unknown as { luminaLanDevices?: Registry };
const registry: Registry = globalForLan.luminaLanDevices ?? new Map();
globalForLan.luminaLanDevices = registry;

export function recordLanPing(organizationId: string, device: Omit<LanDevice, "lastSeen" | "firstSeen">) {
  let devices = registry.get(organizationId);
  if (!devices) {
    devices = new Map();
    registry.set(organizationId, devices);
  }
  const now = Date.now();
  const previous = devices.get(device.deviceId);
  devices.set(device.deviceId, { ...device, lastSeen: now, firstSeen: previous?.firstSeen ?? now });
  // Forget old entries so the list stays small
  for (const [id, entry] of devices) if (now - entry.lastSeen > 24 * 60 * 60 * 1000) devices.delete(id);
}

export function listLanDevices(organizationId: string): Array<LanDevice & { online: boolean }> {
  const now = Date.now();
  return Array.from(registry.get(organizationId)?.values() ?? [])
    .map((device) => ({ ...device, online: now - device.lastSeen <= ONLINE_FOR_MS }))
    .sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeen - a.lastSeen);
}

/** The caller's IP as the server sees it (Next.js passes it on in x-forwarded-for). */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || headers.get("x-real-ip") || "";
  return ip.replace(/^::ffff:/, "") || "unknown";
}
