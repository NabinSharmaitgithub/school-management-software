import { NextRequest } from "next/server";
import { jsonError, jsonOk, requireCaller } from "@/lib/server/notification-route";
import { processNotificationEvent } from "@/lib/server/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/notifications/test — send a test push/SMS to yourself only. */
export async function POST(req: NextRequest) {
  const auth = await requireCaller(req, "notify-test", 10);
  if ("response" in auth) return auth.response;
  if (auth.caller.role !== "Admin" && auth.caller.role !== "Teacher") {
    return jsonError("Staff only.", 403);
  }
  const body = (await req.json().catch(() => ({}))) as { sms?: unknown };
  const result = await processNotificationEvent(
    { kind: "test", channels: { push: true, sms: body?.sms === true } },
    auth.caller
  );
  return jsonOk(result);
}
