import { NextRequest } from "next/server";
import { isPlatformId } from "@/lib/social";
import { decryptToken } from "@/lib/server/social-crypto";
import { revokeToken } from "@/lib/server/social-providers";
import { auditSocial, socialDb } from "@/lib/server/social-store";
import {
  listAccountStatus,
  socialModuleStatus,
} from "@/lib/server/social-service";
import {
  jsonError,
  jsonOk,
  readJsonBody,
  requireSocialCaller,
  requireSocialDb,
} from "@/lib/server/social-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/social/accounts — platform registry + configured/connected status.
 * Admins and teachers (the composer needs it); tokens are never included.
 * Works unconfigured: every platform reports configured:false honestly.
 */
export async function GET(req: NextRequest) {
  const auth = await requireSocialCaller(req, "social-accounts", ["Admin", "Teacher"]);
  if ("response" in auth) return auth.response;
  const db = await socialDb();
  try {
    const accounts = await listAccountStatus(db);
    // Teachers need connected/configured status for the composer, not who
    // connected it, the external account id, or missing env var names.
    const visible =
      auth.actor.role === "Admin"
        ? accounts
        : accounts.map(({ connectedBy, externalId, missingEnv, ...rest }) => rest);
    return jsonOk({ module: socialModuleStatus(), accounts: visible });
  } catch (e) {
    // Store failure must not masquerade as "not connected".
    console.error("Could not load social accounts.", e);
    return jsonError("Could not load social accounts.", 502);
  }
}

/**
 * POST /api/social/accounts { action: "disconnect", platform } — admin-only.
 * Best-effort provider revoke, then the stored (encrypted) token is deleted.
 */
export async function POST(req: NextRequest) {
  const auth = await requireSocialCaller(req, "social-accounts-write", ["Admin"], 10);
  if ("response" in auth) return auth.response;
  const body = await readJsonBody(req);
  if (!body || body.action !== "disconnect" || !isPlatformId(body.platform)) {
    return jsonError("Expected { action: \"disconnect\", platform }.", 400);
  }
  const platform = body.platform;
  if (platform === "whatsapp") {
    return jsonError("WhatsApp was never connected (no publishing API).", 400);
  }
  const dbResult = await requireSocialDb();
  if ("response" in dbResult) return dbResult.response;
  const { db } = dbResult;

  const doc = await db.get("social_accounts", platform);
  if (!doc) return jsonOk({ disconnected: platform, revoked: false, note: "Was not connected." });

  let revoked = false;
  let note = "Local token deleted.";
  if (typeof doc.token_ciphertext === "string") {
    try {
      const meta =
        doc.meta && typeof doc.meta === "object"
          ? Object.fromEntries(
              Object.entries(doc.meta as Record<string, unknown>).filter(
                (entry): entry is [string, string] => typeof entry[1] === "string"
              )
            )
          : {};
      const result = await revokeToken(platform, {
        accessToken: decryptToken(doc.token_ciphertext, platform),
        externalId: typeof doc.external_id === "string" ? doc.external_id : "",
        meta,
      });
      revoked = result.revoked;
      note = result.note;
    } catch {
      note = "Local token deleted; provider-side revoke could not be attempted.";
    }
  }
  await db.delete("social_accounts", platform);
  await auditSocial(db, {
    action: "account_disconnected",
    platform,
    actor_uid: auth.actor.uid,
    actor_email: auth.actor.email,
    detail: note,
  });
  return jsonOk({ disconnected: platform, revoked, note });
}
