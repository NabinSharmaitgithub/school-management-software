// Split from data.ts to keep each module under the
// deployment upload size limit. Public import path is unchanged:
// importers should keep using "@/lib/data".
import { doc, setDoc, updateDoc, deleteDoc, getDocs, getDoc, query, orderBy, where, limit, serverTimestamp, deleteField, writeBatch, runTransaction, arrayUnion } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { dispatchNotification, notifySafely } from "@/lib/notification-client";
import type { DispatchSummary } from "@/lib/notification-client";
import { normalizeAcademicYear, num, todayLocal } from "@/lib/utils";
import type { LegalSettings } from "@/lib/legal";
import { assertStudentInClass, assertStudentsInClass, clean, col, isPermissionDenied, ownAssignments, getInvoice, getLateFee, hydrate, listStudents, listSubjects, occurrence, writeFeeAuditLog, writeAuditLog, deleteRecordFiles } from "./data-core";
import type { DataRequest, Announcement, Assignment, AttendanceEntry, Book, Broadcast, BulkMarkEntry, Exam, ExamSession, FeeInvoice, FeeStructure, HostelFee, HostelRoom, LeaveRequest, Loan, Mark, MarkRevision, Payslip, Route, RouteAssignment, SchoolSettings, Staff, StaffAttendance, Student, Subject, TeacherRoles, Thread, ThreadMessage, TimetableEntry, UserRecord, UserRole, Vehicle, VehicleService } from "./data-core";

export async function getInvoiceHydrated(id: string): Promise<FeeInvoice | null> {
  const [inv, lf] = await Promise.all([getInvoice(id), getLateFee()]);
  return inv ? hydrate(inv, todayLocal(), lf) : null;
}

/** Void an invoice: terminal, excluded from all totals, takes no payments. */
export async function voidInvoice(id: string, recordedBy?: string) {
  const ref = doc(db!, "fee_invoices", id);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("Invoice not found.");
  const inv = snap.data() as FeeInvoice;
  if (inv.status === "VOID") throw new Error("This invoice is already void.");
  if (num(inv.paid) > 0) throw new Error("This invoice has payments. Delete/reverse them before voiding.");
  await updateDoc(ref, { status: "VOID", late_fee: 0 });
  await writeFeeAuditLog({
    action: "adjustment", invoice_id: id, student_id: inv.student_id,
    amount: num(inv.payable), recorded_by: recordedBy ?? auth?.currentUser?.email ?? "",
    reason: "Invoice voided",
  }).catch(() => {});
}

/** --- User ↔ student linking (for the read-only My Fees portal) --- */

export async function getUserByEmail(email: string): Promise<UserRecord | null> {
  // Same resolution as the server (verifyCaller) and firestore.rules:
  // users/{uid}, then legacy email-keyed docs (exact case, then
  // lowercase). A record without a usable role does not shadow a later
  // record that has one; fields merge with the role-bearing record last.
  const uid = auth?.currentUser?.uid;
  const ids: string[] = [];
  if (uid && auth?.currentUser?.email?.toLowerCase() === email.toLowerCase()) ids.push(uid);
  ids.push(email);
  if (email.toLowerCase() !== email) ids.push(email.toLowerCase());
  let merged: UserRecord | null = null;
  for (const id of ids) {
    const snap = await getDoc(doc(col.users(), id)).catch(() => null);
    if (!snap?.exists()) continue;
    merged = { ...(merged ?? ({} as UserRecord)), ...(snap.data() as UserRecord), id };
    if (["Admin", "Teacher", "Student", "Parent"].includes(merged.role)) return merged;
  }
  return merged;
}

type RawUserRecord = UserRecord & { uid?: string; name?: string };

/** Identity keys a users doc can be reached by: its doc id, its email
 *  (exact + lowercase), and a uid field when present. Duplicate uid-keyed
 *  and legacy email-keyed copies of one person share at least one key. */
function userIdentityKeys(rec: RawUserRecord): string[] {
  const keys = [`id:${rec.id}`];
  const email = typeof rec.email === "string" ? rec.email.trim() : "";
  if (email) {
    keys.push(`id:${email}`, `id:${email.toLowerCase()}`, `email:${email.toLowerCase()}`);
  }
  if (rec.id.includes("@")) keys.push(`email:${rec.id.toLowerCase()}`);
  if (typeof rec.uid === "string" && rec.uid) keys.push(`id:${rec.uid}`);
  return keys;
}

/** Group duplicate uid/email copies of the same identity (union-find over
 *  shared identity keys). Each group is one person, however many docs. */
function groupUserRecords(records: RawUserRecord[]): RawUserRecord[][] {
  const parent = records.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const seen = new Map<string, number>();
  records.forEach((rec, i) => {
    for (const key of userIdentityKeys(rec)) {
      const other = seen.get(key);
      if (other === undefined) seen.set(key, i);
      else parent[find(i)] = find(other);
    }
  });
  const groups = new Map<number, RawUserRecord[]>();
  records.forEach((rec, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), rec]);
  });
  return [...groups.values()];
}

/** The copy that actually grants access, mirroring rules me(): a uid-keyed
 *  record with a usable role first, then an email-keyed one with a role. */
function effectiveUserRecord(group: RawUserRecord[]): RawUserRecord {
  const usable = (r: RawUserRecord) =>
    ["Admin", "Teacher", "Student", "Parent"].includes(r.role);
  return (
    group.find((r) => !r.id.includes("@") && usable(r)) ??
    group.find(usable) ??
    group.find((r) => !r.id.includes("@")) ??
    group[0]
  );
}

async function allUserRecords(): Promise<RawUserRecord[]> {
  const snap = await getDocs(col.users());
  return snap.docs.map((d) => ({ ...(d.data() as RawUserRecord), id: d.id }));
}

/** Every doc id belonging to the identity that `id` names (uid, exact
 *  email, and lowercase email copies), so delete/demote cannot leave a
 *  duplicate copy in force (X-1bcf6f86ea / X-816c4092b9). Admin-only in
 *  practice: rules allow listing users only for admins. */
async function userRecordCopyIds(id: string): Promise<string[]> {
  const records = await allUserRecords();
  const group = groupUserRecords(records).find((g) =>
    g.some((r) => r.id === id || r.uid === id ||
      (id.includes("@") && r.email?.toLowerCase() === id.toLowerCase()))
  );
  const ids = new Set<string>(group?.map((r) => r.id) ?? []);
  ids.add(id);
  if (id.includes("@")) ids.add(id.toLowerCase());
  for (const rec of group ?? []) {
    if (rec.email) {
      ids.add(rec.email);
      ids.add(rec.email.toLowerCase());
    }
    if (rec.uid) ids.add(rec.uid);
  }
  return [...ids];
}

export async function listUsers(): Promise<UserRecord[]> {
  // One row per identity: duplicate uid/email copies are grouped and the
  // effective (access-granting) copy is shown, so an admin cannot delete
  // or demote one copy while another silently keeps the old role.
  const records = await allUserRecords();
  return groupUserRecords(records).map((group) => effectiveUserRecord(group));
}

export async function setUserStudent(email: string, studentId: string) {
  await updateDoc(doc(col.users(), email), { student_id: studentId });
}

/** Set all linked children for a portal login (multi-child). Empty = unlink. */
export async function setUserStudents(id: string, studentIds: string[]) {
  const ids = [...new Set(studentIds.filter(Boolean))].slice(0, 20);
  await updateDoc(doc(col.users(), id), {
    student_ids: ids,
    student_id: ids[0] ?? deleteField(),
  });
}

export async function updateUserRole(id: string, role: UserRole) {
  // Update EVERY copy (uid + exact/lowercase email) atomically: demoting
  // one copy while another keeps Admin was the X-816c4092b9 bypass.
  // Copies that do not exist are skipped; if none exist, throw as the
  // old single-doc updateDoc did.
  const copyIds = await userRecordCopyIds(id);
  const snaps = await Promise.all(
    copyIds.map((copyId) => getDoc(doc(col.users(), copyId)))
  );
  const existing = copyIds.filter((_, i) => snaps[i].exists());
  if (!existing.length) throw new Error("User record not found.");
  const batch = writeBatch(db!);
  for (const copyId of existing) batch.update(doc(col.users(), copyId), { role });
  await batch.commit();
  await writeAuditLog("user_role_changed", id, `New role: ${role}`);
}

