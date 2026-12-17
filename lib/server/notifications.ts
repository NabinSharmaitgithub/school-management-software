/**
 * Server-only notification delivery: Firestore (service account), FCM web
 * push and SMS providers. Secrets come from env vars only — never Firestore,
 * never the client. When a provider is not configured, deliveries are
 * logged as `not_configured`; nothing is ever reported as sent that wasn't.
 *
 * No firebase-admin dependency: a Google service-account JWT is exchanged
 * for an OAuth token and Firestore/FCM are called over REST, matching the
 * existing no-admin-SDK pattern in this codebase.
 */
import { createSign } from "crypto";
import {
  channelAllowed,
  dedupeKey,
  maskPhone,
  mergePreferences,
  nepalLocalPhone,
  normalizeNepalPhone,
  resolveRecipients,
  smsSegments,
  smsText,
  templates,
  type AudienceSpec,
  type DirectoryStaff,
  type DirectoryStudent,
  type DirectoryUser,
  type NotificationCategory,
  type NotificationMessage,
  type NotificationPreferences,
  type Recipient,
  type SchoolNotificationSettings,
} from "@/lib/notifications";

// ---------- service account / Google OAuth ----------

type ServiceAccount = { client_email: string; private_key: string; project_id?: string };

export function serviceAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (raw) {
    try {
      const text = raw.trim().startsWith("{")
        ? raw
        : Buffer.from(raw, "base64").toString("utf8");
      const parsed = JSON.parse(text) as ServiceAccount;
      if (parsed.client_email && parsed.private_key) return parsed;
    } catch {
      return null;
    }
  }
  const email = process.env.FIREBASE_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (email && key) return { client_email: email, private_key: key };
  return null;
}

export function serverProjectId(): string {
  return (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    serviceAccount()?.project_id ||
    ""
  );
}

let tokenCache: { token: string; expiresAt: number } | null = null;

