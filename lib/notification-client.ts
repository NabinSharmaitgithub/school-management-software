"use client";

/**
 * Client side of notifications: outbox creation + dispatch call, inbox,
 * preferences, and FCM web-push registration. Sending itself is always
 * server-side; this module never sees a provider secret.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { auth, db, firebaseApp, firebaseConfig } from "@/lib/firebase";
import {
  categoryForEventKind,
  dedupeKey,
  mergePreferences,
  mergeSchoolNotificationSettings,
  splitSchoolNotificationSettings,
  type NotificationCategory,
  type NotificationPreferences,
  type SchoolNotificationSettings,
} from "@/lib/notifications";
import type { NotificationEvent } from "@/lib/server/notifications";

export type { NotificationEvent };

export type InboxNotification = {
  id: string;
  title: string;
  body?: string;
  href?: string;
  category?: NotificationCategory;
  read: boolean;
  created_at?: string;
  createdAt?: unknown;
};

export type DeliveryLog = {
  id: string;
  category?: string;
  channel?: string;
  status?: string;
  provider?: string;
  recipient_email?: string;
  recipient_phone_masked?: string;
  recipient_role?: string;
  title?: string;
  segments?: number;
  error?: string;
  created_at?: string;
  sent_at?: string;
};

export type DispatchSummary = {
  configured: boolean;
  recipients: number;
  inapp: number;
  push: Record<string, number>;
  sms: Record<string, number>;
  deduped: number;
  retryable?: number;
  note?: string;
  outboxStatus?: string;
};

async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const user = auth?.currentUser;
  if (!user) throw new Error("Sign in required.");
  const idToken = await user.getIdToken();
  return fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
      ...(init.headers ?? {}),
    },
  });
}

/**
 * Queue an event in the outbox (deterministic id, so re-saves dedupe) and
 * ask the server to dispatch it. If the server is not configured the event
 * stays in the outbox as not_configured — visible, retryable, never
 * reported as sent. Throws only on transport/auth failure; use
 * notifySafely() from business flows.
 */
export async function dispatchNotification(
  event: NotificationEvent
): Promise<DispatchSummary> {
  const user = auth?.currentUser;
  if (!user || !db) throw new Error("Sign in required.");
  const outboxId = dedupeKey([event.kind, JSON.stringify(event)]);
  const ref = doc(db, "notification_outbox", outboxId);
  const existing = await getDoc(ref).catch(() => null);
  if (existing?.exists() && existing.data()?.status === "invalid") {
    throw new Error(
      "This notification was rejected as invalid (outside your sending rights) and will not be sent."
    );
  }
  if (!existing?.exists()) {
    await setDoc(ref, {
      category: categoryForEventKind(event.kind),
      event,
      status: "queued",
      created_by_uid: user.uid,
      created_by_email: (user.email ?? "").toLowerCase(),
      created_at: new Date().toISOString(),
    });
  }
  const res = await authedFetch("/api/notifications/dispatch", {
    method: "POST",
    body: JSON.stringify({ outbox_id: outboxId }),
  });
  const data = (await res.json().catch(() => ({}))) as DispatchSummary & { error?: string };
  if (!res.ok) throw new Error(data.error || "Notification dispatch failed.");
  return data;
}

export type OutboxEntry = {
  id: string;
  category?: string;
  status?: string;
  created_by_email?: string;
  created_at?: string;
  processed_at?: string;
  summary?: string;
  last_error?: string;
  event?: { kind?: string; title?: string };
};

/** Admin retry of a stranded/failed outbox event (force re-dispatch;
 *  already-sent deliveries dedupe server-side). */
export async function retryOutbox(outboxId: string): Promise<DispatchSummary> {
  const res = await authedFetch("/api/notifications/dispatch", {
    method: "POST",
    body: JSON.stringify({ outbox_id: outboxId, retry: true }),
  });
  const data = (await res.json().catch(() => ({}))) as DispatchSummary & { error?: string };
  if (!res.ok) throw new Error(data.error || "Retry failed.");
  return data;
}

/** Fire-and-forget variant: a notification failure must never break the
 *  attendance save / invoice generation / etc. that triggered it. */
export function notifySafely(event: NotificationEvent): void {
  dispatchNotification(event).catch(() => {
    /* queued in the outbox when possible; surfaced in Admin Settings */
  });
}

export type NotificationStatus = {
  serviceAccountConfigured: boolean;
  push: { configured: boolean; vapidConfigured: boolean; webConfigConfigured: boolean };
  sms: { configured: boolean; provider: string | null };
  cronConfigured: boolean;
};

/** Throws with the server's reason (e.g. "Account not provisioned.")
 *  instead of collapsing every failure into a misleading null. */
export async function fetchNotificationStatus(): Promise<NotificationStatus> {
  const res = await authedFetch("/api/notifications/status");
  const data = (await res.json().catch(() => ({}))) as NotificationStatus & {
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || `Status check failed (${res.status}).`);
  return data;
}

