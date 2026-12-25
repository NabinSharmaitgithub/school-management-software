"use client";

import { useEffect, useState } from "react";
import { BellRing, BellOff, MessageSquareText, X } from "lucide-react";
import {
  disablePushOnThisDevice,
  enablePushNotifications,
  getMyPreferences,
  pushSupport,
  saveMyPreferences,
  type PushSupport,
} from "@/lib/notification-client";
import {
  CATEGORY_DESCRIPTIONS,
  CATEGORY_LABELS,
  NOTIFICATION_CATEGORIES,
  mergePreferences,
  type NotificationCategory,
  type NotificationPreferences,
} from "@/lib/notifications";
import { Button } from "@/components/ui";

function Toggle({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-sm font-medium text-on-surface">{label}</span>
        {description && <span className="block text-xs text-muted">{description}</span>}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-5 w-5 shrink-0 accent-teal-700 disabled:opacity-50"
      />
    </label>
  );
}

export function NotificationPreferencesPanel() {
  const [prefs, setPrefs] = useState<NotificationPreferences>(mergePreferences(null));
  const [support, setSupport] = useState<PushSupport>({ state: "default" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setSupport(pushSupport());
    getMyPreferences().then(setPrefs).catch(() => {});
  }, []);

  async function update(next: NotificationPreferences) {
    const previous = prefs;
    setPrefs(next);
    setError("");
    try {
      await saveMyPreferences(next);
      setMessage("Preferences saved.");
    } catch (err) {
      setPrefs(previous); // roll back the optimistic toggle
      setError((err as Error).message || "Could not save preferences.");
    }
  }

  function setCategory(cat: NotificationCategory, channel: "push" | "sms", value: boolean) {
    update({
      ...prefs,
      categories: {
        ...prefs.categories,
        [cat]: { ...prefs.categories[cat], [channel]: value },
      },
    });
  }

  async function onEnablePush() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await enablePushNotifications();
      setSupport(pushSupport());
      await update({ ...prefs, push_enabled: true });
      setMessage("Push notifications are on for this device.");
    } catch (err) {
      setError((err as Error).message || "Could not enable push notifications.");
      setSupport(pushSupport());
    } finally {
      setBusy(false);
    }
  }

  async function onDisablePush() {
    setBusy(true);
    try {
      await disablePushOnThisDevice();
      await update({ ...prefs, push_enabled: false });
      setMessage("Push notifications are off for this device. In-app alerts still appear under the bell.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-surface-muted/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-on-surface">
              <BellRing className="h-4 w-4 text-primary" aria-hidden="true" />
              Push notifications on this device
            </p>
            <p className="mt-1 max-w-md text-xs text-muted">
              {support.state === "unsupported" && support.reason}
              {support.state === "not_configured" && support.reason}
              {support.state === "denied" &&
                "Notifications are blocked for this site in your browser. Allow them in the browser's site settings, then come back here."}
              {support.state === "default" &&
                "Get absence, fee and result alerts even when the portal is closed. We only ask for permission when you tap Enable."}
              {support.state === "granted" &&
                (prefs.push_enabled
                  ? "Enabled. Alerts arrive on this device; signing out removes this device."
                  : "Permission is granted but push is switched off below.")}
            </p>
          </div>
          {support.state === "granted" && prefs.push_enabled ? (
            <Button type="button" variant="ghost" onClick={onDisablePush} loading={busy}>
              <BellOff className="h-4 w-4" aria-hidden="true" /> Turn off
            </Button>
          ) : (
            <Button
              type="button"
              onClick={onEnablePush}
              loading={busy}
              disabled={support.state === "unsupported" || support.state === "not_configured" || support.state === "denied"}
            >
              Enable notifications
            </Button>
          )}
        </div>
      </div>

      <div>
        <Toggle
          label="Push notifications"
          description="Master switch for push on all your devices."
          checked={prefs.push_enabled}
          onChange={(v) => {
            update({ ...prefs, push_enabled: v });
            if (!v) void disablePushOnThisDevice().catch(() => {});
          }}
        />
        <Toggle
          label="SMS notifications"
          description="Master switch for text messages to the guardian/staff phone number on file. Turning this off opts you out of all school SMS."
          checked={prefs.sms_enabled}
          onChange={(v) => update({ ...prefs, sms_enabled: v })}
        />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] text-sm">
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
                <td className="py-2 pr-4">
                  <input
                    type="checkbox"
                    aria-label={`${CATEGORY_LABELS[cat]} push`}
                    checked={prefs.categories[cat]?.push !== false}
                    disabled={!prefs.push_enabled}
                    onChange={(e) => setCategory(cat, "push", e.target.checked)}
                    className="h-5 w-5 accent-teal-700 disabled:opacity-50"
                  />
                </td>
                <td className="py-2">
                  <input
                    type="checkbox"
                    aria-label={`${CATEGORY_LABELS[cat]} SMS`}
                    checked={prefs.categories[cat]?.sms !== false}
                    disabled={!prefs.sms_enabled}
                    onChange={(e) => setCategory(cat, "sms", e.target.checked)}
                    className="h-5 w-5 accent-teal-700 disabled:opacity-50"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="flex items-start gap-2 text-xs text-muted">
        <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        SMS goes to the phone number on the student/staff record. If that number is wrong,
        ask the school office to update it. In-app alerts under the bell always stay on.
      </p>
      {error && (
        <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm font-medium text-teal-800 dark:text-teal-200">
          {message}
        </p>
      )}
    </div>
  );
}

const PROMPT_DISMISSED_KEY = "academix-push-prompt-dismissed";

/** Dismissible dashboard prompt. Never requests permission on page load —
 *  only from the Enable button tap. */
export function NotificationPrompt() {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (localStorage.getItem(PROMPT_DISMISSED_KEY)) return;
    const support = pushSupport();
    if (support.state === "default") setVisible(true);
  }, []);

  if (!visible) return null;

  async function enable() {
    setBusy(true);
    setError("");
    try {
      await enablePushNotifications();
      const prefs = await getMyPreferences();
      await saveMyPreferences({ ...prefs, push_enabled: true });
      setVisible(false);
    } catch (err) {
      setError((err as Error).message || "Could not enable notifications.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary-light/50 p-4 dark:bg-primary-light/40">
      <div className="flex items-start gap-3">
        <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-on-surface">Stay in the loop</p>
          <p className="text-sm text-muted">
            Enable push notifications for absence, fee and result alerts on this device.
            You can change this any time in My Account.
          </p>
          {error && (
            <p role="alert" className="mt-1 text-sm font-medium text-rose-700 dark:text-rose-300">
              {error}
            </p>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" onClick={enable} loading={busy}>
          Enable notifications
        </Button>
        <button
          type="button"
          aria-label="Dismiss notification prompt"
          onClick={() => {
            localStorage.setItem(PROMPT_DISMISSED_KEY, "1");
            setVisible(false);
          }}
          className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-surface-muted"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
