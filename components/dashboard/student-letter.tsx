"use client";

/** Shared printable student letter (Bonafide Certificate / ID Application Letter). Real records only. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { getStudent, listClasses, getSchoolSettings } from "@/lib/data";
import type { Student, Class, SchoolSettings } from "@/lib/data";
import { currentAcademicYear, todayLocal } from "@/lib/utils";
import { Alert, Button, Skeleton } from "@/components/ui";

const fmt = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

export function StudentLetter({ kind }: { kind: "bonafide" | "id-application" }) {
  const title = kind === "bonafide" ? "Bonafide Certificate" : "ID Application Letter";
  const [student, setStudent] = useState<Student | null>(null);
  const [classes, setClasses] = useState<Class[]>([]);
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const id = new URLSearchParams(window.location.search).get("id") ?? "";
    (async () => {
      try {
        if (!id) throw new Error("No student selected. Pick a student from the Documents page.");
        const [s, c, set] = await Promise.all([getStudent(id), listClasses(), getSchoolSettings()]);
        if (cancelled) return;
        if (!s) throw new Error("Student not found.");
        setStudent(s); setClasses(c); setSettings(set); setError("");
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [reloadKey]);

  if (loading) return <div className="space-y-4" role="status" aria-label={`Loading ${title}`}><Skeleton className="h-16 w-full" /><Skeleton className="mx-auto h-[560px] w-full max-w-3xl" /></div>;
  if (error || !student) return (
    <div className="space-y-3">
      <Alert message={error || "Student not found."} type="error" />
      <div className="flex gap-2">
        <Button variant="ghost" onClick={() => { setLoading(true); setReloadKey((k) => k + 1); }}>Retry</Button>
        <Link href="/dashboard/documents"><Button variant="ghost">Back to Documents</Button></Link>
      </div>
    </div>
  );

  const cls = classes.find((c) => c.id === student.class_id);
  const className = cls ? `${cls.name} ${cls.section}` : "";
  const missing = [
    !student.name?.trim() && "student name",
    !student.roll_number?.trim() && "roll number",
    !className && "class",
    !settings?.school_name?.trim() && "school name (Settings)",
  ].filter(Boolean) as string[];
  const year = currentAcademicYear();

  return (
    <div className="space-y-6">
      <header className="no-print card flex flex-wrap items-center justify-between gap-3 p-4">
        <Link href="/dashboard/documents" className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-primary hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Documents
        </Link>
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">{title}</h1>
          <p className="text-sm text-muted">{title} for {student.name}</p>
        </div>
        <Button variant="primary" onClick={() => window.print()} disabled={missing.length > 0}
          title={missing.length > 0 ? `Missing: ${missing.join(", ")}` : undefined}>
          <Printer className="h-4 w-4" aria-hidden="true" /> Print {title}
        </Button>
      </header>
      {missing.length > 0 && <Alert message={`Cannot print yet — missing: ${missing.join(", ")}. Fix the student record or Settings first.`} type="error" />}
      <div className="print-doc relative mx-auto max-w-3xl overflow-hidden rounded-lg border-2 border-slate-900 bg-white p-8 shadow-lg sm:p-12">
        <div className="mb-8 flex items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            {settings?.logo_url && <img src={settings.logo_url} alt={`${settings.school_name} logo`} className="h-[80px] w-[80px] rounded-full border border-slate-200 object-cover" />}
            <div>
              <h2 className="text-2xl font-black uppercase tracking-wider text-slate-900">{settings?.school_name}</h2>
              <p className="text-xs text-slate-500">{settings?.school_address}</p>
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-900">{title}</div>
            <div className="text-xs text-slate-500">Ref: {kind === "bonafide" ? "BC" : "IDA"}/{student.roll_number}</div>
            <div className="text-xs text-slate-500">Date: {fmt(todayLocal())}</div>
          </div>
        </div>
        {student.photo_url && <img src={student.photo_url} alt={student.name} className="float-right mb-4 ml-6 h-28 w-24 rounded border border-slate-300 object-cover" />}
        {kind === "bonafide" ? (
          <div className="space-y-4 text-lg leading-relaxed text-slate-800">
            <p>To Whom It May Concern,</p>
            <p>This is to certify that <span className="font-bold">{student.name}</span>, Roll No. <span className="font-bold">{student.roll_number}</span>, Admission No. <span className="font-bold">{student.admission_number || "—"}</span>, is a bonafide student of this school, studying in <span className="font-bold">{className}</span>{year ? <> in academic year <span className="font-bold">{year}</span></> : null}.</p>
            {student.dob && <p>Date of birth as per school records: <span className="font-bold">{fmt(student.dob)}</span>.</p>}
            {(student.guardian || student.father_name) && <p>Guardian: <span className="font-bold">{student.guardian || student.father_name}</span>{student.phone ? <> ({student.phone})</> : null}.</p>}
            <p>This certificate is issued at the request of the student/guardian for official purposes.</p>
          </div>
        ) : (
          <div className="space-y-4 text-lg leading-relaxed text-slate-800">
            <p>To,<br />The Principal,<br />{settings?.school_name}</p>
            <p className="font-bold">Subject: Application for Student Identity Card</p>
            <p>Respected Sir/Madam,</p>
            <p>I, <span className="font-bold">{student.name}</span>, a student of <span className="font-bold">{className}</span>, Roll No. <span className="font-bold">{student.roll_number}</span>, Admission No. <span className="font-bold">{student.admission_number || "—"}</span>{year ? <>, academic year <span className="font-bold">{year}</span></> : null}, respectfully request you to issue my student identity card.</p>
            <p>My details as per school records are correct. I shall be grateful for the issuance of the identity card at the earliest.</p>
            <p>Yours obediently,<br /><span className="font-bold">{student.name}</span><br />{className} · Roll No. {student.roll_number}</p>
          </div>
        )}
        <div className="mt-12 flex items-center justify-between border-t border-slate-200 pt-8">
          <div>
            <p className="text-xs text-slate-500">{kind === "bonafide" ? "Principal" : "Approved by (Principal)"}</p>
            <div className="mt-2 h-1 w-32 border-t border-slate-900" />
            <p className="mt-1 text-xs text-slate-500">{settings?.school_name}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500">Date of Issue</p>
            <div className="mt-2 h-1 w-32 border-t border-slate-900" />
            <p className="mt-1 text-xs text-slate-500">{fmt(todayLocal())}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
