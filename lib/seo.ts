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
  "https://academixgo.vercel.app"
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

/** Explicit index/follow + canonical for public pages in the sitemap. */
export function publicPageMetadata(path: string, title: string, description: string) {
  return {
    title,
    description,
    alternates: { canonical: path },
    robots: {
      index: true,
      follow: true,
      googleBot: { index: true, follow: true, "max-image-preview": "large" as const, "max-snippet": -1 },
    },
    openGraph: { title, description, url: path, siteName: "Academix", locale: "en_NP", type: "website" as const },
  };
}

/** Private/app routes: never indexed (robots.txt also disallows them). */
export const PRIVATE_ROBOTS = { index: false, follow: false } as const;
