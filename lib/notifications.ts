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
    system: { push: true, sms: true },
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
  /** Guardian numbers opted out of SMS by the office (e.g. a STOP reply
   *  relayed to staff). E.164 or local form; compared normalised. This is
   *  the opt-out path for guardians who have no portal account. */
  sms_opt_out_phones?: string[];
};

/** True when this phone is on the office-managed SMS opt-out list. */
export function isPhoneOptedOut(
  phone: string | null | undefined,
  optOuts: string[] | null | undefined
): boolean {
  const target = normalizeNepalPhone(phone ?? "");
  if (!target || !optOuts?.length) return false;
  return optOuts.some((o) => normalizeNepalPhone(o) === target);
}

/**
 * Split school settings for storage: switches live in the provisioned-
 * readable settings/notifications doc, guardian opt-out phone numbers in
 * the admin-only settings/notifications_private doc (F-8b653ee5b4). The
 * public half never carries sms_opt_out_phones.
 */
export function splitSchoolNotificationSettings(s: SchoolNotificationSettings): {
  publicSettings: Omit<SchoolNotificationSettings, "sms_opt_out_phones">;
  privateSettings: { sms_opt_out_phones: string[] } | null;
} {
  const { sms_opt_out_phones, ...publicSettings } = s;
  return {
    publicSettings,
    privateSettings:
      sms_opt_out_phones === undefined ? null : { sms_opt_out_phones },
  };
}

/**
 * Recombine the public switches doc with the private opt-out doc.
 * `legacyOptOutFallback` (server-side only) also honours opt-outs still
 * stored in the old public doc so existing opt-outs keep blocking SMS
 * until they are migrated; the client must not read them back from the
 * provisioned-readable doc.
 */
export function mergeSchoolNotificationSettings(
  publicSettings: SchoolNotificationSettings | null | undefined,
  privateSettings: SchoolNotificationSettings | null | undefined,
  opts: { legacyOptOutFallback?: boolean } = {}
): SchoolNotificationSettings {
  const phones: string[] = [];
  const seen = new Set<string>();
  const addPhones = (list: string[] | undefined) => {
    for (const phone of list ?? []) {
      const key = normalizeNepalPhone(phone) ?? phone;
      if (!seen.has(key)) {
        seen.add(key);
        phones.push(phone);
      }
    }
  };
  addPhones(privateSettings?.sms_opt_out_phones);
  if (opts.legacyOptOutFallback) addPhones(publicSettings?.sms_opt_out_phones);
  const { sms_opt_out_phones: _legacy, ...rest } = publicSettings ?? {};
  return { ...rest, sms_opt_out_phones: phones };
}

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

/** Hard SMS length cap (chars) before segment-aware truncation. */
export const SMS_MAX_CHARS = 480;

/** SMS text: title + body, trimmed to a sane provider length. */
export const SMS_OPT_OUT_LINE = "Stop SMS: contact school office.";
export function smsText(msg: NotificationMessage, maxChars = SMS_MAX_CHARS): string {
  const base = `${msg.title}: ${msg.body}`.replace(/\s+/g, " ").trim();
  const text = `${base} ${SMS_OPT_OUT_LINE}`;
  if (text.length <= maxChars) return text;
  // Keep the opt-out line intact when truncating a long broadcast.
  const room = Math.max(0, maxChars - SMS_OPT_OUT_LINE.length - 2);
  return `${base.slice(0, room)}… ${SMS_OPT_OUT_LINE}`;
}

/**
 * Truncate an SMS text to a segment budget (cost awareness): a 480-char
 * Nepali message is ~8 billed segments, so length alone does not bound
 * cost. The full text still reaches recipients in-app/push.
 */
export function truncateSmsToSegments(text: string, maxSegments: number): string {
  if (maxSegments < 1) return "";
  if (smsSegments(text).segments <= maxSegments) return text;
  let out = text;
  while (out.length > 1 && smsSegments(`${out}…`).segments > maxSegments) {
    // Drop ~10% at a time so long texts converge in a few checks.
    out = out.slice(0, Math.max(1, Math.floor(out.length * 0.9)));
  }
  return `${out.trimEnd()}…`;
}

