"use client";

import { useEffect, useMemo, useState } from "react";
import { ExportCsvButton } from "@/components/export-csv-button";
import { studentCsv } from "@/lib/csv-export";
import Link from "next/link";
import {
  Archive,
  Eye,
  GraduationCap,
  Plus,
  RotateCcw,
  Search,
  Undo2,
  Users,
} from "lucide-react";
import {
  listStudents,
  listArchivedStudents,
  listGraduatedStudents,
  archiveStudent,
  restoreStudent,
  graduateStudent,
  restoreGraduate,
  classNames,
} from "@/lib/data";
import {
  Alert,
  Avatar,
  Button,
  DataTable,
  EmptyState,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  StatusPill,
  Tabs,
  buttonClasses,
} from "@/components/ui";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { cn } from "@/lib/cn";

type Tab = "active" | "graduated" | "archived";
type Mode = "archive" | "restore" | "passout" | "passout-restore" | null;

const ACTION_BTN =
  "grid h-11 w-11 place-items-center rounded-md border border-border bg-surface text-on-surface-v2 transition-colors";

export default function StudentsPage() {
  const scope = useTeacherScope();
  const [students, setStudents] = useState<Awaited<ReturnType<typeof listStudents>>>([]);
  const [archived, setArchived] = useState<Awaited<ReturnType<typeof listArchivedStudents>>>([]);
  const [graduated, setGraduated] = useState<Awaited<ReturnType<typeof listGraduatedStudents>>>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [tab, setTab] = useState<Tab>("active");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    try {
      const [s, a, g, c] = await Promise.all([
        listStudents(),
        listArchivedStudents(),
        listGraduatedStudents(),
        classNames(),
      ]);
      setStudents(s);
      setArchived(a);
      setGraduated(g);
      setNames(c);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const list = tab === "active" ? students : tab === "graduated" ? graduated : archived;

  const visible = useMemo(
    () => (scope.isAdmin ? list : list.filter((s) => scope.classIds.includes(s.class_id))),
    [list, scope]
  );

  const classOptions = useMemo(() => {
    const ids = [...new Set(visible.map((s) => s.class_id))];
    return ids
      .map((id) => ({ id, label: names[id] ?? id }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [visible, names]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return visible.filter((s) => {
      if (classFilter !== "all" && s.class_id !== classFilter) return false;
      if (!term) return true;
      return (
        s.name.toLowerCase().includes(term) ||
        s.roll_number.toLowerCase().includes(term) ||
        (s.admission_number ?? "").toLowerCase().includes(term) ||
        (s.guardian ?? "").toLowerCase().includes(term)
      );
    });
  }, [visible, q, classFilter]);

  async function onAction() {
    if (!activeId) return;
    setActing(true);
    try {
      if (mode === "archive") await archiveStudent(activeId);
      else if (mode === "restore") await restoreStudent(activeId);
      else if (mode === "passout") await graduateStudent(activeId);
      else if (mode === "passout-restore") await restoreGraduate(activeId);
      setActiveId(null);
      setMode(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setActing(false);
    }
  }

  const countLabel =
    tab === "active"
      ? `${filtered.length} active student${filtered.length !== 1 ? "s" : ""}`
      : tab === "graduated"
        ? `${filtered.length} passed-out record${filtered.length !== 1 ? "s" : ""}`
        : `${filtered.length} archived student${filtered.length !== 1 ? "s" : ""}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Students"
        description={loading ? "Manage and view enrolled students · Loading…" : `Manage and view enrolled students · ${countLabel}` }
        actions={
          <div className="flex flex-wrap gap-2">
            <ExportCsvButton filename="students.csv" {...studentCsv(filtered as unknown as Record<string, unknown>[], (s) => names[String(s.class_id)] ?? String(s.class_id ?? ""))} />
            {tab === "active" && scope.isAdmin && (
            <Link href="/dashboard/students/new" className={buttonClasses("primary")}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Student
            </Link>
            )}
          </div>
        }
      />

      {error && (
        <div className="space-y-2">
          <Alert message={error} type="error" />
          <Button variant="ghost" onClick={() => { setLoading(true); load(); }}>Retry</Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Tabs<Tab>
          label="Student lists"
          value={tab}
          onChange={(value) => {
            setTab(value);
            setClassFilter("all");
          }}
          items={[
            { value: "active", label: "Active", count: scope.isAdmin ? students.length : undefined },
            ...(scope.isAdmin
              ? [
                  { value: "graduated" as Tab, label: "Passed Out", count: graduated.length },
                  { value: "archived" as Tab, label: "Archived", count: archived.length },
                ]
              : []),
          ]}
        />
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, roll or admission no…"
            aria-label="Search students"
            className="min-h-11 w-full rounded-full border border-border bg-surface py-2.5 pl-10 pr-4 text-sm text-on-surface placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>
        <Select
          aria-label="Filter by class"
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="!w-auto min-w-[150px] rounded-full"
        >
          <option value="all">All classes</option>
          {classOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </Select>
      </div>

      {loading || !scope.ready ? (
        <div className="space-y-3" role="status" aria-label="Loading students">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : (
        <DataTable
          caption="Students"
          columns={[
            { key: "student", header: "Student" },
            { key: "class", header: "Class" },
            { key: "roll", header: "Roll No" },
            { key: "admission", header: "Admission No" },
            { key: "guardian", header: "Guardian" },
            { key: "status", header: "Status" },
            { key: "actions", header: "Actions", align: "right", hideLabelOnMobile: true },
          ]}
          rows={filtered.map((s) => ({
            key: s.id,
            cells: {
              student: (
                <Link
                  href={`/dashboard/students/${s.id}`}
                  className="group flex items-center gap-3 text-left"
                >
                  <Avatar name={s.name} src={s.photo_url} />
                  <span
                    className={cn(
                      "font-medium",
                      s.archived
                        ? "text-muted line-through"
                        : "text-on-surface group-hover:text-primary"
                    )}
                  >
                    {s.name}
                  </span>
                </Link>
              ),
              class: <StatusPill tone="info">{names[s.class_id] ?? s.class_id}</StatusPill>,
              roll: s.roll_number,
              admission: s.admission_number || "—",
              guardian: s.guardian || "—",
              status:
                tab === "active" ? (
                  <StatusPill tone="success" dot>
                    Active
                  </StatusPill>
                ) : tab === "graduated" ? (
                  <StatusPill tone="info" dot>
                    Passed out
                  </StatusPill>
                ) : (
                  <StatusPill tone="neutral" dot>
                    Archived
                  </StatusPill>
                ),
              actions: (
                <div className="flex items-center justify-end gap-1.5">
                  <Link
                    href={`/dashboard/students/${s.id}`}
                    aria-label={`View details for ${s.name}`}
                    title="View details"
                    className={cn(ACTION_BTN, "hover:bg-primary-light/60 hover:text-primary")}
                  >
                    <Eye className="h-5 w-5" aria-hidden="true" />
                  </Link>
                  {tab === "active" && scope.isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveId(s.id);
                          setMode("passout");
                        }}
                        aria-label={`Mark ${s.name} as passed out`}
                        title="Mark as passed out"
                        className={cn(
                          ACTION_BTN,
                          "hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-950 dark:hover:text-amber-200"
                        )}
                      >
                        <GraduationCap className="h-5 w-5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveId(s.id);
                          setMode("archive");
                        }}
                        aria-label={`Archive ${s.name}`}
                        title="Archive"
                        className={cn(
                          ACTION_BTN,
                          "hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950 dark:hover:text-rose-200"
                        )}
                      >
                        <Archive className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </>
                  )}
                  {tab === "graduated" && scope.isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveId(s.id);
                        setMode("passout-restore");
                      }}
                      aria-label={`Return ${s.name} to active`}
                      title="Return to active"
                      className={cn(
                        ACTION_BTN,
                        "hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950 dark:hover:text-emerald-200"
                      )}
                    >
                      <Undo2 className="h-5 w-5" aria-hidden="true" />
                    </button>
                  )}
                  {tab === "archived" && scope.isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveId(s.id);
                        setMode("restore");
                      }}
                      aria-label={`Restore ${s.name}`}
                      title="Restore"
                      className={cn(
                        ACTION_BTN,
                        "hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950 dark:hover:text-emerald-200"
                      )}
                    >
                      <RotateCcw className="h-5 w-5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ),
            },
          }))}
          empty={
            <EmptyState
              icon={Users}
              title={
                !scope.isAdmin && visible.length === 0
                  ? "No classes assigned to you yet"
                  : q || classFilter !== "all"
                    ? "No students match your filters"
                    : tab === "active"
                      ? "No students yet"
                      : tab === "graduated"
                        ? "No passed-out records yet"
                        : "No archived students"
              }
              description={
                !scope.isAdmin && visible.length === 0
                  ? "Ask an admin to assign you as class teacher."
                  : q || classFilter !== "all"
                    ? "Try a different search or class."
                    : tab === "active" && scope.isAdmin
                      ? "Add your first student to get started."
                      : undefined
              }
              action={
                tab === "active" && scope.isAdmin && !q && classFilter === "all" ? (
                  <Link href="/dashboard/students/new" className={buttonClasses("primary")}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add Student
                  </Link>
                ) : undefined
              }
            />
          }
        />
      )}

      <Modal
        open={!!activeId}
        onClose={() => {
          setActiveId(null);
          setMode(null);
        }}
        title={
          mode === "archive"
            ? "Archive student?"
            : mode === "passout"
              ? "Mark as passed out?"
              : mode === "passout-restore"
                ? "Return to active?"
                : "Restore student?"
        }
      >
        <p className="mb-6 text-sm text-on-surface-v2">
          {mode === "archive"
            ? "This will archive the student. Archived students are hidden from active lists but their records are preserved. This can be undone."
            : mode === "passout"
              ? "This will move the student to the Passed Out records with their full history preserved. You can return them to Active at any time."
              : mode === "passout-restore"
                ? "This will return the student to the active roster in their current class."
                : "This will restore the student to the active roster."}
        </p>
        <div className="flex justify-end gap-3">
          <Button
            variant="ghost"
            onClick={() => {
              setActiveId(null);
              setMode(null);
            }}
          >
            Cancel
          </Button>
          <Button variant={mode === "archive" ? "danger" : "primary"} loading={acting} onClick={onAction}>
            {mode === "archive"
              ? "Archive"
              : mode === "passout"
                ? "Mark Passed Out"
                : mode === "passout-restore"
                  ? "Return to Active"
                  : "Restore"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
