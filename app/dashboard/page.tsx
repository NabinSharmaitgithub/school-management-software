"use client";

/**
 * Role-appropriate dashboard home (bento / liquid-glass, approved mockup):
 * - Admin: school-wide stats, fee-collection chart, attendance donut,
 *   today's schedule, recent activity, IEMIS completeness, social status.
 * - Teacher: own classes/students/attendance, own schedule, own social
 *   posts — no finance, no IEMIS.
 * - Student/Parent: only their own linked student's summary — never
 *   school-wide money, headcounts, schedule, IEMIS or social data.
 * - Unknown role: nothing (shell already blocks; this is defence in depth).
 * Every number comes from the records loaded below; sparklines/deltas are
 * omitted rather than invented when no real series exists.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Banknote,
  CalendarCheck,
  ClipboardCheck,
  Download,
  GraduationCap,
  Megaphone,
  NotebookPen,
  Plus,
  ReceiptText,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import {
  attendanceSince,
  getStudent,
  getUserByEmail,
  listAnnouncements,
  listClasses,
  listInvoicesForStudent,
  listInvoicesHydrated,
  listPayments,
  listStaff,
  listStudents,
  listSubjects,
  getSchoolSettings,
  listTimetable,
  staffAttendanceFor,
} from "@/lib/data";
import type {
  Announcement,
  AttendanceEntry,
  Class,
  Staff,
  Student,
  TimetableEntry,
} from "@/lib/data";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { NotificationPrompt } from "@/components/dashboard/notification-preferences";
import {
  ActivityCard,
  BarChart,
  BentoCard,
  BentoStat,
  CardHeading,
  Donut,
  IemisCard,
  ScheduleCard,
  SocialCard,
  type ActivityItem,
  type ScheduleItem,
} from "@/components/dashboard/bento";
import { Alert, Button, EmptyState, Skeleton, SkeletonCards } from "@/components/ui";
import {
  addDaysToDateString, greetingForHour, invoiceTotals,
  nepalDateLabel, nepalHour, nepalWeekday, todayLocal,
} from "@/lib/utils";
import { formatNepaliDate, formatNepaliDateDevanagari } from "@/lib/nepali-date";
import { cn } from "@/lib/cn";
import {
  attendancePct,
  countNewTeachers,
  countTeachers,
  feeLast7Days,
  formatNPR,
  pctChange,
} from "@/lib/dashboard-stats";

const CURR = (n: number) =>
  n >= 100000
    ? `रु${(n / 100000).toFixed(1)}L`
    : n >= 1000
      ? `रु${(n / 1000).toFixed(1)}K`
      : `रु${Math.round(n).toLocaleString("en-IN")}`;

type View =
  | {
      kind: "admin";
      students: Student[];
      classes: Class[];
      staff: Staff[];
      attendance: AttendanceEntry[];
      feesMonth: number;
      pendingFees: number;
      invoicedMonth: number;
      paidInvoiceMonth: number;
      attToday: { present: number; late: number; absent: number } | null;
      attSeries: number[];
      feeBars: { label: string; amount: number }[];
      feesWeek: number;
      feesPrevWeek: number;
      teachers: number;
      teachersNew: number;
      attPrevPct: number | null;
      schedule: ScheduleItem[];
      activity: ActivityItem[];
    }
  | {
      kind: "teacher";
      students: number;
      classNames: string[];
      attTodayPct: number | null;
      attSeries: number[];
      myAtt: { present: number; total: number } | null;
      schedule: ScheduleItem[];
    }
  | {
      kind: "family";
      studentName: string | null;
      className: string | null;
      balance: number | null;
      attPct: number | null;
    };

const DAY_KEYS: Record<string, string> = { Sunday: "Sun", Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu", Friday: "Fri", Saturday: "Sat" };

/** Today's timetable rows (optionally only the given classes), time-ordered. */
function todaysSchedule(
  timetable: TimetableEntry[],
  classes: Class[],
  subjectNames: Record<string, string>,
  onlyClassIds?: Set<string>
): ScheduleItem[] {
  const day = DAY_KEYS[nepalWeekday()];
  const className = new Map(classes.map((c) => [c.id, `${c.name} ${c.section}`.trim()]));
  return timetable
    .filter((t) => t.day === day && (!onlyClassIds || onlyClassIds.has(t.class_id)))
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 5)
    .map((t) => ({
      id: t.id,
      time: formatTime(t.start),
      title: [className.get(t.class_id), subjectNames[t.subject_id]]
        .filter(Boolean)
        .join(" — "),
      detail: [t.room, t.teacher].filter(Boolean).join(" · "),
    }));
}