async function googleAccessToken(): Promise<string | null> {
  const sa = serviceAccount();
  if (!sa) return null;
  if (tokenCache && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.token;
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claims = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope:
        "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  ).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const signature = signer.sign(sa.private_key, "base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claims}.${signature}`,
    }),
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
  } | null;
  if (!data?.access_token) return null;
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return data.access_token;
}

// ---------- Firestore REST (admin, bypasses rules) ----------

type FsValue = Record<string, unknown>;

function encodeValue(v: unknown): FsValue {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number")
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  if (typeof v === "object") {
    return {
      mapValue: {
        fields: Object.fromEntries(
          Object.entries(v as Record<string, unknown>)
            .filter(([, x]) => x !== undefined)
            .map(([k, x]) => [k, encodeValue(x)])
        ),
      },
    };
  }
  return { stringValue: String(v) };
}

function decodeValue(v: FsValue | undefined): unknown {
  if (!v) return undefined;
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) {
    const values = (v.arrayValue as { values?: FsValue[] })?.values ?? [];
    return values.map(decodeValue);
  }
  if ("mapValue" in v) {
    const fields = (v.mapValue as { fields?: Record<string, FsValue> })?.fields ?? {};
    return Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, decodeValue(x)]));
  }
  return undefined;
}

export type FsDoc = { id: string; [key: string]: unknown };

function decodeDoc(doc: { name?: string; fields?: Record<string, FsValue> }): FsDoc {
  const id = (doc.name ?? "").split("/").pop() ?? "";
  const out: FsDoc = { id };
  for (const [k, v] of Object.entries(doc.fields ?? {})) out[k] = decodeValue(v);
  return out;
}

class FirestoreAdmin {
  constructor(
    private token: string,
    private projectId: string
  ) {}

  private base() {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents`;
  }

  private async call(path: string, init: RequestInit = {}): Promise<Response | null> {
    return fetch(`${this.base()}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    }).catch(() => null);
  }

  async get(collection: string, id: string): Promise<FsDoc | null> {
    const res = await this.call(`/${collection}/${encodeURIComponent(id)}`);
    if (!res?.ok) return null;
    return decodeDoc((await res.json()) as never);
  }

  async list(collection: string, max = 3000): Promise<FsDoc[]> {
    const out: FsDoc[] = [];
    let pageToken = "";
    while (out.length < max) {
      const qs = new URLSearchParams({ pageSize: "300" });
      if (pageToken) qs.set("pageToken", pageToken);
      const res = await this.call(`/${collection}?${qs}`);
      if (!res?.ok) break;
      const data = (await res.json().catch(() => null)) as {
        documents?: never[];
        nextPageToken?: string;
      } | null;
      for (const d of data?.documents ?? []) out.push(decodeDoc(d));
      if (!data?.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return out;
  }

  /** Create only if absent. Returns false when the doc already exists (dedupe). */
  async createIfAbsent(
    collection: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<boolean> {
    const res = await this.call(
      `/${collection}?documentId=${encodeURIComponent(id)}`,
      {
        method: "POST",
        body: JSON.stringify({
          fields: Object.fromEntries(
            Object.entries(data)
              .filter(([, v]) => v !== undefined)
              .map(([k, v]) => [k, encodeValue(v)])
          ),
        }),
      }
    );
    if (res?.status === 409) return false;
    if (!res?.ok) throw new Error(`Firestore create ${collection} failed (${res?.status})`);
    return true;
  }

  async patch(collection: string, id: string, data: Record<string, unknown>) {
    const qs = new URLSearchParams();
    for (const k of Object.keys(data)) qs.append("updateMask.fieldPaths", k);
    const res = await this.call(`/${collection}/${encodeURIComponent(id)}?${qs}`, {
      method: "PATCH",
      body: JSON.stringify({
        fields: Object.fromEntries(
          Object.entries(data)
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => [k, encodeValue(v)])
        ),
      }),
    });
    if (!res?.ok) throw new Error(`Firestore patch ${collection} failed (${res?.status})`);
  }

  async delete(collection: string, id: string) {
    await this.call(`/${collection}/${encodeURIComponent(id)}`, { method: "DELETE" });
  }
}

async function adminDb(): Promise<FirestoreAdmin | null> {
  const projectId = serverProjectId();
  if (!projectId) return null;
  const token = await googleAccessToken();
  return token ? new FirestoreAdmin(token, projectId) : null;
}

// ---------- provider configuration status (no secrets) ----------

export type SmsProviderName = "sparrow" | "aakash" | "twilio" | "generic";

export function smsProvider(): { name: SmsProviderName; configured: boolean } | null {
  const chosen = (process.env.SMS_PROVIDER || "").toLowerCase();
  const has = {
    sparrow: Boolean(process.env.SPARROW_SMS_TOKEN && process.env.SPARROW_SMS_FROM),
    aakash: Boolean(process.env.AAKASH_SMS_AUTH_TOKEN),
    twilio: Boolean(
      process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER
    ),
    generic: Boolean(process.env.SMS_GENERIC_URL && process.env.SMS_GENERIC_API_KEY),
  } as Record<SmsProviderName, boolean>;
  if (chosen in has) return { name: chosen as SmsProviderName, configured: has[chosen as SmsProviderName] };
  for (const name of ["sparrow", "aakash", "twilio", "generic"] as SmsProviderName[]) {
    if (has[name]) return { name, configured: true };
  }
  return null;
}

export function notificationConfigStatus() {
  const sms = smsProvider();
  return {
    serviceAccountConfigured: Boolean(serviceAccount()),
    projectConfigured: Boolean(serverProjectId()),
    push: {
      configured: Boolean(serviceAccount() && serverProjectId()),
      vapidConfigured: Boolean(process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY),
      webConfigConfigured: Boolean(
        process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
          process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID &&
          process.env.NEXT_PUBLIC_FIREBASE_APP_ID
      ),
    },
    sms: { configured: Boolean(sms?.configured), provider: sms?.name ?? null },
    cronConfigured: Boolean(process.env.CRON_SECRET),
  };
}

// ---------- SMS sending ----------

type SendResult = { ok: boolean; providerMessageId?: string; error?: string };

async function sendSms(phoneE164: string, text: string): Promise<SendResult> {
  const provider = smsProvider();
  if (!provider?.configured) return { ok: false, error: "not_configured" };
  const local = nepalLocalPhone(phoneE164);
  try {
    if (provider.name === "sparrow") {
      // Sparrow SMS (Nepal): POST form token/from/to/text; `to` is the
      // 10-digit local number. https://docs.sparrowsms.com/sms/outgoing_sendsms/
      const res = await fetch("https://api.sparrowsms.com/v2/sms/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          token: process.env.SPARROW_SMS_TOKEN!,
          from: process.env.SPARROW_SMS_FROM!,
          to: local,
          text,
        }),
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      });
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      const code = Number(body?.response_code ?? (res.ok ? 200 : res.status));
      if (res.ok && code === 200) {
        return { ok: true, providerMessageId: String(body?.message_id ?? body?.id ?? "") || undefined };
      }
      return { ok: false, error: `sparrow_${code}` };
    }
    if (provider.name === "aakash") {
      // Aakash SMS (Nepal): POST form auth_token/to/text to /sms/v3/send.
      const res = await fetch("https://sms.aakashsms.com/sms/v3/send", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          auth_token: process.env.AAKASH_SMS_AUTH_TOKEN!,
          to: local,
          text,
        }),
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      });
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (res.ok && body?.error !== true && body?.error !== "true") {
        return { ok: true, providerMessageId: String(body?.message_id ?? body?.id ?? "") || undefined };
      }
      return { ok: false, error: `aakash_${res.status}` };
    }
    if (provider.name === "twilio") {
      const sid = process.env.TWILIO_ACCOUNT_SID!;
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization:
              "Basic " +
              Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64"),
          },
          body: new URLSearchParams({
            From: process.env.TWILIO_FROM_NUMBER!,
            To: phoneE164,
            Body: text,
          }),
          signal: AbortSignal.timeout(15_000),
          cache: "no-store",
        }
      );
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (res.ok && body?.sid) return { ok: true, providerMessageId: String(body.sid) };
      return { ok: false, error: `twilio_${res.status}` };
    }
    // Generic HTTP provider: POST JSON {to, text, from} with a bearer key.
    // Verify the exact contract with your provider before relying on this.
    const res = await fetch(process.env.SMS_GENERIC_URL!, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.SMS_GENERIC_API_KEY}`,
      },
      body: JSON.stringify({ to: phoneE164, text, from: process.env.SMS_GENERIC_FROM || undefined }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.ok) return { ok: true, providerMessageId: String(body?.id ?? body?.message_id ?? "") || undefined };
    return { ok: false, error: `generic_${res.status}` };
  } catch {
    return { ok: false, error: "provider_unreachable" };
  }
}

