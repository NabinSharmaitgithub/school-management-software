/**
 * Server-only social provider adapters: OAuth connect, token refresh/revoke,
 * publishing and analytics against each platform's official API.
 *
 * Rules:
 * - Client ids/secrets come from env only. Tokens are passed in decrypted by
 *   the caller (see social-crypto.ts) and are never logged or returned.
 * - Missing credentials/token => structured `not_configured` /
 *   `not_connected` results. Nothing is ever reported as posted that wasn't.
 * - No scraping, no unofficial endpoints. WhatsApp has no publishing API:
 *   its adapter only declares the manual copy/share workflow.
 *
 * Setup per platform (developer app, env vars, review/audit gates) is in
 * SOCIAL.md.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import {
  PLATFORMS,
  captionForPlatform,
  emptyAnalytics,
  selectMetaAccount,
  type PlatformId,
  type SocialAnalytics,
  type SocialPost,
} from "@/lib/social";

// ---------- shared types ----------

export type ProviderConfigStatus = {
  platform: PlatformId;
  configured: boolean;
  /** Names only — never values. */
  missingEnv: string[];
};

export type TokenSet = {
  accessToken: string;
  refreshToken?: string;
  /** ISO timestamp when the access token expires, if the platform says. */
  expiresAt?: string;
  scopes?: string;
  externalId: string;
  displayName: string;
  username?: string;
  meta: Record<string, string>;
};

export type AccountTokens = {
  accessToken: string;
  externalId: string;
  meta: Record<string, string>;
};

export type PublishOutcome = {
  ok: boolean;
  externalPostId?: string;
  url?: string;
  errorCode?:
    | "not_configured"
    | "not_connected"
    | "unsupported"
    | "provider_error"
    | "media_error";
  error?: string;
  /** e.g. TikTok/YouTube accepted-but-processing or private-until-audit. */
  note?: string;
};

export class ProviderError extends Error {
  constructor(
    public code: NonNullable<PublishOutcome["errorCode"]>,
    message: string
  ) {
    super(message);
  }
}

// ---------- env configuration ----------

const REQUIRED_ENV: Record<PlatformId, string[]> = {
  facebook: ["META_APP_ID", "META_APP_SECRET"],
  instagram: ["META_APP_ID", "META_APP_SECRET"],
  tiktok: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
  youtube: ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"],
  x: ["X_CLIENT_ID", "X_CLIENT_SECRET"],
  linkedin: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "LINKEDIN_ORGANIZATION_ID"],
  whatsapp: [],
};

export function providerConfig(platform: PlatformId): ProviderConfigStatus {
  if (platform === "whatsapp") {
    // Never "configured" for publishing: there is no API to configure.
    return { platform, configured: false, missingEnv: [] };
  }
  const missingEnv = REQUIRED_ENV[platform].filter((k) => !process.env[k]?.trim());
  return { platform, configured: missingEnv.length === 0, missingEnv };
}

export function allProviderConfig(): ProviderConfigStatus[] {
  return (Object.keys(PLATFORMS) as PlatformId[]).map(providerConfig);
}

function env(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function metaVersion(): string {
  return env("META_GRAPH_API_VERSION") || "v21.0";
}
function graphBase(): string {
  return `https://graph.facebook.com/${metaVersion()}`;
}

/** OAuth redirect URI for a platform. Must match the developer-app config
 *  exactly; derived from NEXT_PUBLIC_APP_URL (see SOCIAL.md). */
export function redirectUriFor(platform: PlatformId, requestOrigin?: string): string {
  const base = (env("NEXT_PUBLIC_APP_URL") || requestOrigin || "").replace(/\/+$/, "");
  return `${base}/api/social/callback/${platform}`;
}

// ---------- HTTP helpers ----------

function providerErrorMessage(body: unknown, status: number): string {
  const b = body as Record<string, unknown> | null;
  const err = (b?.error ?? b) as Record<string, unknown> | null;
  const msg =
    (typeof err?.message === "string" && err.message) ||
    (typeof err?.error_description === "string" && err.error_description) ||
    (typeof b?.error_description === "string" && b.error_description) ||
    (typeof b?.message === "string" && b.message) ||
    "";
  // Truncate and strip anything token-shaped; provider messages should not
  // contain our credentials, but never echo unbounded upstream text.
  return (msg || `Provider returned HTTP ${status}.`)
    .replace(/[A-Za-z0-9_\-]{40,}/g, "[redacted]")
    .slice(0, 300);
}

async function fetchJson(
  url: string,
  init: RequestInit = {},
  timeoutMs = 20_000
): Promise<{ status: number; body: Record<string, unknown> | null; headers: Headers }> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch {
    throw new ProviderError("provider_error", "Provider could not be reached (network/timeout).");
  }
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    throw new ProviderError("provider_error", providerErrorMessage(body, res.status));
  }
  return { status: res.status, body, headers: res.headers };
}

const form = (data: Record<string, string>) => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(data),
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Download public media bytes for platforms that need an upload (YouTube,
 *  X, LinkedIn). https-only, DNS-resolved addresses must all be public,
 *  redirects re-validated hop-by-hop, body streamed with a byte cap — the
 *  URL is staff-supplied but the server must not become an SSRF proxy.
 *
 *  Residual TOCTOU: we validate the addresses DNS returns, then fetch()
 *  re-resolves the hostname itself, so a TTL-0 rebinding attacker could in
 *  principle swap in a private address between the check and the connect.
 *  Closing that fully needs connection pinning (custom dispatcher/agent
 *  whose lookup returns the validated address); global fetch here has no
 *  such hook, so this is defence-in-depth, not a pin. */
const MAX_MEDIA_BYTES = 128 * 1024 * 1024;
const MAX_MEDIA_REDIRECTS = 3;

/** True only for a globally routable unicast IP. Everything private,
 *  loopback, link-local, CGNAT, documentation, benchmarking, multicast,
 *  reserved, or otherwise special-purpose (IANA registries) is rejected. */
export function isPublicIpAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return false; // this-host, private, loopback
    if (a === 100 && b >= 64 && b <= 127) return false; // 100.64.0.0/10 CGNAT
    if (a === 169 && b === 254) return false; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return false; // private
    if (a === 192 && b === 0 && c === 0) return false; // 192.0.0.0/24 IETF special
    if (a === 192 && b === 0 && c === 2) return false; // TEST-NET-1
    if (a === 192 && b === 88 && c === 99) return false; // 6to4 relay (deprecated)
    if (a === 192 && b === 168) return false; // private
    if (a === 198 && (b === 18 || b === 19)) return false; // 198.18.0.0/15 benchmarking
    if (a === 198 && b === 51 && c === 100) return false; // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return false; // TEST-NET-3
    if (a >= 224) return false; // multicast (224/4) + reserved (240/4, incl. broadcast)
    return true;
  }
  if (kind === 6) {
    const groups = parseIpv6Groups(ip);
    if (!groups) return false;
    const [g0, g1] = groups;
    // Only global unicast 2000::/3 is even a candidate. This alone rejects
    // ::1, ::, ::ffff:a.b.c.d (mapped), fc00::/7, fe80::/10, ff00::/8,
    // 64:ff9b::/96 NAT64, 100::/64 discard, fec0::/10, etc.
    if ((g0 & 0xe000) !== 0x2000) return false;
    if (g0 === 0x2001 && g1 < 0x0200) return false; // 2001::/23 IETF special (Teredo, ORCHID, benchmarking…)
    if (g0 === 0x2001 && g1 === 0x0db8) return false; // documentation
    if (g0 === 0x2002) return false; // 6to4 (embeds an IPv4 address)
    if (g0 === 0x3fff && (g1 & 0xf000) === 0) return false; // 3fff::/20 documentation
    if (g0 === 0x5f00) return false; // SRv6 SIDs (outside 2000::/3 anyway, explicit)
    return true;
  }
  return false;
}