/** Delete the provisioned profile record — ALL copies (uid + exact/
 *  lowercase email) atomically, so no duplicate resurrects access
 *  (X-1bcf6f86ea). Custom claims no longer grant access (rules + server
 *  ignore them), so no claim-clearing step is needed. The Firebase Auth
 *  account itself must still be disabled/deleted in the Firebase Console
 *  to stop sign-in entirely. */
export async function deleteUserRecord(id: string) {
  const copyIds = await userRecordCopyIds(id);
  const batch = writeBatch(db!);
  for (const copyId of copyIds) batch.delete(doc(col.users(), copyId));
  await batch.commit();
  await writeAuditLog("user_record_deleted", id);
}

/** Resolve student names to a map of id → name for displays. */
export async function studentNames(): Promise<Record<string, string>> {
  const students = await listStudents();
  return Object.fromEntries(students.map((s) => [s.id, s.name]));
}

/**
 * All marks (admin), or — when `pairs` is given — only marks for those
 * assigned class/subject pairs, queried per pair so a teacher's browser
 * never downloads other classes'/subjects' marks (F-e9674f4d4d). An empty
 * pairs array means no assigned scope and returns []. Legacy marks with
 * no class_id are not returned by a scoped query (admins still see them
 * in the full list and can backfill class_id by editing).
 */
export async function listMarks(
  pairs?: { class_id: string; subject_id: string }[]
): Promise<Mark[]> {
  if (!pairs) {
    try {
      const snap = await getDocs(query(col.marks(), orderBy("student_id")));
      return snap.docs.map((d) => ({ ...(d.data() as Mark), id: d.id }));
    } catch (e) {
      if (!isPermissionDenied(e)) throw e;
      const mine = await ownAssignments();
      const scoped = mine.flatMap((a) =>
        a.subject_id ? [{ class_id: a.class_id, subject_id: a.subject_id }] : []
      );
      // Class teachers may read all subjects in their class: expand via subjects.
      const ctClasses = [...new Set(mine.filter((a) => a.type === "class_teacher").map((a) => a.class_id))];
      if (ctClasses.length) {
        const subjects = await listSubjects().catch(() => []);
        for (const c of ctClasses) for (const sub of subjects) scoped.push({ class_id: c, subject_id: sub.id });
      }
      return listMarks(scoped);
    }
  }
  const unique = [...new Map(pairs.map((p) => [`${p.class_id}|${p.subject_id}`, p])).values()];
  const snaps = await Promise.all(
    unique.map((p) =>
      getDocs(
        query(col.marks(), where("class_id", "==", p.class_id), where("subject_id", "==", p.subject_id))
      )
    )
  );
  const byId = new Map<string, Mark>();
  for (const snap of snaps) {
    for (const d of snap.docs) byId.set(d.id, { ...(d.data() as Mark), id: d.id });
  }
  return [...byId.values()].sort((a, b) => a.student_id.localeCompare(b.student_id));
}

/** Marks for a set of students only (chunked `in` queries) — no download-all. */
export async function listMarksForStudents(studentIds: string[]): Promise<Mark[]> {
  const out: Mark[] = [];
  for (let i = 0; i < studentIds.length; i += 30) {
    const chunk = studentIds.slice(i, i + 30);
    if (!chunk.length) continue;
    const snap = await getDocs(query(col.marks(), where("student_id", "in", chunk)));
    out.push(...snap.docs.map((d) => ({ ...(d.data() as Mark), id: d.id })));
  }
  return out;
}

/** Existing marks for one subject + exam term (bulk-entry preload). */
export async function listMarksForSubjectTerm(subjectId: string, examTerm: string): Promise<Mark[]> {
  const snap = await getDocs(
    query(col.marks(), where("subject_id", "==", subjectId), where("exam_term", "==", examTerm))
  );
  return snap.docs.map((d) => ({ ...(d.data() as Mark), id: d.id }));
}

export async function addMark(data: Omit<Mark, "id">) {
  const max = num(data.max_marks);
  if (max <= 0) throw new Error("Max marks must be greater than zero.");
  if (!Number.isFinite(data.marks_obtained) || data.marks_obtained < 0 || data.marks_obtained > max) {
    throw new Error(`Marks obtained must be between 0 and ${max}.`);
  }
  if (data.has_practical) {
    const maxP = num(data.max_practical_marks);
    if (maxP <= 0 || !Number.isFinite(data.practical_marks) || (data.practical_marks ?? -1) < 0 || (data.practical_marks ?? 0) > maxP) {
      throw new Error(`Practical marks must be between 0 and ${maxP}.`);
    }
  }
  // The student must actually be enrolled in the class the mark is
  // recorded under (F-7ed380b638) — never trust the supplied pairing.
  if (!data.class_id) throw new Error("Class is required to record marks.");
  await assertStudentInClass(data.student_id, data.class_id, { requireActive: true });
  const year = normalizeAcademicYear(data.academic_year) ?? data.academic_year;
  if (year) {
    // Same deterministic id as bulk entry, so single + bulk edits converge
    // on one doc instead of creating duplicates.
    const ref = doc(
      col.marks(),
      `${data.student_id}_${data.subject_id}_${data.exam_term}_${year}`.replace(/[^A-Za-z0-9._-]/g, "_")
    );
    const existing = await getDoc(ref);
    if (existing.exists() && (existing.data() as Mark).published) {
      throw new Error("This mark is published; unpublish it before editing.");
    }
    await setDoc(ref, clean({ ...data, academic_year: year }), { merge: true });
    return ref.id;
  }
  const ref = doc(col.marks());
  await setDoc(ref, clean(data));
  return ref.id;
}

/**
 * Upsert marks for a whole roster. Deterministic doc id per
 * student+subject+term+year. Published marks are NOT overwritten unless the
 * entry sets allow_overwrite_published. Returns counts so the UI can report
 * skipped published rows. Blank rows must be filtered by the caller —
 * a "marked" entry without marks_obtained is rejected, never stored as 0.
 */
export async function bulkSetMarks(
  entries: BulkMarkEntry[]
): Promise<{ saved: number; skippedPublished: number }> {
  for (const e of entries) {
    if (e.status === "marked") {
      if (e.marks_obtained === undefined || !Number.isFinite(e.marks_obtained)) {
        throw new Error("A marked entry is missing its marks (blank is not zero).");
      }
      if (e.marks_obtained < 0 || e.marks_obtained > e.max_marks) {
        throw new Error(`Marks must be between 0 and ${e.max_marks}.`);
      }
      if (e.has_practical && e.practical_marks !== undefined &&
          (e.practical_marks < 0 || e.practical_marks > num(e.max_practical_marks))) {
        throw new Error(`Practical marks must be between 0 and ${e.max_practical_marks}.`);
      }
    }
  }
  // Every entry's student must be enrolled in its class_id before the
  // batch is built (F-7ed380b638); one foreign student rejects the save.
  await assertStudentsInClass(entries, { requireActive: true });
  const ids = entries.map((e) =>
    `${e.student_id}_${e.subject_id}_${e.exam_term}_${normalizeAcademicYear(e.academic_year) ?? e.academic_year}`
      .replace(/[^A-Za-z0-9._-]/g, "_")
  );
  const existing = await Promise.all(ids.map((id) => getDoc(doc(col.marks(), id))));
  const batch = writeBatch(db!);
  let saved = 0;
  let skippedPublished = 0;
  entries.forEach((e, i) => {
    const prev = existing[i].exists() ? (existing[i].data() as Mark) : null;
    if (prev?.published && !e.allow_overwrite_published) {
      skippedPublished++;
      return;
    }
    const { allow_overwrite_published: _allow, ...rest } = e;
    const payload: Record<string, unknown> = {
      ...rest,
      academic_year: normalizeAcademicYear(e.academic_year) ?? e.academic_year,
    };
    if (e.status !== "marked") {
      // Absent/exempt carry no score; clear any previous score on overwrite.
      payload.marks_obtained = deleteField();
      payload.practical_marks = deleteField();
      payload.percentage = deleteField();
      payload.grade = deleteField();
    }
    // merge: preserve published/published_at and any fields we don't own.
    batch.set(doc(col.marks(), ids[i]), clean(payload), { merge: true });
    saved++;
  });
  if (saved) await batch.commit();
  return { saved, skippedPublished };
}

export async function deleteMark(id: string) {
  await deleteDoc(doc(db!, "marks", id));
}

