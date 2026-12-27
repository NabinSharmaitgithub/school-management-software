// Split from data.ts to keep each module under the
// deployment upload size limit. Public import path is unchanged:
// importers should keep using "@/lib/data".
import { collection, doc, setDoc, updateDoc, deleteDoc, getDocs, getDoc, query, orderBy, where, limit, startAfter, serverTimestamp, deleteField, writeBatch, runTransaction } from "firebase/firestore";
import type { QueryDocumentSnapshot } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { notifySafely } from "@/lib/notification-client";
import { addDaysToDateString, academicYearForMonth, academicYearsEqual, dueDateForMonth, feeItemsForMonth, invoiceIdFor, isDateString, normalizeAcademicYear, num, parseAcademicYearStart, todayLocal } from "@/lib/utils";

export type Student = {
  id: string;
  name: string;
  roll_number: string;
  admission_number?: string; // unique admission number, defaults to roll_number if unset
  class_id: string;
  className?: string;
  gender?: string;
  email?: string;
  phone?: string;
  guardian?: string;
  father_name?: string;
  mother_name?: string;
  dob?: string;
  address?: string;
  photo_url?: string;
  archived?: boolean;
  archivedAt?: string;
  /** Passed out (graduated) students keep a full record, excluded from active rosters. */
  graduated?: boolean;
  graduatedAt?: string;
  createdAt?: unknown;
  // IEMIS (CEHRD) reporting fields — admin-only aggregates, see IEMIS.md.
  iemis_ethnicity?: string;
  iemis_disability?: string;
  iemis_scholarship?: string;
  iemis_mother_tongue?: string;
  iemis_status?: string;
  iemis_new_admission?: boolean;
  // Admission documents & identity (all optional, see lib/student-documents.ts).
  birth_certificate_url?: string;
  transfer_certificate_url?: string;
  character_certificate_url?: string;
  migration_certificate_url?: string;
  student_citizenship_url?: string;
  guardian_citizenship_url?: string;
  previous_report_card_url?: string;
  disability_card_url?: string;
  father_photo_url?: string;
  mother_photo_url?: string;
  guardian_photo_url?: string;
  birth_certificate_number?: string;
  citizenship_number?: string;
  citizenship_issue_place?: string;
  citizenship_issue_date?: string;
  guardian_citizenship_number?: string;
  guardian_citizenship_issue_place?: string;
  guardian_citizenship_issue_date?: string;
  /** Guardian consent recorded at admission (each optional, withdrawable). */
  guardian_consent?: {
    photo_internal?: boolean;
    photo_public?: boolean;
    sms?: boolean;
    recorded_by?: string;
    recorded_at?: string;
  };
};

export type Class = {
  id: string;
  name: string;
  section: string;
  /** Subjects taught in this class (admin-curated). Unset/empty = every school subject applies. */
  subjectIds?: string[];
};

export type Subject = {
  id: string;
  name: string;
  code?: string;
  description?: string;
};

export type Mark = {
  id: string;
  student_id: string;
  class_id?: string;
  subject_id: string;
  exam_term: string;
  marks_obtained: number;
  max_marks: number;
  has_practical?: boolean;
  max_practical_marks?: number;
  practical_marks?: number;
  published?: boolean;
  published_at?: string;
  // Bulk-entry fields (stored on the same doc by bulkSetMarks):
  academic_year?: string;
  status?: BulkMarkStatus;
  percentage?: number;
  grade?: string;
  remarks?: string;
  section?: string;
};

export type MarkRevision = {
  id: string;
  mark_id: string;
  student_id: string;
  subject_id: string;
  class_id?: string;
  exam_term: string;
  previous_marks_obtained?: number;
  new_marks_obtained?: number;
  previous_max_marks?: number;
  new_max_marks?: number;
  changed_by: string;
  changed_at: string;
  reason?: string;
};

export type BulkMarkStatus = "marked" | "absent" | "exempt";

export type BulkMarkEntry = {
  student_id: string;
  subject_id: string;
  class_id: string;
  section?: string;
  exam_term: string;
  academic_year: string;
  max_marks: number;
  /** Explicit opt-in to overwrite a published mark; never stored. */
  allow_overwrite_published?: boolean;
  marks_obtained?: number;
  has_practical?: boolean;
  max_practical_marks?: number;
  practical_marks?: number;
  percentage?: number;
  grade?: string;
  status: BulkMarkStatus;
  remarks?: string;
};

export type AttendanceEntry = {
  id: string;
  date: string; // YYYY-MM-DD
  class_id: string;
  student_id: string;
  status: "present" | "absent" | "late";
};

export type StaffAttendance = {
  id: string;
  staff_id: string;
  date: string; // YYYY-MM-DD
  status: "present" | "absent" | "late";
};

export type Payment = {
  id: string;
  student_id: string;
  description: string;
  amount: number;
  date: string; // YYYY-MM-DD
  method: string;
  invoice_id?: string;
  receipt_number?: string;
  transaction_ref?: string;
  recorded_by?: string;
};

export type FeeInvoiceStatus = "PENDING" | "PARTIAL" | "PAID" | "OVERDUE" | "VOID";

export type FeeInvoice = {
  id: string;
  student_id: string;
  student_name: string;
  class_id: string;
  class_name: string;
  academic_year: string;
  month: string; // "2024-10"
  fee_items: { name: string; amount: number }[];
  total: number; // sum of fee_items, before discount/late fee
  discount: number;
  late_fee: number;
  payable: number; // total - discount + late_fee
  paid: number; // sum of payments against this invoice
  due_date: string; // YYYY-MM-DD
  status: FeeInvoiceStatus;
  fee_structure_id?: string;
};

export type Discount = {
  id: string;
  student_id: string;
  type: "PERCENT" | "FIXED";
  value: number;
  reason: string;
  approved_by: string;
  active: boolean;
};

export type LateFee = {
  grace_days: number;
  penalty_type: "PERCENT" | "FIXED";
  penalty_value: number;
};

export type FeeAuditLog = {
  id: string;
  action: "payment" | "refund" | "adjustment" | "reversal" | "deletion";
  invoice_id?: string;
  student_id: string;
  amount: number;
  recorded_by: string;
  reason?: string;
  created_at?: string;
};

export type AttendanceCorrectionLog = {
  id: string;
  student_id: string;
  class_id: string;
  date: string;
  previous_status: AttendanceEntry["status"];
  new_status: AttendanceEntry["status"];
  reason: string;
  corrected_by: string;
  corrected_at?: string;
};

export type UserRole = "Admin" | "Teacher" | "Student" | "Parent";

export type PromotionRecord = {
  id: string;
  student_id: string;
  /** Name snapshot at promotion time (lookup fallback for old records). */
  student_name?: string;
  from_class_id: string;
  to_class_id: string;
  academic_year: string;
  promoted_by: string;
  promoted_at: string;
};