function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${suffix}`;
}

/** Present-or-late % for each of the last recorded days (real series only). */
function attendanceSeries(entries: AttendanceEntry[], maxDays = 7): number[] {
  const byDate = new Map<string, { ok: number; total: number }>();
  for (const e of entries) {
    const row = byDate.get(e.date) ?? { ok: 0, total: 0 };
    row.total += 1;
    if (e.status !== "absent") row.ok += 1;
    byDate.set(e.date, row);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-maxDays)
    .map(([, r]) => Math.round((r.ok / r.total) * 1000) / 10);
}

export default function DashboardPage() {
  const scope = useTeacherScope();
  const [role, setRole] = useState<string | null | undefined>(undefined);
  const [view, setView] = useState<View | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [error, setError] = useState("");
  const [partialError, setPartialError] = useState("");
  const [reload, setReload] = useState(0);
  const [schoolName, setSchoolName] = useState("");

  useEffect(() => {
    if (!scope.email) return;
    let cancelled = false;
    getUserByEmail(scope.email)
      .then((u) => {
        if (!cancelled) setRole(u?.role ?? null);
      })
      .catch(() => {
        if (!cancelled) setRole(null);
      });
    return () => {
      cancelled = true;
    };
  }, [scope.email]);

  useEffect(() => {
    getSchoolSettings()
      .then((s) => setSchoolName(s.school_name?.trim() ?? ""))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!scope.ready || !scope.email || role === undefined) return;
    if (role !== "Admin" && role !== "Teacher" && role !== "Student" && role !== "Parent") {
      setError("Your account has no recognised role yet. Contact your school administrator to activate access.");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const todayStr = todayLocal(); // Asia/Kathmandu, not UTC/browser TZ
        const monthStr = todayStr.slice(0, 7);
        const since30 = addDaysToDateString(todayStr, -29);
        const since13 = addDaysToDateString(todayStr, -13);

        const anns = await listAnnouncements().catch((e: Error) => {
          if (!cancelled) setPartialError(`Announcements could not be loaded: ${e.message}`);
          return [] as Announcement[];
        });
        if (!cancelled) {
          setAnnouncements(
            anns
              .filter((a) => !a.draft)
              .filter((a) =>
                role === "Student" || role === "Parent"
                  ? a.audience === "all" || a.audience === "parents" || a.audience === "class"
                  : true
              )
              .slice(0, 5)
          );
        }

        if (role === "Admin") {
          const [students, classes, payments, staff, invs, att, timetable, subjects] =
            await Promise.all([
              listStudents(),
              listClasses(),
              listPayments(),
              listStaff(),
              listInvoicesHydrated(),
              attendanceSince(since13),
              listTimetable().catch((e: Error) => { if (!cancelled) setPartialError(`Timetable could not be loaded: ${e.message}`); return [] as TimetableEntry[]; }),
              listSubjects().catch((e: Error) => { if (!cancelled) setPartialError(`Subjects could not be loaded: ${e.message}`); return []; }),
            ]);
          const todays = att.filter((a) => a.date === todayStr);
          const feeBars = feeLast7Days(payments, todayStr);
          const feesWeek = feeBars.reduce((sum, d) => sum + d.amount, 0);
          const feesPrevWeek = feeLast7Days(payments, addDaysToDateString(todayStr, -7))
            .reduce((sum, d) => sum + d.amount, 0);
          const academicStart = `${Number(monthStr.slice(0, 4)) - (Number(monthStr.slice(5, 7)) >= 4 ? 0 : 1)}-04-01`;
          const prevDay = att.filter((a) => a.date === addDaysToDateString(todayStr, -1));
          const attPrevPct = prevDay.length
            ? attendancePct(
                prevDay.filter((a) => a.status === "present").length,
                prevDay.filter((a) => a.status === "late").length,
                prevDay.filter((a) => a.status === "absent").length
              )
            : null;
          const monthInvoices = invs.filter((i) => i.month === monthStr);
          const studentName = new Map(students.map((s) => [s.id, s.name]));
          const activity: ActivityItem[] = [
            ...payments.slice(0, 4).map((p) => ({
              id: `pay-${p.id}`,
              icon: Wallet,
              title: "Fee payment received",
              detail: [studentName.get(p.student_id), CURR(Number(p.amount) || 0), p.description]
                .filter(Boolean)
                .join(" · "),
              when: timeAgo(p.date),
              date: p.date,
            })),
            ...anns
              .filter((a) => !a.draft)
              .slice(0, 3)
              .map((a) => ({
                id: `ann-${a.id}`,
                icon: Megaphone,
                title: a.title,
                detail: `Announcement · ${a.author}`,
                when: timeAgo(a.date),
                date: a.date,
              })),
          ]
            .sort((a, b) => b.date.localeCompare(a.date))
            .slice(0, 4)
            .map(({ date: _date, ...item }) => item);
          if (cancelled) return;
          setView({
            kind: "admin",
            students,
            classes,
            staff,
            attendance: att,
            feesMonth: payments
              .filter((p) => p.date.startsWith(monthStr))
              .reduce((s, p) => s + (Number(p.amount) || 0), 0),
            pendingFees: invoiceTotals(monthInvoices).balance,
            invoicedMonth: invoiceTotals(monthInvoices).payable,
            paidInvoiceMonth: invoiceTotals(monthInvoices).paid,
            attToday: todays.length
              ? {
                  present: todays.filter((a) => a.status === "present").length,
                  late: todays.filter((a) => a.status === "late").length,
                  absent: todays.filter((a) => a.status === "absent").length,
                }
              : null,
            attSeries: attendanceSeries(att),
            feeBars,
            feesWeek,
            feesPrevWeek,
            teachers: countTeachers(staff),
            teachersNew: countNewTeachers(staff, academicStart),
            attPrevPct,
            schedule: todaysSchedule(
              timetable,
              classes,
              Object.fromEntries(subjects.map((s) => [s.id, s.name]))
            ),
            activity,
          });
        } else if (role === "Teacher") {
          const mine = new Set([...scope.classIds, ...Object.keys(scope.subjectByClass)]);
          const [students, classes, staff, att, timetable, subjects] = await Promise.all([
            listStudents(),
            listClasses(),
            listStaff(),
            attendanceSince(since13),
            listTimetable().catch((e: Error) => { if (!cancelled) setPartialError(`Timetable could not be loaded: ${e.message}`); return [] as TimetableEntry[]; }),
            listSubjects().catch((e: Error) => { if (!cancelled) setPartialError(`Subjects could not be loaded: ${e.message}`); return []; }),
          ]);
          const myClasses = classes
            .filter((c) => mine.has(c.id))
            .sort((a, b) => `${a.name} ${a.section}`.localeCompare(`${b.name} ${b.section}`));
          const myAttEntries = att.filter((a) => mine.has(a.class_id));
          const todays = myAttEntries.filter((a) => a.date === todayStr);
          const me = staff.find((s) => s.email === scope.email);
          const recs = me ? await staffAttendanceFor(me.id, monthStr).catch(() => []) : [];
          if (cancelled) return;
          setView({
            kind: "teacher",
            students: students.filter((s) => mine.has(s.class_id)).length,
            classNames: myClasses.map((c) => `${c.name} ${c.section}`.trim()),
            attTodayPct: todays.length
              ? Math.round((todays.filter((a) => a.status !== "absent").length / todays.length) * 100)
              : null,
            attSeries: attendanceSeries(myAttEntries),
            myAtt: recs.length
              ? { present: recs.filter((r) => r.status !== "absent").length, total: recs.length }
              : null,
            schedule: todaysSchedule(
              timetable,
              classes,
              Object.fromEntries(subjects.map((s) => [s.id, s.name])),
              mine
            ),
          });
        } else {
          // Student / Parent: resolve the linked student, show only theirs.
          const profile = await getUserByEmail(scope.email!);
          const childIds = [...new Set([...(profile?.student_ids ?? []), ...(profile?.student_id ? [profile.student_id] : [])])];
          if (!childIds.length) {
            if (!cancelled)
              setView({ kind: "family", studentName: null, className: null, balance: null, attPct: null });
            return;
          }
          const [students, classes, invoiceLists, att] = await Promise.all([
            Promise.all(childIds.map((id) => getStudent(id))),
            listClasses(),
            Promise.all(childIds.map((id) => listInvoicesForStudent(id))),
            attendanceSince(since30),
          ]);
          const student = students.find(Boolean) ?? null;
          const mine = invoiceLists.flat();
          const myAtt = att.filter((a: AttendanceEntry) => childIds.includes(a.student_id));
          const cls = classes.find((c) => c.id === student?.class_id);
          if (cancelled) return;
          setView({
            kind: "family",
            studentName: students.filter(Boolean).map((x) => x!.name).join(", ") || null,
            className: cls ? `${cls.name} ${cls.section}`.trim() : null,
            balance: invoiceTotals(mine).balance,
            attPct: myAtt.length
              ? Math.round((myAtt.filter((a) => a.status !== "absent").length / myAtt.length) * 100)
              : null,
          });
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message || "Could not load the dashboard.");
      }
    })();
    return () => {
      cancelled = true;
    };
    // scope object identity changes per render in the hook; depend on fields.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.ready, scope.email, scope.classIds.join(","), role, reload]);

  const greeting = greetingForHour(nepalHour());
  const firstName = scope.email
    ? scope.email.split("@")[0].replace(/[._-]+/g, " ").split(" ")[0]
    : "";
  const todayLabel = nepalDateLabel();
  const nepaliDate = formatNepaliDate();
  const nepaliDateDevanagari = formatNepaliDateDevanagari();

  if (error)
    return (
      <div className="space-y-3">
        <Alert message={error} type="error" />
        <Button onClick={() => { setError(""); setView(null); setReload((r) => r + 1); }}>Retry</Button>
      </div>
    );

  if (!view) {
    return (
      <div className="space-y-6" role="status" aria-label="Loading dashboard">
        <div className="space-y-2">
          <Skeleton className="h-10 w-80 max-w-full" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <SkeletonCards count={4} />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Skeleton className="h-72 lg:col-span-2" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }

  const primaryAction =
    view.kind === "admin"
      ? { href: "/dashboard/students/new", label: "Add Student", icon: Plus }
      : view.kind === "teacher"
        ? { href: "/dashboard/attendance", label: "Mark Attendance", icon: CalendarCheck }
        : { href: "/dashboard/my-fees", label: "My Fees", icon: ReceiptText };
  const PrimaryIcon = primaryAction.icon;

  return (
    <div className="space-y-5">
      {partialError && <Alert message={partialError} type="error" />}
      <div className="flex flex-wrap items-start justify-between gap-4 pt-1">
        <div className="min-w-0">
          <h1 className="text-[28px] font-bold leading-tight tracking-tight text-on-surface">
            {greeting}
            {firstName && (
              <>
                , <span className="capitalize">{firstName}</span>
              </>
            )}{" "}
            <span aria-hidden="true">👋</span>
          </h1>
          <p className="mt-1 text-sm text-muted">
            {view.kind === "admin"
              ? `Here's what's happening at ${schoolName || "your school"} today.`
              : view.kind === "teacher"
                ? "Your classes and attendance for today."
                : "Your summary at a glance."}
          </p>
          <p className="mt-0.5 text-sm text-muted">
            {todayLabel}
            {nepaliDate && (
              <>
                {" · "}
                <span className="font-medium text-on-surface-v2">
                  {nepaliDateDevanagari} ({nepaliDate})
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2.5">
          {view.kind === "admin" && (
            <Link
              href="/dashboard/admin-settings?tab=Backup"
              className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-muted"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export
            </Link>
          )}
          <Link
            href={primaryAction.href}
            className="btn-gradient inline-flex min-h-11 items-center gap-2 rounded-[10px] px-4 py-2.5 text-sm font-semibold"
          >
            <PrimaryIcon className="h-4 w-4" aria-hidden="true" />
            {primaryAction.label}
          </Link>
        </div>
      </div>

      <NotificationPrompt />

      {view.kind === "admin" && <AdminView view={view} />}
      {view.kind === "teacher" && <TeacherView view={view} />}
      {view.kind === "family" && <FamilyView view={view} />}

      <Announcements items={announcements} />
    </div>
  );
}

function AdminView({ view }: { view: Extract<View, { kind: "admin" }> }) {
  const att = view.attToday;
  const attTotal = att ? att.present + att.late + att.absent : 0;
  const attPct = att ? attendancePct(att.present, att.late, att.absent) : null;
  const attDelta =
    attPct !== null && view.attPrevPct !== null
      ? Math.round((attPct - view.attPrevPct) * 10) / 10
      : null;
  const feeDelta = pctChange(view.feesWeek, view.feesPrevWeek);
  const activeStudents = view.students.filter((s) => !s.archived && !s.graduated).length;

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <BentoStat
          icon={Users}
          label="Total Students"
          value={activeStudents.toLocaleString("en-IN")}
          sub={`across ${view.classes.length} classes`}
          tone="teal"
        />
        <BentoStat
          icon={UserRound}
          label="Teachers"
          value={view.teachers.toLocaleString("en-IN")}
          chip={
            view.teachersNew > 0
              ? { text: `↑ ${view.teachersNew} new`, positive: true }
              : undefined
          }
          sub="this academic year"
          tone="sky"
        />
        <BentoStat
          icon={CalendarCheck}
          label="Attendance Today"
          value={attPct === null ? "—" : `${attPct}%`}
          chip={
            attDelta !== null
              ? {
                  text: `${attDelta >= 0 ? "↑" : "↓"} ${Math.abs(attDelta)}%`,
                  positive: attDelta >= 0,
                }
              : undefined
          }
          sub={att ? `${(att.present + att.late).toLocaleString("en-IN")} present` : "Not marked yet"}
          tone="amber"
        />
        <BentoStat
          icon={Banknote}
          label="Fees Collected"
          value={formatNPR(view.feesMonth)}
          chip={
            feeDelta !== null
              ? {
                  text: `${feeDelta >= 0 ? "↑" : "↓"} ${Math.abs(feeDelta)}%`,
                  positive: feeDelta >= 0,
                }
              : undefined
          }
          sub={
            view.invoicedMonth > 0
              ? `of ${formatNPR(view.invoicedMonth)} expected this month`
              : "this month"
          }
          tone="teal"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-12">
        <BentoCard className="lg:col-span-2 xl:col-span-5">
          <CardHeading
            title="Fee Collection"
            sub="Last 7 days"
            href="/dashboard/finance"
            hrefLabel="View report"
          />
          <div className="mt-2">
            <BarChart bars={view.feeBars} format={formatNPR} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-teal-700" aria-hidden="true" />
              This week
            </span>
            <span className="font-medium text-on-surface-v2">
              {formatNPR(view.feesWeek)} collected
            </span>
            <span className="ml-auto">
              {view.pendingFees
                ? `${formatNPR(view.pendingFees)} pending this month`
                : "Nothing pending this month"}
            </span>
          </div>
        </BentoCard>

        <BentoCard className="xl:col-span-4">
          <CardHeading title="Attendance Today" href="/dashboard/attendance" hrefLabel="Open" />
          {/* Donut always renders (reference layout); unmarked = muted
              empty ring, zero legend, and the mark prompt below. */}
          <div className="mt-4 flex flex-wrap items-center gap-5">
            <Donut
              present={att?.present ?? 0}
              late={att?.late ?? 0}
              absent={att?.absent ?? 0}
              pct={attPct ?? 0}
              empty={!attTotal}
            />
            <ul className="min-w-32 flex-1 space-y-2.5 text-sm">
              <LegendDot className="bg-teal-700" label="Present" value={att?.present ?? 0} total={attTotal} />
              <LegendDot className="bg-rose-500" label="Absent" value={att?.absent ?? 0} total={attTotal} />
              <LegendDot className="bg-amber-500" label="Late" value={att?.late ?? 0} total={attTotal} />
            </ul>
          </div>
          <p className="mt-5 rounded-lg bg-surface-muted px-3 py-2.5 text-center text-sm font-medium text-on-surface-v2">
            {attTotal
              ? `${((att?.present ?? 0) + (att?.late ?? 0)).toLocaleString("en-IN")} of ${attTotal.toLocaleString("en-IN")} students marked present`
              : "Attendance hasn't been marked yet today"}
          </p>
          {!attTotal && (
            <p className="mt-3 text-center text-sm text-muted">
              <Link href="/dashboard/attendance" className="font-semibold text-primary hover:underline">
                Mark attendance
              </Link>
            </p>
          )}
        </BentoCard>
        <ScheduleCard
          items={view.schedule}
          href="/dashboard/timetable"
          emptyText="No classes on today's timetable — add periods in Timetable and they'll show here."
          className="xl:col-span-3"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <ActivityCard items={view.activity} />
        <IemisCard
          students={view.students}
          classes={view.classes}
          staff={view.staff}
          attendance={view.attendance}
        />
        <SocialCard isAdmin className="md:col-span-2 xl:col-span-1" />
      </div>
    </>
  );
}

function QuickLink({
  href,
  icon: Icon,
  label,
}: {
  href: string;
  icon: typeof Plus;
  label: string;
}) {
  return (
    <Link
      href={href}
      className="glass-inset inline-flex min-h-11 items-center justify-center gap-1.5 px-3 text-sm font-medium text-on-surface-v2 transition-colors hover:text-primary"
    >
      <Icon className="h-4 w-4" aria-hidden="true" /> {label}
    </Link>
  );
}

function LegendDot({
  className,
  label,
  value,
  total,
}: {
  className: string;
  label: string;
  value: number;
  total: number;
}) {
  return (
    <li className="flex items-center gap-2">
      <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", className)} aria-hidden="true" />
      <span className="text-muted">{label}</span>
      <span className="ml-auto pl-3 font-semibold tabular-nums text-on-surface">
        {value.toLocaleString()}
        <span className="ml-1.5 text-xs font-normal text-muted">
          {total ? `${Math.round((value / total) * 1000) / 10}%` : ""}
        </span>
      </span>
    </li>
  );
}

function TeacherView({ view }: { view: Extract<View, { kind: "teacher" }> }) {
  if (view.classNames.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title="No classes assigned yet"
        description="Ask an admin to assign you as a class or subject teacher, and your classes will appear here."
      />
    );
  }
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <BentoStat
          icon={Users}
          label="My Students"
          value={view.students.toLocaleString()}
          sub={view.classNames.join(", ")}
          tone="teal"
        />
        <BentoStat
          icon={GraduationCap}
          label="My Classes"
          value={String(view.classNames.length)}
          sub={view.classNames.join(", ")}
          tone="sky"
        />
        <BentoStat
          icon={CalendarCheck}
          label="Class Attendance Today"
          value={view.attTodayPct === null ? "—" : `${view.attTodayPct}%`}
          sub={view.attTodayPct === null ? "Not marked yet" : "Present or late"}
          tone="amber"
          series={view.attSeries}
          seriesLabel={`Your classes' attendance percentage over the last ${view.attSeries.length} recorded days: ${view.attSeries.join(", ")}`}
        />
        <BentoStat
          icon={ClipboardCheck}
          label="My Attendance (Month)"
          value={view.myAtt ? `${view.myAtt.present}/${view.myAtt.total}` : "—"}
          sub={view.myAtt ? "Days present" : "No records yet"}
          tone="violet"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <ScheduleCard
          items={view.schedule}
          emptyText="No periods for your classes on today's timetable."
          className="lg:col-span-2"
        />
        <SocialCard isAdmin={false} />
      </div>

      <BentoCard>
        <CardHeading title="Today" sub="Quick actions for your classes" />
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Link
            href="/dashboard/attendance"
            className="btn-gradient inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold"
          >
            <CalendarCheck className="h-4 w-4" aria-hidden="true" /> Mark Attendance
          </Link>
          <QuickLink href="/dashboard/my-class" icon={Users} label="My Class" />
          <QuickLink href="/dashboard/marks" icon={NotebookPen} label="Enter Marks" />
        </div>
      </BentoCard>
    </>
  );
}

