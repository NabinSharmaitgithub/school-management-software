"use client";

/**
 * IEMIS student enrolment: grade/section/gender, caste-ethnicity,
 * disability, scholarship, mother tongue, age, year-end status transitions.
 * Equity/disability aggregates are admin-only (whole module is gated).
 */
import { useMemo } from "react";
import { TRANSITION_LABELS, TRANSITION_STATUSES, computeIemisReport } from "@/lib/iemis";
import { Alert, Card, DataTable, PageHeader, Skeleton, StatCard } from "@/components/ui";
import { GraduationCap } from "lucide-react";
import {
  CategoryTable, IemisGate, IemisNav, ImportPanel,
  IssuesList, MissingList, SessionScopeNote, SessionSelect, useIemisData, useIemisSession,
} from "@/components/iemis/shared";

function Students() {
  const [session, setSession] = useIemisSession();
  const data = useIemisData(session);
  const report = useMemo(
    () => computeIemisReport(data.dataset()),
    [data]
  );
  if (data.loading) return <Skeleton className="h-96 w-full" />;
  const { enrolment, transitions, efficiency } = report;
  const studentIssues = report.issues.filter((i) =>
    ["students", "transitions"].includes(i.section));

  return (
    <div className="space-y-6">
      <PageHeader
        title="IEMIS student enrolment"
        description="Aggregated from student records. Fill iemis_* fields per student (bulk CSV import below) so 'Not recorded' reaches zero before Flash I."
        actions={<SessionSelect session={session} onChange={setSession} />}
      />
      <IemisNav current="/dashboard/iemis/students" />
      {data.error && <Alert message={data.error} />}
      {data.docsError && <Alert type="warning" message={data.docsError} />}
      <SessionScopeNote report={report} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={GraduationCap} label="Total enrolment"
          value={String(enrolment.total)}
          sub={`${enrolment.byGender.female} female · ${enrolment.byGender.male} male · ${enrolment.byGender.unknown} gender not recorded`} />
        <StatCard icon={GraduationCap} label="New admissions"
          value={String(enrolment.newAdmissions)} sub="Marked iemis_new_admission" />
        <StatCard icon={GraduationCap} label="Unmapped classes"
          value={String(enrolment.unmapped.length)}
          sub="Students whose class is not ECED / Grade 1-12"
          tone={enrolment.unmapped.length ? "error" : "success"} />
        <StatCard icon={GraduationCap} label="Missing IEMIS fields"
          value={String(enrolment.missing.length)}
          sub="Across gender, DOB, ethnicity, disability, scholarship, mother tongue"
          tone={enrolment.missing.length ? "warning" : "success"} />
      </div>

      <Card className="space-y-3 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">
          Enrolment by grade, section and gender
        </h2>
        <DataTable
          caption="Enrolment by grade and section"
          columns={[
            { key: "grade", header: "Grade" },
            { key: "section", header: "Section" },
            { key: "female", header: "Female", align: "right" },
            { key: "male", header: "Male", align: "right" },
            { key: "other", header: "Other", align: "right" },
            { key: "unknown", header: "Not recorded", align: "right" },
            { key: "total", header: "Total", align: "right" },
          ]}
          rows={enrolment.byGrade.flatMap((r) =>
            r.sections.map((sec) => ({
              key: `${r.level}-${sec.section}`,
              cells: {
                grade: r.label, section: sec.section,
                female: sec.counts.female, male: sec.counts.male,
                other: sec.counts.other, unknown: sec.counts.unknown,
                total: <strong>{sec.counts.total}</strong>,
              },
            })))}
          empty={<p className="text-sm text-muted">No active students found.</p>}
        />
        {enrolment.unmapped.length > 0 && (
          <Alert type="warning" message={
            `Unmapped: ${enrolment.unmapped.map((u) => `${u.name} (${u.className})`).join(", ")}. `
            + "Rename the class to \"Grade N\" / \"ECED\" or move the student."} />
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <CategoryTable title="By caste/ethnicity (admin-only)" rows={enrolment.byEthnicity} />
        </Card>
        <Card className="p-5">
          <CategoryTable title="By disability (admin-only)" rows={enrolment.byDisability} />
        </Card>
        <Card className="p-5">
          <CategoryTable title="By scholarship" rows={enrolment.byScholarship} />
        </Card>
        <Card className="p-5">
          <CategoryTable title="By mother tongue" rows={enrolment.byMotherTongue} />
        </Card>
        <Card className="p-5">
          <CategoryTable title="By age band" rows={enrolment.byAgeBand} />
        </Card>
        <Card className="space-y-3 p-5">
          <h3 className="text-sm font-bold text-on-surface">Validation</h3>
          <IssuesList issues={studentIssues} />
        </Card>
      </div>

      <Card className="space-y-3 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">
          Year-end status transitions (Flash II)
        </h2>
        <p className="text-sm text-muted">
          Balance must be 0 for every grade: each enrolled student gets exactly
          one status (iemis_status). Promotion {efficiency.promotionRate ?? "—"}% ·
          Repetition {efficiency.repetitionRate ?? "—"}% ·
          Dropout {efficiency.dropoutRate ?? "—"}% ·
          Transfer-out {efficiency.transferOutRate ?? "—"}%.
        </p>
        <DataTable
          caption="Status transitions by grade"
          columns={[
            { key: "grade", header: "Grade" },
            { key: "enrolment", header: "Enrolment", align: "right" },
            ...TRANSITION_STATUSES.map((k) => ({
              key: k, header: TRANSITION_LABELS[k], align: "right" as const,
            })),
            { key: "balance", header: "Balance", align: "right" },
          ]}
          rows={transitions.map((r) => ({
            key: r.level,
            cells: {
              grade: r.label, enrolment: r.enrolment,
              ...Object.fromEntries(TRANSITION_STATUSES.map((k) => [k, r.counts[k]])),
              balance: r.balance === 0
                ? <strong className="text-emerald-700 dark:text-emerald-300">0</strong>
                : <strong className="text-amber-700 dark:text-amber-300">{r.balance}</strong>,
            },
          }))}
          empty={<p className="text-sm text-muted">No mapped enrolment yet.</p>}
        />
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">Missing fields</h2>
        <MissingList missing={enrolment.missing} />
      </Card>

      <ImportPanel kind="students" students={data.students} staff={data.staff} classes={data.classes}
        onApplied={data.reload} />
    </div>
  );
}

export default function IemisStudentsPage() {
  return <IemisGate>{() => <Students />}</IemisGate>;
}
