/**
 * Social module orchestration shared by the API routes: account status,
 * approval/schedule transitions, publishing (with token refresh), and cron
 * dispatch of due posts. All state changes are audited; tokens are decrypted
 * only here, in memory, at publish/analytics time.
 */
import {
  PLATFORM_IDS,
  PLATFORMS,
  canTransition,
  consentGate,
  duePosts,
  isPlatformId,
  isStalePublishing,
  publishClaimDecision,
  resultComplete,
  statusForResults,
  validatePost,
  validateScheduleTime,
  type PlatformId,
  type PlatformResult,
  type PostStatus,
  type SocialPost,
} from "@/lib/social";
import { decryptToken, encryptToken, isEncryptionConfigured } from "@/lib/server/social-crypto";
import {
  fetchAnalytics,
  providerConfig,
  publishToPlatform,
  refreshAccessToken,
  supportsRefresh,
  type AccountTokens,
} from "@/lib/server/social-providers";
import { auditSocial, socialServerConfigured, SocialStoreError, type FsDoc, type SocialDb } from "@/lib/server/social-store";
import type { SocialAnalytics } from "@/lib/social";

export type Actor = { uid: string; email: string; role: string | null };

export class SocialServiceError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

// ---------- account status (never includes tokens) ----------

export type AccountStatus = {
  platform: PlatformId;
  label: string;
  accountKind: string;
  note: string;
  capabilities: (typeof PLATFORMS)[PlatformId]["capabilities"];
  configured: boolean;
  missingEnv: string[];
  connected: boolean;
  displayName?: string;
  username?: string;
  externalId?: string;
  connectedBy?: string;
  connectedAt?: string;
  tokenExpiresAt?: string;
  /** connected but the stored token is past its recorded expiry. */
  tokenExpired: boolean;
};

export async function listAccountStatus(db: SocialDb | null): Promise<AccountStatus[]> {
  const stored = new Map<string, FsDoc>();
  if (db) {
    for (const doc of await db.list("social_accounts", 50)) stored.set(doc.id, doc);
  }
  return PLATFORM_IDS.map((platform) => {
    const info = PLATFORMS[platform];
    const cfg = providerConfig(platform);
    const doc = stored.get(platform);
    const expiresAt = typeof doc?.token_expires_at === "string" ? doc.token_expires_at : undefined;
    return {
      platform,
      label: info.label,
      accountKind: info.accountKind,
      note: info.note,
      capabilities: info.capabilities,
      configured: cfg.configured,
      missingEnv: cfg.missingEnv,
      connected: Boolean(doc?.token_ciphertext),
      displayName: typeof doc?.display_name === "string" ? doc.display_name : undefined,
      username: typeof doc?.username === "string" ? doc.username : undefined,
      externalId: typeof doc?.external_id === "string" ? doc.external_id : undefined,
      connectedBy:
        typeof doc?.connected_by_email === "string" ? doc.connected_by_email : undefined,
      connectedAt: typeof doc?.connected_at === "string" ? doc.connected_at : undefined,
      tokenExpiresAt: expiresAt,
      tokenExpired: Boolean(expiresAt && Date.parse(expiresAt) <= Date.now()),
    };
  });
}

export function socialModuleStatus() {
  return {
    serverConfigured: socialServerConfigured(),
    encryptionConfigured: isEncryptionConfigured(),
  };
}

// ---------- post loading / validation ----------

