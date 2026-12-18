"use client";

/**
 * Student ID cards at true CR80 size (85.6 × 53.98 mm).
 * - Single card preview, or a whole-class sheet for batch printing
 *   (2 cards across on A4, exact size via .id-card in globals.css).
 * - School name/address/logo come from Settings — never hard-coded.
 * - No blood group: the student record has no such field, so we don't
 *   print an invented one. Emergency contact shows only when recorded.
 */
import { useEffect, useMemo, useState } from "react";
import { GraduationCap, Printer, SlidersHorizontal, User } from "lucide-react";
import { listClasses, listStudents, getSchoolSettings } from "@/lib/data";
import type { Class, SchoolSettings, Student } from "@/lib/data";
import {
  Alert,
  Button,
  Card,
  FormField,
  PageHeader,
  Select,
  Skeleton,
  StatusPill,
  Tabs,
  useHydrated,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import { todayLocal } from "@/lib/utils";

type Style = "Modern" | "Classic";
type Mode = "single" | "sheet";

export default function IdCardsPage() {
  const hydrated = useHydrated();
  const [classes, setClasses] = useState<Class[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [studentId, setStudentId] = useState("");
  const [sheetClassId, setSheetClassId] = useState("");
  const [mode, setMode] = useState<Mode>("single");
  const [style, setStyle] = useState<Style>("Modern");
  const [showEmergency, setShowEmergency] = useState(true);
  const [showValidity, setShowValidity] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [c, s, set] = await Promise.all([listClasses(), listStudents(), getSchoolSettings()]);
        setClasses(c);
        setStudents(s);
        setSettings(set);
        const qs = new URLSearchParams(window.location.search).get("id");
        const preselected = qs ? s.find((x) => x.id === qs) : undefined;
        setStudentId(preselected?.id ?? s[0]?.id ?? "");
        setSheetClassId(preselected?.class_id ?? c[0]?.id ?? "");
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, [reloadKey]);

  const student = students.find((s) => s.id === studentId);
  const sheetStudents = useMemo(
    () =>
      students
        .filter((s) => s.class_id === sheetClassId)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [students, sheetClassId]
  );

  const validUntil = useMemo(() => {
    // Nepal today + the validity period from Settings (default 12 months).
    const months = settings?.id_card_valid_months ?? 12;
    const [y, m, d] = todayLocal().split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + months, d));
    return dt.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  }, [settings]);

  const classLabel = (classId: string) => {
    const c = classes.find((x) => x.id === classId);
    return c ? `${c.name.replace("Grade ", "")} ${c.section}`.trim() : "";
  };

  if (loading) {
    return (
      <div className="space-y-5" role="status" aria-label="Loading ID cards">
        <Skeleton className="h-9 w-72" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Skeleton className="h-96" />
          <Skeleton className="h-96 lg:col-span-2" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="ID Card Generator"
        description="Student identity cards at credit-card size (85.6 × 53.98 mm), single or as a printable class sheet."
        actions={
          <Button onClick={() => window.print()} disabled={!hydrated || (mode === "single" ? !student : sheetStudents.length === 0)} title={mode === "single" && !student ? "Select a student first" : mode === "sheet" && sheetStudents.length === 0 ? "No students in this class" : undefined}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            {mode === "sheet" ? `Print sheet (${sheetStudents.length})` : "Print card"}
          </Button>
        }
      />

      {error && (
        <div className="space-y-2">
          <Alert message={error} type="error" />
          <Button variant="ghost" onClick={() => { setLoading(true); setReloadKey((k) => k + 1); }}>Retry</Button>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        {/* Configuration — never prints */}
        <Card className="no-print space-y-5 p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-on-surface">
            <SlidersHorizontal className="h-4 w-4 text-primary" aria-hidden="true" />
            Configuration
          </h2>

          <Tabs<Mode>
            label="Print mode"
            value={mode}
            onChange={setMode}
            items={[
              { value: "single", label: "Single card" },
              { value: "sheet", label: "Class sheet" },
            ]}
            className="w-full [&>button]:flex-1 [&>button]:justify-center"
          />

          {mode === "single" ? (
            <FormField label="Select student">
              <Select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({classLabel(s.class_id)})
                  </option>
                ))}
              </Select>
            </FormField>
          ) : (
            <FormField label="Select class" hint={`${sheetStudents.length} card${sheetStudents.length !== 1 ? "s" : ""} will print, two across per row.`}>
              <Select value={sheetClassId} onChange={(e) => setSheetClassId(e.target.value)}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.section}
                  </option>
                ))}
              </Select>
            </FormField>
          )}

          <div>
            <p className="mb-2 text-[13px] font-semibold text-on-surface-v2">Template style</p>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Template style">
              {(["Modern", "Classic"] as Style[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={style === s}
                  onClick={() => setStyle(s)}
                  className={cn(
                    "min-h-11 rounded-md border px-3 py-2 text-sm transition-colors",
                    style === s
                      ? "border-primary bg-primary-light/60 font-semibold text-teal-900 dark:text-teal-100"
                      : "border-border text-on-surface-v2 hover:bg-surface-muted"
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold text-on-surface-v2">
              Card elements
            </legend>
            <div className="space-y-1">
              {(
                [
                  ["Emergency contact (when recorded)", showEmergency, setShowEmergency],
                  ["Validity date", showValidity, setShowValidity],
                ] as const
              ).map(([label, val, set]) => (
                <label
                  key={label}
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-on-surface-v2"
                >
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-teal-700"
                    checked={val}
                    onChange={(e) => set(e.target.checked)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <p className="border-t border-border pt-3 text-xs text-muted">
            School name, address and logo come from Settings. Print at 100% scale
            (no “fit to page”) for exact CR80 size.
          </p>
        </Card>

        {/* Preview / print area */}
        <div className="lg:col-span-2">
          {mode === "single" ? (
            !student ? (
              <Card className="p-8 text-center text-sm text-muted">No student selected.</Card>
            ) : (
              <div className="mx-auto w-full max-w-md">
                <div className="no-print mb-3 flex items-center justify-between">
                  <p className="text-xs text-muted">Preview · {student.name}</p>
                  <StatusPill tone="neutral">85.6 × 53.98 mm</StatusPill>
                </div>
                <div className="flex justify-center">
                  <IdCard
                    student={student}
                    className={classLabel(student.class_id)}
                    settings={settings}
                    style={style}
                    showEmergency={showEmergency}
                    showValidity={showValidity}
                    validUntil={validUntil}
                  />
                </div>
              </div>
            )
          ) : sheetStudents.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted">
              No students in this class yet.
            </Card>
          ) : (
            <>
              <p className="no-print mb-3 text-xs text-muted">
                {sheetStudents.length} cards · {classLabel(sheetClassId)} · prints two across at
                exact CR80 size
              </p>
              <div className="id-card-sheet">
                {sheetStudents.map((s) => (
                  <IdCard
                    key={s.id}
                    student={s}
                    className={classLabel(s.class_id)}
                    settings={settings}
                    style={style}
                    showEmergency={showEmergency}
                    showValidity={showValidity}
                    validUntil={validUntil}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function IdCard({
  student,
  className,
  settings,
  style,
  showEmergency,
  showValidity,
  validUntil,
}: {
  student: Student;
  className: string;
  settings: SchoolSettings | null;
  style: Style;
  showEmergency: boolean;
  showValidity: boolean;
  validUntil: string;
}) {
  const modern = style === "Modern";
  const emergency =
    showEmergency && (student.guardian || student.phone)
      ? [student.guardian, student.phone].filter(Boolean).join(" · ")
      : null;

  return (
    <div
      className={cn(
        "id-card print-doc relative flex flex-col justify-between overflow-hidden rounded-[3.18mm] p-[4mm] shadow-lg",
        modern
          ? "bg-gradient-to-br from-teal-800 via-teal-700 to-teal-900 text-white"
          : "border border-slate-300 bg-white text-slate-900"
      )}
    >
      {modern && (
        <>
          <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-white/10" aria-hidden="true" />
          <div className="absolute -bottom-14 left-1/4 h-28 w-28 rounded-full bg-teal-300/20" aria-hidden="true" />
        </>
      )}

      <div className="relative z-10 flex items-start gap-3">
        {student.photo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={student.photo_url}
            alt=""
            className="h-14 w-14 shrink-0 rounded-full border-2 border-white/90 object-cover shadow-sm"
          />
        ) : (
          <span
            className={cn(
              "grid h-14 w-14 shrink-0 place-items-center rounded-full border-2 shadow-sm",
              modern ? "border-white/90 bg-white/90 text-teal-800" : "border-teal-700/30 bg-teal-50 text-teal-800"
            )}
          >
            <User className="h-7 w-7" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {settings?.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={settings.logo_url} alt="" className="h-6 max-w-[90px] object-contain" />
            ) : (
              <GraduationCap
                className={cn("h-5 w-5 shrink-0", modern ? "text-teal-100" : "text-teal-700")}
                aria-hidden="true"
              />
            )}
            <p className={cn("truncate text-[13px] font-bold tracking-wide", modern ? "text-white" : "text-teal-800")}>
              {settings?.school_name || "School"}
            </p>
          </div>
          {settings?.school_address && (
            <p className={cn("truncate text-[9px]", modern ? "text-teal-100/90" : "text-slate-500")}>
              {settings.school_address}
            </p>
          )}
          <p
            className={cn(
              "mt-0.5 text-[9px] font-semibold uppercase tracking-[0.14em]",
              modern ? "text-teal-100" : "text-teal-700"
            )}
          >
            Student Identity Card
          </p>
        </div>
        {className && (
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold",
              modern ? "bg-white text-teal-900" : "bg-teal-700 text-white"
            )}
          >
            {className}
          </span>
        )}
      </div>

      <div
        className={cn(
          "relative z-10 rounded-[2mm] px-3 py-2",
          modern ? "bg-white/95 text-slate-900" : "bg-slate-50"
        )}
      >
        <p className="truncate text-[15px] font-bold leading-tight">{student.name}</p>
        <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1">
          <CardField label="ID / Roll No" value={student.admission_number || student.roll_number || "—"} />
          {showValidity && <CardField label="Valid Until" value={validUntil} />}
          {emergency && (
            <div className="col-span-2">
              <CardField label="Emergency Contact" value={emergency} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function CardField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[8px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="truncate text-[10px] font-medium text-slate-800">{value}</p>
    </div>
  );
}