/** Expand an IPv6 literal to its 8 hextets, or null if unparseable.
 *  Handles `::` compression and a dotted-quad tail. Zone ids rejected. */
function parseIpv6Groups(ip: string): number[] | null {
  if (ip.includes("%")) return null;
  let s = ip.toLowerCase();
  const v4Tail = s.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4Tail) {
    const octets = v4Tail.slice(1).map(Number);
    if (octets.some((o) => o > 255)) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    s = `${s.slice(0, v4Tail.index)}${hi}:${lo}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    for (const g of part.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...Array(missing).fill(0), ...tail];
}

function literalHostIp(hostname: string): string | null {
  const host = hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
  return isIP(host) ? host : null;
}

/** Synchronous literal check (no DNS): https, no credentials, host is not
 *  localhost/*.local/*.internal and, if an IP literal, is public. The
 *  fetch path additionally resolves DNS — see validatePublicHttpsUrl. */
export function isPublicHttpsUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return false;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  )
    return false;
  const ip = literalHostIp(u.hostname);
  if (ip) return isPublicIpAddress(ip);
  return true;
}

export type DnsLookupFn = (
  hostname: string
) => Promise<{ address: string; family: number }[]>;

const systemLookup: DnsLookupFn = (hostname) =>
  lookup(hostname, { all: true, verbatim: true });

/** Full SSRF validation of one URL (initial or redirect hop): literal
 *  checks plus DNS — EVERY resolved address must be public, since fetch
 *  may connect to any of them. Throws ProviderError(media_error). */
export async function validatePublicHttpsUrl(
  raw: string,
  lookupFn: DnsLookupFn = systemLookup
): Promise<URL> {
  if (!isPublicHttpsUrl(raw))
    throw new ProviderError(
      "media_error",
      "Media URL must be a public https URL for this platform's upload."
    );
  const u = new URL(raw);
  if (literalHostIp(u.hostname)) return u; // already classified above
  let addresses: { address: string; family: number }[];
  try {
    addresses = await lookupFn(u.hostname.replace(/\.$/, ""));
  } catch {
    throw new ProviderError("media_error", "Media URL host could not be resolved.");
  }
  if (
    addresses.length === 0 ||
    addresses.some((a) => !isPublicIpAddress(a.address))
  )
    throw new ProviderError(
      "media_error",
      "Media URL must resolve only to public addresses for this platform's upload."
    );
  return u;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** GET a public https URL, following at most MAX_MEDIA_REDIRECTS redirects
 *  manually and re-validating (https + DNS) every hop. */
export async function fetchPublicHttps(
  raw: string,
  opts: {
    fetchFn?: typeof fetch;
    lookupFn?: DnsLookupFn;
    timeoutMs?: number;
  } = {}
): Promise<Response> {
  const fetchFn = opts.fetchFn ?? fetch;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 60_000);
  let current = raw;
  for (let hop = 0; ; hop++) {
    const u = await validatePublicHttpsUrl(current, opts.lookupFn);
    let res: Response;
    try {
      res = await fetchFn(u, { redirect: "manual", signal, cache: "no-store" });
    } catch {
      throw new ProviderError("media_error", "Media URL could not be downloaded.");
    }
    if (!REDIRECT_STATUSES.has(res.status)) return res;
    const location = res.headers.get("location");
    await res.body?.cancel().catch(() => {});
    if (!location)
      throw new ProviderError("media_error", "Media download redirect had no target.");
    if (hop >= MAX_MEDIA_REDIRECTS)
      throw new ProviderError("media_error", "Media URL redirected too many times.");
    try {
      current = new URL(location, u).toString();
    } catch {
      throw new ProviderError("media_error", "Media download redirect was invalid.");
    }
  }
}

/** Read a response body streaming, aborting as soon as it exceeds the cap
 *  instead of buffering an unbounded (e.g. chunked) body first. */
export async function readBodyWithCap(
  res: Response,
  maxBytes: number
): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ProviderError(
          "media_error",
          "Media file is larger than the 128 MB server upload limit."
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

async function fetchMediaBytes(
  url: string
): Promise<{ bytes: Buffer; contentType: string }> {
  const res = await fetchPublicHttps(url);
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new ProviderError("media_error", `Media download failed (HTTP ${res.status}).`);
  }
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_MEDIA_BYTES) {
    await res.body?.cancel().catch(() => {});
    throw new ProviderError("media_error", "Media file is larger than the 128 MB server upload limit.");
  }
  const bytes = await readBodyWithCap(res, MAX_MEDIA_BYTES);
  if (bytes.length === 0) throw new ProviderError("media_error", "Media file is empty.");
  return { bytes, contentType: res.headers.get("content-type") || "application/octet-stream" };
}

// ---------- OAuth authorize URLs ----------

const SCOPES: Record<Exclude<PlatformId, "whatsapp">, string> = {
  facebook: "pages_show_list,pages_manage_posts,pages_read_engagement",
  instagram:
    "pages_show_list,pages_read_engagement,instagram_basic,instagram_content_publish,instagram_manage_insights",
  tiktok: "user.info.basic,video.publish,video.upload",
  youtube:
    "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
  x: "tweet.read tweet.write users.read media.write offline.access",
  linkedin: "openid profile email w_organization_social",
};

export function authorizeUrl(
  platform: PlatformId,
  opts: { state: string; redirectUri: string; codeChallenge?: string }
): string {
  const cfg = providerConfig(platform);
  if (platform === "whatsapp")
    throw new ProviderError(
      "unsupported",
      "WhatsApp has no Channel publishing API; there is nothing to connect. Use copy/share."
    );
  if (!cfg.configured)
    throw new ProviderError(
      "not_configured",
      `${PLATFORMS[platform].label} is not configured. Missing env: ${cfg.missingEnv.join(", ")}. See SOCIAL.md.`
    );
  const { state, redirectUri } = opts;
  switch (platform) {
    case "facebook":
    case "instagram": {
      const qs = new URLSearchParams({
        client_id: env("META_APP_ID"),
        redirect_uri: redirectUri,
        state,
        scope: SCOPES[platform],
        response_type: "code",
      });
      return `https://www.facebook.com/${metaVersion()}/dialog/oauth?${qs}`;
    }
    case "tiktok": {
      const qs = new URLSearchParams({
        client_key: env("TIKTOK_CLIENT_KEY"),
        redirect_uri: redirectUri,
        state,
        scope: SCOPES.tiktok,
        response_type: "code",
      });
      return `https://www.tiktok.com/v2/auth/authorize/?${qs}`;
    }
    case "youtube": {
      const qs = new URLSearchParams({
        client_id: env("YOUTUBE_CLIENT_ID"),
        redirect_uri: redirectUri,
        state,
        scope: SCOPES.youtube,
        response_type: "code",
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "true",
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${qs}`;
    }
    case "x": {
      if (!opts.codeChallenge)
        throw new ProviderError("provider_error", "X connect requires a PKCE challenge.");
      const qs = new URLSearchParams({
        response_type: "code",
        client_id: env("X_CLIENT_ID"),
        redirect_uri: redirectUri,
        state,
        scope: SCOPES.x,
        code_challenge: opts.codeChallenge,
        code_challenge_method: "S256",
      });
      return `https://twitter.com/i/oauth2/authorize?${qs}`;
    }
    case "linkedin": {
      const qs = new URLSearchParams({
        response_type: "code",
        client_id: env("LINKEDIN_CLIENT_ID"),
        redirect_uri: redirectUri,
        state,
        scope: SCOPES.linkedin,
      });
      return `https://www.linkedin.com/oauth/v2/authorization?${qs}`;
    }
  }
}