// ---------- FCM push ----------

async function sendPush(
  token: string,
  msg: NotificationMessage,
  category: NotificationCategory
): Promise<SendResult & { invalidToken?: boolean }> {
  const accessToken = await googleAccessToken();
  const projectId = serverProjectId();
  if (!accessToken || !projectId) return { ok: false, error: "not_configured" };
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: msg.title, body: msg.body },
          data: { href: msg.href, category },
          webpush: {
            notification: { icon: "/icon-192.png", badge: "/icon-192.png" },
            ...(appUrl.startsWith("https://")
              ? { fcm_options: { link: `${appUrl}${msg.href}` } }
              : {}),
          },
        },
      }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    }
  ).catch(() => null);
  if (!res) return { ok: false, error: "fcm_unreachable" };
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.ok && body?.name) return { ok: true, providerMessageId: String(body.name) };
  const errText = JSON.stringify(body ?? {});
  const invalid =
    errText.includes("UNREGISTERED") ||
    errText.includes("registration-token-not-registered") ||
    errText.includes("INVALID_ARGUMENT");
  return { ok: false, error: `fcm_${res.status}`, invalidToken: invalid };
}

// ---------- dispatch engine ----------

export type NotificationEvent =
  | { kind: "attendance_absent"; date: string; class_id?: string; student_ids: string[] }
  | { kind: "fee_invoice"; invoice_ids: string[] }
  | { kind: "fee_reminders" }
  | { kind: "results_published"; student_ids: string[]; exam_term: string }
  | { kind: "leave_decision"; leave_id: string }
  | {
      kind: "broadcast";
      title: string;
      body: string;
      audience: AudienceSpec;
      channels?: { push?: boolean; sms?: boolean };
      dedupe_key?: string;
    }
  | { kind: "test"; channels?: { push?: boolean; sms?: boolean } };