/** Publish or unpublish a set of marks for a subject/term/class. Records a revision entry. */
export async function publishMarks(
  markIds: string[],
  published: boolean,
  changedBy: string,
  reason?: string
) {
  const batch = writeBatch(db!);
  const publishedStudents = new Set<string>();
  let publishedTerm = "";
  for (const id of markIds) {
    const ref = doc(db!, "marks", id);
    const snap = await getDoc(ref);
    if (!snap.exists()) continue;
    const cur = snap.data() as Mark;
    if (published && !cur.published) {
      publishedStudents.add(cur.student_id);
      publishedTerm = cur.exam_term;
    }
    batch.update(ref, { published, published_at: published ? new Date().toISOString() : deleteField() });
    // Revision history
    const revRef = doc(col.mark_revisions());
    batch.set(revRef, clean({
      mark_id: id,
      student_id: cur.student_id,
      subject_id: cur.subject_id,
      class_id: cur.class_id,
      exam_term: cur.exam_term,
      previous_marks_obtained: cur.marks_obtained,
      new_marks_obtained: cur.marks_obtained,
      previous_max_marks: cur.max_marks,
      new_max_marks: cur.max_marks,
      changed_by: changedBy,
      changed_at: new Date().toISOString(),
      reason: reason || (published ? "Marks published" : "Marks unpublished"),
    }));
  }
  await batch.commit();
  if (published && publishedStudents.size && publishedTerm) {
    // Awaited so the UI can report the real notification outcome instead
    // of claiming guardians were notified. A dispatch failure does not
    // unpublish the marks; it is returned for honest display.
    try {
      const summary = await dispatchNotification({
        kind: "results_published",
        student_ids: [...publishedStudents],
        exam_term: publishedTerm,
        occurrence: occurrence(),
      });
      return { notified: publishedStudents.size, summary, notifyError: "" };
    } catch (e) {
      return {
        notified: publishedStudents.size,
        summary: null as DispatchSummary | null,
        notifyError: (e as Error).message,
      };
    }
  }
  return { notified: 0, summary: null as DispatchSummary | null, notifyError: "" };
}

/** Update a single mark with revision history. */
export async function updateMarkWithRevision(
  id: string,
  data: Partial<Mark>,
  changedBy: string,
  reason?: string
) {
  const snap = await getDoc(doc(db!, "marks", id));
  if (!snap.exists()) throw new Error("Mark not found.");
  const cur = snap.data() as Mark;
  const max = num(data.max_marks ?? cur.max_marks);
  const obtained = data.marks_obtained ?? cur.marks_obtained;
  if (obtained !== undefined && (obtained < 0 || obtained > max)) {
    throw new Error(`Marks obtained must be between 0 and ${max}.`);
  }
  // Resulting student/class pairing must be a real enrolment
  // (F-7ed380b638). Archived/graduated students may still be corrected,
  // so no active-roster requirement here.
  const studentId = data.student_id ?? cur.student_id;
  const classId = data.class_id ?? cur.class_id;
  if (!classId) throw new Error("Class is required to record marks.");
  await assertStudentInClass(studentId, classId);
  const batch = writeBatch(db!);
  batch.update(doc(db!, "marks", id), clean(data));
  const revRef = doc(col.mark_revisions());
  batch.set(revRef, clean({
    mark_id: id,
    student_id: cur.student_id,
    subject_id: cur.subject_id,
    class_id: cur.class_id,
    exam_term: cur.exam_term,
    previous_marks_obtained: cur.marks_obtained,
    new_marks_obtained: data.marks_obtained,
    previous_max_marks: cur.max_marks,
    new_max_marks: data.max_marks,
    changed_by: changedBy,
    changed_at: new Date().toISOString(),
    reason: reason ?? "",
  }));
  await batch.commit();
}

export async function listMarkRevisions(): Promise<MarkRevision[]> {
  const q = query(col.mark_revisions(), orderBy("changed_at", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as MarkRevision), id: d.id }));
}

/** Resolve subject names to a map of id → name. */
export async function subjectNames(): Promise<Record<string, string>> {
  const subjects = await listSubjects();
  return Object.fromEntries(subjects.map((s) => [s.id, s.name]));
}

// Salary fields live in staff_payroll/{staffId} (admin / own-teacher read),
// never on the staff-readable staff doc — Firestore rules cannot redact
// fields, so co-locating them leaked every salary to every teacher.
const PAYROLL_FIELDS = ["basic_salary", "allowances", "deductions"] as const;

function splitPayroll<T extends Partial<Staff>>(data: T) {
  const rest: Record<string, unknown> = { ...(data as Record<string, unknown>) };
  const payroll: Record<string, unknown> = {};
  for (const f of PAYROLL_FIELDS) {
    if (rest[f] !== undefined) payroll[f] = rest[f];
    delete rest[f];
  }
  return { rest, payroll };
}

export async function listStaff(): Promise<Staff[]> {
  const q = query(col.staff(), orderBy("name"));
  const snap = await getDocs(q);
  const staff = snap.docs.map((d) => ({ ...(d.data() as Staff), id: d.id }));
  // Merge payroll when readable (admin). Teachers are denied the list by
  // rules and simply see staff without salary fields.
  try {
    const pay = await getDocs(col.staff_payroll());
    const byId = new Map(pay.docs.map((d) => [d.id, d.data()]));
    for (const s of staff) {
      const p = byId.get(s.id);
      if (p) Object.assign(s, splitPayroll(p as Partial<Staff>).payroll);
    }
  } catch { /* not admin: no salary fields, by design */ }
  return staff;
}

/** Staff attendance for a given staff member in a given month ("YYYY-MM"). */
export async function staffAttendanceFor(
  staffId: string,
  month: string
): Promise<StaffAttendance[]> {
  const q = query(col.staff_attendance(), where("staff_id", "==", staffId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ ...(d.data() as StaffAttendance), id: d.id }))
    .filter((a) => a.date.startsWith(month))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** All staff attendance for one date, keyed by staff_id. */
export async function staffAttendanceOn(date: string): Promise<Record<string, StaffAttendance["status"]>> {
  const snap = await getDocs(query(col.staff_attendance(), where("date", "==", date)));
  return Object.fromEntries(snap.docs.map((d) => [(d.data() as StaffAttendance).staff_id, (d.data() as StaffAttendance).status]));
}

/** Upsert staff attendance for a date (deterministic ids, batch). */
export async function setStaffAttendance(date: string, entries: { staff_id: string; status: StaffAttendance["status"] }[]) {
  const batch = writeBatch(db!);
  for (const e of entries) {
    const id = `${e.staff_id}_${date}`.replace(/[^A-Za-z0-9._-]/g, "_");
    batch.set(doc(col.staff_attendance(), id), { staff_id: e.staff_id, date, status: e.status });
  }
  await batch.commit();
}

export async function getStaff(id: string): Promise<Staff | null> {
  const snap = await getDoc(doc(db!, "staff", id));
  if (!snap.exists()) return null;
  const staff = { ...(snap.data() as Staff), id: snap.id } as Staff;
  try {
    const pay = await getDoc(doc(db!, "staff_payroll", id));
    if (pay.exists()) Object.assign(staff, splitPayroll(pay.data() as Partial<Staff>).payroll);
  } catch { /* salary not readable for this caller */ }
  return staff;
}

/** Staff profile for a login email (scoped query), or null. */
export async function staffByEmail(email: string): Promise<Staff | null> {
  for (const candidate of [email, email.toLowerCase()]) {
    const snap = await getDocs(query(col.staff(), where("email", "==", candidate)));
    const d = snap.docs[0];
    if (d) return { ...(d.data() as Staff), id: d.id } as Staff;
    if (candidate === email.toLowerCase()) break;
  }
  return null;
}

export async function addStaff(data: Omit<Staff, "id">) {
  const ref = doc(col.staff());
  const { rest, payroll } = splitPayroll(data);
  const batch = writeBatch(db!);
  batch.set(ref, clean({ ...rest, createdAt: serverTimestamp() }));
  if (Object.keys(payroll).length) {
    batch.set(doc(db!, "staff_payroll", ref.id), clean({ staff_id: ref.id, ...payroll }));
  }
  await batch.commit();
  return ref.id;
}

export async function updateStaff(id: string, data: Partial<Staff>) {
  const { rest, payroll } = splitPayroll(data);
  const batch = writeBatch(db!);
  // Also delete any legacy salary fields still on the staff doc (migration
  // on touch); rules reject writes that would leave them there.
  batch.update(doc(db!, "staff", id), {
    ...clean(rest),
    basic_salary: deleteField(),
    allowances: deleteField(),
    deductions: deleteField(),
  });
  if (Object.keys(payroll).length) {
    batch.set(doc(db!, "staff_payroll", id), clean({ staff_id: id, ...payroll }), { merge: true });
  }
  await batch.commit();
}

