"use client";
import { Icon } from "@/components/ui/icon";
import { csvRow } from "@/lib/security";

import { useEffect, useMemo, useRef, useState } from "react";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import {
  listClasses,
  listStudents,
  listSubjects,
  listMarks,
  listAttendance,
  listExams,
  getAdminSettings,
  getSchoolSettings,
} from "@/lib/data";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import type { Class, Subject, Mark, AttendanceEntry, SchoolSettings, Exam } from "@/lib/data";
import { Alert, Field, GlassButton, GlassCard, Select, Skeleton } from "@/components/ui";
import { academicYearsEqual, gradeFor, gradeFromBands, gpaFor, num, parseAcademicYearStart, parseGradeBands, rankFor, resultLabel } from "@/lib/utils";

function grade(pct: number) {
  return gradeFor(pct);
}
function gpa(pct: number) {
  return gpaFor(pct);
}

export default function ReportCardsPage() {
  const scope = useTeacherScope();
  const [bands, setBands] = useState<{ grade: string; min: number; gpa: number }[]>([]);
  const [reload, setReload] = useState(0);
  const [classes, setClasses] = useState<Class[]>([]);
  const [students, setStudents] = useState<{ id: string; name: string; roll_number: string; class_id: string; guardian?: string; phone?: string; gender?: string; father_name?: string; mother_name?: string; dob?: string; address?: string }[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [attendance, setAttendance] = useState<AttendanceEntry[]>([]);
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [classId, setClassId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [term, setTerm] = useState("");
  const [inclAttendance, setInclAttendance] = useState(true);
  const [inclRemarks, setInclRemarks] = useState(true);
  const [inclRank, setInclRank] = useState(true);
  const reportRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const [c, st, su, m, a, e, set, admin] = await Promise.all([
          listClasses(),
          listStudents(),
          listSubjects(),
          listMarks(),
          listAttendance(),
          listExams(),
          getSchoolSettings(),
          getAdminSettings().catch(() => ({})),
        ]);
        const storedGrades = (admin as { academic?: { grades?: { grade: string; range: string; gpa?: number }[] } }).academic?.grades;
        if (storedGrades?.length) setBands(parseGradeBands(storedGrades));
        setClasses(c);
        setStudents(
          st.map((s) => ({ id: s.id, name: s.name, roll_number: s.roll_number, class_id: s.class_id, guardian: s.guardian, phone: s.phone, gender: s.gender, father_name: s.father_name, mother_name: s.mother_name, dob: s.dob, address: s.address }))
        );
        setSubjects(su);
        setMarks(m);
        setAttendance(a);
        setExams(e);
        setSettings(set);
        // Documents hub passes the preselected student via ?id=
        const qs = new URLSearchParams(window.location.search).get("id");
        const preselected = qs ? st.find((s) => s.id === qs) : undefined;
        if (preselected) {
          setClassId(preselected.class_id);
          setStudentId(preselected.id);
        } else {
          setClassId(c[0]?.id ?? "");
        }
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [reload]);

  const visibleClasses = useMemo(
    () => (scope.isAdmin ? classes : classes.filter((c) => c.id in scope.subjectByClass || scope.classIds.includes(c.id))),
    [classes, scope.isAdmin, scope.subjectByClass, scope.classIds]
  );
  const classStudents = useMemo(
    () => students.filter((s) => s.class_id === classId),
    [students, classId]
  );

  const terms = useMemo(
    () => exams.map((e) => e.name),
    [exams]
  );

  useEffect(() => {
    if (term === "" && terms.length) setTerm(terms[0]);
  }, [terms, term]);

  const student = classStudents.find((s) => s.id === studentId) ?? classStudents[0];

  useEffect(() => {
    // Only reset when the selected student is not in this class — never
    // clobber a ?id= preselection.
    if (!classStudents.some((s) => s.id === studentId)) {
      setStudentId(classStudents[0]?.id ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, classStudents.length]);

  // Only marks for the selected exam's academic year, and never explicitly
  // unpublished ones. Legacy marks with no year/published flag are included
  // (they predate those fields); published === false is always excluded.
  const examYear = exams.find((e) => e.name === term)?.academic_year;
  const usableMarks = useMemo(
    () =>
      marks.filter(
        (m) =>
          m.exam_term === term &&
          m.published !== false &&
          (!m.academic_year || !examYear || academicYearsEqual(m.academic_year, examYear))
      ),
    [marks, term, examYear]
  );

  type Row = {
    subject: string;
    status: "marked" | "absent" | "exempt";
    theory: number;
    practical: number;
    total: number;
    max: number;
    pct: number;
    grade: string;
    gpa: number;
  };

  const rows = useMemo<Row[]>(() => {
    if (!student) return [];
    return subjects
      .map((sub): Row | null => {
        const m = usableMarks.find((x) => x.student_id === student.id && x.subject_id === sub.id);
        if (!m) return null;
        const maxT = num(m.max_marks) + (m.has_practical ? num(m.max_practical_marks) : 0);
        if (m.status === "absent") {
          // Absent: shown as AB, counts 0 against the full max, fails the subject.
          return { subject: sub.name, status: "absent", theory: 0, practical: 0, total: 0, max: maxT, pct: 0, grade: "AB", gpa: 0 };
        }
        if (m.status === "exempt") {
          // Exempt: shown, but excluded from totals/GPA/rank entirely.
          return { subject: sub.name, status: "exempt", theory: 0, practical: 0, total: 0, max: 0, pct: 0, grade: "EX", gpa: 0 };
        }
        const theory = num(m.marks_obtained);
        const practical = m.has_practical ? num(m.practical_marks) : 0;
        const total = theory + practical;
        const pct = maxT > 0 ? (total / maxT) * 100 : 0;
        const band = gradeFromBands(pct, bands);
        return { subject: sub.name, status: "marked", theory, practical, total, max: maxT, pct, grade: band?.grade ?? gradeFor(pct), gpa: band?.gpa ?? gpaFor(pct) };
      })
      .filter((r): r is Row => r !== null);
  }, [student, subjects, usableMarks, bands]);

  const counted = rows.filter((r) => r.status !== "exempt");
  const sumTotal = counted.reduce((s, r) => s + r.total, 0);
  const sumMax = counted.reduce((s, r) => s + r.max, 0);
  const overallRaw = sumMax > 0 ? (sumTotal / sumMax) * 100 : 0;
  const overall = Math.round(overallRaw * 10) / 10;
  const overallGpa = counted.length
    ? Math.round((counted.reduce((s, r) => s + r.gpa, 0) / counted.length) * 100) / 100
    : 0;
  const hasMarks = counted.length > 0;
  const passMark = settings?.pass_mark ?? 35;
  const passed = hasMarks && counted.every((r) => r.status === "marked" && r.pct >= passMark);

  const attendancePct = useMemo<number | null>(() => {
    if (!student) return null;
    const startYear = examYear ? parseAcademicYearStart(examYear) : null;
    const recs = attendance.filter((a) =>
      a.student_id === student.id &&
      (startYear == null || (a.date >= `${startYear}-04-01` && a.date <= `${startYear + 1}-03-31`))
    );
    if (!recs.length) return null; // no records != 100%
    const attended = recs.filter((a) => a.status !== "absent").length;
    return Math.round((attended / recs.length) * 1000) / 10;
  }, [attendance, student, examYear]);

  // Single rank calculation: the tabulation below is the only place ranks
  // are computed; the individual card reads its rank from there.
  const tabulation = useMemo(() => {
    const idOf = (name: string) => subjects.find((x) => x.name === name)?.id;
    const columns = subjects
      .map((s) => s.name)
      .filter((name) =>
        usableMarks.some(
          (m) => m.subject_id === idOf(name) && classStudents.some((s2) => s2.id === m.student_id)
        )
      );
    const base = classStudents.map((st) => {
      let total = 0, max = 0, gpaSum = 0, n = 0, pass = true, any = false;
      const cells = columns.map((name) => {
        const m = usableMarks.find((x) => x.student_id === st.id && x.subject_id === idOf(name));
        if (!m || m.status === "exempt") return null;
        any = true;
        const mx = num(m.max_marks) + (m.has_practical ? num(m.max_practical_marks) : 0);
        if (m.status === "absent") {
          max += mx; n++; pass = false;
          return "AB";
        }
        const t = num(m.marks_obtained) + (m.has_practical ? num(m.practical_marks) : 0);
        total += t; max += mx; n++;
        const pct = mx > 0 ? (t / mx) * 100 : 0;
        gpaSum += gradeFromBands(pct, bands)?.gpa ?? gpaFor(pct);
        if (pct < passMark) pass = false;
        return t;
      });
      const pct = max > 0 ? (total / max) * 100 : null;
      return {
        st, cells, total, max, pct,
        grade: pct === null ? "—" : gradeFromBands(pct, bands)?.grade ?? gradeFor(pct),
        gpa: n ? gpaSum / n : 0,
        pass: any && pass,
      };
    });
    return {
      columns,
      scoredCount: base.filter((x) => x.pct !== null).length,
      rows: base.map((r) => ({
        ...r,
        rank: rankFor(r.pct, base.map((x) => x.pct))?.rank ?? null,
      })),
    };
  }, [classStudents, subjects, usableMarks, bands, passMark]);

  const classRank = student
    ? tabulation.rows.find((r) => r.st.id === student.id)?.rank ?? null
    : null;

  function exportCsv() {
    const { columns, rows } = tabulation;
    if (!rows.length) return;
    const esc = (v: string | number | null) => {
      const s = v === null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ["Roll No.", "Student Name", ...columns, "Total Marks", "Percentage", "Grade", "GPA", "Rank", "Result"];
    const lines = [csvRow(head)];
    for (const r of rows)
      lines.push(
csvRow([r.st.roll_number, r.st.name, ...r.cells, r.pct === null ? "" : r.total, r.pct === null ? "" : `${r.pct.toFixed(2)}%`, r.grade, r.pct === null ? "" : r.gpa.toFixed(2), r.rank ?? "", r.pct === null ? resultLabel(null, passMark) : r.pass ? "PASS" : "FAIL"])
      );
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tabulation-${`${className}${section}`.trim().replace(/\s+/g, "_") || "class"}-${term.replace(/\s+/g, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const className = classes.find((c) => c.id === classId)?.name ?? "";
  const section = classes.find((c) => c.id === classId)?.section ?? "";

  async function onPrint() {
    const el = reportRef.current;
    if (!el) return;
    setDownloading(true);
    try {
      // Render at higher resolution so text stays crisp; we measure the REAL
      // rendered height here, never a fixed A4-multiple.
      const canvas = await html2canvas(el, { scale: 2, backgroundColor: "#ffffff" });
      const img = canvas.toDataURL("image/jpeg", 0.95);

      const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();   // 595.28 pt
      const pageH = pdf.internal.pageSize.getHeight();  // 841.89 pt

      // Fit width -> exact px->pt ratio from the real canvas.
      const imgW = pageW;
      const imgH = (canvas.height * pageW) / canvas.width;

      // Page count derived from actual content height (never a fixed A4-multiple).
      // ceil() never leaves a trailing blank page: the last page always draws
      // whatever real content overflows, and a content-height exact multiple
      // yields exactly that many pages.
      const pages = Math.max(1, Math.ceil(imgH / pageH));
      for (let i = 0; i < pages; i++) {
        if (i > 0) pdf.addPage();
        pdf.addImage(img, "JPEG", 0, -(i * pageH), imgW, imgH);
      }

      console.log(
        `Report card PDF: canvas=${canvas.width}x${canvas.height}px, ` +
        `content height=${imgH.toFixed(1)}pt, page height=${pageH}pt, pages=${pdf.getNumberOfPages()}`
      );

      pdf.save(`report-card-${student?.name?.replace(/\s+/g, "_") ?? "student"}.pdf`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="space-y-6 print:space-y-0">
      <header className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Report Card Studio</h1>
          <p className="text-sm text-on-surface/60">School profile, and generate class reports</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <GlassButton onClick={onPrint} disabled={downloading || !student || !term} title={!student ? "Pick a student first" : !term ? "Pick an exam term first" : downloading ? "Generating…" : undefined}>
            <Icon name="download" className="h-5 w-5" />
            {downloading ? "Generating…" : "Download PDF"}
          </GlassButton>
          <GlassButton variant="ghost" onClick={exportCsv} disabled={!tabulation.rows.length} title={!tabulation.rows.length ? "No students in this class to export" : undefined}>
            <Icon name="grid_on" className="h-5 w-5" />
            Export Class CSV
          </GlassButton>
        </div>
      </header>

      {error && (
        <div className="space-y-2 print:hidden">
          <Alert message={error} type="error" />
          <GlassButton variant="ghost" onClick={() => { setError(""); setLoading(true); setReload((r) => r + 1); }}>Retry</GlassButton>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-9 gap-6">
        {/* ── Configuration ─────────────────────────────────── */}
        <GlassCard className="lg:col-span-3 p-4 space-y-5 print:hidden">
          <div>
            <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Icon name="filter_list" className="h-5 w-5 text-primary/60" />
              Target Selection
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Class">
                <Select value={classId} onChange={(e) => setClassId(e.target.value)}>
                  {visibleClasses.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} {c.section}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Exam Term">
                <Select value={term} onChange={(e) => setTerm(e.target.value)}>
                  {terms.length === 0 && <option>—</option>}
                  {terms.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </Select>
              </Field>
            </div>
          <div>
              <Field label="Student">
                <Select value={student?.id ?? ""} onChange={(e) => setStudentId(e.target.value)}>
                  {classStudents.length === 0 && <option>—</option>}
                  {classStudents.map((s) => (
                    <option key={s.id} value={s.id}>{s.roll_number ? `${s.roll_number} · ` : ""}{s.name}</option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>

          <div>
            <h2 className="text-sm font-semibold mb-3">Inclusions</h2>
            <div className="space-y-2">
              {[
                ["Attendance summary", inclAttendance, setInclAttendance],
                ["Class teacher remarks", inclRemarks, setInclRemarks],
                ["Class rank", inclRank, setInclRank],
              ].map(([label, val, set]) => (
                <label key={label as string} className="flex items-center gap-2 text-sm text-on-surface/80 cursor-pointer">
                  <input
                    type="checkbox"
                    className="accent-[#0F766E]"
                    checked={val as boolean}
                    onChange={(e) => (set as (b: boolean) => void)(e.target.checked)}
                  />
                  {label as string}
                </label>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-on-surface/10">
            <p className="text-xs text-on-surface/50 mb-2">
              Previewing: <span className="font-medium text-on-surface">{student?.name ?? "—"}</span> ({classStudents.length} students in class)
            </p>
          </div>
        </GlassCard>

        {/* ── Preview ───────────────────────────────────────── */}
        <div className="lg:col-span-6">
          {loading || !scope.ready ? (
            <div className="space-y-3" role="status" aria-label="Loading report card"><Skeleton className="h-72 w-full" /></div>
          ) : !student ? (
            <GlassCard className="p-8 text-center text-sm text-on-surface/60">No students in this selection.</GlassCard>
          ) : (
            <div ref={reportRef} key={`print-${student.id}`} className="print-doc bg-white text-slate-900 rounded-xl border border-slate-200 shadow-lg p-8 max-w-[850px] mx-auto print:shadow-none print:border-0 print:p-0">
              {/* Header */}
              <div className="flex items-center justify-between border-b-2 border-slate-900 pb-5 mb-6">
                <div className="flex items-center gap-5">
                  {settings?.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={settings.logo_url} alt="logo" className="w-[70px] h-[70px] rounded-full object-cover shadow" />
                  ) : null}
                  <div>
                    <h1 className="text-[26px] font-bold text-slate-900 leading-tight">{settings?.school_name ?? "School"}</h1>
                    <p className="text-sm text-slate-500">{settings?.school_address ?? ""} · Academic Session {examYear ?? ""}</p>
                  </div>
                </div>
                <div className="text-right">
                  <h2 className="text-lg font-bold text-blue-600 uppercase tracking-wider">Grade Sheet</h2>
                  <span className="text-xs text-slate-500">{term}</span>
                </div>
              </div>

              {/* Student details */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-5 mb-6">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3">
                  <div>
                    <span className="block text-[11px] font-semibold uppercase text-slate-500">Student Name</span>
                    <span className="text-sm font-semibold text-slate-800">{student.name}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-semibold uppercase text-slate-500">Class & Roll No.</span>
                    <span className="text-sm font-semibold text-slate-800">{className}{section ? `-${section}` : ""} (Roll: {student.roll_number})</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-semibold uppercase text-slate-500">Date of Birth</span>
                    <span className="text-sm font-semibold text-slate-800">{student.dob ?? "—"}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-semibold uppercase text-slate-500">Contact Number</span>
                    <span className="text-sm font-semibold text-slate-800">{student.phone ?? "—"}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-semibold uppercase text-slate-500">Father&apos;s Name</span>
                    <span className="text-sm font-semibold text-slate-800">{student.father_name ?? student.guardian ?? "—"}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-semibold uppercase text-slate-500">Mother&apos;s Name</span>
                    <span className="text-sm font-semibold text-slate-800">{student.mother_name ?? "—"}</span>
                  </div>
                  <div className="sm:col-span-3">
                    <span className="block text-[11px] font-semibold uppercase text-slate-500">Permanent Address</span>
                    <span className="text-sm font-semibold text-slate-800">{student.address ?? "—"}</span>
                  </div>
                </div>
              </div>

              {/* Marks table */}
              <div className="w-full overflow-x-auto mb-6">
                <table className="w-full border-collapse text-left min-w-[560px]">
                  <thead>
                    <tr className="bg-slate-900 text-white">
                      <th className="py-3 px-3.5 text-xs font-semibold uppercase tracking-wide text-center">S.N.</th>
                      <th className="py-3 px-3.5 text-xs font-semibold uppercase tracking-wide">Subject</th>
                      <th className="py-3 px-3.5 text-xs font-semibold uppercase tracking-wide text-center">Theory</th>
                      <th className="py-3 px-3.5 text-xs font-semibold uppercase tracking-wide text-center">Practical</th>
                      <th className="py-3 px-3.5 text-xs font-semibold uppercase tracking-wide text-center">Total</th>
                      <th className="py-3 px-3.5 text-xs font-semibold uppercase tracking-wide text-center">Percentage</th>
                      <th className="py-3 px-3.5 text-xs font-semibold uppercase tracking-wide text-center">Grade</th>
                      <th className="py-3 px-3.5 text-xs font-semibold uppercase tracking-wide text-center">GPA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={r.subject} className={i % 2 === 0 ? "bg-slate-50" : ""}>
                        <td className="py-3 px-3.5 text-sm border-b border-slate-200 text-center">{i + 1}</td>
                        <td className="py-3 px-3.5 text-sm font-semibold border-b border-slate-200">{r.subject}</td>
                        <td className="py-3 px-3.5 text-sm border-b border-slate-200 text-center">{r.status === "marked" ? r.theory : r.grade}</td>
                        <td className="py-3 px-3.5 text-sm border-b border-slate-200 text-center">{r.status === "marked" ? r.practical : "—"}</td>
                        <td className="py-3 px-3.5 text-sm border-b border-slate-200 text-center">{r.status === "exempt" ? "—" : r.total}</td>
                        <td className="py-3 px-3.5 text-sm border-b border-slate-200 text-center">{r.status === "marked" ? `${r.pct.toFixed(2)}%` : "—"}</td>
                        <td className="py-3 px-3.5 text-sm font-bold border-b border-slate-200 text-center">{r.grade}</td>
                        <td className="py-3 px-3.5 text-sm border-b border-slate-200 text-center">{r.gpa.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Summary KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Total Marks</p>
                  <p className="text-lg font-bold text-slate-900">{sumTotal} / {sumMax}</p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Percentage</p>
                  <p className="text-lg font-bold text-slate-900">{overall}%</p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Overall GPA</p>
                  <p className="text-lg font-bold text-slate-900">{overallGpa.toFixed(2)}</p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Final Grade</p>
                  <p className="text-lg font-bold text-slate-900">{hasMarks ? grade(overallRaw) : "—"}</p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Result</p>
                  <span className={`inline-block text-sm font-bold px-3 py-0.5 rounded-full mt-1 ${passed ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>{hasMarks ? (passed ? "PASS" : "FAIL") : "—"}</span>
                </div>
              </div>

              {inclAttendance && (
                <div className="flex justify-center mb-4 text-sm text-slate-600">
                  Attendance{examYear ? ` (${examYear})` : ""}: <span className="font-semibold ml-1">{attendancePct === null ? "—" : `${attendancePct}%`}</span>
                </div>
              )}
              {inclRank && (
                <p className="text-center text-sm text-slate-600 mb-4">Class Rank: <span className="font-semibold">{classRank === null ? "—" : `#${classRank} of ${tabulation.scoredCount} with marks`}</span></p>
              )}

              {inclRemarks && (() => {
                const remarks = usableMarks
                  .filter((m) => m.student_id === student.id && m.remarks?.trim())
                  .map((m) => ({ subject: subjects.find((x) => x.id === m.subject_id)?.name ?? "Subject", text: m.remarks!.trim() }));
                return (
                  <div className="mb-4 text-sm text-slate-600">
                    <p className="font-semibold text-slate-800">Remarks</p>
                    {remarks.length ? (
                      <ul className="mt-1 list-disc pl-5">
                        {remarks.map((r, i) => <li key={i}><span className="font-medium">{r.subject}:</span> {r.text}</li>)}
                      </ul>
                    ) : (
                      <p className="mt-1">No remarks recorded for this term.</p>
                    )}
                  </div>
                );
              })()}

              {/* Signatures */}
              <div className="flex justify-between mt-8 pt-5">
                {["Class Teacher", "Coordinator", "Principal"].map((s) => (
                  <div key={s} className="text-center w-1/4">
                    <div className="border-t border-slate-300 mb-2"></div>
                    <p className="text-sm font-semibold text-slate-500">{s}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}