export async function sendTestNotification(
  sms: boolean,
  phone?: string
): Promise<DispatchSummary> {
  const res = await authedFetch("/api/notifications/test", {
    method: "POST",
    body: JSON.stringify({ sms, phone: phone?.trim() || undefined }),
  });
  const data = (await res.json().catch(() => ({}))) as DispatchSummary & { error?: string };
  if (!res.ok) throw new Error(data.error || "Test notification failed.");
  return data;
}

export async function runFeeReminders(): Promise<DispatchSummary> {
  const res = await authedFetch("/api/notifications/dispatch", {
    method: "POST",
    body: JSON.stringify({ event: { kind: "fee_reminders" } }),
  });
  const data = (await res.json().catch(() => ({}))) as DispatchSummary & { error?: string };
  if (!res.ok) throw new Error(data.error || "Fee reminders failed.");
  return data;
}

// ---------- inbox ----------

export async function listMyNotifications(
  studentIds: string[] = [],
  max = 50
): Promise<InboxNotification[]> {
  const user = auth?.currentUser;
  if (!user || !db) return [];
  const queries = [
    query(collection(db, "notifications"), where("recipient_uid", "==", user.uid), limit(100)),
  ];
  if (user.email) {
    queries.push(
      query(
        collection(db, "notifications"),
        where("recipient_email", "==", user.email.toLowerCase()),
        limit(100)
      )
    );
  }
  for (const sid of studentIds.slice(0, 5)) {
    queries.push(
      query(
        collection(db, "notifications"),
        where("recipient_student_id", "==", sid),
        limit(100)
      )
    );
  }
  const snaps = await Promise.all(queries.map((q) => getDocs(q).catch(() => null)));
  const byId = new Map<string, InboxNotification>();
  for (const snap of snaps) {
    snap?.docs.forEach((d) => byId.set(d.id, { ...(d.data() as InboxNotification), id: d.id }));
  }
  const ts = (n: InboxNotification) =>
    n.created_at ? Date.parse(n.created_at) || 0 : 0;
  return [...byId.values()].sort((a, b) => ts(b) - ts(a)).slice(0, max);
}

export async function markNotificationRead(id: string) {
  if (!db) return;
  await updateDoc(doc(db, "notifications", id), { read: true });
}

export async function markMyNotificationsRead(items: InboxNotification[]) {
  await Promise.all(
    items.filter((n) => !n.read).map((n) => markNotificationRead(n.id).catch(() => {}))
  );
}

// ---------- preferences & school settings ----------

export async function getMyPreferences(): Promise<NotificationPreferences> {
  const user = auth?.currentUser;
  if (!user || !db) return mergePreferences(null);
  const snap = await getDoc(doc(db, "notification_preferences", user.uid)).catch(() => null);
  return mergePreferences(
    snap?.exists() ? (snap.data() as Partial<NotificationPreferences>) : null
  );
}

export async function saveMyPreferences(prefs: NotificationPreferences) {
  const user = auth?.currentUser;
  if (!user || !db) throw new Error("Sign in required.");
  await setDoc(doc(db, "notification_preferences", user.uid), {
    ...prefs,
    uid: user.uid,
    email: (user.email ?? "").toLowerCase(),
    updated_at: new Date().toISOString(),
  });
}

/**
 * School switches (settings/notifications, provisioned-readable) plus
 * guardian SMS opt-out phones from the admin-only
 * settings/notifications_private doc (F-8b653ee5b4). Opt-outs are never
 * read back from the public doc on the client; the server alone keeps a
 * legacy fallback. Throws on load failure so callers can gate editing
 * instead of saving over stored settings from defaults (F-bb0a269041).
 */
export async function getSchoolNotificationSettings(): Promise<SchoolNotificationSettings> {
  if (!db) throw new Error("Firebase is not configured.");
  const [publicSnap, privateSnap] = await Promise.all([
    getDoc(doc(db, "settings", "notifications")),
    getDoc(doc(db, "settings", "notifications_private")),
  ]);
  return mergeSchoolNotificationSettings(
    publicSnap.exists() ? (publicSnap.data() as SchoolNotificationSettings) : null,
    privateSnap.exists() ? (privateSnap.data() as SchoolNotificationSettings) : null
  );
}

/**
 * Merge-save school settings: only the supplied fields are written, and
 * sms_opt_out_phones (if supplied) goes to the private doc only — never
 * into the provisioned-readable switches doc, and a switches save can
 * never wipe the opt-out list (F-bb0a269041 / F-8b653ee5b4).
 */
export async function saveSchoolNotificationSettings(s: SchoolNotificationSettings) {
  if (!db) throw new Error("Sign in required.");
  const { publicSettings, privateSettings } = splitSchoolNotificationSettings(s);
  const updated_at = new Date().toISOString();
  await setDoc(
    doc(db, "settings", "notifications"),
    { ...publicSettings, updated_at },
    { merge: true }
  );
  if (privateSettings) {
    await setDoc(
      doc(db, "settings", "notifications_private"),
      { ...privateSettings, updated_at },
      { merge: true }
    );
  }
}

/** Merge-save one school-wide category/channel switch (changed path only). */
export async function saveSchoolNotificationSwitch(
  category: NotificationCategory,
  channel: "push" | "sms",
  value: boolean
) {
  if (!db) throw new Error("Sign in required.");
  await setDoc(
    doc(db, "settings", "notifications"),
    {
      categories: { [category]: { [channel]: value } },
      updated_at: new Date().toISOString(),
    },
    { merge: true }
  );
}

