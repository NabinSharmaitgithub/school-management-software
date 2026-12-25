import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import { PUBLIC_PATHS, SITE_URL } from "@/lib/seo";
import { isProbePath } from "@/lib/probe-paths";

describe("SEO / Search Console", () => {
  it("sitemap lists only public pages on the canonical origin", () => {
    const urls = sitemap().map((e) => e.url);
    expect(urls).toHaveLength(PUBLIC_PATHS.length);
    expect(urls[0]).toBe(SITE_URL);
    for (const u of urls) {
      expect(u.startsWith(SITE_URL)).toBe(true);
      expect(u).not.toContain("/dashboard");
      expect(u).not.toContain("/api");
      expect(u).not.toContain("forgot-password");
    }
    expect(urls).toContain(`${SITE_URL}/privacy-policy`);
    expect(urls).toContain(`${SITE_URL}/data-deletion`);
  });

  it("robots allows public, disallows private, points at sitemap", () => {
    const r = robots();
    expect(r.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
    const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rule.allow).toBe("/");
    expect(rule.disallow).toContain("/dashboard");
    expect(rule.disallow).toContain("/api");
  });

  it("probe blocker does not 404 sitemap.xml or robots.txt", () => {
    expect(isProbePath("/sitemap.xml")).toBe(false);
    expect(isProbePath("/robots.txt")).toBe(false);
  });
});
