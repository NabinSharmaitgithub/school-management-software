/**
 * Real-data aggregations for the dashboard home (reference redesign).
 * Pure functions over records the page already loads — nothing invented:
 * trends return null when there is no real baseline to compare against.
 */
import { addDaysToDateString } from "@/lib/utils";

export type FeeDay = { date: string; label: string; amount: number };

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Fee payments summed per day for the 7 days ending `today` (YYYY-MM-DD). */
export function feeLast7Days(
  payments: { date: string; amount: number }[],
  today: string
): FeeDay[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDaysToDateString(today, i - 6);
    const [y, m, d] = date.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return {
      date,
      label: DAY_LABELS[weekday],
      amount: payments
        .filter((p) => p.date === date)
        .reduce((s, p) => s + (Number(p.amount) || 0), 0),
    };
  });
}

/** Percentage change vs a baseline; null when baseline is 0/absent. */
export function pctChange(current: number, baseline: number): number | null {
  if (!baseline) return null;
  return Math.round(((current - baseline) / baseline) * 1000) / 10;
}

/** Attendance % (present+late of marked), 1 decimal; null when unmarked. */
export function attendancePct(
  present: number,
  late: number,
  absent: number
): number | null {
  const total = present + late + absent;
  if (!total) return null;
  return Math.round(((present + late) / total) * 1000) / 10;
}

/** "NPR 18.4L" / "NPR 45.2K" / "NPR 7,500" — mockup money format. */
export function formatNPR(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000) return `NPR ${(n / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `NPR ${(n / 1000).toFixed(1)}K`;
  return `NPR ${Math.round(n).toLocaleString("en-IN")}`;
}

/** Active teaching staff (designation mentions teacher/principal/head). */
export function countTeachers(
  staff: { role: string; status: string }[]
): number {
  return staff.filter(
    (s) => s.status === "active" && /teacher|principal|head/i.test(s.role ?? "")
  ).length;
}

/** Staff who joined on/after `since` (YYYY-MM-DD); ignores missing dates. */
export function countJoinedSince(
  staff: { joined?: string; status: string }[],
  since: string
): number {
  return staff.filter(
    (s) => s.status === "active" && s.joined && s.joined >= since
  ).length;
}
