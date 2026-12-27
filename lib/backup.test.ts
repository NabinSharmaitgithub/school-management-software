import { describe, expect, it } from "vitest";
import {
  BACKUP_COLLECTIONS,
  BACKUP_EXCLUDED_COLLECTIONS,
  planRestore,
  validateBackup,
  validFsValue,
  type BackupFile,
} from "./backup";

function makeBackup(collections: BackupFile["collections"]): BackupFile {
  const counts: Record<string, number> = {};
  let totalDocs = 0;
  for (const name of BACKUP_COLLECTIONS) {
    counts[name] = collections[name]?.length ?? 0;
    totalDocs += counts[name];
  }
  return {
    app: "academix",
    schemaVersion: 1,
    exportedAt: "2026-12-28T00:00:00.000Z",
    schoolName: "Test School",
    exportedBy: "admin@example.com",
    counts,
    totalDocs,
    collections,
  };
}

const student = {
  id: "s1",
  fields: {
    name: { stringValue: "Asha" },
    roll: { integerValue: "7" },
    gpa: { doubleValue: 3.5 },
    created_at: { timestampValue: "2026-01-01T00:00:00.000Z" },
    guardian: { mapValue: { fields: { phone: { stringValue: "98" } } } },
    tags: { arrayValue: { values: [{ stringValue: "a" }] } },
    archived: { booleanValue: false },
    note: { nullValue: null },
  },
};

describe("validateBackup", () => {
  it("round-trips a valid backup through JSON", () => {
    const backup = makeBackup({ students: [student] });
    const parsed = JSON.parse(JSON.stringify(backup));
    const result = validateBackup(parsed);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.backup.collections.students).toEqual([student]);
      expect(result.backup.totalDocs).toBe(1);
      expect(result.backup.counts.students).toBe(1);
    }
  });

  it("rejects wrong app and wrong schema version", () => {
    expect(validateBackup({ ...makeBackup({}), app: "other" }).ok).toBe(false);
    expect(validateBackup({ ...makeBackup({}), schemaVersion: 99 }).ok).toBe(false);
    expect(validateBackup(null).ok).toBe(false);
    expect(validateBackup("nope").ok).toBe(false);
  });

  it("rejects unknown and excluded collections", () => {
    for (const name of ["evil", ...BACKUP_EXCLUDED_COLLECTIONS]) {
      const backup = makeBackup({});
      (backup.collections as Record<string, unknown>)[name] = [];
      expect(validateBackup(backup).ok).toBe(false);
    }
  });

  it("rejects malformed docs, duplicate ids and bad ids", () => {
    expect(validateBackup(makeBackup({
      students: [{ id: "s1", fields: { name: { stringValue: 5 } } }],
    })).ok).toBe(false);
    expect(validateBackup(makeBackup({ students: [student, student] })).ok).toBe(false);
    expect(validateBackup(makeBackup({
      students: [{ id: "../etc", fields: {} }],
    })).ok).toBe(false);
    expect(validateBackup(makeBackup({
      students: [{ id: "__reserved__", fields: {} }],
    })).ok).toBe(false);
  });

  it("rejects prototype-pollution and reserved field names", () => {
    const fields = JSON.parse('{"__proto__":{"stringValue":"x"}}');
    expect(validateBackup(makeBackup({
      students: [{ id: "s1", fields }],
    })).ok).toBe(false);
    expect(validateBackup(makeBackup({
      students: [{ id: "s1", fields: { constructor: { stringValue: "x" } } }],
    })).ok).toBe(false);
  });

  it("rejects reference values and multi-key values", () => {
    expect(validFsValue({ referenceValue: "projects/x/databases/(default)/documents/users/a" })).toBe(false);
    expect(validFsValue({ stringValue: "a", integerValue: "1" })).toBe(false);
    expect(validFsValue({ integerValue: "1.5" })).toBe(false);
    expect(validFsValue({ doubleValue: Number.NaN })).toBe(false);
  });
});

describe("planRestore", () => {
  it("replaces normal collections, upserts history/users, protects admin", () => {
    const backup = makeBackup({
      students: [student],
      users: [
        { id: "admin-uid", fields: { role: { stringValue: "Student" } } },
        { id: "t1", fields: { role: { stringValue: "Teacher" } } },
      ],
      audit_logs: [{ id: "a1", fields: { action: { stringValue: "x" } } }],
    });
    const plan = planRestore(
      backup,
      { students: ["s1", "s-old"], users: ["admin-uid", "gone"], audit_logs: ["a0"] },
      new Set(["admin-uid", "admin@example.com"])
    );
    expect(plan.writes.students).toBe(1);
    expect(plan.deletes.students).toBe(1); // s-old removed (replace)
    expect(plan.writes.users).toBe(1); // admin doc protected, t1 written
    expect(plan.deletes.users).toBe(0); // never delete user records
    expect(plan.protectedUsers).toBe(1);
    expect(plan.deletes.audit_logs).toBe(0); // history never erased
    expect(plan.totalWrites).toBe(3);
    expect(plan.totalDeletes).toBe(1);
  });

  it("leaves collections absent from the backup untouched", () => {
    const plan = planRestore(makeBackup({ students: [student] }),
      { marks: ["m1"] }, new Set());
    expect(plan.writes.marks).toBeUndefined();
    expect(plan.deletes.marks).toBeUndefined();
  });
});

describe("backup scope", () => {
  it("never includes token/secret collections", () => {
    for (const name of BACKUP_EXCLUDED_COLLECTIONS) {
      expect(BACKUP_COLLECTIONS).not.toContain(name);
    }
    expect(BACKUP_COLLECTIONS).toContain("students");
    expect(BACKUP_COLLECTIONS).toContain("staff_payroll");
    expect(BACKUP_COLLECTIONS).toContain("settings");
  });
});
