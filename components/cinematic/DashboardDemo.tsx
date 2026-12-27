"use client";

/**
 * Real-code Academix dashboard demonstration for the landing page.
 * Mirrors the live app's shell (grouped sidebar, cream/teal tokens,
 * stat cards, fee chart, attendance donut, schedule) with isolated
 * fictional data. Simulated interactions only — attendance toggles,
 * invoice payment and mark editing change local state and nothing else.
 */
import { useMemo, useState } from "react";
import {
  BarChart3,
  CalendarCheck2,
  ClipboardList,
  FileBarChart2,
  GraduationCap,
  LayoutDashboard,
  ReceiptText,
  Users,
  Wallet,
} from "lucide-react";
import type { FeatureKey } from "./scenes";
import {
  DEMO_ATTENDANCE,
  DEMO_FEE_BARS,
  DEMO_MARKS,
DEMO_REPORT_ROWS,
  DEMO_SCHEDULE,
  DEMO_STUDENTS,
  gradeFor,
} from "./demo-data";

const NAV: { key: FeatureKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: "overview", label: "Dashboard", icon: LayoutDashboard },
  { key: "students", label: "Students", icon: Users },
  { key: "attendance", label: "Attendance", icon: CalendarCheck2 },
  { key: "fees", label: "Fee Management", icon: Wallet },
  { key: "exams", label: "Exams & Results", icon: ClipboardList },
  { key: "reports", label: "Reports & IEMIS", icon: FileBarChart2 },
];

function PanelTitle({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="text-base font-bold text-on-surface sm:text-lg">{title}</h3>
      <p className="text-xs text-muted">{sub}</p>
    </div>
  );
}