export async function deleteStaff(id: string) {
  const snap = await getDoc(doc(db!, "staff", id));
  if (snap.exists()) await deleteRecordFiles(snap.data() as Record<string, unknown>);
  const batch = writeBatch(db!);
  batch.delete(doc(db!, "staff", id));
  batch.delete(doc(db!, "staff_payroll", id));
  await batch.commit();
  await writeAuditLog("staff_deleted", id);
}

/** Resolve staff names to a map of id → name. */
export async function staffNames(): Promise<Record<string, string>> {
  const staff = await listStaff();
  return Object.fromEntries(staff.map((s) => [s.id, s.name]));
}

/** All leave requests (admin) or one staff member's (teacher — rules only
 *  allow a teacher to list their own, so the query must be scoped). */
export async function listLeaves(staffId?: string): Promise<LeaveRequest[]> {
  const q = staffId
    ? query(col.leaves(), where("staff_id", "==", staffId))
    : query(col.leaves(), orderBy("start_date", "desc"));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ ...(d.data() as LeaveRequest), id: d.id }))
    .sort((a, b) => b.start_date.localeCompare(a.start_date));
}

export async function addLeave(data: Omit<LeaveRequest, "id">) {
  const ref = doc(col.leaves());
  await setDoc(ref, clean({ ...data, createdAt: serverTimestamp() }));
  return ref.id;
}

export async function updateLeave(id: string, data: Partial<LeaveRequest>) {
  const before = data.status
    ? await getDoc(doc(db!, "leave_requests", id)).catch(() => null)
    : null;
  await updateDoc(doc(db!, "leave_requests", id), clean(data));
  if (data.status === "approved" || data.status === "rejected") {
    const leave = before?.exists() ? (before.data() as LeaveRequest) : null;
    if (leave?.staff_id) {
      const staffSnap = await getDoc(doc(db!, "staff", leave.staff_id)).catch(() => null);
      const staff = staffSnap?.exists() ? (staffSnap.data() as Staff) : null;
      const today = todayLocal();
      if (data.status === "approved" && leave.end_date >= today && staff?.status === "active") {
        await updateDoc(doc(db!, "staff", leave.staff_id), { status: "on_leave" }).catch(() => {});
      } else if (data.status === "rejected" && staff?.status === "on_leave") {
        await updateDoc(doc(db!, "staff", leave.staff_id), { status: "active" }).catch(() => {});
      }
    }
  }
  const previousStatus = before?.exists() ? (before.data() as LeaveRequest).status : undefined;
  if (
    (data.status === "approved" || data.status === "rejected") &&
    previousStatus !== data.status
  ) {
    notifySafely({ kind: "leave_decision", leave_id: id, occurrence: occurrence() });
  }
}

export type AnnouncementScope = {
  role?: string | null;
  isAdmin?: boolean;
  uid?: string | null;
};

/**
 * Notices visible to this viewer, with queries Firestore rules can prove:
 * - Admin: everything (incl. drafts/future).
 * - Teacher: published + due, plus own drafts/future.
 * - Parent: published + due, audience all/parents.
 * - Student / unknown (dashboard default): published + due, audience all.
 * Legacy docs without publish_at_ms only appear for admins/own author —
 * backfill publish_at_ms to surface them to everyone else.
 */
export async function listAnnouncements(
  scope: AnnouncementScope = {}
): Promise<Announcement[]> {
  const now = Date.now();
  const due = [
    where("draft", "==", false),
    where("publish_at_ms", "<=", now),
  ] as const;
  const queries = scope.isAdmin
    ? [query(col.announcements())]
    : scope.role === "Teacher"
      ? [
          query(col.announcements(), ...due),
          ...(scope.uid
            ? [query(col.announcements(), where("created_by_uid", "==", scope.uid))]
            : []),
        ]
      : scope.role === "Parent"
        ? [
            query(col.announcements(), where("audience", "==", "all"), ...due),
            query(col.announcements(), where("audience", "==", "parents"), ...due),
          ]
        : [query(col.announcements(), where("audience", "==", "all"), ...due)];
  const byId = new Map<string, Announcement>();
  for (const q of queries) {
    const snap = await getDocs(q);
    snap.docs.forEach((d) => byId.set(d.id, { ...(d.data() as Announcement), id: d.id }));
  }
  return [...byId.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export async function addAnnouncement(data: Omit<Announcement, "id">) {
  const ref = doc(col.announcements());
  const user = auth?.currentUser;
  await setDoc(
    ref,
    clean({
      ...data,
      publish_at_ms:
        data.publish_at_ms ?? Date.parse(`${data.date}T00:00:00`) ?? Date.now(),
      created_by_uid: data.created_by_uid ?? user?.uid,
      created_by_email:
        data.created_by_email ?? (user?.email ?? "").toLowerCase(),
      createdAt: serverTimestamp(),
    })
  );
  return ref.id;
}

export async function deleteAnnouncement(id: string) {
  await deleteDoc(doc(db!, "announcements", id));
}

export async function listBroadcasts(scope: AnnouncementScope = {}): Promise<Broadcast[]> {
  const q =
    scope.isAdmin || !scope.uid
      ? col.broadcasts()
      : query(col.broadcasts(), where("created_by_uid", "==", scope.uid));
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as Broadcast), id: d.id }));
  const ts = (b: Broadcast) => {
    const t = b.createdAt;
    if (t && typeof t === "object" && "seconds" in t) return Number((t as { seconds: number }).seconds);
    if (typeof t === "string") return new Date(t).getTime() / 1000;
    return 0;
  };
  return items.sort((a, b) => ts(b) - ts(a));
}

export async function addBroadcast(data: Omit<Broadcast, "id">) {
  const ref = doc(col.broadcasts());
  const user = auth?.currentUser;
  await setDoc(
    ref,
    clean({
      ...data,
      created_by_uid: data.created_by_uid ?? user?.uid,
      created_by_email:
        data.created_by_email ?? (user?.email ?? "").toLowerCase(),
      createdAt: serverTimestamp(),
    })
  );
  return ref.id;
}

export async function updateBroadcast(id: string, data: Partial<Broadcast>) {
  await updateDoc(doc(db!, "broadcasts", id), clean(data));
}

/** Threads the signed-in user participates in (rules enforce the same;
 *  an unscoped list query would be rejected). */
export async function listThreads(myKey?: string): Promise<Thread[]> {
  const key = (myKey ?? auth?.currentUser?.email ?? "").toLowerCase();
  if (!key) return [];
  const snap = await getDocs(
    query(col.threads(), where("participant_keys", "array-contains", key))
  );
  const items = snap.docs.map((d) => {
    const t = d.data() as Thread;
    return { ...t, id: d.id, messages: t.messages ?? [] };
  });
  return items.sort((a, b) => {
    const la = a.messages[a.messages.length - 1]?.at ?? "";
    const lb = b.messages[b.messages.length - 1]?.at ?? "";
    return lb.localeCompare(la);
  });
}

/** Append a message atomically (arrayUnion) so concurrent sends don't
 *  clobber each other. A unique id stops arrayUnion de-duplicating
 *  two identical texts. */
export async function sendThreadMessage(threadId: string, message: Omit<ThreadMessage, "id">) {
  const id = message.at + "-" + Math.random().toString(36).slice(2, 10);
  await updateDoc(doc(db!, "threads", threadId), {
    messages: arrayUnion(clean({ ...message, id })),
  });
}

const threadKeyId = (keys: string[]) =>
  "th_" + [...keys].sort().join("__").replace(/[^A-Za-z0-9._-]/g, "_");

/**
 * Find/create a 1:1 thread keyed by stable participant keys (lowercase
 * email) — never by display name, so two staff with the same name don't
 * share a thread. Legacy name-only threads are no longer adopted: rules
 * scope threads to participant_keys, so an admin must backfill
 * participant_keys on legacy docs for them to reappear.
 */
