/**
 * AdEvolve API — catch-all Next.js App Router handler
 * Mounts all 5 endpoints:
 *   POST /api/adevolve/validate
 *   POST /api/adevolve/optimize
 *   POST /api/adevolve/campaign
 *   GET  /api/adevolve/campaign/:id
 *   GET  /api/adevolve/metrics
 *
 * AdEvolve's own API-key check is off when ADEVOLVE_API_KEY is unset (and the
 * dashboard calls these routes without a key), so require a signed-in user
 * with marketing access before handing off.
 */
import type { NextRequest } from "next/server";
import { GET as adevolveGet, POST as adevolvePost } from "@adevolve/api/routes";
import { requireApiSession } from "@/lib/api-session";

export { OPTIONS } from "@adevolve/api/routes";

type Ctx = { params: Promise<{ route: string[] }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const auth = await requireApiSession({ page: "marketing" });
  if (auth.response) return auth.response;
  return adevolveGet(req, ctx);
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const auth = await requireApiSession({ page: "marketing" });
  if (auth.response) return auth.response;
  return adevolvePost(req, ctx);
}