// ---------- OAuth code exchange ----------

function expiresAtFrom(expiresIn: unknown): string | undefined {
  const s = Number(expiresIn);
  return Number.isFinite(s) && s > 0
    ? new Date(Date.now() + s * 1000).toISOString()
    : undefined;
}

async function exchangeMeta(
  platform: "facebook" | "instagram",
  code: string,
  redirectUri: string
): Promise<TokenSet> {
  const shortQs = new URLSearchParams({
    client_id: env("META_APP_ID"),
    client_secret: env("META_APP_SECRET"),
    redirect_uri: redirectUri,
    code,
  });
  const short = await fetchJson(`${graphBase()}/oauth/access_token?${shortQs}`);
  const shortToken = String(short.body?.access_token ?? "");
  if (!shortToken) throw new ProviderError("provider_error", "Meta did not return an access token.");

  // Long-lived user token (~60 days); Page tokens derived from it do not
  // expire on the same schedule. Best-effort: fall back to the short token.
  let userToken = shortToken;
  let expiresAt = expiresAtFrom(short.body?.expires_in);
  let longLived = false;
  try {
    const longQs = new URLSearchParams({
      grant_type: "fb_exchange_token",
      client_id: env("META_APP_ID"),
      client_secret: env("META_APP_SECRET"),
      fb_exchange_token: shortToken,
    });
    const long = await fetchJson(`${graphBase()}/oauth/access_token?${longQs}`);
    if (typeof long.body?.access_token === "string") {
      userToken = long.body.access_token;
      expiresAt = expiresAtFrom(long.body?.expires_in);
      longLived = true;
    }
  } catch {
    /* keep short-lived token; expiry is recorded and surfaced in the UI */
  }

  const me = await fetchJson(
    `${graphBase()}/me?fields=id,name&access_token=${encodeURIComponent(userToken)}`
  );
  const userId = String(me.body?.id ?? "");

  const accounts = await fetchJson(
    `${graphBase()}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username,name}&limit=50&access_token=${encodeURIComponent(userToken)}`
  );
  const pages = (accounts.body?.data as Array<Record<string, unknown>> | undefined) ?? [];
  if (pages.length === 0)
    throw new ProviderError(
      "provider_error",
      "No Facebook Page was returned for this account. Connect with an account that manages the school Page and grant the Page permissions."
    );

  // The stored token is the Page token. Derived from a long-lived user
  // token it does not expire on the user token's schedule, so recording
  // the user expiry would falsely mark it expired. Only when we fell back
  // to the short-lived token do we record an expiry.
  const pageTokenExpiresAt = longLived ? undefined : expiresAt;

  if (platform === "facebook") {
    let page: Record<string, unknown>;
    try {
      page = selectMetaAccount(
        pages.map((pg) => ({
          id: String(pg.id),
          name: typeof pg.name === "string" ? pg.name : undefined,
          raw: pg,
        })),
        env("META_FACEBOOK_PAGE_ID") || undefined,
        "META_FACEBOOK_PAGE_ID",
        "Facebook Page"
      ).raw;
    } catch (e) {
      throw new ProviderError("provider_error", (e as Error).message);
    }
    return {
      accessToken: String(page.access_token ?? ""),
      expiresAt: pageTokenExpiresAt,
      scopes: SCOPES.facebook,
      externalId: String(page.id),
      displayName: String(page.name ?? "Facebook Page"),
      meta: { page_id: String(page.id), user_id: userId },
    };
  }

  const withIg = pages.filter(
    (p) => (p.instagram_business_account as Record<string, unknown> | undefined)?.id
  );
  if (withIg.length === 0)
    throw new ProviderError(
      "provider_error",
      "No Instagram professional account is linked to a Page this account manages. Link the school Instagram account to the Facebook Page first (Meta Business Settings)."
    );
  let page: Record<string, unknown>;
  try {
    page = selectMetaAccount(
      withIg.map((pg) => {
        const ig = pg.instagram_business_account as Record<string, unknown>;
        return {
          id: String(ig.id),
          name:
            typeof ig.username === "string"
              ? `@${ig.username}`
              : typeof ig.name === "string"
                ? ig.name
                : undefined,
          raw: pg,
        };
      }),
      env("META_INSTAGRAM_ACCOUNT_ID") || undefined,
      "META_INSTAGRAM_ACCOUNT_ID",
      "Instagram account"
    ).raw;
  } catch (e) {
    throw new ProviderError("provider_error", (e as Error).message);
  }
  const ig = page.instagram_business_account as Record<string, unknown>;
  return {
    accessToken: String(page.access_token ?? ""),
    expiresAt: pageTokenExpiresAt,
    scopes: SCOPES.instagram,
    externalId: String(ig.id),
    displayName: String(ig.name ?? ig.username ?? "Instagram"),
    username: typeof ig.username === "string" ? ig.username : undefined,
    meta: { page_id: String(page.id), ig_user_id: String(ig.id), user_id: userId },
  };
}

