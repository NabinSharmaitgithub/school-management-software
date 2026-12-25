/**
 * Canonical public origin + indexable public pages, shared by the root
 * metadata (metadataBase), app/sitemap.ts and app/robots.ts so Search
 * Console, the sitemap and robots.txt can never disagree.
 *
 * NEXT_PUBLIC_APP_URL wins when set (custom domain later); the Vercel
 * production alias is the canonical fallback.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_APP_URL ||
  "https://school-management-software-nabins-projects-7d87875d.vercel.app"
).replace(/\/+$/, "");

/** Public, indexable content only — no dashboard, API or auth pages. */
export const PUBLIC_PATHS = [
  "/",
  "/privacy-policy",
  "/terms-of-service",
  "/children-privacy",
  "/cookie-policy",
  "/refund-policy",
  "/accessibility",
  "/data-deletion",
  "/contact",
] as const;