export type UserRecord = {
  id: string;
  email: string;
  role: UserRole;
  student_id?: string;
  student_ids?: string[];
  staff_id?: string;
  terms_version?: string;
  terms_accepted_at?: string;
};

export type Staff = {
  id: string;
  name: string;
  role: string; // designation e.g. "Teacher", "Administrator"
  department: string;
  email?: string;
  phone?: string;
  joined?: string; // YYYY-MM-DD
  status: "active" | "on_leave" | "inactive";
  photo_url?: string;
  /** Monthly basic salary (रु). Payroll falls back to a default + warning when unset. */
  basic_salary?: number;
  allowances?: number;
  deductions?: number;
  gender?: string;
  // IEMIS (CEHRD) reporting fields — see IEMIS.md.
  iemis_gender?: string;
  iemis_employment_type?: string;
  iemis_qualification?: string;
  iemis_training?: string;
  iemis_teaching_level?: string;
  iemis_subject?: string;
  iemis_experience_years?: number;
  iemis_ethnicity?: string;
  iemis_disability?: string;
};

export type LeaveRequest = {
  id: string;
  staff_id: string;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  reason: string;
  status: "pending" | "approved" | "rejected";
};

export type Assignment = {
  id: string;
  type: "class_teacher" | "subject_teacher";
  class_id: string;
  subject_id?: string;
  email: string;
  name?: string;
};

export type TeacherRoles = {
  /** Classes the user is class teacher of (roster + attendance access). */
  classIds: string[];
  /** Subjects teachable per class. Class teachers get every subject in their class. */
  subjectByClass: Record<string, string[]>;
};

export type Book = {
  id: string;
  title: string;
  author: string;
  isbn?: string;
  genre: string;
  copies: number;
};

export type Loan = {
  id: string;
  book_id: string;
  student_id: string;
  issued_date: string; // YYYY-MM-DD
  due_date: string; // YYYY-MM-DD
  returned_date?: string; // set when returned
  fine?: number; // computed at return or when fine collected, रु
  fine_paid?: boolean;
  /** Amount of fine actually collected so far; outstanding = fine - this. */
  fine_paid_amount?: number;
};

export type Announcement = {
  id: string;
  title: string;
  body: string;
  audience: "all" | "staff" | "parents" | "class";
  class_id?: string;
  priority: "high" | "normal" | "low";
  draft: boolean;
  author: string; // display name of the issuing office
  date: string; // YYYY-MM-DD publish date
  /** Publish instant derived from `date`; rules hide future notices from
   *  everyone except admin/author until then. */
  publish_at_ms?: number;
  created_by_uid?: string;
  created_by_email?: string;
  createdAt?: unknown;
};

export type Broadcast = {
  id: string;
  subject: string;
  body: string;
  channel: "inapp" | "push" | "sms" | "email";
  groups: string[]; // recipient group names
  count: number;
  // sent = dispatched via notification server; queued_not_configured =
  // recorded + queued in outbox but providers not configured yet.
  // posted_notice_board/delivered are legacy values on old docs only.
  status:
    | "sent"
    | "queued_not_configured"
    | "posted_notice_board"
    | "delivered"
    | "pending"
    | "partial"
    | "failed";
  summary?: string;
  created_by_uid?: string;
  created_by_email?: string;
  createdAt?: unknown;
};

export type ThreadMessage = {
  id?: string;
  text: string;
  from: string;
  /** Stable sender key (lowercase email / staff:<id>), not the display name. */
  from_key?: string;
  /** Sender uid — bubble alignment is decided by this, never by the
   *  stored `mine` flag (which is true for whoever sent it). */
  from_uid?: string;
  at: string; // ISO timestamp
  mine: boolean;
};

export type Thread = {
  id: string;
  name: string;
  participants: string[];
  /** Stable participant keys (lowercase email). Rules scope thread
   *  read/write to participants; legacy threads without keys are
   *  inaccessible until an admin backfills participant_keys. */
  participant_keys?: string[];
  unread: number;
  online?: boolean;
  messages: ThreadMessage[];
};

export type HostelRoom = {
  id: string;
  block: "A" | "B" | "C";
  floor: number;
  room_number: string;
  capacity: number;
  occupants: string[]; // student ids
};

export type HostelFee = {
  id: string;
  student_id: string;
  room_id: string;
  fee_plan: string; // e.g. "Term (Fall)", "Monthly (Oct)", "Annual"
  rent: number;
  mess: number;
  laundry: number;
  due_date: string; // YYYY-MM-DD
  paid_date?: string; // set once collected
};

export type BusStop = {
  name: string;
  stop_time: string; // e.g. "8:00 AM"
};

export type Route = {
  id: string;
  name: string;
  bus_id?: string;
  driver_name?: string;
  capacity: number; // max students
  stops: BusStop[];
  status: "active" | "delayed";
};

export type RouteAssignment = {
  id: string;
  student_id: string;
  route_id?: string;
  pickup_stop?: string;
  drop_stop?: string;
  monthly_fee: number;
  status: "pending" | "draft" | "assigned" | "conflict";
};

export type VehicleService = {
  date: string; // YYYY-MM-DD
  type: string;
  cost: number;
};

export type Vehicle = {
  id: string;
  vehicle_no: string; // e.g. "BUS-42"
  plate: string;
  status: "active" | "maintenance";
  capacity_seats: number;
  route_id?: string;
  driver_name?: string;
  driver_phone?: string;
  insurance_expiry: string; // YYYY-MM-DD
  permit_expiry: string; // YYYY-MM-DD
  services: VehicleService[];
};

export type SchoolSettings = {
  id: string;
  school_name: string;
  school_address: string;
  timezone: string;
  currency: string;
  primary_color: string;
  fee_clearance_date: string; // "YYYY-MM-DD" cutoff for admit-card issuance; empty = unset
  logo_url: string; // Firebase Storage download URL for the school logo; empty = unset
  school_email?: string;
  school_phone?: string;
  school_website?: string;
  school_motto?: string;
  /** Bank shown on invoices; empty = omit (never the school name). */
  bank_name?: string;
  /** Pass threshold % for report cards. Default 35, editable in Settings. */
  pass_mark?: number;
  /** ID-card validity in months from issue. Default 12. */
  id_card_valid_months?: number;
};

export type FeeItem = {
  name: string;
  kind: string; // e.g. "Tuition Fee", "Transport Fee"
  amount: number;
  frequency: "Monthly" | "Quarterly" | "Annual";
};

export type FeeStructure = {
  id: string;
  class_id: string;
  name: string;
  academic_year: string;
  fees: FeeItem[];
};

export type Exam = {
  id: string;
  name: string; // e.g. "Mid-Term 2026"
  academic_year: string;
};

export type ExamSession = {
  id: string;
  exam_id: string;
  subject_id: string;
  class_ids: string[];
  date: string; // YYYY-MM-DD
  start: string; // "09:00"
  end: string; // "12:00"
  room?: string;
  invigilator?: string;
};

