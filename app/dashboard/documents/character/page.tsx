"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getStudent, listClasses, getSchoolSettings, attendanceSince } from "@/lib/data";
import { attendancePct, todayLocal } from "@/lib/utils";
import type { Student, Class, SchoolSettings } from "@/lib/data";
import { ArrowLeft, Printer } from "lucide-react";
import { Button, Alert, Select, Skeleton } from "@/components/ui";

function formatDate(iso: string) {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export default function CharacterCertificatePage() {
  const router = useRouter();
  const [student, setStudent] = useState<Student | null>(null);
  const [classes, setClasses] = useState<Class[]>([]);
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [conduct, setConduct] = useState("");
  const [attendance, setAttendance] = useState<{ present: number; late: number; total: number } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // Student id comes from the Documents hub via ?id=
    const id = new URLSearchParams(window.location.search).get("id") ?? "";
    (async () => {
      try {
        if (!id) throw new Error("No student selected. Pick a student from the Documents page.");
        const [s, c, set] = await Promise.all([
          getStudent(id),
          listClasses(),
          getSchoolSettings(),
        ]);
        // Attendance from records (current academic year, April start);
        // omitted from the certificate when there are no records.
        try {
          const now = todayLocal();
          const y = Number(now.slice(0, 4));
          const apr = `${Number(now.slice(5, 7)) >= 4 ? y : y - 1}-04-01`;
          const recs = (await attendanceSince(apr)).filter((r) => r.student_id === id);
          if (!cancelled && recs.length > 0) {
            setAttendance({
              present: recs.filter((r) => r.status === "present").length,
              late: recs.filter((r) => r.status === "late").length,
              total: recs.length,
            });
          }
        } catch { /* attendance line is optional; certificate stays neutral */ }
        if (cancelled) return;
        setStudent(s);
        setClasses(c);
        setSettings(set);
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

  if (loading) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading character certificate…">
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

  const missing = [
    !student.name?.trim() && "student name",
    !student.roll_number?.trim() && "roll number",
    !className && "class",
    !settings?.school_name?.trim() && "school name (Settings)",
  ].filter(Boolean) as string[];
  const pct = attendance ? attendancePct(attendance.present, attendance.late, attendance.total) : null;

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
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Character Certificate</h1>
          <p className="text-sm text-muted">
            Character and conduct certificate for {student.name}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-muted">
            Conduct (issuer-selected)
            <Select value={conduct} onChange={(e) => setConduct(e.target.value)} aria-label="Conduct wording">
              <option value="">Not stated</option>
              <option value="excellent">Excellent</option>
              <option value="good">Good</option>
              <option value="satisfactory">Satisfactory</option>
            </Select>
          </label>
          <Button variant="primary" onClick={() => window.print()} disabled={missing.length > 0}
            title={missing.length > 0 ? `Missing: ${missing.join(", ")}` : undefined}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print Character Certificate
          </Button>
        </div>
      </header>

      {missing.length > 0 && (
        <Alert message={`Cannot print yet — missing: ${missing.join(", ")}. Fix the student record or Settings first.`} type="error" />
      )}
      <div className="relative mx-auto max-w-3xl">

        <div className="char-doc print-doc relative overflow-hidden rounded-lg border-2 border-slate-900 p-8 shadow-lg sm:p-12">
          <div className="flex items-center justify-between mb-8">
            <div className="flex items-center gap-4">
              {settings?.logo_url && (
                <img
                  src={settings.logo_url}
                  alt={`${settings?.school_name} logo`}
                  className="w-[80px] h-[80px] rounded-full object-cover border border-slate-200"
                />
              )}
              <div>
                <h1 className="text-2xl font-black text-slate-900 uppercase tracking-wider">
                  {settings?.school_name}
                </h1>
                <p className="text-xs text-slate-500">{settings?.school_address}</p>
              </div>
              <div className="text-right">
                <div className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Character Certificate
                </div>
                <div className="text-xs text-slate-500">
                  Ref: CC/{student.roll_number}
                </div>
                <div className="text-xs text-slate-500">
                  Date: {formatDate(todayLocal())}
                </div>
              </div>
            </div>
          </div>

          <div className="mb-8">
            <p className="text-lg text-slate-800 leading-relaxed">
              To Whom It May Concern,
            </p>
            <p className="text-lg text-slate-800 leading-relaxed mt-4">
              This is to certify that <span className="font-bold">{student.name}</span>, Roll No.{" "}
              <span className="font-bold">{student.roll_number}</span>, Admission No.{" "}
              <span className="font-bold">{student.admission_number || "—"}</span>, was a student of this school in{" "}
              <span className="font-bold">{className}</span>.
            </p>
            {conduct && (
              <p className="text-lg text-slate-800 leading-relaxed mt-4">
                During the period of association with this institution, the student&rsquo;s conduct and character have
                been <span className="font-bold text-emerald-600">{conduct}</span>, as assessed by the issuing authority.
              </p>
            )}
            {attendance && pct !== null && (
              <p className="text-lg text-slate-800 leading-relaxed mt-4">
                Attendance recorded this academic year: present or late on {attendance.present + attendance.late} of{" "}
                {attendance.total} marked days ({pct}%).
              </p>
            )}
            <p className="text-lg text-slate-800 leading-relaxed mt-4">
              We wish the student every success in future endeavors.
            </p>
          </div>

          <div className="mt-12 pt-8 border-t border-slate-200 flex justify-between items-center">
            <div>
              <p className="text-xs text-slate-500">Principal</p>
              <div className="h-1 w-32 border-t border-slate-900 mt-2"></div>
              <p className="text-xs text-slate-500 mt-1">{settings?.school_name}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Date of Issue</p>
              <div className="h-1 w-32 border-t border-slate-900 mt-2"></div>
              <p className="text-xs text-slate-500 mt-1">{formatDate(todayLocal())}</p>
            </div>
          </div>

          <div className="absolute top-4 right-4 text-[10px] font-bold text-slate-300 uppercase tracking-widest rotate-[-15deg]">
            OFFICIAL DOCUMENT
          </div>
        </div>

        <div className="no-print mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => router.back()}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back
          </Button>
          <Button variant="primary" onClick={() => window.print()} disabled={missing.length > 0}
            title={missing.length > 0 ? `Missing: ${missing.join(", ")}` : undefined}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print Character Certificate
          </Button>
        </div>
      </div>
    </div>
  );
}
