"use client";

/**
 * IEMIS overview: completeness per section, Flash I / Flash II checklist,
 * validation summary and quick exports. Admin-only (see IemisGate).
 * Reminder shown in the UI: CEHRD has no public API — files produced here
 * are entered manually into emis.cehrd.gov.np; never store that password.
 */
import { useMemo, useState } from "react";
import { ClipboardCheck, Download, GraduationCap, Users } from "lucide-react";
import {
  buildExportTables, checklistProgress, computeIemisReport,
  DEFAULT_FLASH_DEADLINES, FLASH_LABELS, FLASH_TASKS,
} from "@/lib/iemis";
import type { ChecklistEntry, FlashKind } from "@/lib/iemis";
import {
  Alert, Button, Card, PageHeader, Skeleton, StatCard, StatusPill, Tabs,
} from "@/components/ui";
import {
  CompletenessBar, downloadTable, IEMIS_COLLECTIONS, IemisGate, IemisNav,
  IssuesList, saveIemisDoc, SessionSelect, useIemisData, useIemisSession,
  defaultExamTerm,
} from "@/components/iemis/shared";

function IemisDashboard({ email }: { email: string }) {
  const [session, setSession] = useIemisSession();
  const data = useIemisData(session);
  const [flash, setFlash] = useState<FlashKind>("flash1");
  const [saveError, setSaveError] = useState<string | null>(null);

  const report = useMemo(
    () => computeIemisReport(data.dataset(defaultExamTerm(data.examTerms))),
    [data]
  );
  const tables = useMemo(
    () => buildExportTables(data.dataset(defaultExamTerm(data.examTerms)), report),
    [data, report]
  );
  const submission = data.submissions[flash];
  const progress = checklistProgress(flash, submission?.checklist);
  const deadlines = submission?.deadlines ?? DEFAULT_FLASH_DEADLINES;
  const errors = report.issues.filter((i) => i.severity === "error");
  const warnings = report.issues.filter((i) => i.severity === "warning");

  async function toggleTask(taskId: string, done: boolean) {
    const checklist: Record<string, ChecklistEntry> = {
      ...(submission?.checklist ?? {}),
      [taskId]: done
        ? { done: true, doneAt: new Date().toISOString(), doneBy: email }
        : { done: false },
    };
    try {
      setSaveError(null);
      await saveIemisDoc(
        IEMIS_COLLECTIONS.submissions, `${session}-${flash}`,
        { session, flash, checklist }, email
      );
      data.reload();
    } catch (e) {
      setSaveError(e instanceof Error
        ? `Could not save checklist: ${e.message}`
        : "Could not save checklist. Check Firestore rules for iemis_submissions.");
    }
  }

  if (data.loading) {
    return (
      <div role="status" aria-label="Loading IEMIS data" className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="IEMIS (CEHRD) reporting"
        description="Prepare Flash I / Flash II data, validate totals, and export files for manual entry into the CEHRD portal. There is no public IEMIS API — this module never logs in to the portal and never stores your IEMIS password."
        actions={<SessionSelect session={session} onChange={setSession} />}
      />
      <IemisNav current="/dashboard/iemis" />
      {data.error && <Alert message={data.error} />}
      {data.docsError && <Alert type="warning" message={data.docsError} />}
      {saveError && <Alert message={saveError} />}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={ClipboardCheck} label="Overall completeness"
          value={`${report.overallPct}%`}
          sub={`${errors.length} error(s), ${warnings.length} warning(s)`}
          tone={errors.length ? "error" : "success"} />
        <StatCard icon={GraduationCap} label="Students (active)"
          value={String(report.enrolment.total)}
          sub={`${report.enrolment.byGender.female} female · ${report.enrolment.byGender.male} male`} />
        <StatCard icon={Users} label="Teachers / staff counted"
          value={String(report.teachers.total)}
          sub={`${report.teachers.byGender.female} female · ${report.teachers.byGender.male} male`} />
        <StatCard icon={ClipboardCheck} label="Promotion / repetition / dropout"
          value={report.efficiency.promotionRate === null
            ? "—" : `${report.efficiency.promotionRate}%`}
          sub={`Repetition ${report.efficiency.repetitionRate ?? "—"}% · Dropout ${report.efficiency.dropoutRate ?? "—"}%`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-3 p-5">
          <h2 className="text-base font-bold text-on-surface">Completeness by section</h2>
          {report.completeness.map((c) => (
            <CompletenessBar key={c.id} label={c.label} pct={c.pct} href={c.href}
              detail={`${c.filled}/${c.total} filled${c.missingCount ? ` · ${c.missingCount} missing` : ""}`} />
          ))}
        </Card>

        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-on-surface">Submission checklist</h2>
            <StatusPill tone={progress.pct === 100 ? "success" : "warning"}>
              {progress.done}/{progress.total} done
            </StatusPill>
          </div>
          <Tabs
            label="Flash report"
            value={flash}
            onChange={setFlash}
            items={[
              { value: "flash1", label: FLASH_LABELS.flash1 },
              { value: "flash2", label: FLASH_LABELS.flash2 },
            ]}
          />
          <p className="text-sm text-muted">
            Default deadline: end of {deadlines[flash].bsMonth} {session} BS
            (day {deadlines[flash].bsDay}). {deadlines[flash].note}
            {submission?.portalSubmittedAt && (
              <> Portal entry marked done {submission.portalSubmittedAt.slice(0, 10)}
              {submission.portalSubmittedBy ? ` by ${submission.portalSubmittedBy}` : ""}.</>
            )}
          </p>
          <ul className="space-y-1">
            {FLASH_TASKS.filter((t) => t.flash === flash).map((task) => {
              const entry = submission?.checklist?.[task.id];
              return (
                <li key={task.id}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md px-2 py-2 hover:bg-surface-muted/60">
                    <input
                      type="checkbox"
                      className="mt-1 h-5 w-5 shrink-0 accent-teal-700"
                      checked={Boolean(entry?.done)}
                      onChange={(e) => toggleTask(task.id, e.target.checked)}
                    />
                    <span className="text-sm text-on-surface-v2">
                      <span className={entry?.done ? "line-through opacity-70" : ""}>
                        {task.label}
                      </span>
                      {entry?.done && entry.doneBy && (
                        <span className="block text-xs text-muted">
                          {entry.doneBy}
                          {entry.doneAt ? ` · ${entry.doneAt.slice(0, 10)}` : ""}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-on-surface">
            Validation ({errors.length} errors, {warnings.length} warnings)
          </h2>
          <Button variant="ghost" size="sm"
            onClick={() => tables.forEach((t, i) =>
              window.setTimeout(() => downloadTable(t), i * 250))}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Download all section CSVs
          </Button>
        </div>
        <p className="text-sm text-muted">
          Fix errors before portal entry. Browsers may ask permission for
          multiple downloads; individual files are on the Export page.
        </p>
        <IssuesList issues={report.issues} limit={12} />
      </Card>
    </div>
  );
}

export default function IemisPage() {
  return <IemisGate>{(email) => <IemisDashboard email={email} />}</IemisGate>;
}