export type Payslip = {
  id: string;
  staff_id: string;
  staff_name: string;
  department: string;
  month: string; // "2024-10"
  basic: number;
  allowances: number;
  deductions: number;
  status: "paid" | "pending";
  payment_date?: string;
  /** True when basic came from the fallback default, not staff.basic_salary. */
  salary_fallback?: boolean;
};

export type TimetableEntry = {
  id: string;
  class_id: string;
  subject_id: string;
  teacher: string; // display-name snapshot; identity is teacher_id
  teacher_id?: string;
  day: string; // "Mon".."Sat"
  start: string; // "08:00"
  end: string; // "08:45"
  room?: string;
};

export const col = {
  students: () => collection(db!, "students"),
  classes: () => collection(db!, "classes"),
  subjects: () => collection(db!, "subjects"),
  marks: () => collection(db!, "marks"),
  attendance: () => collection(db!, "attendance"),
  payments: () => collection(db!, "payments"),
  fee_invoices: () => collection(db!, "fee_invoices"),
  discounts: () => collection(db!, "discounts"),
  late_fees: () => collection(db!, "late_fees"),
  users: () => collection(db!, "users"),
  staff: () => collection(db!, "staff"),
  staff_payroll: () => collection(db!, "staff_payroll"),
  staff_attendance: () => collection(db!, "staff_attendance"),
  leaves: () => collection(db!, "leave_requests"),
  notifications: () => collection(db!, "notifications"),
  assignments: () => collection(db!, "assignments"),
  books: () => collection(db!, "books"),
  loans: () => collection(db!, "loans"),
  announcements: () => collection(db!, "announcements"),
  broadcasts: () => collection(db!, "broadcasts"),
  threads: () => collection(db!, "threads"),
  rooms: () => collection(db!, "rooms"),
  hostel_fees: () => collection(db!, "hostel_fees"),
  routes: () => collection(db!, "routes"),
  route_assignments: () => collection(db!, "route_assignments"),
  vehicles: () => collection(db!, "vehicles"),
  fee_structures: () => collection(db!, "fee_structures"),
  exams: () => collection(db!, "exams"),
  exam_sessions: () => collection(db!, "exam_sessions"),
  payslips: () => collection(db!, "payslips"),
  timetable: () => collection(db!, "timetable"),
  fee_audit_logs: () => collection(db!, "fee_audit_logs"),
  attendance_corrections: () => collection(db!, "attendance_corrections"),
  mark_revisions: () => collection(db!, "mark_revisions"),
  promotion_history: () => collection(db!, "promotion_history"),
  audit_logs: () => collection(db!, "audit_logs"),
  data_requests: () => collection(db!, "data_requests"),
};

export type AuditLog = {
  id: string; action: string; target?: string; detail?: string;
  actor: string; created_at: string;
};
export type DataRequest = {
  id: string; type: "access" | "correction" | "deletion" | "export" | "other";
  message: string; requester_email: string; requester_uid: string;
  status: "pending" | "in_progress" | "completed" | "rejected";
  admin_note?: string; created_at: string; updated_at?: string;
};

/** Append-only admin audit trail. Best-effort: a logging failure must not
 *  undo or block the action it records, but rules bind actor to the caller. */
export async function writeAuditLog(action: string, target = "", detail = "") {
  try {
    const actor = auth?.currentUser?.email ?? "";
    if (!actor) return;
    await setDoc(doc(col.audit_logs()), clean({
      action: action.slice(0, 64), target: target.slice(0, 256),
      detail: detail.slice(0, 1000), actor,
      created_at: new Date().toISOString(),
    }));
  } catch { /* best-effort */ }
}
export async function listAuditLogs(): Promise<AuditLog[]> {
  const snap = await getDocs(query(col.audit_logs(), orderBy("created_at", "desc"), limit(200)));
  return snap.docs.map((d) => ({ ...(d.data() as AuditLog), id: d.id }));
}

/** Recursively strip undefined from plain objects/arrays before a write.
 *  Firestore sentinels (serverTimestamp/deleteField) are class instances and
 *  pass through untouched. Belt-and-braces alongside ignoreUndefinedProperties. */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => stripUndefined(v)) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}

export const clean = stripUndefined;

/** List all docs in a collection, ordered by name when available. */
export async function listDocs<T>(c: ReturnType<typeof col[keyof typeof col]>): Promise<
  (T & { id: string })[]
> {
  const snap = await getDocs(c);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
}

/** Paginated list. Returns { items, lastDoc, hasMore }.
 * Pass `lastDoc` (a QueryDocumentSnapshot from a previous page) to continue.
 */
/** Hard cap so a caller can never request an unbounded page (audit 6.4). */
function clampPageSize(pageSize: number): number {
  return Math.min(200, Math.max(1, Math.floor(pageSize) || 1));
}

export async function listDocsPaginated<T>(
  c: ReturnType<typeof col[keyof typeof col]>,
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: (T & { id: string })[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(c, limit(clampPageSize(pageSize)));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === clampPageSize(pageSize) && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated students (ordered by name). */
export async function listStudentsPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null,
  { includeArchived = false }: { includeArchived?: boolean } = {}
): Promise<{ items: Student[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.students(), orderBy("name"), limit(clampPageSize(pageSize)));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  let items = snap.docs.map((d) => ({ ...(d.data() as Student), id: d.id }));
  if (!includeArchived) {
    items = items.filter((s) => !s.archived);
  }
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === clampPageSize(pageSize) && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated payments (ordered by date desc). */
export async function listPaymentsPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: Payment[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.payments(), orderBy("date", "desc"), limit(clampPageSize(pageSize)));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as Payment), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === clampPageSize(pageSize) && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated invoices (ordered by student_name). */
export async function listInvoicesPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: FeeInvoice[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.fee_invoices(), limit(clampPageSize(pageSize)));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as FeeInvoice), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === clampPageSize(pageSize) && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated attendance (ordered by date desc). */
export async function listAttendancePaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: AttendanceEntry[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.attendance(), orderBy("date", "desc"), limit(clampPageSize(pageSize)));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as AttendanceEntry), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === clampPageSize(pageSize) && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated marks (ordered by student_id). */
export async function listMarksPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: Mark[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.marks(), orderBy("student_id"), limit(clampPageSize(pageSize)));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as Mark), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === clampPageSize(pageSize) && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated staff (ordered by name). */
export async function listStaffPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: Staff[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.staff(), orderBy("name"), limit(clampPageSize(pageSize)));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as Staff), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === clampPageSize(pageSize) && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated books (ordered by title). */
export async function listBooksPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: Book[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.books(), orderBy("title"), limit(clampPageSize(pageSize)));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as Book), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === clampPageSize(pageSize) && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated loans (ordered by issued_date desc). */
export async function listLoansPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: Loan[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.loans(), orderBy("issued_date", "desc"), limit(clampPageSize(pageSize)));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as Loan), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === clampPageSize(pageSize) && !!last;
  return { items, lastDoc: last, hasMore };
}


