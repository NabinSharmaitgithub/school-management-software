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
  pdfMoney,
  safeFilenamePart,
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

import {
  attendancePct, buildBulkRows, detectCsvColumns, expiryState, gradeFromBands,
  greetingForHour, invoiceBalance, invoiceTotals, monthLabel, nepalHour,
  nepalWeekday, parseGradeBands, rankFor, resultLabel,
} from "./utils";

describe("Nepal timezone helpers", () => {
  it("before 05:45 NPT the Nepal date is already the new day", () => {
    // 2026-12-17T19:30Z = 2026-12-18 01:15 Kathmandu; UTC date is still 17th.
    const d = new Date("2026-12-17T19:30:00Z");
    expect(localDateString(d)).toBe("2026-12-18");
    expect(nepalHour(d)).toBe(1);
    expect(greetingForHour(nepalHour(d))).toBe("Good morning");
    expect(nepalWeekday(d)).toBe("Friday"); // 2026-12-18 is a Friday
  });
  it("month boundary: 2026-12-31T19:00Z is Jan 2027 in Kathmandu", () => {
    const d = new Date("2026-12-31T19:00:00Z");
    expect(localDateString(d).slice(0, 7)).toBe("2027-01");
    expect(monthLabel("2027-01")).toBe("January 2027");
    expect(monthLabel("2026-12")).toBe("December 2026");
  });
  it("greeting bands", () => {
    expect(greetingForHour(11)).toBe("Good morning");
    expect(greetingForHour(12)).toBe("Good afternoon");
    expect(greetingForHour(17)).toBe("Good evening");
  });
});

describe("totals and rank", () => {
  it("Total Due is balance, void owes nothing", () => {
    expect(invoiceBalance({ payable: 1000, paid: 400 })).toBe(600);
    expect(invoiceBalance({ payable: 1000, paid: 0, status: "VOID" })).toBe(0);
    expect(invoiceTotals([
      { payable: 1000, paid: 400 }, { payable: 500, paid: 500 },
      { payable: 900, paid: 0, status: "VOID" },
    ])).toEqual({ payable: 1500, paid: 900, balance: 600 });
  });
  it("rank denominator counts only students with marks; ties share rank", () => {
    const pcts = [90, 80, 80, null, 50];
    expect(rankFor(80, pcts)).toEqual({ rank: 2, of: 4 });
    expect(rankFor(null, pcts)).toBeNull();
    expect(rankFor(50, [null, null])).toBeNull();
  });
  it("no marks is not FAIL; pass threshold honoured", () => {
    expect(resultLabel(null, 35)).toBe("NO MARKS");
    expect(resultLabel(34, 35)).toBe("FAIL");
    expect(resultLabel(40, 45)).toBe("FAIL");
    expect(resultLabel(45, 45)).toBe("PASS");
  });
  it("attendance % counts late as attended, null with no records", () => {
    expect(attendancePct(8, 1, 10)).toBe(90);
    expect(attendancePct(0, 0, 0)).toBeNull();
  });
  it("expiry states: empty, expired, soon, valid", () => {
    expect(expiryState("", "2026-12-18").kind).toBe("none");
    expect(expiryState(undefined, "2026-12-18").kind).toBe("none");
    expect(expiryState("2026-12-01", "2026-12-18").kind).toBe("expired");
    expect(expiryState("2027-01-15", "2026-12-18").kind).toBe("soon");
    expect(expiryState("2027-12-18", "2026-12-18").kind).toBe("valid");
  });
  it("grade bands parse and apply", () => {
    const bands = parseGradeBands([
      { grade: "A+", range: "90-100", gpa: 4 }, { grade: "A", range: "80-89", gpa: 3.7 },
      { grade: "F", range: "Below 40", gpa: 0 },
    ]);
    expect(gradeFromBands(85, bands)).toEqual({ grade: "A", gpa: 3.7 });
    expect(gradeFromBands(10, bands)?.grade).toBe("F");
    expect(gradeFromBands(85, [])).toBeNull();
  });
});

describe("bulk marks switch logic", () => {
  const students = [{ id: "s1", name: "A" }, { id: "s2", name: "B" }];
  it("switching subject with no existing marks clears old values", () => {
    const rows = buildBulkRows(students, []);
    expect(rows.every((r) => r.obtained === "" && r.remarks === "" && !r.published)).toBe(true);
  });
  it("partial existing marks leave other students blank", () => {
    const rows = buildBulkRows(students, [{ student_id: "s1", marks_obtained: 42, remarks: "ok", published: true }]);
    expect(rows[0].obtained).toBe("42");
    expect(rows[1].obtained).toBe("");
    expect(rows[1].published).toBe(false);
  });
  it("Remarks header is never the marks column, any order", () => {
    expect(detectCsvColumns(["Remarks", "Roll", "Marks"])).toMatchObject({ remarks: 0, roll: 1, marks: 2 });
    expect(detectCsvColumns(["Roll No", "Name", "Marks Obtained", "Practical", "Remarks"]))
      .toEqual({ roll: 0, name: 1, marks: 2, practical: 3, remarks: 4 });
    expect(detectCsvColumns(["Student", "Score"]).marks).toBe(1);
  });
});

describe("export filename + PDF money helpers", () => {
  it("strips path separators and illegal filename chars", () => {
    expect(safeFilenamePart("A/B\\C:D*E?F\"G<H>I|J")).toBe("A-B-C-D-E-F-G-H-I-J");
    expect(safeFilenamePart("  Ram  Bahadur ")).toBe("Ram-Bahadur");
    expect(safeFilenamePart("2083/84")).toBe("2083-84");
  });
  it("keeps Nepali unicode, falls back when empty", () => {
    expect(safeFilenamePart("राम बहादुर")).toBe("राम-बहादुर");
    expect(safeFilenamePart("", "student")).toBe("student");
    expect(safeFilenamePart("///", "student")).toBe("student");
    expect(safeFilenamePart(null)).toBe("file");
  });
  it("pdfMoney is ASCII-only (jsPDF helvetica has no Devanagari)", () => {
    expect(pdfMoney(1500)).toBe("Rs. 1,500");
    expect(pdfMoney(0)).toBe("Rs. 0");
    expect(/^[\x00-\x7F]*$/.test(pdfMoney(123456))).toBe(true);
  });
});
