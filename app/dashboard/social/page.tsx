"use client";

/**
 * Social media overview: connected accounts (connect/disconnect/status),
 * the post queue and history with approval actions. Publishing is
 * admin-only and happens server-side; teachers draft and submit.
 */
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, Copy, ExternalLink, Link2, PenLine, Share2, Unlink } from "lucide-react";
import { Alert, Button, Card, EmptyState, StatusPill } from "@/components/ui";
import {
  PlatformPills,
  PostStatusPill,
  SocialGate,
  SocialHeader,
  formatDateTime,
} from "@/components/social/social-ui";
import {
  deleteDraft,
  disconnectAccount,
  fetchAccounts,
  listPosts,
  postAction,
  startConnect,
  type AccountsResponse,
  type PostAction,
} from "@/components/social/social-client";
import { isStalePublishing, validateScheduleTime, whatsappShareUrl, PLATFORMS, isPlatformId, type PlatformId, type SocialPost } from "@/lib/social";

const CALLBACK_ERRORS: Record<string, string> = {
  rate_limited: "Too many connect attempts. Wait a minute and try again.",
  unknown_platform: "Unknown platform in the connect callback.",
  provider_denied: "The provider declined or you cancelled the connection.",
  invalid_callback: "The provider callback was missing its code/state. Try connecting again.",
  encryption_not_configured:
    "SOCIAL_TOKEN_ENCRYPTION_KEY is not set on the server, so tokens cannot be stored. See SOCIAL.md.",
  server_not_configured:
    "The Firebase service account is not configured on the server. See SOCIAL.md.",
  state_expired: "The connect link expired (10 minutes). Start the connection again.",
  exchange_failed:
    "Token exchange failed. Check the app credentials, redirect URI and permissions in SOCIAL.md, then retry.",
  not_configured: "That platform's env vars are missing on the server. See SOCIAL.md.",
};

export default function SocialOverviewPage() {
  return (
    <SocialGate>
      {({ isAdmin }) => (
        <Suspense fallback={<p role="status" className="text-sm text-muted">Loading…</p>}>
          <Overview isAdmin={isAdmin} />
        </Suspense>
      )}
    </SocialGate>
  );
}

