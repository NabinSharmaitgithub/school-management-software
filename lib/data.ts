import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  getDoc,
  query,
  orderBy,
  where,
  limit,
  startAfter,
  serverTimestamp,
  deleteField,
  writeBatch,
  runTransaction,
  arrayUnion,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { dispatchNotification, notifySafely } from "@/lib/notification-client";
import type { DispatchSummary } from "@/lib/notification-client";
import {
  addDaysToDateString,
  academicYearForMonth,
  academicYearsEqual,
  dueDateForMonth,
  feeItemsForMonth,
  invoiceIdFor,
  isDateString,
  normalizeAcademicYear,
  num,
  parseAcademicYearStart,
  todayLocal,
} from "@/lib/utils";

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

const col = {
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
};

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

const clean = stripUndefined;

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
export async function listDocsPaginated<T>(
  c: ReturnType<typeof col[keyof typeof col]>,
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: (T & { id: string })[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(c, limit(pageSize));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === pageSize && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated students (ordered by name). */
export async function listStudentsPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null,
  { includeArchived = false }: { includeArchived?: boolean } = {}
): Promise<{ items: Student[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.students(), orderBy("name"), limit(pageSize));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  let items = snap.docs.map((d) => ({ ...(d.data() as Student), id: d.id }));
  if (!includeArchived) {
    items = items.filter((s) => !s.archived);
  }
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === pageSize && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated payments (ordered by date desc). */
export async function listPaymentsPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: Payment[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.payments(), orderBy("date", "desc"), limit(pageSize));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as Payment), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === pageSize && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated invoices (ordered by student_name). */
export async function listInvoicesPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: FeeInvoice[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.fee_invoices(), limit(pageSize));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as FeeInvoice), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === pageSize && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated attendance (ordered by date desc). */
export async function listAttendancePaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: AttendanceEntry[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.attendance(), orderBy("date", "desc"), limit(pageSize));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as AttendanceEntry), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === pageSize && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated marks (ordered by student_id). */
export async function listMarksPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: Mark[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.marks(), orderBy("student_id"), limit(pageSize));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as Mark), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === pageSize && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated staff (ordered by name). */
export async function listStaffPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: Staff[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.staff(), orderBy("name"), limit(pageSize));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as Staff), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === pageSize && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated books (ordered by title). */
export async function listBooksPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: Book[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.books(), orderBy("title"), limit(pageSize));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as Book), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === pageSize && !!last;
  return { items, lastDoc: last, hasMore };
}

/** Paginated loans (ordered by issued_date desc). */
export async function listLoansPaginated(
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot | null
): Promise<{ items: Loan[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const baseQuery = query(col.loans(), orderBy("issued_date", "desc"), limit(pageSize));
  const q = lastDoc ? query(baseQuery, startAfter(lastDoc)) : baseQuery;
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as Loan), id: d.id }));
  const last = snap.docs[snap.docs.length - 1] ?? null;
  const hasMore = snap.docs.length === pageSize && !!last;
  return { items, lastDoc: last, hasMore };
}

export async function listStudents({ includeArchived = false }: { includeArchived?: boolean } = {}): Promise<Student[]> {
  const q = query(col.students(), orderBy("name"));
  const snap = await getDocs(q);
  let students = snap.docs.map((d) => ({ ...(d.data() as Student), id: d.id }));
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
export async function deleteStudent(id: string) {
  await deleteDoc(doc(db!, "students", id));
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
  const history = await listPromotionHistory();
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

export async function listPromotionHistory(): Promise<PromotionRecord[]> {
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
const occurrence = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export async function setAttendance(
  classId: string,
  studentId: string,
  date: string,
  status: AttendanceEntry["status"],
  correctedBy?: string,
  reason?: string
) {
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
function hydrate(inv: FeeInvoice, today: string, lf: LateFee): FeeInvoice {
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

export async function listUsers(): Promise<UserRecord[]> {
  const snap = await getDocs(col.users());
  return snap.docs.map((d) => ({ ...(d.data() as UserRecord), id: d.id }));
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
  await updateDoc(doc(col.users(), id), { role });
}
/** Delete the provisioned profile record. The Firebase Auth account itself
 *  must be disabled/deleted in the Firebase Console. */
export async function deleteUserRecord(id: string) {
  await deleteDoc(doc(col.users(), id));
}


/** Resolve student names to a map of id → name for displays. */
export async function studentNames(): Promise<Record<string, string>> {
  const students = await listStudents();
  return Object.fromEntries(students.map((s) => [s.id, s.name]));
}

export async function listMarks(): Promise<Mark[]> {
  const q = query(col.marks(), orderBy("student_id"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as Mark), id: d.id }));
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
  const batch = writeBatch(db!);
  batch.update(doc(db!, "marks", id), clean(data));
  const revRef = doc(col.mark_revisions());
  batch.set(revRef, clean({
    mark_id: id,
    student_id: cur.student_id,
    subject_id: cur.subject_id,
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

export async function listStaff(): Promise<Staff[]> {
  const q = query(col.staff(), orderBy("name"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as Staff), id: d.id }));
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
  return snap.exists() ? ({ ...(snap.data() as Staff), id: snap.id } as Staff) : null;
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
  await setDoc(ref, clean({ ...data, createdAt: serverTimestamp() }));
  return ref.id;
}

export async function updateStaff(id: string, data: Partial<Staff>) {
  await updateDoc(doc(db!, "staff", id), clean(data));
}

export async function deleteStaff(id: string) {
  await deleteDoc(doc(db!, "staff", id));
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
}

/** Upload to Cloudinary (signed via authenticated server route). */
async function uploadToCloudinary(file: File, folder: string): Promise<string> {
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
  const { cloudName, apiKey, timestamp, signature, public_id } = await res.json();

  const form = new FormData();
  form.append("file", file);
  form.append("api_key", apiKey);
  form.append("timestamp", String(timestamp));
  form.append("signature", signature);
  form.append("public_id", public_id);
  form.append("folder", folder);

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
  const snap = await getDocs(col.attendance());
  return snap.docs.map((d) => ({ ...(d.data() as AttendanceEntry), id: d.id }));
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
  const snap = await getDocs(col.assignments());
  return snap.docs.map((d) => ({ ...(d.data() as Assignment), id: d.id }));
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