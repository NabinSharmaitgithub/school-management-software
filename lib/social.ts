/**
 * Social media domain: platform registry + capabilities, caption validation,
 * post state machine, scheduling, templates, guardian-consent gate and the
 * analytics shape. Pure and dependency-free so it can be unit-tested and
 * shared by the composer UI, API routes and server adapters.
 *
 * Honesty rules (see SOCIAL.md):
 * - A capability flag is true only when an official API path is implemented
 *   in lib/server/social-providers.ts. WhatsApp has no Channel/broadcast
 *   publishing API, so every publish flag is false and the UI offers a
 *   copy/share workflow instead. WhatsApp Business (Cloud API) messaging is
 *   1:1/template messaging to opted-in users — it is NOT broadcast posting,
 *   and this module never presents it as such.
 * - Nothing here invents connection, post or analytics data. Unconfigured /
 *   unconnected / unsupported states are explicit values, never fake zeros.
 */

export type PlatformId =
  | "facebook"
  | "instagram"
  | "tiktok"
  | "youtube"
  | "x"
  | "linkedin"
  | "whatsapp";

export const PLATFORM_IDS: PlatformId[] = [
  "facebook",
  "instagram",
  "tiktok",
  "youtube",
  "x",
  "linkedin",
  "whatsapp",
];

export function isPlatformId(v: unknown): v is PlatformId {
  return typeof v === "string" && (PLATFORM_IDS as string[]).includes(v);
}

export type PlatformCapabilities = {
  /** OAuth connect flow implemented (admin connects the school account). */
  connect: boolean;
  publishText: boolean;
  publishImage: boolean;
  publishVideo: boolean;
  /** A native link/article attachment (not just a URL inside the caption). */
  publishLink: boolean;
  /** Scheduling through our own queue (social_posts + cron dispatch). */
  scheduleViaQueue: boolean;
  /** Reading/replying to inbox messages. False everywhere for now: each
   *  platform gates this behind extra permissions/app review we do not
   *  request. Declared so the UI can say so instead of implying it. */
  inbox: boolean;
  /** Analytics fetch implemented against the official API. */
  analytics: boolean;
  /** Manual copy/share workflow (WhatsApp). */
  manualShare: boolean;
};

export type PlatformInfo = {
  id: PlatformId;
  label: string;
  /** What the school connects (Page, channel, …). */
  accountKind: string;
  capabilities: PlatformCapabilities;
  /** Caption/description character limit enforced by the platform. */
  charLimit: number;
  /** Hard hashtag cap, when the platform enforces one. */
  hashtagLimit?: number;
  /** Media is mandatory (no text-only posts). */
  mediaRequired: boolean;
  /** URLs inside captions are not clickable on this platform. */
  linksNotClickable: boolean;
  /** Short, honest note shown in the UI. */
  note: string;
};

const NO_PUBLISH: PlatformCapabilities = {
  connect: false,
  publishText: false,
  publishImage: false,
  publishVideo: false,
  publishLink: false,
  scheduleViaQueue: false,
  inbox: false,
  analytics: false,
  manualShare: false,
};

