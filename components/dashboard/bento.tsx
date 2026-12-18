"use client";

/**
 * Bento / liquid-glass building blocks for the dashboard home (approved
 * mockup). Charts are hand-drawn SVG from real series passed in by the page —
 * no chart library, no invented data: when a series is absent the sparkline
 * is simply not rendered.
 *
 * IemisCard is Admin-only (caller gates it; iemis_* docs are admin-scoped in
 * firestore.rules). SocialCard serves Admin + Teacher via the existing
 * social-client patterns; it shows connected accounts and post-queue status
 * only — follower numbers are never shown unless a platform returned them,
 * and this card does not call the analytics endpoint, so it shows none.
 */
import { useEffect, useId, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  Landmark,
  Megaphone,
  Share2,
  type LucideIcon,
} from "lucide-react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { listAttendance, listMarks } from "@/lib/data";
import type { AttendanceEntry, Class, Staff, Student } from "@/lib/data";
import { computeIemisReport, currentBsYear } from "@/lib/iemis";
import { chartTicks } from "@/lib/dashboard-stats";
import type {
  IemisCommittees,
  IemisInfrastructure,
  IemisReport,
  IemisSchoolProfile,
  SubmissionState,
} from "@/lib/iemis";
import {
  fetchAccounts,
  listPosts,
  type AccountsResponse,
} from "@/components/social/social-client";
import type { SocialPost } from "@/lib/social";
import { cn } from "@/lib/cn";

/* ------------------------------------------------------------------ shell */

export function BentoCard({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("glass-card p-5", className)} {...props}>
      {children}
    </div>
  );
}

