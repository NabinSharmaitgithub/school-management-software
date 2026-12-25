import { NextRequest } from "next/server";
import { jsonOk, requireCron } from "@/lib/server/notification-route";
import { processNotificationEvent, processStrandedOutbox } from "@/lib/server/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Fee due-soon / overdue reminders, for Vercel Cron (see vercel.json) or
 * any external scheduler. Requires `Authorization: Bearer $CRON_SECRET`;
 * without CRON_SECRET set the endpoint is disabled entirely.
 */
async function run(req: NextRequest) {
  const denied = requireCron(req);
  if (denied) return denied;
  const feeReminders = await processNotificationEvent(
    { kind: "fee_reminders" },
    { uid: "cron", email: "", role: "Admin" }
  );
  const outbox = await processStrandedOutbox();
  return jsonOk({ feeReminders, outbox });
}

export async function GET(req: NextRequest) {
  return run(req);
}
export async function POST(req: NextRequest) {
  return run(req);
}
