/**
 * Server-side backup export / restore via the Firestore REST admin
 * client (service account, bypasses rules). Callers MUST have already
 * verified an Admin provisioned record — see app/api/backup routes.
 */
import { randomUUID } from "crypto";
import {
  APPEND_ONLY_COLLECTIONS,
  BACKUP_APP,
  BACKUP_COLLECTIONS,
  BACKUP_SCHEMA_VERSION,
  planRestore,
  type BackupFile,
  type RestorePlan,
} from "@/lib/backup";
import { adminDb, type FirestoreAdmin } from "@/lib/server/notifications";
import type { VerifiedUser } from "@/lib/server/firebase-auth";

async function requireDb(): Promise<FirestoreAdmin> {
  const db = await adminDb();
  if (!db) throw new Error("Backup is not configured on the server.");
  return db;
}

function schoolNameFrom(
  settings: { id: string; fields: Record<string, unknown> }[]
): string {
  const school = settings.find((d) => d.id === "school");
  const name = (school?.fields?.name as { stringValue?: unknown } | undefined)
    ?.stringValue;
  return typeof name === "string" ? name : "";
}

export async function createBackup(caller: VerifiedUser): Promise<BackupFile> {
  const db = await requireDb();
  const collections: BackupFile["collections"] = {};
  const counts: Record<string, number> = {};
  let totalDocs = 0;
  for (const name of BACKUP_COLLECTIONS) {
    const docs = await db.listRaw(name);
    collections[name] = docs;
    counts[name] = docs.length;
    totalDocs += docs.length;
  }
  const backup: BackupFile = {
    app: BACKUP_APP,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    schoolName: schoolNameFrom(collections.settings ?? []),
    exportedBy: caller.email,
    counts,
    totalDocs,
    collections,
  };
  await writeBackupAudit(db, caller, "backup_downloaded",
    `${totalDocs} documents across ${BACKUP_COLLECTIONS.length} collections`);
  return backup;
}

async function writeBackupAudit(
  db: FirestoreAdmin,
  caller: VerifiedUser,
  action: string,
  detail: string
) {
  // Best-effort, matching writeAuditLog: never block the action itself.
  try {
    await db.commitWrites([{
      update: {
        name: db.docName("audit_logs", randomUUID()),
        fields: {
          action: { stringValue: action },
          target: { stringValue: "backup" },
          detail: { stringValue: detail.slice(0, 1000) },
          actor: { stringValue: caller.email },
          created_at: { stringValue: new Date().toISOString() },
        },
      },
    }]);
  } catch { /* audit is best-effort */ }
}

function protectedIds(caller: VerifiedUser): Set<string> {
  const ids = new Set([caller.uid]);
  if (caller.email) {
    ids.add(caller.email);
    ids.add(caller.email.toLowerCase());
  }
  return ids;
}

async function currentIds(
  db: FirestoreAdmin,
  backup: BackupFile
): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const name of BACKUP_COLLECTIONS) {
    if (!backup.collections[name]) continue;
    if (APPEND_ONLY_COLLECTIONS.has(name) || name === "users") continue;
    out[name] = (await db.listRaw(name)).map((d) => d.id);
  }
  return out;
}

export async function previewRestore(
  caller: VerifiedUser,
  backup: BackupFile
): Promise<RestorePlan> {
  const db = await requireDb();
  return planRestore(backup, await currentIds(db, backup), protectedIds(caller));
}

export async function executeRestore(
  caller: VerifiedUser,
  backup: BackupFile
): Promise<RestorePlan> {
  const db = await requireDb();
  const protect = protectedIds(caller);
  const existing = await currentIds(db, backup);
  const plan = planRestore(backup, existing, protect);

  type Write =
    | { update: { name: string; fields: Record<string, unknown> } }
    | { delete: string };
  const writes: Write[] = [];
  for (const name of BACKUP_COLLECTIONS) {
    const docs = backup.collections[name];
    if (!docs) continue;
    for (const doc of docs) {
      if (name === "users" && protect.has(doc.id)) continue;
      writes.push({
        update: { name: db.docName(name, doc.id), fields: doc.fields },
      });
    }
    if (!APPEND_ONLY_COLLECTIONS.has(name) && name !== "users") {
      const incoming = new Set(docs.map((d) => d.id));
      for (const id of existing[name] ?? []) {
        if (!incoming.has(id)) writes.push({ delete: db.docName(name, id) });
      }
    }
  }
  // Firestore :commit accepts up to 500 writes; chunk at 400.
  for (let i = 0; i < writes.length; i += 400) {
    await db.commitWrites(writes.slice(i, i + 400));
  }
  await writeBackupAudit(db, caller, "backup_restored",
    `Backup from ${backup.exportedAt}: ${plan.totalWrites} written, ` +
    `${plan.totalDeletes} deleted, ${plan.protectedUsers} admin record(s) protected`);
  return plan;
}