export async function exchangeCode(
  platform: PlatformId,
  opts: { code: string; redirectUri: string; codeVerifier?: string }
): Promise<TokenSet> {
  const cfg = providerConfig(platform);
  if (platform === "whatsapp")
    throw new ProviderError("unsupported", "WhatsApp has no publishing API to connect.");
  if (!cfg.configured)
    throw new ProviderError(
      "not_configured",
      `${PLATFORMS[platform].label} is not configured. Missing env: ${cfg.missingEnv.join(", ")}.`
    );
  const { code, redirectUri } = opts;

  switch (platform) {
    case "facebook":
    case "instagram":
      return exchangeMeta(platform, code, redirectUri);

    case "tiktok": {
      const { body } = await fetchJson(
        "https://open.tiktokapis.com/v2/oauth/token/",
        form({
          client_key: env("TIKTOK_CLIENT_KEY"),
          client_secret: env("TIKTOK_CLIENT_SECRET"),
          code,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        })
      );
      const accessToken = String(body?.access_token ?? "");
      if (!accessToken) throw new ProviderError("provider_error", "TikTok did not return an access token.");
      let displayName = "TikTok account";
      let username: string | undefined;
      try {
        const info = await fetchJson(
          "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username",
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        const user = (info.body?.data as Record<string, unknown> | undefined)?.user as
          | Record<string, unknown>
          | undefined;
        if (user) {
          displayName = String(user.display_name ?? displayName);
          username = typeof user.username === "string" ? user.username : undefined;
        }
      } catch {
        /* display name is cosmetic; the token is what matters */
      }
      return {
        accessToken,
        refreshToken: typeof body?.refresh_token === "string" ? body.refresh_token : undefined,
        expiresAt: expiresAtFrom(body?.expires_in),
        scopes: typeof body?.scope === "string" ? body.scope : SCOPES.tiktok,
        externalId: String(body?.open_id ?? ""),
        displayName,
        username,
        meta: { open_id: String(body?.open_id ?? "") },
      };
    }

    case "youtube": {
      const { body } = await fetchJson(
        "https://oauth2.googleapis.com/token",
        form({
          code,
          client_id: env("YOUTUBE_CLIENT_ID"),
          client_secret: env("YOUTUBE_CLIENT_SECRET"),
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        })
      );
      const accessToken = String(body?.access_token ?? "");
      if (!accessToken) throw new ProviderError("provider_error", "Google did not return an access token.");
      const channels = await fetchJson(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const item = (channels.body?.items as Array<Record<string, unknown>> | undefined)?.[0];
      if (!item)
        throw new ProviderError(
          "provider_error",
          "No YouTube channel was found for this Google account. Connect with the account that owns the school channel."
        );
      const snippet = item.snippet as Record<string, unknown> | undefined;
      return {
        accessToken,
        refreshToken: typeof body?.refresh_token === "string" ? body.refresh_token : undefined,
        expiresAt: expiresAtFrom(body?.expires_in),
        scopes: typeof body?.scope === "string" ? body.scope : SCOPES.youtube,
        externalId: String(item.id),
        displayName: String(snippet?.title ?? "YouTube channel"),
        username:
          typeof snippet?.customUrl === "string" ? snippet.customUrl : undefined,
        meta: { channel_id: String(item.id) },
      };
    }

    case "x": {
      if (!opts.codeVerifier)
        throw new ProviderError("provider_error", "X connect requires the PKCE verifier.");
      const basic = Buffer.from(`${env("X_CLIENT_ID")}:${env("X_CLIENT_SECRET")}`).toString("base64");
      const { body } = await fetchJson("https://api.x.com/2/oauth2/token", {
        ...form({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          code_verifier: opts.codeVerifier,
          client_id: env("X_CLIENT_ID"),
        }),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${basic}`,
        },
      });
      const accessToken = String(body?.access_token ?? "");
      if (!accessToken) throw new ProviderError("provider_error", "X did not return an access token.");
      const me = await fetchJson("https://api.x.com/2/users/me", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = me.body?.data as Record<string, unknown> | undefined;
      return {
        accessToken,
        refreshToken: typeof body?.refresh_token === "string" ? body.refresh_token : undefined,
        expiresAt: expiresAtFrom(body?.expires_in),
        scopes: typeof body?.scope === "string" ? body.scope : SCOPES.x,
        externalId: String(data?.id ?? ""),
        displayName: String(data?.name ?? "X account"),
        username: typeof data?.username === "string" ? data.username : undefined,
        meta: { user_id: String(data?.id ?? "") },
      };
    }

    case "linkedin": {
      const { body } = await fetchJson(
        "https://www.linkedin.com/oauth/v2/accessToken",
        form({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          client_id: env("LINKEDIN_CLIENT_ID"),
          client_secret: env("LINKEDIN_CLIENT_SECRET"),
        })
      );
      const accessToken = String(body?.access_token ?? "");
      if (!accessToken)
        throw new ProviderError("provider_error", "LinkedIn did not return an access token.");
      let displayName = "LinkedIn Page";
      let personSub = "";
      try {
        const info = await fetchJson("https://api.linkedin.com/v2/userinfo", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        personSub = String(info.body?.sub ?? "");
        if (typeof info.body?.name === "string")
          displayName = `LinkedIn Page (via ${info.body.name})`;
      } catch {
        /* cosmetic only */
      }
      const orgId = env("LINKEDIN_ORGANIZATION_ID");
      return {
        accessToken,
        // Refresh tokens are only issued to approved LinkedIn partners.
        refreshToken: typeof body?.refresh_token === "string" ? body.refresh_token : undefined,
        expiresAt: expiresAtFrom(body?.expires_in),
        scopes: typeof body?.scope === "string" ? body.scope : SCOPES.linkedin,
        externalId: `urn:li:organization:${orgId}`,
        displayName,
        meta: { organization_id: orgId, person_sub: personSub },
      };
    }
  }
}

// ---------- token refresh ----------

/** Platforms with a refresh-token grant. Meta Page tokens are long-lived
 *  and refreshed by reconnecting; LinkedIn only for approved partners. */
export function supportsRefresh(platform: PlatformId): boolean {
  return platform === "tiktok" || platform === "youtube" || platform === "x" || platform === "linkedin";
}

export async function refreshAccessToken(
  platform: PlatformId,
  refreshToken: string
): Promise<{ accessToken: string; refreshToken?: string; expiresAt?: string }> {
  if (!refreshToken)
    throw new ProviderError("not_connected", "No refresh token stored; reconnect the account.");
  switch (platform) {
    case "tiktok": {
      const { body } = await fetchJson(
        "https://open.tiktokapis.com/v2/oauth/token/",
        form({
          client_key: env("TIKTOK_CLIENT_KEY"),
          client_secret: env("TIKTOK_CLIENT_SECRET"),
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        })
      );
      if (!body?.access_token)
        throw new ProviderError("provider_error", "TikTok token refresh failed; reconnect the account.");
      return {
        accessToken: String(body.access_token),
        refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : refreshToken,
        expiresAt: expiresAtFrom(body.expires_in),
      };
    }
    case "youtube": {
      const { body } = await fetchJson(
        "https://oauth2.googleapis.com/token",
        form({
          client_id: env("YOUTUBE_CLIENT_ID"),
          client_secret: env("YOUTUBE_CLIENT_SECRET"),
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        })
      );
      if (!body?.access_token)
        throw new ProviderError("provider_error", "Google token refresh failed; reconnect the account.");
      return {
        accessToken: String(body.access_token),
        refreshToken,
        expiresAt: expiresAtFrom(body.expires_in),
      };
    }
    case "x": {
      const basic = Buffer.from(`${env("X_CLIENT_ID")}:${env("X_CLIENT_SECRET")}`).toString("base64");
      const { body } = await fetchJson("https://api.x.com/2/oauth2/token", {
        ...form({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          client_id: env("X_CLIENT_ID"),
        }),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${basic}`,
        },
      });
      if (!body?.access_token)
        throw new ProviderError("provider_error", "X token refresh failed; reconnect the account.");
      return {
        accessToken: String(body.access_token),
        // X rotates refresh tokens; the new one must replace the old.
        refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : refreshToken,
        expiresAt: expiresAtFrom(body.expires_in),
      };
    }
    case "linkedin": {
      const { body } = await fetchJson(
        "https://www.linkedin.com/oauth/v2/accessToken",
        form({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          client_id: env("LINKEDIN_CLIENT_ID"),
          client_secret: env("LINKEDIN_CLIENT_SECRET"),
        })
      );
      if (!body?.access_token)
        throw new ProviderError("provider_error", "LinkedIn token refresh failed; reconnect the account.");
      return {
        accessToken: String(body.access_token),
        refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : refreshToken,
        expiresAt: expiresAtFrom(body.expires_in),
      };
    }
    default:
      throw new ProviderError(
        "unsupported",
        `${PLATFORMS[platform].label} tokens are refreshed by reconnecting the account.`
      );
  }
}

// ---------- revoke (best-effort; local deletion always happens) ----------

export async function revokeToken(
  platform: PlatformId,
  account: AccountTokens
): Promise<{ revoked: boolean; note: string }> {
  try {
    switch (platform) {
      case "facebook":
      case "instagram": {
        const userId = account.meta.user_id;
        if (!userId) return { revoked: false, note: "Local token deleted; remove the app in Meta settings to fully revoke." };
        await fetchJson(
          `${graphBase()}/${encodeURIComponent(userId)}/permissions?access_token=${encodeURIComponent(account.accessToken)}`,
          { method: "DELETE" }
        );
        return { revoked: true, note: "App permissions revoked at Meta." };
      }
      case "tiktok":
        await fetchJson(
          "https://open.tiktokapis.com/v2/oauth/revoke/",
          form({
            client_key: env("TIKTOK_CLIENT_KEY"),
            client_secret: env("TIKTOK_CLIENT_SECRET"),
            access_token: account.accessToken,
          })
        );
        return { revoked: true, note: "Token revoked at TikTok." };
      case "youtube":
        await fetchJson(
          "https://oauth2.googleapis.com/revoke",
          form({ token: account.accessToken })
        );
        return { revoked: true, note: "Token revoked at Google." };
      case "x": {
        const basic = Buffer.from(`${env("X_CLIENT_ID")}:${env("X_CLIENT_SECRET")}`).toString("base64");
        await fetchJson("https://api.x.com/2/oauth2/revoke", {
          ...form({ token: account.accessToken, client_id: env("X_CLIENT_ID") }),
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: `Basic ${basic}`,
          },
        });
        return { revoked: true, note: "Token revoked at X." };
      }
      case "linkedin":
        return {
          revoked: false,
          note: "Local token deleted. LinkedIn has no token-revoke endpoint for this flow; remove the app under LinkedIn Settings → Data privacy → Permitted services.",
        };
      case "whatsapp":
        return { revoked: false, note: "Nothing to revoke: WhatsApp was never connected." };
    }
  } catch {
    return {
      revoked: false,
      note: "Local token deleted; provider-side revoke failed — remove the app in the platform's settings.",
    };
  }
}