/** Teacher read-scope fallback (X-27fe3ecf9e): rules deny unscoped teacher
 * lists, so on permission-denied retry scoped to the teacher's assigned
 * classes (assignments are readable for own email). Admin/linked flows use
 * the unscoped query and never reach here. */
export async function ownAssignments(): Promise<{ class_id: string; subject_id?: string; type?: string }[]> {
  const email = auth?.currentUser?.email;
  if (!email) return [];
  const snap = await getDocs(query(col.assignments(), where("email", "==", email)));
  return snap.docs.map((d) => d.data() as { class_id: string; subject_id?: string; type?: string });
}
export function isPermissionDenied(e: unknown): boolean {
  return (e as { code?: string })?.code === "permission-denied";
}

export async function listStudents({ includeArchived = false }: { includeArchived?: boolean } = {}): Promise<Student[]> {
  let docs;
  try {
    docs = (await getDocs(query(col.students(), orderBy("name")))).docs;
  } catch (e) {
    if (!isPermissionDenied(e)) throw e;
    const classIds = [...new Set((await ownAssignments()).map((a) => a.class_id).filter(Boolean))];
    const snaps = await Promise.all(classIds.map((c) => getDocs(query(col.students(), where("class_id", "==", c)))));
    docs = snaps.flatMap((sn) => sn.docs);
  }
  let students = docs.map((d) => ({ ...(d.data() as Student), id: d.id }));
  if (!includeArchived) {
    students = students.filter((s) => !s.archived && !s.graduated);
  }
  return students;
}

export async function listGraduatedStudents(): Promise<Student[]> {
  const snap = await getDocs(query(col.students(), where("graduated", "==", true)));
  return snap.docs
    .map((d) => ({ ...(d.data() as Student), id: d.id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listArchivedStudents(): Promise<Student[]> {
  const snap = await getDocs(query(col.students(), where("archived", "==", true)));
  return snap.docs
    .map((d) => ({ ...(d.data() as Student), id: d.id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Check whether an admission number already exists (excluding a given student id for edits). */
export async function admissionNumberExists(admissionNumber: string, excludeId?: string): Promise<boolean> {
  if (!admissionNumber) return false;
  const snap = await getDocs(
    query(col.students(), where("admission_number", "==", admissionNumber))
  );
  return snap.docs.some((d) => d.id !== excludeId);
}

export async function studentsInClass(classId: string): Promise<Student[]> {
  const q = query(col.students(), where("class_id", "==", classId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ ...(d.data() as Student), id: d.id }))
    .filter((s) => !s.archived && !s.graduated)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listClasses(): Promise<Class[]> {
  const q = query(col.classes(), orderBy("name"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as Class), id: d.id }));
}

export async function listSubjects(): Promise<Subject[]> {
  const q = query(col.subjects(), orderBy("name"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as Subject), id: d.id }));
}

export async function getStudent(id: string): Promise<Student | null> {
  const snap = await getDoc(doc(db!, "students", id));
  return snap.exists() ? ({ ...(snap.data() as Student), id: snap.id } as Student) : null;
}

export async function addStudent(data: Omit<Student, "id">) {
  const ref = doc(col.students());
  await setDoc(ref, clean({ ...data, createdAt: serverTimestamp() }));
  return ref.id;
}

export async function updateStudent(id: string, data: Partial<Student>) {
  await updateDoc(doc(db!, "students", id), clean(data));
}

export async function archiveStudent(id: string) {
  await updateDoc(doc(db!, "students", id), {
    archived: true,
    archivedAt: new Date().toISOString(),
  });
}

export async function restoreStudent(id: string) {
  await updateDoc(doc(db!, "students", id), {
    archived: false,
    archivedAt: deleteField(),
  });
}

/** Mark a student as passed out (graduated). Record is fully preserved. */
export async function graduateStudent(id: string) {
  await updateDoc(doc(db!, "students", id), {
    graduated: true,
    graduatedAt: new Date().toISOString(),
  });
}

/** Return a passed-out student to the active roster. */
export async function restoreGraduate(id: string) {
  await updateDoc(doc(db!, "students", id), {
    graduated: false,
    graduatedAt: deleteField(),
  });
}

/** Hard delete — use only for true data cleanup, not archival. */
/**
 * Best-effort removal of a record's Cloudinary files (photos + identity
 * documents) via the Admin-only server delete mode, so hard deletion does
 * not leave uploaded documents behind. Failures are swallowed: the record
 * deletion proceeds and the audit log notes the file count attempted.
 */
export async function deleteRecordFiles(record: Record<string, unknown>): Promise<number> {
  const urls = Object.entries(record)
    .filter(([k, v]) => k.endsWith("_url") && typeof v === "string" && v)
    .map(([, v]) => v as string)
    .slice(0, 20);
  const user = auth?.currentUser;
  if (!urls.length || !user) return 0;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch("/api/cloudinary/sign", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ deleteUrls: urls }),
    });
    if (!res.ok) return 0;
    const data = (await res.json().catch(() => ({}))) as { deleted?: number };
    return typeof data.deleted === "number" ? data.deleted : 0;
  } catch {
    return 0;
  }
}

export async function deleteStudent(id: string) {
  const snap = await getDoc(doc(db!, "students", id));
  const filesDeleted = snap.exists()
    ? await deleteRecordFiles(snap.data() as Record<string, unknown>)
    : 0;
  await deleteDoc(doc(db!, "students", id));
  await writeAuditLog("student_deleted", id, `files_deleted=${filesDeleted}`);
}

/** Promote a student to a new class. Records history and prevents duplicate promotion. */
export async function promoteStudent(
  studentId: string,
  toClassId: string,
  academicYear: string,
  promotedBy: string
) {
  const student = await getStudent(studentId);
  if (!student) throw new Error("Student not found.");
  if (student.class_id === toClassId) {
    throw new Error("Student is already in the destination class.");
  }
  // Prevent duplicate promotion for the same academic year (any legacy format)
  const histSnap = await getDocs(
    query(col.promotion_history(), where("student_id", "==", studentId))
  );
  const alreadyPromoted = histSnap.docs.some((d) =>
    academicYearsEqual((d.data() as PromotionRecord).academic_year, academicYear)
  );
  if (alreadyPromoted) {
    throw new Error("Student already promoted for this academic year.");
  }

  const batch = writeBatch(db!);
  batch.update(doc(db!, "students", studentId), { class_id: toClassId });

  const revRef = doc(col.promotion_history());
  batch.set(revRef, {
    student_id: studentId,
    student_name: student.name,
    from_class_id: student.class_id,
    to_class_id: toClassId,
    academic_year: normalizeAcademicYear(academicYear) ?? academicYear,
    promoted_by: promotedBy,
    promoted_at: new Date().toISOString(),
  });

  await batch.commit();
}

