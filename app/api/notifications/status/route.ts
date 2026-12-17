import { NextRequest } from "next/server";
import { jsonError, jsonOk, requireCaller } from "@/lib/server/notification-route";
import { notificationConfigStatus } from "@/lib/server/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/notifications/status — provider configuration, booleans only. */
export async function GET(req: NextRequest) {
  const auth = await requireCaller(req, "notify-status", 30);
  if ("response" in auth) return auth.response;
  if (auth.caller.role !== "Admin") return jsonError("Admins only.", 403);
  return jsonOk(notificationConfigStatus());
}