export async function ensureThreadWithParticipant(opts: {
  participantKey: string;
  participantName: string;
  meKey: string;
  meName?: string;
}): Promise<string> {
  const keys = [opts.meKey.toLowerCase(), opts.participantKey.toLowerCase()];
  const deterministic = doc(col.threads(), threadKeyId(keys));
  const detSnap = await getDoc(deterministic).catch(() => null);
  if (detSnap?.exists()) return deterministic.id;

  await setDoc(deterministic, {
    name: opts.participantName,
    participants: [opts.participantName, opts.meName ?? opts.meKey],
    participant_keys: keys,
    unread: 0,
    online: false,
    messages: [],
  });
  return deterministic.id;
}

/** All hostel rooms, by block then room number. */
export async function listRooms(): Promise<HostelRoom[]> {
  const snap = await getDocs(col.rooms());
  const items = snap.docs.map((d) => ({
    ...(d.data() as HostelRoom),
    id: d.id,
    occupants: (d.data() as HostelRoom).occupants ?? [],
  }));
  return items.sort((a, b) =>
    a.block === b.block
      ? a.room_number.localeCompare(b.room_number, undefined, { numeric: true })
      : a.block.localeCompare(b.block)
  );
}

export async function addRoom(data: Omit<HostelRoom, "id" | "occupants">) {
  const ref = doc(col.rooms());
  await setDoc(ref, clean({ ...data, occupants: [] }));
  return ref.id;
}

export async function updateRoom(id: string, data: Partial<Omit<HostelRoom, "id" | "occupants">>) {
  if (data.capacity !== undefined) {
    const snap = await getDoc(doc(db!, "rooms", id));
    const occupants = snap.exists() ? ((snap.data() as HostelRoom).occupants ?? []) : [];
    if (data.capacity < occupants.length) throw new Error(`Capacity cannot be below the ${occupants.length} current occupant(s).`);
  }
  await updateDoc(doc(db!, "rooms", id), clean(data));
}

export async function deleteRoom(id: string) {
  const snap = await getDoc(doc(db!, "rooms", id));
  const occupants = snap.exists() ? ((snap.data() as HostelRoom).occupants ?? []) : [];
  if (occupants.length) throw new Error("This room still has occupants. Remove them before deleting the room.");
  const fees = await getDocs(query(col.hostel_fees(), where("room_id", "==", id), limit(1)));
  if (!fees.empty) throw new Error("This room has hostel fee records and cannot be deleted.");
  await deleteDoc(doc(db!, "rooms", id));
}

/** Block → gender rule (matches the Hostel page labels): A/B boys, C girls.
 *  Enforced only when the student record has a recognisable gender. */
function blockAllowsGender(block: string, gender?: string): boolean {
  const g = (gender ?? "").trim().toLowerCase();
  if (!g) return true;
  const male = ["male", "m", "boy", "boys"].includes(g);
  const female = ["female", "f", "girl", "girls"].includes(g);
  if (!male && !female) return true;
  return block === "C" ? female : male;
}

/** Assign a student to a free bed, transactionally: capacity, duplicate
 *  allocation (any room) and the block gender rule are checked against
 *  current data, so double-clicks/races can't overfill a room. */
export async function allocateBed(roomId: string, studentId: string) {
  const roomRef = doc(db!, "rooms", roomId);
  const elsewhere = await getDocs(
    query(col.rooms(), where("occupants", "array-contains", studentId))
  );
  await runTransaction(db!, async (tx) => {
    const [roomSnap, studentSnap] = await Promise.all([
      tx.get(roomRef),
      tx.get(doc(db!, "students", studentId)),
    ]);
    if (!roomSnap.exists()) throw new Error("Room not found.");
    const room = roomSnap.data() as HostelRoom;
    const occupants = room.occupants ?? [];
    if (occupants.includes(studentId)) throw new Error("That student already has a bed in this room.");
    if (elsewhere.docs.some((d) => d.id !== roomId)) throw new Error("That student already has a hostel bed in another room.");
    if (occupants.length >= num(room.capacity)) throw new Error("That room has no free beds.");
    const student = studentSnap.exists() ? (studentSnap.data() as Student) : null;
    if (student && !blockAllowsGender(room.block, student.gender)) {
      throw new Error(
        `Block ${room.block} is a ${room.block === "C" ? "girls" : "boys"} block; ${student.name} cannot be allocated there.`
      );
    }
    tx.update(roomRef, { occupants: [...occupants, studentId] });
  });
}

export async function removeOccupant(roomId: string, studentId: string) {
  const ref = doc(db!, "rooms", roomId);
  await runTransaction(db!, async (tx) => {
    const snap = await tx.get(ref);
    const cur = (snap.data() as HostelRoom | undefined)?.occupants ?? [];
    tx.update(ref, { occupants: cur.filter((x) => x !== studentId) });
  });
}

/** All hostel fee entries. */
export async function listHostelFees(): Promise<HostelFee[]> {
  const snap = await getDocs(col.hostel_fees());
  return snap.docs.map((d) => ({ ...(d.data() as HostelFee), id: d.id }));
}

export async function addHostelFee(data: Omit<HostelFee, "id">) {
  const ref = doc(col.hostel_fees());
  await setDoc(ref, clean(data));
  return ref.id;
}

export async function updateHostelFee(id: string, data: Partial<Omit<HostelFee, "id">>) {
  const snap = await getDoc(doc(db!, "hostel_fees", id));
  if (snap.exists() && (snap.data() as HostelFee).paid_date) throw new Error("A collected hostel fee cannot be edited.");
  await updateDoc(doc(db!, "hostel_fees", id), clean(data));
}

export async function deleteHostelFee(id: string) {
  const snap = await getDoc(doc(db!, "hostel_fees", id));
  if (snap.exists() && (snap.data() as HostelFee).paid_date) throw new Error("A collected hostel fee cannot be deleted.");
  await deleteDoc(doc(db!, "hostel_fees", id));
}

/** Mark a hostel fee collected + write the ledger payment, in one
 *  transaction. Collecting an already-paid fee throws instead of
 *  double-charging (double-click safe). */
export async function collectHostelFee(id: string, method: string) {
  const ref = doc(db!, "hostel_fees", id);
  await runTransaction(db!, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("Fee record not found.");
    const fee = snap.data() as HostelFee;
    if (fee.paid_date) throw new Error("This hostel fee has already been collected.");
    const amount = num(fee.rent) + num(fee.mess) + num(fee.laundry);
    const today = todayLocal();
    tx.update(ref, { paid_date: today });
    tx.set(doc(col.payments()), {
      student_id: fee.student_id,
      description: `Hostel fee — ${fee.fee_plan}`,
      amount,
      date: today,
      method,
      createdAt: serverTimestamp(),
    });
  });
}

/** All transport routes. */
export async function listRoutes(): Promise<Route[]> {
  const snap = await getDocs(col.routes());
  return snap.docs.map((d) => {
    const r = d.data() as Route;
    return { ...r, id: d.id, stops: r.stops ?? [] };
  });
}

export async function addRoute(data: Omit<Route, "id">) {
  const ref = doc(col.routes());
  await setDoc(ref, clean({ ...data, stops: data.stops ?? [] }));
  return ref.id;
}

export async function updateRoute(id: string, data: Partial<Omit<Route, "id">>) {
  await updateDoc(doc(db!, "routes", id), clean({ ...data, stops: data.stops ?? undefined }));
}

export async function deleteRoute(id: string) {
  const assigned = await getDocs(query(col.route_assignments(), where("route_id", "==", id), limit(1)));
  if (!assigned.empty) throw new Error("Students are assigned to this route. Unassign them before deleting it.");
  await deleteDoc(doc(db!, "routes", id));
}

/** All route assignments (bus ridership per student). */
export async function listRouteAssignments(): Promise<RouteAssignment[]> {
  const snap = await getDocs(col.route_assignments());
  return snap.docs.map((d) => ({ ...(d.data() as RouteAssignment), id: d.id }));
}

/** Pick a route + stops for one student's transport record. */
export async function updateAssignment(
  id: string,
  data: Partial<Pick<RouteAssignment, "route_id" | "pickup_stop" | "drop_stop" | "monthly_fee" | "status">>
) {
  await updateDoc(doc(db!, "route_assignments", id), clean(data));
}

export async function addAssignment(data: Omit<RouteAssignment, "id">) {
  const ref = doc(col.route_assignments());
  await setDoc(ref, clean(data));
  return ref.id;
}

export async function deleteAssignment(id: string) {
  await deleteDoc(doc(db!, "route_assignments", id));
}

/** All transport vehicles. */
export async function listVehicles(): Promise<Vehicle[]> {
  const snap = await getDocs(col.vehicles());
  return snap.docs.map((d) => {
    const v = d.data() as Vehicle;
    return { ...v, id: d.id, services: v.services ?? [] };
  });
}