// ---------- publishing ----------

type PostContent = Pick<SocialPost, "text" | "title" | "link" | "media">;

async function publishFacebook(account: AccountTokens, post: PostContent): Promise<PublishOutcome> {
  const pageId = account.meta.page_id || account.externalId;
  const token = account.accessToken;
  const caption = post.text.trim();
  const image = post.media.find((m) => m.type === "image");
  const video = post.media.find((m) => m.type === "video");

  if (video) {
    const { body } = await fetchJson(`${graphBase()}/${encodeURIComponent(pageId)}/videos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        file_url: video.url,
        description: caption,
        title: post.title?.trim() || undefined,
        access_token: token,
      }),
    }, 60_000);
    const id = String(body?.id ?? "");
    return { ok: true, externalPostId: id, url: id ? `https://www.facebook.com/${id}` : undefined };
  }
  if (image) {
    const { body } = await fetchJson(`${graphBase()}/${encodeURIComponent(pageId)}/photos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: image.url, caption, access_token: token }),
    }, 60_000);
    const id = String(body?.post_id ?? body?.id ?? "");
    return { ok: true, externalPostId: id, url: id ? `https://www.facebook.com/${id}` : undefined };
  }
  const { body } = await fetchJson(`${graphBase()}/${encodeURIComponent(pageId)}/feed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: caption,
      link: post.link?.trim() || undefined,
      access_token: token,
    }),
  });
  const id = String(body?.id ?? "");
  return { ok: true, externalPostId: id, url: id ? `https://www.facebook.com/${id}` : undefined };
}

async function publishInstagram(account: AccountTokens, post: PostContent): Promise<PublishOutcome> {
  const igId = account.meta.ig_user_id || account.externalId;
  const token = account.accessToken;
  const caption = captionForPlatform("instagram", post);
  const image = post.media.find((m) => m.type === "image");
  const video = post.media.find((m) => m.type === "video");
  if (!image && !video)
    return { ok: false, errorCode: "unsupported", error: "Instagram requires a photo or video." };

  const containerBody: Record<string, unknown> = video
    ? {
        media_type: "REELS",
        video_url: video.url,
        caption,
        share_to_feed: true,
        access_token: token,
      }
    : { image_url: image!.url, caption, access_token: token };
  const created = await fetchJson(`${graphBase()}/${encodeURIComponent(igId)}/media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(containerBody),
  }, 60_000);
  const containerId = String(created.body?.id ?? "");
  if (!containerId)
    return { ok: false, errorCode: "provider_error", error: "Instagram did not create a media container." };

  // Containers process asynchronously; publishing before FINISHED fails.
  const attempts = video ? 24 : 12;
  for (let i = 0; i < attempts; i++) {
    const status = await fetchJson(
      `${graphBase()}/${encodeURIComponent(containerId)}?fields=status_code&access_token=${encodeURIComponent(token)}`
    );
    const code = String(status.body?.status_code ?? "");
    if (code === "FINISHED") break;
    if (code === "ERROR" || code === "EXPIRED")
      return {
        ok: false,
        errorCode: "provider_error",
        error: `Instagram media processing ${code.toLowerCase()} (check the media URL is public and the format is supported).`,
      };
    if (i === attempts - 1)
      return {
        ok: false,
        errorCode: "provider_error",
        error: "Instagram media is still processing; retry publishing in a few minutes.",
      };
    await sleep(5_000);
  }

  const published = await fetchJson(
    `${graphBase()}/${encodeURIComponent(igId)}/media_publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creation_id: containerId, access_token: token }),
    },
    60_000
  );
  const id = String(published.body?.id ?? "");
  let url: string | undefined;
  if (id) {
    try {
      const media = await fetchJson(
        `${graphBase()}/${encodeURIComponent(id)}?fields=permalink&access_token=${encodeURIComponent(token)}`
      );
      url = typeof media.body?.permalink === "string" ? media.body.permalink : undefined;
    } catch {
      /* permalink is cosmetic */
    }
  }
  return { ok: true, externalPostId: id, url };
}

