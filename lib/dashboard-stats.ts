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

type StaffLike = { role: string; status: string; joined?: string };

function isTeachingDesignation(role: string): boolean {
  const r = String(role ?? "").trim().toLowerCase();
  if (!r) return false;
  if (
    /aide|assistant|account|admin|librar|peon|driver|nurse|counsel|reception|security|cleaner|cook|clerk|office|manager|coordinator/.test(r) &&
    !/principal|head\s*teacher/.test(r)
  )
    return false;
  return /teacher|principal|head|facilitator|instructor|lecturer|tutor/.test(r);
}

/**
 * Pool behind the Teachers stat card. When no active staff record carries
 * a teaching designation (designations not filled in yet), fall back to
 * all active staff so the card doesn't read 0 while people exist.
 */
function teacherPool(staff: StaffLike[]): StaffLike[] {
  const active = staff.filter((s) => s.status === "active");
  const teaching = active.filter((s) => isTeachingDesignation(s.role));
  return teaching.length ? teaching : active;
}

/** Teachers per teacherPool (teaching designations, else active staff). */
export function countTeachers(staff: StaffLike[]): number {
  return teacherPool(staff).length;
}

/** New teachers this period — same pool as countTeachers, so new ≤ total. */
export function countNewTeachers(staff: StaffLike[], since: string): number {
  return teacherPool(staff).filter((s) => s.joined && s.joined >= since).length;
}

/**
 * Y-axis ticks for the fee bar chart: 5 evenly spaced "nice" values from
 * 0 to a ceiling at/above max. All-zero data gets a 0–1,000 NPR axis
 * instead of degenerate 0/0/1/1/1 labels.
 */
export function chartTicks(max: number): number[] {
  if (!Number.isFinite(max) || max <= 0) return [0, 250, 500, 750, 1000];
  const rawStep = max / 4;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rawStep) ?? 10 * mag;
  return [0, 1, 2, 3, 4].map((i) => i * step);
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
