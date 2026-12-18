"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  getStudent,
  listClasses,
  listInvoicesForStudent,
  getSchoolSettings,
  archiveStudent,
} from "@/lib/data";
import { invoiceBalance, todayLocal } from "@/lib/utils";
import type { Student, Class, FeeInvoice, SchoolSettings } from "@/lib/data";
import { ArrowLeft, Printer } from "lucide-react";
import { Button, Alert, Modal, Select, Skeleton } from "@/components/ui";

function formatDate(iso: string) {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export default function TCPage() {
  const router = useRouter();
  const [student, setStudent] = useState<Student | null>(null);
  const [classes, setClasses] = useState<Class[]>([]);
  const [invoices, setInvoices] = useState<FeeInvoice[]>([]);
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [conduct, setConduct] = useState("");
  const [confirmIssue, setConfirmIssue] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // Student id comes from the Documents hub via ?id=
    const id = new URLSearchParams(window.location.search).get("id") ?? "";
    (async () => {
      try {
        if (!id) throw new Error("No student selected. Pick a student from the Documents page.");
        const [s, c, invs, set] = await Promise.all([
          getStudent(id),
          listClasses(),
          listInvoicesForStudent(id),
          getSchoolSettings(),
        ]);
        if (cancelled) return;
        setStudent(s);
        setClasses(c);
        setInvoices(invs);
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

  // Check fee clearance: any pending/overdue invoices?
  const hasDues = invoices.some(
    (i) => i.status === "PENDING" || i.status === "OVERDUE" || i.status === "PARTIAL"
  );

  const pendingAmount = invoices.reduce((s, i) => s + invoiceBalance(i), 0);

  if (loading) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading transfer certificate…">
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

  const issued = !!student.archived;
  const missing = [
    !student.name?.trim() && "student name",
    !student.roll_number?.trim() && "roll number",
    !className && "class",
    !settings?.school_name?.trim() && "school name (Settings)",
  ].filter(Boolean) as string[];
  const canPrint = issued && !hasDues && missing.length === 0;

  async function issueTc() {
    if (!student) return;
    setIssuing(true);
    try {
      await archiveStudent(student.id);
      setStudent({ ...student, archived: true });
      setConfirmIssue(false);
    } catch (err) {
      setError((err as Error).message || "Could not issue the TC.");
      setConfirmIssue(false);
    } finally {
      setIssuing(false);
    }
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
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Transfer Certificate</h1>
          <p className="text-sm text-muted">
            Official TC for {student.name}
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
          {!issued && (
            <Button variant="primary" disabled={hasDues || missing.length > 0}
              title={hasDues ? "Clear outstanding dues first" : missing.length > 0 ? `Missing: ${missing.join(", ")}` : undefined}
              onClick={() => setConfirmIssue(true)}>
              Issue TC &amp; Archive Student
            </Button>
          )}
          <Button
            variant={canPrint ? "primary" : "ghost"}
            disabled={!canPrint}
            title={hasDues ? "Clear outstanding dues first" : missing.length > 0 ? `Missing: ${missing.join(", ")}` : !issued ? "Issue the TC first — issuing archives the student" : undefined}
            onClick={() => window.print()}
          >
            {issued ? "Reprint TC" : "Print TC"}
          </Button>
        </div>
      </header>

      {hasDues && (
        <Alert
          message={`Cannot issue TC: outstanding fees of रु${pendingAmount.toLocaleString("en-IN")} must be cleared first.`}
          type="error"
        />
      )}

      {missing.length > 0 && (
        <Alert message={`Cannot issue yet — missing: ${missing.join(", ")}. Fix the student record or Settings first.`} type="error" />
      )}
      {issued && (
        <Alert message="This student is archived (TC issued). Printing now is a reprint." type="success" />
      )}
      <div className="relative mx-auto max-w-3xl">

        <div className="tc-doc print-doc relative overflow-hidden rounded-lg border-2 border-slate-900 p-8 shadow-lg sm:p-12">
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
                  Transfer Certificate
                </div>
                <div className="text-xs text-slate-500">TC No: {student.roll_number}</div>
                <div className="text-xs text-slate-500">Date: {formatDate(todayLocal())}</div>
              </div>
            </div>
          </div>

          <div className="mb-8">
            <p className="text-lg text-slate-800 leading-relaxed">
              This is to certify that <span className="font-bold">{student.name}</span>, son/daughter of{" "}
              <span className="font-bold">{student.guardian || student.father_name || "—"}</span>, bearing
              Admission No. <span className="font-bold">{student.admission_number || student.roll_number}</span> and
              Roll No. <span className="font-bold">{student.roll_number}</span>, was a bonafide student of this school
              studying in <span className="font-bold">{className}</span>.
            </p>
            <p className="text-lg text-slate-800 leading-relaxed mt-4">
              The student&rsquo;s date of birth as per school records is{" "}
              <span className="font-bold">{student.dob || "—"}</span>. The student is hereby issued this Transfer
              Certificate for the purpose of seeking admission elsewhere.
            </p>
            {conduct && (
              <p className="text-lg text-slate-800 leading-relaxed mt-4">
                The student&rsquo;s conduct and character during the period of stay in this school has been{" "}
                <span className="font-bold text-emerald-600">{conduct}</span>, as assessed by the issuing authority.
              </p>
            )}
          </div>

          <div className="mb-8">
            <h3 className="text-xs font-bold text-slate-500 uppercase mb-3">Fee Clearance</h3>
            <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
              <div className="flex justify-between text-sm">
                <span className="text-slate-500">Total dues cleared:</span>
                <span className="font-medium">{hasDues ? "No" : "Yes"}</span>
              </div>
              {hasDues ? (
                <div className="flex justify-between text-sm text-rose-600 mt-1">
                  <span>Outstanding amount:</span>
                  <span className="font-bold">रु{pendingAmount.toLocaleString("en-IN")}</span>
                </div>
              ) : (
                <div className="flex justify-between text-sm text-emerald-600 mt-1">
                  <span>Outstanding amount:</span>
                  <span className="font-bold">रु0</span>
                </div>
              )}
            </div>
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
          <Button variant="primary" onClick={() => window.print()} disabled={!canPrint}
            title={!canPrint ? "Issue the TC (and clear dues) before printing" : undefined}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            {issued ? "Reprint Transfer Certificate" : "Print Transfer Certificate"}
          </Button>
        </div>
      </div>
      <Modal open={confirmIssue} onClose={() => setConfirmIssue(false)} title="Issue Transfer Certificate?">
        <p className="text-sm text-on-surface/70 mb-6">
          Issuing the TC archives {student.name} — they leave active class rosters. This is the
          school&apos;s record that the student has transferred out. You can reprint the TC afterwards.
        </p>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={() => setConfirmIssue(false)}>Cancel</Button>
          <Button variant="primary" onClick={issueTc} disabled={issuing} title={issuing ? "Issuing…" : undefined}>
            {issuing ? "Issuing…" : "Issue & Archive"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