/** Fail-closed TikTok privacy: when creator-info answered, the configured
 *  level must be among the offered options, otherwise refuse to post
 *  rather than substitute options[0] (which may be public). A null options
 *  list means creator-info was unreachable; the configured level is sent
 *  unchanged (TikTok validates it) and is never widened here. */
export function assertTikTokPrivacyAllowed(
  configured: string,
  options: string[] | null
): void {
  if (options !== null && !options.includes(configured))
    throw new ProviderError(
      "provider_error",
      `TikTok does not offer the configured privacy level ${configured} for this account (offered: ${options.join(", ") || "none"}). Refusing to post at a different privacy level — check TIKTOK_PRIVACY_LEVEL and the app's TikTok audit status.`
    );
}

async function publishTikTok(account: AccountTokens, post: PostContent): Promise<PublishOutcome> {
  const caption = captionForPlatform("tiktok", post).slice(0, 2_200);
  const headers = {
    Authorization: `Bearer ${account.accessToken}`,
    "Content-Type": "application/json; charset=UTF-8",
  };
  // TikTok requires querying creator info; privacy must be one of the
  // options it returns. Unaudited apps only get SELF_ONLY. Fail closed:
  // never substitute another (possibly more public) level — if the
  // configured level is not offered, do not post at all.
  const privacy = env("TIKTOK_PRIVACY_LEVEL") || "SELF_ONLY";
  let options: string[] | null = null;
  try {
    const info = await fetchJson(
      "https://open.tiktokapis.com/v2/post/publish/creator_info/query/",
      { method: "POST", headers, body: JSON.stringify({}) }
    );
    const raw = (info.body?.data as Record<string, unknown> | undefined)
      ?.privacy_level_options;
    options = Array.isArray(raw)
      ? raw.filter((o): o is string => typeof o === "string")
      : [];
  } catch {
    /* Creator-info unreachable: send the configured level unchanged and
       let TikTok reject it if invalid — never widen it ourselves. */
  }
  assertTikTokPrivacyAllowed(privacy, options);

  const video = post.media.find((m) => m.type === "video");
  const images = post.media.filter((m) => m.type === "image");
  let body: Record<string, unknown> | null;
  if (video) {
    ({ body } = await fetchJson("https://open.tiktokapis.com/v2/post/publish/video/init/", {
      method: "POST",
      headers,
      body: JSON.stringify({
        post_info: {
          title: caption,
          privacy_level: privacy,
          disable_duet: false,
          disable_stitch: false,
          disable_comment: false,
          video_cover_timestamp_ms: 1000,
        },
        source_info: { source: "PULL_FROM_URL", video_url: video.url },
      }),
    }, 60_000));
  } else if (images.length > 0) {
    ({ body } = await fetchJson("https://open.tiktokapis.com/v2/post/publish/content/init/", {
      method: "POST",
      headers,
      body: JSON.stringify({
        post_info: {
          title: (post.title?.trim() || caption.split("\n")[0] || "School update").slice(0, 90),
          description: caption,
          privacy_level: privacy,
          disable_comment: false,
          auto_add_music: false,
        },
        source_info: {
          source: "PULL_FROM_URL",
          photo_cover_index: 0,
          photo_images: images.map((m) => m.url),
        },
        post_mode: "DIRECT_POST",
        media_type: "PHOTO",
      }),
    }, 60_000));
  } else {
    return { ok: false, errorCode: "unsupported", error: "TikTok requires a video or photo." };
  }

  const data = body?.data as Record<string, unknown> | undefined;
  const err = body?.error as Record<string, unknown> | undefined;
  if (err && err.code !== "ok") {
    return {
      ok: false,
      errorCode: "provider_error",
      error: providerErrorMessage(body, 200),
    };
  }
  return {
    ok: true,
    externalPostId: typeof data?.publish_id === "string" ? data.publish_id : undefined,
    note:
      privacy === "SELF_ONLY"
        ? "Posted privately (SELF_ONLY). TikTok keeps unaudited apps' posts private until the app passes TikTok's audit — see SOCIAL.md."
        : "TikTok accepted the post; it processes asynchronously in the TikTok app.",
  };
}

async function publishYouTube(account: AccountTokens, post: PostContent): Promise<PublishOutcome> {
  const video = post.media.find((m) => m.type === "video");
  if (!video) return { ok: false, errorCode: "unsupported", error: "YouTube requires a video." };
  const { bytes, contentType } = await fetchMediaBytes(video.url);
  const title = (post.title?.trim() || post.text.trim().split("\n")[0] || "School update").slice(0, 100);
  const privacy = env("YOUTUBE_PRIVACY_STATUS") || "private";
  const metadata = {
    snippet: {
      title,
      description: captionForPlatform("youtube", post).slice(0, 5_000),
      categoryId: "27", // Education
    },
    status: { privacyStatus: privacy, selfDeclaredMadeForKids: false },
  };

  // Resumable upload: initiate, then PUT the bytes to the session URL.
  const init = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${account.accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(bytes.length),
        "X-Upload-Content-Type": contentType,
      },
      body: JSON.stringify(metadata),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    }
  ).catch(() => null);
  if (!init?.ok) {
    const body = (await init?.json().catch(() => null)) as Record<string, unknown> | null;
    return {
      ok: false,
      errorCode: "provider_error",
      error: providerErrorMessage(body, init?.status ?? 0),
    };
  }
  const sessionUrl = init.headers.get("location");
  if (!sessionUrl)
    return { ok: false, errorCode: "provider_error", error: "YouTube did not return an upload session." };

  const upload = await fetch(sessionUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType, "Content-Length": String(bytes.length) },
    body: new Uint8Array(bytes),
    signal: AbortSignal.timeout(300_000),
    cache: "no-store",
  }).catch(() => null);
  const body = (await upload?.json().catch(() => null)) as Record<string, unknown> | null;
  if (!upload?.ok || !body?.id) {
    return {
      ok: false,
      errorCode: "provider_error",
      error: providerErrorMessage(body, upload?.status ?? 0),
    };
  }
  const id = String(body.id);
  return {
    ok: true,
    externalPostId: id,
    url: `https://www.youtube.com/watch?v=${id}`,
    note:
      privacy === "private"
        ? "Uploaded as private. Set YOUTUBE_PRIVACY_STATUS=public only after Google's API audit, otherwise uploads stay locked private — see SOCIAL.md."
        : undefined,
  };
}

