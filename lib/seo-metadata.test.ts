import { describe, expect, it } from "vitest";
import { PRIVATE_ROBOTS, PUBLIC_PATHS, publicPageMetadata } from "@/lib/seo";

describe("indexing metadata", () => {
  it("every sitemap public path gets explicit index/follow + canonical", () => {
    for (const path of PUBLIC_PATHS) {
      const m = publicPageMetadata(path, "T", "D");
      expect(m.robots.index).toBe(true);
      expect(m.robots.follow).toBe(true);
      expect(m.alternates.canonical).toBe(path);
    }
  });

  it("private routes are noindex/nofollow", () => {
    expect(PRIVATE_ROBOTS).toEqual({ index: false, follow: false });
  });
});