/**
 * Promote every active student of a class in one batch. Students already
 * promoted this academic year (e.g. individually) are skipped, not failed.
 * ponytail: single batch (500-op Firestore cap ≈ 250 students) — plenty for a class roster.
 */
export async function promoteClass(
  fromClassId: string,
  toClassId: string,
  academicYear: string,
  promotedBy: string
): Promise<{ promoted: number; skipped: number; total: number }> {
  if (fromClassId === toClassId) {
    throw new Error("Destination class must be different from the source class.");
  }
  const roster = await studentsInClass(fromClassId);
  if (roster.length === 0) {
    throw new Error("No students found in the source class.");
  }
  const history = await listPromotionHistory([fromClassId]);
  const batch = writeBatch(db!);
  const promotedAt = new Date().toISOString();
  let promoted = 0;
  let skipped = 0;
  for (const s of roster) {
    if (history.some((h) => h.student_id === s.id && academicYearsEqual(h.academic_year, academicYear))) {
      skipped++;
      continue;
    }
    batch.update(doc(db!, "students", s.id), { class_id: toClassId });
    batch.set(doc(col.promotion_history()), {
      student_id: s.id,
      student_name: s.name,
      from_class_id: fromClassId,
      to_class_id: toClassId,
      academic_year: normalizeAcademicYear(academicYear) ?? academicYear,
      promoted_by: promotedBy,
      promoted_at: promotedAt,
    });
    promoted++;
  }
  if (promoted > 0) await batch.commit();
  return { promoted, skipped, total: roster.length };
}

export async function listPromotionHistory(fromClassIds?: string[]): Promise<PromotionRecord[]> {
  // Teachers pass their class-teacher classes: rules only allow reading
  // history for those classes, and an unfiltered list would be denied.
  if (fromClassIds) {
    if (fromClassIds.length === 0) return [];
    const out: PromotionRecord[] = [];
    for (let i = 0; i < fromClassIds.length; i += 10) {
      const snap = await getDocs(query(
        col.promotion_history(),
        where("from_class_id", "in", fromClassIds.slice(i, i + 10))
      ));
      out.push(...snap.docs.map((d) => ({ ...(d.data() as PromotionRecord), id: d.id })));
    }
    return out.sort((a, b) => (b.promoted_at ?? "").localeCompare(a.promoted_at ?? ""));
  }
  const q = query(col.promotion_history(), orderBy("promoted_at", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as PromotionRecord), id: d.id }));
}

export async function addClass(data: Omit<Class, "id">) {
  const ref = doc(col.classes());
  await setDoc(ref, clean({ ...data, createdAt: serverTimestamp() }));
  return ref.id;
}

export async function updateClass(id: string, data: Partial<Class>) {
  await updateDoc(doc(db!, "classes", id), clean(data));
}

export async function deleteClass(id: string) {
  const students = await getDocs(query(col.students(), where("class_id", "==", id), limit(1)));
  if (!students.empty) throw new Error("This class still has students. Move or archive them before deleting the class.");
  await deleteDoc(doc(db!, "classes", id));
}

export async function addSubject(data: Omit<Subject, "id">) {
  const ref = doc(col.subjects());
  await setDoc(ref, clean(data));
  return ref.id;
}

export async function updateSubject(id: string, data: Partial<Subject>) {
  await updateDoc(doc(db!, "subjects", id), clean(data));
}

export async function deleteSubject(id: string) {
  const marks = await getDocs(query(col.marks(), where("subject_id", "==", id), limit(1)));
  if (!marks.empty) throw new Error("This subject has recorded marks. It cannot be deleted without losing them.");
  await deleteDoc(doc(db!, "subjects", id));
}

/** Convenience: reference classes by id inside students to resolve names. */
export async function classNames(): Promise<Record<string, string>> {
  const classes = await listClasses();
  return Object.fromEntries(classes.map((c) => [c.id, `${c.name} ${c.section}`.trim()]));
}

/** Attendance records for one class on one date. Keyed by student_id. */
export async function attendanceFor(
  classId: string,
  date: string
): Promise<Record<string, AttendanceEntry["status"]>> {
  const q = query(
    col.attendance(),
    where("class_id", "==", classId),
    where("date", "==", date)
  );
  const snap = await getDocs(q);
  const out: Record<string, AttendanceEntry["status"]> = {};
  snap.docs.forEach((d) => {
    const a = d.data() as AttendanceEntry;
    out[a.student_id] = a.status;
  });
  return out;
}

/** Attendance records since a date (inclusive). */
export async function attendanceSince(since: string): Promise<AttendanceEntry[]> {
  const q = query(col.attendance(), where("date", ">=", since), orderBy("date", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as AttendanceEntry), id: d.id }));
}

/** Upsert a student's status for a date. Doc id = `${studentId}_${date}` for idempotency.
 * If `correctedBy` is provided and the status changed, an audit correction record is written.
 */
/** Unique per genuine repeat occurrence, stable across a retry of the
 *  same notify call (the outbox id derives from the event JSON). */
export const occurrence = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Reject a write that pairs a student with a class they are not enrolled
 * in (F-7c70c428b5 / F-7ed380b638). Without this, a teacher authorised for
 * one class could create attendance/marks for another class's student
 * under their own class_id, squatting the deterministic doc and blocking
 * the legitimate teacher. Firestore rules mirror the same binding.
 */
export async function assertStudentInClass(
  studentId: string,
  classId: string,
  { requireActive = false }: { requireActive?: boolean } = {}
): Promise<Student> {
  const student = await getStudent(studentId);
  if (!student) throw new Error("Student not found.");
  if (!classId || student.class_id !== classId) {
    throw new Error("This student is not enrolled in the selected class.");
  }
  if (requireActive && (student.archived || student.graduated)) {
    throw new Error("This student is archived/graduated and not on the active roster.");
  }
  return student;
}

/** Batch form of assertStudentInClass: one fetch per distinct student. */
export async function assertStudentsInClass(
  entries: { student_id: string; class_id: string }[],
  opts: { requireActive?: boolean } = {}
) {
  const pairs = new Map<string, string>();
  for (const e of entries) {
    const prev = pairs.get(e.student_id);
    if (prev !== undefined && prev !== e.class_id) {
      throw new Error("A student appears under two different classes in one save.");
    }
    pairs.set(e.student_id, e.class_id);
  }
  await Promise.all(
    [...pairs].map(([studentId, classId]) => assertStudentInClass(studentId, classId, opts))
  );
}