export function postFromDoc(doc: FsDoc): SocialPost {
  const platforms = Array.isArray(doc.platforms)
    ? (doc.platforms.filter(isPlatformId) as PlatformId[])
    : [];
  return {
    id: doc.id,
    text: typeof doc.text === "string" ? doc.text : "",
    title: typeof doc.title === "string" ? doc.title : undefined,
    link: typeof doc.link === "string" ? doc.link : undefined,
    media: Array.isArray(doc.media)
      ? (doc.media as SocialPost["media"]).filter(
          (m) => m && (m.type === "image" || m.type === "video") && typeof m.url === "string"
        )
      : [],
    platforms,
    status: (typeof doc.status === "string" ? doc.status : "draft") as PostStatus,
    scheduled_at: typeof doc.scheduled_at === "string" ? doc.scheduled_at : null,
    consent:
      doc.consent && typeof doc.consent === "object"
        ? (doc.consent as SocialPost["consent"])
        : {},
    created_by_uid: typeof doc.created_by_uid === "string" ? doc.created_by_uid : "",
    created_by_email: typeof doc.created_by_email === "string" ? doc.created_by_email : "",
    created_at: typeof doc.created_at === "string" ? doc.created_at : "",
    updated_at: typeof doc.updated_at === "string" ? doc.updated_at : "",
    approved_by_uid: typeof doc.approved_by_uid === "string" ? doc.approved_by_uid : undefined,
    approved_by_email:
      typeof doc.approved_by_email === "string" ? doc.approved_by_email : undefined,
    approved_at: typeof doc.approved_at === "string" ? doc.approved_at : undefined,
    published_at: typeof doc.published_at === "string" ? doc.published_at : undefined,
    results:
      doc.results && typeof doc.results === "object"
        ? (doc.results as SocialPost["results"])
        : undefined,
    last_error: typeof doc.last_error === "string" ? doc.last_error : undefined,
  };
}

async function loadPost(db: SocialDb, postId: string): Promise<SocialPost> {
  if (!postId || postId.length > 200 || postId.includes("/"))
    throw new SocialServiceError(400, "Invalid post id.");
  const doc = await db.get("social_posts", postId);
  if (!doc) throw new SocialServiceError(404, "Post not found.");
  return postFromDoc(doc);
}

/** Caption + consent validation that must pass before approval, scheduling
 *  or publishing. WhatsApp-only posts cannot be published by the server. */
function assertPublishable(post: SocialPost, opts: { forPublish: boolean }) {
  if (post.platforms.length === 0)
    throw new SocialServiceError(422, "Select at least one platform.");
  const validations = validatePost(post);
  const errors = validations.flatMap((v) => v.errors);
  if (errors.length > 0) throw new SocialServiceError(422, errors.join(" "));
  const gate = consentGate(post);
  if (!gate.ok) throw new SocialServiceError(422, gate.blockers.join(" "));
  if (opts.forPublish && post.platforms.every((p) => p === "whatsapp")) {
    throw new SocialServiceError(
      422,
      "WhatsApp cannot be posted automatically (no Channel publishing API). Copy/share it manually from the composer."
    );
  }
}

// ---------- transitions (submit / approve / reject / schedule) ----------

export type PostAction =
  | "submit_for_approval"
  | "approve"
  | "reject"
  | "schedule"
  | "unschedule"
  | "publish_now"
  | "retry"
  | "manual_complete";