export const PLATFORMS: Record<PlatformId, PlatformInfo> = {
  facebook: {
    id: "facebook",
    label: "Facebook Page",
    accountKind: "Facebook Page",
    capabilities: {
      ...NO_PUBLISH,
      connect: true,
      publishText: true,
      publishImage: true,
      publishVideo: true,
      publishLink: true,
      scheduleViaQueue: true,
      analytics: true,
    },
    charLimit: 63_206,
    mediaRequired: false,
    linksNotClickable: false,
    note: "Publishes to the school Facebook Page via the Meta Graph API.",
  },
  instagram: {
    id: "instagram",
    label: "Instagram",
    accountKind: "Instagram professional account linked to the Facebook Page",
    capabilities: {
      ...NO_PUBLISH,
      connect: true,
      // Instagram has no text-only posts and no clickable caption links.
      publishImage: true,
      publishVideo: true,
      scheduleViaQueue: true,
      analytics: true,
    },
    charLimit: 2_200,
    hashtagLimit: 30,
    mediaRequired: true,
    linksNotClickable: true,
    note: "Photo/Reel posts only — Instagram does not allow text-only posts, and caption links are not clickable.",
  },
  tiktok: {
    id: "tiktok",
    label: "TikTok",
    accountKind: "TikTok account",
    capabilities: {
      ...NO_PUBLISH,
      connect: true,
      publishImage: true,
      publishVideo: true,
      scheduleViaQueue: true,
    },
    charLimit: 2_200,
    mediaRequired: true,
    linksNotClickable: true,
    note: "Video/photo posts via the Content Posting API. Until TikTok audits the app, posts are private (SELF_ONLY).",
  },
  youtube: {
    id: "youtube",
    label: "YouTube",
    accountKind: "YouTube channel",
    capabilities: {
      ...NO_PUBLISH,
      connect: true,
      publishVideo: true,
      scheduleViaQueue: true,
    },
    // Caption is the video description (5,000); the title is capped at 100
    // and validated separately.
    charLimit: 5_000,
    mediaRequired: true,
    linksNotClickable: false,
    note: "Video uploads only. Uploads from an unaudited API project stay private until Google approves the audit.",
  },
  x: {
    id: "x",
    label: "X (Twitter)",
    accountKind: "X account",
    capabilities: {
      ...NO_PUBLISH,
      connect: true,
      publishText: true,
      publishImage: true,
      publishVideo: true,
      publishLink: true,
      scheduleViaQueue: true,
    },
    charLimit: 280,
    mediaRequired: false,
    linksNotClickable: false,
    note: "280 weighted characters (URLs count as 23). Posting needs a paid X API tier with write access.",
  },
  linkedin: {
    id: "linkedin",
    label: "LinkedIn Page",
    accountKind: "LinkedIn organization Page",
    capabilities: {
      ...NO_PUBLISH,
      connect: true,
      publishText: true,
      publishImage: true,
      publishVideo: true,
      publishLink: true,
      scheduleViaQueue: true,
    },
    charLimit: 3_000,
    mediaRequired: false,
    linksNotClickable: false,
    note: "Posts as the organization Page. Posting to a Page needs LinkedIn partner approval for the app.",
  },
  whatsapp: {
    id: "whatsapp",
    label: "WhatsApp",
    accountKind: "WhatsApp Channel / group (manual)",
    capabilities: { ...NO_PUBLISH, manualShare: true },
    charLimit: 4_096,
    mediaRequired: false,
    linksNotClickable: false,
    note: "WhatsApp has no Channel publishing API, so nothing can be posted automatically. Use copy/share and paste into the Channel or group. WhatsApp Business messaging is 1:1/template messaging to opted-in users — it is not broadcast posting.",
  },
};

export function platformInfo(id: PlatformId): PlatformInfo {
  return PLATFORMS[id];
}

/** Platforms the server can actually publish to (WhatsApp excluded). */
export function publishablePlatforms(ids: PlatformId[]): PlatformId[] {
  return ids.filter((id) => PLATFORMS[id].capabilities.scheduleViaQueue);
}

// ---------- post / draft types ----------

export type SocialMediaType = "image" | "video";
export type SocialMedia = { type: SocialMediaType; url: string; alt_text?: string };

export type PostStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "scheduled"
  | "queued"
  | "publishing"
  | "published"
  | "partial"
  | "failed";

export const POST_STATUSES: PostStatus[] = [
  "draft",
  "pending_approval",
  "approved",
  "scheduled",
  "queued",
  "publishing",
  "published",
  "partial",
  "failed",
];

export type PlatformResultStatus =
  | "published"
  | "failed"
  | "not_configured"
  | "not_connected"
  | "manual_required"
  | "manual_completed";

export type PlatformResult = {
  status: PlatformResultStatus;
  external_post_id?: string;
  url?: string;
  error?: string;
  attempted_at?: string;
  /** WhatsApp manual share confirmed by a human (manual_completed). */
  manual_completed_by?: string;
  manual_completed_at?: string;
};

export type ConsentChecklist = {
  /** Media shows identifiable students. */
  identifiable_students?: boolean;
  /** Guardian consent on file for every identifiable student shown. */
  guardian_consent_confirmed?: boolean;
  /** No sensitive information (marks, health, discipline, contact details). */
  no_sensitive_info?: boolean;
  /** Names/details in the caption are approved for public posting. */
  caption_approved?: boolean;
};

