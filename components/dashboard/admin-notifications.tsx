"use client";

/**
 * Admin Settings → Notifications: provider status (server-checked,
 * booleans only), school-wide channel switches, template previews with
 * SMS segment counts, test-send to self, fee-reminder run, delivery log.
 */
import { useEffect, useMemo, useState } from "react";
import { BellRing, CheckCircle2, MessageSquareText, Send, XCircle } from "lucide-react";
import {
  fetchNotificationStatus,
  getSchoolNotificationSettings,
  listDeliveryLog,
  runFeeReminders,
  saveSchoolNotificationSettings,
  sendTestNotification,
  type DeliveryLog,
} from "@/lib/notification-client";
import {
  CATEGORY_DESCRIPTIONS,
  CATEGORY_LABELS,
  NOTIFICATION_CATEGORIES,
  smsSegments,
  smsText,
  templates,
  type NotificationCategory,
  type SchoolNotificationSettings,
} from "@/lib/notifications";
import { Button, StatusPill } from "@/components/ui";

type Status = Awaited<ReturnType<typeof fetchNotificationStatus>>;

const TEMPLATE_PREVIEWS: { label: string; message: ReturnType<typeof templates.test> }[] = [
  { label: "Absent alert", message: templates.attendanceAbsent({ studentName: "Aarav Sharma", date: "2026-12-18" }) },
  { label: "Fee invoice", message: templates.feeInvoice({ studentName: "Aarav Sharma", amount: 12500, dueDate: "2026-12-28", month: "2026-12" }) },
  { label: "Fee due soon", message: templates.feeDueSoon({ studentName: "Aarav Sharma", amount: 12500, dueDate: "2026-12-28" }) },
  { label: "Fee overdue", message: templates.feeOverdue({ studentName: "Aarav Sharma", amount: 12500, dueDate: "2026-12-10" }) },
  { label: "Results published", message: templates.resultsPublished({ studentName: "Aarav Sharma", examTerm: "Second Term" }) },
  { label: "Leave decision", message: templates.leaveDecision({ status: "approved", startDate: "2026-12-20", endDate: "2026-12-22" }) },
];

function ConfigRow({ ok, label, hint }: { ok: boolean; label: string; hint: string }) {
  return (
    <li className="flex items-start gap-2 py-1.5 text-sm">
      {ok ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-300" aria-hidden="true" />
      ) : (
        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300" aria-hidden="true" />
      )}
      <span>
        <span className="font-medium text-on-surface">{label}: {ok ? "configured" : "not configured"}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </li>
  );
}

const card = "rounded-xl border border-border bg-surface p-5";

