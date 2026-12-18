"use client";

/**
 * Shared IEMIS UI: admin gate, data loading, session selector, tables,
 * CSV download and bulk-import preview. Admin-only module: caste/ethnicity
 * and disability aggregates are sensitive, so every IEMIS page renders
 * through <IemisGate> and Firestore rules (parent integration, see
 * IEMIS.md) restrict the iemis_* collections to Admin.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import {
  deleteField, doc, getDoc, setDoc, writeBatch,
} from "firebase/firestore";
import { Download, ShieldAlert, Upload } from "lucide-react";
import {
  getUserByEmail, listAttendance, listClasses, listMarks, listStaff,
  listStudents,
} from "@/lib/data";
import type { Class, Mark, Staff, Student } from "@/lib/data";
import { auth, db } from "@/lib/firebase";
import {
  currentBsYear, defaultExamTerm, exportTableToCsv, importTemplateCsv,
  parseIemisImportCsv, resolveImportMatches, sessionOptions, withClearedFields,
} from "@/lib/iemis";
import type {
  CategoryRow, ExportTable, IemisCommittees, IemisDataset,
  IemisInfrastructure, IemisReport, IemisSchoolProfile, ImportKind,
  ImportResult, MissingField, SubmissionState, ValidationIssue,
} from "@/lib/iemis";
import {
  Alert, Button, Card, DataTable, FormField, Select, Skeleton, StatusPill,
  Textarea,
} from "@/components/ui";
import { cn } from "@/lib/cn";

/* -------------------------------------------------------------- admin gate */

export type AdminState =
  | { state: "loading" }
  | { state: "admin"; email: string }
  | { state: "denied"; email: string | null };

export function useAdmin(): AdminState {
  const [admin, setAdmin] = useState<AdminState>({ state: "loading" });
  useEffect(() => {
    if (!auth) {
      setAdmin({ state: "denied", email: null });
      return;
    }
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user?.email) {
        setAdmin({ state: "denied", email: null });
        return;
      }
      try {
        const record = await getUserByEmail(user.email);
        setAdmin(record?.role === "Admin"
          ? { state: "admin", email: user.email }
          : { state: "denied", email: user.email });
      } catch {
        setAdmin({ state: "denied", email: user.email });
      }
    });
    return unsub;
  }, []);
  return admin;
}

