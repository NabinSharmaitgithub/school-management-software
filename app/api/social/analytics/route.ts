import { NextRequest } from "next/server";
import { isPlatformId, PLATFORM_IDS, type PlatformId } from "@/lib/social";
import { socialDb } from "@/lib/server/social-store";
import { analyticsFor } from "@/lib/server/social-service";
import { jsonError, jsonOk, requireSocialCaller } from "@/lib/server/social-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/social/analytics[?platform=facebook] — admin-only.
 * Capability-flagged and honest: platforms without an implemented analytics
 * API return status "unsupported", unconnected ones "not_connected", and
 * metrics are present only when the platform actually returned numbers.
 */
export async function GET(req: NextRequest) {
  const auth = await requireSocialCaller(req, "social-analytics", ["Admin"], 20);
  if ("response" in auth) return auth.response;

  const param = req.nextUrl.searchParams.get("platform");
  let platforms: PlatformId[] = PLATFORM_IDS;
  if (param) {
    if (!isPlatformId(param)) return jsonError("Unknown platform.", 404);
    platforms = [param];
  }
  const db = await socialDb();
  try {
    return jsonOk({ analytics: await analyticsFor(db, platforms) });
  } catch (e) {
    console.error("Could not load analytics.", e);
    return jsonError("Could not load analytics.", 502);
  }
}