export type DispatchSummary = {
  configured: boolean;
  recipients: number;
  inapp: number;
  push: Record<string, number>;
  sms: Record<string, number>;
  deduped: number;
  note?: string;
};

type Job = {
  category: NotificationCategory;
  message: NotificationMessage;
  audience: AudienceSpec;
  dedupeBase: string;
  channels: { push: boolean; sms: boolean };
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);

function todayKathmandu(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kathmandu",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function buildJobs(
  db: FirestoreAdmin,
  event: NotificationEvent,
  actor: { uid: string; email: string; role: string | null }
): Promise<Job[]> {
  const school = await db.get("settings", "school");
  const schoolName = str(school?.school_name) || undefined;
  switch (event.kind) {
    case "attendance_absent": {
      const jobs: Job[] = [];
      for (const studentId of event.student_ids.slice(0, 200)) {
        const s = await db.get("students", studentId);
        if (!s) continue;
        jobs.push({
          category: "attendance",
          message: templates.attendanceAbsent({
            studentName: str(s.name) || "Your child",
            date: event.date,
            schoolName,
          }),
          audience: { student_ids: [studentId] },
          dedupeBase: `attendance:${studentId}:${event.date}`,
          channels: { push: true, sms: true },
        });
      }
      return jobs;
    }
    case "fee_invoice": {
      const jobs: Job[] = [];
      for (const invoiceId of event.invoice_ids.slice(0, 500)) {
        const inv = await db.get("fee_invoices", invoiceId);
        if (!inv) continue;
        jobs.push({
          category: "fee",
          message: templates.feeInvoice({
            studentName: str(inv.student_name) || "your child",
            amount: Math.max(0, num(inv.payable) - num(inv.paid)),
            dueDate: str(inv.due_date),
            month: str(inv.month) || undefined,
          }),
          audience: { student_ids: [str(inv.student_id)] },
          dedupeBase: `fee-invoice:${invoiceId}`,
          channels: { push: true, sms: true },
        });
      }
      return jobs;
    }
    case "fee_reminders": {
      const today = todayKathmandu();
      const soon = addDays(today, 3);
      const invoices = await db.list("fee_invoices");
      const jobs: Job[] = [];
      for (const inv of invoices) {
        const outstanding = Math.max(0, num(inv.payable) - num(inv.paid));
        const due = str(inv.due_date);
        if (!outstanding || !due || inv.status === "PAID") continue;
        if (due >= today && due <= soon) {
          jobs.push({
            category: "fee",
            message: templates.feeDueSoon({
              studentName: str(inv.student_name) || "your child",
              amount: outstanding,
              dueDate: due,
            }),
            audience: { student_ids: [str(inv.student_id)] },
            dedupeBase: `fee-due-soon:${inv.id}:${due}`,
            channels: { push: true, sms: true },
          });
        } else if (due < today) {
          const daysOver = Math.floor(
            (Date.parse(today) - Date.parse(due)) / 86_400_000
          );
          jobs.push({
            category: "fee",
            message: templates.feeOverdue({
              studentName: str(inv.student_name) || "your child",
              amount: outstanding,
              dueDate: due,
            }),
            audience: { student_ids: [str(inv.student_id)] },
            // Weekly buckets: remind again each week, never daily spam.
            dedupeBase: `fee-overdue:${inv.id}:${due}:w${Math.floor(daysOver / 7)}`,
            channels: { push: true, sms: true },
          });
        }
      }
      return jobs.slice(0, 1000);
    }
    case "results_published": {
      const jobs: Job[] = [];
      for (const studentId of event.student_ids.slice(0, 500)) {
        const s = await db.get("students", studentId);
        if (!s) continue;
        jobs.push({
          category: "results",
          message: templates.resultsPublished({
            studentName: str(s.name) || "Your child",
            examTerm: event.exam_term,
          }),
          audience: { student_ids: [studentId] },
          dedupeBase: `results:${studentId}:${event.exam_term}`,
          channels: { push: true, sms: true },
        });
      }
      return jobs;
    }
    case "leave_decision": {
      const leave = await db.get("leave_requests", event.leave_id);
      if (!leave || (leave.status !== "approved" && leave.status !== "rejected")) return [];
      return [
        {
          category: "leave",
          message: templates.leaveDecision({
            status: leave.status,
            startDate: str(leave.start_date),
            endDate: str(leave.end_date),
          }),
          audience: { staff_ids: [str(leave.staff_id)] },
          dedupeBase: `leave:${event.leave_id}:${leave.status}`,
          channels: { push: true, sms: true },
        },
      ];
    }
    case "broadcast":
      return [
        {
          category: "broadcast",
          message: templates.broadcast({ title: event.title, body: event.body }),
          audience: event.audience,
          dedupeBase: event.dedupe_key || `broadcast:${event.title}:${event.body}`,
          channels: {
            push: event.channels?.push !== false,
            sms: event.channels?.sms === true, // SMS costs money: explicit opt-in
          },
        },
      ];
    case "test":
      return [
        {
          category: "system",
          message: templates.test({ schoolName }),
          audience: { user_emails: [actor.email] },
          // Test sends are intentionally repeatable.
          dedupeBase: `test:${actor.uid}:${Date.now()}`,
          channels: {
            push: event.channels?.push !== false,
            sms: event.channels?.sms === true,
          },
        },
      ];
  }
}

