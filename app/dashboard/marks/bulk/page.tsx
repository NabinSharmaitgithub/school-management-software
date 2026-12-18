"use client";
import { Icon } from "@/components/ui/icon";
import { csvRow } from "@/lib/security";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  bulkSetMarks,
  listClasses,
  listMarksForSubjectTerm,
  listSubjects,
  listExams,
  studentsInClass,
} from "@/lib/data";
import { academicYearsEqual, buildBulkRows, canonicalAcademicYear, currentAcademicYear, detectCsvColumns, gradeFor, parseAcademicYearStart, safeFilenamePart } from "@/lib/utils";
import type { BulkMarkStatus, Class, Subject, Student } from "@/lib/data";
import { Alert, Field, GlassButton, GlassCard, Input, Select, Skeleton, StatusPill } from "@/components/ui";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";

const YEARS = (() => {
  const start = parseAcademicYearStart(currentAcademicYear()) ?? new Date().getFullYear();
  return [canonicalAcademicYear(start - 1), canonicalAcademicYear(start), canonicalAcademicYear(start + 1)];
})();

type Row = {
  student: Student;
  marks: string;
  practical: string;
  status: BulkMarkStatus;
  remarks: string;
  published?: boolean;
};

type GradeInfo = { pct: number; grade: string };

function gradeInfo(obtained: number, max: number): GradeInfo | null {
  if (!isFinite(obtained) || !isFinite(max) || max <= 0) return null;
  const raw = (obtained / max) * 100;
  // Grade from the unrounded percentage (89.5 -> A); display rounded to 1dp.
  return { pct: Math.round(raw * 10) / 10, grade: gradeFor(raw) };
}

function validateMarks(marks: string, max: number): string {
  if (marks.trim() === "") return "";
  const n = Number(marks);
  if (!isFinite(n) || String(marks).trim() === "") return "Enter a valid number";
  if (n < 0) return "Cannot be negative";
  if (n > max) return `Exceeds max (${max})`;
  return "";
}