export function CardHeading({
  title,
  sub,
  href,
  hrefLabel,
}: {
  title: string;
  sub?: string;
  href?: string;
  hrefLabel?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-base font-semibold tracking-tight text-on-surface">{title}</h2>
        {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
      </div>
      {href && (
        <Link
          href={href}
          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-2 text-sm font-medium text-primary hover:underline"
        >
          {hrefLabel ?? "View"}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ stats */

const TONES: Record<string, string> = {
  teal: "bg-teal-100/80 text-teal-800 dark:bg-teal-950/70 dark:text-teal-200",
  sky: "bg-sky-100/80 text-sky-800 dark:bg-sky-950/70 dark:text-sky-200",
  amber: "bg-amber-100/80 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200",
  violet: "bg-violet-100/80 text-violet-800 dark:bg-violet-950/70 dark:text-violet-200",
  rose: "bg-rose-100/80 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200",
};

export function BentoStat({
  icon: Icon,
  label,
  value,
  sub,
  tone = "teal",
  series,
  seriesLabel,
  chip,
  className,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
  tone?: keyof typeof TONES;
  /** Real series for a mini sparkline; omit (don't invent) when unavailable. */
  series?: number[];
  seriesLabel?: string;
  chip?: { text: string; positive: boolean };
  className?: string;
}) {
  return (
    <BentoCard className={cn("flex flex-col overflow-hidden", className)}>
      <span
        className={cn("grid h-11 w-11 place-items-center rounded-xl border border-border/60", TONES[tone])}
        aria-hidden="true"
      >
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-4 text-sm font-semibold text-on-surface">{label}</p>
      <p className="mt-1 break-words text-[32px] font-bold leading-tight tracking-tight text-on-surface">{value}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {chip && (
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-semibold",
              chip.positive
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                : "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200"
            )}
          >
            {chip.text}
          </span>
        )}
        {sub && <p className="text-xs text-muted">{sub}</p>}
      </div>
      {series && series.length > 1 && (
        <Sparkline values={series} label={seriesLabel ?? label} className="mt-auto pt-3" />
      )}
    </BentoCard>
  );
}

/* ----------------------------------------------------------------- charts */

function points(values: number[], w: number, h: number, pad = 2, zeroBaseline = false) {
  const max = Math.max(...values, 1);
  const min = zeroBaseline ? Math.min(...values, 0) : Math.min(...values);
  const span = max - min || 1;
  return values.map((v, i) => ({
    x: pad + (i / Math.max(1, values.length - 1)) * (w - pad * 2),
    y: h - pad - ((v - min) / span) * (h - pad * 2),
  }));
}

export function Sparkline({
  values,
  label,
  stroke = "#0d9488",
  className,
}: {
  values: number[];
  label: string;
  stroke?: string;
  className?: string;
}) {
  const id = useId();
  const pts = points(values, 160, 40);
  const line = pts.map((p) => `${p.x},${p.y}`).join(" ");
  return (
    <svg
      viewBox="0 0 160 40"
      className={cn("h-10 w-full", className)}
      role="img"
      aria-label={label}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.35" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`2,40 ${line} 158,40`} fill={`url(#${id})`} />
      <polyline
        points={line}
        fill="none"
        stroke={stroke}
        strokeWidth="2.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** Gradient area chart (fee collection). Values are real monthly totals. */
export function AreaChart({
  bars,
  format,
}: {
  bars: { label: string; amount: number }[];
  format: (n: number) => string;
}) {
  const id = useId();
  const W = 560;
  const H = 210;
  const pts = points(
    bars.map((b) => b.amount),
    W,
    H - 34,
    14,
    true
  );
  const smooth = pts
    .map((p, i) => {
      if (i === 0) return `M ${p.x} ${p.y}`;
      const prev = pts[i - 1];
      const cx = (prev.x + p.x) / 2;
      return `C ${cx} ${prev.y}, ${cx} ${p.y}, ${p.x} ${p.y}`;
    })
    .join(" ");
  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-52 w-full"
        role="img"
        aria-label={`Fee collection by month: ${bars
          .map((b) => `${b.label} ${format(b.amount)}`)
          .join(", ")}`}
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id={`${id}-line`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#0f766e" />
            <stop offset="100%" stopColor="#14b8a6" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line
            key={f}
            x1="14"
            x2={W - 14}
            y1={(H - 34) * f}
            y2={(H - 34) * f}
            className="stroke-border"
            strokeDasharray="3 5"
          />
        ))}
        <path d={`${smooth} L ${pts[pts.length - 1].x} ${H - 34} L ${pts[0].x} ${H - 34} Z`} fill={`url(#${id})`} />
        <path
          d={smooth}
          fill="none"
          stroke={`url(#${id}-line)`}
          strokeWidth="3"
          strokeLinecap="round"
        />
        {pts.map((p, i) => (
          <g key={i}>
            <circle cx={p.x} cy={p.y} r="4.5" fill="#fff" stroke="#0f766e" strokeWidth="2.5" />
            <text
              x={p.x}
              y={Math.max(14, p.y - 12)}
              textAnchor="middle"
              className="fill-on-surface text-[13px] font-semibold"
            >
              {bars[i].amount ? format(bars[i].amount) : ""}
            </text>
            <text x={p.x} y={H - 10} textAnchor="middle" className="fill-muted text-[13px]">
              {bars[i].label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

/** Teal bar chart (fee collection, last 7 days) — reference redesign. */
export function BarChart({
  bars,
  format,
}: {
  bars: { label: string; amount: number }[];
  format: (n: number) => string;
}) {
  const W = 560;
  const H = 220;
  const plotH = H - 44;
  const ticks = chartTicks(Math.max(...bars.map((b) => b.amount), 0));
  const max = ticks[ticks.length - 1];
  const allZero = bars.every((b) => !b.amount);
  const slot = W / bars.length;
  const barW = Math.min(44, slot * 0.55);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-56 w-full"
      role="img"
      aria-label={`Fee collection, last 7 days: ${bars.map((b) => `${b.label} ${format(b.amount)}`).join(", ")}`}
    >
      {ticks.map((t) => {
        const f = t / max;
        return (
          <g key={t}>
            <line x1="44" x2={W - 6} y1={plotH - f * (plotH - 24)} y2={plotH - f * (plotH - 24)} className="stroke-border" strokeDasharray={t === 0 ? undefined : "3 5"} />
            <text x="38" y={plotH - f * (plotH - 24) + 4} textAnchor="end" className="fill-muted text-[11px]">
              {t === 0 ? "0" : format(t).replace("NPR ", "")}
            </text>
          </g>
        );
      })}
      {allZero && (
        <text x={(W + 44) / 2} y={plotH / 2} textAnchor="middle" className="fill-muted text-[13px]">
          No fee payments in the last 7 days
        </text>
      )}
      {bars.map((b, i) => {
        const h = Math.max(2, (b.amount / max) * (plotH - 24));
        const x = 44 + i * ((W - 50) / bars.length) + ((W - 50) / bars.length - barW) / 2;
        return (
          <g key={b.label + i}>
            <rect x={x} y={plotH - h} width={barW} height={h} rx="5" fill={i === bars.length - 1 ? "#0f766e" : "#14919b"} opacity={b.amount ? 1 : 0.25} />
            {b.amount > 0 && (
              <text x={x + barW / 2} y={plotH - h - 6} textAnchor="middle" className="fill-on-surface text-[11px] font-semibold">
                {format(b.amount).replace("NPR ", "")}
              </text>
            )}
            <text x={x + barW / 2} y={H - 12} textAnchor="middle" className="fill-muted text-[12px]">
              {b.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function Donut({
  present,
  late,
  absent,
  pct,
  empty = false,
}: {
  present: number;
  late: number;
  absent: number;
  pct: number;
  empty?: boolean;
}) {
  const total = Math.max(1, present + late + absent);
  const r = 54;
  const c = 2 * Math.PI * r;
  const segments = [
    { value: present, stroke: "#0f766e" },
    { value: late, stroke: "#f59e0b" },
    { value: absent, stroke: "#f43f5e" },
  ];
  let offset = 0;
  return (
    <div
      className="relative h-36 w-36 shrink-0"
      role="img"
      aria-label={empty ? "Attendance not marked yet today" : `${pct}% present or late today (${present} present, ${late} late, ${absent} absent)`}
    >
      <svg viewBox="0 0 132 132" className="h-full w-full -rotate-90">
        <circle cx="66" cy="66" r={r} fill="none" strokeWidth="17" className="stroke-surface-muted" />
        {segments.map((s, i) => {
          const len = (s.value / total) * c;
          const el = (
            <circle
              key={i}
              cx="66"
              cy="66"
              r={r}
              fill="none"
              stroke={s.stroke}
              strokeWidth="17"
              strokeLinecap="round"
              strokeDasharray={`${Math.max(0, len - 3)} ${c - len + 3}`}
              strokeDashoffset={-offset}
            />
          );
          offset += len;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <span>
          <span className="block text-2xl font-bold tracking-tight text-on-surface">{empty ? "—" : `${pct}%`}</span>
          <span className="block text-[11px] font-medium text-muted">Present</span>
        </span>
      </div>
    </div>
  );
}

/** Small progress ring (IEMIS completeness). */
export function Ring({ pct, label }: { pct: number; label: string }) {
  const r = 40;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-24 w-24 shrink-0" role="img" aria-label={label}>
      <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90">
        <circle cx="48" cy="48" r={r} fill="none" strokeWidth="10" className="stroke-surface-muted" />
        <circle
          cx="48"
          cy="48"
          r={r}
          fill="none"
          stroke="url(#iemis-ring)"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${(pct / 100) * c} ${c}`}
        />
        <defs>
          <linearGradient id="iemis-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0f766e" />
            <stop offset="100%" stopColor="#2dd4bf" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span className="text-xl font-bold tracking-tight text-on-surface">{pct}%</span>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- schedule */

export type ScheduleItem = {
  id: string;
  time: string;
  title: string;
  detail: string;
};

export function ScheduleCard({
  items,
  href,
  emptyText,
  className,
}: {
  items: ScheduleItem[];
  href?: string;
  emptyText: string;
  className?: string;
}) {
  const bars = ["bg-teal-600", "bg-sky-500", "bg-violet-500", "bg-amber-500", "bg-rose-500"];
  return (
    <BentoCard className={className}>
      <CardHeading title="Today's Schedule" href={href} hrefLabel="View all" />
      {items.length === 0 ? (
        <p className="mt-5 flex items-start gap-2.5 text-sm text-muted">
          <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          {emptyText}
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {items.map((item, i) => (
            <li key={item.id} className="flex items-center gap-3 rounded-lg border border-border/70 bg-surface px-3 py-2.5">
              <span className={cn("h-10 w-[3px] shrink-0 rounded-full", bars[i % bars.length])} aria-hidden="true" />
              <span className="w-[4.6rem] shrink-0 text-xs font-semibold tabular-nums text-muted">
                {item.time}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-on-surface">{item.title}</span>
                {item.detail && (
                  <span className="block truncate text-xs text-muted">{item.detail}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </BentoCard>
  );
}

/* --------------------------------------------------------------- activity */

export type ActivityItem = {
  id: string;
  icon: LucideIcon;
  title: string;
  detail: string;
  when: string;
};

export function ActivityCard({
  items,
  className,
}: {
  items: ActivityItem[];
  className?: string;
}) {
  return (
    <BentoCard className={className}>
      <CardHeading title="Recent Activity" href="/dashboard/finance" hrefLabel="View all" />
      {items.length === 0 ? (
        <p className="mt-5 text-sm text-muted">
          Nothing yet — fee payments and announcements will appear here as they happen.
        </p>
      ) : (
        <ul className="mt-4 space-y-1">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.id} className="flex items-center gap-3 rounded-2xl px-2 py-2">
                <span
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-teal-100/80 text-teal-800 dark:bg-teal-950/70 dark:text-teal-200"
                  aria-hidden="true"
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-on-surface">{item.title}</span>
                  <span className="block truncate text-xs text-muted">{item.detail}</span>
                </span>
                <span className="shrink-0 text-xs text-muted">{item.when}</span>
              </li>
            );
          })}
        </ul>
      )}
    </BentoCard>
  );
}

/* ------------------------------------------------------------------ IEMIS */

type IemisState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "empty"; session: string }
  | { kind: "ready"; session: string; report: IemisReport };

async function readIemisDoc<T>(collection: string, id: string): Promise<T | null> {
  if (!db) throw new Error("Firebase is not configured.");
  const snap = await getDoc(doc(db, collection, id));
  return snap.exists() ? (snap.data() as T) : null;
}

/**
 * IEMIS completeness from lib/iemis computeIemisReport — the exact same
 * computation (session, weighted completeness, final-term default,
 * teaching-only teachers) as the IEMIS page, so the card and the page can
 * never disagree. It therefore fetches full attendance + marks itself
 * instead of reusing the dashboard's recent-attendance window. If the
 * iemis_* docs cannot be read (rules not deployed), it says so instead of
 * showing a wrong %.
 */
export function IemisCard({
  students,
  classes,
  staff,
  attendance,
  className,
}: {
  students: Student[];
  classes: Class[];
  staff: Staff[];
  attendance: AttendanceEntry[];
  className?: string;
}) {
  const [state, setState] = useState<IemisState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    const stored =
      typeof window !== "undefined" ? localStorage.getItem("iemis-session-bs") : null;
    const session = stored && /^\d{4}$/.test(stored) ? stored : String(currentBsYear());
    (async () => {
      try {
        const [profile, infrastructure, committees, flash2, marks, fullAttendance] =
          await Promise.all([
            readIemisDoc<IemisSchoolProfile>("iemis_profile", "school"),
            readIemisDoc<IemisInfrastructure>("iemis_infrastructure", session),
            readIemisDoc<IemisCommittees>("iemis_committees", session),
            readIemisDoc<SubmissionState>("iemis_submissions", `${session}-flash2`),
            listMarks().catch(() => []),
            listAttendance().catch(() => attendance),
          ]);
        if (cancelled) return;
        if (!profile && students.length === 0) {
          setState({ kind: "empty", session });
          return;
        }
        const report = computeIemisReport({
          session,
          profile,
          infrastructure,
          committees,
          finance: flash2?.finance ?? null,
          students,
          classes,
          staff,
          attendance: fullAttendance,
          marks,
        });
        setState({ kind: "ready", session, report });
      } catch {
        if (!cancelled) setState({ kind: "error" });
      }
    })();
    return () => {
      cancelled = true;
    };
    // Rows are loaded once by the page; recompute only when they arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students.length, classes.length, staff.length]);

  return (
    <BentoCard className={className}>
      <CardHeading
        title="IEMIS Completeness"
        sub={
          state.kind === "ready" || state.kind === "empty"
            ? `Government reporting · ${state.session} BS`
            : "Government reporting (CEHRD)"
        }
      />
      {state.kind === "loading" && (
        <p className="mt-5 text-sm text-muted" role="status">
          Checking IEMIS records…
        </p>
      )}
      {state.kind === "error" && (
        <div className="mt-5 space-y-3">
          <p className="text-sm text-muted">
            IEMIS records couldn&rsquo;t be read. If this is a new install, the
            Firestore rules for the IEMIS collections may not be deployed yet.
          </p>
          <Link href="/dashboard/iemis" className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-primary hover:underline">
            Open IEMIS <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      )}
      {state.kind === "empty" && (
        <div className="mt-5 space-y-3">
          <p className="flex items-start gap-2.5 text-sm text-muted">
            <Landmark className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
            Not started yet — add your school profile and students, and reporting
            completeness will be tracked here.
          </p>
          <Link href="/dashboard/iemis" className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-primary hover:underline">
            Set up IEMIS <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      )}
      {state.kind === "ready" && (
        <div className="mt-4">
          <div className="flex items-center gap-4">
            <Ring
              pct={state.report.overallPct}
              label={`IEMIS data is ${state.report.overallPct}% complete`}
            />
            <div className="min-w-0">
              <p className="font-semibold text-on-surface">
                {state.report.readyToSubmit
                  ? "Ready to submit"
                  : state.report.issues.some((i) => i.severity === "error")
                    ? "Not ready — fix validation errors"
                    : state.report.overallPct >= 60
                      ? "Almost there!"
                      : "Getting started"}
              </p>
              <p className="mt-1 text-sm text-muted">
                {state.report.issues.length
                  ? `${state.report.issues.length} item${state.report.issues.length === 1 ? "" : "s"} to review before Flash I/II submission.`
                  : "No validation issues found."}
              </p>
            </div>
          </div>
          <div
            className="mt-4 h-2.5 overflow-hidden rounded-full bg-surface-muted"
            role="progressbar"
            aria-valuenow={state.report.overallPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="IEMIS completeness"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-teal-700 to-teal-400"
              style={{ width: `${state.report.overallPct}%` }}
            />
          </div>
          <Link
            href="/dashboard/iemis"
            className="mt-4 flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] border border-border bg-surface text-sm font-semibold text-primary transition-colors hover:bg-surface-muted"
          >
            View details <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      )}
    </BentoCard>
  );
}

/* ----------------------------------------------------------------- social */

type SocialState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; accounts: AccountsResponse; posts: SocialPost[] };

const STATUS_LABEL: Record<string, string> = {
  draft: "Drafts",
  pending_approval: "Awaiting approval",
  approved: "Approved",
  scheduled: "Scheduled",
  queued: "Queued",
  publishing: "Publishing",
  published: "Published",
  partial: "Partially published",
  failed: "Failed",
};

/**
 * School social media status: connected accounts + post queue from the
 * existing /api/social/accounts route and social_posts (admin: all posts,
 * teacher: own posts — matching firestore.rules). No follower counts are
 * shown: the analytics endpoint is not called from the dashboard, and
 * numbers are never invented.
 */

const BRAND_ROWS = [
  { platform: "facebook", label: "Facebook", bg: "#1877F2", path: "M13.5 21v-7h2.4l.4-3h-2.8V9.1c0-.9.3-1.5 1.6-1.5h1.3V4.9c-.3 0-1.1-.1-2-.1-2 0-3.4 1.2-3.4 3.5V11H8.5v3H11v7h2.5Z" },
  { platform: "youtube", label: "YouTube", bg: "#FF0000", path: "M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.3 5 12 5 12 5s-6.3 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8c1.5.4 7.8.4 7.8.4s6.3 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8ZM10 15.2V8.8L15.5 12 10 15.2Z" },
  { platform: "instagram", label: "Instagram", bg: "linear-gradient(45deg,#f09433,#e6683c,#dc2743,#cc2366,#bc1888)", path: "M12 8.8A3.2 3.2 0 1 0 12 15.2 3.2 3.2 0 0 0 12 8.8Zm0-2.1a5.3 5.3 0 1 1 0 10.6 5.3 5.3 0 0 1 0-10.6Zm6.9-.3a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0ZM12 4.2c2.5 0 2.8 0 3.8.1 2.6.1 3.8 1.3 3.9 3.9 0 1 .1 1.3.1 3.8s0 2.8-.1 3.8c-.1 2.6-1.3 3.8-3.9 3.9-1 .1-1.3.1-3.8.1s-2.8 0-3.8-.1c-2.6-.1-3.8-1.3-3.9-3.9C4.2 14.8 4.2 14.5 4.2 12s0-2.8.1-3.8c.1-2.6 1.3-3.8 3.9-3.9 1-.1 1.3-.1 3.8-.1M12 2.5c-2.6 0-2.9 0-3.9.1-3.4.2-5.2 2-5.4 5.4 0 1-.1 1.3-.1 4s0 3 .1 4c.2 3.4 2 5.2 5.4 5.4 1 .1 1.3.1 3.9.1s2.9 0 3.9-.1c3.4-.2 5.2-2 5.4-5.4.1-1 .1-1.3.1-4s0-3-.1-4c-.2-3.4-2-5.2-5.4-5.4-1-.1-1.3-.1-3.9-.1Z" },
] as const;

export function SocialCard({
  isAdmin,
  className,
}: {
  isAdmin: boolean;
  className?: string;
}) {
  const [state, setState] = useState<SocialState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [accounts, posts] = await Promise.all([
          fetchAccounts(),
          listPosts(isAdmin).catch(() => [] as SocialPost[]),
        ]);
        if (!cancelled) setState({ kind: "ready", accounts, posts });
      } catch {
        if (!cancelled) setState({ kind: "error" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const connected =
    state.kind === "ready" ? state.accounts.accounts.filter((a) => a.connected) : [];
  const queue =
    state.kind === "ready"
      ? Object.entries(
          state.posts.reduce<Record<string, number>>((acc, p) => {
            acc[p.status] = (acc[p.status] ?? 0) + 1;
            return acc;
          }, {})
        ).filter(([status]) => status !== "published")
      : [];
  const published =
    state.kind === "ready" ? state.posts.filter((p) => p.status === "published").length : 0;

  return (
    <div className={cn("gradient-teal overflow-hidden rounded-2xl p-5 shadow-card", className)}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold tracking-tight">
            <Share2 className="h-5 w-5" aria-hidden="true" />
            School Social Media
          </h2>
          <p className="mt-0.5 text-xs text-teal-50/85">Stay connected with our community</p>
        </div>
        <Link
          href="/dashboard/social"
          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-2 text-sm font-semibold text-white hover:underline"
        >
          Open <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      {state.kind === "loading" && (
        <p className="mt-5 text-sm text-teal-50/90" role="status">
          Checking connected accounts…
        </p>
      )}
      {state.kind === "error" && (
        <p className="mt-5 text-sm text-teal-50/90">
          Social status couldn&rsquo;t be loaded right now. Open Social Media to
          check accounts and posts.
        </p>
      )}
      {state.kind === "ready" && (
        <ul className="mt-4 space-y-3.5">
          {BRAND_ROWS.map((brand) => {
            const account = state.accounts.accounts.find((a) => a.platform === brand.platform);
            const isConnected = Boolean(account?.connected);
            return (
              <li key={brand.platform} className="flex items-center gap-3">
                <span
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] text-white"
                  style={{ background: brand.bg }}
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor"><path d={brand.path} /></svg>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{brand.label}</span>
                  <span className="block truncate text-xs text-teal-50/85">
                    {!state.accounts.module.serverConfigured
                      ? "Server setup incomplete"
                      : isConnected
                        ? account?.displayName || account?.username || "Connected"
                        : "Not connected yet"}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-teal-100">
                  {isConnected ? (account?.tokenExpired ? "Reconnect" : "Connected") : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {state.kind === "ready" && (
        <div className="mt-4 flex flex-wrap gap-2 text-xs font-medium">
          {state.posts.length === 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1">
              <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
              {isAdmin ? "No posts yet" : "No posts of yours yet"}
            </span>
          ) : (
            <>
              {queue.map(([status, count]) => (
                <span key={status} className="rounded-full bg-white/15 px-2.5 py-1">
                  {count} {STATUS_LABEL[status] ?? status}
                </span>
              ))}
              {published > 0 && (
                <span className="rounded-full bg-white/15 px-2.5 py-1">
                  {published} Published
                </span>
              )}
              {state.posts.length >= 100 && (
                <span className="rounded-full bg-white/15 px-2.5 py-1">Latest 100 posts</span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