export async function addVehicle(data: Omit<Vehicle, "id" | "services">) {
  const ref = doc(col.vehicles());
  await setDoc(ref, clean({ ...data, services: [] }));
  return ref.id;
}

export async function updateVehicle(id: string, data: Partial<Omit<Vehicle, "id" | "services">>) {
  await updateDoc(doc(db!, "vehicles", id), clean(data));
}

export async function deleteVehicle(id: string) {
  const routes = await getDocs(query(col.routes(), where("bus_id", "==", id), limit(1)));
  if (!routes.empty) throw new Error("A route uses this vehicle. Change the route's vehicle before deleting it.");
  await deleteDoc(doc(db!, "vehicles", id));
}

/** Append a maintenance-log entry atomically (arrayUnion). */
export async function logService(vehicleId: string, service: VehicleService) {
  await updateDoc(doc(db!, "vehicles", vehicleId), { services: arrayUnion(clean(service)) });
}

const SETTINGS_DEFAULTS: Omit<SchoolSettings, "id"> = {
  school_name: "Academix School",
  school_address: "",
  timezone: "Asia/Kathmandu",
  currency: "NPR (रु)",
  primary_color: "#0F766E",
  fee_clearance_date: "",
  logo_url: "",
  school_email: "",
  school_phone: "",
  school_website: "",
  school_motto: "",
  bank_name: "",
  pass_mark: 35,
  id_card_valid_months: 12,
};

/** School-wide profile + branding settings. */
export async function getSchoolSettings(): Promise<SchoolSettings> {
  const snap = await getDoc(doc(db!, "settings", "school"));
  if (!snap.exists()) return { id: "school", ...SETTINGS_DEFAULTS };
  const merged = { id: "school", ...SETTINGS_DEFAULTS, ...(snap.data() as Partial<SchoolSettings>) };
  // Canonicalise legacy timezone/currency values; Nepal is the school zone.
  if (!merged.timezone || /nepal|kathmandu/i.test(merged.timezone)) merged.timezone = "Asia/Kathmandu";
  merged.currency = "NPR (रु)";
  if (!Number.isFinite(merged.pass_mark)) merged.pass_mark = 35;
  if (!Number.isFinite(merged.id_card_valid_months) || (merged.id_card_valid_months ?? 0) <= 0) merged.id_card_valid_months = 12;
  return merged;
}

export async function updateSchoolSettings(data: Partial<SchoolSettings>) {
  await setDoc(doc(db!, "settings", "school"), data, { merge: true });
  await writeAuditLog("school_settings_saved", "settings/school", Object.keys(data).join(", "));
}

/** Upload to Cloudinary (signed via authenticated server route). */
async function uploadToCloudinary(file: File, folder: string): Promise<string> {
  // Client-side size cap per folder (the signed params bind format/folder/
  // type; Cloudinary account/preset limits remain the server-side backstop
  // — set a max file size on the upload preset in the Cloudinary console).
  const maxBytes = folder === "students" ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(`File is too large (max ${Math.round(maxBytes / 1024 / 1024)} MB).`);
  }
  const user = auth?.currentUser;
  if (!user) throw new Error("Sign in required to upload.");
  const idToken = await user.getIdToken();
  const res = await fetch("/api/cloudinary/sign", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ folder }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || "Upload failed.");
  }
  const { cloudName, apiKey, timestamp, signature, public_id, allowed_formats, overwrite, type } =
    await res.json();

  const form = new FormData();
  form.append("file", file);
  form.append("api_key", apiKey);
  form.append("timestamp", String(timestamp));
  form.append("signature", signature);
  form.append("public_id", public_id);
  form.append("folder", folder);
  // Signed restrictions must be echoed exactly or Cloudinary rejects the
  // signature. `type=authenticated` for identity documents keeps their
  // stored URL from being publicly viewable (signed delivery instead).
  if (allowed_formats) form.append("allowed_formats", allowed_formats);
  if (overwrite !== undefined) form.append("overwrite", String(overwrite));
  if (type) form.append("type", type);

  const up = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
    { method: "POST", body: form }
  );
  if (!up.ok) {
    const text = await up.text().catch(() => "");
    throw new Error(text || "Upload failed.");
  }
  const data = await up.json();
  return data.secure_url as string;
}

/** Upload the school logo and persist its URL in settings. */
export async function uploadSchoolLogo(file: File): Promise<string> {
  const url = await uploadToCloudinary(file, "settings/logo"); // ponytail: newest-URL trick; point all readers at settings.logo_url so old blobs can be GC'd later
  await updateSchoolSettings({ logo_url: url });
  return url;
}

/** Upload a student profile photo and return its URL (caller stores it on the doc). */
export async function uploadStudentPhoto(file: File): Promise<string> {
  return uploadToCloudinary(file, "photos/students");
}

/** Upload a staff profile photo and return its URL (caller stores it on the doc). */
/** Upload a student document/photo (image or PDF) and return its URL. */
export async function uploadStudentDocument(file: File): Promise<string> {
  return uploadToCloudinary(file, "students");
}

export async function uploadStaffPhoto(file: File): Promise<string> {
  return uploadToCloudinary(file, "photos/staff");
}

/** Fee structures (templates applied per class / academic year). */
export async function listFeeStructures(): Promise<FeeStructure[]> {
  const snap = await getDocs(col.fee_structures());
  return snap.docs.map((d) => {
    const x = d.data() as FeeStructure;
    return { ...x, id: d.id, fees: x.fees ?? [] };
  });
}

export async function addFeeStructure(data: Omit<FeeStructure, "id">) {
  const ref = doc(col.fee_structures());
  await setDoc(ref, clean({
    ...data,
    academic_year: normalizeAcademicYear(data.academic_year) ?? data.academic_year,
    fees: data.fees ?? [],
  }));
  return ref.id;
}

export async function updateFeeStructure(id: string, data: Partial<Omit<FeeStructure, "id">>) {
  await updateDoc(doc(db!, "fee_structures", id), clean({
    ...data,
    academic_year: data.academic_year
      ? normalizeAcademicYear(data.academic_year) ?? data.academic_year
      : undefined,
  }));
}

export async function deleteFeeStructure(id: string) {
  await deleteDoc(doc(db!, "fee_structures", id));
}

/** All attendance records (for reports/analytics). */
export async function listAttendance(): Promise<AttendanceEntry[]> {
  try {
    const snap = await getDocs(col.attendance());
    return snap.docs.map((d) => ({ ...(d.data() as AttendanceEntry), id: d.id }));
  } catch (e) {
    if (!isPermissionDenied(e)) throw e;
    const classIds = [...new Set((await ownAssignments()).map((a) => a.class_id).filter(Boolean))];
    const snaps = await Promise.all(classIds.map((c) => getDocs(query(col.attendance(), where("class_id", "==", c)))));
    return snaps.flatMap((sn) => sn.docs.map((d) => ({ ...(d.data() as AttendanceEntry), id: d.id })));
  }
}

/** Exam definitions (selector) and their scheduled sessions. */
export async function listExams(): Promise<Exam[]> {
  const snap = await getDocs(col.exams());
  return snap.docs.map((d) => ({ ...(d.data() as Exam), id: d.id }));
}

export async function addExam(data: Omit<Exam, "id">) {
  const ref = doc(col.exams());
  await setDoc(ref, clean({
    ...data,
    academic_year: normalizeAcademicYear(data.academic_year) ?? data.academic_year,
  }));
  return ref.id;
}

export async function listExamSessions(): Promise<ExamSession[]> {
  const snap = await getDocs(col.exam_sessions());
  return snap.docs.map((d) => ({ ...(d.data() as ExamSession), id: d.id }));
}

export async function addExamSession(data: Omit<ExamSession, "id">) {
  const ref = doc(col.exam_sessions());
  const clean: Record<string, unknown> = { ...data, class_ids: data.class_ids ?? [] };
  Object.keys(clean).forEach((k) => clean[k] === undefined && delete clean[k]);
  await setDoc(ref, clean);
  return ref.id;
}

export async function updateExamSession(id: string, data: Partial<ExamSession>) {
  const { id: _id, ...rest } = data;
  await updateDoc(doc(db!, "exam_sessions", id), clean(rest));
}

export async function deleteExamSession(id: string) {
  await deleteDoc(doc(db!, "exam_sessions", id));
}

