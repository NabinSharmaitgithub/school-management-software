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
  categoryForEventKind,
  channelAllowed,
  dedupeKey,
  deliveryRetryable,
  hrefForRole,
  isPhoneOptedOut,
  maskPhone,
  mergePreferences,
  mergeSchoolNotificationSettings,
  nepalLocalPhone,
  normalizeNepalPhone,
  resolveRecipients,
  smsSegments,
  smsText,
  truncateSmsToSegments,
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

/**
 * Decode a Firestore REST document. The real document id is re-asserted
 * AFTER copying fields (F-5a4f09b3b6): a client-written `id` field in a
 * student/preferences doc must never spoof another record's identity.
 */
export function decodeDoc(doc: { name?: string; fields?: Record<string, FsValue> }): FsDoc {
  const id = (doc.name ?? "").split("/").pop() ?? "";
  const out: FsDoc = { id };
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    if (k === "id") continue;
    out[k] = decodeValue(v);
  }
  out.id = id;
  return out;
}

export class FirestoreAdmin {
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

  /**
   * Atomically increment a numeric field via a Firestore transform
   * commit and return the new value. Creates the doc if absent. This is
   * the reservation primitive for the cumulative daily send caps: the
   * increment is atomic across server instances, unlike read-then-patch.
   * Throws on failure so callers can fail closed (do not send).
   */
  async incrementCounter(collection: string, id: string, by = 1): Promise<number> {
    const document =
      `projects/${this.projectId}/databases/(default)/documents/${collection}/${id}`;
    const res = await this.call(`:commit`, {
      method: "POST",
      body: JSON.stringify({
        writes: [
          {
            transform: {
              document,
              fieldTransforms: [
                { fieldPath: "count", increment: { integerValue: String(by) } },
              ],
            },
          },
        ],
      }),
    });
    if (!res?.ok) throw new Error(`Firestore counter ${collection} failed (${res?.status})`);
    const data = (await res.json().catch(() => null)) as {
      writeResults?: { transformResults?: FsValue[] }[];
    } | null;
    const value = data?.writeResults?.[0]?.transformResults?.[0];
    const count = Number(value?.integerValue ?? value?.doubleValue);
    if (!Number.isFinite(count)) throw new Error(`Firestore counter ${collection} unreadable`);
    return count;
  }

