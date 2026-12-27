/**
 * Security helpers: in-memory rate limiting, CSV formula-injection escaping,
 * upload-target validation, and (legacy) double-submit CSRF tokens.
 *
 * Notes:
 * - Rate limiting is in-memory (per server instance). For multi-instance
 *   production deployments, back this with Redis or a shared store.
 * - API routes that require an `Authorization: Bearer <Firebase ID token>`
 *   header do not need CSRF tokens: browsers never attach that header
 *   cross-site automatically. The CSRF helpers remain for any future
 *   cookie-authenticated endpoint; if used, the cookie must NOT be httpOnly
 *   (the client has to read it to echo it back in a header).
 */

// In-memory rate limiter: key -> { count, resetAt }
const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX = 30; // max requests per window per key
/** Hard bound on tracked keys (F-faab019e95): attacker-chosen keys
 *  (spoofed forwarding headers) cannot grow the map without limit. */
export const RATE_LIMIT_MAX_KEYS = 10_000;
const RATE_LIMIT_PRUNE_INTERVAL_MS = 10_000;
let rateLimitLastPrune = 0;

/** Current number of tracked rate-limit keys (tests / diagnostics). */
export function rateLimitStoreSize(): number {
  return rateLimitStore.size;
}

/** Drop expired entries, at most once per interval — never a full-map
 *  scan on every call. Eviction of the oldest entry when full is O(1)
 *  via Map insertion order (entries are re-inserted on use: LRU). */
function pruneRateLimitStore(now: number) {
  if (now - rateLimitLastPrune < RATE_LIMIT_PRUNE_INTERVAL_MS) return;
  rateLimitLastPrune = now;
  for (const [k, v] of rateLimitStore) {
    if (now > v.resetAt) rateLimitStore.delete(k);
  }
}

/**
 * Check and increment a rate-limit counter. Returns { allowed, remaining }.
 * Throws nothing; callers act on `allowed`.
 */
export function rateLimit(
  key: string,
  max: number = RATE_LIMIT_MAX,
  windowMs: number = RATE_LIMIT_WINDOW_MS
): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const boundedKey = String(key).slice(0, 256);
  const limit = Math.max(1, Math.floor(max) || RATE_LIMIT_MAX);
  pruneRateLimitStore(now);
  const entry = rateLimitStore.get(boundedKey);
  if (entry && now <= entry.resetAt) {
    // Refresh LRU position so active keys survive eviction longest.
    rateLimitStore.delete(boundedKey);
    rateLimitStore.set(boundedKey, entry);
    if (entry.count >= limit) return { allowed: false, remaining: 0 };
    entry.count += 1;
    return { allowed: true, remaining: limit - entry.count };
  }
  if (entry) rateLimitStore.delete(boundedKey); // expired
  // Make room before inserting a new key: evict oldest (least recently
  // used) entries. An evicted key's counter resets — the bounded-memory
  // trade-off; the alternative is unbounded growth + O(n) scans.
  while (rateLimitStore.size >= RATE_LIMIT_MAX_KEYS) {
    const oldest = rateLimitStore.keys().next().value;
    if (oldest === undefined) break;
    rateLimitStore.delete(oldest);
  }
  rateLimitStore.set(boundedKey, { count: 1, resetAt: now + Math.max(1, windowMs) });
  return { allowed: true, remaining: limit - 1 };
}

