/**
 * Notification domain: categories, templates, recipient resolution,
 * preferences and SMS text helpers. Pure and dependency-free so it can be
 * unit-tested and shared by client, server routes and UI.
 *
 * Delivery itself is server-only (see lib/server/notifications.ts): provider
 * secrets never reach the browser, and delivery status can never be forged
 * by a client.
 */

export type NotificationCategory =
  | "attendance"
  | "fee"
  | "results"
  | "broadcast"
  | "leave"
  | "system";

export type NotificationChannel = "inapp" | "push" | "sms";

export const NOTIFICATION_CATEGORIES: {
  key: NotificationCategory;
  label: string;
  description: string;
}[] = [
  { key: "attendance", label: "Attendance alerts", description: "When a student is marked absent" },
  { key: "fee", label: "Fee reminders", description: "New invoices, due-soon and overdue fees" },
  { key: "results", label: "Results", description: "When marks / report cards are published" },
  { key: "broadcast", label: "School broadcasts", description: "Notices sent to your class or role" },
  { key: "leave", label: "Leave updates", description: "Leave approved or rejected (staff)" },
  { key: "system", label: "System", description: "Account and test messages" },
];

export const CATEGORY_LABELS = Object.fromEntries(
  NOTIFICATION_CATEGORIES.map((c) => [c.key, c.label])
) as Record<NotificationCategory, string>;

export const CATEGORY_DESCRIPTIONS = Object.fromEntries(
  NOTIFICATION_CATEGORIES.map((c) => [c.key, c.description])
) as Record<NotificationCategory, string>;

export type ChannelPrefs = { push: boolean; sms: boolean };
export type NotificationPreferences = {
  push_enabled: boolean;
  sms_enabled: boolean;
  categories: Partial<Record<NotificationCategory, Partial<ChannelPrefs>>>;
};

/** Sensible defaults: push on (only ever sent to devices that opted in),
 *  SMS on for the categories guardians actually act on. Broadcast SMS is
 *  opt-in per send in the UI because it costs money per recipient. */
export const DEFAULT_PREFERENCES: NotificationPreferences = {
  push_enabled: true,
  sms_enabled: true,
  categories: {
    attendance: { push: true, sms: true },
    fee: { push: true, sms: true },
    results: { push: true, sms: true },
    broadcast: { push: true, sms: true },
    leave: { push: true, sms: true },
    system: { push: true, sms: false },
  },
};

export function mergePreferences(
  stored: Partial<NotificationPreferences> | null | undefined
): NotificationPreferences {
  const categories: NotificationPreferences["categories"] = {};
  for (const c of NOTIFICATION_CATEGORIES) {
    categories[c.key] = {
      ...DEFAULT_PREFERENCES.categories[c.key],
      ...(stored?.categories?.[c.key] ?? {}),
    };
  }
  return {
    push_enabled: stored?.push_enabled ?? DEFAULT_PREFERENCES.push_enabled,
    sms_enabled: stored?.sms_enabled ?? DEFAULT_PREFERENCES.sms_enabled,
    categories,
  };
}

/** School-wide switches (settings/notifications doc). Missing = enabled. */
export type SchoolNotificationSettings = {
  enabled?: boolean;
  channels?: Partial<Record<"push" | "sms", boolean>>;
  categories?: Partial<Record<NotificationCategory, Partial<ChannelPrefs>>>;
};

export function channelAllowed(
  prefs: NotificationPreferences,
  school: SchoolNotificationSettings | null | undefined,
  category: NotificationCategory,
  channel: "push" | "sms"
): boolean {
  if (school?.enabled === false) return false;
  if (school?.channels?.[channel] === false) return false;
  if (school?.categories?.[category]?.[channel] === false) return false;
  if (channel === "push" && !prefs.push_enabled) return false;
  if (channel === "sms" && !prefs.sms_enabled) return false;
  const cat = prefs.categories[category]?.[channel];
  if (cat !== undefined) return cat;
  return DEFAULT_PREFERENCES.categories[category]?.[channel] ?? true;
}

// ---------- phone numbers (Nepal) ----------

/**
 * Normalise a Nepal mobile to E.164 (+97798XXXXXXXX) or return null.
 * Accepts 98XXXXXXXX / 97XXXXXXXX, 977…, +977…, with spaces/dashes.
 * Landlines and short numbers are rejected: SMS providers cannot deliver
 * to them and silently queuing them would waste credits.
 */
export function normalizeNepalPhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let digits = input.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.startsWith("977")) digits = digits.slice(3);
  if (/^9[78]\d{8}$/.test(digits)) return `+977${digits}`;
  return null;
}

/** 10-digit local form Nepal SMS providers expect (98XXXXXXXX). */
export function nepalLocalPhone(e164: string): string {
  return e164.replace(/^\+977/, "");
}

export function maskPhone(e164: string): string {
  const local = nepalLocalPhone(e164);
  return local.length === 10 ? `+977 ${local.slice(0, 2)}••••${local.slice(-3)}` : "••••";
}

// ---------- SMS segments / cost awareness ----------

const GSM7 =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXT = "^{}\\[~]|€";

