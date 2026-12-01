// Offline license check for shop-PC installs (the offline kit). Mirrors MediCoreX's
// OfflineLicenseService and HART POS: the license file is made by POSLicenseGenerator
// (product "Lumina Stock", payload schema 1) and signed with the same RSA-3072 key, of
// which only the public half is here.
//
// Switched on only by LICENSE_MODE=offline, which the kit installer writes into
// lumina.env. Cloud deployments never set it: there nothing is checked or restricted.
import { createHash, createPublicKey, verify, constants, type KeyObject } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, copyFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

// Signed into every license. Changing it breaks every license already issued.
export const LICENSE_PRODUCT = "Lumina Stock";
const SCHEMA_VERSION = 1;
const LICENSE_FILE = "license.json";
const PREVIOUS_FILE = "license.previous.json";
const LAST_SEEN_FILE = "last-seen.dat";
// Issue date of the newest license ever installed here: older files are refused.
const NEWEST_FILE = "license-newest.dat";
const RECHECK_MS = 5 * 60 * 1000;
const CLOCK_TOLERANCE_MS = 36 * 60 * 60 * 1000;

// Public half of the POSLicenseGenerator signing key (RSA-3072), base64 modulus from public-key.xml.
const PUBLIC_KEY_MODULUS =
  "yO4/1soi0MytcS5YZ0N15kpJihoy4MHl7lgK3yLwu9ByB/b61UwgBOTnuCxpUjuuO9yOehoBFbb9xpS8Mwd8oqkhCn+ksKG7BzQ8iiDVq9OXRx3rBuWnUboVheZfEgji3VxlPJee6DJ3gO/msVIgYR6V7TJK3Xp90EXYOa8PrCjOvSUtO3PQDy+pvYS/YonHgGsBwtx6tQvHXU5Bds0b16pNW24NBeWMSFmf1s78VtUFfF6b0A7hgg85F2WwZBKyp8s98tFsAL1IUGrMtr1X1rpQ+dg437ivqj7AZJDqKEltZbPF0BLXrZSue2EMMCcPxLbQLq4+ucnX9EvkLTdmkbnmOB3x5yQxVSpoEkLR5Q3tq61/YJldiwe/+b22YiNmnC05IxpleBGrFlJ8TNd4D+w0LjiNfxm6HEsAuaO0NJlj80EeTtc2s1ZM/jZEcI8UiMib1IRAfG8f8q3vIekm++YcHcthOJ7skWAFZotAdOnIsv3Nx4gGDxvw6A+jr65B";
const PUBLIC_KEY_EXPONENT = "AQAB";

export type LicenseStatus =
  | "not_required"
  | "valid"
  | "missing"
  | "invalid"
  | "wrong_machine"
  | "expired"
  | "clock"
  | "superseded"
  | "error";

export interface LicenseState {
  enforced: boolean;
  valid: boolean;
  status: LicenseStatus;
  message: string;
  installationId: string | null;
  licenseId: string | null;
  customerName: string | null;
  /** "yyyy-MM-dd", valid through that UTC day; null = lifetime. */
  expiresOn: string | null;
  daysLeft: number | null;
  issuedUtc: string | null;
}

const NOT_ENFORCED: LicenseState = {
  enforced: false,
  valid: true,
  status: "not_required",
  message: "",
  installationId: null,
  licenseId: null,
  customerName: null,
  expiresOn: null,
  daysLeft: null,
  issuedUtc: null,
};

export function isLicenseEnforced(): boolean {
  return (process.env.LICENSE_MODE ?? "").trim().toLowerCase() === "offline";
}

function licenseDir(): string {
  const configured = process.env.LICENSE_DIR?.trim();
  if (configured) return configured;
  const programData = process.env.ProgramData || process.env.PROGRAMDATA;
  return programData ? path.join(programData, "LuminaStock") : path.join(process.cwd(), ".license");
}

let publicKey: KeyObject | null = null;
function getPublicKey(): KeyObject {
  if (!publicKey) {
    const b64url = (s: string) => Buffer.from(s, "base64").toString("base64url");
    publicKey = createPublicKey({
      key: { kty: "RSA", n: b64url(PUBLIC_KEY_MODULUS), e: b64url(PUBLIC_KEY_EXPONENT) },
      format: "jwk",
    });
  }
  return publicKey;
}

