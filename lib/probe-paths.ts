/**
 * Bot-probe path detection for middleware (reel-1 hardening: .env / WordPress
 * / backdoor / .git / backup / credential scans).
 *
 * This app is Next.js on Vercel: none of these paths can ever be legitimate
 * routes or public assets, so middleware answers them with a bare 404 before
 * any page/API rendering. That is the SafeLine-WAF equivalent available on
 * Vercel (plus the optional Vercel Firewall, an owner dashboard step).
 *
 * Matching is done on a normalised form: repeatedly percent-decoded,
 * lower-cased, backslashes folded to slashes, per-segment `;params` and
 * trailing dots stripped — so case tricks, double encoding, trailing
 * dot/slash and `..;` style probes cannot slip past while the router sees
 * a different path than the blocker.
 */

const BLOCKED_SEGMENTS = new Set([
  // env / secrets / VCS / cloud + SSH credentials
  ".env",
  ".git",
  ".svn",
  ".hg",
  ".aws",
  ".ssh",
  ".gnupg",
  ".npmrc",
  ".dockercfg",
  ".ds_store",
  "id_rsa",
  "id_ed25519",
  "id_ecdsa",
  "credentials",
  ".credentials",
  // WordPress / CMS probes
  "wp-admin",
  "wp-login.php",
  "wp-content",
  "wp-includes",
  "wp-json",
  "xmlrpc.php",
  "wordpress",
  "phpmyadmin",
  "adminer",
  "cpanel",
  // backdoor / shell candidates
  "shell.php",
  "c99.php",
  "r57.php",
  "webshell",
  "backdoor",
  // debug / server-info endpoints
  "phpinfo.php",
  "phpinfo",
  "info.php",
  "server-status",
  "server-info",
  "actuator",
  "_debugbar",
  "telescope",
  "horizon",
  ".next", // build internals are served only via /_next/static|image
]);

const BLOCKED_EXTENSIONS = [
  ".php",
  ".asp",
  ".aspx",
  ".jsp",
  ".jspx",
  ".cgi",
  ".pl",
  ".sql",
  ".bak",
  ".old",
  ".swp",
  ".zip",
  ".tar",
  ".gz",
  ".tgz",
  ".rar",
  ".7z",
  ".log",
  ".ini",
  ".conf",
  ".config",
  ".map", // source maps must never be served in production
  ".pem",
  ".key",
  ".p12",
  ".pfx",
];

/** Percent-decode until stable (bounded); malformed escapes stay as-is. */
function decodeRepeatedly(path: string): string {
  let current = path;
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
}

/**
 * True when `pathname` is a scanner probe that must get a bare 404.
 * Legitimate app paths (dashboard, api, legal pages, firebase-messaging-sw.js,
 * icon-192.png, /_next/static, /_next/image) never match.
 */
export function isProbePath(pathname: string): boolean {
  if (!pathname) return false;
  // Null byte (raw or encoded) has no legitimate use in a URL path.
  if (pathname.includes("\0") || /%00/i.test(pathname)) return true;

  const decoded = decodeRepeatedly(pathname).replace(/\\/g, "/").toLowerCase();

  // Path traversal in any encoding that survived decoding.
  if (decoded.split("/").includes("..")) return true;

  // Next internals: only the static/image asset prefixes are public.
  if (decoded.startsWith("/_next/")) {
    if (decoded.endsWith(".map")) return true; // never serve source maps
    return !(
      decoded.startsWith("/_next/static/") || decoded.startsWith("/_next/image")
    );
  }

  const segments = decoded
    .split("/")
    .filter(Boolean)
    .map((s) => s.split(";")[0].replace(/\.+$/, ""));

  for (const segment of segments) {
    if (BLOCKED_SEGMENTS.has(segment)) return true;
    // .env, .env.local, .env.production, .env.example, ...
    if (segment.startsWith(".env.")) return true;
    // config.php / web.config style names are covered by extension below,
    // but bare credential filenames need an explicit check.
    if (segment.startsWith("id_rsa") || segment.startsWith("id_ed25519")) return true;
    if (BLOCKED_EXTENSIONS.some((ext) => segment.endsWith(ext))) return true;
  }
  return false;
}