/** Merge-save the guardian SMS opt-out list to the admin-only doc. */
export async function saveSmsOptOutPhones(phones: string[]) {
  if (!db) throw new Error("Sign in required.");
  await setDoc(
    doc(db, "settings", "notifications_private"),
    { sms_opt_out_phones: phones, updated_at: new Date().toISOString() },
    { merge: true }
  );
}

// ---------- delivery log (admin) ----------

export async function listDeliveryLog(max = 200): Promise<DeliveryLog[]> {
  if (!db) return [];
  const snap = await getDocs(
    query(collection(db, "notification_deliveries"), orderBy("created_at", "desc"), limit(max))
  );
  return snap.docs.map((d) => ({ ...(d.data() as DeliveryLog), id: d.id }));
}

export async function listOutbox(max = 50): Promise<OutboxEntry[]> {
  if (!db) return [];
  const snap = await getDocs(
    query(collection(db, "notification_outbox"), orderBy("created_at", "desc"), limit(max))
  );
  return snap.docs.map((d) => ({ ...(d.data() as OutboxEntry), id: d.id }));
}

// ---------- FCM web push ----------

export type PushSupport =
  | { state: "unsupported"; reason: string }
  | { state: "not_configured"; reason: string }
  | { state: "denied" }
  | { state: "default" }
  | { state: "granted" };

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return { state: "unsupported", reason: "Not in a browser." };
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return {
      state: "unsupported",
      reason: "This browser does not support web push. On iPhone/iPad, add the portal to the Home Screen first (iOS 16.4+).",
    };
  }
  if (!process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY || !firebaseConfig.apiKey || !firebaseConfig.messagingSenderId) {
    return {
      state: "not_configured",
      reason: "Push is not configured yet (NEXT_PUBLIC_FIREBASE_VAPID_KEY / Firebase web config). See NOTIFICATIONS.md.",
    };
  }
  if (Notification.permission === "denied") return { state: "denied" };
  if (Notification.permission === "granted") return { state: "granted" };
  return { state: "default" };
}

async function tokenDocId(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  // Firebase web config is public; pass it to the SW via query string so
  // the static file needs no build-time templating.
  const qs = new URLSearchParams(
    Object.entries(firebaseConfig).filter(([, v]) => typeof v === "string") as [string, string][]
  );
  return navigator.serviceWorker.register(`/firebase-messaging-sw.js?${qs}`, {
    scope: "/firebase-cloud-messaging-push-scope",
  });
}

/**
 * Ask permission (only ever called from an explicit user action), get the
 * FCM token and store it against this user/device. Returns the token.
 */
export async function enablePushNotifications(): Promise<string> {
  const support = pushSupport();
  if (support.state === "unsupported" || support.state === "not_configured") {
    throw new Error(support.reason);
  }
  const user = auth?.currentUser;
  if (!user || !db || !firebaseApp) throw new Error("Sign in required.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notification permission was not granted. You can allow it in your browser site settings.");
  }
  const { getMessaging, getToken } = await import("firebase/messaging");
  const registration = await registerServiceWorker();
  const messaging = getMessaging(firebaseApp);
  const token = await getToken(messaging, {
    vapidKey: process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: registration,
  });
  if (!token) throw new Error("Could not get a push token for this device.");
  await setDoc(doc(db, "device_tokens", await tokenDocId(token)), {
    uid: user.uid,
    email: (user.email ?? "").toLowerCase(),
    token,
    platform: "web",
    user_agent: navigator.userAgent.slice(0, 300),
    updated_at: new Date().toISOString(),
  });
  localStorage.setItem("academix-push-token", token);
  return token;
}

/** Remove this device's token (sign-out / disable). Best-effort. */
export async function disablePushOnThisDevice(): Promise<void> {
  const token = localStorage.getItem("academix-push-token");
  localStorage.removeItem("academix-push-token");
  // Also revoke the browser push subscription itself, not just our record.
  try {
    if (firebaseApp) {
      const { getMessaging, deleteToken } = await import("firebase/messaging");
      await deleteToken(getMessaging(firebaseApp)).catch(() => {});
    }
  } catch { /* best-effort */ }
  if (!token || !db) return;
  await deleteDoc(doc(db, "device_tokens", await tokenDocId(token))).catch(() => {});
}

/** Foreground messages: show a toast instead of a system notification. */
export async function onForegroundPush(
  handler: (msg: { title: string; body: string; href?: string }) => void
): Promise<() => void> {
  if (!firebaseApp || pushSupport().state !== "granted") return () => {};
  try {
    const { getMessaging, onMessage } = await import("firebase/messaging");
    return onMessage(getMessaging(firebaseApp), (payload) => {
      handler({
        title: payload.data?.title ?? payload.notification?.title ?? "Notification",
        body: payload.data?.body ?? payload.notification?.body ?? "",
        href: payload.data?.href,
      });
    });
  } catch {
    return () => {};
  }
}
