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
  listOutbox,
  retryOutbox,
  runFeeReminders,
  saveSchoolNotificationSwitch,
  saveSmsOptOutPhones,
  sendTestNotification,
  type DeliveryLog,
  type NotificationStatus,
  type OutboxEntry,
} from "@/lib/notification-client";
import {
  CATEGORY_DESCRIPTIONS,
  CATEGORY_LABELS,
  NOTIFICATION_CATEGORIES,
  dispatchOutcome,
  maskPhone,
  normalizeNepalPhone,
  smsSegments,
  smsText,
  templates,
  type NotificationCategory,
  type SchoolNotificationSettings,
} from "@/lib/notifications";
import { Button, StatusPill } from "@/components/ui";

type Status = NotificationStatus;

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
  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState("");
  const [statusLoading, setStatusLoading] = useState(true);
  const [outbox, setOutbox] = useState<OutboxEntry[]>([]);
  const [outboxError, setOutboxError] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [optOutPhone, setOptOutPhone] = useState("");
  const [logLimit, setLogLimit] = useState(200);
  const [school, setSchool] = useState<SchoolNotificationSettings>({});
  // Switches/opt-outs stay disabled until stored settings have loaded:
  // saving from the empty initial state would wipe opt-outs and other
  // switches (F-bb0a269041).
  const [schoolLoaded, setSchoolLoaded] = useState(false);
  const [schoolLoading, setSchoolLoading] = useState(true);
  const [schoolError, setSchoolError] = useState("");
  const [schoolSaving, setSchoolSaving] = useState(false);
  const [log, setLog] = useState<DeliveryLog[]>([]);
  const [logError, setLogError] = useState("");
  const [channelFilter, setChannelFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [testSms, setTestSms] = useState(false);

  async function loadLog(limit = logLimit) {
    try {
      setLog(await listDeliveryLog(limit));
      setLogError("");
    } catch (err) {
      setLogError((err as Error).message || "Could not load the delivery log.");
    }
  }

  async function loadOutbox() {
    try {
      setOutbox(await listOutbox(50));
      setOutboxError("");
    } catch (err) {
      setOutboxError((err as Error).message || "Could not load the outbox.");
    }
  }

  async function loadStatus() {
    setStatusLoading(true);
    try {
      setStatus(await fetchNotificationStatus());
      setStatusError("");
    } catch (err) {
      setStatus(null);
      setStatusError((err as Error).message || "Could not read server status.");
    } finally {
      setStatusLoading(false);
    }
  }

  async function loadSchoolSettings() {
    setSchoolLoading(true);
    setSchoolLoaded(false);
    try {
      setSchool(await getSchoolNotificationSettings());
      setSchoolLoaded(true);
      setSchoolError("");
    } catch (err) {
      setSchoolError(
        (err as Error).message || "Could not load school notification settings."
      );
    } finally {
      setSchoolLoading(false);
    }
  }

  useEffect(() => {
    loadStatus();
    loadSchoolSettings();
    loadLog(200);
    loadOutbox();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggle(cat: NotificationCategory, channel: "push" | "sms", value: boolean) {
    if (!schoolLoaded || schoolSaving) return;
    const next: SchoolNotificationSettings = {
      ...school,
      categories: {
        ...school.categories,
        [cat]: { ...school.categories?.[cat], [channel]: value },
      },
    };
    const previous = school;
    setSchool(next);
    setSchoolSaving(true);
    try {
      // Merge-save only the changed switch; never rewrite the whole doc.
      await saveSchoolNotificationSwitch(cat, channel, value);
      setMessage("School notification settings saved.");
    } catch (err) {
      setSchool(previous); // roll back the optimistic toggle
      setError((err as Error).message || "Could not save settings.");
    } finally {
      setSchoolSaving(false);
    }
  }

  async function run(kind: "test" | "fees") {
    setBusy(kind);
    setError("");
    setMessage("");
    try {
      const result =
        kind === "test"
          ? await sendTestNotification(testSms, testSms ? testPhone : undefined)
          : await runFeeReminders();
      const outcome = dispatchOutcome(result, {
        push: true,
        sms: kind === "test" ? testSms : true,
      });
      if (outcome.status === "sent") {
        setMessage(`${kind === "test" ? "Test" : "Fee reminders"}: ${outcome.message}`);
      } else if (outcome.status === "partial") {
        setMessage(`${kind === "test" ? "Test" : "Fee reminders"}: ${outcome.message}`);
      } else {
        setError(result.note ?? outcome.message);
      }
      loadLog();
      loadOutbox();
    } catch (err) {
      setError((err as Error).message || "Request failed.");
    } finally {
      setBusy("");
    }
  }

  async function retry(entry: OutboxEntry) {
    setBusy(`outbox:${entry.id}`);
    setError("");
    setMessage("");
    try {
      const result = await retryOutbox(entry.id);
      const outcome = dispatchOutcome(result, { push: true, sms: true });
      if (outcome.status === "failed" || outcome.status === "queued_not_configured") {
        setError(`Retry: ${outcome.message}`);
      } else {
        setMessage(`Retry: ${outcome.message}`);
      }
      await Promise.all([loadOutbox(), loadLog()]);
    } catch (err) {
      setError((err as Error).message || "Retry failed.");
      loadOutbox();
    } finally {
      setBusy("");
    }
  }

  async function saveOptOuts(phones: string[]) {
    if (!schoolLoaded || schoolSaving) return;
    const previous = school;
    const next = { ...school, sms_opt_out_phones: phones };
    setSchool(next);
    setSchoolSaving(true);
    try {
      // Opt-out phones live in the admin-only private doc, merge-saved.
      await saveSmsOptOutPhones(phones);
      setMessage("SMS opt-out list saved.");
    } catch (err) {
      setSchool(previous);
      setError((err as Error).message || "Could not save the opt-out list.");
    } finally {
      setSchoolSaving(false);
    }
  }

  function addOptOut() {
    if (!schoolLoaded || schoolSaving) return;
    const phone = normalizeNepalPhone(optOutPhone);
    if (!phone) {
      setError("Enter a valid Nepal mobile number (98XXXXXXXX) to opt out.");
      return;
    }
    const current = school.sms_opt_out_phones ?? [];
    if (current.some((o) => normalizeNepalPhone(o) === phone)) {
      setOptOutPhone("");
      return;
    }
    setOptOutPhone("");
    saveOptOuts([...current, phone]);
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
          {statusLoading ? (
            <p role="status" className="mt-3 text-sm text-muted">
              Checking server configuration…
            </p>
          ) : status === null ? (
            <div className="mt-3 space-y-2">
              <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">
                Could not read server status: {statusError}
              </p>
              <p className="text-xs text-muted">
                If this says the account is not provisioned, the signed-in
                account has no users record with an Admin role — provision it
                (users/{"{uid}"} or users/{"{lowercase email}"}) and retry.
              </p>
              <Button type="button" variant="ghost" onClick={loadStatus}>
                Retry status check
              </Button>
            </div>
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
              Include SMS
            </label>
            {testSms && (
              <input
                aria-label="Test SMS phone number (optional)"
                placeholder="98XXXXXXXX (blank = my number on file)"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                className="min-h-11 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-on-surface"
              />
            )}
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
          {schoolLoading ? (
            <p role="status" className="mt-3 text-sm text-muted">
              Loading saved switches…
            </p>
          ) : !schoolLoaded ? (
            <div className="mt-3 space-y-2">
              <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">
                Could not load saved settings: {schoolError} Switches and the
                opt-out list stay disabled so nothing is overwritten.
              </p>
              <Button type="button" variant="ghost" onClick={loadSchoolSettings}>
                Retry loading settings
              </Button>
            </div>
          ) : null}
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
                {NOTIFICATION_CATEGORIES.map(({ key: cat }) => (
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
                          disabled={!schoolLoaded || schoolSaving}
                          onChange={(e) => toggle(cat, channel, e.target.checked)}
                          className="h-5 w-5 accent-teal-700 disabled:opacity-50"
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

      <section className={card} aria-labelledby="outbox">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="outbox" className="text-sm font-semibold text-on-surface">
            Notification outbox (latest 50)
          </h3>
          <Button type="button" variant="ghost" onClick={loadOutbox}>
            Refresh
          </Button>
        </div>
        <p className="mt-1 text-xs text-muted">
          Events queue here before dispatch. Stranded events
          (queued / not_configured / partial_retryable) are retried by the
          daily cron, or retry one now — already-sent deliveries are never
          repeated. Invalid events were rejected server-side (malformed or
          outside the creator&apos;s sending rights).
        </p>
        {outboxError ? (
          <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-300">{outboxError}</p>
        ) : outbox.length === 0 ? (
          <p className="mt-3 py-4 text-center text-sm text-muted">No outbox events yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {outbox.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"
              >
                <StatusPill
                  tone={
                    entry.status === "processed"
                      ? "success"
                      : entry.status === "invalid"
                        ? "danger"
                        : "warning"
                  }
                >
                  {entry.status ?? "unknown"}
                </StatusPill>
                <span className="font-medium text-on-surface">
                  {entry.event?.title || entry.event?.kind || entry.category || "event"}
                </span>
                <span className="text-xs text-muted">
                  {entry.created_by_email || ""} ·{" "}
                  {entry.created_at ? new Date(entry.created_at).toLocaleString() : ""}
                </span>
                {(entry.last_error || entry.summary) && (
                  <span className="w-full text-xs text-muted">
                    {entry.last_error || entry.summary}
                  </span>
                )}
                {entry.status !== "invalid" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    loading={busy === `outbox:${entry.id}`}
                    onClick={() => retry(entry)}
                  >
                    Retry dispatch
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={card} aria-labelledby="sms-opt-outs">
        <h3 id="sms-opt-outs" className="text-sm font-semibold text-on-surface">
          Guardian SMS opt-outs (no account needed)
        </h3>
        <p className="mt-1 text-xs text-muted">
          Guardians without a portal account cannot change preferences
          themselves. If a guardian replies STOP or asks the office to stop
          texts, add their number here — SMS to it is skipped
          (skipped_opt_out) for every category. In-app alerts are unaffected.
          There is no provider STOP webhook in this app, so the office must
          record the request here.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            aria-label="Guardian phone to opt out of SMS"
            placeholder="98XXXXXXXX"
            value={optOutPhone}
            disabled={!schoolLoaded || schoolSaving}
            onChange={(e) => setOptOutPhone(e.target.value)}
            className="min-h-11 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-on-surface disabled:opacity-50"
          />
          <Button
            type="button"
            variant="ghost"
            disabled={!schoolLoaded || schoolSaving}
            onClick={addOptOut}
          >
            Add opt-out
          </Button>
          {!schoolLoaded && (
            <span className="text-xs text-muted">
              {schoolLoading
                ? "Loading saved opt-outs…"
                : "Opt-outs unavailable until settings load."}
            </span>
          )}
        </div>
        {(school.sms_opt_out_phones ?? []).length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {(school.sms_opt_out_phones ?? []).map((phone) => (
              <li
                key={phone}
                className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 text-sm text-on-surface"
              >
                {maskPhone(normalizeNepalPhone(phone) ?? phone)}
                <button
                  type="button"
                  aria-label={`Remove opt-out for ${phone}`}
                  disabled={!schoolLoaded || schoolSaving}
                  className="text-rose-700 hover:underline disabled:opacity-50 dark:text-rose-300"
                  onClick={() =>
                    saveOptOuts(
                      (school.sms_opt_out_phones ?? []).filter((o) => o !== phone)
                    )
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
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
            <Button type="button" variant="ghost" onClick={() => loadLog()}>Refresh</Button>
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
                {filteredLog.map((d) => (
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
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-xs text-muted">
            Showing {filteredLog.length} of the latest {log.length} deliveries
            loaded (limit {logLimit}).
          </p>
          {log.length >= logLimit && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                const next = logLimit + 200;
                setLogLimit(next);
                loadLog(next);
              }}
            >
              Load more
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