export type SocialPost = {
  id: string;
  text: string;
  title?: string;
  link?: string;
  media: SocialMedia[];
  platforms: PlatformId[];
  status: PostStatus;
  scheduled_at?: string | null;
  consent: ConsentChecklist;
  created_by_uid: string;
  created_by_email: string;
  created_at: string;
  updated_at: string;
  approved_by_uid?: string;
  approved_by_email?: string;
  approved_at?: string;
  published_at?: string;
  results?: Partial<Record<PlatformId, PlatformResult>>;
  last_error?: string;
};

const PLATFORM_RESULT_STATUSES: PlatformResultStatus[] = [
  "published",
  "failed",
  "not_configured",
  "not_connected",
  "manual_required",
  "manual_completed",
];

const str = (v: unknown): string | undefined =>
  typeof v === "string" ? v : undefined;
const plainObject = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;

/** Coerce a stored social_posts document (Firestore rules only bound list
 *  lengths, not element/field types) into a safe SocialPost. Unknown
 *  platforms/statuses and malformed media/results/consent entries are
 *  dropped rather than crashing renderers or the publish path. */
export function normalizeSocialPost(id: string, raw: unknown): SocialPost {
  const doc = plainObject(raw) ?? {};
  const platforms: PlatformId[] = [];
  if (Array.isArray(doc.platforms))
    for (const p of doc.platforms)
      if (isPlatformId(p) && !platforms.includes(p)) platforms.push(p);
  const media: SocialMedia[] = [];
  if (Array.isArray(doc.media))
    for (const m of doc.media) {
      const entry = plainObject(m);
      if (
        entry &&
        (entry.type === "image" || entry.type === "video") &&
        typeof entry.url === "string"
      )
        media.push({
          type: entry.type,
          url: entry.url,
          ...(typeof entry.alt_text === "string" ? { alt_text: entry.alt_text } : {}),
        });
    }
  const consentRaw = plainObject(doc.consent) ?? {};
  const consent: ConsentChecklist = {};
  for (const key of [
    "identifiable_students",
    "guardian_consent_confirmed",
    "no_sensitive_info",
    "caption_approved",
  ] as const)
    if (typeof consentRaw[key] === "boolean") consent[key] = consentRaw[key];
  let results: SocialPost["results"];
  const resultsRaw = plainObject(doc.results);
  if (resultsRaw) {
    results = {};
    for (const [key, value] of Object.entries(resultsRaw)) {
      if (!isPlatformId(key)) continue;
      const r = plainObject(value);
      if (!r || !PLATFORM_RESULT_STATUSES.includes(r.status as PlatformResultStatus))
        continue;
      results[key] = {
        status: r.status as PlatformResultStatus,
        external_post_id: str(r.external_post_id),
        url: str(r.url),
        error: str(r.error),
        attempted_at: str(r.attempted_at),
        manual_completed_by: str(r.manual_completed_by),
        manual_completed_at: str(r.manual_completed_at),
      };
    }
  }
  return {
    id,
    text: str(doc.text) ?? "",
    title: str(doc.title),
    link: str(doc.link),
    media,
    platforms,
    status: POST_STATUSES.includes(doc.status as PostStatus)
      ? (doc.status as PostStatus)
      : "draft",
    scheduled_at: str(doc.scheduled_at) ?? null,
    consent,
    created_by_uid: str(doc.created_by_uid) ?? "",
    created_by_email: str(doc.created_by_email) ?? "",
    created_at: str(doc.created_at) ?? "",
    updated_at: str(doc.updated_at) ?? "",
    approved_by_uid: str(doc.approved_by_uid),
    approved_by_email: str(doc.approved_by_email),
    approved_at: str(doc.approved_at),
    published_at: str(doc.published_at),
    results,
    last_error: str(doc.last_error),
  };
}

/** Fields a client may write on social_posts (mirrored in firestore.rules).
 *  Status/outcome fields beyond draft/pending_approval are server-only. */
export const CLIENT_POST_FIELDS = [
  "text",
  "title",
  "link",
  "media",
  "platforms",
  "status",
  "scheduled_at",
  "consent",
  "created_by_uid",
  "created_by_email",
  "created_at",
  "updated_at",
] as const;