function Overview({ isAdmin }: { isAdmin: boolean }) {
  const searchParams = useSearchParams();
  const [accounts, setAccounts] = useState<AccountsResponse | null>(null);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string>("");
  const [copiedId, setCopiedId] = useState("");
  const [accountsError, setAccountsError] = useState("");
  const [accountsLoading, setAccountsLoading] = useState(true);

  const connectedParam = searchParams.get("connected");
  const errorParam = searchParams.get("social_error");

  const load = useCallback(async () => {
    setAccountsLoading(true);
    const [acc, list] = await Promise.allSettled([
      fetchAccounts(),
      listPosts(isAdmin),
    ]);
    if (acc.status === "fulfilled") {
      setAccounts(acc.value);
      setAccountsError("");
    } else {
      setAccountsError(
        acc.reason instanceof Error
          ? acc.reason.message
          : "Could not load social accounts."
      );
    }
    if (list.status === "fulfilled") {
      setPosts(list.value);
      setError("");
    } else {
      setError(
        list.reason instanceof Error
          ? `Could not load posts: ${list.reason.message}`
          : "Could not load posts."
      );
    }
    setAccountsLoading(false);
  }, [isAdmin]);

  useEffect(() => {
    load();
  }, [load]);

  async function connect(platform: PlatformId) {
    setBusy(`connect:${platform}`);
    setError("");
    try {
      const url = await startConnect(platform);
      window.location.href = url;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start connecting.");
      setBusy("");
    }
  }

  async function disconnect(platform: PlatformId) {
    if (!window.confirm(`Disconnect ${platform}? Scheduled posts to it will fail until reconnected.`))
      return;
    setBusy(`disconnect:${platform}`);
    try {
      const result = await disconnectAccount(platform);
      setNotice(result.note);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Disconnect failed.");
    } finally {
      setBusy("");
    }
  }

  async function act(post: SocialPost, action: PostAction, scheduledAt?: string) {
    setBusy(`${action}:${post.id}`);
    setError("");
    try {
      const updated = await postAction(post.id, action, scheduledAt);
      setNotice(`Post is now ${updated.status.replace(/_/g, " ")}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusy("");
    }
  }

  async function remove(post: SocialPost) {
    if (!window.confirm("Delete this post permanently?")) return;
    setBusy(`delete:${post.id}`);
    setError("");
    try {
      await deleteDraft(post.id);
      setNotice("Post deleted.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setBusy("");
    }
  }

  async function copyPost(post: SocialPost) {
    const text = post.link && !post.text.includes(post.link)
      ? `${post.text}\n${post.link}`
      : post.text;
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(post.id);
    setTimeout(() => setCopiedId(""), 2000);
  }

  const queue = posts.filter((p) =>
    ["draft", "pending_approval", "approved", "scheduled", "queued", "publishing"].includes(p.status)
  );
  const history = posts.filter((p) => ["published", "partial", "failed"].includes(p.status));

  return (
    <div className="space-y-6">
      <SocialHeader
        title="Social Media"
        description={
          isAdmin
            ? "Connect the school's accounts, approve teacher drafts, and publish or schedule posts."
            : "Draft posts and submit them for admin approval. Publishing is done by an admin."
        }
        actions={
          <Link
            href="/dashboard/social/composer"
            className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            <PenLine className="h-4 w-4" aria-hidden="true" /> New post
          </Link>
        }
      />

      {connectedParam &&
        isPlatformId(connectedParam) &&
        (accountsLoading ? (
          <Alert type="info" message={`Verifying the ${PLATFORMS[connectedParam].label} connection…`} />
        ) : accounts?.accounts.find((a) => a.platform === connectedParam)?.connected ? (
          <Alert
            type="success"
            message={`${PLATFORMS[connectedParam].label} connected successfully.`}
          />
        ) : (
          <Alert
            type="warning"
            message={`The connect flow returned, but ${PLATFORMS[connectedParam].label} does not show as connected. Check the account card below and reconnect if needed.`}
          />
        ))}
      {errorParam && (
        <Alert type="error" message={CALLBACK_ERRORS[errorParam] ?? "Connecting failed."} />
      )}
      {error && <Alert type="error" message={error} />}
      {notice && <Alert type="success" message={notice} />}

      {accounts && (!accounts.module.serverConfigured || !accounts.module.encryptionConfigured) && (
        <Alert
          type="warning"
          message={`Server setup incomplete: ${[
            !accounts.module.serverConfigured && "Firebase service account missing",
            !accounts.module.encryptionConfigured && "SOCIAL_TOKEN_ENCRYPTION_KEY missing",
          ]
            .filter(Boolean)
            .join("; ")}. Accounts cannot connect or publish until this is fixed — see SOCIAL.md. Drafts can still be written.`}
        />
      )}

      <section aria-labelledby="accounts-heading" className="space-y-3">
        <h2 id="accounts-heading" className="text-lg font-semibold text-on-surface">
          Accounts
        </h2>
        {accountsLoading && !accounts ? (
          <p role="status" className="text-sm text-muted">Loading accounts…</p>
        ) : accountsError && !accounts ? (
          <div className="space-y-2">
            <Alert type="error" message={`Could not load accounts: ${accountsError}`} />
            <Button size="sm" variant="ghost" onClick={() => load()}>
              Retry
            </Button>
          </div>
        ) : !accounts ? null : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {accounts.accounts.map((account) => (
              <Card key={account.platform} className="flex flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-on-surface">{account.label}</h3>
                    <p className="text-xs text-muted">{account.accountKind}</p>
                  </div>
                  {account.platform === "whatsapp" ? (
                    <StatusPill tone="warning">manual only</StatusPill>
                  ) : account.connected ? (
                    <StatusPill tone={account.tokenExpired ? "error" : "success"} dot>
                      {account.tokenExpired ? "token expired" : "connected"}
                    </StatusPill>
                  ) : account.configured ? (
                    <StatusPill tone="info">ready to connect</StatusPill>
                  ) : (
                    <StatusPill tone="neutral">not configured</StatusPill>
                  )}
                </div>
                {account.connected && (
                  <p className="text-sm text-on-surface-v2">
                    {account.displayName}
                    {account.username ? ` (@${account.username.replace(/^@/, "")})` : ""}
                    <span className="block text-xs text-muted">
                      Connected by {account.connectedBy || "an admin"} ·{" "}
                      {formatDateTime(account.connectedAt)}
                      {account.tokenExpiresAt &&
                        ` · token expires ${formatDateTime(account.tokenExpiresAt)}`}
                    </span>
                  </p>
                )}
                {!account.configured && account.platform !== "whatsapp" && (
                  <p className="text-xs text-muted">
                    Missing server env: {account.missingEnv.join(", ")}. See SOCIAL.md.
                  </p>
                )}
                <p className="text-xs text-muted">{account.note}</p>
                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  {account.platform === "whatsapp" ? (
                    <Link
                      href="/dashboard/social/composer"
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-[13px] font-medium text-on-surface-v2 transition-colors hover:bg-surface-muted"
                    >
                      <Share2 className="h-4 w-4" aria-hidden="true" /> Copy/share via composer
                    </Link>
                  ) : isAdmin ? (
                    <>
                      <Button
                        size="sm"
                        variant={account.connected ? "ghost" : "primary"}
                        disabled={!account.configured}
                        loading={busy === `connect:${account.platform}`}
                        onClick={() => connect(account.platform)}
                      >
                        <Link2 className="h-4 w-4" aria-hidden="true" />
                        {account.connected ? "Reconnect" : "Connect"}
                      </Button>
                      {account.connected && (
                        <Button
                          size="sm"
                          variant="danger"
                          loading={busy === `disconnect:${account.platform}`}
                          onClick={() => disconnect(account.platform)}
                        >
                          <Unlink className="h-4 w-4" aria-hidden="true" /> Disconnect
                        </Button>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-muted">Admins manage connections.</p>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <PostSection
        heading="Queue & drafts"
        posts={queue}
        empty="Nothing queued. Write a post in the composer."
        isAdmin={isAdmin}
        busy={busy}
        copiedId={copiedId}
        onAct={act}
        onCopy={copyPost}
        onDelete={remove}
      />
      <PostSection
        heading="History"
        posts={history}
        empty="No published or failed posts yet."
        isAdmin={isAdmin}
        busy={busy}
        copiedId={copiedId}
        onAct={act}
        onCopy={copyPost}
        onDelete={remove}
      />
    </div>
  );
}

function PostSection({
  heading,
  posts,
  empty,
  isAdmin,
  busy,
  copiedId,
  onAct,
  onCopy,
  onDelete,
}: {
  heading: string;
  posts: SocialPost[];
  empty: string;
  isAdmin: boolean;
  busy: string;
  copiedId: string;
  onAct: (post: SocialPost, action: PostAction, scheduledAt?: string) => void;
  onCopy: (post: SocialPost) => void;
  onDelete: (post: SocialPost) => void;
}) {
  const [scheduleAt, setScheduleAt] = useState<Record<string, string>>({});
  const [scheduleError, setScheduleError] = useState<Record<string, string>>({});

  function schedule(post: SocialPost) {
    const value = scheduleAt[post.id];
    const iso = value ? new Date(value).toISOString() : "";
    const check = validateScheduleTime(iso);
    if (!check.ok) {
      setScheduleError((m) => ({ ...m, [post.id]: check.error! }));
      return;
    }
    setScheduleError((m) => ({ ...m, [post.id]: "" }));
    onAct(post, "schedule", iso);
  }
  return (
    <section aria-label={heading} className="space-y-3">
      <h2 className="text-lg font-semibold text-on-surface">{heading}</h2>
      {posts.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <ul className="space-y-3">
          {posts.map((post) => (
            <li key={post.id}>
              <Card className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <PostStatusPill status={post.status} />
                  <PlatformPills platforms={post.platforms} />
                  <span className="text-xs text-muted">
                    by {post.created_by_email || "staff"} · {formatDateTime(post.created_at)}
                    {post.status === "scheduled" &&
                      ` · scheduled ${formatDateTime(post.scheduled_at)}`}
                    {post.published_at && ` · published ${formatDateTime(post.published_at)}`}
                  </span>
                </div>
                {post.title && <p className="font-medium text-on-surface">{post.title}</p>}
                <p className="whitespace-pre-wrap text-sm text-on-surface-v2">{post.text}</p>
                {post.media.length > 0 && (
                  <p className="text-xs text-muted">
                    Media: {post.media.map((m) => `${m.type} (${m.url})`).join(", ")}
                  </p>
                )}
                {post.results && (
                  <ul className="space-y-1 text-xs">
                    {Object.entries(post.results).map(([platform, result]) =>
                      result ? (
                        <li key={platform} className="text-on-surface-v2">
                          <span className="font-semibold">{platform}:</span>{" "}
                          {result.status.replace(/_/g, " ")}
                          {result.url && (
                            <>
                              {" · "}
                              <a
                                href={result.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-0.5 text-primary underline"
                              >
                                view post <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            </>
                          )}
                          {result.error && <span className="text-muted"> — {result.error}</span>}
                        </li>
                      ) : null
                    )}
                  </ul>
                )}
                {post.last_error && post.status !== "published" && (
                  <p className="text-xs text-rose-700 dark:text-rose-300">{post.last_error}</p>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  {["draft", "pending_approval", "approved", "failed", "partial"].includes(
                    post.status
                  ) && (
                    <Link
                      href={`/dashboard/social/composer?post=${post.id}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-[13px] font-medium text-on-surface-v2 transition-colors hover:bg-surface-muted"
                    >
                      <PenLine className="h-4 w-4" aria-hidden="true" /> Edit
                    </Link>
                  )}
                  {post.status === "draft" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busy === `submit_for_approval:${post.id}`}
                      onClick={() => onAct(post, "submit_for_approval")}
                    >
                      Submit for approval
                    </Button>
                  )}
                  {isAdmin && post.status === "pending_approval" && (
                    <>
                      <Button
                        size="sm"
                        loading={busy === `approve:${post.id}`}
                        onClick={() => onAct(post, "approve")}
                      >
                        <Check className="h-4 w-4" aria-hidden="true" /> Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy === `reject:${post.id}`}
                        onClick={() => onAct(post, "reject")}
                      >
                        Reject to draft
                      </Button>
                    </>
                  )}
                  {isAdmin &&
                    ["draft", "approved", "partial", "failed"].includes(post.status) && (
                      <Button
                        size="sm"
                        loading={busy === `publish_now:${post.id}`}
                        onClick={() => onAct(post, "publish_now")}
                      >
                        {post.status === "partial" || post.status === "failed"
                          ? "Retry publish"
                          : "Publish now"}
                      </Button>
                    )}
                  {isAdmin && post.status === "scheduled" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busy === `unschedule:${post.id}`}
                      onClick={() => onAct(post, "unschedule")}
                    >
                      Unschedule
                    </Button>
                  )}
                  {isAdmin && post.status === "approved" && (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <input
                        type="datetime-local"
                        aria-label="Schedule date and time"
                        value={scheduleAt[post.id] ?? ""}
                        onChange={(e) =>
                          setScheduleAt((m) => ({ ...m, [post.id]: e.target.value }))
                        }
                        className="min-h-9 rounded-md border border-border bg-surface px-2 text-sm text-on-surface"
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy === `schedule:${post.id}`}
                        onClick={() => schedule(post)}
                      >
                        Schedule
                      </Button>
                      {scheduleError[post.id] && (
                        <span role="alert" className="text-xs text-rose-700 dark:text-rose-300">
                          {scheduleError[post.id]}
                        </span>
                      )}
                      <span className="text-xs text-muted">
                        Published by the daily cron run, so it can go out up to a
                        day after the chosen time.
                      </span>
                    </span>
                  )}
                  {isAdmin && post.status === "publishing" && (
                    isStalePublishing(post) ? (
                      <Button
                        size="sm"
                        loading={busy === `retry:${post.id}`}
                        onClick={() => onAct(post, "retry")}
                      >
                        Retry (stuck publishing)
                      </Button>
                    ) : (
                      <span className="text-xs text-muted">
                        Publishing in progress…
                      </span>
                    )
                  )}
                  {isAdmin &&
                    post.platforms.includes("whatsapp") &&
                    (post.results?.whatsapp?.status === "manual_required" ||
                      (!post.results?.whatsapp &&
                        ["draft", "approved"].includes(post.status))) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy === `manual_complete:${post.id}`}
                        onClick={() => onAct(post, "manual_complete")}
                      >
                        Mark WhatsApp shared
                      </Button>
                    )}
                  {(isAdmin
                    ? ["draft", "pending_approval", "failed", "partial"].includes(post.status)
                    : ["draft", "pending_approval"].includes(post.status)) && (
                    <Button
                      size="sm"
                      variant="danger"
                      loading={busy === `delete:${post.id}`}
                      onClick={() => onDelete(post)}
                    >
                      Delete
                    </Button>
                  )}
                  {post.platforms.includes("whatsapp") && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => onCopy(post)}>
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        {copiedId === post.id ? "Copied" : "Copy for WhatsApp"}
                      </Button>
                      <a
                        href={whatsappShareUrl(post.text, post.link)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-[13px] font-medium text-on-surface-v2 transition-colors hover:bg-surface-muted"
                      >
                        <Share2 className="h-4 w-4" aria-hidden="true" /> Share to WhatsApp
                      </a>
                    </>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
