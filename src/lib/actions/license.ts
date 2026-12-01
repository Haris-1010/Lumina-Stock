"use server";

import { installLicense, previewLicense, type LicenseState } from "@/lib/license/offline-license";

const MAX_LICENSE_BYTES = 64 * 1024;

async function readUpload(form: FormData): Promise<Buffer | { error: string }> {
  const file = form.get("license");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the license file (.json) you received." };
  if (file.size > MAX_LICENSE_BYTES) return { error: "This file is too big to be a license file." };
  return Buffer.from(await file.arrayBuffer());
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
