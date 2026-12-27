import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireCaller } from "@/lib/server/notification-route";
import { createBackup } from "@/lib/server/backup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/backup — download a full school-data backup (Admin only).
 * The file contains sensitive student/staff records; it is served
 * no-store and the download is audit-logged server-side.
 */
export async function GET(req: NextRequest) {
  const auth = await requireCaller(req, "backup-download", 5);
  if ("response" in auth) return auth.response;
  if (auth.caller.role !== "Admin") return jsonError("Admins only.", 403);
  try {
    const backup = await createBackup(auth.caller);
    const date = backup.exportedAt.slice(0, 10);
    return new NextResponse(JSON.stringify(backup), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="academix-backup-${date}.json"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return jsonError("Backup failed. Check server configuration and try again.", 500);
  }
}
