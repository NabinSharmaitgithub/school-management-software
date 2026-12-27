import { describe, it, expect } from "vitest";
import {
  clientIpFromHeaders,
  rateLimit,
  rateLimitStoreSize,
  RATE_LIMIT_MAX_KEYS,
  generateCsrfToken,
  validateCsrfToken,
  constantTimeEqual,
  escapeCsvCell,
  csvRow,
  isAllowedUploadFolder,
  sanitizeUploadPublicId,
  uploadFolderPolicy,
  canUploadToFolder,
  parseAuthenticatedDocumentUrl,
  parseCloudinaryAssetUrl,
  safeCloudinaryUrl,
} from "@/lib/security";

describe("rateLimit", () => {
  it("allows requests under the limit", () => {
    const key = "test-key-1";
    const result = rateLimit(key);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBeGreaterThanOrEqual(0);
  });

  it("blocks requests over the limit", () => {
    const key = "test-key-2";
    // Exhaust the limit
    for (let i = 0; i < 30; i++) {
      rateLimit(key);
    }
    const blocked = rateLimit(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
  });

  it("tracks different keys independently", () => {
    rateLimit("key-a");
    rateLimit("key-a");
    const result = rateLimit("key-b");
    expect(result.allowed).toBe(true);
  });

  it("store is bounded: attacker keys evict oldest, size never exceeds cap", () => {
    const prefix = `flood-${Date.now()}-`;
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS + 500; i++) {
      rateLimit(`${prefix}${i}`, 5, 60_000);
    }
    expect(rateLimitStoreSize()).toBeLessThanOrEqual(RATE_LIMIT_MAX_KEYS);
    // The earliest flood key was evicted, so it starts fresh...
    const evicted = rateLimit(`${prefix}0`, 5, 60_000);
    expect(evicted).toEqual({ allowed: true, remaining: 4 });
    // ...while a recent key still carries its count.
    const recentKey = `${prefix}${RATE_LIMIT_MAX_KEYS + 499}`;
    expect(rateLimit(recentKey, 5, 60_000).remaining).toBe(3);
    expect(rateLimitStoreSize()).toBeLessThanOrEqual(RATE_LIMIT_MAX_KEYS);
  });
});

describe("generateCsrfToken", () => {
  it("returns a hex string of expected length", () => {
    const token = generateCsrfToken();
    expect(typeof token).toBe("string");
    expect(token.length).toBe(64); // 32 bytes -> 64 hex chars
    expect(/^[0-9a-f]+$/.test(token)).toBe(true);
  });

  it("returns unique tokens", () => {
    const a = generateCsrfToken();
    const b = generateCsrfToken();
    expect(a).not.toBe(b);
  });
});

describe("validateCsrfToken", () => {
  it("accepts matching token and cookie", () => {
    const token = generateCsrfToken();
    expect(validateCsrfToken(token, token)).toBe(true);
  });

  it("rejects mismatched token", () => {
    const token = generateCsrfToken();
    const cookie = generateCsrfToken();
    expect(validateCsrfToken(token, cookie)).toBe(false);
  });

  it("rejects null/undefined", () => {
    const token = generateCsrfToken();
    expect(validateCsrfToken(null, token)).toBe(false);
    expect(validateCsrfToken(token, null)).toBe(false);
    expect(validateCsrfToken(null, null)).toBe(false);
  });

  it("rejects different lengths", () => {
    expect(validateCsrfToken("abc", "abcd")).toBe(false);
  });
});

