"use client";

/**
 * Client side of the social module: draft persistence in social_posts
 * (Firestore rules-scoped: admin all, teacher own drafts), calls to the
 * /api/social/* routes for everything privileged, and Cloudinary media
 * upload via the existing signed-upload pattern. Provider tokens never
 * reach this code.
 */
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import type {
  ConsentChecklist,
  PlatformId,
  PostStatus,
  SocialMedia,
  SocialPost,
} from "@/lib/social";
import type { AccountStatus } from "@/lib/server/social-service";
import type { SocialAnalytics } from "@/lib/social";

export type { AccountStatus, SocialAnalytics };

export type AccountsResponse = {
  module: { serverConfigured: boolean; encryptionConfigured: boolean };
  accounts: AccountStatus[];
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

async function jsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data;
}

export async function fetchAccounts(): Promise<AccountsResponse> {
  return jsonOrThrow(await authedFetch("/api/social/accounts"));
}

export async function startConnect(platform: PlatformId): Promise<string> {
  const data = await jsonOrThrow<{ authorizeUrl: string }>(
    await authedFetch(`/api/social/connect/${platform}`, { method: "POST", body: "{}" })
  );
  return data.authorizeUrl;
}

export async function disconnectAccount(
  platform: PlatformId
): Promise<{ revoked: boolean; note: string }> {
  return jsonOrThrow(
    await authedFetch("/api/social/accounts", {
      method: "POST",
      body: JSON.stringify({ action: "disconnect", platform }),
    })
  );
}

export async function fetchAnalytics(): Promise<SocialAnalytics[]> {
  const data = await jsonOrThrow<{ analytics: SocialAnalytics[] }>(
    await authedFetch("/api/social/analytics")
  );
  return data.analytics;
}

export type PostAction =
  | "submit_for_approval"
  | "approve"
  | "reject"
  | "schedule"
  | "unschedule"
  | "publish_now"
  | "retry"
  | "manual_complete";

export async function postAction(
  postId: string,
  action: PostAction,
  scheduledAt?: string
): Promise<SocialPost> {
  const data = await jsonOrThrow<{ post: SocialPost }>(
    await authedFetch("/api/social/publish", {
      method: "POST",
      body: JSON.stringify({ post_id: postId, action, scheduled_at: scheduledAt }),
    })
  );
  return data.post;
}

// ---------- drafts in Firestore (client-writable fields only) ----------

export type DraftInput = {
  text: string;
  title?: string;
  link?: string;
  media: SocialMedia[];
  platforms: PlatformId[];
  consent: ConsentChecklist;
};

function draftFields(input: DraftInput, status: PostStatus) {
  const user = auth?.currentUser;
  if (!user) throw new Error("Sign in required.");
  const now = new Date().toISOString();
  return {
    text: input.text,
    title: input.title?.trim() || null,
    link: input.link?.trim() || null,
    media: input.media,
    platforms: input.platforms,
    status,
    scheduled_at: null,
    consent: input.consent,
    created_by_uid: user.uid,
    created_by_email: (user.email ?? "").toLowerCase(),
    updated_at: now,
  };
}

/** Create or update a draft. Editing always returns the post to draft;
 *  approval/scheduling/publishing happen only via /api/social/publish. */
export async function saveDraft(
  input: DraftInput,
  existingId?: string
): Promise<string> {
  if (!db) throw new Error("Firebase is not configured.");
  const fields = draftFields(input, "draft");
  if (existingId) {
    // created_by_* / created_at are immutable in the rules; don't rewrite.
    const { created_by_uid, created_by_email, ...rest } = fields;
    void created_by_uid;
    void created_by_email;
    // Editing returns the post to draft; clear stale approval/outcome
    // fields so an old approval never covers new content (rules allow
    // clearing server fields, never setting them).
    await updateDoc(doc(db, "social_posts", existingId), {
      ...rest,
      approved_by_uid: null,
      approved_by_email: null,
      approved_at: null,
      published_at: null,
      results: null,
      last_error: null,
    });
    return existingId;
  }
  const ref = await addDoc(collection(db, "social_posts"), {
    ...fields,
    created_at: fields.updated_at,
  });
  return ref.id;
}

export async function deleteDraft(id: string): Promise<void> {
  if (!db) throw new Error("Firebase is not configured.");
  await deleteDoc(doc(db, "social_posts", id));
}

/** Admins see every post; teachers only their own (matches firestore.rules —
 *  an unconstrained teacher query would be rejected wholesale). */
export async function listPosts(isAdmin: boolean): Promise<SocialPost[]> {
  const user = auth?.currentUser;
  if (!db || !user) return [];
  // Teacher query has no orderBy: equality + orderBy on another field would
  // need a composite index; sort client-side instead.
  const q = isAdmin
    ? query(collection(db, "social_posts"), orderBy("created_at", "desc"), limit(100))
    : query(
        collection(db, "social_posts"),
        where("created_by_uid", "==", user.uid),
        limit(100)
      );
  const snap = await getDocs(q);
  const posts = snap.docs.map((d) => {
    const data = d.data() as Partial<SocialPost>;
    return {
      id: d.id,
      text: data.text ?? "",
      title: data.title ?? undefined,
      link: data.link ?? undefined,
      media: data.media ?? [],
      platforms: data.platforms ?? [],
      status: data.status ?? "draft",
      scheduled_at: data.scheduled_at ?? null,
      consent: data.consent ?? {},
      created_by_uid: data.created_by_uid ?? "",
      created_by_email: data.created_by_email ?? "",
      created_at: data.created_at ?? "",
      updated_at: data.updated_at ?? "",
      approved_by_email: data.approved_by_email,
      published_at: data.published_at,
      results: data.results,
      last_error: data.last_error,
    } satisfies SocialPost;
  });
  return posts.sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
}

// ---------- media upload (existing Cloudinary signed pattern) ----------

/** Upload an image/video to Cloudinary folder "school" and return its
 *  public URL. Platforms fetch this URL (Meta/TikTok) or the server
 *  downloads it for upload (YouTube/X/LinkedIn), so it must stay public. */
export async function uploadSocialMedia(
  file: File
): Promise<{ type: "image" | "video"; url: string }> {
  const user = auth?.currentUser;
  if (!user) throw new Error("Sign in required to upload.");
  const type = file.type.startsWith("video/") ? "video" : "image";
  const idToken = await user.getIdToken();
  const res = await fetch("/api/cloudinary/sign", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ folder: "school" }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || "Upload signing failed. Is Cloudinary configured?");
  }
  const { cloudName, apiKey, timestamp, signature, public_id } = await res.json();
  const form = new FormData();
  form.append("file", file);
  form.append("api_key", apiKey);
  form.append("timestamp", String(timestamp));
  form.append("signature", signature);
  form.append("public_id", public_id);
  form.append("folder", "school");
  const up = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/${type}/upload`,
    { method: "POST", body: form }
  );
  if (!up.ok) throw new Error("Cloudinary upload failed.");
  const data = await up.json();
  return { type, url: data.secure_url as string };
}
