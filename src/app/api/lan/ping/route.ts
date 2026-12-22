import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { clientIp, recordLanPing } from "@/lib/lan";

const pingSchema = z.object({
  deviceId: z.string().min(8).max(64).regex(/^[A-Za-z0-9-]+$/),
  deviceName: z.string().trim().max(40).optional(),
  openedAt: z.string().max(120).optional(),
  page: z.string().max(200).optional(),
});

/**
 * "This computer is here" — sent every 30 seconds by every open Lumina window.
 * It also tells the computer that the main computer (server) can still be reached.
 */
export async function POST(request: NextRequest) {
  const profile = await getCurrentUserWithPermissions();
  if (!profile) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const parsed = pingSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  recordLanPing(profile.user.organizationId, {
    deviceId: parsed.data.deviceId,
    deviceName: parsed.data.deviceName || "",
    userName: profile.user.name ?? "",
    ip: clientIp(request.headers),
    openedAt: parsed.data.openedAt ?? "",
    page: parsed.data.page ?? "",
  });
  return NextResponse.json({ ok: true, time: Date.now() }, { headers: { "Cache-Control": "no-store" } });
}
