"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useState } from "react";
import { staffAttendanceFor, staffByEmail } from "@/lib/data";
import { currentMonthLocal, shiftMonth } from "@/lib/utils";
import type { StaffAttendance } from "@/lib/data";
import { Alert, GlassCard, GlassButton, Skeleton, StatusPill } from "@/components/ui";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";

const MONTH_LABELS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const shift = shiftMonth;

function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}

export default function MyAttendancePage() {
  const scope = useTeacherScope();
  const now = currentMonthLocal();
  const [month, setMonth] = useState(now);
  const [records, setRecords] = useState<StaffAttendance[] | null>(null);
  const [staffId, setStaffId] = useState<string>("");
  const [staffResolved, setStaffResolved] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!scope.ready) return; // wait for auth before deciding anything
    if (!scope.email) {
      setStaffResolved(true);
      return;
    }
    let cancelled = false;
    // Scoped lookup by email — no download-all staff.
    staffByEmail(scope.email)
      .then((me) => { if (!cancelled) { setStaffId(me?.id ?? ""); setError(""); } })
      .catch((e: Error) => { if (!cancelled) setError(e.message || "Could not load your staff profile."); })
      .finally(() => { if (!cancelled) setStaffResolved(true); });
    return () => { cancelled = true; };
  }, [scope.ready, scope.email, reload]);

  useEffect(() => {
    if (!staffId) return;
    let cancelled = false;
    setRecords(null);
    staffAttendanceFor(staffId, month)
      .then((r) => {
        if (!cancelled) { setRecords(r); setError(""); }
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message || "Could not load attendance records.");
      });
    return () => {
      cancelled = true;
    };
  }, [staffId, month, reload]);

  const byDate = new Map(records?.map((r) => [r.date, r.status]) ?? []);
  const recorded = records ?? [];
  const present = recorded.filter((r) => r.status !== "absent").length;
  const pct = recorded.length ? Math.round((present / recorded.length) * 100) : null;
  const total = daysInMonth(month);
  const days = Array.from({ length: total }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);

  return (
    <div className="space-y-6">
      <header className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">My Attendance</h1>
          <p className="text-sm text-on-surface/60">Your recorded attendance by month.</p>
        </div>
        <div className="flex items-center gap-2">
          <GlassButton variant="ghost" aria-label="Previous month" onClick={() => setMonth(shift(month, -1))}>
            <Icon name="chevron_left" className="h-5 w-5" />
          </GlassButton>
          <span className="text-sm font-medium text-on-surface w-36 text-center">
            {MONTH_LABELS[Number(month.slice(5, 7)) - 1]} {month.slice(0, 4)}
          </span>
          <GlassButton
            variant="ghost"
            aria-label="Next month"
            title={month >= now ? "Already at the current month" : undefined}
            disabled={month >= now}
            onClick={() => setMonth(shift(month, 1))}
          >
            <Icon name="chevron_right" className="h-5 w-5" />
          </GlassButton>
        </div>
      </header>

      {error && (
        <div className="space-y-2">
          <Alert message={error} type="error" />
          <GlassButton variant="ghost" onClick={() => { setStaffResolved(false); setReload((r) => r + 1); }}>Retry</GlassButton>
        </div>
      )}
      {!scope.ready || !staffResolved || (staffId && records === null && !error) ? (
        <div className="space-y-3" role="status" aria-label="Loading my attendance"><Skeleton className="h-28 w-full" /><Skeleton className="h-64 w-full" /></div>
      ) : !staffId ? (
        <GlassCard className="p-8 text-center">
          <p className="text-sm text-on-surface/60">
            {scope.email
              ? "No staff profile linked to your account. Ask an admin to add you as staff."
              : "You are not signed in."}
          </p>
        </GlassCard>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            <MiniStat label="Days present or late" value={String(present)} />
            <MiniStat label="Days absent" value={String(recorded.length - present)} />
            <MiniStat label="Attendance rate" value={pct === null ? "–" : `${pct}%`} />
            <MiniStat label="Recorded days" value={`${recorded.length}/${total}`} />
          </div>

          <GlassCard className="p-4 sm:p-6">
            {recorded.length === 0 ? (
              <p className="text-sm text-on-surface/60 py-8 text-center">
                No attendance recorded for this month yet.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                {days.map((d) => {
                  const status = byDate.get(d);
                  const dayNum = Number(d.slice(8));
                  if (!status) {
                    return (
                      <div key={d} className="rounded-lg bg-slate-50 border border-slate-200 p-2 text-center">
                        <p className="text-xs text-on-surface/40">{dayNum}</p>
                        <p className="text-[10px] text-on-surface/30">—</p>
                      </div>
                    );
                  }
                  const [tone, label] =
                    status === "present"
                      ? ["success", "Present"]
                      : status === "late"
                        ? ["warning", "Late"]
                        : ["error", "Absent"];
                  return (
                    <div key={d} className="rounded-lg bg-slate-50 border border-slate-200 p-2 text-center">
                      <p className="text-xs font-medium text-on-surface">{dayNum}</p>
                      <StatusPill tone={tone as "success" | "warning" | "error"}>{label}</StatusPill>
                    </div>
                  );
                })}
              </div>
            )}
          </GlassCard>
        </>
      )}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="glass-panel p-5 flex flex-col gap-1">
      <p className="text-2xl font-semibold text-on-surface">{value}</p>
      <p className="text-sm text-on-surface/60">{label}</p>
    </div>
  );
}