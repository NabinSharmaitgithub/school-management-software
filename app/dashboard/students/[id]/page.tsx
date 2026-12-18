"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  getStudent,
  classNames,
  updateStudent,
  archiveStudent,
  restoreStudent,
  listClasses,
  uploadStudentPhoto,
} from "@/lib/data";
import { Field, Button, Card, Input, Modal, PhotoUpload, Select, Skeleton, StatusPill, Alert } from "@/components/ui";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { StudentDocumentsFields, StudentDocumentsView } from "@/components/dashboard/student-documents";
import { emptyStudentDocumentForm, studentDocumentForm } from "@/lib/student-documents";

export default function StudentProfilePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const scope = useTeacherScope();
  const [loadState, setLoadState] = useState<"loading" | "ready" | "not_found" | "error">("loading");
  const [student, setStudent] = useState<Awaited<ReturnType<typeof getStudent>> | null>(null);
  const [classes, setClasses] = useState<Awaited<ReturnType<typeof listClasses>>>([]);
  const [className, setClassName] = useState("");
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [form, setForm] = useState({
    name: "",
    roll_number: "",
    admission_number: "",
    class_id: "",
    gender: "",
    email: "",
    phone: "",
    guardian: "",
    father_name: "",
    mother_name: "",
    dob: "",
    address: "",
    photo_url: "",
    ...emptyStudentDocumentForm(),
  });

  useEffect(() => {
    (async () => {
      try {
      const [s, c, names] = await Promise.all([getStudent(id!), listClasses(), classNames()]);
      if (!s) {
        setLoadState("not_found");
        setClasses(c);
        return;
      }
      if (s) {
        setStudent(s);
        setForm({
          name: s.name ?? "",
          roll_number: s.roll_number ?? "",
          admission_number: s.admission_number ?? "",
          class_id: s.class_id ?? "",
          gender: s.gender ?? "",
          email: s.email ?? "",
          phone: s.phone ?? "",
          guardian: s.guardian ?? "",
          father_name: s.father_name ?? "",
          mother_name: s.mother_name ?? "",
          dob: s.dob ?? "",
          address: s.address ?? "",
          photo_url: s.photo_url ?? "",
          ...studentDocumentForm(s as unknown as Record<string, unknown>),
        });
        setClassName(names[s.class_id] ?? s.class_id);
        setLoadState("ready");
      }
      setClasses(c);
      } catch (e) {
        setError((e as Error).message);
        setLoadState("error");
      }
    })();
  }, [id, reloadKey]);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      await updateStudent(id!, form);
      setStudent((s) => (s ? { ...s, ...form } : s));
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onArchive() {
    if (!student) return;
    try {
      if (student.archived) {
        await restoreStudent(id!);
      } else {
        await archiveStudent(id!);
      }
      setStudent((s) => (s ? { ...s, archived: !s.archived } : s));
      setConfirm(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!student) {
    if (loadState === "loading") {
      return (
        <div className="space-y-3" role="status" aria-label="Loading student">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      );
    }
    return (
      <Card className="p-8 text-center text-sm text-slate-500">
        <p>
          {loadState === "not_found"
            ? "Student not found. They may have been deleted, or the link is wrong."
            : `Could not load this student. ${error}`}
        </p>
        <div className="mt-4 flex justify-center gap-2">
          {loadState === "error" && <Button variant="ghost" onClick={() => { setLoadState("loading"); setReloadKey((k) => k + 1); }}>Retry</Button>}
          <Link href="/dashboard/students"><Button variant="ghost">Back to Students</Button></Link>
        </div>
      </Card>
    );
  }

  // Editing/archiving: admin, or the class teacher of this student's
  // class (mirrors firestore.rules). Other teachers get a read-only view.
  const canEdit =
    scope.ready &&
    (scope.isAdmin || scope.classIds.includes(student.class_id));

  return (
    <div className="max-w-3xl space-y-6">
      <header className="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/dashboard/students"
            className="text-xs text-teal-600 flex items-center gap-1 mb-1 hover:text-teal-700"
          >
            <Icon name="arrow_back" className="h-3.5 w-3.5" />
            Students
          </Link>
          <div className="flex items-center gap-3">
            {student.photo_url ? (
              <img src={student.photo_url} alt={student.name} className="h-12 w-12 rounded-full object-cover border border-slate-200 bg-slate-50 shrink-0" />
            ) : (
              <span className="h-12 w-12 rounded-full bg-teal-50 text-teal-700 flex items-center justify-center font-semibold text-sm shrink-0">
                {student.name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
              </span>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">{student.name}</h1>
                {student.archived && <StatusPill tone="neutral">Archived</StatusPill>}
              </div>
              <p className="text-sm text-slate-500">
                {student.roll_number} · {className}
              </p>
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          {!editing && canEdit && (
            <Button variant="ghost" onClick={() => setEditing(true)}>
              <Icon name="edit" className="h-5 w-5" />
              Edit
            </Button>
          )}
          {!student.archived && canEdit && (
            <Button variant="ghost" onClick={() => setConfirm(true)}>
              <Icon name="archive" className="h-5 w-5" />
            </Button>
          )}
          {student.archived && canEdit && (
            <Button variant="ghost" onClick={() => setConfirm(true)}>
              <Icon name="restore" className="h-5 w-5" />
            </Button>
          )}
        </div>
      </header>

      {error && <Alert message={error} type="error" />}

      {editing ? (
        <Card className="p-6">
          <form className="space-y-5" onSubmit={onSave}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Full name *">
                <Input
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                  required
                />
              </Field>
              <Field label="Roll number">
                <Input
                  value={form.roll_number}
                  onChange={(e) => set("roll_number", e.target.value)}
                />
              </Field>
              <Field label="Admission number">
                <Input
                  value={form.admission_number}
                  onChange={(e) => set("admission_number", e.target.value)}
                />
              </Field>
              <Field label="Class *">
                <Select
                  value={form.class_id}
                  onChange={(e) => set("class_id", e.target.value)}
                  required
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.section}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Gender">
                <Select value={form.gender} onChange={(e) => set("gender", e.target.value)}>
                  <option value="">Select…</option>
                  <option>Male</option>
                  <option>Female</option>
                  <option>Other</option>
                </Select>
              </Field>
              <Field label="Guardian / Parent">
                <Input value={form.guardian} onChange={(e) => set("guardian", e.target.value)} />
              </Field>
              <Field label="Date of Birth">
                <Input type="date" value={form.dob} onChange={(e) => set("dob", e.target.value)} />
              </Field>
              <Field label="Father's Name">
                <Input value={form.father_name} onChange={(e) => set("father_name", e.target.value)} />
              </Field>
              <Field label="Mother's Name">
                <Input value={form.mother_name} onChange={(e) => set("mother_name", e.target.value)} />
              </Field>
              <Field label="Phone">
                <Input value={form.phone} onChange={(e) => set("phone", e.target.value)} />
              </Field>
              <Field label="Email" className="sm:col-span-2">
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => set("email", e.target.value)}
                />
              </Field>
              <Field label="Address" className="sm:col-span-2">
                <Input value={form.address} onChange={(e) => set("address", e.target.value)} />
              </Field>
              <Field label="Photo" className="sm:col-span-2">
                <PhotoUpload
                  value={form.photo_url}
                  onFile={async (file) => {
                    const url = await uploadStudentPhoto(file);
                    set("photo_url", url);
                    return url;
                  }}
                  alt="Student photo"
                />
              </Field>
            </div>

            <StudentDocumentsFields form={form} set={set} />

            {error && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : "Save Changes"}
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <Card className="p-6">
            <h2 className="font-semibold mb-4 text-xs text-slate-500 uppercase tracking-wide">
              Personal
            </h2>
            <InfoRow label="Full name" value={student.name} />
            <InfoRow label="Roll number" value={student.roll_number} />
            <InfoRow label="Admission number" value={student.admission_number || "—"} />
            <InfoRow label="Class" value={className} />
            <InfoRow label="Gender" value={student.gender || "—"} />
            <InfoRow label="Date of Birth" value={student.dob || "—"} />
            <InfoRow label="Address" value={student.address || "—"} />
          </Card>
          <Card className="p-6">
            <h2 className="font-semibold mb-4 text-xs text-slate-500 uppercase tracking-wide">
              Contact
            </h2>
            <InfoRow label="Guardian" value={student.guardian || "—"} />
            <InfoRow label="Father's Name" value={student.father_name || "—"} />
            <InfoRow label="Mother's Name" value={student.mother_name || "—"} />
            <InfoRow label="Phone" value={student.phone || "—"} />
            <InfoRow label="Email" value={student.email || "—"} />
          </Card>
          <StudentDocumentsView student={student as unknown as Record<string, unknown>} />
        </div>
      )}

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title={student.archived ? "Restore student?" : "Archive student?"}
      >
        <p className="text-sm text-slate-700 mb-6">
          {student.archived
            ? `This will restore <strong>{student.name}</strong> to the active roster.`
            : `This will archive <strong>{student.name}</strong>. Archived students are hidden from active lists but their records are preserved.`}
        </p>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            Cancel
          </Button>
          <Button variant={student.archived ? "primary" : "danger"} onClick={onArchive}>
            {student.archived ? "Restore" : "Archive"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-slate-200 last:border-0">
      <span className="text-sm text-slate-500">{label}</span>
      <span className="text-sm font-medium text-slate-900 text-right">{value}</span>
    </div>
  );
}
