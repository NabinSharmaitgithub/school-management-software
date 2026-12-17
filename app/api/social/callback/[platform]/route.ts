import { NextRequest, NextResponse } from "next/server";
import { isPlatformId } from "@/lib/social";
import { rateLimit } from "@/lib/security";
import { decryptToken, encryptToken, isEncryptionConfigured } from "@/lib/server/social-crypto";
import { ProviderError, exchangeCode } from "@/lib/server/social-providers";
import { auditSocial, hashState, socialDb } from "@/lib/server/social-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/social/callback/{platform}?code=…&state=… — provider redirect.
 * Unauthenticated by necessity (the provider sends the browser here), so the
 * single-use, hashed, expiring state created by the admin-only connect route
 * is the CSRF/identity proof. Tokens are encrypted before storage and never
 * appear in the redirect URL.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { platform: string } }
) {
  const platform = params.platform;
  const back = (query: string) =>
    NextResponse.redirect(new URL(`/dashboard/social?${query}`, req.nextUrl.origin));

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";
  if (!rateLimit(`social-callback:ip:${ip}`, 20, 60_000).allowed) {
    return back("social_error=rate_limited");
  }
  if (!isPlatformId(platform) || platform === "whatsapp") {
    return back("social_error=unknown_platform");
  }
  const providerError = req.nextUrl.searchParams.get("error");
  if (providerError) return back(`social_error=provider_denied&platform=${platform}`);
  const code = req.nextUrl.searchParams.get("code") ?? "";
  const state = req.nextUrl.searchParams.get("state") ?? "";
  if (!code || code.length > 4096 || !state || state.length > 256) {
    return back(`social_error=invalid_callback&platform=${platform}`);
  }
  if (!isEncryptionConfigured()) {
    return back(`social_error=encryption_not_configured&platform=${platform}`);
  }
  const db = await socialDb();
  if (!db) return back(`social_error=server_not_configured&platform=${platform}`);

  // Consume the state first (single-use), then validate it.
  const stateDoc = await db.get("social_oauth_states", hashState(state));
  if (stateDoc) await db.delete("social_oauth_states", hashState(state));
  if (
    !stateDoc ||
    stateDoc.platform !== platform ||
    typeof stateDoc.expires_at !== "string" ||
    Date.parse(stateDoc.expires_at) <= Date.now()
  ) {
    return back(`social_error=state_expired&platform=${platform}`);
  }

  try {
    const codeVerifier =
      typeof stateDoc.code_verifier_ciphertext === "string"
        ? decryptToken(stateDoc.code_verifier_ciphertext, `oauth-state:${platform}`)
        : undefined;
    const tokens = await exchangeCode(platform, {
      code,
      redirectUri: String(stateDoc.redirect_uri ?? ""),
      codeVerifier,
    });
    if (!tokens.accessToken || !tokens.externalId) {
      return back(`social_error=exchange_failed&platform=${platform}`);
    }
    const now = new Date().toISOString();
    await db.set("social_accounts", platform, {
      platform,
      external_id: tokens.externalId,
      display_name: tokens.displayName,
      username: tokens.username ?? null,
      scopes: tokens.scopes ?? null,
      meta: tokens.meta,
      // Encrypted at rest, platform-bound AAD. Never plaintext, never
      // client-readable (firestore.rules denies this collection entirely).
      token_ciphertext: encryptToken(tokens.accessToken, platform),
      refresh_token_ciphertext: tokens.refreshToken
        ? encryptToken(tokens.refreshToken, platform)
        : null,
      token_expires_at: tokens.expiresAt ?? null,
      connected_by_uid: String(stateDoc.uid ?? ""),
      connected_by_email: String(stateDoc.email ?? ""),
      connected_at: now,
      updated_at: now,
    });
    await auditSocial(db, {
      action: "account_connected",
      platform,
      actor_uid: String(stateDoc.uid ?? ""),
      actor_email: String(stateDoc.email ?? ""),
      detail: `Connected ${tokens.displayName} (${tokens.externalId})`,
    });
    return back(`connected=${platform}`);
  } catch (e) {
    await auditSocial(db, {
      action: "account_connect_failed",
      platform,
      actor_uid: String(stateDoc.uid ?? ""),
      actor_email: String(stateDoc.email ?? ""),
      detail: e instanceof Error ? e.message : "Exchange failed.",
    });
    const reason =
      e instanceof ProviderError && e.code === "not_configured"
        ? "not_configured"
        : "exchange_failed";
    return back(`social_error=${reason}&platform=${platform}`);
  }
}