async function xUploadMedia(
  account: AccountTokens,
  media: { type: "image" | "video"; url: string; alt_text?: string }
): Promise<string> {
  const { bytes, contentType } = await fetchMediaBytes(media.url);
  const headers = { Authorization: `Bearer ${account.accessToken}` };
  const endpoint = "https://api.x.com/2/media/upload";

  if (media.type === "image") {
    const formData = new FormData();
    formData.append("media", new Blob([new Uint8Array(bytes)], { type: contentType }), "image");
    formData.append("media_category", "tweet_image");
    const { body } = await fetchJson(endpoint, { method: "POST", headers, body: formData }, 60_000);
    const id = String((body?.data as Record<string, unknown> | undefined)?.id ?? body?.media_id_string ?? "");
    if (!id) throw new ProviderError("provider_error", "X media upload did not return a media id.");
    if (media.alt_text) {
      await fetchJson("https://api.x.com/2/media/metadata", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ id, alt_text: { text: media.alt_text.slice(0, 1_000) } }),
      }).catch(() => null);
    }
    return id;
  }

  // Video: chunked INIT / APPEND / FINALIZE, then poll STATUS.
  const initForm = new FormData();
  initForm.append("command", "INIT");
  initForm.append("total_bytes", String(bytes.length));
  initForm.append("media_type", contentType.startsWith("video/") ? contentType : "video/mp4");
  initForm.append("media_category", "tweet_video");
  const init = await fetchJson(endpoint, { method: "POST", headers, body: initForm }, 60_000);
  const mediaId = String(
    (init.body?.data as Record<string, unknown> | undefined)?.id ?? init.body?.media_id_string ?? ""
  );
  if (!mediaId) throw new ProviderError("provider_error", "X video upload INIT failed.");

  const SEGMENT = 4 * 1024 * 1024;
  for (let offset = 0, segment = 0; offset < bytes.length; offset += SEGMENT, segment++) {
    const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + SEGMENT));
    const appendForm = new FormData();
    appendForm.append("command", "APPEND");
    appendForm.append("media_id", mediaId);
    appendForm.append("segment_index", String(segment));
    appendForm.append("media", new Blob([new Uint8Array(chunk)]), "chunk");
    await fetchJson(endpoint, { method: "POST", headers, body: appendForm }, 120_000);
  }
  const finalizeForm = new FormData();
  finalizeForm.append("command", "FINALIZE");
  finalizeForm.append("media_id", mediaId);
  const fin = await fetchJson(endpoint, { method: "POST", headers, body: finalizeForm }, 60_000);

  let processing = (fin.body?.data as Record<string, unknown> | undefined)
    ?.processing_info as Record<string, unknown> | undefined;
  for (let i = 0; i < 30 && processing && processing.state !== "succeeded"; i++) {
    if (processing.state === "failed")
      throw new ProviderError("provider_error", "X failed to process the video.");
    await sleep(Math.min(10, Number(processing.check_after_secs ?? 2)) * 1000);
    const status = await fetchJson(
      `${endpoint}?command=STATUS&media_id=${encodeURIComponent(mediaId)}`,
      { headers }
    );
    processing = (status.body?.data as Record<string, unknown> | undefined)
      ?.processing_info as Record<string, unknown> | undefined;
  }
  return mediaId;
}

async function publishX(account: AccountTokens, post: PostContent): Promise<PublishOutcome> {
  let text = post.text.trim();
  const link = post.link?.trim();
  if (link && !text.includes(link)) text = text ? `${text}\n${link}` : link;

  const mediaIds: string[] = [];
  for (const m of post.media.slice(0, 4)) {
    mediaIds.push(await xUploadMedia(account, m));
  }
  const { body } = await fetchJson("https://api.x.com/2/tweets", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${account.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text,
      ...(mediaIds.length ? { media: { media_ids: mediaIds } } : {}),
    }),
  });
  const data = body?.data as Record<string, unknown> | undefined;
  const id = String(data?.id ?? "");
  return {
    ok: true,
    externalPostId: id,
    url: id ? `https://x.com/i/status/${id}` : undefined,
  };
}

function linkedinHeaders(account: AccountTokens) {
  return {
    Authorization: `Bearer ${account.accessToken}`,
    "Content-Type": "application/json",
    "LinkedIn-Version": env("LINKEDIN_API_VERSION") || "202411",
    "X-Restli-Protocol-Version": "2.0.0",
  };
}

async function linkedinUploadImage(
  account: AccountTokens,
  owner: string,
  url: string
): Promise<string> {
  const { body } = await fetchJson("https://api.linkedin.com/rest/images?action=initializeUpload", {
    method: "POST",
    headers: linkedinHeaders(account),
    body: JSON.stringify({ initializeUploadRequest: { owner } }),
  });
  const value = body?.value as Record<string, unknown> | undefined;
  const uploadUrl = String(value?.uploadUrl ?? "");
  const imageUrn = String(value?.image ?? "");
  if (!uploadUrl || !imageUrn)
    throw new ProviderError("provider_error", "LinkedIn image upload could not be initialised.");
  const { bytes, contentType } = await fetchMediaBytes(url);
  const put = await fetch(uploadUrl, {
    method: "PUT",
    headers: { Authorization: `Bearer ${account.accessToken}`, "Content-Type": contentType },
    body: new Uint8Array(bytes),
    signal: AbortSignal.timeout(120_000),
    cache: "no-store",
  }).catch(() => null);
  if (!put?.ok) throw new ProviderError("provider_error", "LinkedIn image upload failed.");
  return imageUrn;
}

async function linkedinUploadVideo(
  account: AccountTokens,
  owner: string,
  url: string
): Promise<string> {
  const { bytes, contentType } = await fetchMediaBytes(url);
  const { body } = await fetchJson("https://api.linkedin.com/rest/videos?action=initializeUpload", {
    method: "POST",
    headers: linkedinHeaders(account),
    body: JSON.stringify({
      initializeUploadRequest: {
        owner,
        fileSizeBytes: bytes.length,
        uploadCaptions: false,
        uploadThumbnail: false,
      },
    }),
  });
  const value = body?.value as Record<string, unknown> | undefined;
  const videoUrn = String(value?.video ?? "");
  const uploadToken = String(value?.uploadToken ?? "");
  const instructions =
    (value?.uploadInstructions as Array<Record<string, unknown>> | undefined) ?? [];
  if (!videoUrn || instructions.length === 0)
    throw new ProviderError("provider_error", "LinkedIn video upload could not be initialised.");

  const etags: string[] = [];
  for (const ins of instructions) {
    const first = Number(ins.firstByte ?? 0);
    const last = Number(ins.lastByte ?? bytes.length - 1);
    const put = await fetch(String(ins.uploadUrl), {
      method: "PUT",
      headers: { Authorization: `Bearer ${account.accessToken}`, "Content-Type": contentType },
      body: new Uint8Array(bytes.subarray(first, last + 1)),
      signal: AbortSignal.timeout(180_000),
      cache: "no-store",
    }).catch(() => null);
    if (!put?.ok) throw new ProviderError("provider_error", "LinkedIn video part upload failed.");
    etags.push(put.headers.get("etag") ?? "");
  }
  await fetchJson("https://api.linkedin.com/rest/videos?action=finalizeUpload", {
    method: "POST",
    headers: linkedinHeaders(account),
    body: JSON.stringify({
      finalizeUploadRequest: { video: videoUrn, uploadToken, uploadedPartIds: etags },
    }),
  });
  return videoUrn;
}

