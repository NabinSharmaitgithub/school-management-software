export type ClassValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | ClassValue[]
  | Record<string, unknown>;

/** Tiny clsx-style class combiner (no dependency). */
export function cn(...inputs: ClassValue[]): string {
  const out: string[] = [];
  for (const input of inputs) {
    if (!input && input !== 0) continue;
    if (typeof input === "string" || typeof input === "number") {
      out.push(String(input));
    } else if (Array.isArray(input)) {
      const nested = cn(...input);
      if (nested) out.push(nested);
    } else if (typeof input === "object") {
      for (const [key, value] of Object.entries(input)) {
        if (value) out.push(key);
      }
    }
  }
  return out.join(" ");
}

/* ------------------------------------------------------------------ */
/* Pure logic helpers (unit-tested in lib/logic.test.ts)               */
/* ------------------------------------------------------------------ */

export const SCHOOL_TIME_ZONE = "Asia/Kathmandu";

/** Calendar date (YYYY-MM-DD) of `date` in Asia/Kathmandu, not UTC.
 *  `toISOString().slice(0,10)` is wrong near midnight local time (UTC+5:45). */
export function localDateString(date: Date = new Date(), timeZone: string = SCHOOL_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function todayLocal(): string {
  return localDateString(new Date());
}

/** Current month "YYYY-MM" in Asia/Kathmandu. */
export function currentMonthLocal(): string {
  return todayLocal().slice(0, 7);
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

export function isDateString(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [, y, mo, d] = m.map(Number) as unknown as number[];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

export function daysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

/** Add days to a YYYY-MM-DD string using pure calendar arithmetic (no TZ shift). */
export function addDaysToDateString(iso: string, days: number): string {
  const m = DATE_RE.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return d.toISOString().slice(0, 10); // safe: constructed in UTC at midnight
}

/** Whole days from `from` to `to` (both YYYY-MM-DD); negative if `to` is earlier. */
export function daysBetweenDateStrings(from: string, to: string): number {
  const a = DATE_RE.exec(from);
  const b = DATE_RE.exec(to);
  if (!a || !b) return 0;
  const ms =
    Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3])) -
    Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  return Math.round(ms / 86400000);
}

/** Shift a "YYYY-MM" month by delta months. Integer arithmetic only,
 *  so Jan 31 -> Feb never overflows into March. */
export function shiftMonth(month: string, delta: number): string {
  const m = MONTH_RE.exec(month);
  if (!m) return month;
  const total = Number(m[1]) * 12 + (Number(m[2]) - 1) + delta;
  const y = Math.floor(total / 12);
  const mo = (total % 12) + 1;
  return `${y}-${String(mo).padStart(2, "0")}`;
}

/** Last `count` months ending at `endMonth` (default: current local month), newest first. */
export function monthOptions(count: number, endMonth: string = currentMonthLocal()): string[] {
  return Array.from({ length: count }, (_, i) => shiftMonth(endMonth, -i));
}

/** Due date for an invoice month: `day` of that month, clamped to the month's length. */
export function dueDateForMonth(month: string, day = 10): string {
  const m = MONTH_RE.exec(month);
  if (!m) return month;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Math.min(Math.max(1, day), daysInMonth(y, mo));
  return `${m[1]}-${m[2]}-${String(d).padStart(2, "0")}`;
}

/* ---------------- Academic year ----------------
 * Canonical form: "2026-27" (start year, hyphen, 2-digit end year).
 * School session runs April–March (see admin settings session_start
 * 2025-04-01 / session_end 2026-03-31), so Apr 2026–Mar 2027 = "2026-27".
 * Legacy inputs tolerated: "2026 - 2027", "2026-2027", "2026/27",
 * "2026–27", and a bare "2026" (treated as the year starting in 2026).
 */

