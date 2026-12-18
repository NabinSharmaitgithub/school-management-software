"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  addLeave,
  deleteStaff,
  listLeaves,
  listStaff,
  staffNames,
  updateLeave,
  staffAttendanceOn,
  setStaffAttendance,
} from "@/lib/data";
import { todayLocal } from "@/lib/utils";
import { ExportCsvButton } from "@/components/export-csv-button";
import { staffCsv } from "@/lib/csv-export";
import type { LeaveRequest, Staff } from "@/lib/data";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { Field, GlassButton, GlassCard, Input, Modal, Skeleton, StatusPill, Alert } from "@/components/ui";

export default function StaffPage() {
  const scope = useTeacherScope();
  const email = scope.email;
  const isAdmin = scope.isAdmin;
  // Teachers manage their own leave; only admins manage the directory.
  const isTeacher = scope.ready && scope.role === "Teacher" && !isAdmin;
  const [tab, setTab] = useState<"directory" | "leaves" | "attendance">("directory");
  const [staff, setStaff] = useState<Staff[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leave, setLeave] = useState({ start_date: "", end_date: "", reason: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    if (!scope.ready) return;
    try {
      const [s, n] = await Promise.all([listStaff(), staffNames()]);
      setStaff(s);
      setNames(n);
      // Teachers may only list their own leave (rules); an unscoped
      // listLeaves() used to fail the whole page for them.
      const mine = s.find(
        (x) => x.email?.toLowerCase() === scope.email?.toLowerCase()
      );
      setLeaves(
        scope.isAdmin ? await listLeaves() : mine ? await listLeaves(mine.id) : []
      );
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (scope.ready) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.ready]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return staff;
    return staff.filter(
      (s) => s.name.toLowerCase().includes(term) || s.role.toLowerCase().includes(term)
    );
  }, [staff, q]);

  const myId = useMemo(() => staff.find((s) => s.email?.toLowerCase() === email?.toLowerCase())?.id ?? null, [staff, email]);

  async function onDelete() {
    if (!active) return;
    if (!isAdmin) {
      setError("Only administrators can delete staff members.");
      return;
    }
    try {
      await deleteStaff(active);
      setActive(null);
      load();
    } catch (e) {
      setError((e as Error).message || "Could not delete the staff member.");
    }
  }

  async function setLeaveStatus(id: string, status: LeaveRequest["status"]) {
    try {
      await updateLeave(id, { status });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function onSubmitLeave(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!myId || !leave.start_date || !leave.end_date || !leave.reason.trim()) {
      setError("Start date, end date and reason are required.");
      return;
    }
    if (leave.end_date < leave.start_date) {
      setError("End date must be on or after the start date.");
      return;
    }
    if (leave.reason.trim().length < 3) {
      setError("Reason must be at least 3 characters.");
      return;
    }
    setSaving(true);
    try {
      await addLeave({
        staff_id: myId,
        start_date: leave.start_date,
        end_date: leave.end_date,
        reason: leave.reason.trim(),
        status: "pending",
      });
      setLeaveOpen(false);
      setLeave({ start_date: "", end_date: "", reason: "" });
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const pending = leaves.filter((l) => l.status === "pending").length;

  return (
    <div className="space-y-6">
      <header className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Staff</h1>
          <p className="text-sm text-on-surface/60">
            {loading ? "Loading…" : tab === "directory" ? `${filtered.length} staff members` : tab === "leaves" ? `${pending} pending leave requests` : "Mark staff attendance"}
          </p>
        </div>
        <div className="flex gap-2">
          {tab === "leaves" && isTeacher && (
            <GlassButton variant="ghost" onClick={() => setLeaveOpen(true)}>
              <Icon name="event_busy" className="h-5 w-5" />
              Request Leave
            </GlassButton>
          )}
          {tab === "directory" && (
            <ExportCsvButton filename="teachers-staff.csv" {...staffCsv(filtered as unknown as Record<string, unknown>[])} />
          )}
          {tab === "directory" && !isTeacher && (
            <Link href="/dashboard/staff/new">
              <GlassButton>
                <Icon name="add" className="h-5 w-5" />
                Add Staff
              </GlassButton>
            </Link>
          )}
        </div>
      </header>

      <div className="flex gap-2">
        {(isAdmin ? (["directory", "leaves", "attendance"] as const) : (["directory", "leaves"] as const)).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`glass-btn-ghost px-4 py-2 rounded-lg text-sm transition-colors ${
              tab === t ? "bg-primary/20 text-primary" : "text-on-surface/60"
            }`}
          >
            {t === "directory" ? "Directory" : t === "leaves" ? "Leave Requests" : "Staff Attendance"}
          </button>
        ))}
      </div>

      {error && (
        <div className="space-y-2">
          <Alert message={error} type="error" />
          <GlassButton variant="ghost" onClick={() => { setLoading(true); load(); }}>Retry</GlassButton>
        </div>
      )}

      {tab === "attendance" && isAdmin ? (
        <StaffAttendanceWriter staff={staff.filter((x) => x.status !== "inactive")} />
      ) : tab === "directory" ? (
        <GlassCard className="p-4">
          <div className="relative mb-4">
            <Icon name="search" className="h-5 w-5 absolute left-3 top-1/2 -translate-y-1/2 text-on-surface/40" />
            <input
              className="glass-input pl-10 pr-4 py-2.5 rounded-lg text-sm w-full sm:w-80"
              placeholder="Search by name or role…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

          {loading ? (
            <div className="space-y-2" role="status" aria-label="Loading staff"><Skeleton className="h-48 w-full" /></div>
          ) : filtered.length === 0 ? (
            <p className="text-sm text-on-surface/60 py-8 text-center">
              {staff.length === 0
                ? "No staff members yet. Click “Add Staff” to create one."
                : "No staff match your search."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[700px]">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-on-surface/50">
                    <th className="pb-3 pr-4">Name</th>
                    <th className="pb-3 pr-4 hidden sm:table-cell">Role</th>
                    <th className="pb-3 pr-4 hidden md:table-cell">Department</th>
                    <th className="pb-3 pr-4 hidden lg:table-cell">Contact</th>
                    <th className="pb-3 pr-4 hidden sm:table-cell">Status</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => (
                    <tr key={s.id} className="border-t border-on-surface/10 hover:bg-slate-50">
                      <td className="py-3 pr-4">
                        <Link
                          href={`/dashboard/staff/${s.id}`}
                          className="flex items-center gap-3 group"
                        >
                          {s.photo_url ? (
                            <img src={s.photo_url} alt={s.name} className="w-9 h-9 rounded-full object-cover border border-slate-200 bg-slate-50 shrink-0" />
                          ) : (
                            <span className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center font-semibold text-xs shrink-0">
                              {s.name
                                .split(" ")
                                .slice(0, 2)
                                .map((w) => w[0])
                                .join("")
                                .toUpperCase()}
                            </span>
                          )}
                          <span className="font-medium text-on-surface group-hover:text-primary transition-colors">
                            {s.name}
                          </span>
                        </Link>
                      </td>
                      <td className="py-3 pr-4 hidden sm:table-cell text-on-surface/70">{s.role}</td>
                      <td className="py-3 pr-4 hidden md:table-cell text-on-surface/70">
                        {s.department}
                      </td>
                      <td className="py-3 pr-4 hidden lg:table-cell text-on-surface/70">
                        {s.phone || s.email || "—"}
                      </td>
                      <td className="py-3 pr-4 hidden sm:table-cell">
                        <StatusPill tone={s.status === "active" ? "success" : s.status === "on_leave" ? "warning" : "neutral"}>
                          {s.status.replace("_", " ")}
                        </StatusPill>
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Link
                            href={`/dashboard/staff/${s.id}`}
                            aria-label={`View details for ${s.name}`}
                            className="glass-btn-ghost w-11 h-11 rounded-lg flex items-center justify-center text-on-surface/60 hover:text-primary"
                          >
                            <Icon name="visibility" className="h-5 w-5" />
                          </Link>
                          {isAdmin && (
                            <button
                              onClick={() => setActive(s.id)}
                              className="glass-btn-ghost w-11 h-11 rounded-lg flex items-center justify-center text-on-surface/60 hover:text-rose"
                             aria-label={`Delete ${s.name}`}>
                              <Icon name="delete" className="h-5 w-5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      ) : (
        <GlassCard className="p-4">
          {loading ? (
            <div className="space-y-2" role="status" aria-label="Loading leave requests"><Skeleton className="h-48 w-full" /></div>
          ) : leaves.length === 0 ? (
            <p className="text-sm text-on-surface/60 py-8 text-center">
              No leave requests yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[600px]">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-on-surface/50">
                    <th className="pb-3 pr-4">Staff</th>
                    <th className="pb-3 pr-4 hidden sm:table-cell">Dates</th>
                    <th className="pb-3 pr-4 hidden md:table-cell">Reason</th>
                    <th className="pb-3 pr-4">Status</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {leaves.map((l) => (
                    <tr key={l.id} className="border-t border-on-surface/10 hover:bg-slate-50">
                      <td className="py-3 pr-4 font-medium text-on-surface">
                        {names[l.staff_id] ?? l.staff_id}
                      </td>
                      <td className="py-3 pr-4 hidden sm:table-cell text-on-surface/70">
                        {l.start_date} → {l.end_date}
                      </td>
                      <td className="py-3 pr-4 hidden md:table-cell text-on-surface/70">{l.reason}</td>
                      <td className="py-3 pr-4">
                        <StatusPill
                          tone={
                            l.status === "approved"
                              ? "success"
                              : l.status === "rejected"
                                ? "error"
                                : "warning"
                          }
                        >
                          {l.status}
                        </StatusPill>
                      </td>
                      <td className="py-3 text-right">
                        {!isTeacher && l.status === "pending" ? (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => setLeaveStatus(l.id, "approved")}
                              className="glass-btn-ghost px-2.5 h-8 rounded-lg text-xs text-success hover:bg-success/10"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => setLeaveStatus(l.id, "rejected")}
                              className="glass-btn-ghost px-2.5 h-8 rounded-lg text-xs text-rose hover:bg-rose/10"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-on-surface/40">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      )}

      <Modal open={!!active} onClose={() => setActive(null)} title="Delete staff member?">
        {error && <Alert message={error} type="error" />}
        <p className="text-sm text-on-surface/70 mb-6">
          This will permanently remove the staff member from the directory. This action cannot be undone.
        </p>
        <div className="flex justify-end gap-3">
          <GlassButton variant="ghost" onClick={() => setActive(null)}>
            Cancel
          </GlassButton>
          <GlassButton variant="danger" onClick={onDelete}>
            Delete
          </GlassButton>
        </div>
      </Modal>

      <Modal open={leaveOpen} onClose={() => setLeaveOpen(false)} title="Request leave">
        <form className="space-y-4" onSubmit={onSubmitLeave}>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Start date *">
              <Input
                type="date"
                value={leave.start_date}
                onChange={(e) => setLeave((l) => ({ ...l, start_date: e.target.value }))}
                required
              />
            </Field>
            <Field label="End date *">
              <Input
                type="date"
                value={leave.end_date}
                onChange={(e) => setLeave((l) => ({ ...l, end_date: e.target.value }))}
                required
              />
            </Field>
          </div>
          <Field label="Reason *">
            <Input
              placeholder="e.g. Medical leave"
              value={leave.reason}
              onChange={(e) => setLeave((l) => ({ ...l, reason: e.target.value }))}
              required
            />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <GlassButton type="button" variant="ghost" onClick={() => setLeaveOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" disabled={saving}>
              {saving ? "Submitting…" : "Submit Request"}
            </GlassButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function StaffAttendanceWriter({ staff }: { staff: Staff[] }) {
  const [date, setDate] = useState(todayLocal());
  const [marks, setMarks] = useState<Record<string, "present" | "late" | "absent" | "">>({});
  const [loadingDay, setLoadingDay] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoadingDay(true);
    setSaved("");
    staffAttendanceOn(date)
      .then((recs) => {
        if (cancelled) return;
        setMarks(recs);
        setError("");
      })
      .catch((e) => { if (!cancelled) setError((e as Error).message || "Could not load staff attendance."); })
      .finally(() => { if (!cancelled) setLoadingDay(false); });
    return () => { cancelled = true; };
  }, [date]);

  const unmarked = staff.filter((x) => !marks[x.id]).length;

  async function save() {
    if (unmarked > 0) {
      setError(`${unmarked} staff member(s) are still unmarked. Mark everyone, or use “Mark all present” first.`);
      return;
    }
    setSaving(true);
    setError("");
    try {
      await setStaffAttendance(
        date,
        staff.map((x) => ({ staff_id: x.id, status: marks[x.id] as "present" | "late" | "absent" }))
      );
      setSaved(`Staff attendance saved for ${date}. Staff see it under My Attendance.`);
    } catch (e) {
      setError((e as Error).message || "Could not save staff attendance.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <GlassCard className="p-4">
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <Field label="Date (Nepal)">
          <Input type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <GlassButton variant="ghost" onClick={() => setMarks(Object.fromEntries(staff.map((x) => [x.id, "present" as const])))}>
          Mark all present
        </GlassButton>
        <GlassButton
          onClick={save}
          disabled={saving || loadingDay || staff.length === 0}
          title={staff.length === 0 ? "No active staff to mark" : unmarked > 0 ? `${unmarked} unmarked` : undefined}
        >
          {saving ? "Saving…" : "Save attendance"}
        </GlassButton>
        <span className="text-xs text-on-surface/60">
          {staff.length - unmarked} of {staff.length} marked{unmarked > 0 ? ` · ${unmarked} unmarked` : ""}
        </span>
      </div>
      {error && <Alert message={error} type="error" />}
      {saved && <Alert message={saved} type="success" />}
      {loadingDay ? (
        <div className="space-y-2" role="status" aria-label="Loading staff attendance"><Skeleton className="h-48 w-full" /></div>
      ) : staff.length === 0 ? (
        <p className="text-sm text-on-surface/60 py-8 text-center">No active staff members.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[560px]">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-on-surface/50">
                <th className="pb-3 pr-4">Staff</th>
                <th className="pb-3 pr-4">Role</th>
                <th className="pb-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {staff.map((x) => (
                <tr key={x.id} className="border-t border-on-surface/10">
                  <td className="py-3 pr-4 font-medium">{x.name}</td>
                  <td className="py-3 pr-4 text-on-surface/70">{x.role}</td>
                  <td className="py-3">
                    <div className="flex flex-wrap gap-1" role="group" aria-label={`Attendance for ${x.name}`}>
                      {(["present", "late", "absent"] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          aria-pressed={marks[x.id] === st}
                          onClick={() => setMarks((m) => ({ ...m, [x.id]: st }))}
                          className={`min-h-[44px] px-3 rounded-lg text-xs capitalize ${marks[x.id] === st ? "bg-primary/20 text-primary font-semibold" : "glass-btn-ghost text-on-surface/60"}`}
                        >
                          {st}
                        </button>
                      ))}
                      {!marks[x.id] && <span className="text-xs text-warning self-center">Unmarked</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </GlassCard>
  );
}