// ---------- state machine ----------

/**
 * draft -> pending_approval -> approved -> scheduled/queued -> publishing
 *   -> published | partial | failed
 * Admins may move their own draft straight to approved/scheduled/queued;
 * the route layer enforces who may request each transition, this map only
 * enforces which transitions exist. Rejection returns a post to draft.
 * partial/failed may re-queue (retry only re-attempts unfinished platforms).
 */
export const POST_TRANSITIONS: Record<PostStatus, PostStatus[]> = {
  draft: ["pending_approval", "approved", "scheduled", "queued", "publishing"],
  pending_approval: ["approved", "draft"],
  approved: ["scheduled", "queued", "draft", "publishing"],
  scheduled: ["queued", "publishing", "draft"],
  queued: ["publishing", "failed"],
  publishing: ["published", "partial", "failed"],
  published: [],
  partial: ["queued", "draft", "publishing", "published"],
  failed: ["queued", "draft", "publishing"],
};

export function canTransition(from: PostStatus, to: PostStatus): boolean {
  return POST_TRANSITIONS[from]?.includes(to) ?? false;
}

/** Aggregate per-platform results into the post status. A `published`
 *  result only counts with a non-empty external post id — a provider that
 *  "succeeded" without one is unknown, not published. WhatsApp keeps the
 *  post `partial` until a human confirms the manual share
 *  (`manual_completed`). */
export function resultComplete(r: PlatformResult | undefined): boolean {
  return Boolean(
    r &&
      ((r.status === "published" && r.external_post_id?.trim()) ||
        r.status === "manual_completed")
  );
}

export function statusForResults(
  results: Partial<Record<PlatformId, PlatformResult>>,
  platforms: PlatformId[]
): Extract<PostStatus, "published" | "partial" | "failed"> {
  let ok = 0;
  let bad = 0;
  for (const id of platforms) {
    if (resultComplete(results[id])) ok += 1;
    else bad += 1; // failed / not_configured / not_connected / manual / missing / no id
  }
  if (ok > 0 && bad === 0) return "published";
  if (ok > 0) return "partial";
  return "failed";
}

/** A post stuck in `publishing` longer than this is assumed interrupted
 *  (server died mid-publish) and may be reclaimed by retry/cron. */
export const PUBLISHING_STALE_MS = 15 * 60 * 1000;

export function isStalePublishing(
  post: { status: PostStatus; updated_at?: string },
  now: Date = new Date()
): boolean {
  if (post.status !== "publishing") return false;
  const t = Date.parse(post.updated_at ?? "");
  return !Number.isFinite(t) || now.getTime() - t > PUBLISHING_STALE_MS;
}

export type PublishMode = "admin" | "cron";

/** Whether a publish/retry may claim this post right now.
 *  Admin publish_now/retry may start from draft/approved/etc. Cron dispatch
 *  is stricter: at claim time the post must STILL be scheduled and due (it
 *  may have been unscheduled or edited back to draft after selection), or
 *  a stale `publishing` post being recovered. */
export function publishClaimDecision(
  post: { status: PostStatus; updated_at?: string; scheduled_at?: string | null },
  now: Date = new Date(),
  mode: PublishMode = "admin"
): { ok: boolean; error?: string } {
  if (mode === "cron") {
    if (post.status === "publishing" && isStalePublishing(post, now))
      return { ok: true };
    const dueAt =
      typeof post.scheduled_at === "string" ? Date.parse(post.scheduled_at) : NaN;
    if (post.status === "scheduled" && Number.isFinite(dueAt) && dueAt <= now.getTime())
      return { ok: true };
    return {
      ok: false,
      error:
        "This post is no longer scheduled and due (it may have been unscheduled or edited after selection), so cron will not publish it.",
    };
  }
  switch (post.status) {
    case "draft":
    case "approved":
    case "scheduled":
    case "queued":
    case "partial":
    case "failed":
      return { ok: true };
    case "publishing":
      return isStalePublishing(post, now)
        ? { ok: true }
        : {
            ok: false,
            error:
              "This post is already being published. Wait for it to finish; if it stays stuck for over 15 minutes it can be retried.",
          };
    case "pending_approval":
      return { ok: false, error: "Approve the post before publishing it." };
    case "published":
      return { ok: false, error: "This post is already published." };
  }
}

