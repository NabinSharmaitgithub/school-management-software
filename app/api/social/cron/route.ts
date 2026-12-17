import { NextRequest } from "next/server";
import { constantTimeEqual } from "@/lib/security";
import { jsonError, jsonOk } from "@/lib/server/social-route";
import { socialDb, auditSocial } from "@/lib/server/social-store";
import { isEncryptionConfigured } from "@/lib/server/social-crypto";
import { dispatchDuePosts } from "@/lib/server/social-service";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Scheduled-post dispatch, for Vercel Cron (see vercel.json snippet in
 * SOCIAL.md) or any external scheduler. Requires
 * `Authorization: Bearer $CRON_SECRET` (same secret as notifications cron);
 * without CRON_SECRET the endpoint is disabled entirely.
 */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return jsonError("Cron is not configured.", 503);
  const header = req.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!presented || !constantTimeEqual(presented, secret)) {
    return jsonError("Unauthorized.", 401);
  }
  if (!isEncryptionConfigured()) {
    return jsonError(
      "SOCIAL_TOKEN_ENCRYPTION_KEY is not configured; cannot decrypt provider tokens.",
      503
    );
  }
  const db = await socialDb();
  if (!db) return jsonError("Server is not configured (Firebase service account missing).", 503);

  const summary = await dispatchDuePosts(db);
  if (summary.due > 0) {
    await auditSocial(db, {
      action: "cron_dispatch",
      actor_uid: "cron",
      actor_email: "",
      detail: `due=${summary.due} published=${summary.published} partial=${summary.partial} failed=${summary.failed}`,
    });
  }
  return jsonOk(summary);
}

export async function GET(req: NextRequest) {
  return run(req);
}
export async function POST(req: NextRequest) {
  return run(req);
}