export async function processNotificationEvent(
  event: NotificationEvent,
  actor: { uid: string; email: string; role: string | null }
): Promise<DispatchSummary> {
  const summary: DispatchSummary = {
    configured: true,
    recipients: 0,
    inapp: 0,
    push: {},
    sms: {},
    deduped: 0,
  };
  const db = await adminDb();
  if (!db) {
    return {
      ...summary,
      configured: false,
      note: "Server notifications are not configured (FIREBASE_SERVICE_ACCOUNT_JSON). Nothing was sent.",
    };
  }

  const [users, students, staff, prefsDocs, tokenDocs, schoolSettings] =
    await Promise.all([
      db.list("users"),
      db.list("students"),
      db.list("staff"),
      db.list("notification_preferences"),
      db.list("device_tokens"),
      db.get("settings", "notifications"),
    ]);
  const school = (schoolSettings ?? null) as SchoolNotificationSettings | null;
  const prefsByKey = new Map<string, NotificationPreferences>();
  for (const p of prefsDocs) {
    const merged = mergePreferences(p as Partial<NotificationPreferences>);
    prefsByKey.set(p.id, merged);
    if (typeof p.email === "string") prefsByKey.set(p.email.toLowerCase(), merged);
  }
  const tokensByKey = new Map<string, { id: string; token: string }[]>();
  for (const t of tokenDocs) {
    if (typeof t.token !== "string" || t.disabled === true) continue;
    for (const key of [t.uid, typeof t.email === "string" ? t.email.toLowerCase() : ""]) {
      if (typeof key !== "string" || !key) continue;
      const list = tokensByKey.get(key) ?? [];
      list.push({ id: t.id, token: t.token });
      tokensByKey.set(key, list);
    }
  }

  const jobs = await buildJobs(db, event, actor);
  const smsCap = Math.max(0, Number(process.env.SMS_MAX_PER_DISPATCH ?? 500) || 500);
  let smsAttempted = 0;
  const bump = (bag: Record<string, number>, status: string) => {
    bag[status] = (bag[status] ?? 0) + 1;
  };

  for (const job of jobs) {
    const recipients = resolveRecipients(job.audience, {
      users: users as DirectoryUser[],
      students: students as DirectoryStudent[],
      staff: staff as DirectoryStaff[],
    }).slice(0, 2000);
    summary.recipients += recipients.length;

    for (const recipient of recipients) {
      const prefs =
        prefsByKey.get(recipient.uid ?? "") ??
        prefsByKey.get((recipient.email ?? "").toLowerCase()) ??
        mergePreferences(null);
      const now = new Date().toISOString();

      // In-app inbox (per recipient; deterministic id = dedupe).
      if (recipient.uid || recipient.email || recipient.student_id) {
        const inboxId = dedupeKey([job.dedupeBase, recipient.key, "inapp"]);
        const created = await db.createIfAbsent("notifications", inboxId, {
          title: job.message.title,
          body: job.message.body,
          href: job.message.href,
          category: job.category,
          recipient_uid: recipient.uid,
          recipient_email: recipient.email?.toLowerCase(),
          recipient_role: recipient.role,
          recipient_student_id: recipient.student_id,
          recipient_staff_id: recipient.staff_id,
          dedupe_key: job.dedupeBase,
          read: false,
          created_at: now,
          createdAt: now,
        });
        if (created) summary.inapp++;
        else summary.deduped++;
      }

      // Push
      if (job.channels.push) {
        const tokens = [
          ...(tokensByKey.get(recipient.uid ?? "") ?? []),
          ...(tokensByKey.get((recipient.email ?? "").toLowerCase()) ?? []),
        ].filter((t, i, a) => a.findIndex((x) => x.token === t.token) === i);
        const deliveryId = dedupeKey([job.dedupeBase, recipient.key, "push"]);
        let status: string;
        let providerMessageId: string | undefined;
        let error: string | undefined;
        if (!channelAllowed(prefs, school, job.category, "push")) status = "skipped_opt_out";
        else if (!tokens.length) status = recipient.uid ? "skipped_no_token" : "skipped_no_account";
        else if (!serviceAccount()) status = "not_configured";
        else status = "queued";
        const claimed = await db.createIfAbsent("notification_deliveries", deliveryId, {
          category: job.category,
          channel: "push",
          status,
          recipient_uid: recipient.uid,
          recipient_email: recipient.email?.toLowerCase(),
          recipient_role: recipient.role,
          recipient_student_id: recipient.student_id,
          title: job.message.title,
          dedupe_key: job.dedupeBase,
          created_at: now,
        });
        if (!claimed) {
          summary.deduped++;
        } else if (status === "queued") {
          let anyOk = false;
          for (const t of tokens.slice(0, 5)) {
            const result = await sendPush(t.token, job.message, job.category);
            if (result.ok) {
              anyOk = true;
              providerMessageId = result.providerMessageId;
            } else {
              error = result.error;
              if (result.invalidToken) await db.delete("device_tokens", t.id).catch(() => {});
            }
          }
          status = anyOk ? "sent" : "failed";
          await db.patch("notification_deliveries", deliveryId, {
            status,
            provider: "fcm",
            provider_message_id: providerMessageId,
            error: anyOk ? undefined : error,
            sent_at: anyOk ? new Date().toISOString() : undefined,
          });
          bump(summary.push, status);
        } else {
          bump(summary.push, status);
        }
      }

      // SMS
      if (job.channels.sms) {
        const phone = recipient.phone ? normalizeNepalPhone(recipient.phone) : null;
        const text = smsText(job.message);
        const deliveryId = dedupeKey([job.dedupeBase, recipient.key, "sms"]);
        let status: string;
        if (!channelAllowed(prefs, school, job.category, "sms")) status = "skipped_opt_out";
        else if (!phone) status = "skipped_no_phone";
        else if (!smsProvider()?.configured) status = "not_configured";
        else if (smsAttempted >= smsCap) status = "skipped_cap";
        else status = "queued";
        const claimed = await db.createIfAbsent("notification_deliveries", deliveryId, {
          category: job.category,
          channel: "sms",
          status,
          recipient_uid: recipient.uid,
          recipient_email: recipient.email?.toLowerCase(),
          recipient_role: recipient.role,
          recipient_student_id: recipient.student_id,
          recipient_phone_masked: phone ? maskPhone(phone) : undefined,
          title: job.message.title,
          segments: smsSegments(text).segments,
          dedupe_key: job.dedupeBase,
          created_at: now,
        });
        if (!claimed) {
          summary.deduped++;
        } else if (status === "queued" && phone) {
          smsAttempted++;
          const result = await sendSms(phone, text);
          status = result.ok ? "sent" : "failed";
          await db.patch("notification_deliveries", deliveryId, {
            status,
            provider: smsProvider()?.name,
            provider_message_id: result.providerMessageId,
            error: result.ok ? undefined : result.error,
            sent_at: result.ok ? new Date().toISOString() : undefined,
          });
          bump(summary.sms, status);
        } else {
          bump(summary.sms, status);
        }
      }
    }
  }
  return summary;
}

