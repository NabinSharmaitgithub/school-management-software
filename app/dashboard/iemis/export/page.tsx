"use client";

/**
 * IEMIS export & finance: submission-ready CSVs per section, printable
 * summary, finance/grants form (saved on the Flash II submission doc), and
 * marking manual portal entry as done. No portal automation, no passwords.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Printer } from "lucide-react";
import {
  buildExportTables, computeIemisReport, exportTablesForFlash, FLASH_LABELS,
  isValidBsDate, printableSummary, summarizeFinance,
} from "@/lib/iemis";
import type { FlashKind, IemisFinance } from "@/lib/iemis";
import {
  Alert, Button, Card, DataTable, FormField, Input, PageHeader, Select,
  Skeleton, StatusPill,
} from "@/components/ui";
import {
  defaultExamTerm, downloadTable, downloadTables, IEMIS_COLLECTIONS,
  IemisGate, IemisNav, numOrUndef, saveIemisDoc, SessionScopeNote,
  SessionSelect, useIemisData, useIemisSession,
} from "@/components/iemis/shared";

const FINANCE_FIELDS: [string, string][] = [
  ["openingBalance", "Opening balance (NPR)"],
  ["grants.teacherSalary", "Grant — teacher salary"],
  ["grants.perCapitaFunding", "Grant — per-capita funding (PCF)"],
  ["grants.scholarship", "Grant — scholarship"],
  ["grants.textbook", "Grant — textbooks"],
  ["grants.infrastructure", "Grant — infrastructure"],
  ["grants.other", "Grant — other"],
  ["income.fees", "Income — fees collected"],
  ["income.localLevel", "Income — local level"],
  ["income.donations", "Income — donations"],
  ["income.other", "Income — other"],
  ["expenditure.teacherSalary", "Expenditure — teacher salary"],
  ["expenditure.operations", "Expenditure — operations"],
  ["expenditure.learningMaterials", "Expenditure — learning materials"],
  ["expenditure.infrastructure", "Expenditure — infrastructure"],
  ["expenditure.other", "Expenditure — other"],
];

function financeValue(f: IemisFinance | null | undefined, path: string): string {
  if (!f) return "";
  const [group, key] = path.split(".");
  const v = key
    ? (f[group as "grants" | "income" | "expenditure"] as Record<string, number> | undefined)?.[key]
    : f.openingBalance;
  return typeof v === "number" ? String(v) : "";
}

function ExportPage({ email }: { email: string }) {
  const [session, setSession] = useIemisSession();
  const data = useIemisData(session);
  // "" = auto (final term, same default as overview/dashboard card);
  // "__all__" = all terms; otherwise a specific term.
  const [examTerm, setExamTerm] = useState<string>("");
  const [finance, setFinance] = useState<Record<string, string>>({});
  const [auditDone, setAuditDone] = useState(""); // "" | "yes" | "no"
  const [auditDateBs, setAuditDateBs] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Sync the finance form from Firestore once per session; reloads (e.g.
  // after marking portal entry) must not wipe unsaved finance edits.
  const syncedSession = useRef<string | null>(null);
  useEffect(() => {
    if (data.loading || syncedSession.current === session) return;
    syncedSession.current = session;
    const f = data.submissions.flash2?.finance;
    const values: Record<string, string> = {};
    for (const [path] of FINANCE_FIELDS) values[path] = financeValue(f, path);
    setFinance(values);
    setAuditDone(f?.auditDone === undefined ? "" : f.auditDone ? "yes" : "no");
    setAuditDateBs(f?.auditDateBs ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.loading, session]);

  const draftFinance = useMemo<IemisFinance>(() => {
    const f: IemisFinance = { session, grants: {}, income: {}, expenditure: {} };
    for (const [path] of FINANCE_FIELDS) {
      const value = numOrUndef(finance[path] ?? "");
      const [group, key] = path.split(".");
      if (key) {
        (f[group as "grants" | "income" | "expenditure"] as Record<string, number | undefined>)[key] = value;
      } else {
        f.openingBalance = value;
      }
    }
    f.auditDone = auditDone === "" ? undefined : auditDone === "yes";
    f.auditDateBs = auditDateBs.trim() || undefined;
    return f;
  }, [finance, auditDone, auditDateBs, session]);
  const financeSummary = summarizeFinance(draftFinance);
  const financeDirty = useMemo(() => {
    const saved = data.submissions.flash2?.finance;
    return FINANCE_FIELDS.some(
      ([path]) => (finance[path] ?? "") !== financeValue(saved, path))
      || auditDone !== (saved?.auditDone === undefined ? "" : saved.auditDone ? "yes" : "no")
      || auditDateBs.trim() !== (saved?.auditDateBs ?? "");
  }, [finance, auditDone, auditDateBs, data.submissions.flash2]);

  // Exports/summary always reflect the CURRENT edited finance draft, never
  // a stale saved copy; unsaved state is labelled in the UI below.
  const dataset = useMemo(() => ({
    ...data.dataset(examTerm === "__all__" ? "" : examTerm || undefined),
    finance: draftFinance,
  }), [data, examTerm, draftFinance]);
  const report = useMemo(() => computeIemisReport(dataset), [dataset]);
  const tables = useMemo(() => buildExportTables(dataset, report), [dataset, report]);
  const summary = useMemo(() => printableSummary(dataset, report), [dataset, report]);
  const submissionTables = tables.filter((t) => t.submission);
  const workingTables = tables.filter((t) => !t.submission);
  const errorCount = report.issues.filter((i) => i.severity === "error").length;

  async function saveFinance() {
    const invalid = FINANCE_FIELDS.filter(([path]) => {
      const v = (finance[path] ?? "").trim();
      return v !== "" && (!Number.isFinite(Number(v)) || Number(v) < 0);
    });
    if (invalid.length) {
      setError(`Finance amounts cannot be negative or invalid: ${invalid.map(([, label]) => label).join(", ")}.`);
      return;
    }
    if (auditDateBs.trim() && !isValidBsDate(auditDateBs.trim())) {
      setError(`Audit date "${auditDateBs}" is not a real BS date (YYYY-MM-DD).`);
      return;
    }
    setSaving(true); setMessage(null); setError(null);
    try {
      await saveIemisDoc(
        IEMIS_COLLECTIONS.submissions, `${session}-flash2`,
        { session, flash: "flash2" as FlashKind, finance: draftFinance }, email);
      setMessage("Finance & grants saved (Flash II).");
      data.reload();
    } catch (e) {
      setError(e instanceof Error ? `Save failed: ${e.message}`
        : "Save failed. Check Firestore rules for iemis_submissions.");
    } finally {
      setSaving(false);
    }
  }

  async function markPortalDone(flash: FlashKind) {
    if (errorCount > 0) {
      setError(`Cannot mark ${FLASH_LABELS[flash]} entered: ${errorCount} validation error(s) are outstanding. Fix them first.`);
      return;
    }
    if (financeDirty) {
      setError("Finance has unsaved edits. Save finance before marking portal entry done, so the record matches what was entered.");
      return;
    }
    setSaving(true); setMessage(null); setError(null);
    try {
      await saveIemisDoc(
        IEMIS_COLLECTIONS.submissions, `${session}-${flash}`,
        {
          session, flash,
          portalSubmittedAt: new Date().toISOString(),
          portalSubmittedBy: email,
        }, email);
      setMessage(`${FLASH_LABELS[flash]} marked as entered in the CEHRD portal.`);
      data.reload();
    } catch (e) {
      setError(e instanceof Error ? `Save failed: ${e.message}`
        : "Save failed. Check Firestore rules for iemis_submissions.");
    } finally {
      setSaving(false);
    }
  }

  if (data.loading) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="IEMIS export & finance"
        description="Download submission-ready CSVs, print the summary, then enter the figures manually at emis.cehrd.gov.np. Aggregate files contain no student names; the committees file contains committee members' names and the profile the head teacher's name, as the portal requires — treat those as personal data. Admin working lists name students/teachers and are separate from submission downloads."
        actions={
          <div className="flex flex-wrap items-end gap-3">
            <FormField label="Final exam term" htmlFor="iemis-exam-term" className="w-48">
              <Select id="iemis-exam-term" value={examTerm}
                onChange={(e) => setExamTerm(e.target.value)}>
                <option value="">
                  Final term (auto{defaultExamTerm(data.examTerms)
                    ? `: ${defaultExamTerm(data.examTerms)}` : ""})
                </option>
                <option value="__all__">All terms</option>
                {data.examTerms.map((t) => <option key={t} value={t}>{t}</option>)}
              </Select>
            </FormField>
            <SessionSelect session={session} onChange={setSession} />
          </div>
        }
      />
      <IemisNav current="/dashboard/iemis/export" />
      {data.error && <Alert message={data.error} />}
      {data.docsError && <Alert type="warning" message={data.docsError} />}
      {message && <Alert type="success" message={message} />}
      {error && <Alert message={error} />}
      <SessionScopeNote report={report} />
      {errorCount > 0 && (
        <Alert type="warning" message={
          `There are ${errorCount} validation error(s). `
          + "Fix them before portal entry — see the validation-issues working list below."} />
      )}
      {financeDirty && (
        <Alert type="warning" message="Finance has unsaved edits. The finance CSV and printable summary below already include these edits — save finance so the stored record matches what you enter in the portal." />
      )}

      <Card className="no-print space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold tracking-tight text-on-surface">Submission CSV files</h2>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm"
              onClick={() => downloadTables(exportTablesForFlash(tables, "flash1"))}>
              <Download className="h-4 w-4" aria-hidden="true" /> Flash I tables
            </Button>
            <Button variant="ghost" size="sm"
              onClick={() => downloadTables(exportTablesForFlash(tables, "flash2"))}>
              <Download className="h-4 w-4" aria-hidden="true" /> Flash II tables
            </Button>
            <Button variant="ghost" size="sm"
              onClick={() => downloadTables(submissionTables)}>
              <Download className="h-4 w-4" aria-hidden="true" /> All submission tables
            </Button>
          </div>
        </div>
        <DataTable
          caption="IEMIS submission export files"
          columns={[
            { key: "title", header: "Section" },
            { key: "flash", header: "Return" },
            { key: "rows", header: "Rows", align: "right" },
            { key: "file", header: "File" },
            { key: "action", header: "", hideLabelOnMobile: true },
          ]}
          rows={submissionTables.map((t) => ({
            key: t.id,
            cells: {
              title: t.title,
              flash: t.flash === "both" ? "Flash I + II" : FLASH_LABELS[t.flash as FlashKind],
              rows: t.rows.length,
              file: <code className="text-xs">{t.filename}</code>,
              action: (
                <Button variant="ghost" size="sm" onClick={() => downloadTable(t)}
                  aria-label={`Download ${t.title} CSV`}>
                  <Download className="h-4 w-4" aria-hidden="true" /> CSV
                </Button>
              ),
            },
          }))}
        />
        <p className="text-sm text-muted">
          CSV opens in Excel/LibreOffice/Google Sheets. Cells are escaped
          against spreadsheet formula injection. Attendance is bucketed by
          BS month; achievement counts published marks only, including
          practical marks.
        </p>
        <h3 className="text-sm font-bold text-on-surface">
          Admin working lists (not for submission — contain names)
        </h3>
        <DataTable
          caption="IEMIS working lists"
          columns={[
            { key: "title", header: "Working list" },
            { key: "rows", header: "Rows", align: "right" },
            { key: "file", header: "File" },
            { key: "action", header: "", hideLabelOnMobile: true },
          ]}
          rows={workingTables.map((t) => ({
            key: t.id,
            cells: {
              title: t.title,
              rows: t.rows.length,
              file: <code className="text-xs">{t.filename}</code>,
              action: (
                <Button variant="ghost" size="sm" onClick={() => downloadTable(t)}
                  aria-label={`Download ${t.title} CSV`}>
                  <Download className="h-4 w-4" aria-hidden="true" /> CSV
                </Button>
              ),
            },
          }))}
        />
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold tracking-tight text-on-surface">Printable summary</h2>
          <Button variant="ghost" size="sm" className="no-print"
            onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" /> Print
          </Button>
        </div>
        <div className="space-y-4">
          <div>
            <p className="text-lg font-bold text-on-surface">{summary.schoolName}</p>
            <p className="text-sm text-muted">
              {summary.title} · Session {summary.session} BS · IEMIS code{" "}
              {summary.iemisCode} · Completeness {summary.overallPct}% ·{" "}
              {summary.errorCount} error(s), {summary.warningCount} warning(s)
            </p>
          </div>
          {summary.sections.map((section) => (
            <div key={section.heading}>
              <h3 className="text-sm font-bold text-on-surface">{section.heading}</h3>
              <dl className="mt-1 divide-y divide-border">
                {section.rows.map(([label, value]) => (
                  <div key={label} className="flex flex-wrap justify-between gap-2 py-1.5 text-sm">
                    <dt className="text-muted">{label}</dt>
                    <dd className="font-medium text-on-surface">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </Card>

      <Card className="no-print space-y-5 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">
          Finance &amp; grants (Flash II, NPR)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FINANCE_FIELDS.map(([path, label]) => (
            <FormField key={path} label={label} htmlFor={`finance-${path}`}>
              <Input id={`finance-${path}`} type="number" inputMode="numeric" min={0} step="any"
                value={finance[path] ?? ""}
                onChange={(e) => setFinance((f) => ({ ...f, [path]: e.target.value }))} />
            </FormField>
          ))}
          <FormField label="Audit done" htmlFor="finance-audit-done">
            <Select id="finance-audit-done" value={auditDone}
              onChange={(e) => setAuditDone(e.target.value)}>
              <option value="">Not recorded</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </Select>
          </FormField>
          <FormField label="Audit date (BS, YYYY-MM-DD)" htmlFor="finance-audit-date">
            <Input id="finance-audit-date" value={auditDateBs}
              onChange={(e) => setAuditDateBs(e.target.value)} />
          </FormField>
        </div>
        <p className="text-sm text-on-surface-v2">
          Grants NPR {financeSummary.grantsTotal.toLocaleString("en-IN")} ·
          Income NPR {financeSummary.incomeTotal.toLocaleString("en-IN")} ·
          Expenditure NPR {financeSummary.expenditureTotal.toLocaleString("en-IN")} ·
          Closing balance{" "}
          <strong className={financeSummary.closingBalance < 0
            ? "text-rose-700 dark:text-rose-300" : ""}>
            NPR {financeSummary.closingBalance.toLocaleString("en-IN")}
          </strong>
        </p>
        <Button onClick={saveFinance} loading={saving}>
          Save finance{financeDirty ? " (unsaved edits)" : ""}
        </Button>
      </Card>

      <Card className="no-print space-y-4 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">Manual portal entry</h2>
        <p className="text-sm text-muted">
          After entering the figures at emis.cehrd.gov.np yourself, mark it
          here for the school record. This app never logs in to the portal
          and must never be given your IEMIS password.
        </p>
        <div className="flex flex-wrap gap-3">
          {(["flash1", "flash2"] as FlashKind[]).map((flash) => {
            const sub = data.submissions[flash];
            return (
              <div key={flash} className="flex items-center gap-2">
                <Button variant="ghost" loading={saving}
                  disabled={errorCount > 0 || financeDirty}
                  onClick={() => markPortalDone(flash)}>
                  Mark {FLASH_LABELS[flash]} entered
                </Button>
                {sub?.portalSubmittedAt && (
                  <StatusPill tone="success">
                    {sub.portalSubmittedAt.slice(0, 10)}
                    {sub.portalSubmittedBy ? ` · ${sub.portalSubmittedBy}` : ""}
                  </StatusPill>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

export default function IemisExportPage() {
  return <IemisGate>{(email) => <ExportPage email={email} />}</IemisGate>;
}
