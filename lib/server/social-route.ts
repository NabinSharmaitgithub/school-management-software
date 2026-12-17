/**
 * Shared helpers for /api/social/* routes: caller auth (reusing the
 * notifications pattern), role gates, and the not-configured response.
 * Publishing/connecting is admin-only; teachers may read account status and
 * submit their own drafts for approval.
 */
import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireCaller } from "@/lib/server/notification-route";
import { socialDb, type SocialDb } from "@/lib/server/social-store";
import { isEncryptionConfigured } from "@/lib/server/social-crypto";
import type { Actor } from "@/lib/server/social-service";

export { jsonError };
export { jsonOk } from "@/lib/server/notification-route";

export async function requireSocialCaller(
  req: NextRequest,
  bucket: string,
  roles: string[],
  maxPerMinute = 30
): Promise<{ actor: Actor } | { response: NextResponse }> {
  const auth = await requireCaller(req, bucket, maxPerMinute);
  if ("response" in auth) return auth;
  if (!auth.caller.role || !roles.includes(auth.caller.role)) {
    return {
      response: jsonError(
        roles.length === 1 && roles[0] === "Admin"
          ? "Admins only."
          : "Admins and teachers only.",
        403
      ),
    };
  }
  return {
    actor: { uid: auth.caller.uid, email: auth.caller.email, role: auth.caller.role },
  };
}

/** Admin Firestore handle or a 503 explaining exactly what is missing.
 *  Token storage additionally requires the encryption key (fail closed). */
export async function requireSocialDb(
  opts: { needEncryption?: boolean } = {}
): Promise<{ db: SocialDb } | { response: NextResponse }> {
  if (opts.needEncryption && !isEncryptionConfigured()) {
    return {
      response: jsonError(
        "SOCIAL_TOKEN_ENCRYPTION_KEY is not configured on the server; refusing to handle provider tokens. See SOCIAL.md.",
        503
      ),
    };
  }
  const db = await socialDb();
  if (!db) {
    return {
      response: jsonError(
        "Server is not configured for social accounts (Firebase service account missing). See SOCIAL.md / NOTIFICATIONS.md.",
        503
      ),
    };
  }
  return { db };
}

export async function readJsonBody(
  req: NextRequest
): Promise<Record<string, unknown> | null> {
  const body = (await req.json().catch(() => null)) as unknown;
  return body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}