export type NotificationEventKind =
  | "attendance_absent"
  | "fee_invoice"
  | "fee_reminders"
  | "results_published"
  | "leave_decision"
  | "broadcast"
  | "test";

export function categoryForEventKind(kind: NotificationEventKind): NotificationCategory {
  switch (kind) {
    case "attendance_absent":
      return "attendance";
    case "fee_invoice":
    case "fee_reminders":
      return "fee";
    case "results_published":
      return "results";
    case "leave_decision":
      return "leave";
    case "broadcast":
      return "broadcast";
    case "test":
      return "system";
  }
}

/**
 * Deep link a recipient of this role can actually open. Template hrefs
 * point at staff pages (my-attendance is the teacher's own register,
 * report-cards/communications are staff-only in nav), so Parent/Student
 * recipients get the dashboard / my-fees instead of a restricted bounce.
 */
export function hrefForRole(
  category: NotificationCategory,
  role: string | null | undefined,
  fallback: string
): string {
  if (role === "Parent" || role === "Student") {
    if (category === "fee") return "/dashboard/my-fees";
    if (category === "system") return "/dashboard/my-account";
    return "/dashboard";
  }
  if (role === "Teacher") {
    if (category === "attendance") return "/dashboard/attendance";
    if (category === "results") return "/dashboard/marks";
    if (category === "leave") return "/dashboard/staff";
    if (category === "fee") return "/dashboard";
  }
  return fallback;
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
  /** Direct phone recipients (admin test-send to an entered number only;
   *  the route layer never accepts this from a broadcast audience). */
  phones?: string[];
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
  /** Staff designation as stored on the staff record (`role` field,
   *  e.g. "Teacher", "Administrator"); `designation` accepted as alias. */
  role?: string;
  designation?: string;
};

/**
 * Whether an unprovisioned staff record may join a role broadcast
 * (F-368201cc47). Admin: never — an Admin audience is provisioned Admin
 * accounts only, so admin-addressed content is not texted to staff who
 * merely have a phone on file. Teacher: only a teaching designation
 * ("Teacher", "Mathematics Teacher", "Head Teacher"), never support
 * staff (assistant/aide/accountant/…) or a missing designation.
 */