export function IemisGate({ children }: { children: (email: string) => React.ReactNode }) {
  const admin = useAdmin();
  if (admin.state === "loading") {
    return (
      <div role="status" aria-label="Checking access" className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (admin.state === "denied") {
    return (
      <Card className="mx-auto max-w-lg space-y-3 p-6 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-muted" aria-hidden="true" />
        <h1 className="text-lg font-bold text-on-surface">IEMIS is admin-only</h1>
        <p className="text-sm text-muted">
          IEMIS reporting includes sensitive caste/ethnicity and disability
          aggregates, so only Admin accounts can open this module.
          {admin.email ? ` You are signed in as ${admin.email}.` : ""}
        </p>
        <Link href="/dashboard" className="text-sm font-semibold text-primary underline">
          Back to dashboard
        </Link>
      </Card>
    );
  }
  return <>{children(admin.email)}</>;
}

/* ----------------------------------------------------------------- session */

const SESSION_KEY = "iemis-session-bs";

export function useIemisSession(): [string, (s: string) => void] {
  const [session, setSession] = useState(String(currentBsYear()));
  useEffect(() => {
    const stored = localStorage.getItem(SESSION_KEY);
    if (stored && /^\d{4}$/.test(stored)) setSession(stored);
  }, []);
  const update = useCallback((s: string) => {
    setSession(s);
    localStorage.setItem(SESSION_KEY, s);
  }, []);
  return [session, update];
}

export function SessionSelect({
  session, onChange,
}: { session: string; onChange: (s: string) => void }) {
  const options = useMemo(() => {
    const base = sessionOptions();
    return base.includes(session) ? base : [session, ...base];
  }, [session]);
  return (
    <FormField label="Session (BS year)" htmlFor="iemis-session" className="w-40">
      <Select
        id="iemis-session"
        value={session}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((y) => (
          <option key={y} value={y}>{y} BS</option>
        ))}
      </Select>
    </FormField>
  );
}

/* -------------------------------------------------------------- data hooks */

export type IemisData = {
  loading: boolean;
  error: string | null;
  /** Set when iemis_* docs could not be read (rules not deployed yet). */
  docsError: string | null;
  students: Student[];
  classes: Class[];
  staff: Staff[];
  marks: Mark[];
  profile: IemisSchoolProfile | null;
  infrastructure: IemisInfrastructure | null;
  committees: IemisCommittees | null;
  submissions: Record<"flash1" | "flash2", SubmissionState | null>;
  examTerms: string[];
  /** examTerm: undefined = auto final term, "" = all terms. */
  dataset: (examTerm?: string) => IemisDataset;
  reload: () => void;
};

async function readDoc<T>(collection: string, id: string): Promise<T | null> {
  if (!db) return null;
  const snap = await getDoc(doc(db, collection, id));
  return snap.exists() ? (snap.data() as T) : null;
}

/**
 * Merge-write one IEMIS document, stamped with who/when. Throws on failure.
 * Cleared form fields (undefined/null) become deleteField() so they actually
 * clear in Firestore instead of resurrecting the old value on reload.
 */
export async function saveIemisDoc(
  collection: string, id: string, data: object, email: string
): Promise<void> {
  if (!db) throw new Error("Firebase is not configured in this browser.");
  await setDoc(
    doc(db, collection, id),
    withClearedFields(
      { ...data, updatedAt: new Date().toISOString(), updatedBy: email },
      deleteField()
    ),
    { merge: true }
  );
}

export const IEMIS_COLLECTIONS = {
  profile: "iemis_profile", // doc id "school"
  infrastructure: "iemis_infrastructure", // doc id = BS session
  committees: "iemis_committees", // doc id = BS session
  submissions: "iemis_submissions", // doc id = "{session}-flash1" / "-flash2"
} as const;

export function useIemisData(session: string): IemisData {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [attendance, setAttendance] = useState<IemisDataset["attendance"]>([]);
  const [profile, setProfile] = useState<IemisSchoolProfile | null>(null);
  const [infrastructure, setInfrastructure] = useState<IemisInfrastructure | null>(null);
  const [committees, setCommittees] = useState<IemisCommittees | null>(null);
  const [submissions, setSubmissions] = useState<IemisData["submissions"]>({
    flash1: null, flash2: null,
  });
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [st, cl, sf, at, mk] = await Promise.all([
          listStudents(), listClasses(), listStaff(), listAttendance(), listMarks(),
        ]);
        if (cancelled) return;
        setStudents(st); setClasses(cl); setStaff(sf);
        setAttendance(at); setMarks(mk); setError(null);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Could not load school data.");
        }
      }
      try {
        const [p, infra, comm, f1, f2] = await Promise.all([
          readDoc<IemisSchoolProfile>(IEMIS_COLLECTIONS.profile, "school"),
          readDoc<IemisInfrastructure>(IEMIS_COLLECTIONS.infrastructure, session),
          readDoc<IemisCommittees>(IEMIS_COLLECTIONS.committees, session),
          readDoc<SubmissionState>(IEMIS_COLLECTIONS.submissions, `${session}-flash1`),
          readDoc<SubmissionState>(IEMIS_COLLECTIONS.submissions, `${session}-flash2`),
        ]);
        if (cancelled) return;
        setProfile(p); setInfrastructure(infra); setCommittees(comm);
        setSubmissions({ flash1: f1, flash2: f2 }); setDocsError(null);
      } catch {
        if (!cancelled) {
          setDocsError(
            "IEMIS documents could not be read. If this is a new install, "
            + "the Firestore rules for iemis_* collections may not be deployed yet (see IEMIS.md)."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [session, nonce]);

  const examTerms = useMemo(
    () => Array.from(new Set(marks.map((m) => m.exam_term))).sort(),
    [marks]
  );

  const dataset = useCallback((examTerm?: string): IemisDataset => ({
    session,
    profile,
    infrastructure,
    committees,
    finance: submissions.flash2?.finance ?? null,
    students,
    classes,
    staff,
    attendance,
    marks,
    examTerm,
  }), [session, profile, infrastructure, committees, submissions, students,
    classes, staff, attendance, marks]);

  return {
    loading, error, docsError, students, classes, staff, marks, profile,
    infrastructure, committees, submissions, examTerms, dataset, reload,
  };
}

/** Default final-exam term (shared with lib/iemis computeIemisReport). */
export { defaultExamTerm };

/* ------------------------------------------------------------------ chrome */

export const IEMIS_NAV = [
  { href: "/dashboard/iemis", label: "Overview" },
  { href: "/dashboard/iemis/school-profile", label: "School profile" },
  { href: "/dashboard/iemis/students", label: "Students" },
  { href: "/dashboard/iemis/teachers", label: "Teachers" },
  { href: "/dashboard/iemis/infrastructure", label: "Infrastructure" },
  { href: "/dashboard/iemis/committees", label: "Committees" },
  { href: "/dashboard/iemis/export", label: "Export & finance" },
] as const;

export function IemisNav({ current }: { current: string }) {
  return (
    <nav aria-label="IEMIS sections" className="no-print flex flex-wrap gap-1.5">
      {IEMIS_NAV.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.href === current ? "page" : undefined}
          className={cn(
            "inline-flex min-h-11 items-center rounded-md border px-3.5 py-2 text-sm font-medium transition-colors",
            item.href === current
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-surface text-on-surface-v2 hover:bg-surface-muted hover:text-on-surface"
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/** Honest labelling when a non-current session shows the current snapshot. */
export function SessionScopeNote({ report }: { report: IemisReport }) {
  if (!report.sessionNote) return null;
  return <Alert type="warning" message={report.sessionNote} />;
}

export function CompletenessBar({
  label, pct, detail, href,
}: { label: string; pct: number; detail?: string; href?: string }) {
  const bar = (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-on-surface">{label}</span>
        <span className="text-sm font-bold text-on-surface">{pct}%</span>
      </div>
      <div
        role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
        aria-label={`${label} completeness`}
        className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-surface-muted"
      >
        <div
          className={cn("h-full rounded-full transition-all",
            pct >= 100 ? "bg-emerald-500" : pct >= 60 ? "bg-primary" : "bg-amber-500")}
          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
        />
      </div>
      {detail && <p className="mt-1 text-xs text-muted">{detail}</p>}
    </>
  );
  return href
    ? <Link href={href} className="block rounded-md p-1 hover:bg-surface-muted/60">{bar}</Link>
    : <div className="p-1">{bar}</div>;
}

export function CategoryTable({
  title, rows, caption,
}: { title: string; rows: CategoryRow[]; caption?: string }) {
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="text-sm font-bold text-on-surface">{title}</h3>
      <DataTable
        caption={caption ?? title}
        columns={[
          { key: "label", header: "Category" },
          { key: "female", header: "Female", align: "right" },
          { key: "male", header: "Male", align: "right" },
          { key: "other", header: "Other", align: "right" },
          { key: "unknown", header: "Not recorded", align: "right" },
          { key: "total", header: "Total", align: "right" },
        ]}
        rows={rows.map((r) => ({
          key: r.key,
          cells: {
            label: r.label, female: r.counts.female, male: r.counts.male,
            other: r.counts.other, unknown: r.counts.unknown,
            total: <strong>{r.counts.total}</strong>,
          },
        }))}
        empty={<p className="text-sm text-muted">No data yet.</p>}
      />
    </section>
  );
}

export function IssuesList({ issues, limit }: { issues: ValidationIssue[]; limit?: number }) {
  const shown = limit ? issues.slice(0, limit) : issues;
  if (issues.length === 0) {
    return <Alert type="success" message="No validation issues. Totals balance and required fields are filled." />;
  }
  return (
    <ul className="space-y-2">
      {shown.map((i, idx) => (
        <li key={`${i.code}-${idx}`} className="flex flex-wrap items-start gap-2 text-sm">
          <StatusPill tone={i.severity === "error" ? "error" : "warning"}>
            {i.severity}
          </StatusPill>
          <span className="min-w-0 flex-1 text-on-surface-v2">
            <span className="font-medium text-on-surface">{i.message}</span>{" "}
            {i.hint}{" "}
            <Link href={i.href} className="font-semibold text-primary underline">
              Fix
            </Link>
          </span>
        </li>
      ))}
      {limit && issues.length > limit && (
        <li className="text-sm text-muted">…and {issues.length - limit} more below / in the export.</li>
      )}
    </ul>
  );
}

export function MissingList({ missing, limit = 50 }: { missing: MissingField[]; limit?: number }) {
  if (missing.length === 0) {
    return <Alert type="success" message="Nothing missing in this section." />;
  }
  return (
    <div className="space-y-2">
      <DataTable
        caption="Missing IEMIS fields"
        columns={[
          { key: "name", header: "Record" },
          { key: "field", header: "Field" },
          { key: "hint", header: "How to fix" },
        ]}
        rows={missing.slice(0, limit).map((m, i) => ({
          key: `${m.recordId}-${m.field}-${i}`,
          cells: { name: m.name, field: m.field, hint: m.hint },
        }))}
      />
      {missing.length > limit && (
        <p className="text-sm text-muted">
          Showing {limit} of {missing.length}. Download the missing-fields CSV
          from Export for the full working list.
        </p>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- download */

export function downloadText(filename: string, text: string, type = "text/csv") {
  const blob = new Blob(["\uFEFF" + text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking immediately can cancel the download (seen live on the
  // 0-row missing-fields CSV); give the browser time to start it.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTable(table: ExportTable) {
  downloadText(table.filename, exportTableToCsv(table));
}

/** Sequential downloads (browsers may ask permission for multiple files). */
export function downloadTables(tables: ExportTable[]) {
  tables.forEach((t, i) => window.setTimeout(() => downloadTable(t), i * 250));
}

/* ------------------------------------------------------------------ import */

/**
 * Bulk import of IEMIS-only fields: paste or upload CSV, preview validated
 * updates + line errors + match/ambiguity checks, apply only on explicit
 * confirmation. Matching must be unique: students by admission_number (or
 * roll_number + class_name/section, or id), staff by unique email / id.
 * Ambiguous or unmatched rows block applying. Editing the CSV (or the
 * underlying records changing) invalidates a stale preview. Blank cells
 * leave values unchanged; "-" explicitly clears a field.
 */
export function ImportPanel({
  kind, students, staff, classes, onApplied,
}: {
  kind: ImportKind;
  students: Student[];
  staff: Staff[];
  classes: Class[];
  onApplied: () => void;
}) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const matches = useMemo(
    () => (result
      ? resolveImportMatches(result.updates, kind, students, staff, classes)
      : []),
    [result, kind, students, staff, classes]
  );
  const matchErrors = matches.filter((m) => m.error);

  const invalidate = useCallback(() => {
    setResult(null);
    setMessage(null);
  }, []);
  // If records change under a preview, matches recompute live above, so
  // ambiguity/unmatched state can never go stale.

  const preview = () => {
    setMessage(null);
    setResult(parseIemisImportCsv(text, kind));
  };

  const canApply = Boolean(result && result.updates.length > 0
    && result.errors.length === 0 && matchErrors.length === 0);

  const apply = async () => {
    if (!result || !canApply || !db) return;
    setApplying(true);
    setMessage(null);
    try {
      const collection = kind === "students" ? "students" : "staff";
      let applied = 0;
      // Firestore batches cap at 500 writes; chunk at 400.
      for (let i = 0; i < matches.length; i += 400) {
        const batch = writeBatch(db);
        for (const m of matches.slice(i, i + 400)) {
          if (!m.id) continue; // canApply already excludes these
          batch.update(
            doc(db, collection, m.id),
            withClearedFields(m.update.fields, deleteField())
          );
          applied += 1;
        }
        await batch.commit();
      }
      setMessage(`Applied ${applied} record update(s).`);
      setResult(null);
      setText("");
      onApplied();
    } catch (e) {
      setMessage(e instanceof Error
        ? `Import failed: ${e.message}`
        : "Import failed. Check Firestore rules for student/staff writes.");
    } finally {
      setApplying(false);
    }
  };

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold tracking-tight text-on-surface">
          Bulk import IEMIS fields ({kind})
        </h2>
        <Button
          variant="ghost" size="sm"
          onClick={() => downloadText(`iemis-${kind}-import-template.csv`, importTemplateCsv(kind))}
        >
          <Download className="h-4 w-4" aria-hidden="true" /> Template CSV
        </Button>
      </div>
      <p className="text-sm text-muted">
        {kind === "students"
          ? "Key column: admission_number (unique; or roll_number + class_name + section, or id). Columns: gender, dob, iemis_ethnicity, iemis_disability, iemis_scholarship, iemis_mother_tongue, iemis_status, iemis_new_admission."
          : "Key column: email (must be unique; or id). Columns: iemis_gender, iemis_employment_type, iemis_qualification, iemis_training, iemis_ethnicity, iemis_teaching_level, iemis_subject, iemis_experience_years."}
        {" "}Blank cells leave values unchanged; enter <code>-</code> to clear a field.
        Ambiguous or unmatched rows are rejected, never matched to the first record.
      </p>
      <FormField label="Paste CSV" htmlFor={`iemis-import-${kind}`}>
        <Textarea
          id={`iemis-import-${kind}`}
          rows={6}
          value={text}
          onChange={(e) => { setText(e.target.value); invalidate(); }}
          placeholder={importTemplateCsv(kind).split("\r\n")[0]}
        />
      </FormField>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-4 py-2.5 text-sm font-medium text-on-surface-v2 hover:bg-surface-muted">
          <Upload className="h-4 w-4" aria-hidden="true" /> Choose CSV file
          <input
            type="file" accept=".csv,text/csv" className="sr-only"
            aria-label={`Choose ${kind} import CSV file`}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                setText(await file.text());
                invalidate();
              }
              e.target.value = "";
            }}
          />
        </label>
        <Button variant="ghost" onClick={preview} disabled={!text.trim()}>
          Preview &amp; validate
        </Button>
        {canApply && result && (
          <Button onClick={apply} loading={applying}>
            Apply {result.updates.length} update(s)
          </Button>
        )}
      </div>
      {message && <Alert type="info" message={message} />}
      {result && (
        <div className="space-y-2 text-sm" aria-live="polite">
          <p className="text-on-surface-v2">
            <strong>{result.updates.length}</strong> valid row(s)
            {matchErrors.length > 0 && <>, <strong>{matchErrors.length}</strong> unmatched/ambiguous</>}
            , <strong>{result.errors.length}</strong> error(s),{" "}
            <strong>{result.warnings.length}</strong> warning(s).
            {(result.errors.length > 0 || matchErrors.length > 0)
              && " Fix errors before applying."}
          </p>
          {result.errors.map((e, i) => (
            <p key={`e${i}`} className="text-rose-700 dark:text-rose-300">
              Line {e.line}: {e.message}
            </p>
          ))}
          {matchErrors.map((m) => (
            <p key={`m${m.update.line}`} className="text-rose-700 dark:text-rose-300">
              Line {m.update.line}: {m.error}
            </p>
          ))}
          {result.warnings.map((w, i) => (
            <p key={`w${i}`} className="text-amber-700 dark:text-amber-300">
              Line {w.line}: {w.message}
            </p>
          ))}
          {matches.length > 0 && (
            <DataTable
              caption="Import preview"
              columns={[
                { key: "line", header: "Line" },
                { key: "key", header: "Key" },
                { key: "fields", header: "Fields to set" },
                { key: "match", header: "Match" },
              ]}
              rows={matches.slice(0, 25).map((m) => ({
                key: String(m.update.line),
                cells: {
                  line: m.update.line,
                  key: m.update.className
                    ? `${m.update.key} (${m.update.className}${m.update.section ? ` ${m.update.section}` : ""})`
                    : m.update.key,
                  fields: Object.entries(m.update.fields)
                    .map(([k, v]) => `${k}=${v === null ? "(clear)" : String(v)}`).join(", "),
                  match: m.id
                    ? <StatusPill tone="success">matched</StatusPill>
                    : <StatusPill tone="error">rejected</StatusPill>,
                },
              }))}
            />
          )}
        </div>
      )}
    </Card>
  );
}

/** Number input value helpers for forms (empty string = unset). */
export const numOrUndef = (v: string): number | undefined => {
  const n = Number(v);
  return v.trim() === "" || !Number.isFinite(n) ? undefined : n;
};
export const strOrUndef = (v: string): string | undefined =>
  v.trim() === "" ? undefined : v.trim();
