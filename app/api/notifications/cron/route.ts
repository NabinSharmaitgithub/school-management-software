import { NextRequest } from "next/server";
import { constantTimeEqual } from "@/lib/security";
import { jsonError, jsonOk } from "@/lib/server/notification-route";
import { processNotificationEvent } from "@/lib/server/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Fee due-soon / overdue reminders, for Vercel Cron (see vercel.json) or
 * any external scheduler. Requires `Authorization: Bearer $CRON_SECRET`;
 * without CRON_SECRET set the endpoint is disabled entirely.
 */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return jsonError("Cron is not configured.", 503);
  const header = req.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!presented || !constantTimeEqual(presented, secret)) {
    return jsonError("Unauthorized.", 401);
  }
  const result = await processNotificationEvent(
    { kind: "fee_reminders" },
    { uid: "cron", email: "", role: "Admin" }
  );
  return jsonOk(result);
}

export async function GET(req: NextRequest) {
  return run(req);
}
export async function POST(req: NextRequest) {
  return run(req);
}
