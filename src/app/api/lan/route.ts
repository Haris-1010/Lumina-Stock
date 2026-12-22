import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/api-session";
import { getLanServerInfo, listLanDevices } from "@/lib/lan";

/** Network page: the main computer's addresses and the computers using Lumina right now. */
export async function GET() {
  const session = await requireApiSession({ page: "settings" });
  if (session.response) return session.response;
  return NextResponse.json(
    { server: getLanServerInfo(), devices: listLanDevices(session.profile.user.organizationId) },
    { headers: { "Cache-Control": "no-store" } }
  );
}
