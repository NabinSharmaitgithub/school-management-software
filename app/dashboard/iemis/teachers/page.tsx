"use client";

/** IEMIS teacher aggregates: qualification, experience, employment type
 *  (permanent/rahat/temporary/private), training, subject/level. Admin-only. */
import { useMemo } from "react";
import { Users } from "lucide-react";
import { computeIemisReport } from "@/lib/iemis";
import { Alert, Card, DataTable, PageHeader, Skeleton, StatCard } from "@/components/ui";
import {
  CategoryTable, IemisGate, IemisNav, ImportPanel,
  IssuesList, MissingList, SessionScopeNote, SessionSelect, useIemisData, useIemisSession,
} from "@/components/iemis/shared";

function Teachers() {
  const [session, setSession] = useIemisSession();
  const data = useIemisData(session);
  const report = useMemo(
    () => computeIemisReport(data.dataset()),
    [data]
  );
  if (data.loading) return <Skeleton className="h-96 w-full" />;
  const { teachers } = report;
  const positions = data.profile?.teacherPositions ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="IEMIS teachers"
        description="Teaching staff only (teachers, principal/head, facilitators; active + on leave) — non-teaching staff are not counted. Fill iemis_* fields per teacher — employment type, qualification, training, teaching level — via bulk CSV import below."
        actions={<SessionSelect session={session} onChange={setSession} />}
      />
      <IemisNav current="/dashboard/iemis/teachers" />
      {data.error && <Alert message={data.error} />}
      {data.docsError && <Alert type="warning" message={data.docsError} />}
      <SessionScopeNote report={report} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Users} label="Teachers counted (teaching staff)"
          value={String(teachers.total)}
          sub={`${teachers.byGender.female} female · ${teachers.byGender.male} male · ${teachers.byGender.unknown} gender not recorded`} />
        <StatCard icon={Users} label="Permanent"
          value={String(teachers.byEmployment.find((r) => r.key === "permanent")?.counts.total ?? 0)}
          sub={`Rahat ${teachers.byEmployment.find((r) => r.key === "rahat")?.counts.total ?? 0} · Temporary ${teachers.byEmployment.find((r) => r.key === "temporary")?.counts.total ?? 0} · Private ${teachers.byEmployment.find((r) => r.key === "private")?.counts.total ?? 0}`} />
        <StatCard icon={Users} label="Trained"
          value={String(teachers.byTraining.find((r) => r.key === "trained")?.counts.total ?? 0)}
          sub={`Partial ${teachers.byTraining.find((r) => r.key === "partial")?.counts.total ?? 0} · Untrained ${teachers.byTraining.find((r) => r.key === "untrained")?.counts.total ?? 0}`} />
        <StatCard icon={Users} label="Missing IEMIS fields"
          value={String(teachers.missing.length)}
          sub="Across gender, qualification, employment, training, level, experience"
          tone={teachers.missing.length ? "warning" : "success"} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <CategoryTable title="By employment type" rows={teachers.byEmployment} />
        </Card>
        <Card className="p-5">
          <CategoryTable title="By qualification" rows={teachers.byQualification} />
        </Card>
        <Card className="p-5">
          <CategoryTable title="By training" rows={teachers.byTraining} />
        </Card>
        <Card className="p-5">
          <CategoryTable title="By experience band" rows={teachers.byExperienceBand} />
        </Card>
        <Card className="p-5">
          <CategoryTable title="By teaching level" rows={teachers.byTeachingLevel} />
        </Card>
        <Card className="p-5">
          <CategoryTable title="By subject / department" rows={teachers.bySubject} />
        </Card>
        <Card className="p-5">
          <CategoryTable title="By caste/ethnicity (admin-only)" rows={teachers.byEthnicity} />
        </Card>
        <Card className="space-y-3 p-5">
          <h3 className="text-sm font-bold text-on-surface">
            Approved vs filled positions
          </h3>
          <DataTable
            caption="Teacher positions"
            columns={[
              { key: "band", header: "Level band" },
              { key: "approved", header: "Approved", align: "right" },
              { key: "filled", header: "Filled", align: "right" },
              { key: "vacant", header: "Vacant", align: "right" },
            ]}
            rows={positions.map((p) => ({
              key: p.band,
              cells: {
                band: p.band, approved: p.approved, filled: p.filled,
                vacant: p.approved - p.filled,
              },
            }))}
            empty={<p className="text-sm text-muted">
              No positions recorded yet — add them on the School profile page.
            </p>}
          />
        </Card>
      </div>

      <Card className="space-y-3 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">Validation</h2>
        <IssuesList issues={report.issues.filter((i) => i.section === "teachers")} />
      </Card>
      <Card className="space-y-3 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">Missing fields</h2>
        <MissingList missing={teachers.missing} />
      </Card>
      <ImportPanel kind="staff" students={data.students} staff={data.staff} classes={data.classes}
        onApplied={data.reload} />
    </div>
  );
}

export default function IemisTeachersPage() {
  return <IemisGate>{() => <Teachers />}</IemisGate>;
}
