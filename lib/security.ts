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
  // Opportunistic prune so attacker-chosen keys cannot grow the map forever.
  if (rateLimitStore.size > 10000) {
    for (const [k, v] of rateLimitStore) {
      if (now > v.resetAt) rateLimitStore.delete(k);
    }
  }
  const entry = rateLimitStore.get(key);
  if (!entry || now > entry.resetAt) {
    rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: max - 1 };
  }
  if (entry.count >= max) {
    return { allowed: false, remaining: 0 };
  }
  entry.count += 1;
  return { allowed: true, remaining: max - entry.count };
}

/** Constant-time string comparison (length difference still leaks length). */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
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

/**
 * Validate a client-supplied Cloudinary public_id: a single path segment of
 * word characters/dashes. Returns the value, or null if it must be rejected
 * (slashes, dots, traversal, empty, over-long). Prefer server-generated ids.
 */
export function sanitizeUploadPublicId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(value) ? value : null;
}