export async function updateExam(id: string, data: Partial<Omit<Exam, "id">>) {
  await updateDoc(doc(db!, "exams", id), clean({
    ...data,
    academic_year: data.academic_year ? normalizeAcademicYear(data.academic_year) ?? data.academic_year : undefined,
  }));
}

/** Delete an exam and all its sessions atomically. */
export async function deleteExam(id: string) {
  const sessions = await getDocs(query(col.exam_sessions(), where("exam_id", "==", id)));
  const batch = writeBatch(db!);
  sessions.docs.forEach((d) => batch.delete(d.ref));
  batch.delete(doc(db!, "exams", id));
  await batch.commit();
}

/** Bulk-add sessions atomically with deterministic ids: retrying the same
 *  bulk add overwrites the same docs instead of duplicating sessions. */
export async function addExamSessionsBulk(rows: Omit<ExamSession, "id">[]): Promise<number> {
  const batch = writeBatch(db!);
  for (const r of rows) {
    const key = [r.exam_id, r.subject_id, r.date, r.start, [...(r.class_ids ?? [])].sort().join("+")]
      .join("_").replace(/[^A-Za-z0-9._-]/g, "_");
    batch.set(doc(col.exam_sessions(), `sess_${key}`), clean({ ...r, class_ids: r.class_ids ?? [] }));
  }
  await batch.commit();
  return rows.length;
}

/** Payroll: monthly payslips per staff member. */
export async function getPayslips(): Promise<Payslip[]> {
  const snap = await getDocs(col.payslips());
  return snap.docs.map((d) => ({ ...(d.data() as Payslip), id: d.id }));
}

/** Fallback basic salary when staff.basic_salary is unset (flagged on the
 *  payslip as salary_fallback and warned about in the Payroll UI). */
export const FALLBACK_BASIC_SALARY = 45000;

/** Create a pending payslip for every active staff member without one in
 *  `month`, using staff.basic_salary (fallback flagged, never silent).
 *  Deterministic doc id per staff+month makes re-runs/double-clicks safe. */
export async function generatePayroll(month: string): Promise<number> {
  const [staff, slipSnap] = await Promise.all([
    listStaff(),
    getDocs(query(col.payslips(), where("month", "==", month))),
  ]);
  const have = new Set(slipSnap.docs.map((d) => (d.data() as Payslip).staff_id));
  let created = 0;
  for (const st of staff) {
    if (have.has(st.id) || st.status === "inactive") continue;
    const hasSalary = Number.isFinite(st.basic_salary) && (st.basic_salary ?? 0) > 0;
    const ref = doc(col.payslips(), `${st.id}_${month}`.replace(/[^A-Za-z0-9._-]/g, "_"));
    const made = await runTransaction(db!, async (tx) => {
      const existing = await tx.get(ref);
      if (existing.exists()) return false;
      tx.set(ref, {
        staff_id: st.id,
        staff_name: st.name,
        department: st.department,
        month,
        basic: hasSalary ? (st.basic_salary as number) : FALLBACK_BASIC_SALARY,
        allowances: Number.isFinite(st.allowances) ? (st.allowances as number) : 0,
        deductions: Number.isFinite(st.deductions) ? (st.deductions as number) : 0,
        status: "pending",
        salary_fallback: !hasSalary,
      });
      return true;
    });
    if (made) created++;
  }
  return created;
}

export async function updatePayslipStatus(id: string, status: Payslip["status"]) {
  await updateDoc(doc(db!, "payslips", id), {
    status,
    payment_date: status === "paid" ? todayLocal() : deleteField(),
  });
}

export async function updatePayslipAmounts(id: string, basic: number, allowances: number, deductions: number) {
  await updateDoc(doc(db!, "payslips", id), { basic, allowances, deductions });
}

/** Weekly timetable: one entry per class.slot (period). */
export async function listTimetable(): Promise<TimetableEntry[]> {
  const snap = await getDocs(col.timetable());
  return snap.docs.map((d) => ({ ...(d.data() as TimetableEntry), id: d.id }));
}

export async function addTimetableEntry(data: Omit<TimetableEntry, "id">) {
  const ref = doc(col.timetable());
  await setDoc(ref, clean({ ...data, room: data.room ?? "" }));
  return ref.id;
}

export async function updateTimetableEntry(id: string, data: Partial<Omit<TimetableEntry, "id">>) {
  await updateDoc(doc(db!, "timetable", id), clean(data));
}

export async function deleteTimetableEntry(id: string) {
  await deleteDoc(doc(db!, "timetable", id));
}

/** Timetable layout config: working days + ordered slots (periods and tiffins). */
export type TimetableSlot = {
  start: string; // "HH:MM"
  end: string; // "HH:MM"
  kind: "period" | "tiffin";
};

export type TimetableConfig = {
  days: string[]; // e.g. ["Mon","Tue","Wed","Thu","Fri","Sat"]
  slots: TimetableSlot[];
};

export const TIMETABLE_DEFAULTS: TimetableConfig = {
  days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  slots: [
    { start: "08:00", end: "08:45", kind: "period" },
    { start: "09:00", end: "09:45", kind: "period" },
    { start: "10:00", end: "10:45", kind: "period" },
    { start: "11:00", end: "11:30", kind: "tiffin" },
    { start: "11:30", end: "12:15", kind: "period" },
    { start: "13:00", end: "13:45", kind: "period" },
  ],
};

export async function getTimetableConfig(): Promise<TimetableConfig> {
  const snap = await getDoc(doc(db!, "settings", "timetable"));
  if (!snap.exists()) return TIMETABLE_DEFAULTS;
  const d = snap.data() as Partial<TimetableConfig>;
  return {
    days: Array.isArray(d.days) && d.days.length ? d.days : TIMETABLE_DEFAULTS.days,
    slots: Array.isArray(d.slots) && d.slots.length ? d.slots : TIMETABLE_DEFAULTS.slots,
  };
}

export async function saveTimetableConfig(cfg: TimetableConfig) {
  await setDoc(doc(db!, "settings", "timetable"), cfg);
}

/** Admin Settings page configuration (one settings doc, one slice per tab). */
export type AdminSettingsConfig = Record<string, Record<string, unknown>>;

export async function getAdminSettings(): Promise<AdminSettingsConfig> {
  const snap = await getDoc(doc(db!, "settings", "admin_settings"));
  return snap.exists() ? ((snap.data() as AdminSettingsConfig)) : {};
}

export async function saveAdminSettings(tab: string, data: Record<string, unknown>) {
  await setDoc(doc(db!, "settings", "admin_settings"), { [tab]: data }, { merge: true });
}

/**
 * Legal-page details (settings/legal). Publicly readable so the public
 * legal pages can show them signed-out; writes are admin-only in rules.
 * Returns the raw stored values ({} when never saved) — merge over the
 * bracketed fallbacks with mergeLegalSettings() from lib/legal.
 */
export async function getLegalSettings(): Promise<Partial<LegalSettings>> {
  const snap = await getDoc(doc(db!, "settings", "legal"));
  return snap.exists() ? (snap.data() as Partial<LegalSettings>) : {};
}

export async function saveLegalSettings(data: Partial<LegalSettings>) {
  const lastUpdated = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kathmandu", day: "numeric", month: "long", year: "numeric",
  }).format(new Date());
  await setDoc(doc(db!, "settings", "legal"), { ...data, lastUpdated }, { merge: true });
  await writeAuditLog("legal_settings_saved", "settings/legal", Object.keys(data).join(", "));
}

/** List all books in the catalog, ordered by title. */
export async function listBooks(): Promise<Book[]> {
  const q = query(col.books(), orderBy("title"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as Book), id: d.id }));
}

export async function addBook(data: Omit<Book, "id">) {
  const ref = doc(col.books());
  await setDoc(ref, clean({ ...data, createdAt: serverTimestamp() }));
  return ref.id;
}

export async function updateBook(id: string, data: Partial<Omit<Book, "id">>) {
  await updateDoc(doc(db!, "books", id), clean(data));
}

export async function deleteBook(id: string) {
  const loans = await getDocs(query(col.loans(), where("book_id", "==", id)));
  if (loans.docs.some((d) => !(d.data() as Loan).returned_date)) {
    throw new Error("This book has active loans. Wait for returns before deleting it.");
  }
  await deleteDoc(doc(db!, "books", id));
}

/** All loans ever, newest first. Fill in book/student names via join maps. */
export async function listLoans(): Promise<Loan[]> {
  const q = query(col.loans(), orderBy("issued_date", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as Loan), id: d.id }));
}

