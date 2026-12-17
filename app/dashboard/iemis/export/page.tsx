"use client";

/**
 * IEMIS export & finance: submission-ready CSVs per section, printable
 * summary, finance/grants form (saved on the Flash II submission doc), and
 * marking manual portal entry as done. No portal automation, no passwords.
 */
import { useEffect, useMemo, useState } from "react";
import { Download, Printer } from "lucide-react";
import {
  buildExportTables, computeIemisReport, FLASH_LABELS, printableSummary,
  summarizeFinance,
} from "@/lib/iemis";
import type { FlashKind, IemisFinance } from "@/lib/iemis";
import {
  Alert, Button, Card, DataTable, FormField, Input, PageHeader, Select,
  Skeleton, StatusPill,
} from "@/components/ui";
import {
  defaultExamTerm, downloadTable, IEMIS_COLLECTIONS, IemisGate, IemisNav,
  numOrUndef, saveIemisDoc, SessionSelect, useIemisData, useIemisSession,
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
  const [examTerm, setExamTerm] = useState<string>("");
  const [finance, setFinance] = useState<Record<string, string>>({});
  const [auditDone, setAuditDone] = useState(false);
  const [auditDateBs, setAuditDateBs] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!examTerm && data.examTerms.length) {
      setExamTerm(defaultExamTerm(data.examTerms) ?? "");
    }
  }, [data.examTerms, examTerm]);

  useEffect(() => {
    if (data.loading) return;
    const f = data.submissions.flash2?.finance;
    const values: Record<string, string> = {};
    for (const [path] of FINANCE_FIELDS) values[path] = financeValue(f, path);
    setFinance(values);
    setAuditDone(Boolean(f?.auditDone));
    setAuditDateBs(f?.auditDateBs ?? "");
    // Sync once per load/session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.loading, session]);

  const dataset = useMemo(
    () => data.dataset(examTerm || undefined), [data, examTerm]);
  const report = useMemo(() => computeIemisReport(dataset), [dataset]);
  const tables = useMemo(() => buildExportTables(dataset, report), [dataset, report]);
  const summary = useMemo(() => printableSummary(dataset, report), [dataset, report]);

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
    f.auditDone = auditDone;
    f.auditDateBs = auditDateBs || undefined;
    return f;
  }, [finance, auditDone, auditDateBs, session]);
  const financeSummary = summarizeFinance(draftFinance);

  async function saveFinance() {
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
        description="Download submission-ready CSVs, print the summary, then enter the figures manually at emis.cehrd.gov.np. Aggregate files contain no student names; only the missing-fields working list does."
        actions={
          <div className="flex flex-wrap items-end gap-3">
            <FormField label="Final exam term" htmlFor="iemis-exam-term" className="w-48">
              <Select id="iemis-exam-term" value={examTerm}
                onChange={(e) => setExamTerm(e.target.value)}>
                <option value="">All terms</option>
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
      {report.issues.some((i) => i.severity === "error") && (
        <Alert type="warning" message={
          `There are ${report.issues.filter((i) => i.severity === "error").length} validation error(s). `
          + "Fix them before portal entry — see the validation-issues CSV."} />
      )}

      <Card className="no-print space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-on-surface">Section CSV files</h2>
          <Button variant="ghost" size="sm"
            onClick={() => tables.forEach((t, i) =>
              window.setTimeout(() => downloadTable(t), i * 250))}>
            <Download className="h-4 w-4" aria-hidden="true" /> Download all
          </Button>
        </div>
        <DataTable
          caption="IEMIS export files"
          columns={[
            { key: "title", header: "Section" },
            { key: "rows", header: "Rows", align: "right" },
            { key: "file", header: "File" },
            { key: "action", header: "", hideLabelOnMobile: true },
          ]}
          rows={tables.map((t) => ({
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
        <p className="text-sm text-muted">
          CSV opens in Excel/LibreOffice/Google Sheets. Cells are escaped
          against spreadsheet formula injection.
        </p>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-on-surface">Printable summary</h2>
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
        <h2 className="text-base font-bold text-on-surface">
          Finance &amp; grants (Flash II, NPR)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FINANCE_FIELDS.map(([path, label]) => (
            <FormField key={path} label={label} htmlFor={`finance-${path}`}>
              <Input id={`finance-${path}`} inputMode="numeric" min={0}
                value={finance[path] ?? ""}
                onChange={(e) => setFinance((f) => ({ ...f, [path]: e.target.value }))} />
            </FormField>
          ))}
          <label className="flex min-h-11 items-center gap-2 text-sm text-on-surface-v2">
            <input type="checkbox" className="h-5 w-5 accent-teal-700"
              checked={auditDone} onChange={(e) => setAuditDone(e.target.checked)} />
            Audit done
          </label>
          <FormField label="Audit date (BS)" htmlFor="finance-audit-date">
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
        <Button onClick={saveFinance} loading={saving}>Save finance</Button>
      </Card>

      <Card className="no-print space-y-4 p-5">
        <h2 className="text-base font-bold text-on-surface">Manual portal entry</h2>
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
