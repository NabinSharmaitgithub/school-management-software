import { NextRequest } from "next/server";
import {
  eventAllowedForRole,
  jsonError,
  jsonOk,
  parseEvent,
  readJsonCapped,
  requireCaller,
} from "@/lib/server/notification-route";
import {
  NotificationDispatchError,
  processNotificationEvent,
  processOutbox,
} from "@/lib/server/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/notifications/dispatch
 * Body: { event: NotificationEvent } or { outbox_id: string }
 * Auth: Bearer Firebase ID token; role checked per event kind.
 */
export async function POST(req: NextRequest) {
  const auth = await requireCaller(req, "notify-dispatch", 60);
  if ("response" in auth) return auth.response;
  const { caller } = auth;

  const body = await readJsonCapped(req, 65_536);
  if (!body) return jsonError("Invalid request body.", 400);

  try {
    if (typeof body.outbox_id === "string" && body.outbox_id.length <= 300) {
      // The outbox doc was created under Firestore rules that already
      // enforced category/role; re-check the embedded event here too.
      const result = await processOutbox(body.outbox_id, caller, { force: body.retry === true });
      return jsonOk(result);
    }
    const event = parseEvent(body.event);
    if (!event) return jsonError("Invalid notification event.", 400);
    if (!eventAllowedForRole(event, caller.role)) {
      return jsonError("You do not have permission to send this notification.", 403);
    }
    const result = await processNotificationEvent(event, caller);
    return jsonOk(result);
  } catch (err) {
    if (err instanceof NotificationDispatchError) return jsonError(err.message, err.status);
    console.error("notification dispatch failed", err);
    return jsonError("Notification dispatch failed.", 500);
  }
}