function OverviewPanel() {
  const max = Math.max(...DEMO_FEE_BARS.map((b) => b.value));
  return (
    <div className="acx-panel-in">
      <PanelTitle title="Good morning" sub="Demo school · sample data" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Total Students", "1,248"],
          ["Teachers", "64"],
          ["Attendance Today", "94.2%"],
          ["Fees Collected", "NPR 18.4L"],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-border bg-surface p-3 sm:p-4">
            <p className="text-[11px] font-medium text-muted sm:text-xs">{label}</p>
            <p className="mt-1 text-lg font-extrabold tabular-nums text-on-surface sm:text-2xl">{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-border bg-surface p-4 lg:col-span-3">
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-on-surface">
            <BarChart3 className="h-4 w-4 text-primary" aria-hidden /> Fee Collection · last 7 days
          </p>
          <div className="flex h-28 items-end gap-2 sm:h-32" aria-hidden>
            {DEMO_FEE_BARS.map((bar, i) => (
              <div key={bar.day} className="flex flex-1 flex-col items-center gap-1.5">
                <div
                  className="acx-bar w-full rounded-t-md bg-primary"
                  style={{ height: `${(bar.value / max) * 100}%`, animationDelay: `${i * 70}ms` }}
                />
                <span className="text-[10px] text-muted">{bar.day}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-4 lg:col-span-2">
          <p className="mb-2 text-sm font-semibold text-on-surface">Today&apos;s Schedule</p>
          <ul className="space-y-2.5">
            {DEMO_SCHEDULE.map((item) => (
              <li key={item.time} className="flex gap-3 text-sm">
                <span className="font-semibold tabular-nums text-primary">{item.time}</span>
                <span className="text-on-surface-v2">{item.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function StudentsPanel() {
  const [selected, setSelected] = useState(0);
  const student = DEMO_STUDENTS[selected];
  return (
    <div className="acx-panel-in">
      <PanelTitle title="Students" sub="Fictional records · demonstration" />
      <div className="grid gap-3 lg:grid-cols-5">
        <ul className="overflow-hidden rounded-2xl border border-border bg-surface lg:col-span-3">
          {DEMO_STUDENTS.map((s, i) => (
            <li key={s.id} className={i > 0 ? "border-t border-border" : ""}>
              <button
                type="button"
                onClick={() => setSelected(i)}
                aria-pressed={i === selected}
                className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                  i === selected ? "bg-primary-light/60" : "hover:bg-surface-muted"
                }`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-light text-xs font-bold text-primary">
                  {s.name.split(" ").map((n) => n[0]).join("")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-on-surface">{s.name}</span>
                  <span className="block text-xs text-muted">
                    {s.className} · Roll {s.roll}
                  </span>
                </span>
                <span className="rounded-full bg-primary-light px-2 py-0.5 text-[11px] font-semibold text-primary">
                  {s.status}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="rounded-2xl border border-border bg-surface p-4 lg:col-span-2" aria-live="polite">
          <p className="text-sm font-bold text-on-surface">{student.name}</p>
          <dl className="mt-3 space-y-2 text-sm">
            {[
              ["Class", student.className],
              ["Roll number", String(student.roll)],
              ["Guardian", student.guardian],
              ["Admission", "Recorded with documents"],
              ["Status", student.status],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-muted">{k}</dt>
                <dd className="font-medium text-on-surface">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}

function AttendancePanel() {
  const [rows, setRows] = useState(DEMO_ATTENDANCE);
  const present = rows.filter((r) => r.present).length;
  return (
    <div className="acx-panel-in">
      <PanelTitle title="Attendance · Class 8 · A" sub="Try it — demo only, nothing is saved" />
      <ul className="overflow-hidden rounded-2xl border border-border bg-surface">
        {rows.map((row, i) => (
          <li
            key={row.id}
            className={`flex items-center gap-3 px-4 py-2.5 ${i > 0 ? "border-t border-border" : ""}`}
          >
            <span className="w-8 text-sm tabular-nums text-muted">{row.roll}</span>
            <span className="flex-1 truncate text-sm font-medium text-on-surface">{row.name}</span>
            <button
              type="button"
              aria-pressed={row.present}
              aria-label={`Mark ${row.name} ${row.present ? "absent" : "present"} (demo)`}
              onClick={() =>
                setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, present: !r.present } : r)))
              }
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                row.present
                  ? "bg-primary text-primary-foreground"
                  : "bg-surface-muted text-muted ring-1 ring-border"
              }`}
            >
              {row.present ? "Present" : "Absent"}
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-on-surface-v2" aria-live="polite">
        <strong className="tabular-nums">{present}</strong> present,{" "}
        <strong className="tabular-nums">{rows.length - present}</strong> absent. Summary updates as you mark.
      </p>
    </div>
  );
}

function FeesPanel() {
  const [paid, setPaid] = useState(false);
  return (
    <div className="acx-panel-in">
      <PanelTitle title="Fee Management" sub="Simulated transaction · demonstration" />
      <div className="grid gap-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-border bg-surface p-4 lg:col-span-3">
          <p className="flex items-center gap-2 text-sm font-bold text-on-surface">
            <ReceiptText className="h-4 w-4 text-primary" aria-hidden /> Invoice · Demo Student
          </p>
          <dl className="mt-3 space-y-2 text-sm">
            {[
              ["Tuition fee", "NPR 12,000"],
              ["Transport", "NPR 2,500"],
              ["Examination fee", "NPR 800"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between">
                <dt className="text-muted">{k}</dt>
                <dd className="tabular-nums text-on-surface">{v}</dd>
              </div>
            ))}
            <div className="flex justify-between border-t border-border pt-2 font-bold text-on-surface">
              <dt>Total</dt>
              <dd className="tabular-nums">NPR 15,300</dd>
            </div>
          </dl>
          <button
            type="button"
            onClick={() => setPaid((p) => !p)}
            aria-pressed={paid}
            className="mt-4 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
          >
            {paid ? "Undo demo payment" : "Record demo payment"}
          </button>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-4 lg:col-span-2" aria-live="polite">
          <p className="text-sm font-bold text-on-surface">{paid ? "Receipt preview" : "Balance"}</p>
          {paid ? (
            <div className="mt-3 space-y-1.5 text-sm text-on-surface-v2">
              <p>Received NPR 15,300 from Demo Guardian.</p>
              <p>Invoice settled in full. Receipt ready to print or share.</p>
              <span className="inline-block rounded-full bg-primary-light px-2 py-0.5 text-[11px] font-semibold text-primary">
                Paid
              </span>
            </div>
          ) : (
            <p className="mt-3 text-sm text-on-surface-v2">
              NPR 15,300 pending. Record the demo payment to see the receipt the guardian receives.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function ExamsPanel() {
  const [marks, setMarks] = useState<number[]>(DEMO_MARKS.map((m) => m.marks));
  const average = useMemo(
    () => Math.round((marks.reduce((a, b) => a + b, 0) / marks.length) * 10) / 10,
    [marks],
  );
  return (
    <div className="acx-panel-in">
      <PanelTitle title="Examinations · First Term" sub="Edit a mark — grades follow (demo)" />
      <div className="grid gap-3 lg:grid-cols-5">
        <ul className="overflow-hidden rounded-2xl border border-border bg-surface lg:col-span-3">
          {DEMO_MARKS.map((row, i) => (
            <li
              key={row.subject}
              className={`flex items-center gap-3 px-4 py-2.5 ${i > 0 ? "border-t border-border" : ""}`}
            >
              <label htmlFor={`demo-mark-${i}`} className="flex-1 text-sm font-medium text-on-surface">
                {row.subject}
              </label>
              <input
                id={`demo-mark-${i}`}
                type="number"
                min={0}
                max={100}
                value={marks[i]}
                onChange={(e) => {
                  const value = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                  setMarks((prev) => prev.map((m, j) => (j === i ? value : m)));
                }}
                className="w-20 rounded-lg border border-border bg-surface-muted px-2 py-1 text-right text-sm tabular-nums text-on-surface"
              />
              <span className="w-8 text-center text-sm font-bold text-primary">{gradeFor(marks[i])}</span>
            </li>
          ))}
        </ul>
        <div className="rounded-2xl border border-border bg-surface p-4 lg:col-span-2" aria-live="polite">
          <p className="text-sm font-bold text-on-surface">Report card preview</p>
          <p className="mt-3 text-3xl font-extrabold tabular-nums text-on-surface">{average}%</p>
          <p className="mt-1 text-sm text-muted">
            Overall grade <strong className="text-primary">{gradeFor(average)}</strong> · print-ready
            report card generated from the same marks.
          </p>
        </div>
      </div>
    </div>
  );
}

function ReportsPanel() {
  return (
    <div className="acx-panel-in">
      <PanelTitle title="Reports & IEMIS-format exports" sub="Prepared from your records · you submit" />
      <ul className="overflow-hidden rounded-2xl border border-border bg-surface">
        {DEMO_REPORT_ROWS.map((row, i) => (
          <li
            key={row.label}
            className={`flex flex-wrap items-center gap-2 px-4 py-3 ${i > 0 ? "border-t border-border" : ""}`}
          >
            <span className="flex-1 text-sm font-medium text-on-surface">{row.label}</span>
            <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-muted ring-1 ring-border">
              {row.format}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-on-surface-v2">
        Academix prepares IEMIS-format reports from your school&apos;s own records. Submission to CEHRD
        stays in your hands — no automatic government synchronisation is claimed.
      </p>
    </div>
  );
}

function UnifiedPanel() {
  const modules = [
    ["Students", "Records, guardians, documents"],
    ["Attendance", "Daily marking and reports"],
    ["Fees", "Invoices, payments, receipts"],
    ["Examinations", "Marks, grades, report cards"],
    ["Reports", "Management and IEMIS-format"],
    ["Communication", "Notices, SMS and push"],
  ] as const;
  return (
    <div className="acx-panel-in">
      <PanelTitle title="One platform" sub="Every module, one sign-in" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {modules.map(([title, sub], i) => (
          <div
            key={title}
            className="acx-module rounded-2xl border border-border bg-surface p-4"
            style={{ animationDelay: `${i * 80}ms` }}
          >
            <p className="text-sm font-bold text-on-surface">{title}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">{sub}</p>
          </div>
        ))}
      </div>
    </div>
  );
}





const PANELS: Record<FeatureKey, () => JSX.Element> = {
  overview: OverviewPanel,
  students: StudentsPanel,
  attendance: AttendancePanel,
  fees: FeesPanel,
  exams: ExamsPanel,
  reports: ReportsPanel,
  unified: UnifiedPanel,
};

export default function DashboardDemo({ feature }: { feature: FeatureKey }) {
  const Panel = PANELS[feature];
  const activeNav = feature === "unified" ? "overview" : feature;
  return (
    <div className="acx-dash flex overflow-hidden rounded-[1.4rem] bg-background text-left shadow-2xl">
      <aside className="hidden w-48 shrink-0 flex-col gap-1 border-r border-border bg-surface p-3 sm:flex lg:w-56">
        <p className="flex items-center gap-2 px-2 pb-3 pt-1 text-sm font-extrabold text-on-surface">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <GraduationCap className="h-5 w-5" aria-hidden />
          </span>
          Academix
        </p>
        {NAV.map((item) => (
          <span
            key={item.key}
            aria-current={item.key === activeNav ? "page" : undefined}
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors ${
              item.key === activeNav
                ? "bg-primary-light font-semibold text-primary"
                : "text-on-surface-v2"
            }`}
          >
            <item.icon className="h-4 w-4 shrink-0" aria-hidden />
            {item.label}
          </span>
        ))}
        <p className="mt-auto px-2 pt-3 text-[11px] leading-relaxed text-muted">
          Demonstration with fictional data. No real records.
        </p>
      </aside>
      <div className="min-w-0 flex-1 p-3 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2 sm:hidden">
          <p className="flex items-center gap-2 text-sm font-extrabold text-on-surface">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <GraduationCap className="h-4 w-4" aria-hidden />
            </span>
            Academix
          </p>
          <span className="rounded-full bg-primary-light px-2 py-0.5 text-[11px] font-semibold text-primary">
            Demo data
          </span>
        </div>
        <Panel key={feature} />
      </div>
    </div>
  );
}