async function publishLinkedIn(account: AccountTokens, post: PostContent): Promise<PublishOutcome> {
  const orgId = account.meta.organization_id || env("LINKEDIN_ORGANIZATION_ID");
  if (!orgId)
    return {
      ok: false,
      errorCode: "not_configured",
      error: "LINKEDIN_ORGANIZATION_ID is not set; see SOCIAL.md.",
    };
  const author = `urn:li:organization:${orgId}`;
  const image = post.media.find((m) => m.type === "image");
  const video = post.media.find((m) => m.type === "video");
  const link = post.link?.trim();

  let content: Record<string, unknown> | undefined;
  let commentary = post.text.trim();
  if (video) {
    content = { media: { id: await linkedinUploadVideo(account, author, video.url), title: post.title?.trim() || undefined } };
  } else if (image) {
    content = { media: { id: await linkedinUploadImage(account, author, image.url), altText: image.alt_text || undefined } };
  } else if (link) {
    content = { article: { source: link, title: post.title?.trim() || undefined } };
  }
  if (content && link && !commentary.includes(link))
    commentary = commentary ? `${commentary}\n${link}` : link;

  const { body, headers } = await fetchJson("https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers: linkedinHeaders(account),
    body: JSON.stringify({
      author,
      commentary,
      visibility: "PUBLIC",
      distribution: {
        feedDistribution: "MAIN_FEED",
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      ...(content ? { content } : {}),
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
  }, 60_000);
  const id = headers.get("x-restli-id") || String(body?.id ?? "");
  return {
    ok: true,
    externalPostId: id,
    url: id ? `https://www.linkedin.com/feed/update/${encodeURIComponent(id)}` : undefined,
  };
}

/** Publish one post to one platform. Never throws for expected failures;
 *  returns a structured outcome the caller records on the post. */
export async function publishToPlatform(
  platform: PlatformId,
  account: AccountTokens | null,
  post: PostContent
): Promise<PublishOutcome> {
  if (platform === "whatsapp") {
    return {
      ok: false,
      errorCode: "unsupported",
      error:
        "WhatsApp has no Channel publishing API. Copy/share the post manually into the Channel or group.",
    };
  }
  if (!account?.accessToken) {
    return {
      ok: false,
      errorCode: "not_connected",
      error: `${PLATFORMS[platform].label} is not connected. An admin must connect it first.`,
    };
  }
  try {
    let outcome: PublishOutcome;
    switch (platform) {
      case "facebook":
        outcome = await publishFacebook(account, post);
        break;
      case "instagram":
        outcome = await publishInstagram(account, post);
        break;
      case "tiktok":
        outcome = await publishTikTok(account, post);
        break;
      case "youtube":
        outcome = await publishYouTube(account, post);
        break;
      case "x":
        outcome = await publishX(account, post);
        break;
      case "linkedin":
        outcome = await publishLinkedIn(account, post);
        break;
    }
    // A provider "success" without an external post id is unverifiable:
    // report it as failed/unknown, never as published. The post may still
    // exist on the platform, so warn before a retry duplicates it.
    if (outcome.ok && !outcome.externalPostId?.trim()) {
      return {
        ok: false,
        errorCode: "provider_error",
        error: `${PLATFORMS[platform].label} reported success but returned no post id, so the post could not be verified. Check the account before retrying — retrying may duplicate it.`,
      };
    }
    return outcome;
  } catch (e) {
    if (e instanceof ProviderError)
      return { ok: false, errorCode: e.code, error: e.message };
    return { ok: false, errorCode: "provider_error", error: "Publishing failed unexpectedly." };
  }
}

// ---------- analytics (only where implemented; honest otherwise) ----------

function lastInsightValue(body: Record<string, unknown> | null, metric: string): number | undefined {
  const data = (body?.data as Array<Record<string, unknown>> | undefined) ?? [];
  const row = data.find((d) => d.name === metric);
  const values = (row?.values as Array<Record<string, unknown>> | undefined) ?? [];
  const v = values[values.length - 1]?.value;
  return typeof v === "number" ? v : undefined;
}

export async function fetchAnalytics(
  platform: PlatformId,
  account: AccountTokens | null
): Promise<SocialAnalytics> {
  if (!PLATFORMS[platform].capabilities.analytics) {
    return emptyAnalytics(
      platform,
      "unsupported",
      platform === "whatsapp"
        ? "WhatsApp Channels expose no analytics API to this module."
        : `Analytics for ${PLATFORMS[platform].label} are not implemented (extra API permissions/scopes); check the platform's own dashboard.`
    );
  }
  if (!account?.accessToken) return emptyAnalytics(platform, "not_connected");
  const token = encodeURIComponent(account.accessToken);
  try {
    if (platform === "facebook") {
      const pageId = account.meta.page_id || account.externalId;
      const page = await fetchJson(
        `${graphBase()}/${encodeURIComponent(pageId)}?fields=fan_count,followers_count&access_token=${token}`
      );
      let impressions: number | undefined;
      let engagements: number | undefined;
      try {
        const insights = await fetchJson(
          `${graphBase()}/${encodeURIComponent(pageId)}/insights?metric=page_impressions_unique,page_post_engagements&period=day&access_token=${token}`
        );
        impressions = lastInsightValue(insights.body, "page_impressions_unique");
        engagements = lastInsightValue(insights.body, "page_post_engagements");
      } catch {
        /* Page insights need pages_read_engagement + a Page with enough
           activity; follower count alone is still real data. */
      }
      return {
        platform,
        status: "ok",
        fetched_at: new Date().toISOString(),
        metrics: {
          followers:
            typeof page.body?.followers_count === "number"
              ? page.body.followers_count
              : typeof page.body?.fan_count === "number"
                ? page.body.fan_count
                : undefined,
          impressions,
          engagements,
        },
      };
    }
    // instagram
    const igId = account.meta.ig_user_id || account.externalId;
    const profile = await fetchJson(
      `${graphBase()}/${encodeURIComponent(igId)}?fields=followers_count,media_count&access_token=${token}`
    );
    let reach: number | undefined;
    try {
      const insights = await fetchJson(
        `${graphBase()}/${encodeURIComponent(igId)}/insights?metric=reach&period=day&access_token=${token}`
      );
      reach = lastInsightValue(insights.body, "reach");
    } catch {
      /* insights need instagram_manage_insights; profile counts still real */
    }
    return {
      platform,
      status: "ok",
      fetched_at: new Date().toISOString(),
      metrics: {
        followers:
          typeof profile.body?.followers_count === "number"
            ? profile.body.followers_count
            : undefined,
        posts:
          typeof profile.body?.media_count === "number" ? profile.body.media_count : undefined,
        reach,
      },
    };
  } catch (e) {
    return emptyAnalytics(
      platform,
      "error",
      e instanceof ProviderError ? e.message : "Analytics fetch failed."
    );
  }
}