export function canonicalAcademicYear(startYear: number): string {
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

/** Start year of an academic-year string in any legacy format, or null. */
export function parseAcademicYearStart(input: unknown): number | null {
  if (typeof input !== "string") return null;
  const m = /(\d{4})\s*(?:[-/–—]\s*(\d{2,4}))?/.exec(input.trim());
  if (!m) return null;
  const start = Number(m[1]);
  if (m[2]) {
    const endRaw = Number(m[2]);
    const end = m[2].length === 2 ? Math.floor(start / 100) * 100 + endRaw : endRaw;
    // A range whose end is not start+1 (allowing century wrap) is not an AY.
    const expected = start + 1;
    if (end !== expected && end !== expected - 100) return null;
  }
  return start;
}

/** Canonical "2026-27" for any legacy academic-year string, or null if unparseable. */
export function normalizeAcademicYear(input: unknown): string | null {
  const start = parseAcademicYearStart(input);
  return start === null ? null : canonicalAcademicYear(start);
}

export function academicYearsEqual(a: unknown, b: unknown): boolean {
  const sa = parseAcademicYearStart(a);
  const sb = parseAcademicYearStart(b);
  return sa !== null && sa === sb;
}

/** Academic year containing a "YYYY-MM" month (April start). */
export function academicYearForMonth(month: string): string {
  const m = MONTH_RE.exec(month);
  if (!m) return canonicalAcademicYear(new Date().getFullYear());
  const y = Number(m[1]);
  const mo = Number(m[2]);
  return canonicalAcademicYear(mo >= 4 ? y : y - 1);
}

export function currentAcademicYear(): string {
  return academicYearForMonth(currentMonthLocal());
}

/* ---------------- Fee frequency ----------------
 * Monthly: every month. Quarterly: first month of each quarter of the
 * academic year (Apr, Jul, Oct, Jan). Annual: first month (April).
 */

export type FeeFrequency = "Monthly" | "Quarterly" | "Annual";

export function isFeeDueInMonth(frequency: string, month: string): boolean {
  const m = MONTH_RE.exec(month);
  if (!m) return false;
  const mo = Number(m[2]);
  // Offset from April (academic-year start): Apr=0 … Mar=11.
  const offset = (mo - 4 + 12) % 12;
  switch (frequency) {
    case "Quarterly":
      return offset % 3 === 0;
    case "Annual":
      return offset === 0;
    case "Monthly":
    default:
      return true;
  }
}

export function feeItemsForMonth<T extends { frequency: string }>(fees: T[], month: string): T[] {
  return fees.filter((f) => isFeeDueInMonth(f.frequency, month));
}

/** Deterministic invoice doc id: one invoice per student + month + fee structure. */
export function invoiceIdFor(studentId: string, month: string, feeStructureId: string): string {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, "_");
  return `inv_${clean(studentId)}_${clean(month)}_${clean(feeStructureId)}`;
}

/* ---------------- Grades ----------------
 * Bands are lower-bound only, so there are no gaps: 89.5 is an A, not an F.
 * (components/ui GRADE_BANDS has min/max gaps — prefer these helpers.)
 */

export const GRADE_BANDS = [
  { grade: "A+", min: 90, gpa: 4.0 },
  { grade: "A", min: 85, gpa: 3.7 },
  { grade: "B+", min: 80, gpa: 3.3 },
  { grade: "B", min: 75, gpa: 3.0 },
  { grade: "C+", min: 70, gpa: 2.7 },
  { grade: "C", min: 65, gpa: 2.3 },
  { grade: "D", min: 60, gpa: 1.0 },
  { grade: "F", min: 0, gpa: 0.0 },
] as const;

function bandFor(pct: number) {
  const p = Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
  return GRADE_BANDS.find((b) => p >= b.min) ?? GRADE_BANDS[GRADE_BANDS.length - 1];
}

export function gradeFor(pct: number): string {
  return bandFor(pct).grade;
}

export function gpaFor(pct: number): number {
  return bandFor(pct).gpa;
}

/** Finite number or fallback — keeps NaN out of totals/percentages. */
export function num(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** Percentage capped to 0–100, NaN-safe. */
export function cappedPct(part: number, whole: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return 0;
  return Math.min(100, Math.max(0, (part / whole) * 100));
}

/** Hour (0-23) in Asia/Kathmandu — greeting must not follow browser TZ. */
export function nepalHour(date: Date = new Date()): number {
  const part = new Intl.DateTimeFormat("en-GB", {
    timeZone: SCHOOL_TIME_ZONE, hour: "2-digit", hour12: false,
  }).formatToParts(date).find((p) => p.type === "hour")?.value ?? "0";
  return Number(part) % 24;
}
export function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
/** Weekday name in Asia/Kathmandu, e.g. "Thursday". */
export function nepalWeekday(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: SCHOOL_TIME_ZONE, weekday: "long" }).format(date);
}
/** Long Nepal date label, e.g. "Thursday, 18 December 2026". */
export function nepalDateLabel(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: SCHOOL_TIME_ZONE, weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(date);
}
/** "2026-12" -> "December 2026" without browser-TZ month shift. */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(y, m - 1, 1)));
}
/** Attendance %: late counts as attended, everywhere. Null = no records. */
export function attendancePct(present: number, late: number, total: number): number | null {
  if (total <= 0) return null;
  return cappedPct(present + late, total);
}
/** Invoice balance (Total Due). Void invoices owe nothing. */
export function invoiceBalance(inv: { payable: number; paid: number; status?: string }): number {
  if (inv.status === "VOID") return 0;
  return Math.max(0, num(inv.payable) - num(inv.paid));
}
export function invoiceTotals(invs: { payable: number; paid: number; status?: string }[]) {
  const live = invs.filter((i) => i.status !== "VOID");
  return {
    payable: live.reduce((s, i) => s + num(i.payable), 0),
    paid: live.reduce((s, i) => s + num(i.paid), 0),
    balance: live.reduce((s, i) => s + invoiceBalance(i), 0),
  };
}
/** Competition rank among students WITH marks; null pct = unranked. */
export function rankFor(pct: number | null, allPcts: (number | null)[]): { rank: number; of: number } | null {
  const scored = allPcts.filter((p): p is number => p != null && Number.isFinite(p));
  if (pct == null || !Number.isFinite(pct) || scored.length === 0) return null;
  return { rank: scored.filter((p) => p > pct).length + 1, of: scored.length };
}
export type ResultLabel = "PASS" | "FAIL" | "NO MARKS";
export function resultLabel(pct: number | null, passMark: number): ResultLabel {
  if (pct == null || !Number.isFinite(pct)) return "NO MARKS";
  return pct >= passMark ? "PASS" : "FAIL";
}
/** Insurance/permit state from a YYYY-MM-DD expiry vs Nepal today. */
export function expiryState(expiry: string | undefined | null, today = todayLocal()):
  { kind: "none" | "expired" | "soon" | "valid"; days: number | null } {
  if (!expiry || !isDateString(expiry)) return { kind: "none", days: null };
  const days = daysBetweenDateStrings(today, expiry);
  if (days < 0) return { kind: "expired", days };
  if (days <= 60) return { kind: "soon", days };
  return { kind: "valid", days };
}