export async function setAttendance(
  classId: string,
  studentId: string,
  date: string,
  status: AttendanceEntry["status"],
  correctedBy?: string,
  reason?: string
) {
  await assertStudentInClass(studentId, classId, { requireActive: true });
  const ref = doc(col.attendance(), `${studentId}_${date}`);
  const existing = await getDoc(ref);
  const previous = existing.exists() ? (existing.data() as AttendanceEntry).status : undefined;

  await setDoc(ref, { class_id: classId, student_id: studentId, date, status });

  if (status === "absent" && previous !== "absent") {
    notifySafely({ kind: "attendance_absent", date, class_id: classId, student_ids: [studentId], occurrence: occurrence() });
  }

  if (correctedBy && previous !== undefined && previous !== status) {
    await writeAttendanceCorrection({
      student_id: studentId,
      class_id: classId,
      date,
      previous_status: previous,
      new_status: status,
      reason: reason || "Attendance corrected",
      corrected_by: correctedBy,
    });
  }
}

/** Save a whole class roster for one date in a single batch (incl. all-present
 *  days with no prior records), with correction audit entries for changes. */
export async function setClassAttendance(
  classId: string,
  date: string,
  entries: { student_id: string; status: AttendanceEntry["status"] }[],
  correctedBy?: string,
  reason?: string
) {
  // Whole-roster check before any write/notification: one foreign
  // student_id must not create a record (or absent SMS) under this class.
  await assertStudentsInClass(
    entries.map((e) => ({ student_id: e.student_id, class_id: classId })),
    { requireActive: true }
  );
  const existing = await attendanceFor(classId, date);
  const batch = writeBatch(db!);
  for (const e of entries) {
    batch.set(doc(col.attendance(), `${e.student_id}_${date}`), {
      class_id: classId,
      student_id: e.student_id,
      date,
      status: e.status,
    });
    const previous = existing[e.student_id];
    if (correctedBy && previous !== undefined && previous !== e.status) {
      batch.set(doc(col.attendance_corrections()), {
        student_id: e.student_id,
        class_id: classId,
        date,
        previous_status: previous,
        new_status: e.status,
        reason: reason || "Attendance corrected",
        corrected_by: correctedBy,
        corrected_at: new Date().toISOString(),
      });
    }
  }
  await batch.commit();

  const newlyAbsent = entries
    .filter((e) => e.status === "absent" && existing[e.student_id] !== "absent")
    .map((e) => e.student_id);
  if (newlyAbsent.length) {
    notifySafely({ kind: "attendance_absent", date, class_id: classId, student_ids: newlyAbsent, occurrence: occurrence() });
  }
}

export async function writeAttendanceCorrection(data: Omit<AttendanceCorrectionLog, "id">) {
  const ref = doc(col.attendance_corrections());
  await setDoc(ref, {
    ...data,
    corrected_at: new Date().toISOString(),
  });
}

export async function listAttendanceCorrections(): Promise<AttendanceCorrectionLog[]> {
  const q = query(col.attendance_corrections(), orderBy("corrected_at", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as AttendanceCorrectionLog), id: d.id }));
}

export async function listPayments(): Promise<Payment[]> {
  const q = query(col.payments(), orderBy("date", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as Payment), id: d.id }));
}

/** Manual (non-invoice) payment. Invoice payments must go through
 *  recordInvoicePayment so the invoice balance/status stay in sync. */
export async function addPayment(data: Omit<Payment, "id">) {
  if (!Number.isFinite(data.amount) || data.amount <= 0) {
    throw new Error("Payment amount must be greater than zero.");
  }
  if (data.invoice_id) {
    throw new Error("Use recordInvoicePayment for invoice payments.");
  }
  const ref = doc(col.payments());
  await setDoc(ref, clean({ ...data, createdAt: serverTimestamp() }));
  return ref.id;
}

/** Delete a payment; if it was against an invoice, reverse the invoice's
 *  paid amount and status in the same transaction. */
export async function deletePayment(id: string, recordedBy?: string) {
  const payRef = doc(db!, "payments", id);
  await runTransaction(db!, async (tx) => {
    const paySnap = await tx.get(payRef);
    if (!paySnap.exists()) return;
    const payment = paySnap.data() as Payment;
    let invoiceRef = null as ReturnType<typeof doc> | null;
    let invoice: FeeInvoice | null = null;
    let lf: LateFee = { grace_days: 0, penalty_type: "FIXED", penalty_value: 0 };
    if (payment.invoice_id) {
      invoiceRef = doc(db!, "fee_invoices", payment.invoice_id);
      const [invSnap, lfSnap] = await Promise.all([
        tx.get(invoiceRef),
        tx.get(doc(db!, "late_fees", "config")),
      ]);
      if (invSnap.exists()) invoice = { ...(invSnap.data() as FeeInvoice), id: invSnap.id };
      if (lfSnap.exists()) lf = lfSnap.data() as LateFee;
    }
    tx.delete(payRef);
    if (invoice && invoiceRef) {
      const paid = Math.max(0, num(invoice.paid) - num(payment.amount));
      // Status is recomputed from scratch (the stored PAID no longer holds).
      const h = hydrate({ ...invoice, paid, status: invoice.status === "VOID" ? "VOID" : "PENDING" }, todayLocal(), lf);
      tx.update(invoiceRef, { paid, late_fee: h.late_fee, payable: h.payable, status: h.status });
    }
    tx.set(doc(col.fee_audit_logs()), {
      action: "deletion",
      invoice_id: payment.invoice_id,
      student_id: payment.student_id,
      amount: payment.amount,
      recorded_by: recordedBy ?? auth?.currentUser?.email ?? payment.recorded_by ?? "",
      reason: `Deleted payment ${payment.receipt_number ?? id}; invoice balance reversed`,
      created_at: new Date().toISOString(),
    });
  });
}

/** Write an audit entry for a financial operation. */
export async function writeFeeAuditLog(data: Omit<FeeAuditLog, "id">) {
  const ref = doc(col.fee_audit_logs());
  await setDoc(ref, clean({
    ...data,
    created_at: new Date().toISOString(),
  }));
}

export async function listFeeAuditLogs(): Promise<FeeAuditLog[]> {
  const q = query(col.fee_audit_logs(), orderBy("created_at", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as FeeAuditLog), id: d.id }));
}

/** --- Fee & Billing --- */

export async function listInvoices(): Promise<FeeInvoice[]> {
  const snap = await getDocs(col.fee_invoices());
  return snap.docs.map((d) => ({ ...(d.data() as FeeInvoice), id: d.id }));
}

async function getDiscount(studentId: string): Promise<Discount | null> {
  const snap = await getDocs(query(col.discounts(), where("student_id", "==", studentId)));
  const list = snap.docs.map((d) => ({ ...(d.data() as Discount), id: d.id }));
  return list.find((x) => x.active) ?? null;
}

void getDiscount;

export async function listDiscounts(): Promise<Discount[]> {
  const snap = await getDocs(col.discounts());
  return snap.docs.map((d) => ({ ...(d.data() as Discount), id: d.id }));
}