/** Explicit Meta account selection: never silently take the first Page /
 *  Instagram account. With several candidates the admin must pin one via
 *  env; a pinned id that is not among the candidates is an error listing
 *  what was actually returned. */
export function selectMetaAccount<T extends { id: string; name?: string }>(
  candidates: T[],
  wantedId: string | undefined,
  envName: string,
  kindLabel: string
): T {
  const describe = candidates
    .map((c) => `${c.name ?? kindLabel} (${c.id})`)
    .join(", ");
  if (wantedId) {
    const found = candidates.find((c) => c.id === wantedId);
    if (!found)
      throw new Error(
        `${envName} is set to ${wantedId}, but that ${kindLabel} was not returned for this account. Available: ${describe || "none"}. Fix ${envName} or connect with an account that manages it.`
      );
    return found;
  }
  if (candidates.length === 1) return candidates[0];
  throw new Error(
    `This account manages ${candidates.length} ${kindLabel}s (${describe}). Set ${envName} to the school one and reconnect — refusing to guess.`
  );
}

// ---------- scheduling ----------

export const MAX_SCHEDULE_AHEAD_MS = 90 * 24 * 60 * 60 * 1000;

export function validateScheduleTime(
  scheduledAt: string | null | undefined,
  now: Date = new Date()
): { ok: boolean; error?: string } {
  if (!scheduledAt) return { ok: false, error: "Choose a date and time to schedule." };
  const t = Date.parse(scheduledAt);
  if (!Number.isFinite(t)) return { ok: false, error: "Scheduled time is not a valid date." };
  if (t <= now.getTime()) return { ok: false, error: "Scheduled time must be in the future." };
  if (t - now.getTime() > MAX_SCHEDULE_AHEAD_MS)
    return { ok: false, error: "Posts can be scheduled at most 90 days ahead." };
  return { ok: true };
}

/** Scheduled posts whose time has come, oldest first. */
export function duePosts<T extends { status: PostStatus; scheduled_at?: string | null }>(
  posts: T[],
  now: Date = new Date(),
  limit = 10
): T[] {
  const nowMs = now.getTime();
  return posts
    .filter(
      (p) =>
        p.status === "scheduled" &&
        typeof p.scheduled_at === "string" &&
        Number.isFinite(Date.parse(p.scheduled_at)) &&
        Date.parse(p.scheduled_at) <= nowMs
    )
    .sort((a, b) => Date.parse(a.scheduled_at!) - Date.parse(b.scheduled_at!))
    .slice(0, Math.max(0, limit));
}

// ---------- caption validation ----------

export type CaptionInput = {
  text: string;
  title?: string;
  link?: string;
  media?: SocialMedia[];
};

export type CaptionValidation = {
  platform: PlatformId;
  ok: boolean;
  errors: string[];
  warnings: string[];
  charCount: number;
  charLimit: number;
  remaining: number;
  hashtagCount: number;
};

const URL_RE = /https?:\/\/[^\s]+/gi;
const HASHTAG_RE = /(^|\s)#[\p{L}\p{N}_]+/gu;

export function countHashtags(text: string): number {
  return (text.match(HASHTAG_RE) ?? []).length;
}

/** X weighted length: every URL counts as 23 characters (t.co wrapping).
 *  Wide (CJK/emoji) code points count double — approximated by range. */
export function xWeightedLength(text: string): number {
  const withoutUrls = text.replace(URL_RE, "");
  const urlCount = (text.match(URL_RE) ?? []).length;
  let len = urlCount * 23;
  for (const ch of withoutUrls) {
    const cp = ch.codePointAt(0) ?? 0;
    const wide =
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe30 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      cp >= 0x1f300;
    len += wide ? 2 : 1;
  }
  return len;
}

export function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/** Caption as it will be sent: platforms without a native link attachment
 *  get the link appended (with a warning that it may not be clickable). */
export function captionForPlatform(platform: PlatformId, input: CaptionInput): string {
  const text = input.text.trim();
  const link = input.link?.trim();
  if (!link) return text;
  if (PLATFORMS[platform].capabilities.publishLink) return text;
  if (text.includes(link)) return text;
  return text ? `${text}\n${link}` : link;
}

