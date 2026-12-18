import { describe, expect, it } from "vitest";
import {
  adToBs, formatNepaliDate, formatNepaliDateDevanagari, toDevanagariDigits,
} from "./nepali-date";

describe("adToBs anchors (published Nepali calendar)", () => {
  it("converts known dates", () => {
    expect(adToBs("1943-04-14")).toEqual({ year: 2000, month: 1, day: 1, monthName: "Baisakh" });
    expect(adToBs("2024-01-01")).toEqual({ year: 2080, month: 9, day: 16, monthName: "Poush" });
    expect(adToBs("2025-04-14")).toEqual({ year: 2082, month: 1, day: 1, monthName: "Baisakh" });
    expect(adToBs("2026-04-14")).toEqual({ year: 2083, month: 1, day: 1, monthName: "Baisakh" });
    expect(adToBs("2026-12-16")).toEqual({ year: 2083, month: 9, day: 1, monthName: "Poush" });
    expect(adToBs("2026-12-18")).toEqual({ year: 2083, month: 9, day: 3, monthName: "Poush" });
  });

  it("handles the BS new year boundary (Chaitra end -> Baisakh 1)", () => {
    // 2082 has 365 days: 13 Apr 2026 is the last day, 30 Chaitra 2082.
    expect(adToBs("2026-04-13")).toEqual({ year: 2082, month: 12, day: 30, monthName: "Chaitra" });
    expect(adToBs("2026-04-14")?.day).toBe(1);
  });

  it("handles month boundaries and varying month lengths", () => {
    // Mangsir 2083 ends 15 Dec 2026; Poush 2083 has 30 days.
    expect(adToBs("2026-12-15")).toEqual({ year: 2083, month: 8, day: 29, monthName: "Mangsir" });
    expect(adToBs("2027-01-14")).toEqual({ year: 2083, month: 9, day: 30, monthName: "Poush" });
    expect(adToBs("2027-01-15")).toEqual({ year: 2083, month: 10, day: 1, monthName: "Magh" });
    // Baisakh 31 + Jestha 31 in 2083: Ashadh starts 15 Jun 2026.
    expect(adToBs("2026-06-15")).toEqual({ year: 2083, month: 3, day: 1, monthName: "Ashadh" });
  });

  it("returns null outside BS 2000-2090 and for bad input", () => {
    expect(adToBs("1943-04-13")).toBeNull();
    expect(adToBs("2034-04-14")).toBeNull(); // first day of BS 2091
    expect(adToBs("2034-04-13")).toEqual({ year: 2090, month: 12, day: 30, monthName: "Chaitra" });
    expect(adToBs("not-a-date")).toBeNull();
    expect(adToBs("")).toBeNull();
  });
});

describe("formatNepaliDate", () => {
  it("formats transliterated and Devanagari forms", () => {
    expect(formatNepaliDate("2026-12-18")).toBe("3 Poush 2083 BS");
    expect(formatNepaliDateDevanagari("2026-12-18")).toBe("३ पुस २०८३");
    expect(formatNepaliDate("2025-04-14")).toBe("1 Baisakh 2082 BS");
    expect(formatNepaliDateDevanagari("2025-04-14")).toBe("१ बैशाख २०८२");
    expect(formatNepaliDate("1900-01-01")).toBe("");
  });

  it("interprets Date input in Asia/Kathmandu, not UTC/browser TZ", () => {
    // 2026-12-18T19:00Z is already 19 Dec in Kathmandu (UTC+5:45).
    expect(formatNepaliDate(new Date("2026-12-18T19:00:00Z"))).toBe("4 Poush 2083 BS");
    expect(formatNepaliDate(new Date("2026-12-18T10:00:00Z"))).toBe("3 Poush 2083 BS");
  });

  it("converts digits to Devanagari", () => {
    expect(toDevanagariDigits(2083)).toBe("२०८३");
    expect(toDevanagariDigits(30)).toBe("३०");
  });
});
