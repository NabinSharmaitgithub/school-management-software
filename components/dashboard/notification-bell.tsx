"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, Megaphone, X } from "lucide-react";
import {
  dispatchNotification,
  listMyNotifications,
  markMyNotificationsRead,
  markNotificationRead,
  onForegroundPush,
  type InboxNotification,
} from "@/lib/notification-client";
import { CATEGORY_LABELS, dispatchOutcome, hrefForRole } from "@/lib/notifications";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { Button, FormField, Input, Modal, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";

function relativeTime(iso?: string): string {
  if (!iso) return "";
  const then = Date.parse(iso);
  if (!then) return "";
  const mins = Math.round((Date.now() - then) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days < 30 ? `${days}d ago` : new Date(then).toLocaleDateString();
}

export function NotificationBell({
  canBroadcast = false,
  studentIds = [],
}: {
  canBroadcast?: boolean;
  studentIds?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<InboxNotification[]>([]);
  const [compose, setCompose] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sms, setSms] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ title: string; body: string; href?: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [limit, setLimit] = useState(50);
  const scope = useTeacherScope();
  const boxRef = useRef<HTMLDivElement>(null);
  const studentKey = studentIds.join(",");

  const load = useCallback(async () => {
    try {
      setItems(await listMyNotifications(studentKey ? studentKey.split(",") : [], limit));
    } catch {
      /* rules/auth handle access; keep the bell quiet */
    }
  }, [studentKey, limit]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, 120_000);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  useEffect(() => {
    let unsub = () => {};
    onForegroundPush((msg) => {
      setToast(msg);
      load();
    }).then((u) => {
      unsub = u;
    });
    return () => unsub();
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const unread = items.filter((n) => !n.read).length;

  async function onSend(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await dispatchNotification({
        kind: "broadcast",
        title: title.trim(),
        body: body.trim() || title.trim(),
        audience: { roles: ["Admin", "Teacher", "Student", "Parent"] },
        channels: { push: true, sms },
        dedupe_key: `bell:${Date.now()}`,
      });
      const outcome = dispatchOutcome(result, { push: true, sms });
      if (outcome.status === "failed" || outcome.status === "queued_not_configured") {
        setError(
          outcome.status === "queued_not_configured"
            ? "Queued, but server notifications are not configured yet (service account). Nothing was sent — see Admin Settings → Notifications."
            : outcome.message
        );
        return;
      }
      setNotice(outcome.message);
      setTitle("");
      setBody("");
      setSms(false);
      setCompose(false);
      await load();
    } catch (err) {
      setError((err as Error).message || "Could not send the notification.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          if (!open) load();
        }}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        aria-haspopup="true"
        className="relative grid h-11 w-11 place-items-center rounded-full border border-border bg-surface text-on-surface-v2 transition-colors hover:bg-surface-muted hover:text-on-surface"
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label="Notification centre"
          className="fixed inset-x-3 top-[4.75rem] z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-lg border border-border bg-surface p-3 shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:max-h-none sm:w-[min(24rem,calc(100vw-2rem))] sm:overflow-visible"
        >
          <div className="flex items-center justify-between gap-2 px-1">
            <p className="text-sm font-semibold text-on-surface">Notifications</p>
            <div className="flex items-center gap-1">
              {items.some((n) => !n.read) && (
                <button
                  type="button"
                  onClick={async () => {
                    await markMyNotificationsRead(items);
                    load();
                  }}
                  className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary hover:underline"
                >
                  <CheckCheck className="h-4 w-4" aria-hidden="true" />
                  Mark all read
                </button>
              )}
              {canBroadcast && (
                <button
                  type="button"
                  onClick={() => setCompose(true)}
                  aria-label="Broadcast a notification"
                  title="Broadcast a notification"
                  className="grid h-11 w-11 place-items-center rounded-full text-on-surface-v2 transition-colors hover:bg-surface-muted hover:text-primary"
                >
                  <Megaphone className="h-5 w-5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {notice && (
            <p role="status" className="px-1 pb-2 text-xs font-medium text-teal-800 dark:text-teal-200">
              {notice}
            </p>
          )}
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {items.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">
                No notifications yet. Absence, fee and result alerts will appear here.
              </p>
            ) : (
              items.map((n) => {
                const inner = (
                  <>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-on-surface">{n.title}</p>
                      <span className="shrink-0 text-[11px] text-muted">
                        {relativeTime(n.created_at)}
                      </span>
                    </div>
                    {n.body && <p className="mt-0.5 text-xs text-muted">{n.body}</p>}
                    {n.category && (
                      <p className="mt-1 text-[11px] font-medium uppercase tracking-wide text-primary">
                        {CATEGORY_LABELS[n.category] ?? n.category}
                      </p>
                    )}
                  </>
                );
                const cls = cn(
                  "block w-full rounded-md border p-3 text-left",
                  n.read
                    ? "border-border bg-surface-muted/60"
                    : "border-primary/30 bg-primary-light/50 dark:bg-primary-light/40"
                );
                const onClick = async () => {
                  if (!n.read) {
                    await markNotificationRead(n.id).catch(() => {});
                    load();
                  }
                  setOpen(false);
                };
                const href = n.href
                  ? hrefForRole(n.category ?? "broadcast", scope.role, n.href)
                  : undefined;
                return href ? (
                  <Link key={n.id} href={href} className={cls} onClick={onClick}>
                    {inner}
                  </Link>
                ) : (
                  <button key={n.id} type="button" className={cls} onClick={onClick}>
                    {inner}
                  </button>
                );
              })
            )}
          </div>
          {items.length >= limit && (
            <button
              type="button"
              onClick={() => setLimit((l) => l + 50)}
              className="mt-2 w-full rounded-md px-2 py-2 text-xs font-medium text-primary hover:underline"
            >
              Show more (latest {limit} shown)
            </button>
          )}
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-[60] w-[min(22rem,calc(100vw-2rem))] rounded-lg border border-border bg-surface p-4 shadow-xl"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-semibold text-on-surface">{toast.title}</p>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setToast(null)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-muted"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {toast.body && <p className="mt-1 text-sm text-muted">{toast.body}</p>}
          {toast.href && (
            <Link
              href={toast.href}
              onClick={() => setToast(null)}
              className="mt-2 inline-block text-sm font-medium text-primary hover:underline"
            >
              Open
            </Link>
          )}
        </div>
      )}

      <Modal open={compose} onClose={() => setCompose(false)} title="Broadcast notification">
        <form className="space-y-4" onSubmit={onSend}>
          <FormField label="Title" required>
            <Input
              placeholder="e.g. School closed tomorrow"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Message">
            <Textarea
              placeholder="Details for students, parents and staff"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
            />
          </FormField>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-on-surface">
            <input
              type="checkbox"
              checked={sms}
              onChange={(e) => setSms(e.target.checked)}
              className="mt-1 h-4 w-4 accent-teal-700"
            />
            <span>
              Also send by SMS
              <span className="block text-xs text-muted">
                SMS is charged per recipient per 160-character segment by your provider.
                Leave off for routine notices; in-app + push are free.
              </span>
            </span>
          </label>
          <p className="text-xs text-muted">
            Sends to all provisioned accounts (Admin, Teacher, Student, Parent) who have
            not opted out. For class-targeted notices use Communications.
          </p>
          {error && (
            <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-3 pt-1">
            <Button type="button" variant="ghost" onClick={() => setCompose(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={!title.trim()}>
              {saving ? "Sending…" : "Send"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