/** Active (not returned) loans. Filtered client-side to avoid a composite Firestore index. */
export async function activeLoans(): Promise<Loan[]> {
  const snap = await getDocs(col.loans());
  return snap.docs
    .map((d) => ({ ...(d.data() as Loan), id: d.id }))
    .filter((l) => !l.returned_date)
    .sort((a, b) => b.issued_date.localeCompare(a.issued_date));
}

/** Issue a book to a student. Transactionally checks a copy is available
 *  and the student doesn't already hold this book. */
export async function issueBook(
  bookId: string,
  studentId: string,
  issuedDate: string,
  dueDate: string
) {
  const ref = doc(col.loans());
  const loansSnap = await getDocs(query(col.loans(), where("book_id", "==", bookId)));
  await runTransaction(db!, async (tx) => {
    const bookSnap = await tx.get(doc(db!, "books", bookId));
    if (!bookSnap.exists()) throw new Error("Book not found.");
    const copies = num((bookSnap.data() as Book).copies);
    const active = loansSnap.docs.map((d) => d.data() as Loan).filter((l) => !l.returned_date);
    if (active.some((l) => l.student_id === studentId)) {
      throw new Error("That student already has this book on loan.");
    }
    if (active.length >= copies) throw new Error("No copies of this book are available right now.");
    tx.set(ref, {
      book_id: bookId,
      student_id: studentId,
      issued_date: issuedDate,
      due_date: dueDate,
      returned_date: null,
    });
  });
  return ref.id;
}

/** Return a specific loan (by loan id, so the right borrower is credited).
 *  Fine already collected is preserved: fine_paid stays true when the
 *  collected amount covers the final fine. Returning twice throws. */
export async function returnLoan(
  id: string,
  returnDate: string,
  fine: number,
  finePaid: boolean
) {
  const ref = doc(db!, "loans", id);
  await runTransaction(db!, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("Loan not found.");
    const loan = snap.data() as Loan;
    if (loan.returned_date) throw new Error("This loan has already been returned.");
    const collected = num(loan.fine_paid_amount) || (loan.fine_paid ? num(loan.fine) : 0);
    const finalFine = Math.max(0, num(fine));
    tx.update(ref, {
      returned_date: returnDate,
      fine: finalFine,
      fine_paid_amount: finePaid ? Math.max(collected, finalFine) : collected,
      fine_paid: finePaid || collected >= finalFine,
    });
  });
}

/** Collect the outstanding fine on a loan exactly once: if the fine has
 *  already been collected in full this throws instead of re-charging. */
export async function collectLoanFine(id: string, fine: number) {
  const ref = doc(db!, "loans", id);
  await runTransaction(db!, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("Loan not found.");
    const loan = snap.data() as Loan;
    const collected = num(loan.fine_paid_amount) || (loan.fine_paid ? num(loan.fine) : 0);
    const totalFine = Math.max(num(fine), num(loan.fine), collected);
    if (totalFine <= 0) throw new Error("There is no fine to collect on this loan.");
    if (collected >= totalFine) throw new Error("This fine has already been collected.");
    tx.update(ref, { fine: totalFine, fine_paid_amount: totalFine, fine_paid: true });
  });
}

export async function listAssignments(): Promise<Assignment[]> {
  try {
    const snap = await getDocs(col.assignments());
    return snap.docs.map((d) => ({ ...(d.data() as Assignment), id: d.id }));
  } catch (e) {
    if (!isPermissionDenied(e)) throw e;
    const email = auth?.currentUser?.email;
    if (!email) return [];
    const snap = await getDocs(query(col.assignments(), where("email", "==", email)));
    return snap.docs.map((d) => ({ ...(d.data() as Assignment), id: d.id }));
  }
}

/** One class teacher per class. Reassigning (or empty email to unassign) overwrites the doc. */
export async function assignClassTeacher(classId: string, email: string, name?: string) {
  const id = `ct_${classId}`;
  if (!email) return deleteDoc(doc(col.assignments(), id));
  await setDoc(doc(col.assignments(), id), {
    type: "class_teacher",
    class_id: classId,
    email,
    name: name || email,
  });
}

/** Subject teacher per (class, subject). Reassigning (or empty email to unassign) overwrites. */
export async function assignSubjectTeacher(
  classId: string,
  subjectId: string,
  email: string,
  name?: string
) {
  const id = `st_${classId}_${subjectId}`;
  if (!email) return deleteDoc(doc(col.assignments(), id));
  await setDoc(doc(col.assignments(), id), {
    type: "subject_teacher",
    class_id: classId,
    subject_id: subjectId,
    email,
    name: name || email,
  });
}

export async function unassignAssignment(id: string) {
  await deleteDoc(doc(col.assignments(), id));
}

export async function assignmentsFor(email: string): Promise<Assignment[]> {
  const byId = new Map<string, Assignment>();
  for (const candidate of [...new Set([email, email.toLowerCase()])]) {
    const snap = await getDocs(
      query(col.assignments(), where("email", "==", candidate))
    );
    snap.docs.forEach((d) => byId.set(d.id, { ...(d.data() as Assignment), id: d.id }));
  }
  return [...byId.values()];
}

/**
 * Resolve a teacher's access from their assignments.
 * Class teachers manage the whole class (marks for every subject), so their class
 * gets every subject listed in `allSubjects`. Subject-teacher pairs are as assigned.
 * (Class-level subject assignment is enforced only in the marks-entry screens.)
 */
export async function teacherRoles(
  email: string,
  allSubjects: Subject[] = []
): Promise<TeacherRoles> {
  const all = await assignmentsFor(email);
  const classIds: string[] = [];
  const subjectByClass: Record<string, string[]> = {};
  for (const a of all) {
    if (a.type === "class_teacher") {
      if (!classIds.includes(a.class_id)) classIds.push(a.class_id);
      subjectByClass[a.class_id] = allSubjects.map((s) => s.id) ?? [];
    } else if (a.type === "subject_teacher" && a.subject_id) {
      if (!subjectByClass[a.class_id]) subjectByClass[a.class_id] = [];
      if (!subjectByClass[a.class_id].includes(a.subject_id)) {
        subjectByClass[a.class_id].push(a.subject_id);
      }
    }
  }
  return { classIds, subjectByClass };
}

/** --- Privacy / data-subject requests + Terms acceptance --- */

export async function submitDataRequest(type: DataRequest["type"], message: string) {
  const user = auth?.currentUser;
  if (!user?.email) throw new Error("Sign in to submit a data request.");
  const ref = doc(col.data_requests());
  await setDoc(ref, {
    type, message: message.slice(0, 2000),
    requester_email: user.email, requester_uid: user.uid,
    status: "pending", created_at: new Date().toISOString(),
  });
  return ref.id;
}
export async function listMyDataRequests(): Promise<DataRequest[]> {
  const email = auth?.currentUser?.email ?? "";
  const snap = await getDocs(query(col.data_requests(), where("requester_email", "==", email)));
  return snap.docs.map((d) => ({ ...(d.data() as DataRequest), id: d.id }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}
export async function listDataRequests(): Promise<DataRequest[]> {
  const snap = await getDocs(query(col.data_requests(), orderBy("created_at", "desc"), limit(200)));
  return snap.docs.map((d) => ({ ...(d.data() as DataRequest), id: d.id }));
}
export async function updateDataRequest(id: string, status: DataRequest["status"], adminNote = "") {
  await updateDoc(doc(col.data_requests(), id), clean({
    status, admin_note: adminNote.slice(0, 2000),
    updated_at: new Date().toISOString(),
  }));
  await writeAuditLog("data_request_updated", id, `Status: ${status}`);
}

/** Stamp Terms acceptance on every copy of the caller's own user record. */
export async function acceptTerms(version: string) {
  const user = auth?.currentUser;
  if (!user?.email) throw new Error("Sign in to accept the Terms.");
  const ids = [...new Set([user.uid, user.email, user.email.toLowerCase()])];
  const snaps = await Promise.all(ids.map((i) => getDoc(doc(col.users(), i))));
  const existing = ids.filter((_, i) => snaps[i].exists());
  if (!existing.length) throw new Error("User record not found.");
  const batch = writeBatch(db!);
  for (const i of existing) {
    batch.update(doc(col.users(), i), {
      terms_version: version, terms_accepted_at: new Date().toISOString(),
    });
  }
  await batch.commit();
}
