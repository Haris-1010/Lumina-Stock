import type { Metadata } from "next";
import { getLicenseState } from "@/lib/license/offline-license";
import { getServerLanguage } from "@/lib/i18n-server";
import { LicenseClient } from "./license-client";

export const metadata: Metadata = { title: "License - Lumina Stock" };
export const dynamic = "force-dynamic";

// Public on purpose: on an offline install without a valid license the proxy sends every
// page here, before anyone can sign in.
export default async function LicensePage() {
  const [state, language] = await Promise.all([Promise.resolve(getLicenseState()), getServerLanguage()]);
  return <LicenseClient initialState={state} language={language} />;
}
