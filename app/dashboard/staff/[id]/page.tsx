"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { addLeave, deleteStaff, getStaff, listLeaves, updateStaff, uploadStaffPhoto } from "@/lib/data";
import type { LeaveRequest, Staff } from "@/lib/data";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { Field, GlassButton, GlassCard, Input, Modal, PhotoUpload, Select, Skeleton, StatusPill } from "@/components/ui";

export default function StaffProfilePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const scope = useTeacherScope();
  const isTeacher = scope.ready && scope.role === "Teacher";
  const [staff, setStaff] = useState<Staff | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "not_found" | "error">("loading");
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [leaveModal, setLeaveModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    name: "",
    role: "",
    department: "",
    email: "",
    phone: "",
    joined: "",
    status: "active" as Staff["status"],
    photo_url: "",
    basic_salary: "",
    allowances: "",
    deductions: "",
  });
  const [leave, setLeave] = useState({ start_date: "", end_date: "", reason: "" });

  async function load() {
    try {
      const s = await getStaff(id!);
      if (!s) {
        setLoadState("not_found");
        return;
      }
      // Payroll is admin-or-own only (F-fdf1a53adc): for anyone else it is
      // stripped before it reaches component/form state, not just hidden
      // in the render. (Durable fix is rules-side: payroll fields off the
      // staff-readable doc.)
      const own = !!s.email && s.email.toLowerCase() === scope.email?.toLowerCase();
      const canSeePayroll = scope.isAdmin || own;
      setStaff(
        canSeePayroll
          ? s
          : { ...s, basic_salary: undefined, allowances: undefined, deductions: undefined }
      );
      setForm({
        name: s.name ?? "",
        role: s.role ?? "",
        department: s.department ?? "",
        email: s.email ?? "",
        phone: s.phone ?? "",
        joined: s.joined ?? "",
        status: s.status ?? "active",
        photo_url: s.photo_url ?? "",
        basic_salary: canSeePayroll && s.basic_salary != null ? String(s.basic_salary) : "",
        allowances: canSeePayroll && s.allowances != null ? String(s.allowances) : "",
        deductions: canSeePayroll && s.deductions != null ? String(s.deductions) : "",
      });
      setLoadState("ready");
      // Leave history is admin-or-own only in rules; don't even query it
      // for another teacher's profile (the unscoped list used to fail
      // the whole page load for teachers).
      if (scope.isAdmin || own) {
        setLeaves(await listLeaves(id!).catch(() => []));
      } else {
        setLeaves([]);
      }
    } catch (e) {
      setError((e as Error).message);
      setLoadState("error");
    }
  }

  useEffect(() => {
    if (scope.ready) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, scope.ready]);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const { basic_salary, allowances, deductions, ...rest } = form;
      // Payroll is only ever written by an Admin; a non-admin save must
      // omit the fields entirely rather than zeroing them.
      const patch = {
        ...rest,
        ...(scope.isAdmin && basic_salary.trim()
          ? { basic_salary: Math.max(0, Number(basic_salary) || 0) }
          : {}),
        ...(scope.isAdmin
          ? {
              allowances: Math.max(0, Number(allowances) || 0),
              deductions: Math.max(0, Number(deductions) || 0),
            }
          : {}),
      };
      await updateStaff(id!, patch);
      setStaff((s) => (s ? { ...s, ...patch } : s));
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    try {
      await deleteStaff(id!);
      router.push("/dashboard/staff");
    } catch (e) {
      setError((e as Error).message || "Could not delete the staff member.");
    }
  }

  async function onSubmitLeave(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!leave.start_date || !leave.end_date || !leave.reason.trim()) {
      setError("Start date, end date and reason are required.");
      return;
    }
    setSaving(true);
    try {
      await addLeave({
        staff_id: id!,
        start_date: leave.start_date,
        end_date: leave.end_date,
        reason: leave.reason.trim(),
        status: "pending",
      });
      setLeaveModal(false);
      setLeave({ start_date: "", end_date: "", reason: "" });
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!staff) {
    if (loadState === "loading") {
      return (
        <div className="space-y-3" role="status" aria-label="Loading staff member">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      );
    }
    return (
      <GlassCard className="p-8 text-center text-sm text-on-surface-v2">
        <p>
          {loadState === "not_found"
            ? "Staff member not found. They may have been deleted, or the link is wrong."
            : `Could not load this staff member. ${error}`}
        </p>
        <div className="mt-4 flex justify-center gap-2">
          {loadState === "error" && <GlassButton variant="ghost" onClick={() => load()}>Retry</GlassButton>}
          <Link href="/dashboard/staff"><GlassButton variant="ghost">Back to Staff</GlassButton></Link>
        </div>
      </GlassCard>
    );
  }

  const isOwn = isTeacher && !!staff.email && staff.email.toLowerCase() === scope.email?.toLowerCase();
  const canSeePayroll = scope.isAdmin || isOwn;

  return (
    <div className="max-w-3xl space-y-6">
      <header className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/dashboard/staff"
            className="text-xs text-primary flex items-center gap-1 mb-1 hover:text-tertiary"
          >
            <Icon name="arrow_back" className="h-3.5 w-3.5" />
            Staff
          </Link>
          <div className="flex items-center gap-3">
            {staff.photo_url ? (
              <img src={staff.photo_url} alt={staff.name} className="h-12 w-12 rounded-full object-cover border border-slate-200 bg-slate-50 shrink-0" />
            ) : (
              <span className="h-12 w-12 rounded-full bg-primary/10 text-primary flex items-center justify-center font-semibold text-sm shrink-0">
                {staff.name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
              </span>
            )}
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">{staff.name}</h1>
                <StatusPill tone={staff.status === "active" ? "success" : staff.status === "on_leave" ? "warning" : "neutral"}>
                  {staff.status.replace("_", " ")}
                </StatusPill>
              </div>
              <p className="text-sm text-on-surface-v2">
                {staff.role} · {staff.department || "No department"}
              </p>
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          {!editing && (isOwn || !isTeacher) && (
            <GlassButton variant="ghost" onClick={() => setLeaveModal(true)}>
              <Icon name="event_busy" className="h-5 w-5" />
              Request Leave
            </GlassButton>
          )}
          {!editing && !isTeacher && (
            <GlassButton variant="ghost" onClick={() => setEditing(true)}>
              <Icon name="edit" className="h-5 w-5" />
              Edit
            </GlassButton>
          )}
          {!isTeacher && (
            <GlassButton variant="danger" onClick={() => setConfirm(true)}>
              <Icon name="delete" className="h-5 w-5" />
            </GlassButton>
          )}
        </div>
      </header>

      {error && (
        <div className="glass-panel p-4 text-sm text-error bg-rose/10">{error}</div>
      )}

      {editing ? (
        <GlassCard className="p-6">
          <form className="space-y-5" onSubmit={onSave}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Full name *">
                <Input value={form.name} onChange={(e) => set("name", e.target.value)} required />
              </Field>
              <Field label="Role / Designation *">
                <Input value={form.role} onChange={(e) => set("role", e.target.value)} required />
              </Field>
              <Field label="Department">
                <Input value={form.department} onChange={(e) => set("department", e.target.value)} />
              </Field>
              <Field label="Date joined">
                <Input type="date" value={form.joined} onChange={(e) => set("joined", e.target.value)} />
              </Field>
              <Field label="Phone">
                <Input value={form.phone} onChange={(e) => set("phone", e.target.value)} />
              </Field>
              <Field label="Email">
                <Input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} />
              </Field>
              <Field label="Status">
                <Select value={form.status} onChange={(e) => set("status", e.target.value)}>
                  <option value="active">Active</option>
                  <option value="on_leave">On leave</option>
                  <option value="inactive">Inactive</option>
                </Select>
              </Field>

              {scope.isAdmin && (
                <>
                  <Field label="Basic salary (रु/month)">
                    <Input type="number" min={0} placeholder="Leave blank if not set yet" value={form.basic_salary} onChange={(e) => set("basic_salary", e.target.value)} />
                  </Field>
                  <Field label="Allowances (रु/month)">
                    <Input type="number" min={0} placeholder="0" value={form.allowances} onChange={(e) => set("allowances", e.target.value)} />
                  </Field>
                  <Field label="Deductions (रु/month)">
                    <Input type="number" min={0} placeholder="0" value={form.deductions} onChange={(e) => set("deductions", e.target.value)} />
                  </Field>
                </>
              )}
              <Field label="Photo" className="sm:col-span-2">
                <PhotoUpload
                  value={form.photo_url}
                  onFile={async (file) => {
                    const url = await uploadStaffPhoto(file);
                    set("photo_url", url);
                    return url;
                  }}
                  alt="Staff photo"
                />
              </Field>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <GlassButton type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </GlassButton>
              <GlassButton type="submit" disabled={saving}>
                {saving ? "Saving…" : "Save Changes"}
              </GlassButton>
            </div>
          </form>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <GlassCard className="p-6">
            <h2 className="font-semibold mb-4 text-sm text-on-surface-v2 uppercase tracking-wide">
              Role
            </h2>
            <InfoRow label="Designation" value={staff.role} />
            <InfoRow label="Department" value={staff.department || "—"} />
            <InfoRow label="Joined" value={staff.joined || "—"} />
            <InfoRow label="Status" value={staff.status.replace("_", " ")} />
            {canSeePayroll && (
              <>
                <InfoRow label="Basic salary" value={staff.basic_salary != null ? `रु${staff.basic_salary.toLocaleString()}` : "Not set"} />
                <InfoRow label="Allowances" value={`रु${(staff.allowances ?? 0).toLocaleString()}`} />
                <InfoRow label="Deductions" value={`रु${(staff.deductions ?? 0).toLocaleString()}`} />
              </>
            )}
          </GlassCard>
          <GlassCard className="p-6">
            <h2 className="font-semibold mb-4 text-sm text-on-surface-v2 uppercase tracking-wide">
              Contact
            </h2>
            <InfoRow label="Phone" value={staff.phone || "—"} />
            <InfoRow label="Email" value={staff.email || "—"} />
          </GlassCard>
        </div>
      )}

      <GlassCard className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-sm text-on-surface-v2 uppercase tracking-wide">
            Leave History
          </h2>
          {!editing && (isOwn || !isTeacher) && (
            <GlassButton variant="ghost" onClick={() => setLeaveModal(true)}>
              <Icon name="add" className="h-5 w-5" />
              Request Leave
            </GlassButton>
          )}
        </div>
        {leaves.length === 0 ? (
          <p className="text-sm text-on-surface-v2">No leave requests yet.</p>
        ) : (
          <div className="space-y-3">
            {leaves.map((l) => (
              <div
                key={l.id}
                className="rounded-lg bg-slate-50 border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-medium text-on-surface">
                    {l.start_date} → {l.end_date}
                  </p>
                  <p className="text-xs text-on-surface-v2 mt-0.5">{l.reason}</p>
                </div>
                <StatusPill tone={l.status === "approved" ? "success" : l.status === "rejected" ? "error" : "warning"}>
                  {l.status}
                </StatusPill>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      <Modal open={confirm} onClose={() => setConfirm(false)} title="Delete staff member?">
        <p className="text-sm text-on-surface/70 mb-6">
          Permanently remove <strong>{staff.name}</strong>? This cannot be undone.
        </p>
        <div className="flex justify-end gap-3">
          <GlassButton variant="ghost" onClick={() => setConfirm(false)}>
            Cancel
          </GlassButton>
          <GlassButton variant="danger" onClick={onDelete}>
            Delete
          </GlassButton>
        </div>
      </Modal>

      <Modal open={leaveModal} onClose={() => setLeaveModal(false)} title="Request leave">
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
            <GlassButton type="button" variant="ghost" onClick={() => setLeaveModal(false)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" disabled={saving}>
              {saving ? "Saving…" : "Submit Request"}
            </GlassButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-on-surface/10 last:border-0">
      <span className="text-sm text-on-surface-v2">{label}</span>
      <span className="text-sm font-medium text-on-surface text-right">{value}</span>
    </div>
  );
}