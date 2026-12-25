"use client";

/**
 * Admin Settings — honest version.
 * School identity lives ONLY in Settings (settings/school); this page
 * reads it, never duplicates it. No feature toggles that control nothing,
 * no invented activity, no fake backup system: Backup is a real JSON
 * data export, restore points at the Firebase Console.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Trash2 } from "lucide-react";
import {
  deleteUserRecord, getAdminSettings, getPayslips, getSchoolSettings, listAnnouncements,
  listAssignments, listAttendance, listBooks, listClasses, listExamSessions,
  listExams, listFeeStructures, listHostelFees, listInvoices, listLoans,
  listMarks, listPayments, listRooms, listRouteAssignments, listRoutes,
  listStaff, listStudents, listSubjects, listTimetable, listUsers,
  listVehicles, saveAdminSettings, updateSchoolSettings, updateUserRole,
  getLegalSettings, saveLegalSettings,
} from "@/lib/data";
import {
  LEGAL, LEGAL_EDITABLE_FIELDS, legalPlaceholderFields, mergeLegalSettings,
  type LegalEditableField,
} from "@/lib/legal";
import { invalidateLegalCache } from "@/components/legal-page";
import type { Class, SchoolSettings, Subject, UserRecord, UserRole } from "@/lib/data";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { AdminNotifications } from "@/components/dashboard/admin-notifications";
import { DataRequestsAdmin } from "@/components/dashboard/privacy-requests";
import {
  Alert, Button, Card, Field, Input, Modal, PageHeader, Select, Skeleton,
  StatusPill, Tabs, Textarea, Toast,
} from "@/components/ui";
import { GRADE_BANDS, currentAcademicYear, todayLocal } from "@/lib/utils";

const TABS = ["General", "Users & Roles", "Academic", "Notifications", "Legal", "Security", "Backup"] as const;
type Tab = (typeof TABS)[number];
type GradeRow = { grade: string; range: string; gpa: string; description: string };

const defaultGrades = (): GradeRow[] =>
  GRADE_BANDS.map((b, i) => ({
    grade: b.grade,
    range: `${b.min}-${i === 0 ? 100 : GRADE_BANDS[i - 1].min - 1}`,
    gpa: String(b.gpa),
    description: "",
  }));

const LEGAL_FIELD_META: Record<LegalEditableField, {
  label: string; hint: string; placeholder: string; multiline?: boolean; type?: string;
}> = {
  schoolName: { label: "School name", hint: "Legal name of the school as it should appear on the legal pages.", placeholder: "e.g. Shree Example Secondary School" },
  schoolAddress: { label: "School address", hint: "Postal address shown in the contact block on every legal page.", placeholder: "e.g. Ward 5, Example Municipality, District, Nepal", multiline: true },
  privacyEmail: { label: "Privacy / grievance email", hint: "Where privacy and grievance messages should be sent.", placeholder: "e.g. privacy@school.edu.np", type: "email" },
  schoolPhone: { label: "School phone", hint: "Phone number shown on the legal pages.", placeholder: "e.g. +977-1-4XXXXXX", type: "tel" },
  dataContact: { label: "Data protection contact", hint: "Name and role of the person responsible for data protection.", placeholder: "e.g. Jane Sharma, Principal" },
  accessibilityEmail: { label: "Accessibility contact email", hint: "Where accessibility barrier reports should be sent. Can match the privacy email.", placeholder: "e.g. accessibility@school.edu.np", type: "email" },
  governingLaw: { label: "Governing law", hint: "Law and jurisdiction governing the Terms of Service.", placeholder: "e.g. the laws of Nepal" },
  rightsResponseTime: { label: "Data-rights response time", hint: "How quickly you aim to respond to data-rights and grievance requests.", placeholder: "e.g. 30 days" },
  refundTimeline: { label: "Refund timeline", hint: "How long approved fee refunds take to review and process.", placeholder: "e.g. 14 working days from approval", multiline: true },
  retentionSchedule: { label: "Record retention periods", hint: "How long each record type is kept (student, finance, staff, logs…).", placeholder: "e.g. Student academic records: permanently archived; fee records: 7 years; …", multiline: true },
  smsProvider: { label: "SMS provider", hint: "Company that delivers school SMS alerts, named in the Privacy Policy. Write \"None\" if SMS is not used.", placeholder: "e.g. Sparrow SMS" },
};

export default function AdminSettingsPage() {
  const scope = useTeacherScope();
  const [tab, setTab] = useState<Tab>("General");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [school, setSchool] = useState<SchoolSettings | null>(null);
  const [passMark, setPassMark] = useState("35");
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [grades, setGrades] = useState<GradeRow[]>(defaultGrades());
  const [q, setQ] = useState("");
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<UserRecord | null>(null);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [legalForm, setLegalForm] = useState<Record<LegalEditableField, string>>(
    () => Object.fromEntries(LEGAL_EDITABLE_FIELDS.map((f) => [f, ""])) as Record<LegalEditableField, string>,
  );
  const [legalLastUpdated, setLegalLastUpdated] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [s, stored, u, c, sub, legal] = await Promise.all([
        getSchoolSettings(), getAdminSettings(), listUsers(), listClasses(), listSubjects(),
        getLegalSettings().catch((): Partial<Record<LegalEditableField | "lastUpdated", string>> => ({})),
      ]);
      setLegalForm(Object.fromEntries(LEGAL_EDITABLE_FIELDS.map((f) => {
        const v = legal[f];
        return [f, typeof v === "string" && !/^\[.*\]$/.test(v.trim()) ? v : ""];
      })) as Record<LegalEditableField, string>);
      setLegalLastUpdated(typeof legal.lastUpdated === "string" ? legal.lastUpdated : "");
      setSchool(s);
      setPassMark(String(s.pass_mark ?? 35));
      const storedGrades = (stored.academic as { grades?: GradeRow[] } | undefined)?.grades;
      if (Array.isArray(storedGrades) && storedGrades.length) {
        setGrades(storedGrades.map((g) => ({ grade: g.grade ?? "", range: g.range ?? "", gpa: String(g.gpa ?? ""), description: g.description ?? "" })));
      }
      setUsers(u);
      setClasses(c);
      setSubjects(sub);
    } catch (e) {
      setError((e as Error).message || "Could not load admin settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    const match = t ? TABS.find((x) => x.toLowerCase() === t.toLowerCase()) : undefined;
    if (match) setTab(match);
  }, []);

  const filteredUsers = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? users.filter((u) => `${u.email} ${u.role}`.toLowerCase().includes(t)) : users;
  }, [users, q]);

  async function savePassMark() {
    const v = Number(passMark);
    if (!Number.isFinite(v) || v < 0 || v > 100) { setError("Pass mark must be between 0 and 100."); return; }
    setSaving(true);
    try {
      await updateSchoolSettings({ pass_mark: v });
      setSaved("Pass mark saved. Report cards now use it.");
      setError("");
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  }

  async function saveGrades() {
    setSaving(true);
    try {
      await saveAdminSettings("academic", {
        grades: grades.map((g) => ({ ...g, gpa: Number(g.gpa) || 0 })),
      });
      setSaved("Grade bands saved. Report cards use these bands.");
      setError("");
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  }

  const legalMissing = legalPlaceholderFields(mergeLegalSettings(legalForm));

  async function saveLegal() {
    const data = Object.fromEntries(
      LEGAL_EDITABLE_FIELDS.map((f) => [f, legalForm[f].trim()]),
    ) as Record<LegalEditableField, string>;
    for (const f of ["privacyEmail", "accessibilityEmail"] as const) {
      if (data[f] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data[f])) {
        setError(`${LEGAL_FIELD_META[f].label} does not look like a valid email address.`);
        return;
      }
    }
    setSaving(true);
    try {
      await saveLegalSettings(data);
      invalidateLegalCache();
      setLegalForm(data);
      setLegalLastUpdated(new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kathmandu", day: "numeric", month: "long", year: "numeric",
      }).format(new Date()));
      setSaved("Legal details saved. The public legal pages now show them.");
      setError("");
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  }

  async function onExport() {
    setExporting(true);
    setError("");
    try {
      // Fetch everything fresh at export time — page state (users/classes/
      // subjects/school) can be stale if records changed since load.
      const [students, staff, invoices, payments, marks, attendance, feeStructures,
        exams, examSessions, timetable, rooms, hostelFees, routes, routeAssignments,
        vehicles, freshUsers, freshClasses, freshSubjects, freshSchool,
        assignments, announcements, payslips, books, loans] =
        await Promise.all([
          listStudents(), listStaff(), listInvoices(), listPayments(), listMarks(),
          listAttendance(), listFeeStructures(), listExams(), listExamSessions(),
          listTimetable(), listRooms(), listHostelFees(), listRoutes(),
          listRouteAssignments(), listVehicles(), listUsers(), listClasses(),
          listSubjects(), getSchoolSettings(), listAssignments(),
          listAnnouncements({ isAdmin: true }), getPayslips(), listBooks(), listLoans(),
        ]);
      const payload = {
        exported_at: new Date().toISOString(),
        exported_on_nepal_date: todayLocal(),
        note: "JSON data export from Academix. Not a full Firestore backup; restore via Firebase Console managed export/import.",
        school_settings: freshSchool, users: freshUsers, classes: freshClasses,
        subjects: freshSubjects, students, staff,
        invoices, payments, marks, attendance, fee_structures: feeStructures,
        exams, exam_sessions: examSessions, timetable, assignments,
        announcements, payslips, books, loans,
        hostel_rooms: rooms, hostel_fees: hostelFees,
        routes, route_assignments: routeAssignments, vehicles,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `academix-export-${todayLocal()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setSaved("Data export downloaded.");
    } catch (e) {
      setError((e as Error).message || "Export failed.");
    } finally { setExporting(false); }
  }

  if (!scope.ready || loading) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading admin settings">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Admin Settings"
        description="Users, grading, security and data export. School identity is managed in Settings."
      />
      <Tabs<Tab>
        label="Admin settings sections"
        value={tab}
        onChange={(t) => {
          setTab(t);
          const url = new URL(window.location.href);
          url.searchParams.set("tab", t);
          window.history.replaceState(null, "", url);
        }}
        items={TABS.map((t) => ({ value: t, label: t }))}
        className="flex-wrap"
      />
      {error && (
        <div className="space-y-2">
          <Alert message={error} type="error" />
          <Button variant="ghost" onClick={() => void load()}>Retry</Button>
        </div>
      )}
      {saved && !error && <Toast message={saved} onClose={() => setSaved("")} />}

      {tab === "General" && school && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-bold tracking-tight text-on-surface">School identity (from Settings)</h2>
            <p className="text-sm text-muted">
              Settings is the single source of truth. This page only reads it, so the two
              can never disagree.
            </p>
            {school.logo_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={school.logo_url} alt="School logo" className="h-16 rounded-lg border border-border object-contain p-1" />
            )}
            <dl className="space-y-1.5 text-sm">
              <div className="flex gap-2"><dt className="w-36 shrink-0 text-muted">School</dt><dd className="font-medium">{school.school_name}</dd></div>
              <div className="flex gap-2"><dt className="w-36 shrink-0 text-muted">Address</dt><dd>{school.school_address || "Not set"}</dd></div>
              <div className="flex gap-2"><dt className="w-36 shrink-0 text-muted">Email</dt><dd>{school.school_email || "Not set"}</dd></div>
              <div className="flex gap-2"><dt className="w-36 shrink-0 text-muted">Phone</dt><dd>{school.school_phone || "Not set"}</dd></div>
              <div className="flex gap-2"><dt className="w-36 shrink-0 text-muted">Timezone</dt><dd>{school.timezone}</dd></div>
              <div className="flex gap-2"><dt className="w-36 shrink-0 text-muted">Currency</dt><dd>NPR (रु)</dd></div>
              <div className="flex gap-2"><dt className="w-36 shrink-0 text-muted">Academic year</dt><dd>{currentAcademicYear()} (derived from today&rsquo;s Nepal date)</dd></div>
            </dl>
            <Link href="/dashboard/settings" className="inline-flex min-h-11 items-center rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white">
              Edit in Settings
            </Link>
          </Card>
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-bold tracking-tight text-on-surface">Passing percentage</h2>
            <p className="text-sm text-muted">Used by report cards for PASS/FAIL. Stored in the same school settings.</p>
            <Field label="Pass mark %">
              <Input type="number" min="0" max="100" value={passMark} onChange={(e) => setPassMark(e.target.value)} />
            </Field>
            <Button onClick={() => void savePassMark()} disabled={saving} title={saving ? "Saving…" : undefined}>
              {saving ? "Saving…" : "Save pass mark"}
            </Button>
            <h2 className="pt-2 text-base font-semibold text-on-surface">Your admin account</h2>
            <p className="text-sm text-muted">{scope.email}</p>
            <Link href="/dashboard/my-account" className="text-sm font-medium text-primary hover:underline">Change password in My Account</Link>
          </Card>
        </div>
      )}

      {tab === "Users & Roles" && (
        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold tracking-tight text-on-surface">Provisioned users</h2>
              <p className="text-sm text-muted">
                A login only works with a provisioned record here. Creating the sign-in
                account itself is done in Firebase Authentication; link children in
                Settings → Portal access.
              </p>
            </div>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search users…" aria-label="Search users" className="max-w-xs" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
                  <th className="py-3 pr-4">Email</th><th className="py-3 pr-4">Role</th>
                  <th className="py-3 pr-4">Status</th><th className="py-3 pr-4">Linked students</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.length === 0 && (
                  <tr><td colSpan={5} className="py-8 text-center text-muted">No provisioned users match.</td></tr>
                )}
                {filteredUsers.map((u) => {
                  const linked = [...new Set([...(u.student_ids ?? []), ...(u.student_id ? [u.student_id] : [])])];
                  const known = ["Admin", "Teacher", "Student", "Parent"].includes(u.role);
                  return (
                    <tr key={u.id} className="border-b border-border/60">
                      <td className="py-3 pr-4 font-medium">{u.email || u.id}</td>
                      <td className="py-3 pr-4">
                        <Select
                          value={known ? u.role : ""}
                          aria-label={`Role for ${u.email}`}
                          className="!w-auto"
                          onChange={async (e) => {
                            try {
                              await updateUserRole(u.id, e.target.value as UserRole);
                              setUsers((list) => list.map((x) => (x.id === u.id ? { ...x, role: e.target.value as UserRole } : x)));
                              setSaved(`Role updated for ${u.email}.`);
                            } catch (err) { setError((err as Error).message); }
                          }}
                        >
                          {!known && <option value="">No role</option>}
                          {["Admin", "Teacher", "Student", "Parent"].map((r) => <option key={r} value={r}>{r}</option>)}
                        </Select>
                      </td>
                      <td className="py-3 pr-4">
                        {known
                          ? <StatusPill tone="success">Provisioned</StatusPill>
                          : <StatusPill tone="warning">No role — cannot sign in</StatusPill>}
                      </td>
                      <td className="py-3 pr-4">{linked.length ? `${linked.length} linked` : "—"}</td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          aria-label={`Delete user record ${u.email}`}
                          title={u.email === scope.email ? "You cannot delete your own record" : "Delete provisioned record"}
                          disabled={u.email === scope.email}
                          onClick={() => setConfirmDeleteUser(u)}
                          className="grid h-11 w-11 place-items-center rounded-md text-muted hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-rose-950"
                        >
                          <Trash2 className="h-5 w-5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "Academic" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-bold tracking-tight text-on-surface">Classes &amp; subjects</h2>
            <p className="text-sm text-muted">
              {classes.length} class{classes.length === 1 ? "" : "es"} · {subjects.length} subject{subjects.length === 1 ? "" : "s"}.
              Current academic year: {currentAcademicYear()}.
            </p>
            <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
              {classes.map((c) => <li key={c.id}>{c.name} {c.section}</li>)}
            </ul>
            <Link href="/dashboard/academics" className="inline-flex min-h-11 items-center rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white">
              Manage in Academics
            </Link>
          </Card>
          <Card className="space-y-3 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold tracking-tight text-on-surface">Grade bands</h2>
              <Button variant="ghost" onClick={() => setGrades((g) => [...g, { grade: "", range: "", gpa: "", description: "" }])}>
                Add grade
              </Button>
            </div>
            <p className="text-sm text-muted">Editable. Report cards apply these bands (range minimum decides the grade).</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead><tr className="text-left text-xs uppercase tracking-wide text-muted">
                  <th className="py-2 pr-2">Grade</th><th className="py-2 pr-2">Range</th>
                  <th className="py-2 pr-2">GPA</th><th className="py-2 pr-2">Description</th><th className="py-2" />
                </tr></thead>
                <tbody>
                  {grades.map((g, i) => (
                    <tr key={i}>
                      {(["grade", "range", "gpa", "description"] as const).map((field) => (
                        <td key={field} className="py-1 pr-2">
                          <Input
                            value={g[field]}
                            aria-label={`${field} for grade row ${i + 1}`}
                            onChange={(e) => setGrades((rows) => rows.map((r, j) => (j === i ? { ...r, [field]: e.target.value } : r)))}
                          />
                        </td>
                      ))}
                      <td className="py-1">
                        <button type="button" aria-label={`Remove grade row ${i + 1}`}
                          onClick={() => setGrades((rows) => rows.filter((_, j) => j !== i))}
                          className="grid h-11 w-11 place-items-center rounded-md text-muted hover:text-rose-700">
                          <Trash2 className="h-5 w-5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Button onClick={() => void saveGrades()} disabled={saving} title={saving ? "Saving…" : undefined}>
              {saving ? "Saving…" : "Save grade bands"}
            </Button>
          </Card>
        </div>
      )}

      {tab === "Notifications" && <AdminNotifications />}

      {tab === "Legal" && (
        <div className="space-y-4">
        <Card className="space-y-4 p-5">
          <div>
            <h2 className="text-base font-bold tracking-tight text-on-surface">Legal page details</h2>
            <p className="text-sm text-muted">
              These values appear immediately on the public legal pages (Privacy Policy,
              Terms, Children&rsquo;s Privacy, Cookie Policy, Fees &amp; Refunds,
              Accessibility, Contact). Fields left empty keep showing bracketed
              placeholders. Only admins can edit them. Have the pages reviewed by a
              qualified lawyer in Nepal before relying on them.
            </p>
            <p className="mt-1 text-sm text-muted">
              Version {LEGAL.version}
              {legalLastUpdated ? ` · Last updated ${legalLastUpdated}` : " · Not saved yet"}
            </p>
          </div>
          {legalMissing.length > 0 ? (
            <Alert
              type="warning"
              message={`${legalMissing.length} of ${LEGAL_EDITABLE_FIELDS.length} fields are still empty: ${legalMissing.map((f) => LEGAL_FIELD_META[f].label).join(", ")}.`}
            />
          ) : (
            <Alert type="success" message="All legal fields are filled in." />
          )}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {LEGAL_EDITABLE_FIELDS.map((f) => {
              const meta = LEGAL_FIELD_META[f];
              const empty = !legalForm[f].trim();
              return (
                <Field
                  key={f}
                  label={`${meta.label}${empty ? " — not filled yet" : ""}`}
                  hint={meta.hint}
                  className={meta.multiline ? "lg:col-span-2" : undefined}
                >
                  {meta.multiline ? (
                    <Textarea
                      rows={3}
                      value={legalForm[f]}
                      placeholder={meta.placeholder}
                      onChange={(e) => setLegalForm((v) => ({ ...v, [f]: e.target.value }))}
                    />
                  ) : (
                    <Input
                      type={meta.type ?? "text"}
                      value={legalForm[f]}
                      placeholder={meta.placeholder}
                      onChange={(e) => setLegalForm((v) => ({ ...v, [f]: e.target.value }))}
                    />
                  )}
                </Field>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void saveLegal()} disabled={saving} title={saving ? "Saving…" : undefined}>
              {saving ? "Saving…" : "Save legal details"}
            </Button>
            <Link href="/privacy-policy" target="_blank" className="text-sm font-medium text-primary hover:underline">
              View public legal pages
            </Link>
          </div>
        </Card>
        <Card className="p-5"><DataRequestsAdmin /></Card>
        </div>
      )}

      {tab === "Security" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-bold tracking-tight text-on-surface">Access control</h2>
            <p className="text-sm text-muted">Enforced by Firestore security rules, not by toggles here.</p>
            <ul className="list-disc space-y-2 pl-5 text-sm text-on-surface-v2">
              <li>Only provisioned users (a users record created by an admin) can access data; signing in alone grants nothing.</li>
              <li>Admins manage finance, payroll, settings and user provisioning.</li>
              <li>Teachers write marks/attendance only for assigned classes and subjects.</li>
              <li>Students and parents see only records linked to their student.</li>
              <li>Audit logs are append-only.</li>
            </ul>
          </Card>
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-bold tracking-tight text-on-surface">Authentication</h2>
            <p className="text-sm text-muted">Managed in Firebase Authentication.</p>
            <ul className="list-disc space-y-2 pl-5 text-sm text-on-surface-v2">
              <li>Passwords, sign-in providers and account disabling live in the Firebase Console.</li>
              <li>Enable MFA and a password policy there if your plan supports it.</li>
              <li>Disable public sign-up and remove demo accounts before going live.</li>
            </ul>
            <p className="text-xs text-muted">
              There are deliberately no security toggles here: a switch stored in Firestore
              cannot enforce anything.
            </p>
          </Card>
        </div>
      )}

      {tab === "Backup" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-bold tracking-tight text-on-surface">Export school data (JSON)</h2>
            <p className="text-sm text-muted">
              Downloads students, staff, classes, subjects, users, invoices, payments,
              marks, attendance, fee structures, exams and sessions, timetable,
              assignments, announcements, payslips, library, hostel and transport
              records you can read as admin. This is a data export, not a full
              Firestore backup.
            </p>
            <Button onClick={() => void onExport()} disabled={exporting} title={exporting ? "Preparing export…" : undefined}>
              <Download className="h-4 w-4" aria-hidden="true" />
              {exporting ? "Exporting…" : "Download JSON export"}
            </Button>
          </Card>
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-bold tracking-tight text-on-surface">Restore &amp; automatic backups</h2>
            <p className="text-sm text-muted">
              Restore and scheduled backups are not available in this app. Use the Firebase
              Console&rsquo;s managed Firestore export/import (and scheduled backups on
              supported plans) for real backup and restore. No automatic backup is running
              from this page.
            </p>
          </Card>
        </div>
      )}

      <Modal open={!!confirmDeleteUser} onClose={() => setConfirmDeleteUser(null)} title="Delete user record?">
        <p className="mb-6 text-sm text-on-surface-v2">
          This removes the provisioned record for {confirmDeleteUser?.email}; they will no
          longer be able to use the portal. The Firebase Authentication account itself must
          be disabled/deleted in the Firebase Console.
        </p>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={() => setConfirmDeleteUser(null)}>Cancel</Button>
          <Button
            variant="danger"
            onClick={async () => {
              if (!confirmDeleteUser) return;
              try {
                await deleteUserRecord(confirmDeleteUser.id);
                setUsers((list) => list.filter((x) => x.id !== confirmDeleteUser.id));
                setSaved(`User record deleted for ${confirmDeleteUser.email}.`);
                setConfirmDeleteUser(null);
              } catch (e) { setError((e as Error).message); }
            }}
          >
            Delete record
          </Button>
        </div>
      </Modal>
    </div>
  );
}