/** Segments a message will be billed as: GSM-7 160/153, Unicode 70/67. */
export function smsSegments(text: string): { segments: number; unicode: boolean; units: number } {
  let units = 0;
  let unicode = false;
  for (const ch of text) {
    if (GSM7.includes(ch)) units += 1;
    else if (GSM7_EXT.includes(ch)) units += 2;
    else {
      unicode = true;
      break;
    }
  }
  if (unicode) {
    // UTF-16 code units (surrogate pairs count as 2, as providers bill).
    units = text.length;
    return { segments: units <= 70 ? 1 : Math.ceil(units / 67), unicode, units };
  }
  return { segments: units <= 160 ? 1 : Math.ceil(units / 153), unicode, units };
}

// ---------- templates ----------

export type NotificationMessage = { title: string; body: string; href: string };

const money = (n: unknown) =>
  `NPR ${Number(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

export const templates = {
  attendanceAbsent(p: { studentName: string; date: string; schoolName?: string }): NotificationMessage {
    return {
      title: "Student absent today",
      body: `${p.studentName} was marked absent on ${p.date}. Please contact the school office if this is unexpected.${p.schoolName ? ` — ${p.schoolName}` : ""}`,
      href: "/dashboard/my-attendance",
    };
  },
  feeInvoice(p: { studentName: string; amount: number; dueDate: string; month?: string }): NotificationMessage {
    return {
      title: "New fee invoice",
      body: `A fee invoice of ${money(p.amount)} for ${p.studentName}${p.month ? ` (${p.month})` : ""} is due by ${p.dueDate}.`,
      href: "/dashboard/my-fees",
    };
  },
  feeDueSoon(p: { studentName: string; amount: number; dueDate: string }): NotificationMessage {
    return {
      title: "Fee due soon",
      body: `${money(p.amount)} for ${p.studentName} is due by ${p.dueDate}. Please pay before the due date to avoid a late fee.`,
      href: "/dashboard/my-fees",
    };
  },
  feeOverdue(p: { studentName: string; amount: number; dueDate: string }): NotificationMessage {
    return {
      title: "Fee overdue",
      body: `${money(p.amount)} for ${p.studentName} was due on ${p.dueDate} and is still outstanding. Please contact the school office.`,
      href: "/dashboard/my-fees",
    };
  },
  resultsPublished(p: { studentName: string; examTerm: string }): NotificationMessage {
    return {
      title: "Results published",
      body: `Results for ${p.studentName} (${p.examTerm}) have been published. Sign in to the portal to view the report card.`,
      href: "/dashboard/report-cards",
    };
  },
  leaveDecision(p: { status: "approved" | "rejected"; startDate: string; endDate: string }): NotificationMessage {
    return {
      title: `Leave ${p.status}`,
      body: `Your leave request for ${p.startDate} to ${p.endDate} has been ${p.status}.`,
      href: "/dashboard/staff",
    };
  },
  broadcast(p: { title: string; body: string }): NotificationMessage {
    return { title: p.title, body: p.body, href: "/dashboard/communications" };
  },
  test(p: { schoolName?: string }): NotificationMessage {
    return {
      title: "Test notification",
      body: `This is a test from ${p.schoolName || "your school"} portal. Notifications are working.`,
      href: "/dashboard/my-account",
    };
  },
};

/** SMS text: title + body, trimmed to a sane provider length. */
export function smsText(msg: NotificationMessage, maxChars = 480): string {
  const text = `${msg.title}: ${msg.body}`.replace(/\s+/g, " ").trim();
  return text.length <= maxChars ? text : `${text.slice(0, maxChars - 1)}…`;
}

// ---------- recipients ----------

export type Recipient = {
  /** Stable identity for dedupe: uid, email, student id or phone. */
  key: string;
  uid?: string;
  email?: string;
  role?: string;
  name?: string;
  student_id?: string;
  staff_id?: string;
  phone?: string; // E.164
};

export type AudienceSpec = {
  student_ids?: string[];
  class_ids?: string[];
  roles?: string[];
  staff_ids?: string[];
  user_emails?: string[];
  /** Guardians + student accounts for the students (default true for student audiences). */
  include_guardians?: boolean;
};

export type DirectoryUser = {
  id: string;
  email?: string;
  role?: string;
  student_id?: string;
  student_ids?: string[];
  staff_id?: string;
  name?: string;
};
export type DirectoryStudent = {
  id: string;
  name?: string;
  class_id?: string;
  email?: string;
  phone?: string;
  guardian?: string;
  archived?: boolean;
  graduated?: boolean;
};
export type DirectoryStaff = {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
  status?: string;
};

const lower = (s?: string) => (s ?? "").trim().toLowerCase();

/**
 * Resolve an audience to concrete recipients from directory snapshots.
 * Guardians are reached two ways: a provisioned Parent account linked to
 * the student (push + in-app), and the phone on the student record (SMS —
 * in this data model that is the guardian contact number). A recipient
 * found through several routes is merged, never duplicated.
 */
export function resolveRecipients(
  audience: AudienceSpec,
  dir: { users: DirectoryUser[]; students: DirectoryStudent[]; staff: DirectoryStaff[] }
): Recipient[] {
  const byKey = new Map<string, Recipient>();
  const add = (r: Recipient) => {
    const existing =
      byKey.get(r.key) ??
      [...byKey.values()].find(
        (x) =>
          (r.email && lower(x.email) === lower(r.email)) ||
          (r.phone && x.phone === r.phone && x.student_id === r.student_id)
      );
    if (existing) {
      Object.assign(existing, {
        uid: existing.uid ?? r.uid,
        email: existing.email ?? r.email,
        role: existing.role ?? r.role,
        name: existing.name ?? r.name,
        student_id: existing.student_id ?? r.student_id,
        staff_id: existing.staff_id ?? r.staff_id,
        phone: existing.phone ?? r.phone,
      });
      return;
    }
    byKey.set(r.key, { ...r });
  };

  const studentIds = new Set<string>(audience.student_ids ?? []);
  for (const classId of audience.class_ids ?? []) {
    for (const s of dir.students) {
      if (s.class_id === classId && !s.archived && !s.graduated) studentIds.add(s.id);
    }
  }

  const includeGuardians = audience.include_guardians !== false;
  for (const studentId of studentIds) {
    const student = dir.students.find((s) => s.id === studentId);
    // Provisioned accounts linked to this student (Parent + Student).
    for (const u of dir.users) {
      const linked =
        u.student_id === studentId || (u.student_ids ?? []).includes(studentId);
      if (!linked) continue;
      if (u.role === "Parent" && !includeGuardians) continue;
      add({
        key: u.id,
        uid: u.id,
        email: u.email,
        role: u.role,
        name: u.name,
        student_id: studentId,
      });
    }
    if (student && includeGuardians) {
      const phone = normalizeNepalPhone(student.phone) ?? undefined;
      if (phone) {
        // Merge into the linked Parent account when there is one, so the
        // parent's SMS opt-out and preferences govern the guardian number.
        const parent = [...byKey.values()].find(
          (x) => x.student_id === studentId && x.role === "Parent"
        );
        if (parent) {
          parent.phone = parent.phone ?? phone;
          parent.name = parent.name ?? student.guardian;
        } else {
          add({
            key: `guardian:${studentId}`,
            role: "Parent",
            name: student.guardian,
            student_id: studentId,
            phone,
          });
        }
      }
    }
  }

  for (const role of audience.roles ?? []) {
    for (const u of dir.users) {
      if (u.role !== role) continue;
      const staffRec = dir.staff.find((s) => lower(s.email) === lower(u.email));
      add({
        key: u.id,
        uid: u.id,
        email: u.email,
        role: u.role,
        name: u.name ?? staffRec?.name,
        student_id: u.student_id,
        staff_id: u.staff_id ?? staffRec?.id,
        phone: normalizeNepalPhone(staffRec?.phone) ?? undefined,
      });
    }
    // Staff without a provisioned account can still get SMS.
    if (role === "Teacher" || role === "Admin") {
      for (const s of dir.staff) {
        if (s.status === "inactive") continue;
        if (dir.users.some((u) => lower(u.email) === lower(s.email) && s.email)) continue;
        const phone = normalizeNepalPhone(s.phone) ?? undefined;
        if (phone) add({ key: `staff:${s.id}`, role, name: s.name, staff_id: s.id, phone });
      }
    }
  }

  for (const staffId of audience.staff_ids ?? []) {
    const s = dir.staff.find((x) => x.id === staffId);
    const u = dir.users.find(
      (x) => x.staff_id === staffId || (s?.email && lower(x.email) === lower(s.email))
    );
    add({
      key: u?.id ?? `staff:${staffId}`,
      uid: u?.id,
      email: u?.email ?? s?.email,
      role: u?.role ?? "Teacher",
      name: s?.name ?? u?.name,
      staff_id: staffId,
      phone: normalizeNepalPhone(s?.phone) ?? undefined,
    });
  }

  for (const email of audience.user_emails ?? []) {
    const u = dir.users.find((x) => lower(x.email) === lower(email));
    if (u) {
      const staffRec = dir.staff.find((s) => lower(s.email) === lower(u.email));
      add({
        key: u.id, uid: u.id, email: u.email, role: u.role, name: u.name,
        student_id: u.student_id, staff_id: u.staff_id ?? staffRec?.id,
        phone: normalizeNepalPhone(staffRec?.phone) ?? undefined,
      });
    } else if (email.includes("@")) {
      add({ key: `email:${lower(email)}`, email: lower(email) });
    }
  }

  return [...byKey.values()];
}

// ---------- dedupe ----------

/** Deterministic, Firestore-id-safe dedupe key for an event + recipient. */
export function dedupeKey(parts: (string | number | undefined | null)[]): string {
  const raw = parts.filter((p) => p !== undefined && p !== null && p !== "").join(":");
  // FNV-1a hash keeps ids short while staying deterministic across retries.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i++) {
    h1 = Math.imul(h1 ^ raw.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ raw.charCodeAt(raw.length - 1 - i), 0x811c9dc5) >>> 0;
  }
  const slug = raw.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  return `${slug}-${h1.toString(16)}${h2.toString(16)}`;
}