let cachedInstallationId: string | null = null;
/** SHA-256 of the product and this Windows installation's MachineGuid (same scheme as HART POS / MediCoreX). */
export function getInstallationId(): string {
  if (cachedInstallationId) return cachedInstallationId;
  let machine: string;
  if (process.platform === "win32") {
    const out = execFileSync(
      "reg.exe",
      ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid", "/reg:64"],
      { encoding: "utf8", windowsHide: true, timeout: 10_000 }
    );
    const match = /MachineGuid\s+REG_SZ\s+(\S+)/i.exec(out);
    if (!match) throw new Error("Windows MachineGuid not found.");
    machine = match[1];
  } else {
    machine = existsSync("/etc/machine-id") ? readFileSync("/etc/machine-id", "utf8") : process.env.HOSTNAME || "unknown";
  }
  cachedInstallationId = createHash("sha256")
    .update(`${LICENSE_PRODUCT}|${machine.trim().toLowerCase()}`, "utf8")
    .digest("hex");
  return cachedInstallationId;
}

function invalid(status: LicenseStatus, message: string, installationId: string | null, extra?: Partial<LicenseState>): LicenseState {
  return { ...NOT_ENFORCED, enforced: true, valid: false, status, message, installationId, ...extra };
}

function readDate(file: string): Date | null {
  try {
    const p = path.join(licenseDir(), file);
    if (!existsSync(p)) return null;
    const d = new Date(readFileSync(p, "utf8").trim());
    return Number.isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

function writeDate(file: string, value: Date) {
  try {
    mkdirSync(licenseDir(), { recursive: true });
    writeFileSync(path.join(licenseDir(), file), value.toISOString());
  } catch (error) {
    console.warn(`[license] could not write ${file}:`, error);
  }
}

function recordNewestIssued(issuedUtc: string | null) {
  if (!issuedUtc) return;
  const issued = new Date(issuedUtc);
  if (Number.isNaN(issued.getTime())) return;
  const newest = readDate(NEWEST_FILE);
  if (newest && newest >= issued) return;
  writeDate(NEWEST_FILE, issued);
}

function isOlderThanNewest(issuedUtc: string | null): boolean {
  const newest = readDate(NEWEST_FILE);
  if (!newest || !issuedUtc) return false;
  const issued = new Date(issuedUtc);
  return !Number.isNaN(issued.getTime()) && issued < newest;
}

function evaluate(fileBytes: Buffer | null, checkSuperseded = true): LicenseState {
  let installationId: string;
  try {
    installationId = getInstallationId();
  } catch (error) {
    console.error("[license] could not compute the installation ID:", error);
    return invalid("error", "This computer's Installation ID could not be read.", null);
  }

  if (!fileBytes || fileBytes.length === 0) {
    return invalid("missing", "No license is installed. Send the Installation ID below to your Lumina Stock provider.", installationId);
  }

  let payload: Record<string, unknown>;
  try {
    const envelope = JSON.parse(fileBytes.toString("utf8").replace(/^﻿/, ""));
    const payloadBytes = Buffer.from(String(envelope.payload ?? ""), "base64");
    const signature = Buffer.from(String(envelope.signature ?? ""), "base64");
    const ok = verify("sha256", payloadBytes, { key: getPublicKey(), padding: constants.RSA_PKCS1_PADDING }, signature);
    if (!ok) return invalid("invalid", "The license file is not genuine or has been changed.", installationId);
    payload = JSON.parse(payloadBytes.toString("utf8"));
  } catch {
    return invalid("invalid", "This is not a valid Lumina Stock license file.", installationId);
  }

  try {
    if (payload.schemaVersion !== SCHEMA_VERSION || payload.product !== LICENSE_PRODUCT) {
      return invalid("invalid", "This license is for a different product.", installationId);
    }
    if (String(payload.installationId ?? "").toLowerCase() !== installationId) {
      return invalid("wrong_machine", "This license was issued for a different computer.", installationId);
    }

    const licenseId = String(payload.licenseId ?? "");
    const customerName = String(payload.customerName ?? "");
    const issued = new Date(String(payload.issuedUtc ?? ""));
    if (Number.isNaN(issued.getTime())) throw new Error("bad issuedUtc");
    const expiresOn = typeof payload.expiresOnUtc === "string" ? payload.expiresOnUtc : null;
    const known = { licenseId, customerName, expiresOn };

    // Clock turned back: earlier than the license was made, or than this PC has already seen.
    const now = new Date();
    const lastSeen = readDate(LAST_SEEN_FILE);
    if (
      now.getTime() < issued.getTime() - CLOCK_TOLERANCE_MS ||
      (lastSeen && now.getTime() < lastSeen.getTime() - CLOCK_TOLERANCE_MS)
    ) {
      return invalid("clock", "The computer's date and time are wrong. Correct the date and time, then reload.", installationId, known);
    }
    if (!lastSeen || now.getTime() - lastSeen.getTime() >= 60 * 60 * 1000) writeDate(LAST_SEEN_FILE, now);

    let daysLeft: number | null = null;
    if (expiresOn) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) throw new Error("bad expiresOnUtc");
      const expiry = Date.parse(`${expiresOn}T00:00:00Z`);
      const today = Date.parse(now.toISOString().slice(0, 10) + "T00:00:00Z");
      daysLeft = Math.round((expiry - today) / 86_400_000);
      if (daysLeft < 0) {
        return invalid("expired", `The license expired on ${expiresOn}. Contact your Lumina Stock provider to renew it.`, installationId, known);
      }
    }

    const issuedUtc = issued.toISOString();
    if (checkSuperseded && isOlderThanNewest(issuedUtc)) {
      return invalid("superseded", "This license has been replaced by a newer one. Upload the latest license file from your provider.", installationId, known);
    }

    return {
      enforced: true,
      valid: true,
      status: "valid",
      message: "License is valid.",
      installationId,
      licenseId,
      customerName,
      expiresOn,
      daysLeft,
      issuedUtc,
    };
  } catch {
    return invalid("invalid", "This license file could not be read.", installationId);
  }
}

