import { describe, it, expect } from "vitest";
import {
  rateLimit,
  generateCsrfToken,
  validateCsrfToken,
  constantTimeEqual,
  escapeCsvCell,
  csvRow,
  isAllowedUploadFolder,
  sanitizeUploadPublicId,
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