  async delete(collection: string, id: string) {
    await this.call(`/${collection}/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  /** Raw documents (id + REST fields) for backup export. Throws on failure
   *  so a backup can never silently omit a collection. */
  async listRaw(
    collection: string
  ): Promise<{ id: string; fields: Record<string, unknown> }[]> {
    const out: { id: string; fields: Record<string, unknown> }[] = [];
    let pageToken = "";
    for (;;) {
      const qs = new URLSearchParams({ pageSize: "300" });
      if (pageToken) qs.set("pageToken", pageToken);
      const res = await this.call(`/${collection}?${qs}`);
      if (!res?.ok) throw new Error(`Firestore list ${collection} failed (${res?.status})`);
      const data = (await res.json().catch(() => null)) as {
        documents?: { name?: string; fields?: Record<string, unknown> }[];
        nextPageToken?: string;
      } | null;
      for (const d of data?.documents ?? []) {
        out.push({
          id: (d.name ?? "").split("/").pop() ?? "",
          fields: d.fields ?? {},
        });
      }
      if (!data?.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return out;
  }

  /** Batched writes via :commit (max 500 per call; caller chunks). */
  async commitWrites(
    writes: (
      | { update: { name: string; fields: Record<string, unknown> } }
      | { delete: string }
    )[]
  ): Promise<void> {
    if (writes.length === 0) return;
    const res = await this.call(`:commit`, {
      method: "POST",
      body: JSON.stringify({ writes }),
    });
    if (!res?.ok) throw new Error(`Firestore commit failed (${res?.status})`);
  }

  docName(collection: string, id: string): string {
    return `projects/${this.projectId}/databases/(default)/documents/${collection}/${id}`;
  }
}

export async function adminDb(): Promise<FirestoreAdmin | null> {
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
    // HTTPS only: a misconfigured http:// URL must not leak the bearer key.
    if (!process.env.SMS_GENERIC_URL!.startsWith("https://")) {
      return { ok: false, error: "generic_url_not_https" };
    }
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
      body: JSON.stringify({ message: fcmMessagePayload(token, msg, category, appUrl) }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    }
  ).catch(() => null);
  if (!res) return { ok: false, error: "fcm_unreachable" };
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.ok && body?.name) return { ok: true, providerMessageId: String(body.name) };
  const errText = JSON.stringify(body ?? {});
  return {
    ok: false,
    error: `fcm_${res.status}`,
    invalidToken: isInvalidFcmTokenError(errText),
  };
}

/**
 * Only a genuinely unregistered token may be deleted (F-cf6c3ba327).
 * INVALID_ARGUMENT is FCM's generic payload error (e.g. oversized body)
 * and must never wipe a valid device registration.
 */
export function isInvalidFcmTokenError(errText: string): boolean {
  return (
    errText.includes("UNREGISTERED") ||
    errText.includes("registration-token-not-registered")
  );
}

const utf8Bytes = (text: string) => new TextEncoder().encode(text).length;

/** Truncate to a UTF-8 byte budget (never splitting a code point). */
export function truncateUtf8(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  if (utf8Bytes(text) <= maxBytes) return text;
  let out = "";
  let bytes = 0;
  for (const ch of text) {
    const n = utf8Bytes(ch);
    if (bytes + n > maxBytes) break;
    out += ch;
    bytes += n;
  }
  return out;
}

/** FCM data payloads are capped at ~4KB; keep title+body+href+category
 *  well under it in BYTES (2000 Devanagari chars ≈ 6KB). The full text
 *  remains in the in-app inbox the push links to. */
export const FCM_DATA_MAX_BYTES = 3000;

/**
 * Data-only FCM payload (no `notification` block): with a notification
 * payload the browser/SDK auto-displays AND our service worker's
 * onBackgroundMessage shows another copy — the classic duplicate. Data-only
 * means exactly one display path per state: foreground toast via onMessage,
 * background notification via the service worker.
 */
export function fcmMessagePayload(
  token: string,
  msg: NotificationMessage,
  category: NotificationCategory,
  appUrl = ""
) {
  const href = truncateUtf8(msg.href, 500);
  const title = truncateUtf8(msg.title, 500);
  const bodyBudget = Math.max(
    0,
    FCM_DATA_MAX_BYTES - utf8Bytes(title) - utf8Bytes(href) - utf8Bytes(category) - 64
  );
  const body =
    utf8Bytes(msg.body) <= bodyBudget
      ? msg.body
      : `${truncateUtf8(msg.body, Math.max(0, bodyBudget - 3))}…`;
  return {
    token,
    data: { title, body, href, category },
    webpush: {
      headers: { Urgency: "high" },
      ...(appUrl.startsWith("https://")
        ? { fcm_options: { link: `${appUrl}${msg.href}` } }
        : {}),
    },
  };
}

// ---------- dispatch engine ----------

export type NotificationEvent =
  | {
      kind: "attendance_absent";
      date: string;
      class_id?: string;
      student_ids: string[];
      /** Distinguishes a genuine repeat (absent→present→absent) from a retry. */
      occurrence?: string;
    }
  | { kind: "fee_invoice"; invoice_ids: string[]; occurrence?: string }
  | { kind: "fee_reminders" }
  | {
      kind: "results_published";
      student_ids: string[];
      exam_term: string;
      occurrence?: string;
    }
  | { kind: "leave_decision"; leave_id: string; occurrence?: string }
  | {
      kind: "broadcast";
      title: string;
      body: string;
      audience: AudienceSpec;
      channels?: { push?: boolean; sms?: boolean };
      dedupe_key?: string;
    }
  | { kind: "test"; channels?: { push?: boolean; sms?: boolean }; phone?: string };

export type DispatchSummary = {
  configured: boolean;
  recipients: number;
  inapp: number;
  push: Record<string, number>;
  sms: Record<string, number>;
  deduped: number;
  /** Deliveries in a retryable state (failed / not_configured / capped). */
  retryable?: number;
  note?: string;
};

export class NotificationDispatchError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

type Job = {
  kind: NotificationEvent["kind"];
  category: NotificationCategory;
  message: NotificationMessage;
  audience: AudienceSpec;
  dedupeBase: string;
  channels: { push: boolean; sms: boolean };
};

// ---------- teacher scope (F-8c854ee9c5 / F-e7125a58db) ----------

export type AssignmentLike = {
  [key: string]: unknown;
  type?: unknown;
  class_id?: unknown;
  email?: unknown;
};

/** Classes a teacher is class/subject teacher of, by assignment email. */
export function teacherClassIds(
  assignments: AssignmentLike[],
  email: string
): Set<string> {
  const mine = email.trim().toLowerCase();
  const out = new Set<string>();
  if (!mine) return out;
  for (const a of assignments) {
    if (
      (a.type === "class_teacher" || a.type === "subject_teacher") &&
      typeof a.class_id === "string" &&
      typeof a.email === "string" &&
      a.email.trim().toLowerCase() === mine
    )
      out.add(a.class_id);
  }
  return out;
}

/**
 * Whether a Teacher event targets only their assigned classes/students.
 * Admin scope is checked by the caller (full scope). Attendance/results
 * students must exist and belong to an assigned class; a broadcast may
 * name only assigned classes. Returns an error message, or null if in
 * scope (or the kind needs no class scope, e.g. test-to-self).
 */
export function teacherScopeError(
  event: NotificationEvent,
  assignedClassIds: Set<string>,
  students: { id: string; class_id?: unknown }[]
): string | null {
  const outOfScope =
    "This notification targets a class or student outside your assigned classes.";
  switch (event.kind) {
    case "broadcast": {
      const classIds = event.audience.class_ids ?? [];
      if (!classIds.length || classIds.some((id) => !assignedClassIds.has(id)))
        return outOfScope;
      return null;
    }
    case "attendance_absent":
    case "results_published": {
      if (
        event.kind === "attendance_absent" &&
        event.class_id &&
        !assignedClassIds.has(event.class_id)
      )
        return outOfScope;
      const byId = new Map(students.map((st) => [st.id, st]));
      for (const studentId of event.student_ids) {
        const student = byId.get(studentId);
        if (!student || typeof student.class_id !== "string") return outOfScope;
        if (!assignedClassIds.has(student.class_id)) return outOfScope;
        if (
          event.kind === "attendance_absent" &&
          event.class_id &&
          student.class_id !== event.class_id
        )
          return outOfScope;
      }
      return null;
    }
    default:
      return null;
  }
}

// ---------- server-namespaced dedupe (F-57d1149c66 / F-e7125a58db) ----------

type Actor = { uid: string; email: string; role: string | null };

/**
 * Caller occurrence discriminators are honoured for Admins only. For a
 * teacher, varying `occurrence` must not re-send the same attendance /
 * results event (the deterministic kind+student+date/term key dedupes).
 */
export function effectiveOccurrence(
  occurrence: string | undefined,
  actor: Actor
): string | undefined {
  return actor.role === "Admin" ? occurrence : undefined;
}

/**
 * Broadcast dedupe base, always namespaced by kind + actor so a caller
 * key can never pre-claim a fee/attendance/results/leave slot. Non-admin
 * caller keys are ignored entirely: the base derives server-side from
 * actor + content + audience + channels, so identical repeats dedupe
 * (cumulative caps bound reworded repeats).
 */
export function broadcastDedupeBase(
  event: Extract<NotificationEvent, { kind: "broadcast" }>,
  actor: Actor
): string {
  if (actor.role !== "Admin" || !event.dedupe_key) {
    const content = dedupeKey([
      event.title,
      event.body,
      JSON.stringify(event.audience),
      event.channels?.sms ? "sms" : "nosms",
      event.channels?.push === false ? "nopush" : "push",
    ]);
    return `broadcast:${actor.uid}:${content}`;
  }
  return `broadcast:${actor.uid}:${event.dedupe_key}`;
}

// ---------- cumulative daily caps (F-5c2c22feb7 / F-eab085adfc) ----------

export type NotificationCaps = {
  /** SMS segments per actor per day (Asia/Kathmandu). */
  smsActorPerDay: number;
  /** SMS segments per actor+recipient phone per day. */
  smsRecipientPerDay: number;
  pushActorPerDay: number;
  pushRecipientPerDay: number;
  /** Test sends are capped separately and much lower, in addition. */
  testSmsActorPerDay: number;
  testSmsRecipientPerDay: number;
  testPushActorPerDay: number;
  /** Segment budget for one SMS text (cost per message). */
  smsMaxSegments: number;
};

/**
 * Reasonable daily ceilings: a teacher can SMS a few whole classes and
 * send attendance/results alerts, but cannot spam or run up the bill;
 * an admin can run school-wide sends, still capped. Test sends (incl.
 * admin test to an entered phone) are tightly capped.
 */
export function notificationCaps(role: string | null): NotificationCaps {
  return role === "Admin"
    ? {
        smsActorPerDay: 3000,
        smsRecipientPerDay: 20,
        pushActorPerDay: 10000,
        pushRecipientPerDay: 60,
        testSmsActorPerDay: 20,
        testSmsRecipientPerDay: 5,
        testPushActorPerDay: 50,
        smsMaxSegments: 8,
      }
    : {
        smsActorPerDay: 300,
        smsRecipientPerDay: 10,
        pushActorPerDay: 1000,
        pushRecipientPerDay: 30,
        testSmsActorPerDay: 10,
        testSmsRecipientPerDay: 5,
        testPushActorPerDay: 20,
        smsMaxSegments: 3,
      };
}

/**
 * Counter doc id in notification_usage (server-only collection).
 * Hash-only: the slug form would embed recipient phone numbers / uids
 * in document ids.
 */
export function usageCounterId(parts: (string | number)[]): string {
  return `usage-${dedupeKey(["usage", ...parts]).split("-").pop()}`;
}

/**
 * Reserve `units` against a daily cap via an atomic counter increment.
 * Returns false when the reservation exceeds the cap (nothing may be
 * sent). Counter failures throw — callers fail closed.
 */
export async function reserveUsage(
  increment: (counterId: string, units: number) => Promise<number>,
  counterId: string,
  units: number,
  cap: number
): Promise<boolean> {
  if (units < 1 || cap < 1) return false;
  const count = await increment(counterId, units);
  return count <= cap;
}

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
          kind: event.kind,
          category: "attendance",
          message: templates.attendanceAbsent({
            studentName: str(s.name) || "Your child",
            date: event.date,
            schoolName,
          }),
          audience: { student_ids: [studentId] },
          dedupeBase: `attendance:${studentId}:${event.date}${effectiveOccurrence(event.occurrence, actor) ? `:${effectiveOccurrence(event.occurrence, actor)}` : ""}`,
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
          kind: event.kind,
          category: "fee",
          message: templates.feeInvoice({
            studentName: str(inv.student_name) || "your child",
            amount: Math.max(0, num(inv.payable) - num(inv.paid)),
            dueDate: str(inv.due_date),
            month: str(inv.month) || undefined,
          }),
          audience: { student_ids: [str(inv.student_id)] },
          dedupeBase: `fee-invoice:${invoiceId}${effectiveOccurrence(event.occurrence, actor) ? `:${effectiveOccurrence(event.occurrence, actor)}` : ""}`,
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
            kind: event.kind,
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
            kind: event.kind,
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
          kind: event.kind,
          category: "results",
          message: templates.resultsPublished({
            studentName: str(s.name) || "Your child",
            examTerm: event.exam_term,
          }),
          audience: { student_ids: [studentId] },
          dedupeBase: `results:${studentId}:${event.exam_term}${effectiveOccurrence(event.occurrence, actor) ? `:${effectiveOccurrence(event.occurrence, actor)}` : ""}`,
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
          kind: event.kind,
          category: "leave",
          message: templates.leaveDecision({
            status: leave.status,
            startDate: str(leave.start_date),
            endDate: str(leave.end_date),
          }),
          audience: { staff_ids: [str(leave.staff_id)] },
          dedupeBase: `leave:${event.leave_id}:${leave.status}${effectiveOccurrence(event.occurrence, actor) ? `:${effectiveOccurrence(event.occurrence, actor)}` : ""}`,
          channels: { push: true, sms: true },
        },
      ];
    }
    case "broadcast":
      return [
        {
          kind: event.kind,
          category: "broadcast",
          message: templates.broadcast({ title: event.title, body: event.body }),
          audience: event.audience,
          dedupeBase: broadcastDedupeBase(event, actor),
          channels: {
            push: event.channels?.push !== false,
            sms: event.channels?.sms === true, // SMS costs money: explicit opt-in
          },
        },
      ];
    case "test":
      return [
        {
          kind: event.kind,
          category: "system",
          message: templates.test({ schoolName }),
          audience: { user_emails: [actor.email], phones: event.phone ? [event.phone] : undefined },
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

// ---------- event validation (shared by dispatch route + outbox) ----------

const occurrence = (e: Record<string, unknown>): string | undefined =>
  typeof e.occurrence === "string" && e.occurrence.length <= 100
    ? e.occurrence
    : undefined;

const strArr = (v: unknown, max = 500): string[] | null =>
  Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && x.length <= 200)
    ? (v as string[])
    : null;

/** Validate an untrusted event payload. Returns null when malformed. */
export function parseEvent(raw: unknown): NotificationEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  switch (e.kind) {
    case "attendance_absent": {
      const ids = strArr(e.student_ids, 200);
      if (!ids || typeof e.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return null;
      return {
        kind: "attendance_absent",
        date: e.date,
        class_id: typeof e.class_id === "string" && e.class_id.length <= 200 ? e.class_id : undefined,
        student_ids: ids,
        occurrence: occurrence(e),
      };
    }
    case "fee_invoice": {
      const ids = strArr(e.invoice_ids);
      return ids ? { kind: "fee_invoice", invoice_ids: ids, occurrence: occurrence(e) } : null;
    }
    case "fee_reminders":
      return { kind: "fee_reminders" };
    case "results_published": {
      const ids = strArr(e.student_ids);
      if (!ids || typeof e.exam_term !== "string" || !e.exam_term || e.exam_term.length > 100)
        return null;
      return { kind: "results_published", student_ids: ids, exam_term: e.exam_term, occurrence: occurrence(e) };
    }
    case "leave_decision":
      return typeof e.leave_id === "string" && e.leave_id.length <= 200
        ? { kind: "leave_decision", leave_id: e.leave_id, occurrence: occurrence(e) }
        : null;
    case "broadcast": {
      if (
        typeof e.title !== "string" || !e.title.trim() || e.title.length > 200 ||
        typeof e.body !== "string" || !e.body.trim() || e.body.length > 2000 ||
        !e.audience || typeof e.audience !== "object"
      )
        return null;
      const a = e.audience as Record<string, unknown>;
      const audience = {
        student_ids: a.student_ids === undefined ? undefined : strArr(a.student_ids) ?? undefined,
        class_ids: a.class_ids === undefined ? undefined : strArr(a.class_ids, 100) ?? undefined,
        roles:
          a.roles === undefined
            ? undefined
            : (strArr(a.roles, 10) ?? []).filter((r) =>
                ["Admin", "Teacher", "Student", "Parent"].includes(r)
              ),
        staff_ids: a.staff_ids === undefined ? undefined : strArr(a.staff_ids) ?? undefined,
      };
      if (
        !audience.student_ids?.length && !audience.class_ids?.length &&
        !audience.roles?.length && !audience.staff_ids?.length
      )
        return null;
      const ch = (e.channels ?? {}) as Record<string, unknown>;
      return {
        kind: "broadcast",
        title: e.title.trim(),
        body: e.body.trim(),
        audience,
        channels: { push: ch.push !== false, sms: ch.sms === true },
        dedupe_key: typeof e.dedupe_key === "string" ? e.dedupe_key.slice(0, 200) : undefined,
      };
    }
    case "test": {
      const ch = (e.channels ?? {}) as Record<string, unknown>;
      const phone =
        e.phone === undefined ? undefined : normalizeNepalPhone(e.phone) ?? undefined;
      if (e.phone !== undefined && !phone) return null;
      return {
        kind: "test",
        channels: { push: ch.push !== false, sms: ch.sms === true },
        phone,
      };
    }
    default:
      return null;
  }
}

/**
 * Who may trigger what. Admin: everything. Teacher: attendance, results,
 * class broadcasts and a test to self. Student/Parent: nothing (they
 * receive; they never send). Fee/leave triggers are admin-only so a
 * teacher account can never spend SMS credits on money messages.
 */
export function eventAllowedForRole(event: NotificationEvent, role: string | null): boolean {
  if (role === "Admin") return true;
  if (role !== "Teacher") return false;
  switch (event.kind) {
    case "attendance_absent":
    case "results_published":
      return true;
    case "test":
      // A test to an entered phone number spends SMS credits on an
      // arbitrary recipient: admin-only. Teachers test to themselves.
      return !event.phone;
    case "broadcast":
      return Boolean(
        event.audience.class_ids?.length &&
          !event.audience.roles?.length &&
          !event.audience.staff_ids?.length &&
          !event.audience.student_ids?.length
      );
    default:
      return false;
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

  // Defence in depth: routes/outbox check this too, but the engine
  // itself never sends outside the actor's role.
  if (!eventAllowedForRole(event, actor.role)) {
    throw new NotificationDispatchError(
      403,
      "You do not have permission to send this notification."
    );
  }
  const needsScope =
    actor.role === "Teacher" &&
    (event.kind === "broadcast" ||
      event.kind === "attendance_absent" ||
      event.kind === "results_published");
  const [users, students, staff, prefsDocs, tokenDocs, schoolSettings, privateSettings, assignments] =
    await Promise.all([
      db.list("users"),
      db.list("students"),
      db.list("staff"),
      db.list("notification_preferences"),
      db.list("device_tokens"),
      db.get("settings", "notifications"),
      // Admin-only doc holding guardian SMS opt-out phones
      // (F-8b653ee5b4); legacy opt-outs in the public doc are honoured
      // server-side only until migrated.
      db.get("settings", "notifications_private"),
      needsScope ? db.list("assignments") : Promise.resolve([]),
    ]);
  // Guardian SMS consent recorded at admission: an explicit "no"
  // (guardian_consent.sms === false) is honoured as an opt-out for that
  // student's phone, alongside the admin-managed opt-out list. Students
  // with no recorded consent keep operational SMS (existing behaviour).
  const consentOptOutPhones = new Set<string>();
  for (const st of students as Record<string, unknown>[]) {
    const consent = st.guardian_consent as { sms?: unknown } | undefined;
    if (consent?.sms === false && typeof st.phone === "string") {
      const n = normalizeNepalPhone(st.phone);
      if (n) consentOptOutPhones.add(n);
    }
  }
  const school = mergeSchoolNotificationSettings(
    schoolSettings as SchoolNotificationSettings | null,
    privateSettings as SchoolNotificationSettings | null,
    { legacyOptOutFallback: true }
  );
  // Teacher scope (F-8c854ee9c5): broadcast/attendance/results targets
  // must be in the teacher's assigned classes. Admin keeps full scope.
  // For outbox events the actor here is the creator (see processOutbox),
  // so an admin/cron dispatch cannot launder an out-of-scope event.
  if (needsScope) {
    const scopeError = teacherScopeError(
      event,
      teacherClassIds(assignments, actor.email),
      students
    );
    if (scopeError) throw new NotificationDispatchError(403, scopeError);
  }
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
  let smsAttempted = 0; // segments attempted this dispatch
  const caps = notificationCaps(actor.role);
  const usageDay = todayKathmandu();
  const incrementUsage = (counterId: string, units: number) =>
    db.incrementCounter("notification_usage", counterId, units);
  /**
   * Reserve against the cumulative daily caps BEFORE any provider send
   * (F-5c2c22feb7). Actor + actor/recipient counters persist in
   * Firestore, so caps hold across dispatches, outbox and cron. Test
   * sends reserve against their own lower caps in addition. A counter
   * failure fails closed: the send is skipped_cap, never sent uncapped.
   */
  const reserveDaily = async (
    channel: "sms" | "push",
    recipientId: string,
    units: number,
    isTest: boolean
  ): Promise<boolean> => {
    try {
      const actorCap =
        channel === "sms" ? caps.smsActorPerDay : caps.pushActorPerDay;
      const recipientCap =
        channel === "sms" ? caps.smsRecipientPerDay : caps.pushRecipientPerDay;
      if (
        !(await reserveUsage(
          incrementUsage,
          usageCounterId([usageDay, channel, "actor", actor.uid]),
          units,
          actorCap
        ))
      )
        return false;
      if (
        !(await reserveUsage(
          incrementUsage,
          usageCounterId([usageDay, channel, "recipient", actor.uid, recipientId]),
          units,
          recipientCap
        ))
      )
        return false;
      if (isTest) {
        const testActorCap =
          channel === "sms" ? caps.testSmsActorPerDay : caps.testPushActorPerDay;
        if (
          !(await reserveUsage(
            incrementUsage,
            usageCounterId([usageDay, channel, "test-actor", actor.uid]),
            units,
            testActorCap
          ))
        )
          return false;
        if (
          channel === "sms" &&
          !(await reserveUsage(
            incrementUsage,
            usageCounterId([usageDay, channel, "test-recipient", actor.uid, recipientId]),
            units,
            caps.testSmsRecipientPerDay
          ))
        )
          return false;
      }
      return true;
    } catch {
      return false;
    }
  };
  const bump = (bag: Record<string, number>, status: string) => {
    bag[status] = (bag[status] ?? 0) + 1;
  };

  // Claim a delivery row, re-claiming a previous retryable outcome
  // (failed / not_configured / skipped_*) instead of deduping forever.
  // Delete-then-createIfAbsent keeps the claim atomic against a
  // concurrent dispatch: only one creator wins.
  const claimDelivery = async (
    deliveryId: string,
    data: Record<string, unknown>
  ): Promise<boolean> => {
    if (await db.createIfAbsent("notification_deliveries", deliveryId, data)) return true;
    const existing = await db.get("notification_deliveries", deliveryId);
    if (
      !existing ||
      !deliveryRetryable(
        typeof existing.status === "string" ? existing.status : null,
        typeof existing.created_at === "string" ? existing.created_at : null
      )
    )
      return false;
    await db.delete("notification_deliveries", deliveryId);
    return db.createIfAbsent("notification_deliveries", deliveryId, data);
  };

  for (const job of jobs) {
    // One SMS per guardian number per job, even when Parent + Student
    // accounts (and a guardian-only recipient) share that number.
    const smsPhonesDone = new Set<string>();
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
      const message = {
        ...job.message,
        href: hrefForRole(job.category, recipient.role, job.message.href),
      };

      // In-app inbox (per recipient; deterministic id = dedupe).
      if (recipient.uid || recipient.email || recipient.student_id) {
        const inboxId = dedupeKey([job.dedupeBase, recipient.key, "inapp"]);
        const created = await db.createIfAbsent("notifications", inboxId, {
          title: job.message.title,
          body: job.message.body,
          href: message.href,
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
        const claimed = await claimDelivery(deliveryId, {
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
        } else if (
          status === "queued" &&
          !(await reserveDaily("push", recipient.key, 1, job.kind === "test"))
        ) {
          status = "skipped_cap";
          await db.patch("notification_deliveries", deliveryId, { status });
          bump(summary.push, status);
        } else if (status === "queued") {
          let anyOk = false;
          for (const t of tokens.slice(0, 5)) {
            const result = await sendPush(t.token, message, job.category);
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
        // 480-char cap, then segment budget (teacher 3 / admin 8):
        // a long Nepali text must not silently bill ~8 segments.
        const text = truncateSmsToSegments(smsText(job.message), caps.smsMaxSegments);
        const segments = smsSegments(text).segments;
        const deliveryId = dedupeKey([job.dedupeBase, recipient.key, "sms"]);
        let status: string;
        if (!channelAllowed(prefs, school, job.category, "sms")) status = "skipped_opt_out";
        else if (isPhoneOptedOut(phone, school?.sms_opt_out_phones) || (phone && consentOptOutPhones.has(phone))) status = "skipped_opt_out";
        else if (!phone) status = "skipped_no_phone";
        else if (smsPhonesDone.has(phone)) status = "skipped_duplicate_phone";
        else if (!smsProvider()?.configured) status = "not_configured";
        else if (smsAttempted + segments > smsCap) status = "skipped_cap";
        else status = "queued";
        const claimed = await claimDelivery(deliveryId, {
          category: job.category,
          channel: "sms",
          status,
          recipient_uid: recipient.uid,
          recipient_email: recipient.email?.toLowerCase(),
          recipient_role: recipient.role,
          recipient_student_id: recipient.student_id,
          recipient_phone_masked: phone ? maskPhone(phone) : undefined,
          title: job.message.title,
          segments,
          dedupe_key: job.dedupeBase,
          created_at: now,
        });
        if (!claimed) {
          summary.deduped++;
        } else if (
          status === "queued" &&
          phone &&
          !(await reserveDaily("sms", phone, segments, job.kind === "test"))
        ) {
          status = "skipped_cap";
          await db.patch("notification_deliveries", deliveryId, { status });
          bump(summary.sms, status);
        } else if (status === "queued" && phone) {
          smsAttempted += segments;
          const result = await sendSms(phone, text);
          status = result.ok ? "sent" : "failed";
          if (result.ok) smsPhonesDone.add(phone);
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
  summary.retryable = [summary.push, summary.sms].reduce(
    (n, bag) =>
      n +
      Object.entries(bag)
        .filter(([status]) =>
          ["failed", "not_configured", "skipped_cap"].includes(status)
        )
        .reduce((m, [, count]) => m + count, 0),
    0
  );
  return summary;
}

/** Process a client-created outbox doc, then mark it with the outcome.
 *
 * The embedded event is untrusted (a client wrote it under rules that only
 * checked the category label), so it is re-validated here exactly like a
 * direct dispatch: shape via parseEvent, category bound to event.kind, and
 * kind+audience checked against BOTH the actor's role and the creator's
 * provisioned role and assigned-class scope — a teacher cannot queue a
 * school-wide broadcast for an
 * admin/cron to dispatch later. Malformed or out-of-scope events are
 * marked `invalid` instead of 500ing or retrying forever. */
export async function processOutbox(
  outboxId: string,
  actor: { uid: string; email: string; role: string | null },
  opts: { force?: boolean; viaCron?: boolean } = {}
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
  if (!outbox) throw new NotificationDispatchError(404, "Outbox event not found.");
  if (outbox.status === "invalid") {
    throw new NotificationDispatchError(
      422,
      typeof outbox.last_error === "string"
        ? outbox.last_error
        : "This outbox event is invalid and will not be sent."
    );
  }
  if (outbox.status === "processed" && !(opts.force && actor.role === "Admin")) {
    return {
      configured: true, recipients: 0, inapp: 0, push: {}, sms: {}, deduped: 1,
      outboxStatus: "processed",
    };
  }

  const markInvalid = async (message: string) => {
    await db
      .patch("notification_outbox", outboxId, {
        status: "invalid",
        last_error: message.slice(0, 500),
        processed_at: new Date().toISOString(),
      })
      .catch(() => {});
    throw new NotificationDispatchError(422, message);
  };

  const event = parseEvent(outbox.event);
  if (!event) {
    return markInvalid("Outbox event is malformed; it will not be sent.");
  }
  if (outbox.category !== categoryForEventKind(event.kind)) {
    return markInvalid(
      "Outbox category does not match the embedded event; it will not be sent."
    );
  }

  const creatorUid =
    typeof outbox.created_by_uid === "string" ? outbox.created_by_uid : "";
  const creatorEmail =
    typeof outbox.created_by_email === "string"
      ? outbox.created_by_email.toLowerCase()
      : "";
  const isCreator =
    (creatorUid && creatorUid === actor.uid) ||
    (creatorEmail && creatorEmail === actor.email.toLowerCase());
  if (actor.role !== "Admin" && !isCreator) {
    throw new NotificationDispatchError(
      403,
      "You do not have permission to dispatch this notification."
    );
  }
  if (!eventAllowedForRole(event, actor.role)) {
    return markInvalid("You do not have permission to send this notification.");
  }

  // Creator's provisioned role bounds the event even when an admin or the
  // cron dispatches it later.
  let creatorRole: string | null = null;
  const creatorDoc =
    (creatorUid ? await db.get("users", creatorUid) : null) ??
    (creatorEmail ? await db.get("users", creatorEmail) : null);
  if (typeof creatorDoc?.role === "string") creatorRole = creatorDoc.role;
  if (creatorRole) {
    if (!eventAllowedForRole(event, creatorRole)) {
      return markInvalid(
        "This notification is outside its creator's sending rights; it will not be sent."
      );
    }
  } else if (opts.viaCron || actor.role !== "Admin") {
    // No provisioned creator record: only a deliberate admin dispatch may
    // send it; the cron never auto-sends orphaned events.
    throw new NotificationDispatchError(
      403,
      "The creator of this notification is no longer provisioned; an admin must review it before sending."
    );
  }

  // The creator is the effective sender: teacher scope, dedupe
  // namespace and cumulative caps all bind to the creator, so an
  // admin/cron dispatch cannot launder an out-of-scope or over-cap
  // teacher event (F-8c854ee9c5). Only an orphaned event deliberately
  // dispatched by an admin (handled above) sends as that admin.
  const effectiveActor = creatorRole
    ? {
        uid: creatorUid || String(creatorDoc?.id ?? actor.uid),
        email:
          creatorEmail ||
          (typeof creatorDoc?.email === "string" ? creatorDoc.email : actor.email),
        role: creatorRole,
      }
    : actor;
  let summary: DispatchSummary;
  try {
    summary = await processNotificationEvent(event, effectiveActor);
  } catch (err) {
    if (err instanceof NotificationDispatchError && err.status === 403) {
      return markInvalid(err.message);
    }
    throw err;
  }
  const outboxStatus = !summary.configured
    ? "not_configured"
    : (summary.retryable ?? 0) > 0
      ? "partial_retryable"
      : "processed";
  await db.patch("notification_outbox", outboxId, {
    status: outboxStatus,
    processed_at: new Date().toISOString(),
    summary: JSON.stringify(summary).slice(0, 2000),
    last_error: null,
  });
  return { ...summary, outboxStatus };
}

/** Reprocess stranded outbox events (queued / not_configured /
 *  partial_retryable), oldest first, bounded. Used by the cron so events
 *  queued before providers were configured are not stranded forever. */
export async function processStrandedOutbox(limit = 20): Promise<{
  attempted: number;
  processed: number;
  stillRetryable: number;
  invalid: number;
  skipped: number;
}> {
  const out = { attempted: 0, processed: 0, stillRetryable: 0, invalid: 0, skipped: 0 };
  const db = await adminDb();
  if (!db) return out;
  const docs = (await db.list("notification_outbox", 500))
    .filter((d) =>
      ["queued", "not_configured", "partial_retryable"].includes(String(d.status))
    )
    .sort((a, b) =>
      String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""))
    )
    .slice(0, limit);
  for (const doc of docs) {
    out.attempted++;
    try {
      const result = await processOutbox(
        doc.id,
        { uid: "cron", email: "", role: "Admin" },
        { viaCron: true }
      );
      if (result.outboxStatus === "processed") out.processed++;
      else out.stillRetryable++;
    } catch (e) {
      if (e instanceof NotificationDispatchError && e.status === 422) out.invalid++;
      else out.skipped++;
    }
  }
  return out;
}
