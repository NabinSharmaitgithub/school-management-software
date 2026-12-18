"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import {
  studentsInClass,
  attendanceFor,
  setClassAttendance,
} from "@/lib/data";
import { addDaysToDateString, todayLocal } from "@/lib/utils";
import { Field, Button, Card, Select, Skeleton, StatusPill, Alert } from "@/components/ui";

type Student = { id: string; name: string; roll_number: string };
type Status = "present" | "absent" | "late";

function today() {
  return todayLocal();
}

export function ClassAttendance({ classId }: { classId: string }) {
  const [students, setStudents] = useState<Student[]>([]);
  const [date, setDate] = useState(today());
  const [statuses, setStatuses] = useState<Record<string, Status | undefined>>({});
  const [original, setOriginal] = useState<Record<string, Status>>({});
  const [correctorEmail, setCorrectorEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const unsub = onAuthStateChanged(auth!, (user) => {
      setCorrectorEmail(user?.email ?? null);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!classId) return;
    setLoading(true);
    (async () => {
      try {
        const list: Student[] = await studentsInClass(classId);
        const existing: Record<string, Status> = classId && date ? await attendanceFor(classId, date) : {};
        setStudents(list);
        setOriginal(existing);
        // Unmarked stays unmarked — never silently Present.
        setStatuses({ ...existing });
        setSaved(false);
        setError("");
      } catch (e) {
        setError((e as Error).message || "Could not load attendance.");
      } finally {
        setLoading(false);
      }
    })();
  }, [classId, date]);

  const counts = { present: 0, absent: 0, late: 0, unmarked: 0 };
  students.forEach((s) => {
    const st = statuses[s.id];
    if (st) counts[st] += 1;
    else counts.unmarked += 1;
  });

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    if (!classId || saving) return; // double-submit guard
    setSaving(true);
    setError("");
    try {
      await setClassAttendance(
        classId,
        date,
        students.map((s) => ({ student_id: s.id, status: statuses[s.id] as Status })),
        correctorEmail ?? undefined,
        correctorEmail ? "Attendance marked/corrected by teacher" : undefined
      );
      setOriginal(Object.fromEntries(Object.entries(statuses).filter(([, v]) => v)) as Record<string, Status>);
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onMarkAll(status: Status) {
    setStatuses(Object.fromEntries(students.map((s) => [s.id, status])) as Record<string, Status>);
  }

  // A day with no saved records yet is saveable even when everyone is
  // present (the default) — otherwise an all-present day could never save.
  const hasChanges = students.some(
    (s) => !(s.id in original) || statuses[s.id] !== original[s.id]
  );

  return (
    <form className="space-y-6" onSubmit={onSave}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Date">
          <Select value={date} onChange={(e) => setDate(e.target.value)}>
            <option value={today()}>Today</option>
            {Array.from({ length: 6 }, (_, i) => {
              const iso = addDaysToDateString(today(), -(i + 1));
              return <option key={iso} value={iso}>{iso}</option>;
            })}
          </Select>
        </Field>
      </div>

      {students.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500 mr-1">Mark all:</span>
          {(["present", "late", "absent"] as Status[]).map((st) => (
            <button key={st} type="button" onClick={() => onMarkAll(st)} className="min-h-[44px] px-4 py-2 rounded-lg text-xs text-slate-600 hover:bg-teal hover:text-white transition-colors border border-slate-200 capitalize">
              {st}
            </button>
          ))}
        </div>
      )}

      {error && <Alert message={error} type="error" />}
      {counts.unmarked > 0 && students.length > 0 && (
        <Alert message={`${counts.unmarked} student(s) unmarked. Mark everyone present, late or absent before saving — unmarked is never counted as present.`} type="error" />
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="flex items-center justify-between px-4 py-3 rounded-lg bg-slate-50 border border-slate-200">
          <span className="text-xs text-slate-500">Present</span>
          <span className="text-lg font-semibold text-emerald-600">{counts.present}</span>
        </div>
        <div className="flex items-center justify-between px-4 py-3 rounded-lg bg-slate-50 border border-slate-200">
          <span className="text-xs text-slate-500">Late</span>
          <span className="text-lg font-semibold text-amber-600">{counts.late}</span>
        </div>
        <div className="flex items-center justify-between px-4 py-3 rounded-lg bg-slate-50 border border-slate-200">
          <span className="text-xs text-slate-500">Unmarked</span>
          <span className="text-lg font-semibold text-slate-500">{counts.unmarked}</span>
        </div>
        <div className="flex items-center justify-between px-4 py-3 rounded-lg bg-slate-50 border border-slate-200">
          <span className="text-xs text-slate-500">Absent</span>
          <span className="text-lg font-semibold text-rose-600">{counts.absent}</span>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2" role="status" aria-label="Loading students"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>
      ) : students.length === 0 ? (
        <p className="text-sm text-slate-500 py-8 text-center">No students in this class yet.</p>
      ) : (
        <div className="space-y-2 max-h-[50vh] overflow-y-auto">
          {students.map((s, idx) => (
            <StudentRow key={s.id} idx={idx} student={s} status={statuses[s.id]} original={original[s.id]} onStatus={(status) => { setSaved(false); setStatuses((prev) => ({ ...prev, [s.id]: status })); }} />
          ))}
        </div>
      )}

      {students.length > 0 && (
        <div className="flex justify-end">
          <Button type="submit" disabled={saving || loading || !hasChanges || counts.unmarked > 0}
            title={counts.unmarked > 0 ? `Mark the ${counts.unmarked} unmarked student(s) first` : !hasChanges ? "No changes to save" : saving ? "Saving…" : undefined}
            className={!hasChanges || counts.unmarked > 0 ? "opacity-50 cursor-not-allowed" : ""}>
            {saving ? <Icon name="progress_activity" className="h-5 w-5 animate-spin" /> : <Icon name="save" className="h-5 w-5" />}{saved ? " Saved" : " Save Attendance"}
          </Button>
        </div>
      )}
    </form>
  );
}

function StudentRow({ idx, student, status, original, onStatus }: { idx: number; student: Student; status?: Status; original?: Status; onStatus: (s: Status) => void }) {
  const changed = status !== original;
  return (
    <div className="flex items-center gap-3 p-3 rounded-lg bg-surface border border-slate-200">
      <span className="w-8 h-8 rounded-full bg-primary-light text-primary flex items-center justify-center text-xs font-semibold shrink-0">{idx + 1}</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-900 truncate">{student.name}</p>
        <p className="text-xs text-slate-500">{student.roll_number}{!status && <span className="ml-2 font-semibold text-amber-600">Unmarked</span>}</p>
      </div>
      <div className="flex gap-1">
        {(["present", "late", "absent"] as Status[]).map((st) => (
          <button key={st} type="button" onClick={() => onStatus(st)} className={`min-h-[44px] min-w-[64px] px-4 py-2 rounded-lg text-sm capitalize transition-all ${status === st ? st === "present" ? "bg-emerald-600 text-white font-semibold" : st === "late" ? "bg-slate-500 text-white font-semibold" : "bg-rose text-white font-semibold" : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"} ${changed ? "ring-1 ring-teal" : ""}`}>{st}</button>
        ))}
      </div>
    </div>
  );
}

function StatBox({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="flex items-center justify-between px-4 py-3 rounded-lg bg-surface border border-slate-200">
      <span className="text-xs text-slate-500">{label}</span>
      <span className={`text-lg font-semibold ${tone}`}>{value}</span>
    </div>
  );
}