export function AdminNotifications() {
  const [status, setStatus] = useState<Status>(null);
  const [school, setSchool] = useState<SchoolNotificationSettings>({});
  const [log, setLog] = useState<DeliveryLog[]>([]);
  const [logError, setLogError] = useState("");
  const [channelFilter, setChannelFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [testSms, setTestSms] = useState(false);

  async function loadLog() {
    try {
      setLog(await listDeliveryLog());
      setLogError("");
    } catch (err) {
      setLogError((err as Error).message || "Could not load the delivery log.");
    }
  }

  useEffect(() => {
    fetchNotificationStatus().then(setStatus).catch(() => setStatus(null));
    getSchoolNotificationSettings().then(setSchool).catch(() => {});
    loadLog();
  }, []);

  async function toggle(cat: NotificationCategory, channel: "push" | "sms", value: boolean) {
    const next: SchoolNotificationSettings = {
      ...school,
      categories: {
        ...school.categories,
        [cat]: { ...school.categories?.[cat], [channel]: value },
      },
    };
    setSchool(next);
    try {
      await saveSchoolNotificationSettings(next);
      setMessage("School notification settings saved.");
    } catch (err) {
      setError((err as Error).message || "Could not save settings.");
    }
  }

  async function run(kind: "test" | "fees") {
    setBusy(kind);
    setError("");
    setMessage("");
    try {
      const result = kind === "test" ? await sendTestNotification(testSms) : await runFeeReminders();
      if (!result.configured) {
        setError(result.note ?? "Server notifications are not configured. Nothing was sent.");
      } else {
        const parts = [
          `${result.recipients} recipient(s)`,
          `${result.inapp} in-app`,
          `push: ${JSON.stringify(result.push)}`,
          `SMS: ${JSON.stringify(result.sms)}`,
          result.deduped ? `${result.deduped} deduped` : "",
        ].filter(Boolean);
        setMessage(`${kind === "test" ? "Test" : "Fee reminders"} done — ${parts.join(" · ")}`);
      }
      loadLog();
    } catch (err) {
      setError((err as Error).message || "Request failed.");
    } finally {
      setBusy("");
    }
  }

  const filteredLog = useMemo(
    () =>
      log.filter(
        (d) =>
          (channelFilter === "all" || d.channel === channelFilter) &&
          (statusFilter === "all" || d.status === statusFilter) &&
          (categoryFilter === "all" || d.category === categoryFilter)
      ),
    [log, channelFilter, statusFilter, categoryFilter]
  );

  const selectCls =
    "min-h-11 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-on-surface";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className={card} aria-labelledby="provider-status">
          <h3 id="provider-status" className="text-sm font-semibold text-on-surface">
            Provider configuration
          </h3>
          <p className="mt-1 text-xs text-muted">
            Checked on the server; secrets are never shown here. Setup steps are in
            NOTIFICATIONS.md. Until configured, events queue in the outbox and the
            delivery log says <em>not_configured</em> — nothing is faked as sent.
          </p>
          {status === null ? (
            <p className="mt-3 text-sm text-muted">
              Could not read server status (admin sign-in required).
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              <ConfigRow
                ok={status.serviceAccountConfigured}
                label="Firebase service account (server dispatch)"
                hint="FIREBASE_SERVICE_ACCOUNT_JSON — required for in-app inbox, push and SMS dispatch."
              />
              <ConfigRow
                ok={status.push.webConfigConfigured && status.push.vapidConfigured}
                label="Web push (FCM)"
                hint="NEXT_PUBLIC_FIREBASE_* web config + NEXT_PUBLIC_FIREBASE_VAPID_KEY (Cloud Messaging → Web Push certificates)."
              />
              <ConfigRow
                ok={status.sms.configured}
                label={`SMS provider${status.sms.provider ? ` (${status.sms.provider})` : ""}`}
                hint="SMS_PROVIDER + provider keys, e.g. SPARROW_SMS_TOKEN / SPARROW_SMS_FROM or AAKASH_SMS_AUTH_TOKEN."
              />
              <ConfigRow
                ok={status.cronConfigured}
                label="Daily fee reminders (cron)"
                hint="CRON_SECRET — Vercel Cron calls /api/notifications/cron daily (vercel.json)."
              />
            </ul>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="button" onClick={() => run("test")} loading={busy === "test"}>
              <Send className="h-4 w-4" aria-hidden="true" /> Send test to me
            </Button>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-on-surface">
              <input
                type="checkbox"
                checked={testSms}
                onChange={(e) => setTestSms(e.target.checked)}
                className="h-4 w-4 accent-teal-700"
              />
              Include SMS (to my number on file)
            </label>
            <Button type="button" variant="ghost" onClick={() => run("fees")} loading={busy === "fees"}>
              Run fee reminders now
            </Button>
          </div>
          {message && (
            <p role="status" className="mt-3 text-sm font-medium text-teal-800 dark:text-teal-200">
              {message}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-3 text-sm font-medium text-rose-700 dark:text-rose-300">
              {error}
            </p>
          )}
        </section>

        <section className={card} aria-labelledby="school-switches">
          <h3 id="school-switches" className="flex items-center gap-2 text-sm font-semibold text-on-surface">
            <BellRing className="h-4 w-4 text-primary" aria-hidden="true" />
            School-wide switches
          </h3>
          <p className="mt-1 text-xs text-muted">
            Turning a channel off here stops it for everyone, whatever their personal
            preferences say. In-app alerts always stay on. Broadcast SMS is additionally
            opt-in per message because it costs money.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[400px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-muted">
                  <th className="pb-2 pr-4 font-medium">Alert</th>
                  <th className="pb-2 pr-4 font-medium">Push</th>
                  <th className="pb-2 font-medium">SMS</th>
                </tr>
              </thead>
              <tbody>
                {NOTIFICATION_CATEGORIES.filter((c) => c.key !== "system").map(({ key: cat }) => (
                  <tr key={cat} className="border-t border-border">
                    <td className="py-2 pr-4">
                      <span className="block font-medium text-on-surface">{CATEGORY_LABELS[cat]}</span>
                      <span className="block text-xs text-muted">{CATEGORY_DESCRIPTIONS[cat]}</span>
                    </td>
                    {(["push", "sms"] as const).map((channel) => (
                      <td key={channel} className="py-2 pr-4">
                        <input
                          type="checkbox"
                          aria-label={`${CATEGORY_LABELS[cat]} ${channel} school-wide`}
                          checked={school.categories?.[cat]?.[channel] !== false}
                          onChange={(e) => toggle(cat, channel, e.target.checked)}
                          className="h-5 w-5 accent-teal-700"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className={card} aria-labelledby="template-previews">
        <h3 id="template-previews" className="flex items-center gap-2 text-sm font-semibold text-on-surface">
          <MessageSquareText className="h-4 w-4 text-primary" aria-hidden="true" />
          Message templates
        </h3>
        <p className="mt-1 text-xs text-muted">
          SMS is billed per segment: 160 characters for English (GSM-7), 70 for Nepali
          (Unicode). Templates are kept to one segment where possible.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {TEMPLATE_PREVIEWS.map(({ label, message: m }) => {
            const seg = smsSegments(smsText(m));
            return (
              <div key={label} className="rounded-lg border border-border bg-surface-muted/50 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-on-surface">{label}</p>
                  <StatusPill tone={seg.segments > 1 ? "warning" : "primary"}>
                    {seg.segments} SMS segment{seg.segments > 1 ? "s" : ""} · {seg.units} chars
                  </StatusPill>
                </div>
                <p className="mt-1 text-sm font-medium text-on-surface">{m.title}</p>
                <p className="text-sm text-muted">{m.body}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className={card} aria-labelledby="delivery-log">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="delivery-log" className="text-sm font-semibold text-on-surface">
            Delivery log
          </h3>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Filter by channel" className={selectCls} value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)}>
              <option value="all">All channels</option>
              <option value="push">Push</option>
              <option value="sms">SMS</option>
            </select>
            <select aria-label="Filter by status" className={selectCls} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All statuses</option>
              {["sent", "failed", "not_configured", "skipped_opt_out", "skipped_no_phone", "skipped_no_token", "skipped_no_account", "skipped_cap", "queued"].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select aria-label="Filter by category" className={selectCls} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="all">All categories</option>
              {NOTIFICATION_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
            <Button type="button" variant="ghost" onClick={loadLog}>Refresh</Button>
          </div>
        </div>
        {logError ? (
          <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-300">{logError}</p>
        ) : filteredLog.length === 0 ? (
          <p className="mt-3 py-6 text-center text-sm text-muted">
            No deliveries logged yet. They appear here once notifications are dispatched.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-muted">
                  <th className="pb-2 pr-4 font-medium">When</th>
                  <th className="pb-2 pr-4 font-medium">Category</th>
                  <th className="pb-2 pr-4 font-medium">Channel</th>
                  <th className="pb-2 pr-4 font-medium">Recipient</th>
                  <th className="pb-2 pr-4 font-medium">Status</th>
                  <th className="pb-2 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody>
                {filteredLog.slice(0, 100).map((d) => (
                  <tr key={d.id} className="border-t border-border">
                    <td className="py-2 pr-4 text-muted">
                      {d.created_at ? new Date(d.created_at).toLocaleString() : "—"}
                    </td>
                    <td className="py-2 pr-4 text-on-surface">{d.category ?? "—"}</td>
                    <td className="py-2 pr-4 uppercase text-on-surface">{d.channel ?? "—"}</td>
                    <td className="py-2 pr-4 text-muted">
                      {d.recipient_phone_masked ?? d.recipient_email ?? d.recipient_role ?? "—"}
                    </td>
                    <td className="py-2 pr-4">
                      <StatusPill tone={d.status === "sent" ? "success" : d.status === "failed" ? "danger" : "warning"}>
                        {d.status ?? "—"}
                      </StatusPill>
                    </td>
                    <td className="py-2 text-xs text-muted">
                      {[d.provider, d.segments ? `${d.segments} seg` : "", d.error ?? ""]
                        .filter(Boolean)
                        .join(" · ") || d.title || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
