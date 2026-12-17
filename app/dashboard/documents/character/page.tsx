"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getStudent, listClasses, getSchoolSettings } from "@/lib/data";
import type { Student, Class, SchoolSettings } from "@/lib/data";
import { ArrowLeft, Printer } from "lucide-react";
import { Button, Alert, Skeleton } from "@/components/ui";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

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
  }, []);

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
    return <Alert message={error || "Student not found."} type="error" />;
  }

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
          <h1 className="text-xl font-semibold text-on-surface">Character Certificate</h1>
          <p className="text-sm text-muted">
            Character and conduct certificate for {student.name}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print Character Certificate
          </Button>
        </div>
      </header>

      <div className="relative mx-auto max-w-3xl">

        <div className="char-doc print-doc relative overflow-hidden rounded-lg border-2 border-slate-900 p-8 shadow-lg sm:p-12">
          <div className="flex items-center justify-between mb-8">
            <div className="flex items-center gap-4">
              {settings?.logo_url ? (
                <img
                  src={settings.logo_url}
                  alt={`${settings?.school_name} logo`}
                  className="w-[80px] h-[80px] rounded-full object-cover border border-slate-200"
                />
              ) : (
                <div className="w-[80px] h-[80px] rounded-full bg-teal-700 text-white flex items-center justify-center font-bold text-3xl">
                  {initials(settings?.school_name ?? "S")}
                </div>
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
                  Date: {formatDate(new Date().toISOString().slice(0, 10))}
                </div>
              </div>
            </div>
          </div>

          <div className="mb-8">
            <p className="text-lg text-slate-800 leading-relaxed">
              To Whom It May Concern,
            </p>
            <p className="text-lg text-slate-800 leading-relaxed mt-4">
              This is to certify that <span className="font-bold">{student.name}</span>, Roll No.
              <span className="font-bold">{student.roll_number}</span>, Admission No.
              <span className="font-bold">{student.admission_number || "—"}</span>, was a student of this school in
              <span className="font-bold">{className}</span>.
            </p>
            <p className="text-lg text-slate-800 leading-relaxed mt-4">
              During the period of association with this institution, the student&rsquo;s conduct and character have
              been <span className="font-bold text-emerald-600">good</span>. The student has been regular in
              attendance and has shown sincerity and dedication towards academics and co-curricular activities.
            </p>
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
              <p className="text-xs text-slate-500 mt-1">{formatDate(new Date().toISOString().slice(0, 10))}</p>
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
          <Button variant="primary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print Character Certificate
          </Button>
        </div>
      </div>
    </div>
  );
}
