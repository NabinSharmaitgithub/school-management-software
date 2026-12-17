import { createHash, randomBytes } from "crypto";
import { NextRequest } from "next/server";
import { isPlatformId, PLATFORMS } from "@/lib/social";
import { encryptToken } from "@/lib/server/social-crypto";
import {
  ProviderError,
  authorizeUrl,
  providerConfig,
  redirectUriFor,
} from "@/lib/server/social-providers";
import { auditSocial, hashState, newOAuthState } from "@/lib/server/social-store";
import { jsonError, jsonOk, requireSocialCaller, requireSocialDb } from "@/lib/server/social-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/social/connect/{platform} — admin-only. Creates a single-use
 * OAuth state (stored hashed, 10-minute expiry, bound to the admin) and
 * returns the provider authorize URL for the browser to navigate to.
 * The callback consumes the state; no session cookie is involved.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { platform: string } }
) {
  const auth = await requireSocialCaller(req, "social-connect", ["Admin"], 10);
  if ("response" in auth) return auth.response;

  const platform = params.platform;
  if (!isPlatformId(platform)) return jsonError("Unknown platform.", 404);
  if (platform === "whatsapp") {
    return jsonError(
      "WhatsApp has no Channel publishing API, so there is nothing to connect. Use the copy/share workflow in the composer.",
      400
    );
  }
  const cfg = providerConfig(platform);
  if (!cfg.configured) {
    return jsonError(
      `${PLATFORMS[platform].label} is not configured. Missing env: ${cfg.missingEnv.join(", ")}. See SOCIAL.md.`,
      503
    );
  }
  const dbResult = await requireSocialDb({ needEncryption: true });
  if ("response" in dbResult) return dbResult.response;
  const { db } = dbResult;

  const origin = req.nextUrl.origin;
  const redirectUri = redirectUriFor(platform, origin);
  if (!redirectUri.startsWith("https://") && !redirectUri.startsWith("http://localhost")) {
    return jsonError(
      "NEXT_PUBLIC_APP_URL must be the public HTTPS origin so the OAuth redirect URI matches the provider app. See SOCIAL.md.",
      503
    );
  }

  const state = newOAuthState();
  // X requires PKCE; the verifier is stored encrypted alongside the state.
  const codeVerifier =
    platform === "x" ? randomBytes(32).toString("base64url") : undefined;
  const codeChallenge = codeVerifier
    ? createHash("sha256").update(codeVerifier).digest("base64url")
    : undefined;

  await db.set("social_oauth_states", hashState(state), {
    platform,
    uid: auth.actor.uid,
    email: auth.actor.email,
    redirect_uri: redirectUri,
    code_verifier_ciphertext: codeVerifier
      ? encryptToken(codeVerifier, `oauth-state:${platform}`)
      : null,
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    created_at: new Date().toISOString(),
  });
  await auditSocial(db, {
    action: "connect_started",
    platform,
    actor_uid: auth.actor.uid,
    actor_email: auth.actor.email,
  });

  try {
    return jsonOk({
      authorizeUrl: authorizeUrl(platform, { state, redirectUri, codeChallenge }),
      redirectUri,
    });
  } catch (e) {
    if (e instanceof ProviderError) return jsonError(e.message, 503);
    return jsonError("Could not start the connect flow.", 500);
  }
}
