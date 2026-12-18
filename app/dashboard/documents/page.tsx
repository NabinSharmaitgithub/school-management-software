"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  FileText,
  FolderOpen,
  IdCard,
  LogOut,
  ReceiptText,
  ScrollText,
  type LucideIcon,
} from "lucide-react";
import { listStudents, listClasses, getSchoolSettings } from "@/lib/data";
import type { Student, Class, SchoolSettings } from "@/lib/data";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  FormField,
  PageHeader,
  Select,
  Skeleton,
} from "@/components/ui";

const DOCUMENT_TYPES: {
  key: string;
  label: string;
  icon: LucideIcon;
  description: string;
  href: (sid: string) => string;
}[] = [
  {
    key: "id-card",
    label: "Student ID Card",
    icon: IdCard,
    description: "Official student identity card with photo and details.",
    href: (sid) => `/dashboard/id-cards?id=${sid}`,
  },
  {
    key: "report-card",
    label: "Report Card",
    icon: ScrollText,
    description: "Academic results summary with grades and GPA.",
    href: (sid) => `/dashboard/report-cards?id=${sid}`,
  },
  {
    key: "admit-card",
    label: "Admit Card",
    icon: FileText,
    description: "Examination hall ticket with schedule and venue.",
    href: (sid) => `/dashboard/documents/admit-card?id=${sid}`,
  },
  {
    key: "fee-slip",
    label: "Fee Slip",
    icon: ReceiptText,
    description: "Fee payment receipt and outstanding dues statement.",
    href: (sid) => `/dashboard/documents/fee-slip?id=${sid}`,
  },
  {
    key: "tc",
    label: "Transfer Certificate",
    icon: LogOut,
    description: "Official transfer certificate for leaving students.",
    href: (sid) => `/dashboard/documents/tc?id=${sid}`,
  },
  {
    key: "bonafide",
    label: "Bonafide Certificate",
    icon: ScrollText,
    description: "Proof that the student is currently enrolled.",
    href: (sid) => `/dashboard/documents/bonafide?id=${sid}`,
  },
  {
    key: "id-application",
    label: "ID Application Letter",
    icon: FileText,
    description: "Application letter requesting a student identity card.",
    href: (sid) => `/dashboard/documents/id-application?id=${sid}`,
  },
  {
    key: "character",
    label: "Character Certificate",
    icon: Award,
    description: "Character and conduct certificate.",
    href: (sid) => `/dashboard/documents/character?id=${sid}`,
  },
];

export default function DocumentsPage() {
  const scope = useTeacherScope();
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [selectedStudent, setSelectedStudent] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [s, c, set] = await Promise.all([
          listStudents(),
          listClasses(),
          getSchoolSettings(),
        ]);
        if (cancelled) return;
        setStudents(s);
        setClasses(c);
        setSettings(set);
        setError("");
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const student = students.find((s) => s.id === selectedStudent);
  const canGenerate = Boolean(student && !student.archived && settings);

  if (loading) {
    return (
      <div className="space-y-5" role="status" aria-label="Loading documents">
        <Skeleton className="h-9 w-80 max-w-full" />
        <Skeleton className="h-24 w-full" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-3">
        <Alert message={error} type="error" />
        <Button variant="ghost" onClick={() => { setLoading(true); setReloadKey((k) => k + 1); }}>Retry</Button>
      </div>
    );
  }

  if (students.length === 0) {
    return (
      <EmptyState
        icon={FolderOpen}
        title="No students"
        description="Add students first to generate documents."
      />
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Documents & Certificates"
        description="Generate official documents using real student and school records. The document prints on its own — the app chrome stays off the page."
      />

      <Card className="p-4 sm:p-5">
        <FormField label="Select student" required className="max-w-xl">
          <Select value={selectedStudent} onChange={(e) => setSelectedStudent(e.target.value)}>
            <option value="">Select a student…</option>
            {students
              .filter((s) => !s.archived)
              .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
              .map((s) => {
                const cls = classes.find((c) => c.id === s.class_id);
                return (
                  <option key={s.id} value={s.id}>
                    {s.name} (Roll {s.roll_number}{s.admission_number ? ` · Adm ${s.admission_number}` : ""})
                    {cls ? ` · ${cls.name} ${cls.section}` : ""}
                  </option>
                );
              })}
          </Select>
        </FormField>
      </Card>

      {student && (
        <p className="text-sm text-muted" role="status">
          Selected: <span className="font-semibold text-on-surface">{student.name}</span>
          {" · Roll "}{student.roll_number}
          {(() => { const c = classes.find((x) => x.id === student.class_id); return c ? ` · ${c.name} ${c.section}` : ""; })()}
        </p>
      )}

      {!student && (
        <EmptyState
          icon={FolderOpen}
          title="Pick a student to continue"
          description="Choose a student above and the available documents will appear here."
        />
      )}

      {student && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {DOCUMENT_TYPES.filter(
            // Fee slips are admin-only (fee/payment data; rules deny teachers).
            (doc) => doc.key !== "fee-slip" || scope.isAdmin
          ).map((doc) => {
            const Icon = doc.icon;
            const card = (
              <Card
                className={
                  canGenerate
                    ? "h-full p-5 transition-colors hover:border-primary/50 hover:bg-surface-muted/50"
                    : "h-full p-5 opacity-60"
                }
              >
                <span className="grid h-11 w-11 place-items-center rounded-md bg-primary-light text-teal-800 dark:text-teal-100">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 className="mt-3 font-semibold text-on-surface">{doc.label}</h2>
                <p className="mt-1 text-sm text-muted">{doc.description}</p>
                <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                  {canGenerate ? (
                    <>
                      Generate <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  ) : (
                    "Unavailable"
                  )}
                </span>
              </Card>
            );
            return canGenerate ? (
              <Link key={doc.key} href={doc.href(student.id)} className="block rounded-lg">
                {card}
              </Link>
            ) : (
              <div key={doc.key} aria-disabled="true">
                {card}
              </div>
            );
          })}
        </div>
      )}

      {!student && selectedStudent && (
        <Alert message="Selected student is archived or not found." type="error" />
      )}
    </div>
  );
}