describe("constantTimeEqual", () => {
  it("matches equal strings only", () => {
    expect(constantTimeEqual("abc", "abc")).toBe(true);
    expect(constantTimeEqual("abc", "abd")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
    expect(constantTimeEqual("", "")).toBe(true);
  });
});

describe("escapeCsvCell (formula injection)", () => {
  it("neutralises formula-leading cells", () => {
    expect(escapeCsvCell("=2+2")).toBe("'=2+2");
    expect(escapeCsvCell("+2+2")).toBe("'+2+2");
    expect(escapeCsvCell("-2+2")).toBe("'-2+2");
    expect(escapeCsvCell("@SUM(A1:A9)")).toBe("'@SUM(A1:A9)");
    expect(escapeCsvCell("  =cmd|' /C calc'!A0")).toBe("'  =cmd|' /C calc'!A0");
    expect(escapeCsvCell("\t=2+2")).toBe("'\t=2+2");
  });

  it("leaves plain numbers numeric, including negatives", () => {
    expect(escapeCsvCell(42)).toBe("42");
    expect(escapeCsvCell(-3.5)).toBe("-3.5");
    expect(escapeCsvCell("-3.5")).toBe("-3.5");
    expect(escapeCsvCell("0")).toBe("0");
  });

  it("quotes cells containing commas, quotes or newlines (RFC 4180)", () => {
    expect(escapeCsvCell("Sharma, Aarav")).toBe('"Sharma, Aarav"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
  });

  it("handles null/undefined and ordinary text", () => {
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(undefined)).toBe("");
    expect(escapeCsvCell("Aarav Sharma")).toBe("Aarav Sharma");
  });

  it("csvRow escapes every cell", () => {
    expect(csvRow(["=1+1", "a,b", 7])).toBe(`'=1+1,"a,b",7`);
  });
});

describe("upload target validation", () => {
  it("allows only allowlisted folders", () => {
    expect(isAllowedUploadFolder("students")).toBe(true);
    expect(isAllowedUploadFolder("photos/staff")).toBe(true);
    expect(isAllowedUploadFolder("settings/logo")).toBe(true);
    expect(isAllowedUploadFolder("../etc")).toBe(false);
    expect(isAllowedUploadFolder("students/../../x")).toBe(false);
    expect(isAllowedUploadFolder("random")).toBe(false);
    expect(isAllowedUploadFolder("")).toBe(false);
    expect(isAllowedUploadFolder(undefined)).toBe(false);
    expect(isAllowedUploadFolder(42)).toBe(false);
  });

  it("sanitises public ids to a single safe segment", () => {
    expect(sanitizeUploadPublicId("student-42_photo")).toBe("student-42_photo");
    expect(sanitizeUploadPublicId("../../etc/passwd")).toBeNull();
    expect(sanitizeUploadPublicId("a/b")).toBeNull();
    expect(sanitizeUploadPublicId("a.b")).toBeNull();
    expect(sanitizeUploadPublicId("")).toBeNull();
    expect(sanitizeUploadPublicId("-leading-dash")).toBeNull();
    expect(sanitizeUploadPublicId("x".repeat(101))).toBeNull();
    expect(sanitizeUploadPublicId(null)).toBeNull();
  });
});

describe("upload folder policies", () => {
  it("settings/logo is Admin-only; other folders are Admin/Teacher", () => {
    expect(canUploadToFolder("Admin", "settings/logo")).toBe(true);
    expect(canUploadToFolder("Teacher", "settings/logo")).toBe(false);
    expect(canUploadToFolder("Teacher", "photos/students")).toBe(true);
    expect(canUploadToFolder("Teacher", "students")).toBe(true);
    expect(canUploadToFolder("Teacher", "school")).toBe(true);
    expect(canUploadToFolder("Student", "photos/students")).toBe(false);
    expect(canUploadToFolder("Parent", "students")).toBe(false);
    expect(canUploadToFolder(null, "students")).toBe(false);
    expect(canUploadToFolder("Admin", "random")).toBe(false);
    expect(canUploadToFolder("Admin", undefined)).toBe(false);
  });

  it("identity documents are authenticated-delivery with document formats", () => {
    const docs = uploadFolderPolicy("students")!;
    expect(docs.deliveryType).toBe("authenticated");
    expect(docs.allowedFormats.split(",")).toContain("pdf");
    expect(docs.allowedFormats.split(",")).not.toContain("mp4");
    for (const folder of ["photos/students", "photos/staff", "settings/logo", "staff"]) {
      const policy = uploadFolderPolicy(folder)!;
      expect(policy.deliveryType).toBe("upload");
      expect(policy.allowedFormats.split(",")).not.toContain("pdf");
      expect(policy.allowedFormats.split(",")).not.toContain("svg");
    }
    // Social media legitimately needs video, but nothing executable/raw.
    const school = uploadFolderPolicy("school")!;
    expect(school.allowedFormats.split(",")).toContain("mp4");
    expect(school.allowedFormats.split(",")).not.toContain("pdf");
    expect(uploadFolderPolicy("nope")).toBeNull();
  });

  it("parses only authenticated document URLs for this cloud", () => {
    const base = "https://res.cloudinary.com/myschool/image/authenticated";
    expect(parseAuthenticatedDocumentUrl(`${base}/students/abc123.jpg`, "myschool"))
      .toEqual({ path: "students/abc123.jpg" });
    expect(parseAuthenticatedDocumentUrl(`${base}/v1700000000/students/abc123.pdf`, "myschool"))
      .toEqual({ path: "students/abc123.pdf" });
    expect(parseAuthenticatedDocumentUrl(`${base}/abc123.jpg`, "myschool"))
      .toEqual({ path: "abc123.jpg" });
    // Legacy public URL, other cloud, other folder, signed, bad format,
    // traversal and non-URLs are all rejected.
    expect(parseAuthenticatedDocumentUrl(
      "https://res.cloudinary.com/myschool/image/upload/students/abc123.jpg", "myschool")).toBeNull();
    expect(parseAuthenticatedDocumentUrl(`${base}/students/abc123.jpg`, "othercloud")).toBeNull();
    expect(parseAuthenticatedDocumentUrl(`${base}/photos/students/abc123.jpg`, "myschool")).toBeNull();
    expect(parseAuthenticatedDocumentUrl(`${base}/s--deadbeef--/students/abc123.jpg`, "myschool")).toBeNull();
    expect(parseAuthenticatedDocumentUrl(`${base}/students/abc123.exe`, "myschool")).toBeNull();
    expect(parseAuthenticatedDocumentUrl(`${base}/students/../settings/logo.jpg`, "myschool")).toBeNull();
    expect(parseAuthenticatedDocumentUrl("not a url", "myschool")).toBeNull();
    expect(parseAuthenticatedDocumentUrl(undefined, "myschool")).toBeNull();
  });

  it("parses only our own asset URLs for deletion", () => {
    expect(parseCloudinaryAssetUrl(
      "https://res.cloudinary.com/myschool/image/authenticated/v1700000000/students/abc123.pdf", "myschool"))
      .toEqual({ publicId: "students/abc123", type: "authenticated" });
    expect(parseCloudinaryAssetUrl(
      "https://res.cloudinary.com/myschool/image/upload/photos/students/abc123.jpg", "myschool"))
      .toEqual({ publicId: "photos/students/abc123", type: "upload" });
    expect(parseCloudinaryAssetUrl(
      "https://res.cloudinary.com/other/image/upload/students/abc123.jpg", "myschool")).toBeNull();
    expect(parseCloudinaryAssetUrl(
      "https://res.cloudinary.com/myschool/image/upload/evil/abc123.jpg", "myschool")).toBeNull();
    expect(parseCloudinaryAssetUrl(
      "https://res.cloudinary.com/myschool/image/authenticated/s--deadbeef--/students/abc123.jpg", "myschool")).toBeNull();
    expect(parseCloudinaryAssetUrl(
      "https://res.cloudinary.com/myschool/image/upload/students/../settings/logo.jpg", "myschool")).toBeNull();
    expect(parseCloudinaryAssetUrl("https://example.com/x.jpg", "myschool")).toBeNull();
  });
});

describe("clientIpFromHeaders — X-Forwarded-For spoofing resistance", () => {
  const h = (map: Record<string, string>) => ({
    get: (n: string) => map[n.toLowerCase()] ?? null,
  });
  it("prefers platform-set headers over client-supplied XFF", () => {
    expect(
      clientIpFromHeaders(
        h({ "x-vercel-forwarded-for": "203.0.113.9", "x-forwarded-for": "1.2.3.4" })
      )
    ).toBe("203.0.113.9");
    expect(
      clientIpFromHeaders(h({ "x-real-ip": "203.0.113.10", "x-forwarded-for": "1.2.3.4" }))
    ).toBe("203.0.113.10");
  });
  it("falls back to the last (proxy-appended) XFF entry, not the spoofable first", () => {
    expect(clientIpFromHeaders(h({ "x-forwarded-for": "1.2.3.4, 198.51.100.7" }))).toBe(
      "198.51.100.7"
    );
  });
  it("returns unknown with no headers", () => {
    expect(clientIpFromHeaders(h({}))).toBe("unknown");
  });
});

describe("safeCloudinaryUrl", () => {
  it("allows only https Cloudinary URLs", () => {
    expect(safeCloudinaryUrl("https://res.cloudinary.com/demo/image/upload/x.png"))
      .toContain("res.cloudinary.com");
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,<script>1</script>",
      "https://evil.example/x.png",
      "http://res.cloudinary.com/demo/x.png",
      "https://res.cloudinary.com.evil.example/x.png",
      "", null, undefined, 42,
    ]) expect(safeCloudinaryUrl(bad)).toBe("");
  });
});
