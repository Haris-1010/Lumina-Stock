import { NextResponse } from "next/server";
import { getLicenseState, LICENSE_PRODUCT } from "@/lib/license/offline-license";

export const dynamic = "force-dynamic";

// Public (the proxy lets /api/license through even without a license): the desktop app uses it
// to find the main computer on the shop network and to tell whether it is licensed yet.
// Says nothing a person on the network could misuse: no customer name, no IDs.
export function GET() {
  const state = getLicenseState();
  return NextResponse.json(
    { product: LICENSE_PRODUCT, enforced: state.enforced, valid: state.valid, status: state.status },
    { headers: { "Cache-Control": "no-store" } }
  );
}