export async function transitionPost(
  db: SocialDb,
  postId: string,
  action: PostAction,
  actor: Actor,
  scheduledAt?: string
): Promise<SocialPost> {
  const post = await loadPost(db, postId);
  const isAdmin = actor.role === "Admin";
  const isOwner = post.created_by_uid === actor.uid;
  const now = new Date().toISOString();

  const move = async (to: PostStatus, extra: Record<string, unknown> = {}) => {
    if (!canTransition(post.status, to)) {
      throw new SocialServiceError(
        409,
        `A ${post.status.replace(/_/g, " ")} post cannot move to ${to.replace(/_/g, " ")}.`
      );
    }
    await db.patch("social_posts", post.id, {
      status: to,
      updated_at: now,
      ...extra,
    });
    await auditSocial(db, {
      action: `post_${action}`,
      post_id: post.id,
      actor_uid: actor.uid,
      actor_email: actor.email,
      detail: `${post.status} -> ${to} (${post.platforms.join(", ")})`,
    });
    return { ...post, status: to, updated_at: now };
  };

  switch (action) {
    case "submit_for_approval": {
      if (!isAdmin && !(actor.role === "Teacher" && isOwner))
        throw new SocialServiceError(403, "Only the author (or an admin) can submit this post.");
      assertPublishable(post, { forPublish: false });
      return move("pending_approval");
    }
    case "approve": {
      if (!isAdmin) throw new SocialServiceError(403, "Only admins can approve posts.");
      assertPublishable(post, { forPublish: false });
      return move("approved", {
        approved_by_uid: actor.uid,
        approved_by_email: actor.email,
        approved_at: now,
      });
    }
    case "reject": {
      if (!isAdmin) throw new SocialServiceError(403, "Only admins can reject posts.");
      return move("draft", { approved_by_uid: null, approved_by_email: null, approved_at: null });
    }
    case "schedule": {
      if (!isAdmin)
        throw new SocialServiceError(
          403,
          "Only admins can schedule posts. Teachers submit for approval first."
        );
      assertPublishable(post, { forPublish: true });
      const check = validateScheduleTime(scheduledAt);
      if (!check.ok) throw new SocialServiceError(422, check.error!);
      return move("scheduled", {
        scheduled_at: new Date(scheduledAt!).toISOString(),
        approved_by_uid: actor.uid,
        approved_by_email: actor.email,
        approved_at: now,
      });
    }
    case "unschedule": {
      if (!isAdmin) throw new SocialServiceError(403, "Only admins can unschedule posts.");
      return move("draft", { scheduled_at: null });
    }
    case "manual_complete": {
      if (!isAdmin)
        throw new SocialServiceError(403, "Only admins can confirm a manual share.");
      if (!post.platforms.includes("whatsapp"))
        throw new SocialServiceError(422, "This post does not target WhatsApp.");
      const existing = post.results?.whatsapp;
      if (existing?.status === "manual_completed") return post;
      if (existing && existing.status !== "manual_required")
        throw new SocialServiceError(
          409,
          `WhatsApp result is ${existing.status}; nothing manual to complete.`
        );
      if (!["draft", "approved", "partial", "failed"].includes(post.status))
        throw new SocialServiceError(
          409,
          `A ${post.status.replace(/_/g, " ")} post cannot be manually completed.`
        );
      const results: Partial<Record<PlatformId, PlatformResult>> = {
        ...(post.results ?? {}),
        whatsapp: {
          status: "manual_completed",
          attempted_at: existing?.attempted_at ?? now,
          manual_completed_by: actor.email || actor.uid,
          manual_completed_at: now,
        },
      };
      const status = statusForResults(results, post.platforms);
      await db.patch("social_posts", post.id, {
        status,
        results,
        updated_at: now,
        published_at: status === "published" ? now : post.published_at ?? null,
        last_error: status === "published" ? null : post.last_error ?? null,
      });
      await auditSocial(db, {
        action: "post_manual_completed",
        platform: "whatsapp",
        post_id: post.id,
        actor_uid: actor.uid,
        actor_email: actor.email,
        detail: `WhatsApp share confirmed manually -> ${status}`,
      });
      return { ...post, status, results, updated_at: now };
    }
    case "publish_now":
    case "retry": {
      if (!isAdmin)
        throw new SocialServiceError(
          403,
          "Only admins can publish. Teachers submit drafts for approval."
        );
      return publishPost(db, post, actor);
    }
  }
}

// ---------- publishing ----------

