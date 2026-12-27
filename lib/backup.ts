/**
 * Academix backup file format + validation (pure, shared client/server).
 *
 * A backup is versioned JSON holding raw Firestore REST `fields` per
 * document, so timestamps, integers vs doubles, nested maps/arrays and
 * document IDs round-trip exactly. Login accounts/passwords, API secrets
 * and ephemeral token collections are never included (see EXCLUDED).
 */

export const BACKUP_SCHEMA_VERSION = 1;
export const BACKUP_APP = "academix";
/** Compressed upload cap enforced by the restore route. */
export const MAX_BACKUP_UPLOAD_BYTES = 20 * 1024 * 1024;
/** Decompressed JSON cap (zip-bomb guard). */
export const MAX_BACKUP_JSON_BYTES = 100 * 1024 * 1024;
export const MAX_BACKUP_DOCS = 200_000;

/** Every collection a backup contains. Keep in sync with firestore.rules. */
export const BACKUP_COLLECTIONS = [
  "users", "classes", "subjects", "exams", "exam_sessions", "timetable",
  "books", "routes", "fee_structures", "late_fees", "students", "marks",
  "attendance", "payments", "fee_invoices", "discounts", "hostel_fees",
  "route_assignments", "staff", "staff_payroll", "staff_attendance",
  "leave_requests", "assignments", "loans", "rooms", "vehicles",
  "announcements", "broadcasts", "threads", "notifications",
  "notification_preferences", "counters", "settings",
  "fee_audit_logs", "attendance_corrections", "mark_revisions",
  "promotion_history", "audit_logs", "data_requests",
  "iemis_profile", "iemis_infrastructure", "iemis_committees",
  "iemis_submissions", "social_posts",
] as const;
export type BackupCollection = (typeof BACKUP_COLLECTIONS)[number];

/**
 * Never backed up: social OAuth tokens/state, push device tokens and
 * transient notification queues. Restoring stale tokens/queues would be
 * a security and correctness hazard, not a recovery.
 */
export const BACKUP_EXCLUDED_COLLECTIONS = [
  "social_accounts", "social_oauth_states", "social_audit_logs",
  "device_tokens", "notification_outbox", "notification_deliveries",
] as const;

/**
 * Append-only history: restore upserts these by ID and never deletes
 * current rows, so a restore cannot erase the audit trail (including
 * the record of the restore itself).
 */
export const APPEND_ONLY_COLLECTIONS: ReadonlySet<string> = new Set([
  "audit_logs", "fee_audit_logs", "attendance_corrections",
  "mark_revisions", "promotion_history",
]);

export type BackupDoc = { id: string; fields: Record<string, unknown> };

export type BackupFile = {
  app: typeof BACKUP_APP;
  schemaVersion: number;
  exportedAt: string;
  schoolName: string;
  exportedBy: string;
  counts: Record<string, number>;
  totalDocs: number;
  collections: Partial<Record<BackupCollection, BackupDoc[]>>;
};

const COLLECTION_SET: ReadonlySet<string> = new Set(BACKUP_COLLECTIONS);
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const VALUE_KEYS = new Set([
  "nullValue", "booleanValue", "integerValue", "doubleValue",
  "timestampValue", "stringValue", "bytesValue", "geoPointValue",
  "arrayValue", "mapValue",
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function validDocId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id.length >= 1 &&
    id.length <= 500 &&
    !id.includes("/") &&
    id !== "." &&
    id !== ".." &&
    !/^__.*__$/.test(id) &&
    !FORBIDDEN_KEYS.has(id)
  );
}

function validFieldName(name: string): boolean {
  return (
    name.length >= 1 &&
    name.length <= 500 &&
    !FORBIDDEN_KEYS.has(name) &&
    // Firestore field names may not match __.*__ (reserved).
    !/^__.*__$/.test(name)
  );
}

/** Validate one Firestore REST Value recursively. Depth-capped. */
export function validFsValue(v: unknown, depth = 0): boolean {
  if (depth > 20 || !isPlainObject(v)) return false;
  const keys = Object.keys(v);
  if (keys.length !== 1 || !VALUE_KEYS.has(keys[0])) return false;
  const key = keys[0];
  const val = v[key];
  switch (key) {
    case "nullValue": return val === null;
    case "booleanValue": return typeof val === "boolean";
    case "integerValue":
      return typeof val === "string" && /^-?\d{1,19}$/.test(val);
    case "doubleValue":
      return typeof val === "number" && Number.isFinite(val);
    case "timestampValue":
      return typeof val === "string" && !Number.isNaN(Date.parse(val));
    case "stringValue":
      return typeof val === "string" && val.length <= 1_000_000;
    case "bytesValue":
      return typeof val === "string" && val.length <= 1_400_000 &&
        /^[A-Za-z0-9+/]*={0,2}$/.test(val);
    case "geoPointValue": {
      if (!isPlainObject(val)) return false;
      const lat = val.latitude ?? 0;
      const lng = val.longitude ?? 0;
      return typeof lat === "number" && typeof lng === "number" &&
        Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    }
    case "arrayValue": {
      if (!isPlainObject(val)) return false;
      const values = val.values ?? [];
      return Array.isArray(values) && values.length <= 10_000 &&
        values.every((x) => validFsValue(x, depth + 1));
    }
    case "mapValue": {
      if (!isPlainObject(val)) return false;
      const fields = val.fields ?? {};
      return validFields(fields, depth + 1);
    }
    default: return false;
  }
}