export function unprovisionedStaffMatchesRole(
  staff: DirectoryStaff,
  role: string
): boolean {
  if (role !== "Teacher") return false;
  const designation = (staff.designation ?? staff.role ?? "").trim().toLowerCase();
  if (!designation) return false;
  if (/assistant|aide|account|admin|librar|peon|driver|nurse|reception|security|cleaner|cook|clerk/.test(designation))
    return false;
  return /\bteacher\b/.test(designation);
}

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
      // Parent accounts carry no phone of their own: SMS for a Parents
      // broadcast goes to the guardian number on the linked student
      // record, governed by the Parent recipient's preferences. A
      // Student recipient must never carry the guardian number
      // (F-5350e40dc2): that would send SMS to the parent's phone under
      // the student's preferences, bypassing the parent's opt-out.
      const linkedIds = [u.student_id, ...(u.student_ids ?? [])].filter(
        (x): x is string => Boolean(x)
      );
      const guardianPhone =
        role === "Parent"
          ? linkedIds
              .map((id) => normalizeNepalPhone(dir.students.find((s) => s.id === id)?.phone))
              .find(Boolean)
          : undefined;
      add({
        key: u.id,
        uid: u.id,
        email: u.email,
        role: u.role,
        name: u.name ?? staffRec?.name,
        student_id: u.student_id ?? linkedIds[0],
        staff_id: u.staff_id ?? staffRec?.id,
        phone: normalizeNepalPhone(staffRec?.phone) ?? guardianPhone ?? undefined,
      });
    }
    // Guardians with no provisioned account are still part of a Parents
    // broadcast: reach them on the guardian number. Not for a Students
    // broadcast — the number is the guardian's, not the student's
    // (F-5350e40dc2).
    if (role === "Parent") {
      for (const s of dir.students) {
        if (s.archived || s.graduated) continue;
        const phone = normalizeNepalPhone(s.phone) ?? undefined;
        if (!phone) continue;
        const existing = [...byKey.values()].find(
          (x) => x.student_id === s.id && x.role === role
        );
        if (existing) {
          existing.phone = existing.phone ?? phone;
        } else {
          add({
            key: `guardian:${s.id}`,
            role,
            name: s.guardian,
            student_id: s.id,
            phone,
          });
        }
      }
    }
    // Staff without a provisioned account can still get SMS, but only
    // when their designation actually matches the role (F-368201cc47);
    // Admin audiences never expand to unprovisioned staff.
    if (role === "Teacher" || role === "Admin") {
      for (const s of dir.staff) {
        if (s.status === "inactive") continue;
        if (!unprovisionedStaffMatchesRole(s, role)) continue;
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

  for (const raw of audience.phones ?? []) {
    const phone = normalizeNepalPhone(raw) ?? undefined;
    if (phone) add({ key: `phone:${phone}`, phone });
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

// ---------- delivery retry / honest outcome ----------

/** Delivery statuses that may be re-attempted on a later dispatch. A
 *  `sent` delivery is never repeated; a fresh `queued` one is assumed
 *  in-flight, but a stale queued row (crash mid-send) may retry. */
export function deliveryRetryable(
  status: string | null | undefined,
  createdAt?: string | null,
  now: Date = new Date()
): boolean {
  if (!status || status === "sent") return false;
  if (status === "queued") {
    const t = createdAt ? Date.parse(createdAt) : NaN;
    return Number.isFinite(t) && now.getTime() - t > 15 * 60 * 1000;
  }
  return [
    "failed",
    "not_configured",
    "skipped_cap",
    "skipped_no_token",
    "skipped_no_account",
    "skipped_no_phone",
    "skipped_opt_out",
  ].includes(status);
}

export type DispatchLike = {
  configured: boolean;
  recipients: number;
  inapp: number;
  push: Record<string, number>;
  sms: Record<string, number>;
  deduped?: number;
};

/** Honest one-line outcome for a dispatch: never "sent" when every
 *  channel was skipped/failed or nobody was reached. */
export function dispatchOutcome(
  result: DispatchLike,
  channels: { push?: boolean; sms?: boolean } = {}
): { status: "sent" | "partial" | "failed" | "queued_not_configured"; message: string } {
  if (!result.configured)
    return {
      status: "queued_not_configured",
      message: "Queued in the outbox — server notifications are not configured; nothing was sent yet.",
    };
  const sentPush = result.push.sent ?? 0;
  const sentSms = result.sms.sent ?? 0;
  const delivered = result.inapp + sentPush + sentSms;
  const detail = `${result.recipients} recipient(s) · ${result.inapp} in-app · push ${JSON.stringify(result.push)} · SMS ${JSON.stringify(result.sms)}${result.deduped ? ` · ${result.deduped} already delivered (deduped)` : ""}`;
  if (result.recipients === 0)
    return { status: "failed", message: `Nobody matched that audience, so nothing was sent. ${detail}` };
  if (delivered === 0 && !result.deduped)
    return { status: "failed", message: `Nothing was delivered — every channel was skipped or failed. ${detail}` };
  const wantedSms = channels.sms === true;
  const wantedPush = channels.push !== false;
  const channelMissed =
    (wantedSms && sentSms === 0) || (wantedPush && sentPush === 0 && result.inapp === 0);
  if (channelMissed)
    return { status: "partial", message: `Partly delivered. ${detail}` };
  return { status: "sent", message: `Sent. ${detail}` };
}
