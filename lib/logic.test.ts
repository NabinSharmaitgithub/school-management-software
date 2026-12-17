import { describe, expect, it } from "vitest";
import {
  academicYearForMonth,
  academicYearsEqual,
  addDaysToDateString,
  cappedPct,
  daysBetweenDateStrings,
  dueDateForMonth,
  feeItemsForMonth,
  gradeFor,
  gpaFor,
  invoiceIdFor,
  isFeeDueInMonth,
  localDateString,
  monthOptions,
  normalizeAcademicYear,
  shiftMonth,
} from "./utils";

describe("grade bands have no gaps", () => {
  it("89.5 is an A, not an F", () => {
    expect(gradeFor(89.5)).toBe("A");
    expect(gradeFor(84.9)).toBe("B+");
    expect(gradeFor(59.9)).toBe("F");
    expect(gradeFor(90)).toBe("A+");
    expect(gradeFor(100)).toBe("A+");
    expect(gradeFor(0)).toBe("F");
  });
  it("NaN / out-of-range are safe", () => {
    expect(gradeFor(NaN)).toBe("F");
    expect(gpaFor(NaN)).toBe(0);
    expect(gradeFor(140)).toBe("A+");
    expect(gpaFor(89.5)).toBe(3.7);
  });
});

describe("academic year canonicalisation", () => {
  it("normalises legacy formats to 2026-27", () => {
    for (const s of ["2026-27", "2026 - 2027", "2026-2027", "2026/27", "2026–27", "2026"]) {
      expect(normalizeAcademicYear(s)).toBe("2026-27");
    }
    expect(normalizeAcademicYear("nonsense")).toBeNull();
    expect(normalizeAcademicYear("2026-2029")).toBeNull();
    expect(academicYearsEqual("2026 - 2027", "2026-27")).toBe(true);
    expect(academicYearsEqual("2025-26", "2026-27")).toBe(false);
  });
  it("April start: Apr 2026–Mar 2027 is 2026-27", () => {
    expect(academicYearForMonth("2026-04")).toBe("2026-27");
    expect(academicYearForMonth("2027-03")).toBe("2026-27");
    expect(academicYearForMonth("2026-03")).toBe("2025-26");
    expect(academicYearForMonth("2026-12")).toBe("2026-27");
  });
});

describe("fee frequency", () => {
  it("monthly every month, quarterly Apr/Jul/Oct/Jan, annual April", () => {
    expect(isFeeDueInMonth("Monthly", "2026-05")).toBe(true);
    for (const m of ["2026-04", "2026-07", "2026-10", "2027-01"]) {
      expect(isFeeDueInMonth("Quarterly", m)).toBe(true);
    }
    for (const m of ["2026-05", "2026-06", "2026-08", "2027-03"]) {
      expect(isFeeDueInMonth("Quarterly", m)).toBe(false);
    }
    expect(isFeeDueInMonth("Annual", "2026-04")).toBe(true);
    expect(isFeeDueInMonth("Annual", "2026-05")).toBe(false);
  });
  it("filters a structure's items for a month", () => {
    const fees = [
      { name: "Tuition", frequency: "Monthly" },
      { name: "Exam", frequency: "Quarterly" },
      { name: "Admission", frequency: "Annual" },
    ];
    expect(feeItemsForMonth(fees, "2026-05").map((f) => f.name)).toEqual(["Tuition"]);
    expect(feeItemsForMonth(fees, "2026-04").map((f) => f.name)).toEqual([
      "Tuition",
      "Exam",
      "Admission",
    ]);
    expect(feeItemsForMonth(fees, "2026-07").map((f) => f.name)).toEqual(["Tuition", "Exam"]);
  });
});

describe("invoice id", () => {
  it("is deterministic per student+month+structure", () => {
    expect(invoiceIdFor("stu1", "2026-04", "fs1")).toBe("inv_stu1_2026-04_fs1");
    expect(invoiceIdFor("stu1", "2026-04", "fs1")).toBe(invoiceIdFor("stu1", "2026-04", "fs1"));
    expect(invoiceIdFor("stu1", "2026-05", "fs1")).not.toBe(invoiceIdFor("stu1", "2026-04", "fs1"));
    expect(invoiceIdFor("a/b", "2026-04", "fs 1")).toBe("inv_a_b_2026-04_fs_1");
  });
});

describe("local dates (Asia/Kathmandu)", () => {
  it("uses Kathmandu date, not UTC", () => {
    // 2026-12-17T19:00Z is already 2026-12-18 00:45 in Kathmandu (UTC+5:45).
    expect(localDateString(new Date("2026-12-17T19:00:00Z"))).toBe("2026-12-18");
    expect(localDateString(new Date("2026-12-17T10:00:00Z"))).toBe("2026-12-17");
  });
  it("calendar arithmetic has no TZ drift", () => {
    expect(addDaysToDateString("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDaysToDateString("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDaysToDateString("2026-01-01", -1)).toBe("2025-12-31");
    expect(daysBetweenDateStrings("2026-04-10", "2026-04-25")).toBe(15);
  });
  it("month shifting never overflows (Jan 31 -> Feb)", () => {
    expect(shiftMonth("2026-01", 1)).toBe("2026-02");
    expect(shiftMonth("2026-03", -1)).toBe("2026-02");
    expect(monthOptions(3, "2026-03")).toEqual(["2026-03", "2026-02", "2026-01"]);
    expect(monthOptions(2, "2026-01")).toEqual(["2026-01", "2025-12"]);
  });
  it("due date clamps to month length", () => {
    expect(dueDateForMonth("2026-02", 31)).toBe("2026-02-28");
    expect(dueDateForMonth("2026-04", 10)).toBe("2026-04-10");
  });
});

describe("cappedPct", () => {
  it("caps at 100 and is NaN-safe", () => {
    expect(cappedPct(150, 100)).toBe(100);
    expect(cappedPct(1, 0)).toBe(0);
    expect(cappedPct(NaN, 100)).toBe(0);
  });
});