function validateDiscount(data: Pick<Discount, "type" | "value">) {
  if (!Number.isFinite(data.value) || data.value <= 0) throw new Error("Discount value must be greater than zero.");
  if (data.type === "PERCENT" && data.value > 100) throw new Error("A percent discount cannot exceed 100%.");
}

export async function addDiscount(data: Omit<Discount, "id">) {
  validateDiscount(data);
  const ref = doc(col.discounts());
  await setDoc(ref, clean({ ...data, active: data.active ?? true }));
  return ref.id;
}

export async function updateDiscount(id: string, data: Partial<Discount>) {
  if (data.value !== undefined || data.type !== undefined) {
    const snap = await getDoc(doc(db!, "discounts", id));
    const cur = snap.exists() ? (snap.data() as Discount) : null;
    validateDiscount({ type: data.type ?? cur?.type ?? "FIXED", value: data.value ?? cur?.value ?? 0 });
  }
  await updateDoc(doc(db!, "discounts", id), clean(data));
}

export async function deleteDiscount(id: string) {
  await deleteDoc(doc(db!, "discounts", id));
}

export async function getLateFee(): Promise<LateFee> {
  const snap = await getDoc(doc(db!, "late_fees", "config"));
  if (!snap.exists()) return { grace_days: 0, penalty_type: "FIXED", penalty_value: 0 };
  return snap.data() as LateFee;
}

export async function setLateFee(data: LateFee) {
  if (!Number.isFinite(data.grace_days) || data.grace_days < 0) throw new Error("Grace days cannot be negative.");
  if (!Number.isFinite(data.penalty_value) || data.penalty_value < 0) throw new Error("Penalty cannot be negative.");
  if (data.penalty_type === "PERCENT" && data.penalty_value > 100) throw new Error("A percent penalty cannot exceed 100%.");
  await setDoc(doc(db!, "late_fees", "config"), clean(data));
}

/** Late fee owed on `asOf` (YYYY-MM-DD): applies once past due_date + grace. */
function lateFeeFor(inv: Pick<FeeInvoice, "total" | "discount" | "due_date">, asOf: string, lf: LateFee): number {
  const deadline = addDaysToDateString(inv.due_date, Math.max(0, num(lf.grace_days)));
  if (!isDateString(asOf) || asOf <= deadline) return 0;
  const base = Math.max(0, num(inv.total) - num(inv.discount));
  return lf.penalty_type === "PERCENT"
    ? Math.round((base * num(lf.penalty_value)) / 100)
    : num(lf.penalty_value);
}

/** Derive late fee / payable / status from paid + today. Single source of
 *  truth for reads, payment recording and payment deletion. */
export function hydrate(inv: FeeInvoice, today: string, lf: LateFee): FeeInvoice {
  const paid = num(inv.paid);
  const base = Math.max(0, num(inv.total) - num(inv.discount));
  if (inv.status === "VOID") {
    return { ...inv, paid, late_fee: 0, payable: base, status: "VOID" };
  }
  // PAID is terminal: a late fee must never resurrect a settled invoice.
  if (inv.status === "PAID") {
    const lateFee = num(inv.late_fee);
    return { ...inv, paid, late_fee: lateFee, payable: base + lateFee, status: "PAID" };
  }
  const lateFee = lateFeeFor(inv, today, lf);
  const payable = base + lateFee;
  const deadline = addDaysToDateString(inv.due_date, Math.max(0, num(lf.grace_days)));
  let status: FeeInvoiceStatus;
  if (paid >= payable) status = "PAID";
  else if (today > deadline) status = "OVERDUE";
  else if (paid > 0) status = "PARTIAL";
  else status = "PENDING";
  return { ...inv, paid, late_fee: lateFee, payable, status };
}

/**
 * Generate invoices for a class (or one student) for `month` ("YYYY-MM").
 * - Fee structure: the class structure for the academic year containing
 *   `month` (April start, canonical "2026-27"; legacy formats tolerated).
 *   If none matches that year, the most recent earlier structure is used
 *   (legacy schools with a single old structure keep working); a structure
 *   from a future year is never used.
 * - Frequency: Monthly every month, Quarterly in Apr/Jul/Oct/Jan,
 *   Annual in April only. Students with nothing due get no invoice.
 * - Idempotent: deterministic doc id per student+month+structure, and any
 *   existing invoice for that student+month (incl. legacy random-id ones)
 *   is skipped inside a transaction, so re-running never duplicates or
 *   resets a paid invoice.
 */
export async function generateInvoices(classId: string, month: string, studentId?: string): Promise<number> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Month must be YYYY-MM.");
  const targetYear = academicYearForMonth(month);
  const [classSnap, structSnap, students, discountSnap, transportSnap] = await Promise.all([
    getDoc(doc(db!, "classes", classId)),
    getDocs(query(col.fee_structures(), where("class_id", "==", classId))),
    studentId
      ? getStudent(studentId).then((s) => (s ? [s] : []))
      : studentsInClass(classId),
    getDocs(query(col.discounts(), where("active", "==", true))),
    getDocs(col.route_assignments()),
  ]);
  const transportFeeByStudent = new Map<string, number>();
  for (const d of transportSnap.docs) {
    const a = d.data() as RouteAssignment;
    if (a.status === "assigned" && num(a.monthly_fee) > 0) transportFeeByStudent.set(a.student_id, num(a.monthly_fee));
  }
  const klass = classSnap.exists() ? (classSnap.data() as Class) : null;
  const structs = structSnap.docs.map((d) => ({ ...(d.data() as FeeStructure), id: d.id, fees: (d.data() as FeeStructure).fees ?? [] }));
  const targetStart = parseAcademicYearStart(targetYear) ?? 0;
  const struct =
    structs.find((f) => academicYearsEqual(f.academic_year, targetYear)) ??
    structs
      .filter((f) => (parseAcademicYearStart(f.academic_year) ?? Infinity) < targetStart)
      .sort((a, b) => (parseAcademicYearStart(b.academic_year) ?? 0) - (parseAcademicYearStart(a.academic_year) ?? 0))[0] ??
    // Legacy structure with an unparseable year: usable, future-dated is not.
    structs.find((f) => parseAcademicYearStart(f.academic_year) === null);
  if (!struct || !struct.fees.length) return 0;

  const dueFees = feeItemsForMonth(struct.fees, month).filter((f) => num(f.amount) > 0);
  const discounts = discountSnap.docs.map((d) => d.data() as Discount);

  let created = 0;
  const createdInvoiceIds: string[] = [];
  for (const s of students) {
    if (s.archived || s.graduated) continue;
    const transportFee = transportFeeByStudent.get(s.id) ?? 0;
    const items = transportFee > 0 ? [...dueFees, { name: "Transport Fee", amount: transportFee }] : dueFees;
    if (!items.length) continue;
    const total = items.reduce((sum, f) => sum + num(f.amount), 0);
    const dis = discounts.find((d) => d.student_id === s.id);
    const discount = dis
      ? dis.type === "PERCENT"
        ? Math.min(total, Math.round((total * num(dis.value)) / 100))
        : Math.min(num(dis.value), total)
      : 0;
    const ref = doc(col.fee_invoices(), invoiceIdFor(s.id, month, struct.id));
    // Legacy random-id invoices for this student+month also block creation.
    const sameMonth = await getDocs(
      query(col.fee_invoices(), where("student_id", "==", s.id), where("month", "==", month))
    );
    if (!sameMonth.empty) continue;
    const made = await runTransaction(db!, async (tx) => {
      const existing = await tx.get(ref);
      if (existing.exists()) return false;
      tx.set(ref, {
        student_id: s.id,
        student_name: s.name,
        class_id: classId,
        class_name: klass ? `${klass.name}${klass.section ? ` - ${klass.section}` : ""}` : "",
        academic_year: targetYear,
        month,
        fee_structure_id: struct.id,
        fee_items: items.map((f) => ({ name: f.name, amount: num(f.amount) })),
        total,
        discount,
        late_fee: 0,
        payable: total - discount,
        paid: 0,
        due_date: dueDateForMonth(month, 10),
        status: "PENDING",
      });
      return true;
    });
    if (made) {
      created++;
      createdInvoiceIds.push(ref.id);
    }
  }
  if (createdInvoiceIds.length) {
    notifySafely({ kind: "fee_invoice", invoice_ids: createdInvoiceIds, occurrence: occurrence() });
  }
  return created;
}