/** Constant-time string comparison (length difference still leaks length). */
export function constantTimeEqual(a: string, b: string): boolean {
  // No length early-exit: loop over the longer input so timing does not
  // reveal the expected secret's length (cron-secret guessing).
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** CSRF token length. */
export const CSRF_TOKEN_LENGTH = 32;

/** Generate a random CSRF token. */
export function generateCsrfToken(): string {
  const arr = new Uint8Array(CSRF_TOKEN_LENGTH);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Validate a double-submit CSRF token.
 * `token` = value from the X-CSRF-Token header
 * `cookieToken` = value from the csrf_token cookie (must be readable by JS)
 */
export function validateCsrfToken(token: string | null, cookieToken: string | null): boolean {
  if (!token || !cookieToken) return false;
  return constantTimeEqual(token, cookieToken);
}

/**
 * Escape one CSV cell against spreadsheet formula injection + RFC 4180
 * quoting. Student/staff names and remarks are attacker-controlled text;
 * a cell starting with =, +, -, @ (optionally after whitespace) would be
 * executed as a formula when the export is opened in Excel/Sheets, so it
 * is neutralised with a leading apostrophe. Plain numbers (incl. negative)
 * are left alone so numeric columns stay numeric.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  const isPlainNumber = /^-?\d+(\.\d+)?$/.test(s.trim());
  if (!isPlainNumber && /^\s*[=+\-@\t\r|%]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    s = `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Escape and join one CSV row. */
export function csvRow(values: readonly unknown[]): string {
  return values.map(escapeCsvCell).join(",");
}

/**
 * Cloudinary upload folders the sign route may sign. Exact matches only —
 * no subfolders, no traversal. The `photos/…` and `settings/logo` entries
 * are the legacy folder names current callers pass; new code should use
 * `students`, `staff`, or `school`.
 */
export const ALLOWED_UPLOAD_FOLDERS = [
  "students",
  "staff",
  "school",
  "photos/students",
  "photos/staff",
  "settings/logo",
] as const;

export function isAllowedUploadFolder(folder: unknown): folder is string {
  return (
    typeof folder === "string" &&
    (ALLOWED_UPLOAD_FOLDERS as readonly string[]).includes(folder)
  );
}

export type UploadFolderPolicy = {
  /** Provisioned roles allowed to obtain a signature for this folder. */
  roles: readonly string[];
  /** Cloudinary `allowed_formats` value signed into every upload. */
  allowedFormats: string;
  /**
   * Cloudinary delivery type signed into every upload. Identity documents
   * (`students`) are `authenticated`: the stored URL alone is not enough to
   * view them, a signed delivery URL must be minted server-side for a
   * signed-in staff member. Everything else stays public `upload` (photos
   * and the logo are rendered by URL, social media must be fetchable by
   * the platforms).
   */
  deliveryType: "upload" | "authenticated";
};

const IMAGE_FORMATS = "jpg,jpeg,png,webp,gif,heic,heif";

/**
 * Per-folder upload policy (F-8cce8fd517 / X-462fdb4fb2 / X-fe0d2e9641).
 * The sign route authorises the caller's role against `roles` and signs
 * `allowed_formats`, `overwrite=false` and `type` so the client cannot
 * widen them. `settings/logo` is Admin-only (only the Admin settings flow
 * uploads a logo); identity documents are authenticated-delivery.
 */
export const UPLOAD_FOLDER_POLICIES: Record<string, UploadFolderPolicy> = {
  students: {
    roles: ["Admin", "Teacher"],
    allowedFormats: `${IMAGE_FORMATS},pdf`,
    deliveryType: "authenticated",
  },
  staff: { roles: ["Admin", "Teacher"], allowedFormats: IMAGE_FORMATS, deliveryType: "upload" },
  school: {
    roles: ["Admin", "Teacher"],
    allowedFormats: `${IMAGE_FORMATS},mp4,mov,webm,m4v`,
    deliveryType: "upload",
  },
  "photos/students": { roles: ["Admin", "Teacher"], allowedFormats: IMAGE_FORMATS, deliveryType: "upload" },
  "photos/staff": { roles: ["Admin", "Teacher"], allowedFormats: IMAGE_FORMATS, deliveryType: "upload" },
  "settings/logo": { roles: ["Admin"], allowedFormats: IMAGE_FORMATS, deliveryType: "upload" },
};

export function uploadFolderPolicy(folder: unknown): UploadFolderPolicy | null {
  if (!isAllowedUploadFolder(folder)) return null;
  return UPLOAD_FOLDER_POLICIES[folder] ?? null;
}

export function canUploadToFolder(role: string | null | undefined, folder: unknown): boolean {
  const policy = uploadFolderPolicy(folder);
  return !!policy && !!role && policy.roles.includes(role);
}

/**
 * Parse a stored authenticated identity-document URL back to the
 * `students/<public_id>.<format>` path a signed delivery URL is minted
 * for. Returns null for anything else: legacy public (`/image/upload/`)
 * URLs, other folders, other clouds, already-signed URLs, traversal.
 * The caller (sign route) still checks the viewer's role before signing.
 */
export function parseAuthenticatedDocumentUrl(
  value: unknown,
  cloudName: string
): { path: string } | null {
  if (typeof value !== "string" || !cloudName) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") return null;
  const prefix = `/${cloudName}/image/authenticated/`;
  if (!url.pathname.startsWith(prefix)) return null;
  let rest = decodeURIComponent(url.pathname.slice(prefix.length));
  // Stored secure_urls may carry a version segment (v<digits>/); it is not
  // part of the signed string and the minted URL omits it.
  rest = rest.replace(/^v\d+\//, "");
  // Exactly students/<id>.<format> — or a bare <id>.<format> when the
  // Cloudinary account uses dynamic folders (public_id without the folder
  // prefix; only identity documents are authenticated, so a bare
  // authenticated asset is a document by construction). No signature
  // segment (s--…--), other folders or traversal.
  const match = /^(?:students\/)?([A-Za-z0-9][A-Za-z0-9_-]{0,99})\.([a-z0-9]+)$/.exec(rest);
  if (!match) return null;
  const formats = UPLOAD_FOLDER_POLICIES.students.allowedFormats.split(",");
  if (!formats.includes(match[2])) return null;
  return { path: rest };
}

/**
 * Parse one of OUR Cloudinary asset URLs (any allowlisted upload folder,
 * public or authenticated delivery) back to { publicId, type } for
 * server-side deletion. Returns null for other clouds/hosts, signed
 * delivery URLs, unknown folders, or traversal. Deletion itself is
 * Admin-only in the sign route; this parser only bounds what can be named.
 */
export function parseCloudinaryAssetUrl(
  value: unknown,
  cloudName: string
): { publicId: string; type: "upload" | "authenticated" } | null {
  if (typeof value !== "string" || !cloudName) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") return null;
  const match = new RegExp(
    `^/${cloudName}/image/(upload|authenticated)/(.+)$`
  ).exec(url.pathname);
  if (!match) return null;
  let rest = decodeURIComponent(match[2]).replace(/^v\d+\//, "");
  if (rest.startsWith("s--")) return null; // signed delivery URL, not stored form
  const ext = /\.([a-z0-9]+)$/.exec(rest);
  if (!ext) return null;
  rest = rest.slice(0, -ext[0].length);
  const segments = rest.split("/");
  const id = segments[segments.length - 1];
  const folder = segments.slice(0, -1).join("/");
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(id)) return null;
  if (folder && !(ALLOWED_UPLOAD_FOLDERS as readonly string[]).includes(folder))
    return null;
  return { publicId: rest, type: match[1] as "upload" | "authenticated" };
}

/**
 * Validate a client-supplied Cloudinary public_id: a single path segment of
 * word characters/dashes. Returns the value, or null if it must be rejected
 * (slashes, dots, traversal, empty, over-long). Prefer server-generated ids.
 */
/**
 * Only our Cloudinary assets may render as a clickable document link.
 * Anything else (javascript:, data:, external phishing URL stored by a
 * compromised/rogue staff account) renders as no link. Rules enforce the
 * same allowlist on write; this is the render-side backstop for legacy docs.
 */
export function safeCloudinaryUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "res.cloudinary.com"
      ? value
      : "";
  } catch {
    return "";
  }
}

export function sanitizeUploadPublicId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(value) ? value : null;
}

/**
 * Client IP for rate-limit keys, resistant to X-Forwarded-For spoofing.
 * On Vercel, `x-vercel-forwarded-for` / `x-real-ip` are set by the platform
 * from the connecting socket and cannot be forged by the client, whereas a
 * client-supplied `x-forwarded-for` may be preserved/prepended by proxies —
 * so the leftmost XFF entry (the old behaviour) let an attacker rotate a
 * fake IP per request and bypass per-IP limits. Fallback is the LAST XFF
 * entry (appended by the nearest trusted proxy). Authenticated routes also
 * rate-limit by uid, which spoofing cannot evade at all.
 */
export function clientIpFromHeaders(headers: {
  get(name: string): string | null;
}): string {
  const vercel = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercel) return vercel.slice(0, 64);
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1].slice(0, 64);
  }
  return "unknown";
}
