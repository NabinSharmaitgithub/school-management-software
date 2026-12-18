"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useMemo, useState } from "react";
import {
  listClasses,
  studentsInClass,
  listMarksForStudents,
  listSubjects,
  addStudent,
  deleteStudent,
} from "@/lib/data";
import { Alert, Field, GlassButton, GlassCard, Input, Modal, Select, Skeleton, StatusPill } from "@/components/ui";
import { gradeFor, num } from "@/lib/utils";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { ClassAttendance } from "@/components/dashboard/class-attendance";

type Class = { id: string; name: string; section: string };
type Student = { id: string; name: string; roll_number: string; guardian?: string };
type Mark = {
  id: string;
  student_id: string;
  subject_id: string;
  exam_term: string;
  academic_year?: string;
  marks_obtained?: number;
  max_marks: number;
  has_practical?: boolean;
  max_practical_marks?: number;
  practical_marks?: number;
  status?: string;
};
type Tab = "students" | "attendance" | "results";

const BLANK = {
  name: "",
  roll_number: "",
  gender: "",
  email: "",
  phone: "",
  guardian: "",
  address: "",
};

export default function MyClassPage() {
  const scope = useTeacherScope();
  const [classes, setClasses] = useState<Class[]>([]);
  const [classId, setClassId] = useState("");
  const [tab, setTab] = useState<Tab>("students");
  const [students, setStudents] = useState<Student[]>([]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [subjectNames, setSubjectNames] = useState<Record<string, string>>({});
  const [subjectList, setSubjectList] = useState<{ id: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState(BLANK);
  const [term, setTerm] = useState("");
  const [year, setYear] = useState("");
  const [reload, setReload] = useState(0);

  const allowedClasses = useMemo(() => {
    if (scope.isAdmin) return classes;
    return classes.filter((c) => scope.classIds.includes(c.id));
  }, [classes, scope]);

  useEffect(() => {
    if (!scope.ready) return;
    listClasses()
      .then((all) => {
        const mine = scope.isAdmin ? all : all.filter((c) => scope.classIds.includes(c.id));
        setClasses(all);
        if (mine.length === 1) setClassId(mine[0].id);
      })
      .catch((e: Error) => setError(e.message || "Could not load classes."))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.ready, scope.isAdmin, scope.classIds.join(","), reload]);

  useEffect(() => {
    if (!classId) return;
    setLoading(true);
    (async () => {
      try {
        const studs = await studentsInClass(classId);
        // Scoped to this class's students — no download-all marks.
        const [ms, subs] = await Promise.all([
          listMarksForStudents(studs.map((st) => st.id)),
          listSubjects(),
        ]);
        setStudents(studs);
        const names: Record<string, string> = {};
        subs.forEach((s) => (names[s.id] = s.name));
        setSubjectNames(names);
        setSubjectList(subs.map((s) => ({ id: s.id })));
        const allowed = scope.isAdmin ? null : scope.subjectByClass[classId];
        setMarks(ms.filter((m) => !allowed || allowed.includes(m.subject_id)));
        setError("");
      } catch (e) {
        setError((e as Error).message || "Could not load class data.");
      } finally {
        setLoading(false);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, scope.isAdmin, reload]);

  function set<K extends keyof typeof BLANK>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function onAddStudent(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError("");
    if (!form.name.trim()) {
      setError("Student name is required.");
      return;
    }
    setSaving(true);
    try {
      await addStudent({
        name: form.name.trim(),
        roll_number: form.roll_number.trim(),
        class_id: classId,
        gender: form.gender,
        email: form.email.trim(),
        phone: form.phone.trim(),
        guardian: form.guardian.trim(),
        address: form.address.trim(),
        archived: false,
      });
      setAdding(false);
      setForm(BLANK);
      reloadStudents();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onRemove() {
    if (!confirmDelete || saving) return;
    setSaving(true);
    setError("");
    try {
      await deleteStudent(confirmDelete);
      setConfirmDelete(null);
      reloadStudents();
    } catch (err) {
      // Keep the dialog open with the error — closing it read as success.
      setError((err as Error).message || "Could not remove this student.");
    } finally {
      setSaving(false);
    }
  }

  async function reloadStudents() {
    if (!classId) return;
    const studs = await studentsInClass(classId);
    setStudents(studs);
  }

  const terms = useMemo(() => [...new Set(marks.map((m) => m.exam_term).filter(Boolean))], [marks]);
  const years = useMemo(() => [...new Set(marks.map((m) => m.academic_year).filter(Boolean) as string[])].sort().reverse(), [marks]);
  useEffect(() => { if (!term && terms.length) setTerm(terms[terms.length - 1]); }, [terms, term]);
  useEffect(() => { if (!year && years.length) setYear(years[0]); }, [years, year]);
  const rows = useMemo(() => {
    const byStudent: Record<string, Record<string, { obtained: number; max: number }>> = {};
    for (const m of marks.filter((x) =>
      (!term || x.exam_term === term) &&
      (!year || !x.academic_year || x.academic_year === year) &&
      x.status !== "exempt"
    )) {
      byStudent[m.student_id] = byStudent[m.student_id] || {};
      byStudent[m.student_id][m.subject_id] = byStudent[m.student_id][m.subject_id] || {
        obtained: 0,
        max: 0,
      };
      byStudent[m.student_id][m.subject_id].obtained += num(m.marks_obtained) + (m.has_practical ? num(m.practical_marks) : 0);
      byStudent[m.student_id][m.subject_id].max += num(m.max_marks) + (m.has_practical ? num(m.max_practical_marks) : 0);
    }
    return students.map((st) => {
      const sub = byStudent[st.id] ?? {};
      let obtained = 0;
      let max = 0;
      subjectList.forEach((s) => {
        const a = sub[s.id];
        if (a) {
          obtained += a.obtained;
          max += a.max;
        }
      });
      const overall = max > 0 ? (obtained / max) * 100 : null;
      return { student: st, sub, overall, obtained, max };
    });
  }, [students, marks, subjectList, term, year]);

  const classObj = classId ? classes.find((c) => c.id === classId) : null;

  return (
    <div className="space-y-6">
      <header className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">My Class</h1>
          <p className="text-sm text-on-surface/60">
            Manage your class — students, attendance and results.
          </p>
        </div>
        {allowedClasses.length > 1 && (
          <Select value={classId} onChange={(e) => setClassId(e.target.value)} className="w-48">
            <option value="">Select class…</option>
            {allowedClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} {c.section}
              </option>
            ))}
          </Select>
        )}
      </header>

      {error && (
        <div className="space-y-2">
          <Alert message={error} type="error" />
          <GlassButton variant="ghost" onClick={() => setReload((r) => r + 1)}>Retry</GlassButton>
        </div>
      )}
      {!scope.ready ? (
        <div className="space-y-3" role="status" aria-label="Loading my class"><Skeleton className="h-64 w-full" /></div>
      ) : !scope.isAdmin && scope.classIds.length === 0 ? (
        <GlassCard className="p-8 text-center">
          <p className="text-sm text-on-surface/60">
            No classes assigned to you yet. Ask an admin to assign you as class teacher.
          </p>
        </GlassCard>
      ) : !classId ? (
        <GlassCard className="p-8 text-center">
          <p className="text-sm text-on-surface/60">Select a class to continue.</p>
        </GlassCard>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Icon name="groups" className="h-5 w-5 text-primary" />
            <span className="text-sm font-medium text-on-surface">
              {classObj ? `${classObj.name} ${classObj.section}` : classId}
            </span>
            <GlassButton
              variant="ghost"
              onClick={() => setTab("students")}
              className={tab === "students" ? "bg-primary/15 text-primary font-semibold" : ""}
            >
              Students
            </GlassButton>
            <GlassButton
              variant="ghost"
              onClick={() => setTab("attendance")}
              className={tab === "attendance" ? "bg-primary/15 text-primary font-semibold" : ""}
            >
              Attendance
            </GlassButton>
            <GlassButton
              variant="ghost"
              onClick={() => setTab("results")}
              className={tab === "results" ? "bg-primary/15 text-primary font-semibold" : ""}
            >
              Results
            </GlassButton>
          </div>

          {tab === "students" && (
            <GlassCard className="p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <p className="text-sm text-on-surface/60">{students.length} students</p>
                <GlassButton onClick={() => setAdding(true)}>
                  <Icon name="add" className="h-5 w-5" />
                  Add Student
                </GlassButton>
              </div>

              {loading ? (
                <div className="space-y-2" role="status" aria-label="Loading students"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>
              ) : students.length === 0 ? (
                <p className="text-sm text-on-surface/60 py-8 text-center">
                  No students in this class yet. Click “Add Student” to add the first one.
                </p>
              ) : (
                <div className="space-y-2">
                  {students.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200"
                    >
                      <span className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center font-semibold text-xs shrink-0">
                        {s.name
                          .split(" ")
                          .slice(0, 2)
                          .map((w) => w[0])
                          .join("")
                          .toUpperCase()}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-on-surface truncate">{s.name}</p>
                        <p className="text-xs text-on-surface/50">
                          Roll {s.roll_number || "—"}
                          {s.guardian ? ` · ${s.guardian}` : ""}
                        </p>
                      </div>
                      {scope.isAdmin && (
                      <button
                        onClick={() => setConfirmDelete(s.id)}
                        className="glass-btn-ghost w-8 h-8 rounded-lg flex items-center justify-center text-on-surface/60 hover:text-rose"
                        title={`Remove ${s.name}`}
                        aria-label={`Remove ${s.name}`}
                      >
                        <Icon name="person_remove" className="h-5 w-5" />
                      </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>
          )}

          {tab === "attendance" && (
            <GlassCard className="p-4 sm:p-6">
              <ClassAttendance classId={classId} />
            </GlassCard>
          )}

          {tab === "results" && (
            <GlassCard className="p-4 sm:p-6 overflow-x-auto">
              <div className="mb-4 flex flex-wrap gap-3">
                <Field label="Exam term">
                  <Select value={term} onChange={(e) => setTerm(e.target.value)} className="!w-auto">
                    {terms.length === 0 && <option value="">No terms yet</option>}
                    {terms.map((t) => <option key={t} value={t}>{t}</option>)}
                  </Select>
                </Field>
                <Field label="Academic year">
                  <Select value={year} onChange={(e) => setYear(e.target.value)} className="!w-auto">
                    {years.length === 0 && <option value="">—</option>}
                    {years.map((y) => <option key={y} value={y}>{y}</option>)}
                  </Select>
                </Field>
              </div>
              {loading ? (
                <div className="space-y-2" role="status" aria-label="Loading results"><Skeleton className="h-40 w-full" /></div>
              ) : rows.length === 0 ? (
                <p className="text-sm text-on-surface/60 py-8 text-center">
                  No students in this class yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[480px]">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-on-surface/50">
                      <th className="pb-3 pr-4">Student</th>
                      {subjectList.map((s) => (
                        <th key={s.id} className="pb-3 pr-4 hidden sm:table-cell text-center">
                          {subjectNames[s.id] ?? "Subject"}
                        </th>
                      ))}
                      <th className="pb-3 text-center">Overall</th>
                      <th className="pb-3 text-center">Grade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.student.id} className="border-t border-on-surface/10 hover:bg-slate-50">
                        <td className="py-3 pr-4 font-medium text-on-surface">{row.student.name}</td>
                        {subjectList.map((s) => {
                          const a = row.sub[s.id];
                          const pct = a && a.max > 0 ? Math.round((a.obtained / a.max) * 100) : null;
                          return (
                            <td key={s.id} className="py-3 pr-4 hidden sm:table-cell text-center text-on-surface/70">
                              {pct === null ? "—" : `${pct}%`}
                            </td>
                          );
                        })}
                        <td className="py-3 text-center font-semibold text-on-surface">
                          {row.overall === null ? "—" : `${Math.round(row.overall)}%`}
                        </td>
                        <td className="py-3 text-center">
                          {row.overall === null ? <span className="text-on-surface/40">—</span> : <StatusPill tone="primary">{gradeFor(row.overall)}</StatusPill>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  </table>
                </div>
              )}
            </GlassCard>
          )}
        </>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title="Add student" wide>
        <form className="space-y-4" onSubmit={onAddStudent}>
          <Field label="Class">
            <Input value={classObj ? `${classObj.name} ${classObj.section}` : classId} disabled />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Full name *">
              <Input placeholder="e.g. Alex Johnson" value={form.name} onChange={(e) => set("name", e.target.value)} required />
            </Field>
            <Field label="Roll number">
              <Input placeholder="e.g. S-1024" value={form.roll_number} onChange={(e) => set("roll_number", e.target.value)} />
            </Field>
            <Field label="Gender">
              <Select value={form.gender} onChange={(e) => set("gender", e.target.value)}>
                <option value="">Select…</option>
                <option>Male</option>
                <option>Female</option>
                <option>Other</option>
              </Select>
            </Field>
            <Field label="Guardian / Parent">
              <Input placeholder="Parent or guardian name" value={form.guardian} onChange={(e) => set("guardian", e.target.value)} />
            </Field>
            <Field label="Phone">
              <Input placeholder="e.g. 98XXXXXXXX" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
            </Field>
            <Field label="Email" className="sm:col-span-2">
              <Input type="email" placeholder="student@school.edu" value={form.email} onChange={(e) => set("email", e.target.value)} />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <Input placeholder="Home address" value={form.address} onChange={(e) => set("address", e.target.value)} />
            </Field>
          </div>

          {error && (
            <p className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <GlassButton type="button" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" disabled={saving}>
              {saving ? (
                <Icon name="progress_activity" className="h-5 w-5 animate-spin" />
              ) : (
                <Icon name="save" className="h-5 w-5" />
              )}
              Save Student
            </GlassButton>
          </div>
        </form>
      </Modal>

      <Modal open={!!confirmDelete} onClose={() => setConfirmDelete(null)} title="Remove student?">
        <p className="text-sm text-on-surface/70 mb-6">
          This will permanently remove the student and their records from this class. This action cannot be undone.
        </p>
        {error && (
          <p role="alert" className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2 mb-4">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <GlassButton variant="ghost" onClick={() => setConfirmDelete(null)}>
            Cancel
          </GlassButton>
          <GlassButton variant="danger" onClick={onRemove}>
            Remove
          </GlassButton>
        </div>
      </Modal>
    </div>
  );
}