export default function BulkMarksPage() {
  const scope = useTeacherScope();
  const [classes, setClasses] = useState<Class[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [academicYear, setAcademicYear] = useState(YEARS[1]);
  const [grade, setGrade] = useState("");
  const [section, setSection] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [examTerm, setExamTerm] = useState("");
  const [exams, setExams] = useState<{ id: string; name: string; academic_year: string }[]>([]);
  const [maxMarks, setMaxMarks] = useState("100");
  const [hasPractical, setHasPractical] = useState(false);
  const [maxPracticalMarks, setMaxPracticalMarks] = useState("25");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [error, setError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [overwritePublished, setOverwritePublished] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!scope.ready) return;
    Promise.all([listClasses(), listSubjects(), listExams()])
      .then(([c, s, e]) => {
        const allowedClasses = scope.isAdmin
          ? c
          : c.filter((x) => Object.keys(scope.subjectByClass).includes(x.id));
        setClasses(allowedClasses);
        setSubjects(s);
        setExams(e);
        setExamTerm(e.some((x) => x.name === examTerm) ? examTerm : (e[0]?.name ?? ""));
        setGrade(allowedClasses[0]?.name ?? "");
        setSection(
          allowedClasses[0]
            ? allowedClasses.filter((x) => x.name === allowedClasses[0].name)[0]?.section ?? ""
            : ""
        );
      })
      .catch((e: Error) => setError(e.message || "Could not load classes/subjects."))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.ready, scope.isAdmin, Object.keys(scope.subjectByClass).join(",")]);

  const gradeSections = useMemo(
    () => Array.from(new Set(classes.filter((c) => c.name === grade).map((c) => c.section))),
    [classes, grade]
  );

  const classId = useMemo(
    () => classes.find((c) => c.name === grade && c.section === section)?.id ?? "",
    [classes, grade, section]
  );

  const visibleSubjects = useMemo(() => {
    const base = scope.isAdmin
      ? subjects
      : subjects.filter((sub) => scope.subjectByClass[classId]?.includes(sub.id));
    // Class-level subject assignment: only enforced in the marks-entry screens
    const assigned = classes.find((x) => x.id === classId)?.subjectIds;
    return assigned?.length ? base.filter((sub) => assigned.includes(sub.id)) : base;
  }, [subjects, scope, classId, classes]);

  useEffect(() => {
    const ok = visibleSubjects.some((s) => s.id === subjectId);
    if (subjectId && !ok) setSubjectId("");
  }, [visibleSubjects, subjectId]);

  const max = useMemo(() => Number(maxMarks) || 0, [maxMarks]);
  const maxPrac = useMemo(
    () => (hasPractical ? Number(maxPracticalMarks) || 0 : 0),
    [hasPractical, maxPracticalMarks]
  );

  useEffect(() => {
    if (!classId) {
      setRows([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    studentsInClass(classId)
      .then((students) => {
        if (cancelled) return;
        const sorted = [...students].sort((a, b) => {
          const an = parseInt(a.roll_number, 10) || 0;
          const bn = parseInt(b.roll_number, 10) || 0;
          return an - bn || a.name.localeCompare(b.name);
        });
        setRows(sorted.map((s) => ({ student: s, marks: "", practical: "", status: "marked", remarks: "" })));
        setError("");
      })
      .catch(() => setError("Could not load students for this class."))
      .finally(() => setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [classId]);

  // Preload existing marks for the chosen subject/term/year so re-entry
  // edits what's there instead of starting blank (and overwriting blind).
  useEffect(() => {
    if (!classId || rows.length === 0) return;
    // Switching subject/term/year clears entered values immediately so a
    // previous selection can never contaminate the new one.
    setRows((rs) => rs.map((r) => ({ ...r, marks: "", practical: "", status: "marked" as BulkMarkStatus, remarks: "", published: false })));
    if (!subjectId || !examTerm) return;
    let cancelled = false;
    listMarksForSubjectTerm(subjectId, examTerm)
      .then((existing) => {
        if (cancelled) return;
        const mine = existing.filter(
          (m) =>
            (!m.academic_year || academicYearsEqual(m.academic_year, academicYear)) &&
            (!m.class_id || m.class_id === classId)
        );
        setRows((rs) => {
          const built = buildBulkRows(
            rs.map((r) => ({ id: r.student.id, name: r.student.name, roll: r.student.roll_number })),
            mine
          );
          return rs.map((r, i) => ({
            ...r,
            marks: built[i].obtained,
            practical: built[i].practical,
            status: built[i].status,
            remarks: built[i].remarks,
            published: built[i].published,
          }));
        });
        if (!mine.length) return;
        const first = mine[0];
        if (first.max_marks) setMaxMarks(String(first.max_marks));
        if (first.has_practical) {
          setHasPractical(true);
          if (first.max_practical_marks) setMaxPracticalMarks(String(first.max_practical_marks));
        }
      })
      .catch((e: Error) => { if (!cancelled) setError(`Could not load existing marks: ${e.message}`); });
    return () => { cancelled = true; };
    // rows.length: preload once the roster for the class has loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, subjectId, examTerm, academicYear, rows.length]);

  function patchRow(i: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  const errors = useMemo(
    () =>
      rows.map((r) => (r.status === "marked" ? validateMarks(r.marks, max) : "")),
    [rows, max]
  );
  const pracErrors = useMemo(
    () => rows.map((r) => (r.status === "marked" ? validateMarks(r.practical, maxPrac) : "")),
    [rows, maxPrac]
  );
  const invalidCount =
    errors.filter((e) => e !== "").length + pracErrors.filter((e) => e !== "").length;

  function applyCsv(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      const parsed = parseCsv(text);
      if (parsed.length < 2) {
        setError("CSV needs a header row and at least one data row.");
        return;
      }
      const cols = detectCsvColumns(parsed[0]);
      const rollIdx = cols.roll, nameIdx = cols.name, marksIdx = cols.marks;
      const pracIdx = cols.practical, remarkIdx = cols.remarks;
      if (marksIdx < 0 || (rollIdx < 0 && nameIdx < 0)) {
        setError("CSV must have a Marks column and a Roll or Name column.");
        return;
      }
      setRows((prev) => {
        const next = [...prev];
        const byRoll = new Map(next.map((r) => [r.student.roll_number.trim().toLowerCase(), r]));
        const byName = new Map(next.map((r) => [r.student.name.trim().toLowerCase(), r]));
        for (let i = 1; i < parsed.length; i++) {
          const r = parsed[i];
          let row: Row | undefined;
          if (rollIdx >= 0) row = byRoll.get((r[rollIdx] ?? "").trim().toLowerCase());
          if (!row && nameIdx >= 0) row = byName.get((r[nameIdx] ?? "").trim().toLowerCase());
          if (!row) continue;
          const idx = next.indexOf(row);
          patchImmediate(next, idx, {
            marks: r[marksIdx] ?? "",
            practical: pracIdx >= 0 ? r[pracIdx] ?? "" : row.practical,
            remarks: remarkIdx >= 0 ? (r[remarkIdx] ?? "").trim() : row.remarks,
          });
        }
        return next;
      });
      setError("");
    };
    reader.readAsText(file);
  }

  function patchImmediate(rs: Row[], i: number, patch: Partial<Row>) {
    rs[i] = { ...rs[i], ...patch };
  }

  function downloadTemplate() {
    if (!rows.length) return;
    const headers = ["Roll", "Marks", ...(hasPractical ? ["Practical"] : []), "Remarks"];
    const lines = [csvRow(headers)];
    for (const r of rows)
      lines.push(
csvRow([r.student.roll_number, r.marks, ...(hasPractical ? [r.practical] : []), r.remarks])
      );
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bulk-marks-${safeFilenamePart(grade, "class")}-${safeFilenamePart(section, "section")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const blankCount = rows.filter((r) => r.status === "marked" && r.marks.trim() === "").length;
  const publishedCount = rows.filter((r) => r.published).length;
  const saveableCount = rows.length - blankCount - (overwritePublished ? 0 : publishedCount);

  async function onSave() {
    setError("");
    setSavedMsg("");
    if (saving) return; // double-submit guard
    if (!classId || !subjectId || !examTerm || !max || max <= 0 || (hasPractical && maxPrac <= 0)) {
      setError("Select a class, section, subject, exam and a positive max marks first.");
      return;
    }
    if (!scope.isAdmin && !scope.subjectByClass[classId]?.includes(subjectId)) {
      setError("You can only save marks for subjects you are assigned to.");
      return;
    }
    // Blank marked rows are skipped (blank != 0); absent/exempt rows save
    // their status. Published rows are skipped unless explicitly allowed.
    const entries = rows
      .filter((r) => !(r.status === "marked" && r.marks.trim() === ""))
      .map((r) => {
        const obtained = Number(r.marks) + (hasPractical ? Number(r.practical) || 0 : 0);
        const total = hasPractical ? max + maxPrac : max;
        const info = r.status === "marked" ? gradeInfo(obtained, total) : null;
        return {
          student_id: r.student.id,
          subject_id: subjectId,
          class_id: classId,
          section,
          exam_term: examTerm,
          academic_year: academicYear,
          max_marks: max,
          marks_obtained: r.status === "marked" ? Number(r.marks) : undefined,
          has_practical: hasPractical,
          max_practical_marks: hasPractical ? maxPrac : undefined,
          practical_marks:
            r.status === "marked" && hasPractical && r.practical.trim() !== ""
              ? Number(r.practical)
              : undefined,
          percentage: info?.pct,
          grade: info?.grade,
          status: r.status,
          remarks: r.remarks.trim() || undefined,
          allow_overwrite_published: overwritePublished,
        };
      });
    if (!entries.length) {
      setError("Nothing to save: every row is blank.");
      return;
    }
    setSaving(true);
    try {
      const { saved, skippedPublished } = await bulkSetMarks(entries);
      setSavedMsg(
        `Saved ${saved} marks entries.` +
          (blankCount ? ` ${blankCount} blank row(s) skipped.` : "") +
          (skippedPublished ? ` ${skippedPublished} published row(s) left unchanged.` : "")
      );
      setConfirmOpen(false);
      setOverwritePublished(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (loading || !scope.ready) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading bulk marks">
        <Skeleton className="h-24 w-full" /><Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (!scope.isAdmin && classes.length === 0) {
    return (
      <div className="space-y-6">
        <header className="glass-panel p-4">
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Bulk Marks Entry</h1>
        </header>
        <GlassCard className="p-6">
          <p className="text-sm text-on-surface/60">
            No classes assigned to you yet. Ask an admin to assign you as class or subject teacher
            to start entering marks.
          </p>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Bulk Marks Entry</h1>
          <p className="text-sm text-on-surface/60">
            {rows.length} enrolled students · {invalidCount > 0 && `${invalidCount} row${invalidCount > 1 ? "s" : ""} invalid · `}
            {invalidCount === 0 ? "Ready to save" : "Fix highlighted cells to save"}
          </p>
        </div>
        <div className="flex gap-2">
          <GlassButton variant="ghost" onClick={() => fileRef.current?.click()}>
            <Icon name="upload_file" className="h-5 w-5" />
            Upload CSV
          </GlassButton>
          <GlassButton variant="ghost" onClick={downloadTemplate}>
            <Icon name="download" className="h-5 w-5" />
            Template
          </GlassButton>
          <GlassButton
            onClick={() => {
              setError("");
              setSavedMsg("");
              setConfirmOpen(true);
            }}
            disabled={rows.length === 0 || invalidCount > 0 || !classId || !subjectId || max <= 0 || (hasPractical && maxPrac <= 0)}
            title={rows.length === 0 ? "No students in this class/section" : invalidCount > 0 ? "Fix invalid cells first" : !subjectId ? "Pick a subject first" : max <= 0 ? "Max marks must be positive" : undefined}
          >
            <Icon name="save" className="h-5 w-5" />
            Save All
          </GlassButton>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.txt"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && applyCsv(e.target.files[0])}
        />
      </header>

      <GlassCard className="p-4">
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-8 gap-4">
          <Field label="Academic year">
            <Select value={academicYear} onChange={(e) => setAcademicYear(e.target.value)}>
              {YEARS.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </Select>
          </Field>
          <Field label="Class">
            <Select value={grade} onChange={(e) => setGrade(e.target.value)}>
              {Array.from(new Set(classes.map((c) => c.name))).map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          </Field>
          <Field label="Section">
            <Select value={section} onChange={(e) => setSection(e.target.value)}>
              {gradeSections.length
                ? gradeSections.map((s) => (
                    <option key={s}>{s}</option>
                  ))
                : <option value="">No sections</option>}
            </Select>
          </Field>
          <Field label="Subject">
            <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required>
              <option value="">Select…</option>
              {visibleSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Exam / assessment">
            <Select
              value={examTerm}
              onChange={(e) => setExamTerm(e.target.value)}
              required
            >
              <option value="">Select exam…</option>
              {exams.map((x) => (
                <option key={x.id} value={x.name}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Max marks">
            <Input
              type="number"
              min="1"
              step="1"
              value={maxMarks}
              onChange={(e) => setMaxMarks(e.target.value)}
              required
            />
          </Field>
          <Field label="Has practical">
            <Select
              value={hasPractical ? "yes" : "no"}
              onChange={(e) => setHasPractical(e.target.value === "yes")}
            >
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </Select>
          </Field>
          {hasPractical && (
            <Field label="Max practical marks">
              <Input
                type="number"
                min="1"
                step="1"
                value={maxPracticalMarks}
                onChange={(e) => setMaxPracticalMarks(e.target.value)}
                required
              />
            </Field>
          )}
        </div>
      </GlassCard>

      {savedMsg && (
        <p className="text-xs text-success bg-success/10 border border-success/20 rounded-lg px-3 py-2">
          {savedMsg}
        </p>
      )}
      {error && <Alert message={error} type="error" />}

      <GlassCard className="p-4 overflow-x-auto">
        {rows.length === 0 ? (
          <p className="text-sm text-on-surface/60 py-8 text-center">
            {classes.length === 0
              ? "No classes yet. Create classes in Academics first."
              : visibleSubjects.length === 0
                ? "No subjects available for this class. Assign subjects in Academics first."
                : "No students in this class/section. Pick another class/section, or add students first."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[720px]">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-on-surface/50">
                <th className="pb-3 pr-4">Roll</th>
                <th className="pb-3 pr-4">Student</th>
                <th className="pb-3 pr-4 w-28">Marks / {max}</th>
                {hasPractical && <th className="pb-3 pr-4 w-28">Practical / {maxPrac}</th>}
                <th className="pb-3 pr-4 w-36">Status</th>
                <th className="pb-3 pr-4">%</th>
                <th className="pb-3 pr-4">Grade</th>
                <th className="pb-3">Remarks</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const err = errors[i];
                const pracErr = pracErrors[i];
                const obtained = Number(r.marks) + (hasPractical ? Number(r.practical) || 0 : 0);
                const total = hasPractical ? max + maxPrac : max;
                const info = r.status === "marked" && r.marks.trim() !== "" && !err && !pracErr ? gradeInfo(obtained, total) : null;
                return (
                  <tr key={r.student.id} className="border-t border-on-surface/10 hover:bg-slate-50">
                    <td className="py-2 pr-4 text-on-surface/70">{r.student.roll_number}</td>
                    <td className="py-2 pr-4 font-medium text-on-surface">
                      {r.student.name}
                      {r.published && <span className="block text-[10px] text-on-surface/50">Published</span>}
                    </td>
                    <td className="py-2 pr-4">
                      <Input
                        type="text"
                        inputMode="decimal"
                        value={r.marks}
                        disabled={r.status !== "marked"}
                        onChange={(e) => patchRow(i, { marks: e.target.value })}
                        className={`w-full ${err ? "!border-rose !ring-rose/30 border-2" : ""}`}
                        placeholder={r.status === "marked" ? "0" : "—"}
                      />
                      {err && <p className="text-[10px] text-error mt-0.5">{err}</p>}
                    </td>
                    {hasPractical && (
                      <td className="py-2 pr-4">
                        <Input
                          type="text"
                          inputMode="decimal"
                          value={r.practical}
                          disabled={r.status !== "marked"}
                          onChange={(e) => patchRow(i, { practical: e.target.value })}
                          className={`w-full ${pracErr ? "!border-rose !ring-rose/30 border-2" : ""}`}
                          placeholder={r.status === "marked" ? "0" : "—"}
                        />
                        {pracErr && <p className="text-[10px] text-error mt-0.5">{pracErr}</p>}
                      </td>
                    )}
                    <td className="py-2 pr-4">
                      <Select
                        value={r.status}
                        onChange={(e) => patchRow(i, { status: e.target.value as BulkMarkStatus, marks: e.target.value === "marked" ? r.marks : "" })}
                        className="w-full"
                      >
                        <option value="marked">Marked</option>
                        <option value="absent">Absent</option>
                        <option value="exempt">Exempt</option>
                      </Select>
                    </td>
                    <td className="py-2 pr-4 text-center font-semibold text-on-surface">
                      {r.status === "marked" ? (err ? "—" : `${info?.pct ?? ""}%`) : "—"}
                    </td>
                    <td className="py-2 pr-4 text-center">
                      {r.status === "marked" && !err && info ? <GradePill grade={info.grade} /> : "—"}
                    </td>
                    <td className="py-2">
                      <Input
                        value={r.remarks}
                        onChange={(e) => patchRow(i, { remarks: e.target.value })}
                        className="w-full"
                        placeholder="Optional"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="glass-panel p-6 w-full max-w-md space-y-4">
            <h2 className="text-lg font-semibold">Save {saveableCount} marks entries?</h2>
            <p className="text-sm text-on-surface/70">
              {grade} · {section} · {subjects.find((s) => s.id === subjectId)?.name ?? "Subject"} · {examTerm} ({academicYear}).
              Re-saving overwrites existing entries for this subject & term.
              {blankCount > 0 && ` ${blankCount} blank row(s) will be skipped (blank is not zero).`}
              {publishedCount > 0 && !overwritePublished && ` ${publishedCount} published row(s) will be left unchanged.`}
            </p>
            {publishedCount > 0 && (
              <label className="flex items-center gap-2 text-sm text-on-surface/80 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-[#0F766E]"
                  checked={overwritePublished}
                  onChange={(e) => setOverwritePublished(e.target.checked)}
                />
                Overwrite {publishedCount} published mark(s)
              </label>
            )}
            {error && (
              <p className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">{error}</p>
            )}
            <div className="flex justify-end gap-3">
              <GlassButton variant="ghost" onClick={() => setConfirmOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton onClick={onSave} disabled={saving}>
                {saving ? "Saving…" : "Save Entries"}
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function GradePill({ grade }: { grade: string }) {
  let tone: "success" | "primary" | "warning" | "neutral" | "error" = "error";
  switch (grade) {
    case "A+": tone = "success"; break;
    case "A": tone = "primary"; break;
    case "B+": tone = "primary"; break;
    case "B": tone = "warning"; break;
    case "C": tone = "neutral"; break;
    case "D": tone = "warning"; break;
    case "F": tone = "error"; break;
  }
  return <StatusPill tone={tone}>{grade}</StatusPill>;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQ = false;
      } else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n") {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else if (c !== "\r") cur += c;
  }
  if (cur !== "" || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}