function readLicenseFile(): Buffer | null {
  try {
    const p = path.join(licenseDir(), LICENSE_FILE);
    return existsSync(p) ? readFileSync(p) : null;
  } catch (error) {
    console.warn("[license] could not read the license file:", error);
    return null;
  }
}

let cached: { state: LicenseState; at: number; stamp: string } | null = null;

// The proxy and the pages are separate bundles with separate caches: a license installed
// from the License page must be seen by the proxy at once, so the cache also follows the file.
function fileStamp(): string {
  try {
    const st = statSync(path.join(licenseDir(), LICENSE_FILE));
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return "none";
  }
}

/** Current state. Re-read every few minutes (expiry without a restart) and whenever the file changes. */
export function getLicenseState(): LicenseState {
  if (!isLicenseEnforced()) return NOT_ENFORCED;
  const stamp = fileStamp();
  if (!cached || cached.stamp !== stamp || Date.now() - cached.at > RECHECK_MS) {
    const state = evaluate(readLicenseFile());
    // Installs from before this check existed: remember the license in use as the newest.
    if (state.valid) recordNewestIssued(state.issuedUtc);
    cached = { state, at: Date.now(), stamp };
  }
  return cached.state;
}

/** Checks a license file without installing it. */
export function previewLicense(fileBytes: Buffer): LicenseState {
  if (!isLicenseEnforced()) return NOT_ENFORCED;
  const candidate = evaluate(fileBytes, false);
  if (!candidate.valid) return candidate;
  if (isOlderThanNewest(candidate.issuedUtc)) {
    return invalid(
      "superseded",
      "A newer license has already been installed on this computer. Older license files cannot be used again. Ask your provider for a new one.",
      candidate.installationId,
      { licenseId: candidate.licenseId, customerName: candidate.customerName, expiresOn: candidate.expiresOn }
    );
  }
  return candidate;
}

/** Validates an uploaded license and, only if it is good, installs it (atomic replace). */
export function installLicense(fileBytes: Buffer): LicenseState {
  if (!isLicenseEnforced()) return NOT_ENFORCED;
  const candidate = previewLicense(fileBytes);
  if (!candidate.valid) return candidate;

  const dir = licenseDir();
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, LICENSE_FILE);
  // Keep the license being replaced, so a mistaken install can be looked into.
  try {
    if (existsSync(target)) copyFileSync(target, path.join(dir, PREVIOUS_FILE));
  } catch (error) {
    console.warn("[license] could not keep a copy of the previous license:", error);
  }
  recordNewestIssued(candidate.issuedUtc);
  const temp = `${target}.tmp`;
  writeFileSync(temp, fileBytes);
  renameSync(temp, target);
  cached = { state: candidate, at: Date.now(), stamp: fileStamp() };
  console.info(`[license] installed ${candidate.licenseId} for ${candidate.customerName} (expires ${candidate.expiresOn ?? "never"})`);
  return candidate;
}
