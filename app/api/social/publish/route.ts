import { NextRequest } from "next/server";
import {
  SocialServiceError,
  transitionPost,
  type PostAction,
} from "@/lib/server/social-service";
import {
  jsonError,
  jsonOk,
  readJsonBody,
  requireSocialCaller,
  requireSocialDb,
} from "@/lib/server/social-route";

export const runtime = "nodejs";
export const maxDuration = 300; // video uploads / Instagram processing polls
export const dynamic = "force-dynamic";

const ACTIONS: PostAction[] = [
  "submit_for_approval",
  "approve",
  "reject",
  "schedule",
  "unschedule",
  "publish_now",
  "retry",
  "manual_complete",
];

/**
 * POST /api/social/publish { post_id, action, scheduled_at? }
 *
 * Drafts are written by the client to social_posts (rules-scoped); every
 * state change beyond draft/pending_approval happens here, server-side:
 * - Teacher (author): submit_for_approval only.
 * - Admin: approve / reject / schedule / unschedule / publish_now / retry.
 * Caption + guardian-consent validation is re-checked server-side.
 */
export async function POST(req: NextRequest) {
  const auth = await requireSocialCaller(req, "social-publish", ["Admin", "Teacher"], 20);
  if ("response" in auth) return auth.response;
  const body = await readJsonBody(req);
  if (!body) return jsonError("Invalid JSON body.", 400);
  const postId = typeof body.post_id === "string" ? body.post_id : "";
  const action = body.action as PostAction;
  if (!postId || !ACTIONS.includes(action)) {
    return jsonError(`Expected { post_id, action } with action one of: ${ACTIONS.join(", ")}.`, 400);
  }
  const scheduledAt =
    typeof body.scheduled_at === "string" ? body.scheduled_at : undefined;
  if (action === "schedule" && !scheduledAt) {
    return jsonError("Scheduling requires scheduled_at (ISO timestamp).", 400);
  }

  const dbResult = await requireSocialDb({
    needEncryption: action === "publish_now" || action === "retry",
  });
  if ("response" in dbResult) return dbResult.response;

  try {
    const post = await transitionPost(dbResult.db, postId, action, auth.actor, scheduledAt);
    return jsonOk({ post });
  } catch (e) {
    if (e instanceof SocialServiceError) return jsonError(e.message, e.status);
    return jsonError(e instanceof Error ? e.message : "Social post action failed.", 500);
  }
}
