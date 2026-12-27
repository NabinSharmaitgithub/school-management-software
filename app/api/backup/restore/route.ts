import { gunzipSync } from "zlib";
import { NextRequest } from "next/server";
import { jsonError, jsonOk, requireCaller } from "@/lib/server/notification-route";
import {
  MAX_BACKUP_JSON_BYTES,
  MAX_BACKUP_UPLOAD_BYTES,
  validateBackup,
} from "@/lib/backup";
import { executeRestore, previewRestore } from "@/lib/server/backup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/backup/restore — Admin only.
 * Body: gzip-compressed backup JSON (the client compresses so large
 * schools stay under platform request limits).
 * Headers: x-backup-mode: preview | restore
 *          x-backup-confirm: RESTORE   (required for restore)
 * Preview validates + returns the replace plan without writing.
 */
export async function POST(req: NextRequest) {
  const auth = await requireCaller(req, "backup-restore", 10);
  if ("response" in auth) return auth.response;
  if (auth.caller.role !== "Admin") return jsonError("Admins only.", 403);

  const mode = req.headers.get("x-backup-mode");
  if (mode !== "preview" && mode !== "restore") {
    return jsonError("Invalid restore mode.", 400);
  }
  if (mode === "restore" && req.headers.get("x-backup-confirm") !== "RESTORE") {
    return jsonError("Restore confirmation missing.", 400);
  }

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BACKUP_UPLOAD_BYTES) {
    return jsonError("Backup file is too large.", 413);
  }
  let compressed: Buffer;
  try {
    compressed = Buffer.from(await req.arrayBuffer());
  } catch {
    return jsonError("Could not read the uploaded file.", 400);
  }
  if (compressed.byteLength === 0 || compressed.byteLength > MAX_BACKUP_UPLOAD_BYTES) {
    return jsonError("Backup file is empty or too large.", 413);
  }

  let parsed: unknown;
  try {
    const json = gunzipSync(compressed, {
      maxOutputLength: MAX_BACKUP_JSON_BYTES,
    }).toString("utf8");
    parsed = JSON.parse(json);
  } catch {
    return jsonError("Backup file could not be read. Upload an Academix backup file.", 400);
  }
  const validation = validateBackup(parsed);
  if (!validation.ok) return jsonError(validation.error, 400);
  const backup = validation.backup;

  try {
    const plan = mode === "preview"
      ? await previewRestore(auth.caller, backup)
      : await executeRestore(auth.caller, backup);
    return jsonOk({
      mode,
      exportedAt: backup.exportedAt,
      schoolName: backup.schoolName,
      exportedBy: backup.exportedBy,
      counts: backup.counts,
      totalDocs: backup.totalDocs,
      plan,
    });
  } catch {
    return jsonError(
      mode === "preview"
        ? "Could not check the backup against current data."
        : "Restore failed part-way. Check the audit log and data before retrying.",
      500
    );
  }
}