/* ---- Bulk marks switch logic (pure, tested) ---- */
export interface BulkMarkRow {
  student_id: string; student_name: string; roll: string;
  obtained: string; practical: string; remarks: string;
  status: "marked" | "absent" | "exempt"; published: boolean;
}
export function blankBulkRow(s: { id: string; name: string; roll?: string }): BulkMarkRow {
  return { student_id: s.id, student_name: s.name, roll: s.roll ?? "", obtained: "", practical: "", remarks: "", status: "marked", published: false };
}
/**
 * Rebuild rows for a new class/subject/term selection from scratch.
 * Students without an existing mark for THIS selection get blank rows —
 * previous selection values never leak across a switch.
 */
export function buildBulkRows(
  students: { id: string; name: string; roll?: string }[],
  existing: { student_id: string; marks_obtained?: number; practical_marks?: number; remarks?: string; status?: string; published?: boolean }[]
): BulkMarkRow[] {
  const byId = new Map(existing.map((m) => [m.student_id, m]));
  return students.map((s) => {
    const m = byId.get(s.id);
    if (!m) return blankBulkRow(s);
    return {
      ...blankBulkRow(s),
      obtained: m.marks_obtained != null ? String(m.marks_obtained) : "",
      practical: m.practical_marks != null ? String(m.practical_marks) : "",
      remarks: m.remarks ?? "",
      status: m.status === "absent" || m.status === "exempt" ? m.status : "marked",
      published: !!m.published,
    };
  });
}
/** CSV header detection. "Remarks" must never match the marks column. */
export function detectCsvColumns(header: string[]): { roll: number; name: number; marks: number; practical: number; remarks: number } {
  const h = header.map((c) => c.trim().toLowerCase());
  const remarks = h.findIndex((c) => /remark|note|comment/.test(c));
  const find = (re: RegExp) => h.findIndex((c, i) => i !== remarks && re.test(c));
  return {
    roll: find(/roll|admission|id/),
    name: find(/name|student/),
    marks: find(/^(marks?|score|obtained|theory)$|marks obtained|obtained marks|theory marks?/),
    practical: find(/practical/),
    remarks,
  };
}
/** Parse admin grade-band rows ("90-100") into descending bands. */
export function parseGradeBands(rows: { grade: string; range: string; gpa?: number }[]):
  { grade: string; min: number; gpa: number }[] {
  const bands = rows.map((r) => {
    const nums = (r.range.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
    return { grade: r.grade.trim(), min: nums.length ? Math.min(...nums) : NaN, gpa: num(r.gpa) };
  }).filter((b) => b.grade && Number.isFinite(b.min));
  return bands.sort((a, b) => b.min - a.min);
}
export function gradeFromBands(pct: number, bands: { grade: string; min: number; gpa: number }[]):
  { grade: string; gpa: number } | null {
  if (!bands.length || !Number.isFinite(pct)) return null;
  const band = bands.find((b) => pct >= b.min) ?? bands[bands.length - 1];
  return { grade: band.grade, gpa: band.gpa };
}

/** Filename-safe fragment: strips path separators/illegal chars, collapses
 *  whitespace to dashes. Keeps unicode letters (Nepali names stay readable). */
export function safeFilenamePart(value: string | null | undefined, fallback = "file"): string {
  const cleaned = (value ?? "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || fallback;
}

/** Money for jsPDF built-in fonts (helvetica has no Devanagari glyphs, so
 *  the UI's रु renders as garbage in PDFs — use ASCII "Rs." there). */
export function pdfMoney(n: number): string {
  return `Rs. ${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}
