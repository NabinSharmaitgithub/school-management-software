"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  getStudent,
  listClasses,
  listExamSessions,
  listExams,
  listSubjects,
  getSchoolSettings,
} from "@/lib/data";
import type { Student, Class, ExamSession, Exam, Subject, SchoolSettings } from "@/lib/data";
import { ArrowLeft, Printer } from "lucide-react";
import { Button, Alert, Select, Skeleton } from "@/components/ui";

function monthLabel(month: string) {
  const [y, m] = month.split("-");
  if (!m) return month;
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}

export default function AdmitCardPage() {
  const router = useRouter();
  const [student, setStudent] = useState<Student | null>(null);
  const [classes, setClasses] = useState<Class[]>([]);
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [examId, setExamId] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // Student id comes from the Documents hub via ?id=
    const id = new URLSearchParams(window.location.search).get("id") ?? "";
    (async () => {
      try {
        if (!id) throw new Error("No student selected. Pick a student from the Documents page.");
        const [s, c, se, e, sub, set] = await Promise.all([
          getStudent(id),
          listClasses(),
          listExamSessions(),
          listExams(),
          listSubjects(),
          getSchoolSettings(),
        ]);
        if (cancelled) return;
        setStudent(s);
        setClasses(c);
        setSessions(se);
        setExams(e);
        setSubjects(sub);
        setSettings(set);
        if (e.length) setExamId(e[0].id);
        setError("");
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const classOf = classes.find((c) => c.id === student?.class_id);
  const className = classOf ? `${classOf.name} ${classOf.section}` : "";

  // Sessions for the selected exam that include this student's class
  const visibleSessions = sessions.filter(
    (s) => s.exam_id === examId && s.class_ids.includes(student?.class_id ?? "")
  );

  const subjectName = (id: string) =>
    subjects.find((s) => s.id === id)?.name ?? id;

  const missingInfo = student
    ? [
        !student.name && "Student name",
        !student.roll_number && "Roll number",
        !student.class_id && "Class",
        !settings?.school_name && "School name",
      ].filter(Boolean)
    : [];

  if (loading) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading admit card…">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="mx-auto h-[560px] w-full max-w-3xl" />
      </div>
    );
  }

  if (error || !student) {
    return (
      <div className="space-y-3">
        <Alert message={error || "Student not found."} type="error" />
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => { setLoading(true); setReloadKey((k) => k + 1); }}>Retry</Button>
          <Link href="/dashboard/documents"><Button variant="ghost">Back to Documents</Button></Link>
        </div>
      </div>
    );
  }

  const examMissing = !examId
    ? "No exam exists yet — create one under Exam Schedules first."
    : visibleSessions.length === 0
      ? "This exam has no sessions for the student's class yet — add sessions under Exam Schedules."
      : "";
  const canGenerate = missingInfo.length === 0 && settings && classOf && !examMissing;

  return (
    <div className="space-y-6">
      <header className="no-print card flex flex-wrap items-center justify-between gap-3 p-4">
        <Link
          href="/dashboard/documents"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Documents
        </Link>
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Admit Card</h1>
          <p className="text-sm text-muted">
            Examination hall ticket for {student.name}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {exams.length > 0 && (
            <Select
              aria-label="Select exam"
              value={examId}
              onChange={(e) => setExamId(e.target.value)}
              className="!w-auto min-w-[180px]"
            >
              {exams.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} · {x.academic_year}
                </option>
              ))}
            </Select>
          )}
          <Button
            variant="primary"
            disabled={!canGenerate}
            title={missingInfo.length > 0 ? `Missing: ${missingInfo.join(", ")}` : examMissing || undefined}
            onClick={() => {
              // Trigger print via browser
              window.print();
            }}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            {canGenerate ? "Print Admit Card" : "Missing information"}
          </Button>
        </div>
      </header>

      {examMissing && missingInfo.length === 0 && (
        <Alert message={`Cannot generate admit card: ${examMissing}`} type="error" />
      )}
      {missingInfo.length > 0 && (
        <Alert
          message={`Cannot generate admit card: missing ${missingInfo.join(", ")}. Please complete the student record first.`}
          type="error"
        />
      )}

      {canGenerate && settings && classOf && (
        <div className="relative mx-auto max-w-3xl">

          <div className="admit-card print-doc relative overflow-hidden rounded-lg border-2 border-slate-900 p-8 shadow-lg sm:p-12">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-4">
                {settings.logo_url && (
                  <img
                    src={settings.logo_url}
                    alt={`${settings.school_name} logo`}
                    className="w-[80px] h-[80px] rounded-full object-cover border border-slate-200"
                  />
                )}
                <div>
                  <h1 className="text-2xl font-black text-slate-900 uppercase tracking-wider">
                    {settings.school_name}
                  </h1>
                  <p className="text-xs text-slate-500">{settings.school_address}</p>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Admit Card
                </div>
                <div className="text-xs text-slate-500">No: {student.roll_number}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
                <p className="text-xs font-bold text-slate-500 uppercase">Student Information</p>
                <div className="space-y-2 mt-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Name:</span>
                    <span className="font-medium">{student.name}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Roll No:</span>
                    <span className="font-medium">{student.roll_number}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Admission No:</span>
                    <span className="font-medium">{student.admission_number || "—"}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Class:</span>
                    <span className="font-medium">{className}</span>
                  </div>
                </div>
              </div>
              <div className="p-4 bg-teal-50 rounded-lg border border-teal-200">
                <p className="text-xs font-bold text-teal-700 uppercase">Examination</p>
                <div className="space-y-2 mt-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Exam:</span>
                    <span className="font-medium text-teal-700">
                      {exams.find((x) => x.id === examId)?.name || "—"}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Session:</span>
                    <span className="font-medium text-teal-700">
                      {exams.find((x) => x.id === examId)?.academic_year || "—"}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {visibleSessions.length > 0 && (
              <div className="mb-6">
                <h3 className="text-xs font-bold text-slate-500 uppercase mb-2">Examination Schedule</h3>
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-600">
                      <th className="py-3 px-4 text-left text-xs font-bold">Date</th>
                      <th className="py-3 px-4 text-left text-xs font-bold">Subject</th>
                      <th className="py-3 px-4 text-left text-xs font-bold">Time</th>
                      <th className="py-3 px-4 text-left text-xs font-bold">Room</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleSessions.map((s) => (
                      <tr key={s.id} className="border-b border-slate-100">
                        <td className="py-3 px-4">{new Date(`${s.date}T00:00:00`).toLocaleDateString("en-GB", { month: "short", day: "numeric", timeZone: "Asia/Kathmandu" })}</td>
                        <td className="py-3 px-4">{subjectName(s.subject_id)}</td>
                        <td className="py-3 px-4">{s.start} – {s.end}</td>
                        <td className="py-3 px-4">{s.room || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="mt-8 pt-6 border-t border-slate-200 flex justify-between items-center">
              <div>
                <p className="text-xs text-slate-500">Authorized Signatory</p>
                <div className="h-1 w-24 border-t border-slate-900 mt-2"></div>
                <p className="text-xs text-slate-500 mt-1">Principal / Controller of Examinations</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Student Signature</p>
                <div className="h-1 w-24 border-t border-slate-900 mt-2"></div>
                <p className="text-xs text-slate-500 mt-1">Signature of the Candidate</p>
              </div>
            </div>

            <div className="absolute top-4 right-4 text-[10px] font-bold text-slate-300 uppercase tracking-widest rotate-[-15deg]">
              VALID WITH SEAL
            </div>
          </div>

          <div className="no-print mt-6 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => router.back()}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back
            </Button>
            <Button variant="primary" onClick={() => window.print()} disabled={!canGenerate} title={!canGenerate ? examMissing || "Missing information" : undefined}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print Admit Card
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
