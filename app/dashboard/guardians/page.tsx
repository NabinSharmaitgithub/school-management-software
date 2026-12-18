"use client";

/**
 * Guardians directory, derived from student records (guardian / father /
 * mother names + the phone/email/address on the student record). There is
 * no separate guardians collection, so this page never invents contacts:
 * missing fields show as "Not recorded". Teachers see only their classes.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Phone, Search } from "lucide-react";
import { listClasses, listStudents } from "@/lib/data";
import type { Class, Student } from "@/lib/data";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { Alert, Button, Card, EmptyState, Input, PageHeader, Skeleton } from "@/components/ui";
import { ExportCsvButton } from "@/components/export-csv-button";
import { guardianCsv } from "@/lib/csv-export";

type GuardianRow = {
  key: string;
  name: string;
  relation: string;
  phone: string;
  email: string;
  address: string;
  student: Student;
  classLabel: string;
};

export default function GuardiansPage() {
  const scope = useTeacherScope();
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [s, c] = await Promise.all([listStudents(), listClasses()]);
      setStudents(s.filter((x) => !x.archived && !x.graduated));
      setClasses(c);
    } catch (e) {
      setError((e as Error).message || "Could not load guardians.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (scope.ready) void load();
  }, [scope.ready, load]);

  const rows = useMemo<GuardianRow[]>(() => {
    const classLabel = (id: string) => {
      const c = classes.find((x) => x.id === id);
      return c ? `${c.name} ${c.section}`.trim() : "";
    };
    const allowed = scope.isAdmin
      ? students
      : students.filter(
          (s) => scope.classIds.includes(s.class_id) || s.class_id in scope.subjectByClass
        );
    const out: GuardianRow[] = [];
    for (const student of allowed) {
      const people: [string, string][] = [
        [student.guardian ?? "", "Guardian"],
        [student.father_name ?? "", "Father"],
        [student.mother_name ?? "", "Mother"],
      ];
      const seen = new Set<string>();
      for (const [name, relation] of people) {
        const trimmed = name.trim();
        if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
        seen.add(trimmed.toLowerCase());
        out.push({
          key: `${student.id}-${relation}`,
          name: trimmed,
          relation,
          phone: student.phone ?? "",
          email: student.email ?? "",
          address: student.address ?? "",
          student,
          classLabel: classLabel(student.class_id),
        });
      }
      if (out.every((r) => r.student.id !== student.id)) {
        out.push({
          key: `${student.id}-none`,
          name: "",
          relation: "Not recorded",
          phone: student.phone ?? "",
          email: student.email ?? "",
          address: student.address ?? "",
          student,
          classLabel: classLabel(student.class_id),
        });
      }
    }
    const needle = q.trim().toLowerCase();
    return out
      .filter(
        (r) =>
          !needle ||
          [r.name, r.student.name, r.phone, r.email, r.classLabel]
            .join(" ")
            .toLowerCase()
            .includes(needle)
      )
      .sort((a, b) => (a.name || "￿").localeCompare(b.name || "￿"));
  }, [students, classes, scope.isAdmin, scope.classIds, scope.subjectByClass, q]);

  if (!scope.ready || loading) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading guardians">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-11 w-full max-w-md" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Guardians"
        description="Guardian contacts from student records. Edit a student's record to correct a guardian name or phone number."
        actions={<ExportCsvButton filename="guardians.csv" {...guardianCsv(rows.map((r) => ({ name: r.name, relation: r.relation, studentName: r.student.name, className: r.classLabel, phone: r.phone, email: r.email })))} />}
      />
      {error ? (
        <Card className="space-y-3 p-6">
          <Alert message={error} type="error" />
          <Button onClick={() => void load()}>Retry</Button>
        </Card>
      ) : (
        <>
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search guardian, student, phone…"
              aria-label="Search guardians"
              className="pl-10"
            />
          </div>
          {rows.length === 0 ? (
            <EmptyState
              title="No guardians found"
              description={q ? "No guardian matches your search." : "No guardian details are recorded on student records yet."}
            />
          ) : (
            <Card className="overflow-x-auto p-0">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
                    <th className="px-4 py-3">Guardian</th>
                    <th className="px-4 py-3">Relation</th>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Class</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">Email</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} className="border-b border-border/60 last:border-0">
                      <td className="px-4 py-3 font-medium text-on-surface">
                        {r.name || <span className="text-muted">Not recorded</span>}
                        {r.address && <span className="block text-xs font-normal text-muted">{r.address}</span>}
                      </td>
                      <td className="px-4 py-3 text-on-surface-v2">{r.relation}</td>
                      <td className="px-4 py-3">
                        <Link href={`/dashboard/students/${r.student.id}`} className="text-primary hover:underline">
                          {r.student.name}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-on-surface-v2">{r.classLabel || "—"}</td>
                      <td className="px-4 py-3">
                        {r.phone ? (
                          <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                            {r.phone}
                          </a>
                        ) : (
                          <span className="text-muted">Not recorded</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-on-surface-v2">{r.email || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