function FamilyView({ view }: { view: Extract<View, { kind: "family" }> }) {
  if (!view.studentName) {
    return (
      <EmptyState
        icon={GraduationCap}
        title="No student linked yet"
        description="Your account isn't linked to a student record yet. Please contact the school office so they can connect it."
      />
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <BentoStat
        icon={GraduationCap}
        label="Student"
        value={view.studentName}
        sub={view.className ?? undefined}
        tone="teal"
      />
      <BentoStat
        icon={CalendarCheck}
        label="Attendance (Last 30 Days)"
        value={view.attPct === null ? "—" : `${view.attPct}%`}
        sub={view.attPct === null ? "No records yet" : "Present or late"}
        tone="amber"
      />
      <BentoStat
        icon={ReceiptText}
        label="Outstanding Fees"
        value={view.balance === null ? "—" : CURR(view.balance)}
        sub={view.balance ? "See My Fees for the statement" : "All clear"}
        tone={view.balance ? "rose" : "teal"}
      />
    </div>
  );
}

function Announcements({ items }: { items: Announcement[] }) {
  return (
    <BentoCard>
      <h2 className="flex items-center gap-2 font-semibold tracking-tight text-on-surface">
        <Megaphone className="h-5 w-5 text-primary" aria-hidden="true" />
        Recent Announcements
      </h2>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No announcements yet.</p>
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {items.map((a) => (
            <li key={a.id} className="glass-inset p-4">
              <p className="text-sm font-semibold text-on-surface">{a.title}</p>
              {a.body && <p className="mt-1 line-clamp-2 text-sm text-muted">{a.body}</p>}
              <p className="mt-2 text-xs text-muted">
                {timeAgo(a.date)} · {a.author}
              </p>
            </li>
          ))}
        </ul>
      )}
    </BentoCard>
  );
}

function timeAgo(date: string): string {
  const days = Math.floor((Date.now() - new Date(date).getTime()) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "1 day ago";
  return `${days} days ago`;
}
