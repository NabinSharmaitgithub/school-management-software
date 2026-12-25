import { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonCapped, requireCaller } from "@/lib/server/notification-route";
import { parseEvent, processNotificationEvent } from "@/lib/server/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/notifications/test — send a test push/SMS to yourself only. */
export async function POST(req: NextRequest) {
  const auth = await requireCaller(req, "notify-test", 10);
  if ("response" in auth) return auth.response;
  if (auth.caller.role !== "Admin" && auth.caller.role !== "Teacher") {
    return jsonError("Staff only.", 403);
  }
  const body = ((await readJsonCapped(req, 4096)) ?? {}) as { sms?: unknown; phone?: unknown };
  const event = parseEvent({
    kind: "test",
    channels: { push: true, sms: body?.sms === true },
    phone: typeof body?.phone === "string" && body.phone.trim() ? body.phone : undefined,
  });
  if (!event || event.kind !== "test") return jsonError("Enter a valid Nepal mobile number.", 400);
  if (event.phone && auth.caller.role !== "Admin") {
    return jsonError("Only admins can send a test SMS to an entered number.", 403);
  }
  const result = await processNotificationEvent(event, auth.caller);
  return jsonOk(result);
}