/** Process a client-created outbox doc, then mark it with the outcome. */
export async function processOutbox(
  outboxId: string,
  actor: { uid: string; email: string; role: string | null }
): Promise<DispatchSummary & { outboxStatus: string }> {
  const db = await adminDb();
  if (!db) {
    return {
      configured: false,
      recipients: 0,
      inapp: 0,
      push: {},
      sms: {},
      deduped: 0,
      outboxStatus: "not_configured",
      note: "Server notifications are not configured (FIREBASE_SERVICE_ACCOUNT_JSON). The event stays queued in the outbox; nothing was sent.",
    };
  }
  const outbox = await db.get("notification_outbox", outboxId);
  if (!outbox) throw new Error("Outbox event not found.");
  if (outbox.status === "processed") {
    return {
      configured: true, recipients: 0, inapp: 0, push: {}, sms: {}, deduped: 1,
      outboxStatus: "processed",
    };
  }
  const event = outbox.event as NotificationEvent;
  // Only the creator (or an admin) may dispatch an outbox event, and the
  // embedded event must still be within that role's sending rights.
  const creator = typeof outbox.created_by_email === "string" ? outbox.created_by_email.toLowerCase() : "";
  if (actor.role !== "Admin" && creator !== actor.email.toLowerCase()) {
    throw new Error("You do not have permission to dispatch this notification.");
  }
  if (actor.role === "Teacher" && !["attendance_absent", "results_published", "broadcast", "test"].includes(event.kind)) {
    throw new Error("You do not have permission to send this notification.");
  }
  if (actor.role !== "Admin" && actor.role !== "Teacher") {
    throw new Error("You do not have permission to send notifications.");
  }
  const summary = await processNotificationEvent(event, actor);
  await db.patch("notification_outbox", outboxId, {
    status: summary.configured ? "processed" : "not_configured",
    processed_at: new Date().toISOString(),
    summary: JSON.stringify(summary).slice(0, 2000),
  });
  return { ...summary, outboxStatus: summary.configured ? "processed" : "not_configured" };
}