/** Decrypt (and refresh when expiring) the stored token for a platform. */
async function accountTokens(
  db: SocialDb,
  platform: PlatformId
): Promise<AccountTokens | null> {
  const doc = await db.get("social_accounts", platform);
  if (!doc || typeof doc.token_ciphertext !== "string") return null;
  const meta =
    doc.meta && typeof doc.meta === "object"
      ? Object.fromEntries(
          Object.entries(doc.meta as Record<string, unknown>).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string"
          )
        )
      : {};
  let accessToken = decryptToken(doc.token_ciphertext, platform);

  const expiresAt = typeof doc.token_expires_at === "string" ? doc.token_expires_at : "";
  const expiringSoon =
    expiresAt && Date.parse(expiresAt) <= Date.now() + 5 * 60 * 1000;
  if (expiringSoon && supportsRefresh(platform) && typeof doc.refresh_token_ciphertext === "string") {
    const refreshed = await refreshAccessToken(
      platform,
      decryptToken(doc.refresh_token_ciphertext, platform)
    );
    accessToken = refreshed.accessToken;
    await db.patch("social_accounts", platform, {
      token_ciphertext: encryptToken(refreshed.accessToken, platform),
      refresh_token_ciphertext: refreshed.refreshToken
        ? encryptToken(refreshed.refreshToken, platform)
        : doc.refresh_token_ciphertext,
      token_expires_at: refreshed.expiresAt ?? null,
      updated_at: new Date().toISOString(),
    });
  } else if (expiringSoon && Date.parse(expiresAt) <= Date.now()) {
    throw new Error(
      `${PLATFORMS[platform].label} token has expired. An admin must reconnect the account.`
    );
  }

  return {
    accessToken,
    externalId: typeof doc.external_id === "string" ? doc.external_id : "",
    meta,
  };
}

export async function publishPost(
  db: SocialDb,
  stalePost: SocialPost,
  actor: Actor
): Promise<SocialPost> {
  // Claim: re-read fresh and flip to `publishing` preconditioned on the
  // read version, so concurrent publish/retry/cron cannot double-post.
  // A post stuck in publishing >15 min is reclaimable (interrupted run).
  const found = await db.getWithUpdateTime("social_posts", stalePost.id);
  if (!found) throw new SocialServiceError(404, "Post not found.");
  const post = postFromDoc(found.doc);
  assertPublishable(post, { forPublish: true });
  const decision = publishClaimDecision(post);
  if (!decision.ok) throw new SocialServiceError(409, decision.error!);

  const now = new Date().toISOString();
  try {
    await db.patch(
      "social_posts",
      post.id,
      { status: "publishing", updated_at: now },
      found.updateTime || undefined
    );
  } catch (e) {
    if (e instanceof SocialStoreError && (e.status === 412 || e.status === 409))
      throw new SocialServiceError(
        409,
        "This post changed or is already being published by someone else. Reload and check its status before retrying."
      );
    throw e;
  }

  const results: Partial<Record<PlatformId, PlatformResult>> = { ...(post.results ?? {}) };
  for (const platform of post.platforms) {
    // Retry safety: never re-post to a platform already complete
    // (published with a verified id, or manually completed).
    if (resultComplete(results[platform])) continue;
    if (platform === "whatsapp") {
      results[platform] = {
        status: "manual_required",
        error: "Copy/share manually — WhatsApp has no Channel publishing API.",
        attempted_at: now,
      };
      continue;
    }
    let outcome;
    try {
      const account = await accountTokens(db, platform);
      outcome = await publishToPlatform(platform, account, post);
    } catch (e) {
      outcome = {
        ok: false as const,
        errorCode: "provider_error" as const,
        error: e instanceof Error ? e.message : "Publishing failed.",
      };
    }
    results[platform] = outcome.ok
      ? {
          status: "published",
          external_post_id: outcome.externalPostId,
          url: outcome.url,
          error: outcome.note,
          attempted_at: now,
        }
      : {
          status:
            outcome.errorCode === "not_connected"
              ? "not_connected"
              : outcome.errorCode === "not_configured"
                ? "not_configured"
                : "failed",
          error: outcome.error,
          attempted_at: now,
        };
    await auditSocial(db, {
      action: outcome.ok ? "post_published" : "post_publish_failed",
      platform,
      post_id: post.id,
      actor_uid: actor.uid,
      actor_email: actor.email,
      detail: outcome.ok
        ? `Published to ${platform}${outcome.externalPostId ? ` (${outcome.externalPostId})` : ""}`
        : `${platform}: ${outcome.error ?? "failed"}`,
    });
  }

  const status = statusForResults(results, post.platforms);
  const failures = post.platforms
    .filter((p) => results[p] && !resultComplete(results[p]))
    .map((p) => `${PLATFORMS[p].label}: ${results[p]!.error ?? results[p]!.status}`);
  const finishedAt = new Date().toISOString();
  await db.patch("social_posts", post.id, {
    status,
    results,
    updated_at: finishedAt,
    published_at: status === "published" || status === "partial" ? finishedAt : post.published_at ?? null,
    last_error: failures.length ? failures.join(" | ").slice(0, 1000) : null,
    approved_by_uid: post.approved_by_uid ?? actor.uid,
    approved_by_email: post.approved_by_email ?? actor.email,
    approved_at: post.approved_at ?? now,
  });
  return {
    ...post,
    status,
    results,
    updated_at: finishedAt,
    published_at: status === "published" || status === "partial" ? finishedAt : post.published_at,
    last_error: failures.length ? failures.join(" | ") : undefined,
  };
}