export function validFields(fields: unknown, depth = 0): boolean {
  if (!isPlainObject(fields)) return false;
  const entries = Object.entries(fields);
  if (entries.length > 500) return false;
  return entries.every(
    ([k, v]) => validFieldName(k) && validFsValue(v, depth)
  );
}

export type BackupValidation =
  | { ok: true; backup: BackupFile }
  | { ok: false; error: string };

/** Strict structural validation of an uploaded backup. */
export function validateBackup(input: unknown): BackupValidation {
  if (!isPlainObject(input)) return { ok: false, error: "Backup file is not a JSON object." };
  if (input.app !== BACKUP_APP) return { ok: false, error: "This is not an Academix backup file." };
  if (input.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported backup version (${String(input.schemaVersion)}). This app reads version ${BACKUP_SCHEMA_VERSION}.`,
    };
  }
  if (typeof input.exportedAt !== "string" || Number.isNaN(Date.parse(input.exportedAt))) {
    return { ok: false, error: "Backup has no valid export date." };
  }
  if (!isPlainObject(input.collections)) {
    return { ok: false, error: "Backup has no collections." };
  }
  let total = 0;
  const collections: BackupFile["collections"] = {};
  for (const [name, docs] of Object.entries(input.collections)) {
    if (!COLLECTION_SET.has(name)) {
      return { ok: false, error: `Backup contains an unknown collection: ${name}.` };
    }
    if (!Array.isArray(docs)) {
      return { ok: false, error: `Collection ${name} is not a list.` };
    }
    const seen = new Set<string>();
    for (const doc of docs) {
      if (!isPlainObject(doc) || !validDocId(doc.id) || !validFields(doc.fields)) {
        return { ok: false, error: `Collection ${name} contains an invalid document.` };
      }
      if (seen.has(doc.id)) {
        return { ok: false, error: `Collection ${name} contains duplicate document ${doc.id}.` };
      }
      seen.add(doc.id);
    }
    total += docs.length;
    if (total > MAX_BACKUP_DOCS) {
      return { ok: false, error: "Backup contains too many documents." };
    }
    collections[name as BackupCollection] = docs as BackupDoc[];
  }
  if (Object.keys(collections).length === 0) {
    return { ok: false, error: "Backup contains no collections." };
  }
  const counts: Record<string, number> = {};
  for (const name of BACKUP_COLLECTIONS) {
    counts[name] = collections[name]?.length ?? 0;
  }
  return {
    ok: true,
    backup: {
      app: BACKUP_APP,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: input.exportedAt,
      schoolName: typeof input.schoolName === "string" ? input.schoolName.slice(0, 200) : "",
      exportedBy: typeof input.exportedBy === "string" ? input.exportedBy.slice(0, 200) : "",
      counts,
      totalDocs: total,
      collections,
    },
  };
}

export type RestorePlan = {
  /** Docs to write (upsert by ID) per collection. */
  writes: Record<string, number>;
  /** Current docs that replace-mode will delete, per collection. */
  deletes: Record<string, number>;
  totalWrites: number;
  totalDeletes: number;
  /** User docs skipped to protect the restoring admin. */
  protectedUsers: number;
};

/**
 * Plan a replace restore: every backed-up collection is replaced by the
 * backup contents, except append-only history and `users`, which are
 * upsert-only (never delete accounts' provisioned records), and the
 * restoring admin's own user docs, which are never overwritten/deleted.
 */
export function planRestore(
  backup: BackupFile,
  currentIds: Record<string, string[]>,
  protectedUserIds: ReadonlySet<string>
): RestorePlan {
  const writes: Record<string, number> = {};
  const deletes: Record<string, number> = {};
  let protectedUsers = 0;
  for (const name of BACKUP_COLLECTIONS) {
    const docs = backup.collections[name];
    if (!docs) continue; // collection absent from backup: untouched
    let writeCount = docs.length;
    if (name === "users") {
      const kept = docs.filter((d) => protectedUserIds.has(d.id)).length;
      protectedUsers = kept;
      writeCount -= kept;
    }
    writes[name] = writeCount;
    if (APPEND_ONLY_COLLECTIONS.has(name) || name === "users") {
      deletes[name] = 0;
    } else {
      const incoming = new Set(docs.map((d) => d.id));
      deletes[name] = (currentIds[name] ?? []).filter((id) => !incoming.has(id)).length;
    }
  }
  return {
    writes,
    deletes,
    totalWrites: Object.values(writes).reduce((a, b) => a + b, 0),
    totalDeletes: Object.values(deletes).reduce((a, b) => a + b, 0),
    protectedUsers,
  };
}