export function validateCaption(platform: PlatformId, input: CaptionInput): CaptionValidation {
  const info = PLATFORMS[platform];
  const errors: string[] = [];
  const warnings: string[] = [];
  const media = input.media ?? [];
  const caption = captionForPlatform(platform, input);
  const charCount = platform === "x" ? xWeightedLength(caption) : [...caption].length;
  const hashtagCount = countHashtags(caption);

  if (!input.text.trim() && media.length === 0 && !input.link?.trim())
    errors.push("Write something or attach media first.");
  if (charCount > info.charLimit)
    errors.push(
      `${info.label} allows ${info.charLimit} characters; this is ${charCount}. Shorten it or deselect ${info.label}.`
    );
  if (info.hashtagLimit !== undefined && hashtagCount > info.hashtagLimit)
    errors.push(
      `${info.label} allows at most ${info.hashtagLimit} hashtags; this has ${hashtagCount}.`
    );
  if (hashtagCount > 10 && info.hashtagLimit === undefined)
    warnings.push(`${hashtagCount} hashtags is a lot for ${info.label}; 3–5 usually reads better.`);

  if (info.mediaRequired && media.length === 0 && info.capabilities.scheduleViaQueue)
    errors.push(`${info.label} requires a photo or video — text-only posts are not possible.`);
  for (const m of media) {
    if (!isHttpUrl(m.url)) errors.push("Media URL must be a public http(s) URL.");
    else if (m.type === "image" && !info.capabilities.publishImage && platform !== "whatsapp")
      errors.push(`${info.label} cannot publish images through this module.`);
    else if (m.type === "video" && !info.capabilities.publishVideo && platform !== "whatsapp")
      errors.push(`${info.label} cannot publish video through this module.`);
  }
  if (platform === "youtube" && media.some((m) => m.type === "image"))
    errors.push("YouTube uploads are video only.");
  if (platform === "youtube") {
    const title = (input.title?.trim() || input.text.trim().split("\n")[0] || "").trim();
    if (!title) errors.push("YouTube needs a video title.");
    if ([...title].length > 100)
      warnings.push("YouTube titles are capped at 100 characters; it will be truncated.");
  }
  if (input.link?.trim() && !isHttpUrl(input.link.trim()))
    errors.push("Link must be a valid http(s) URL.");
  if (input.link?.trim() && info.linksNotClickable)
    warnings.push(`Links are not clickable in ${info.label} captions; put the link in the bio/profile too.`);
  if (platform === "whatsapp")
    warnings.push("WhatsApp cannot be posted automatically — this will be copy/share only.");

  return {
    platform,
    ok: errors.length === 0,
    errors,
    warnings,
    charCount,
    charLimit: info.charLimit,
    remaining: info.charLimit - charCount,
    hashtagCount,
  };
}

export function validatePost(
  input: CaptionInput & { platforms: PlatformId[] }
): CaptionValidation[] {
  return input.platforms.map((p) => validateCaption(p, input));
}

// ---------- guardian-consent gate ----------

export type ConsentGate = { required: boolean; ok: boolean; blockers: string[] };

/**
 * Required whenever media is attached: the author must confirm either that
 * no identifiable students are shown, or that guardian consent is on file
 * for every identifiable student — plus the no-sensitive-info check.
 * Text-only posts still require the sensitive-info + caption checks before
 * publishing (not for saving a draft; the route layer decides when to ask).
 */
export function consentGate(input: {
  media?: SocialMedia[];
  consent?: ConsentChecklist;
}): ConsentGate {
  const consent = input.consent ?? {};
  const hasMedia = (input.media?.length ?? 0) > 0;
  const blockers: string[] = [];
  if (hasMedia) {
    if (consent.identifiable_students === undefined)
      blockers.push(
        "Confirm whether the attached media shows identifiable students."
      );
    else if (consent.identifiable_students && !consent.guardian_consent_confirmed)
      blockers.push(
        "Media shows identifiable students: confirm guardian consent is on file for every student shown before publishing."
      );
  }
  if (!consent.no_sensitive_info)
    blockers.push(
      "Confirm the post contains no sensitive information (marks, health, discipline or private contact details)."
    );
  if (!consent.caption_approved)
    blockers.push("Confirm names and details in the caption are approved for public posting.");
  return { required: hasMedia, ok: blockers.length === 0, blockers };
}

