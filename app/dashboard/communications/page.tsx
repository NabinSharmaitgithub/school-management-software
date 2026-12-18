"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useMemo, useState } from "react";
import {
  ensureThreadWithParticipant,
  listClasses,
  listAnnouncements,
  addAnnouncement,
  deleteAnnouncement,
  listBroadcasts,
  addBroadcast,
  updateBroadcast,
  listStaff,
  listThreads,
  sendThreadMessage,
} from "@/lib/data";
import type { Announcement, Broadcast, Staff, Thread } from "@/lib/data";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { Alert, Field, GlassButton, GlassCard, Input, Modal, Select, Skeleton, StatusPill } from "@/components/ui";
import { todayLocal } from "@/lib/utils";
import { dispatchNotification } from "@/lib/notification-client";
import { dispatchOutcome, smsSegments, smsText, type AudienceSpec } from "@/lib/notifications";

type Tab = "notice" | "broadcast" | "messenger";

const today = todayLocal;

function timeAgo(iso: string): string {
  const t = new Date(iso).getTime();
  if (!isFinite(t)) return "";
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function clock(iso: string): string {
  const d = new Date(iso);
  if (!isFinite(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const AUDIENCE_LABELS: Record<Announcement["audience"], string> = {
  all: "School Wide",
  staff: "Staff Only",
  parents: "Parents",
  class: "Class",
};

const PRIORITY_TONES = {
  high: "error" as const,
  normal: "neutral" as const,
  low: "success" as const,
};

const CHANNEL_ICON: Record<Broadcast["channel"], string> = {
  inapp: "smartphone",
  push: "notifications",
  sms: "sms",
  email: "mail",
};

const BROADCAST_TEMPLATES: Record<string, string> = {
  "Attendance Alert":
    "This is a reminder that daily attendance must be marked in the portal before 9:00 AM.",
  "Fee Reminder":
    "Dear parents, the next installment of school fees is due by the end of this week. Please clear pending dues through the portal.",
  "Holiday Notice":
    "Please note that the school will remain closed on account of an upcoming holiday. Classes resume on the next working day.",
};

export default function CommunicationsPage() {
  const [tab, setTab] = useState<Tab>("notice");
  const [classes, setClasses] = useState<{ id: string; name: string; section?: string }[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [activeThread, setActiveThread] = useState<string>("");
  const scope = useTeacherScope();
  const email = scope.email;
  const authReady = scope.ready;
  const isAdmin = scope.isAdmin;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Notice board state
  const [noticeFilter, setNoticeFilter] = useState<"all" | "important" | "drafts">("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [postOpen, setPostOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [noticeForm, setNoticeForm] = useState({
    title: "",
    body: "",
    audience: "all" as Announcement["audience"],
    class_id: "",
    date: today(),
    priority: "normal" as Announcement["priority"],
    draft: false,
  });

  // Broadcast state
  const [composeOpen, setComposeOpen] = useState(false);
  const [broadcastForm, setBroadcastForm] = useState({
    subject: "",
    body: "",
    channel: "inapp" as Broadcast["channel"],
    push: true,
    sms: false,
    groups: [] as string[],
  });
  const [draftGroup, setDraftGroup] = useState("");

  // Messenger state
  const [draft, setDraft] = useState("");

  const load = async () => {
    if (!scope.ready) return;
    const viewer = { role: scope.role, isAdmin: scope.isAdmin, uid: scope.uid };
    const [c, a, b, t, s] = await Promise.allSettled([
      listClasses(),
      listAnnouncements(viewer),
      listBroadcasts(viewer),
      listThreads(scope.email ?? undefined),
      listStaff(),
    ]);
    const failures: string[] = [];
    const take = <T,>(r: PromiseSettledResult<T>, apply: (v: T) => void) => {
      if (r.status === "fulfilled") apply(r.value);
      else failures.push((r.reason as Error).message);
    };
    take(c, (v) => setClasses(v.map((x) => ({ id: x.id, name: x.name, section: x.section }))));
    take(a, setAnnouncements);
    take(b, setBroadcasts);
    take(t, (v) => {
      setThreads(v);
      setActiveThread((cur) =>
        cur && v.some((th) => th.id === cur) ? cur : (v[0]?.id ?? "")
      );
    });
    take(s, setStaff);
    setError(failures.join(" "));
    setLoading(false);
  };

  useEffect(() => {
    if (scope.ready) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.ready, scope.role, scope.uid]);

  const visibleNotices = useMemo(() => {
    const todayStr = today();
    const visible = announcements.filter(
      (a) =>
        isAdmin ||
        a.created_by_uid === scope.uid ||
        (!a.draft && a.date <= todayStr)
    );
    if (noticeFilter === "drafts") return visible.filter((a) => a.draft);
    if (noticeFilter === "important")
      return visible.filter((a) => !a.draft && a.priority === "high");
    return visible.filter((a) => !a.draft);
  }, [announcements, noticeFilter, isAdmin, scope.uid]);

  const active = threads.find((t) => t.id === activeThread);

  const myName = useMemo(() => {
    if (!email) return "";
    return staff.find((s) => s.email?.toLowerCase() === email.toLowerCase())?.name ?? email;
  }, [email, staff]);

  const myKey = (email ?? "").toLowerCase();
  const roster = useMemo(
    () =>
      staff
        .filter((s) => s.email)
        .map((s) => ({
          // Participant key is the lowercase email (rules scope by it);
          // staff without an email cannot sign in to read a thread.
          key: (s.email as string).toLowerCase(),
          name: s.name,
          role: s.role,
        }))
        .filter((p) => p.key !== myKey)
        .filter(
          (p) =>
            !threads.some(
              (t) => t.participant_keys?.includes(p.key) && t.participant_keys?.includes(myKey)
            )
        ),
    [staff, threads, myKey]
  );

  async function startConversation(person: { key: string; name: string }) {
    if (!authReady) return; // participant key depends on the signed-in email
    setError("");
    try {
      const id = await ensureThreadWithParticipant({
        participantKey: person.key,
        participantName: person.name,
        meKey: myKey,
        meName: myName || email || "Admin",
      });
      setActiveThread(id);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onPost(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!noticeForm.title.trim() || !noticeForm.body.trim()) {
      setError("Both a title and content are required.");
      return;
    }
    if (!isAdmin && (noticeForm.audience !== "class" || !noticeForm.class_id)) {
      setError("Teachers post notices to their own class — choose the class.");
      return;
    }
    if (noticeForm.audience === "class" && !noticeForm.class_id) {
      setError("Choose the class this notice targets.");
      return;
    }
    setSaving(true);
    try {
      await addAnnouncement({
        title: noticeForm.title.trim(),
        body: noticeForm.body.trim(),
        audience: noticeForm.audience,
        class_id:
          noticeForm.audience === "class" && noticeForm.class_id
            ? noticeForm.class_id
            : undefined,
        priority: noticeForm.priority,
        draft: noticeForm.draft,
        author: myName || email || "School office",
        date: noticeForm.date,
      });
      setPostOpen(false);
      setNoticeForm({
        title: "",
        body: "",
        audience: isAdmin ? "all" : "class",
        class_id: "",
        date: today(),
        priority: "normal",
        draft: false,
      });
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onDeleteNotice() {
    if (!confirmDelete) return;
    try {
      await deleteAnnouncement(confirmDelete);
      setConfirmDelete(null);
      load();
    } catch (err) {
      setError((err as Error).message);
      setConfirmDelete(null);
    }
  }

  function pickGroup(name: string) {
    if (broadcastForm.groups.includes(name)) return;
    setBroadcastForm((f) => ({ ...f, groups: [...f.groups, name] }));
  }

  function removeGroup(name: string) {
    setBroadcastForm((f) => ({ ...f, groups: f.groups.filter((g) => g !== name) }));
  }

  // Recipient count reflects groups targeted (not fabricated individual counts).
  const totalRecipients = broadcastForm.groups.length;

  // Groups are stored as stable values: "class:<classId>" (never the
  // class name — two sections share names) or a role group label.
  function groupLabel(g: string): string {
    if (g.startsWith("class:")) {
      const cls = classes.find((c) => c.id === g.slice(6));
      return cls ? `${cls.name} ${cls.section ?? ""}`.trim() + " (class)" : "Class";
    }
    return g;
  }

  function audienceForGroups(groups: string[]): AudienceSpec {
    const class_ids: string[] = [];
    const roles: string[] = [];
    for (const g of groups) {
      if (g === "Staff") roles.push("Teacher", "Admin");
      else if (g === "Parents") roles.push("Parent");
      else if (g === "All Students") roles.push("Student");
      else if (g.startsWith("class:")) class_ids.push(g.slice(6));
      else if (g.endsWith(" (class)")) {
        // Legacy broadcasts stored the class name.
        const name = g.slice(0, -" (class)".length);
        class_ids.push(...classes.filter((c) => c.name === name).map((c) => c.id));
      }
    }
    return {
      class_ids: class_ids.length ? [...new Set(class_ids)] : undefined,
      roles: roles.length ? [...new Set(roles)] : undefined,
    };
  }

  async function onSendBroadcast() {
    setError("");
    if (!broadcastForm.subject.trim() || !broadcastForm.body.trim()) {
      setError("Add a subject and message before sending.");
      return;
    }
    if (broadcastForm.groups.length === 0) {
      setError("Select at least one recipient group.");
      return;
    }
    setSaving(true);
    const subject = broadcastForm.subject.trim();
    const body = broadcastForm.body.trim();
    try {
      const broadcastId = await addBroadcast({
        subject,
        body,
        channel: broadcastForm.sms ? "sms" : broadcastForm.push ? "push" : "inapp",
        groups: broadcastForm.groups,
        count: totalRecipients,
        status: "pending",
      });
      try {
        const result = await dispatchNotification({
          kind: "broadcast",
          title: subject,
          body,
          audience: audienceForGroups(broadcastForm.groups),
          channels: { push: broadcastForm.push, sms: broadcastForm.sms },
          dedupe_key: `broadcast:${broadcastId}`,
        });
        const outcome = dispatchOutcome(result, {
          push: broadcastForm.push,
          sms: broadcastForm.sms,
        });
        await updateBroadcast(broadcastId, {
          status: outcome.status,
          count: result.recipients,
          summary: outcome.message,
        });
        if (outcome.status !== "sent") setError(outcome.message);
      } catch (err) {
        await updateBroadcast(broadcastId, {
          status: "failed",
          summary: (err as Error).message,
        }).catch(() => {});
        setError(`Broadcast was not sent: ${(err as Error).message}`);
      }
      setComposeOpen(false);
      setBroadcastForm({ subject: "", body: "", channel: "inapp", push: true, sms: false, groups: [] });
      setDraftGroup("");
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThread || !draft.trim() || saving || !authReady) return;
    setSaving(true);
    try {
      await sendThreadMessage(activeThread, {
        text: draft.trim(),
        from: myName || email || "Admin",
        from_key: myKey,
        from_uid: scope.uid ?? undefined,
        at: new Date().toISOString(),
        mine: true,
      });
      setDraft("");
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const ownClasses = isAdmin
    ? classes
    : classes.filter((c) => scope.classIds.includes(c.id));
  const groupOptions = [
    ...ownClasses.map((c) => `class:${c.id}`),
    ...(isAdmin ? ["Staff", "Parents", "All Students"] : []),
  ].filter((g) => !broadcastForm.groups.includes(g));

  const tabClass = (t: Tab) =>
    tab === t ? "bg-primary/15 text-primary font-semibold" : "";

  return (
    <div className="space-y-6">
      <header className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">Communications</h1>
          <p className="text-sm text-on-surface/60">
            Announcements, broadcasts, and instant messaging
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <GlassButton
            variant="ghost"
            onClick={() => setTab("notice")}
            className={tabClass("notice")}
          >
            Notice Board
          </GlassButton>
          <GlassButton
            variant="ghost"
            onClick={() => setTab("broadcast")}
            className={tabClass("broadcast")}
          >
            Broadcast
          </GlassButton>
          <GlassButton
            variant="ghost"
            onClick={() => setTab("messenger")}
            className={tabClass("messenger")}
          >
            Messenger
          </GlassButton>
        </div>
      </header>

      {error && (
        <div className="space-y-2">
          <Alert message={error} type="error" />
          <GlassButton variant="ghost" onClick={() => { setLoading(true); load(); }}>Retry</GlassButton>
        </div>
      )}

      {loading ? (
        <div className="space-y-3" role="status" aria-label="Loading communications"><Skeleton className="h-64 w-full" /></div>
      ) : (
        <>
          {/* ── Notice Board ───────────────────────────────────── */}
          {tab === "notice" && (
            <GlassCard className="p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-base font-bold tracking-tight text-on-surface">Notice Board</h2>
                  <p className="text-xs text-on-surface/60">
                    Publish and manage campus-wide announcements.
                  </p>
                </div>
                <GlassButton
                  onClick={() => {
                    if (!isAdmin)
                      setNoticeForm((f) => ({
                        ...f,
                        audience: "class",
                        class_id: f.class_id || ownClasses[0]?.id || "",
                      }));
                    setPostOpen(true);
                  }}
                >
                  <Icon name="campaign" className="h-5 w-5" />
                  Create Announcement
                </GlassButton>
              </div>

              <div className="flex flex-wrap gap-2 mb-5">
                {(
                  [
                    ["all", "All Notices"],
                    ["important", "Important"],
                    ["drafts", "Drafts"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setNoticeFilter(key)}
                    className={`text-sm rounded-full px-3 py-1.5 border border-slate-200 transition ${
                      noticeFilter === key
                        ? "bg-primary/15 text-primary border-primary/30"
                        : "text-on-surface/70 hover:bg-slate-50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="space-y-4">
                {visibleNotices.length === 0 && (
                  <p className="text-sm text-on-surface/60 py-8 text-center">
                    No notices in this view yet.
                  </p>
                )}
                {visibleNotices.map((n) => {
                  const isOpen = expanded === n.id;
                  const cls = classes.find((c) => c.id === n.class_id);
                  return (
                    <div key={n.id} className="relative glass-panel p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex gap-3">
                          <Icon name={n.priority === "high" ? "push_pin" : "campaign"} className={`h-6 w-6 ${
                              n.priority === "high" ? "text-error" : "text-primary/50"
                            }`} />
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold text-on-surface">{n.title}</p>
                              <StatusPill tone={PRIORITY_TONES[n.priority]}>
                                {n.priority === "normal"
                                  ? "Normal"
                                  : n.priority === "high"
                                    ? "High Priority"
                                    : "Low Priority"}
                              </StatusPill>
                              <StatusPill tone="neutral">{AUDIENCE_LABELS[n.audience]}</StatusPill>
                              {n.draft && <StatusPill tone="warning">Draft</StatusPill>}
                              {!n.draft && n.date > today() && (
                                <StatusPill tone="neutral">Scheduled {n.date}</StatusPill>
                              )}
                            </div>
                            <p className="text-xs text-on-surface/50 mt-1">
                              {n.author} · {n.date}
                              {cls ? ` · ${cls.name}` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setExpanded(isOpen ? null : n.id)}
                            className="text-xs text-primary font-medium whitespace-nowrap"
                          >
                            {isOpen ? "Collapse" : "Read Full"}
                          </button>
                          {(isAdmin || n.created_by_uid === scope.uid) && (
                          <button
                            onClick={() => setConfirmDelete(n.id)}
                            className="text-on-surface/40 hover:text-error transition"
                            aria-label={`Delete notice ${n.title ?? ""}`.trim()}
                          >
                            <Icon name="delete" className="h-[18px] w-[18px]" />
                          </button>
                          )}
                        </div>
                      </div>
                      <p
                        className={`text-sm text-on-surface/70 mt-3 ${
                          isOpen ? "" : "line-clamp-3"
                        }`}
                      >
                        {n.body}
                      </p>
                    </div>
                  );
                })}
              </div>
            </GlassCard>
          )}

          {/* ── Broadcast ─────────────────────────────────────── */}
          {tab === "broadcast" && (
            <>
              <GlassCard className="p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                  <div>
                    <h2 className="text-base font-bold tracking-tight text-on-surface">Broadcast Center</h2>
                    <p className="text-xs text-on-surface/60">
                      Sends in-app alerts to the targeted groups, plus push and
                      (optionally) SMS when providers are configured in
                      Admin Settings → Notifications. Targeted groups only — not posted to the public notice board.
                    </p>
                  </div>
                  <GlassButton onClick={() => setComposeOpen(true)}>
                    <Icon name="edit_square" className="h-5 w-5" />
                    New Broadcast
                  </GlassButton>
                </div>

                <div className="mt-5">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-sm font-medium text-on-surface">Recent Broadcasts</p>
                    
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm min-w-[560px]">
                      <thead>
                        <tr className="text-left text-xs uppercase tracking-wide text-on-surface/50">
                          <th className="pb-3 pr-4">Date</th>
                          <th className="pb-3 pr-4">Subject</th>
                          <th className="pb-3 pr-4 hidden sm:table-cell">Channel</th>
                          <th className="pb-3 pr-4 hidden md:table-cell">Groups</th>
                          <th className="pb-3 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {broadcasts.length === 0 && (
                          <tr>
                            <td className="py-3 text-on-surface/60" colSpan={5}>
                              No broadcasts yet. Start with &ldquo;New Broadcast&rdquo;.
                            </td>
                          </tr>
                        )}
                        {broadcasts.map((b) => (
                          <tr key={b.id} className="border-t border-on-surface/10 hover:bg-slate-50">
                            <td className="py-3 pr-4 text-on-surface/70">
                              {b.createdAt && typeof b.createdAt === "object" && "seconds" in b.createdAt
                                ? new Date(
                                    Number((b.createdAt as { seconds: number }).seconds) * 1000
                                  ).toLocaleString([], {
                                    month: "short",
                                    day: "numeric",
                                    hour: "numeric",
                                    minute: "2-digit",
                                  })
                                : "—"}
                            </td>
                            <td className="py-3 pr-4 font-medium text-on-surface">{b.subject}</td>
                            <td className="py-3 pr-4 hidden sm:table-cell">
                              <span className="inline-flex items-center gap-1.5 text-on-surface/70 capitalize">
                                <Icon name={CHANNEL_ICON[b.channel]} className="h-[18px] w-[18px] text-on-surface/50" />
                                {b.status === "posted_notice_board" ? "Notice board (legacy)" : b.channel === "inapp" ? "In-App" : b.channel.toUpperCase()}
                              </span>
                            </td>
                            <td className="py-3 pr-4 hidden md:table-cell text-on-surface/70">
                              {b.groups.map(groupLabel).join(", ") || "—"} ({b.count})
                            </td>
                            <td className="py-3 text-right">
                              {b.status === "sent" && <StatusPill tone="success">Sent</StatusPill>}
                              {b.status === "queued_not_configured" && <StatusPill tone="warning">Queued — providers not configured</StatusPill>}
                              {b.status === "posted_notice_board" && <StatusPill tone="warning">Notice board only (legacy)</StatusPill>}
                              {b.status === "delivered" && <StatusPill tone="neutral">Legacy: marked delivered</StatusPill>}
                              {b.status === "partial" && <StatusPill tone="warning">Partly delivered</StatusPill>}
                              {b.status === "pending" &&
                                (b.createdAt &&
                                typeof b.createdAt === "object" &&
                                "seconds" in b.createdAt &&
                                Date.now() - Number((b.createdAt as { seconds: number }).seconds) * 1000 > 10 * 60_000 ? (
                                  <StatusPill tone="error">Interrupted — check delivery log</StatusPill>
                                ) : (
                                  <StatusPill tone="warning">Sending…</StatusPill>
                                ))}
                              {b.status === "failed" && <StatusPill tone="error">Failed</StatusPill>}
                              {b.summary && <span className="mt-1 block text-[11px] text-on-surface/50">{b.summary}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </GlassCard>
            </>
          )}

          {/* ── Messenger ─────────────────────────────────────── */}
          {tab === "messenger" && (
            <GlassCard className="p-0 overflow-hidden">
              <div className="grid grid-cols-1 md:grid-cols-[280px,1fr]">
                {/* Conversations */}
                <div className="border-b md:border-b-0 md:border-r border-slate-200">
                  <div className="p-4 flex items-center justify-between">
                    <h2 className="text-base font-bold tracking-tight text-on-surface">Messenger</h2>
                  </div>
                  <div className="max-h-[520px] overflow-y-auto">
                    {threads.length === 0 && (
                      <p className="text-sm text-on-surface/60 px-4 py-8 text-center">
                        No conversations yet.
                      </p>
                    )}
                    {threads.map((t) => {
                      const last = t.messages[t.messages.length - 1];
                      const latestText = last ? `${last.from}: ${last.text}` : "";
                      const isActive = t.id === activeThread;
                      const initials = t.name
                        .split(" ")
                        .slice(0, 2)
                        .map((w) => w[0])
                        .join("")
                        .toUpperCase();
                      return (
                        <button
                          key={t.id}
                          onClick={() => setActiveThread(t.id)}
                          className={`w-full text-left px-4 py-3 flex items-start gap-3 transition border-b border-slate-200 ${
                            isActive ? "bg-primary/10" : "hover:bg-slate-50"
                          }`}
                        >
                          <span className="relative shrink-0 w-10 h-10 rounded-full bg-primary/15 text-primary flex items-center justify-center font-semibold text-sm">
                            {initials}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span className="font-medium text-sm text-on-surface truncate">
                                {t.name}
                              </span>
                              <span className="text-[10px] text-on-surface/40 shrink-0">
                                {last ? timeAgo(last.at) : ""}
                              </span>
                            </span>
                            <span className="flex items-center justify-between gap-2">
                              <span className="text-xs text-on-surface/50 truncate">
                                {latestText}
                              </span>

                            </span>
                          </span>
                        </button>
                      );
                    })}
                    {roster.length > 0 && (
                      <>
                        <p className="px-4 pt-4 pb-1 text-[10px] font-semibold uppercase tracking-wide text-on-surface/40">
                          Start a conversation
                        </p>
                        {roster.map((p) => (
                          <button
                            key={p.key}
                            onClick={() => startConversation(p)}
                            className={`w-full text-left px-4 py-3 flex items-start gap-3 transition border-b border-slate-200 ${
                              "hover:bg-slate-50"
                            }`}
                          >
                            <span className="shrink-0 w-10 h-10 rounded-full bg-primary/15 text-primary flex items-center justify-center font-semibold text-sm">
                              {p.name
                                .split(" ")
                                .slice(0, 2)
                                .map((w) => w[0])
                                .join("")
                                .toUpperCase()}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="font-medium text-sm text-on-surface truncate">
                                {p.name}
                              </span>
                              <span className="block text-xs text-on-surface/50 truncate">
                                {p.role}
                              </span>
                            </span>
                            <span className="shrink-0 text-on-surface/40">
                              <Icon name="add_comment" className="h-[18px] w-[18px]" />
                            </span>
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                </div>

                {/* Conversation pane */}
                {active ? (
                  <div className="flex flex-col">
                    <div className="px-4 py-3 flex items-center justify-between border-b border-slate-200">
                      <div className="flex items-center gap-3">
                        <span className="relative">
                          <Icon name="account_circle" className="h-7 w-7 text-primary/60" />
                        </span>
                        <div>
                          <p className="font-medium text-sm text-on-surface">{active.name}</p>
                        </div>
                      </div>
                    </div>

                    <div className="flex-1 px-4 py-4 space-y-3 max-h-[440px] overflow-y-auto">
                      {active.messages.length === 0 && (
                        <p className="text-sm text-on-surface/60 text-center py-8">
                          Say hello to {active.name.split(" ")[0]} to start the conversation.
                        </p>
                      )}
                      {active.messages.map((m, i) => {
                        const mine =
                          (m.from_uid && scope.uid
                            ? m.from_uid === scope.uid
                            : m.from_key
                              ? m.from_key === myKey
                              : false);
                        return (
                        <div
                          key={`${m.at}-${i}`}
                          className={`flex ${mine ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`max-w-[75%] rounded-2xl px-3.5 py-2 text-sm ${
                              mine
                                ? "bg-primary text-white rounded-br-md"
                                : "bg-slate-50 border border-slate-200 text-on-surface rounded-bl-md"
                            }`}
                          >
                            <p
                              className={`text-[10px] font-medium mb-0.5 ${
                                mine ? "text-white/70" : "text-primary"
                              }`}
                            >
                              {m.from}
                            </p>
                            <p>{m.text}</p>
                            <p
                              className={`text-[10px] mt-1 ${
                                mine ? "text-white/70" : "text-on-surface/40"
                              }`}
                            >
                              {clock(m.at)}
                            </p>
                          </div>
                        </div>
                        );
                      })}
                    </div>

                    <form
                      onSubmit={onSendMessage}
                      className="px-4 py-3 border-t border-slate-200 flex items-center gap-2"
                    >
                      <Input
                        placeholder="Type a message…"
                        className="!rounded-full flex-1"
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                      />
                      <button
                        type="submit"
                        aria-label="Send"
                        className="w-10 h-10 rounded-full bg-primary text-white flex items-center justify-center hover:bg-primary/90 transition"
                      >
                        <Icon name="send" className="h-5 w-5" />
                      </button>
                    </form>
                  </div>
                ) : (
                  <p className="text-sm text-on-surface/60 py-16 text-center">
                    Select a conversation to read and reply.
                  </p>
                )}
              </div>
            </GlassCard>
          )}
        </>
      )}

      {/* ── Create announcement modal ─────────────────────────── */}
      <Modal open={postOpen} onClose={() => setPostOpen(false)} title="Create Announcement" wide>
        <form className="space-y-4" onSubmit={onPost}>
          <Field label="Title *">
            <Input
              placeholder="e.g. Science Fair Registration Open"
              value={noticeForm.title}
              onChange={(e) => setNoticeForm((f) => ({ ...f, title: e.target.value }))}
              required
            />
          </Field>
          <Field label="Content *">
            <textarea
              rows={4}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-on-surface placeholder:text-on-surface/40 outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/10"
              placeholder="Add the details of this notice…"
              value={noticeForm.body}
              onChange={(e) => setNoticeForm((f) => ({ ...f, body: e.target.value }))}
              required
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Target Audience">
              <Select
                value={noticeForm.audience}
                onChange={(e) =>
                  setNoticeForm((f) => ({
                    ...f,
                    audience: e.target.value as Announcement["audience"],
                  }))
                }
              >
                {isAdmin ? (
                  <>
                    <option value="all">All</option>
                    <option value="staff">Staff</option>
                    <option value="parents">Parents</option>
                    <option value="class">Class</option>
                  </>
                ) : (
                  <option value="class">My class</option>
                )}
              </Select>
            </Field>
            <Field label="Publish Date">
              <Input
                type="date"
                value={noticeForm.date}
                onChange={(e) => setNoticeForm((f) => ({ ...f, date: e.target.value }))}
              />
            </Field>
            {noticeForm.audience === "class" && (
              <Field label="Class">
                <Select
                  value={noticeForm.class_id}
                  onChange={(e) => setNoticeForm((f) => ({ ...f, class_id: e.target.value }))}
                >
                  <option value="">Select class…</option>
                  {ownClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.section ?? ""}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Priority">
              <Select
                value={noticeForm.priority}
                onChange={(e) =>
                  setNoticeForm((f) => ({
                    ...f,
                    priority: e.target.value as Announcement["priority"],
                  }))
                }
              >
                <option value="high">High Priority</option>
                <option value="normal">Normal</option>
                <option value="low">Low Priority</option>
              </Select>
            </Field>
          </div>

          <label className="flex items-center gap-2 text-sm text-on-surface/80">
            <input
              type="checkbox"
              checked={noticeForm.draft}
              onChange={(e) => setNoticeForm((f) => ({ ...f, draft: e.target.checked }))}
              className="accent-primary"
            />
            Save as draft
          </label>

          <p className="text-[11px] text-on-surface/40">
            Attachments: PDF, DOCX, JPG or PNG up to 5MB (coming soon).
          </p>

          {error && (
            <p className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <GlassButton type="button" variant="ghost" onClick={() => setPostOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" disabled={saving}>
              {saving ? "Posting…" : noticeForm.draft ? "Save Draft" : "Post Announcement"}
            </GlassButton>
          </div>
        </form>
      </Modal>

      {/* ── New broadcast modal ────────────────────────────────── */}
      <Modal open={composeOpen} onClose={() => setComposeOpen(false)} title="New Broadcast" wide>
        <div className="space-y-4">
          <p className="text-xs text-on-surface/60">
            Recipients get an in-app alert. Push goes to
            devices that enabled it; SMS goes to guardian/staff numbers on file
            and is charged per recipient — use it for urgent notices.
          </p>
          <Field label="Channels">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <span className="flex min-h-11 items-center gap-2 rounded-xl border border-primary bg-primary/10 px-3 py-2.5 text-sm font-medium text-primary">
                <Icon name="smartphone" className="h-5 w-5" /> In-app (always)
              </span>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-on-surface">
                <input
                  type="checkbox"
                  checked={broadcastForm.push}
                  onChange={(e) => setBroadcastForm((f) => ({ ...f, push: e.target.checked }))}
                  className="h-4 w-4 accent-teal-700"
                />
                <Icon name="notifications" className="h-5 w-5" /> Push
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-on-surface">
                <input
                  type="checkbox"
                  checked={broadcastForm.sms}
                  onChange={(e) => setBroadcastForm((f) => ({ ...f, sms: e.target.checked }))}
                  className="h-4 w-4 accent-teal-700"
                />
                <Icon name="sms" className="h-5 w-5" /> SMS (paid)
              </label>
            </div>
            {broadcastForm.sms && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-300" role="note">
                SMS cost: {smsSegments(smsText({ title: broadcastForm.subject || "Subject", body: broadcastForm.body || "Message", href: "" })).segments} segment(s)
                per recipient × every guardian/staff number in the selected groups.
                English fits 160 chars/segment; Nepali (Unicode) 70.
              </p>
            )}
          </Field>

          <Field label="Groups">
            <div className="flex flex-wrap gap-2 mb-2">
              {broadcastForm.groups.length === 0 && (
                <span className="text-xs text-on-surface/40 py-1">No groups selected yet.</span>
              )}
              {broadcastForm.groups.map((g) => (
                <span
                  key={g}
                  className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary text-xs px-3 py-1"
                >
                  {groupLabel(g)}
                  <button
                    type="button"
                    onClick={() => removeGroup(g)}
                    className="hover:text-error"
                    aria-label={`Remove ${g}`}
                  >
                    <Icon name="close" className="h-4 w-4" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <Select value={draftGroup} onChange={(e) => setDraftGroup(e.target.value)}>
                <option value="">Add group…</option>
                {groupOptions.map((g) => (
                  <option key={g} value={g}>
                    {groupLabel(g)}
                  </option>
                ))}
              </Select>
              <GlassButton
                type="button"
                variant="ghost"
                onClick={() => {
                  if (draftGroup) {
                    pickGroup(draftGroup);
                    setDraftGroup("");
                  }
                }}
              >
                Add
              </GlassButton>
            </div>
          </Field>

          <Field label="Message Subject">
            <Input
              placeholder="e.g. Weekly Newsletter"
              value={broadcastForm.subject}
              onChange={(e) => setBroadcastForm((f) => ({ ...f, subject: e.target.value }))}
            />
          </Field>

          <Field label="Message Content">
            <textarea
              rows={4}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-on-surface placeholder:text-on-surface/40 outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/10"
              placeholder="Type your message…"
              value={broadcastForm.body}
              onChange={(e) => setBroadcastForm((f) => ({ ...f, body: e.target.value }))}
            />
            <div className="flex items-center justify-between mt-2">
              <div className="flex flex-wrap gap-1.5">
                {Object.keys(BROADCAST_TEMPLATES).map((t) => (
                  <button
                    type="button"
                    key={t}
                    onClick={() =>
                      setBroadcastForm((f) => ({
                        ...f,
                        subject: f.subject || t,
                        body: BROADCAST_TEMPLATES[t],
                      }))
                    }
                    className="text-[11px] rounded-full border border-slate-200 px-2.5 py-1 text-on-surface/60 hover:bg-slate-50"
                  >
                    {t}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-on-surface/40">
                {smsSegments(smsText({ title: broadcastForm.subject, body: broadcastForm.body, href: "" })).units} chars · {smsSegments(smsText({ title: broadcastForm.subject, body: broadcastForm.body, href: "" })).segments} SMS segment(s)
              </span>
            </div>
          </Field>

          {error && (
            <p className="text-xs text-error bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-between items-center pt-2">
            <span className="text-xs text-on-surface/50">
              {totalRecipients > 0
                ? `Sending to ${broadcastForm.groups.length} group(s)${broadcastForm.sms ? " including paid SMS" : ""}`
                : "No groups selected"}
            </span>
            <div className="flex gap-3">
              <GlassButton type="button" variant="ghost" onClick={() => setComposeOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton onClick={onSendBroadcast} disabled={saving}>
                {saving ? "Sending…" : "Send Broadcast"}
              </GlassButton>
            </div>
          </div>
        </div>
      </Modal>

      {/* ── Confirm delete notice ──────────────────────────────── */}
      <Modal open={!!confirmDelete} onClose={() => setConfirmDelete(null)} title="Delete notice?">
        <p className="text-sm text-on-surface/70 mb-6">
          This permanently removes the announcement from the notice board.
        </p>
        <div className="flex justify-end gap-3">
          <GlassButton variant="ghost" onClick={() => setConfirmDelete(null)}>
            Cancel
          </GlassButton>
          <GlassButton variant="danger" onClick={onDeleteNotice}>
            Delete
          </GlassButton>
        </div>
      </Modal>
    </div>
  );
}