/** Cron entry point: publish every due scheduled post (bounded batch). */
export async function dispatchDuePosts(
  db: SocialDb,
  now: Date = new Date(),
  limit = 10
): Promise<{ due: number; published: number; partial: number; failed: number }> {
  const docs = await db.list("social_posts", 500);
  const posts = docs.map(postFromDoc);
  // Due scheduled posts, plus posts stuck in `publishing` (interrupted
  // run) so they recover instead of sitting there forever.
  const due = [
    ...duePosts(posts, now, limit),
    ...posts.filter((p) => isStalePublishing(p, now)),
  ].slice(0, Math.max(0, limit));
  const summary = { due: due.length, published: 0, partial: 0, failed: 0 };
  for (const post of due) {
    try {
      const done = await publishPost(db, post, { uid: "cron", email: "", role: "Admin" });
      if (done.status === "published") summary.published += 1;
      else if (done.status === "partial") summary.partial += 1;
      else summary.failed += 1;
    } catch (e) {
      summary.failed += 1;
      // Only mark failed if the post is still in a pre-publish state;
      // a lost claim (409) means someone else owns it now.
      if (!(e instanceof SocialServiceError && e.status === 409)) {
        await db
          .patch("social_posts", post.id, {
            status: "failed",
            last_error: e instanceof Error ? e.message.slice(0, 1000) : "Dispatch failed.",
            updated_at: new Date().toISOString(),
          })
          .catch(() => {});
      }
      await auditSocial(db, {
        action: "post_dispatch_failed",
        post_id: post.id,
        actor_uid: "cron",
        actor_email: "",
        detail: e instanceof Error ? e.message : "Dispatch failed.",
      });
    }
  }
  return summary;
}

// ---------- analytics ----------

export async function analyticsFor(
  db: SocialDb | null,
  platforms: PlatformId[] = PLATFORM_IDS
): Promise<SocialAnalytics[]> {
  const out: SocialAnalytics[] = [];
  for (const platform of platforms) {
    if (!db) {
      out.push({
        platform,
        status: PLATFORMS[platform].capabilities.analytics ? "not_configured" : "unsupported",
        error: PLATFORMS[platform].capabilities.analytics
          ? "Server is not configured (Firebase service account missing)."
          : undefined,
      });
      continue;
    }
    let account: AccountTokens | null = null;
    try {
      account = await accountTokens(db, platform);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Account lookup failed.";
      out.push({
        platform,
        status: /expired/i.test(message) ? "token_expired" : "error",
        error: message,
      });
      continue;
    }
    out.push(await fetchAnalytics(platform, account));
  }
  return out;
}
