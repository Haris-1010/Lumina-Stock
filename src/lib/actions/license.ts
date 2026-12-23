"use server";

import { installLicense, previewLicense, type LicenseState } from "@/lib/license/offline-license";

const MAX_LICENSE_BYTES = 64 * 1024;

// The license comes either as the .json file, or as its text pasted from WhatsApp / email
// (field "licenseText"). Both are the same signed envelope and are checked the same way.
async function readUpload(form: FormData): Promise<Buffer | { error: string }> {
  const text = form.get("licenseText");
  if (typeof text === "string" && text.trim()) {
    const bytes = Buffer.from(extractEnvelope(text), "utf8");
    if (bytes.length > MAX_LICENSE_BYTES) return { error: "This text is too long to be a license." };
    return bytes;
  }
  const file = form.get("license");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the license file (.json) or paste the license text you received." };
  if (file.size > MAX_LICENSE_BYTES) return { error: "This file is too big to be a license file." };
  return Buffer.from(await file.arrayBuffer());
}

// A pasted message often has a greeting around the license, or WhatsApp's curly quotes and
// line breaks inside it: keep only the {...} part and straighten the quotes.
function extractEnvelope(text: string): string {
  const straight = text.replace(/[\u201c\u201d\u201e\u2033]/g, '"').replace(/[\u2018\u2019]/g, "'");
  const start = straight.indexOf("{");
  const end = straight.lastIndexOf("}");
  const body = start >= 0 && end > start ? straight.slice(start, end + 1) : straight.trim();
  // Line breaks a chat app put inside the long base64 strings would break JSON.parse; the
  // envelope needs none of them (base64 and JSON both do without).
  return body.replace(/[\r\n\t]+/g, "");
}

/** Checks an uploaded license without installing it, so the page can show what it contains. */
export async function checkLicenseFile(form: FormData): Promise<LicenseState | { error: string }> {
  const bytes = await readUpload(form);
  return Buffer.isBuffer(bytes) ? previewLicense(bytes) : bytes;
}

/**
 * Installs an uploaded license. Needs no sign-in, like MediCoreX: a fresh install has no
 * usable account until it is licensed, and only a file signed for this PC is accepted.
 */
export async function installLicenseFile(form: FormData): Promise<LicenseState | { error: string }> {
  const bytes = await readUpload(form);
  return Buffer.isBuffer(bytes) ? installLicense(bytes) : bytes;
}
