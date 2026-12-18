"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useMemo, useState } from "react";
import {
  listAssignments,
  listClasses,
  listStaff,
  listSubjects,
  assignClassTeacher,
  assignSubjectTeacher,
  unassignAssignment,
} from "@/lib/data";
import type { Assignment, Class, Staff, Subject } from "@/lib/data";
import { Alert, Field, GlassButton, GlassCard, Modal, Select, Skeleton } from "@/components/ui";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";

export default function AssignmentsPage() {
  const scope = useTeacherScope();
  const [classes, setClasses] = useState<Class[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [ctForm, setCtForm] = useState({ class_id: "", email: "" });
  const [stForm, setStForm] = useState({ class_id: "", subject_id: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<Assignment | null>(null);

  const load = async () => {
    try {
      const [c, s, st, a] = await Promise.all([
        listClasses(),
        listSubjects(),
        listStaff(),
        listAssignments(),
      ]);
      setClasses(c);
      setSubjects(s);
      setStaff(st);
      setAssignments(a);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (scope.ready && scope.isAdmin) load();
  }, [scope.ready, scope.isAdmin]);

  const candidates = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of staff) {
      if (s.email) map.set(s.email.trim().toLowerCase(), s.name || s.email);
    }
    return Array.from(map, ([email, name]) => ({ email, name }));
  }, [staff]);

  const nameFor = (email: string) =>
    candidates.find((c) => c.email === email)?.name ?? email;

  const classTeacherByClass = useMemo(() => {
    const out: Record<string, Assignment> = {};
    for (const a of assignments) {
      if (a.type === "class_teacher") out[a.class_id] = a;
    }
    return out;
  }, [assignments]);

  const subjectAssignments = useMemo(
    () => assignments.filter((a) => a.type === "subject_teacher"),
    [assignments]
  );

  const className = (id: string) => {
    const c = classes.find((x) => x.id === id);
    return c ? `${c.name} ${c.section}`.trim() : id;
  };

  async function onAssignClass(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!ctForm.class_id || !ctForm.email) {
      setError("Choose a class and a teacher to assign.");
      return;
    }
    setBusy(true);
    try {
      await assignClassTeacher(ctForm.class_id, ctForm.email, nameFor(ctForm.email));
      await load();
      setCtForm((f) => ({ ...f, email: "" }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onAssignSubject(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!stForm.class_id || !stForm.subject_id || !stForm.email) {
      setError("Choose a class, subject and teacher to assign.");
      return;
    }
    setBusy(true);
    try {
      await assignSubjectTeacher(
        stForm.class_id,
        stForm.subject_id,
        stForm.email,
        nameFor(stForm.email)
      );
      await load();
      setStForm((f) => ({ ...f, email: "" }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onRemove(id: string) {
    setError("");
    try {
      await unassignAssignment(id);
      setConfirmRemove(null);
      await load();
    } catch (err) {
      setError((err as Error).message || "Could not unassign.");
    }
  }

  if (!scope.ready) {
    return <div className="space-y-3" role="status" aria-label="Loading assignments"><Skeleton className="h-64 w-full" /></div>;
  }

  if (!scope.isAdmin) {
    return (
      <GlassCard className="p-6">
        <p className="text-sm text-on-surface/60">
          Only admins can assign class and subject teachers.
        </p>
      </GlassCard>
    );
  }

  return (
    <div className="space-y-6">
      <header className="glass-panel p-4">
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Assign Teachers</h1>
        <p className="text-sm text-on-surface/60">
          Class teachers manage their whole class (roster, attendance, marks). Subject teachers
          manage marks for their subject only.
        </p>
      </header>

      {error && (
        <div className="space-y-2">
          <Alert message={error} type="error" />
          <GlassButton variant="ghost" onClick={() => { setLoading(true); load(); }}>Retry</GlassButton>
        </div>
      )}

      {loading ? (
        <div className="space-y-3" role="status" aria-label="Loading assignments"><Skeleton className="h-40 w-full" /><Skeleton className="h-40 w-full" /></div>
      ) : (
        <>
          <GlassCard className="p-4 sm:p-6">
            <h2 className="text-base font-semibold mb-1">Class teachers</h2>
            <p className="text-xs text-on-surface/60 mb-4">
              Grant a teacher full access over a class&apos;s activities.
            </p>
            <form className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end mb-6" onSubmit={onAssignClass}>
              <Field label="Class">
                <Select
                  value={ctForm.class_id}
                  onChange={(e) => setCtForm((f) => ({ ...f, class_id: e.target.value }))}
                >
                  <option value="">Select class…</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.section}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Class teacher">
                <Select
                  value={ctForm.email}
                  onChange={(e) => setCtForm((f) => ({ ...f, email: e.target.value }))}
                >
                  <option value="">Select teacher…</option>
                  {candidates.map((c) => (
                    <option key={c.email} value={c.email}>
                      {c.name} — {c.email}
                    </option>
                  ))}
                </Select>
              </Field>
              <GlassButton type="submit" disabled={busy || !ctForm.class_id || !ctForm.email} title={!ctForm.class_id ? "Select a class first" : !ctForm.email ? "Select a teacher first" : undefined}>
                Assign
              </GlassButton>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[560px]">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-on-surface/50">
                    <th className="pb-3 pr-4">Class</th>
                    <th className="pb-3 pr-4">Class teacher</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {classes.length === 0 && (
                    <tr>
                      <td className="py-3 text-on-surface/60">No classes yet.</td>
                    </tr>
                  )}
                  {classes.map((c) => {
                    const a = classTeacherByClass[c.id];
                    return (
                      <tr key={c.id} className="border-t border-on-surface/10 hover:bg-slate-50">
                        <td className="py-3 pr-4 font-medium text-on-surface">
                          {c.name} {c.section}
                        </td>
                        <td className="py-3 pr-4 text-on-surface/70">
                          {a ? (
                            <span>
                              {a.name} <span className="text-on-surface/40">({a.email})</span>
                            </span>
                          ) : (
                            <span className="text-on-surface/40">Unassigned</span>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          {a && (
                            <button
                              onClick={() => setConfirmRemove(a)}
                              aria-label={`Unassign ${a.name ?? a.email} as class teacher of ${c.name} ${c.section}`}
                              className="glass-btn-ghost w-11 h-11 rounded-lg flex items-center justify-center text-on-surface/60 hover:text-rose"
                            >
                              <Icon name="person_remove" className="h-5 w-5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </GlassCard>

          <GlassCard className="p-4 sm:p-6">
            <h2 className="text-base font-semibold mb-1">Subject teachers</h2>
            <p className="text-xs text-on-surface/60 mb-4">
              Grant a teacher marks access for one subject in a class.
            </p>
            <form className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end mb-6" onSubmit={onAssignSubject}>
              <Field label="Class">
                <Select
                  value={stForm.class_id}
                  onChange={(e) => {
                    setStForm((f) => ({ ...f, class_id: e.target.value, subject_id: "" }));
                  }}
                >
                  <option value="">Select class…</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.section}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Subject">
                <Select
                  value={stForm.subject_id}
                  onChange={(e) => setStForm((f) => ({ ...f, subject_id: e.target.value }))}
                >
                  <option value="">Select subject…</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Subject teacher">
                <Select
                  value={stForm.email}
                  onChange={(e) => setStForm((f) => ({ ...f, email: e.target.value }))}
                >
                  <option value="">Select teacher…</option>
                  {candidates.map((c) => (
                    <option key={c.email} value={c.email}>
                      {c.name} — {c.email}
                    </option>
                  ))}
                </Select>
              </Field>
              <GlassButton type="submit" disabled={busy || !stForm.class_id || !stForm.subject_id || !stForm.email} title={!stForm.class_id ? "Select a class first" : !stForm.subject_id ? "Select a subject first" : !stForm.email ? "Select a teacher first" : undefined}>
                Assign
              </GlassButton>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[560px]">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-on-surface/50">
                    <th className="pb-3 pr-4">Class</th>
                    <th className="pb-3 pr-4">Subject</th>
                    <th className="pb-3 pr-4">Subject teacher</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {subjectAssignments.length === 0 && (
                    <tr>
                      <td className="py-3 text-on-surface/60" colSpan={4}>
                        No subject teachers assigned yet.
                      </td>
                    </tr>
                  )}
                  {subjectAssignments.map((a) => {
                    const subj = subjects.find((x) => x.id === a.subject_id);
                    return (
                      <tr key={a.id} className="border-t border-on-surface/10 hover:bg-slate-50">
                        <td className="py-3 pr-4 font-medium text-on-surface">{className(a.class_id)}</td>
                        <td className="py-3 pr-4 text-on-surface/70">{subj?.name ?? a.subject_id}</td>
                        <td className="py-3 pr-4 text-on-surface/70">
                          {a.name} <span className="text-on-surface/40">({a.email})</span>
                        </td>
                        <td className="py-3 text-right">
                          <button
                            onClick={() => setConfirmRemove(a)}
                            aria-label={`Unassign ${a.name ?? a.email} from ${subj?.name ?? "subject"} in ${className(a.class_id)}`}
                            className="glass-btn-ghost w-11 h-11 rounded-lg flex items-center justify-center text-on-surface/60 hover:text-rose"
                          >
                            <Icon name="person_remove" className="h-5 w-5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </>
      )}

      <Modal open={!!confirmRemove} onClose={() => setConfirmRemove(null)} title="Unassign teacher?">
        <p className="text-sm text-on-surface/70 mb-6">
          {confirmRemove && (
            <>Remove {confirmRemove.name ?? confirmRemove.email} as{" "}
            {confirmRemove.type === "class_teacher"
              ? `class teacher of ${className(confirmRemove.class_id)}`
              : `${subjects.find((x) => x.id === confirmRemove.subject_id)?.name ?? "subject"} teacher in ${className(confirmRemove.class_id)}`}
            ? They will lose that access immediately.</>
          )}
        </p>
        {error && <Alert message={error} type="error" />}
        <div className="flex justify-end gap-3 pt-2">
          <GlassButton variant="ghost" onClick={() => setConfirmRemove(null)}>Cancel</GlassButton>
          <GlassButton variant="danger" onClick={() => confirmRemove && onRemove(confirmRemove.id)}>Unassign</GlassButton>
        </div>
      </Modal>
    </div>
  );
}