// ---------- templates ----------

export type SocialTemplate = {
  id: string;
  label: string;
  category: "admission" | "results" | "events" | "holidays" | "notice";
  title: string;
  text: string;
  placeholders: string[];
};

export const SOCIAL_TEMPLATES: SocialTemplate[] = [
  {
    id: "admission-open",
    label: "Admissions open",
    category: "admission",
    title: "Admissions Open",
    text: "Admissions are now open at {{school_name}} for {{academic_year}}! 🎓\n\nClasses: {{classes}}\nLast date to apply: {{deadline}}\n\nVisit the school office or contact us at {{phone}} to enrol. Seats are limited.",
    placeholders: ["school_name", "academic_year", "classes", "deadline", "phone"],
  },
  {
    id: "results-published",
    label: "Results published",
    category: "results",
    title: "Results Published",
    text: "The {{exam_term}} results have been published. 📚\n\nParents can view report cards in the school portal, or collect them from the school office from {{date}}.\n\nCongratulations to all our students for their hard work!",
    placeholders: ["exam_term", "date"],
  },
  {
    id: "event-invite",
    label: "Event invitation",
    category: "events",
    title: "You're Invited",
    text: "You are warmly invited to {{event_name}} at {{school_name}}! 🎉\n\n📅 {{date}}\n🕐 {{time}}\n📍 {{venue}}\n\nWe look forward to seeing our students, parents and well-wishers there.",
    placeholders: ["event_name", "school_name", "date", "time", "venue"],
  },
  {
    id: "holiday-notice",
    label: "Holiday notice",
    category: "holidays",
    title: "Holiday Notice",
    text: "Please note: {{school_name}} will remain closed on {{date}} on the occasion of {{occasion}}.\n\nClasses resume on {{resume_date}}. We wish everyone a happy {{occasion}}!",
    placeholders: ["school_name", "date", "occasion", "resume_date"],
  },
  {
    id: "general-notice",
    label: "General notice",
    category: "notice",
    title: "Notice",
    text: "Notice: {{message}}\n\nFor questions, please contact the school office at {{phone}}.",
    placeholders: ["message", "phone"],
  },
  {
    id: "achievement",
    label: "Student achievement",
    category: "events",
    title: "Congratulations!",
    text: "Congratulations to {{student_or_team}} on {{achievement}}! 🏆\n\nWe are proud of you. Keep shining!",
    placeholders: ["student_or_team", "achievement"],
  },
];

/** Replace {{placeholder}} tokens; returns the text plus any placeholders
 *  left unfilled so the UI can prompt instead of posting raw tokens. */
export function renderTemplate(
  template: SocialTemplate,
  values: Record<string, string>
): { title: string; text: string; missing: string[] } {
  const missing: string[] = [];
  const fill = (s: string) =>
    s.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_m, key: string) => {
      const v = values[key]?.trim();
      if (!v) {
        if (!missing.includes(key)) missing.push(key);
        return `{{${key}}}`;
      }
      return v;
    });
  return { title: fill(template.title), text: fill(template.text), missing };
}

// ---------- analytics shape ----------

export type AnalyticsStatus =
  | "ok"
  | "not_configured"
  | "not_connected"
  | "token_expired"
  | "unsupported"
  | "error";

export type SocialAnalytics = {
  platform: PlatformId;
  status: AnalyticsStatus;
  /** Present only when the platform actually returned numbers. */
  metrics?: {
    followers?: number;
    impressions?: number;
    reach?: number;
    engagements?: number;
    views?: number;
    posts?: number;
  };
  fetched_at?: string;
  error?: string;
};

export function emptyAnalytics(
  platform: PlatformId,
  status: Exclude<AnalyticsStatus, "ok">,
  error?: string
): SocialAnalytics {
  return { platform, status, error };
}

/** WhatsApp manual share link (opens WhatsApp with the text prefilled;
 *  the human still chooses the Channel/group and presses send). */
export function whatsappShareUrl(text: string, link?: string): string {
  const body = link && !text.includes(link) ? `${text}\n${link}` : text;
  return `https://wa.me/?text=${encodeURIComponent(body)}`;
}