/** List invoices, optionally filtered, with OVERDUE/late-fee derived from today.
 *  Scoped with a where clause when month or class is given. */
export async function listInvoicesHydrated(month?: string, classId?: string, status?: string): Promise<FeeInvoice[]> {
  const scoped = month
    ? query(col.fee_invoices(), where("month", "==", month))
    : classId
      ? query(col.fee_invoices(), where("class_id", "==", classId))
      : col.fee_invoices();
  const [snap, lf] = await Promise.all([getDocs(scoped), getLateFee()]);
  const today = todayLocal();
  return snap.docs
    .map((d) => hydrate({ ...(d.data() as FeeInvoice), id: d.id }, today, lf))
    .filter((i) => (!month || i.month === month) && (!classId || i.class_id === classId) && (!status || i.status === status))
    .sort((a, b) => a.student_name.localeCompare(b.student_name));
}

/** One student's invoices, hydrated — for the My Fees portal (no download-all). */
export async function listInvoicesForStudent(studentId: string): Promise<FeeInvoice[]> {
  const [snap, lf] = await Promise.all([
    getDocs(query(col.fee_invoices(), where("student_id", "==", studentId))),
    getLateFee(),
  ]);
  const today = todayLocal();
  return snap.docs
    .map((d) => hydrate({ ...(d.data() as FeeInvoice), id: d.id }, today, lf))
    .sort((a, b) => b.month.localeCompare(a.month));
}

/**
 * Record a payment against an invoice in one transaction: validates
 * 0 < amount <= balance (incl. late fee as of the payment date), updates
 * paid/late_fee/payable/status, writes the payment + audit log, and issues
 * a sequential receipt number from a counter doc (no random collisions).
 * A repeated transaction_ref for the same invoice is rejected as a duplicate.
 */
export async function recordInvoicePayment(
  invoiceId: string,
  amount: number,
  method: string,
  date: string,
  transactionRef?: string,
  recordedBy?: string
): Promise<string> {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Payment amount must be greater than zero.");
  }
  if (!isDateString(date)) throw new Error("Payment date must be YYYY-MM-DD.");
  const invoiceRef = doc(db!, "fee_invoices", invoiceId);
  const counterRef = doc(db!, "counters", "receipts");
  // Deterministic payment id when a transaction ref is supplied: a retry
  // with the same ref hits the same doc inside the transaction.
  const paymentRef = transactionRef
    ? doc(col.payments(), `pay_${invoiceId}_${transactionRef}`.replace(/[^A-Za-z0-9._-]/g, "_"))
    : doc(col.payments());
  return runTransaction(db!, async (tx) => {
    const [invSnap, lfSnap, counterSnap, paySnap] = await Promise.all([
      tx.get(invoiceRef),
      tx.get(doc(db!, "late_fees", "config")),
      tx.get(counterRef),
      tx.get(paymentRef),
    ]);
    if (transactionRef && paySnap.exists()) {
      throw new Error("A payment with this transaction reference already exists for this invoice.");
    }
    if (!invSnap.exists()) throw new Error("Invoice not found.");
    const invoice = { ...(invSnap.data() as FeeInvoice), id: invSnap.id };
    const lf: LateFee = lfSnap.exists()
      ? (lfSnap.data() as LateFee)
      : { grace_days: 0, penalty_type: "FIXED", penalty_value: 0 };


    if (invoice.status === "VOID") throw new Error("This invoice is void and cannot take payments.");
    const before = hydrate(invoice, date, lf);
    const balance = before.payable - before.paid;
    if (balance <= 0) throw new Error("This invoice is already fully paid.");
    if (amount > balance) {
      throw new Error(`Amount exceeds the outstanding balance of रु${balance.toLocaleString("en-IN")} (including late fees).`);
    }

    const seq = num(counterSnap.exists() ? (counterSnap.data() as { seq?: number }).seq : 0) + 1;
    const receipt = `RCT-${date.replace(/-/g, "")}-${String(seq).padStart(6, "0")}`;
    const paid = before.paid + amount;
    const after = hydrate({ ...invoice, paid }, date, lf);

    tx.set(counterRef, { seq }, { merge: true });
    tx.set(paymentRef, clean({
      student_id: invoice.student_id,
      description: `Fee payment · ${invoice.month} · ${invoice.student_name}`,
      amount,
      date,
      method,
      invoice_id: invoiceId,
      receipt_number: receipt,
      transaction_ref: transactionRef,
      recorded_by: recordedBy,
      createdAt: serverTimestamp(),
    }));
    tx.update(invoiceRef, {
      paid,
      late_fee: after.late_fee,
      payable: after.payable,
      status: after.status,
    });
    tx.set(doc(col.fee_audit_logs()), {
      action: "payment",
      invoice_id: invoiceId,
      student_id: invoice.student_id,
      amount,
      recorded_by: recordedBy ?? auth?.currentUser?.email ?? "",
      reason: `Fee payment recorded via receipt ${receipt}`,
      created_at: new Date().toISOString(),
    });
    return receipt;
  });
}

export async function getInvoice(id: string): Promise<FeeInvoice | null> {
  const snap = await getDoc(doc(db!, "fee_invoices", id));
  return snap.exists() ? ({ ...(snap.data() as FeeInvoice), id: snap.id } as FeeInvoice) : null;
}

export async function deleteInvoice(id: string) {
  await deleteDoc(doc(db!, "fee_invoices", id));
}
