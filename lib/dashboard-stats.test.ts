import { describe, expect, it } from "vitest";
import {
  attendancePct,
  chartTicks,
  countJoinedSince,
  countNewTeachers,
  countTeachers,
  feeLast7Days,
  formatNPR,
  pctChange,
} from "./dashboard-stats";

describe("feeLast7Days", () => {
  it("sums payments per day for the 7 days ending today", () => {
    const days = feeLast7Days(
      [
        { date: "2026-12-18", amount: 1000 },
        { date: "2026-12-18", amount: 500 },
        { date: "2026-12-12", amount: 2000 },
        { date: "2026-12-11", amount: 9999 }, // outside window
      ],
      "2026-12-18"
    );
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ date: "2026-12-12", label: "Sat", amount: 2000 });
    expect(days[6]).toEqual({ date: "2026-12-18", label: "Fri", amount: 1500 });
    expect(days.reduce((s, d) => s + d.amount, 0)).toBe(3500);
  });
  it("returns zeros when there are no payments", () => {
    expect(feeLast7Days([], "2026-12-18").every((d) => d.amount === 0)).toBe(true);
  });
});

describe("pctChange / attendancePct", () => {
  it("computes change and refuses a zero baseline", () => {
    expect(pctChange(110, 100)).toBe(10);
    expect(pctChange(90, 100)).toBe(-10);
    expect(pctChange(50, 0)).toBeNull();
  });
  it("attendance % counts present+late, null when unmarked", () => {
    expect(attendancePct(90, 5, 5)).toBe(95);
    expect(attendancePct(0, 0, 0)).toBeNull();
  });
});

describe("formatNPR", () => {
  it("uses L/K/plain like the reference", () => {
    expect(formatNPR(1840000)).toBe("NPR 18.4L");
    expect(formatNPR(45200)).toBe("NPR 45.2K");
    expect(formatNPR(7500)).toBe("NPR 7.5K");
    expect(formatNPR(500)).toBe("NPR 500");
    expect(formatNPR(0)).toBe("NPR 0");
  });
});

describe("teachers", () => {
  const staff = [
    { role: "Teacher", status: "active", joined: "2026-05-01" },
    { role: "Principal", status: "active", joined: "2020-01-01" },
    { role: "Accountant", status: "active", joined: "2026-06-01" },
    { role: "Teacher", status: "inactive", joined: "2026-06-01" },
  ];
  it("counts active teaching designations only", () => {
    expect(countTeachers(staff)).toBe(2);
  });
  it("counts active joiners since a date", () => {
    expect(countJoinedSince(staff, "2026-04-01")).toBe(2);
  });
  it("new-teacher chip uses the same pool as the total (new ≤ total)", () => {
    // Accountant joined recently but is not a teacher: not in either count.
    expect(countNewTeachers(staff, "2026-04-01")).toBe(1);
    expect(countNewTeachers(staff, "2026-04-01")).toBeLessThanOrEqual(countTeachers(staff));
  });
  it("falls back to active staff when no teaching designations are set", () => {
    const noDesignations = [
      { role: "", status: "active", joined: "2026-05-01" },
      { role: "Staff", status: "active", joined: "2026-06-01" },
      { role: "", status: "inactive", joined: "2026-06-01" },
    ];
    expect(countTeachers(noDesignations)).toBe(2);
    expect(countNewTeachers(noDesignations, "2026-04-01")).toBe(2);
  });
});

describe("chartTicks", () => {
  it("gives a sensible 0–1,000 axis for all-zero data", () => {
    expect(chartTicks(0)).toEqual([0, 250, 500, 750, 1000]);
  });
  it("uses nice steps at/above the max", () => {
    expect(chartTicks(6800)).toEqual([0, 2000, 4000, 6000, 8000]);
    expect(chartTicks(400)).toEqual([0, 100, 200, 300, 400]);
    expect(chartTicks(1840000)).toEqual([0, 500000, 1000000, 1500000, 2000000]);
    for (const max of [1, 7, 999, 12345, 999999]) {
      const t = chartTicks(max);
      expect(t).toHaveLength(5);
      expect(t[0]).toBe(0);
      expect(t[4]).toBeGreaterThanOrEqual(max);
      expect(new Set(t).size).toBe(5);
    }
  });
});
