import { describe, expect, it } from "vitest";
import {
  broadcastDedupeBase,
  decodeDoc,
  effectiveOccurrence,
  eventAllowedForRole,
  fcmMessagePayload,
  isInvalidFcmTokenError,
  notificationCaps,
  parseEvent,
  reserveUsage,
  teacherClassIds,
  teacherScopeError,
  truncateUtf8,
  usageCounterId,
} from "./server/notifications";
import { provisionedDocIds } from "./server/firebase-auth";

describe("outbox event validation (teacher broadcast bypass)", () => {
  const broadcast = (audience: Record<string, unknown>) =>
    parseEvent({ kind: "broadcast", title: "Hi", body: "Body", audience })!;

  it("teacher may broadcast to classes only, never roles/staff/students", () => {
    expect(eventAllowedForRole(broadcast({ class_ids: ["c1"] }), "Teacher")).toBe(true);
    expect(eventAllowedForRole(broadcast({ roles: ["Parent"] }), "Teacher")).toBe(false);
    expect(
      eventAllowedForRole(broadcast({ class_ids: ["c1"], roles: ["Admin"] }), "Teacher")
    ).toBe(false);
    expect(eventAllowedForRole(broadcast({ staff_ids: ["s1"] }), "Teacher")).toBe(false);
    expect(eventAllowedForRole(broadcast({ student_ids: ["st1"] }), "Teacher")).toBe(false);
    expect(eventAllowedForRole(broadcast({ roles: ["Parent"] }), "Admin")).toBe(true);
    expect(eventAllowedForRole(broadcast({ class_ids: ["c1"] }), "Parent")).toBe(false);
  });

  it("teacher cannot trigger fee/leave events or test to an entered phone", () => {
    expect(eventAllowedForRole(parseEvent({ kind: "fee_reminders" })!, "Teacher")).toBe(false);
    expect(
      eventAllowedForRole(parseEvent({ kind: "leave_decision", leave_id: "l1" })!, "Teacher")
    ).toBe(false);
    expect(eventAllowedForRole(parseEvent({ kind: "test" })!, "Teacher")).toBe(true);
    expect(
      eventAllowedForRole(parseEvent({ kind: "test", phone: "9812345678" })!, "Teacher")
    ).toBe(false);
    expect(
      eventAllowedForRole(parseEvent({ kind: "test", phone: "9812345678" })!, "Admin")
    ).toBe(true);
  });

  it("malformed embedded events parse to null instead of throwing", () => {
    expect(parseEvent(null)).toBeNull();
    expect(parseEvent({ kind: "broadcast" })).toBeNull();
    expect(parseEvent({ kind: "attendance_absent", student_ids: "x", date: "2026-01-01" })).toBeNull();
    expect(parseEvent({ kind: "nope" })).toBeNull();
    expect(parseEvent({ kind: "test", phone: "123" })).toBeNull();
  });

  it("occurrence discriminators survive parsing (repeat events)", () => {
    const e = parseEvent({
      kind: "leave_decision",
      leave_id: "l1",
      occurrence: "abc",
    });
    expect(e).toMatchObject({ kind: "leave_decision", occurrence: "abc" });
  });
});

describe("role lookup email case", () => {
  it("tries uid, exact email, then lowercase email for verified users", () => {
    expect(provisionedDocIds("uid1", "Admin@School.edu", true)).toEqual([
      "uid1",
      "Admin@School.edu",
      "admin@school.edu",
    ]);
    expect(provisionedDocIds("uid1", "admin@school.edu", true)).toEqual([
      "uid1",
      "admin@school.edu",
    ]);
    // Unverified email must never unlock an email-keyed record.
    expect(provisionedDocIds("uid1", "Admin@School.edu", false)).toEqual(["uid1"]);
  });
});

describe("FCM payload", () => {
  it("is data-only so foreground/background cannot double-display", () => {
    const payload = fcmMessagePayload(
      "tok",
      { title: "T", body: "B", href: "/dashboard" },
      "broadcast"
    ) as Record<string, unknown>;
    expect(payload.notification).toBeUndefined();
    expect(payload.data).toMatchObject({ title: "T", body: "B", href: "/dashboard" });
  });

  it("byte-caps a long Devanagari broadcast payload", () => {
    const payload = fcmMessagePayload(
      "tok",
      { title: "सूचना".repeat(50), body: "क".repeat(2000), href: "/dashboard/communications" },
      "broadcast"
    );
    const bytes = new TextEncoder().encode(JSON.stringify(payload.data)).length;
    expect(bytes).toBeLessThanOrEqual(3100);
    expect(payload.data.body.endsWith("…")).toBe(true);
  });

  it("only UNREGISTERED-type errors delete device tokens", () => {
    expect(isInvalidFcmTokenError('{"error":{"status":"UNREGISTERED"}}')).toBe(true);
    expect(isInvalidFcmTokenError("registration-token-not-registered")).toBe(true);
    expect(isInvalidFcmTokenError('{"error":{"status":"INVALID_ARGUMENT"}}')).toBe(false);
    expect(isInvalidFcmTokenError('{"error":{"status":"QUOTA_EXCEEDED"}}')).toBe(false);
  });

  it("truncateUtf8 respects byte budget without splitting code points", () => {
    expect(truncateUtf8("ककक", 6)).toBe("कक");
    expect(truncateUtf8("abc", 10)).toBe("abc");
    expect(truncateUtf8("abc", 0)).toBe("");
  });
});

describe("teacher scope via assignments", () => {
  const assignments = [
    { type: "class_teacher", class_id: "c1", email: "Teacher@Example.com" },
    { type: "subject_teacher", class_id: "c2", email: "teacher@example.com" },
    { type: "class_teacher", class_id: "c3", email: "other@example.com" },
    { type: "principal", class_id: "c4", email: "teacher@example.com" },
  ];
  const students = [
    { id: "s1", class_id: "c1" },
    { id: "s2", class_id: "c2" },
    { id: "s3", class_id: "c3" },
  ];
  const mine = teacherClassIds(assignments, "teacher@example.com");

  it("resolves class+subject assignments case-insensitively", () => {
    expect([...mine].sort()).toEqual(["c1", "c2"]);
    expect(teacherClassIds(assignments, "")).toEqual(new Set());
  });

  it("broadcast only to assigned classes", () => {
    const ev = (class_ids: string[]) =>
      parseEvent({ kind: "broadcast", title: "T", body: "B", audience: { class_ids } })!;
    expect(teacherScopeError(ev(["c1", "c2"]), mine, students)).toBeNull();
    expect(teacherScopeError(ev(["c1", "c3"]), mine, students)).not.toBeNull();
    expect(teacherScopeError(ev(["c9"]), mine, students)).not.toBeNull();
  });

  it("attendance/results only for students in assigned classes", () => {
    const att = (student_ids: string[], class_id?: string) =>
      parseEvent({ kind: "attendance_absent", date: "2026-12-20", student_ids, class_id })!;
    const res = (student_ids: string[]) =>
      parseEvent({ kind: "results_published", student_ids, exam_term: "T1" })!;
    expect(teacherScopeError(att(["s1", "s2"]), mine, students)).toBeNull();
    expect(teacherScopeError(att(["s3"]), mine, students)).not.toBeNull();
    expect(teacherScopeError(att(["missing"]), mine, students)).not.toBeNull();
    expect(teacherScopeError(att(["s1"], "c2"), mine, students)).not.toBeNull();
    expect(teacherScopeError(att(["s1"], "c1"), mine, students)).toBeNull();
    expect(teacherScopeError(res(["s2"]), mine, students)).toBeNull();
    expect(teacherScopeError(res(["s3"]), mine, students)).not.toBeNull();
  });
});

describe("server-namespaced dedupe", () => {
  const teacher = { uid: "t1", email: "t@example.com", role: "Teacher" };
  const admin = { uid: "a1", email: "a@example.com", role: "Admin" };
  const broadcast = (dedupe_key?: string) =>
    parseEvent({
      kind: "broadcast", title: "Hi", body: "Body",
      audience: { class_ids: ["c1"] }, channels: { sms: true }, dedupe_key,
    })! as Extract<ReturnType<typeof parseEvent>, { kind: "broadcast" }>;

  it("teacher caller dedupe_key is ignored and cannot claim a fee slot", () => {
    const poisoned = broadcastDedupeBase(broadcast("fee-invoice:inv1"), teacher);
    expect(poisoned).toBe(broadcastDedupeBase(broadcast("anything-else"), teacher));
    expect(poisoned.startsWith("broadcast:t1:")).toBe(true);
    expect(poisoned).not.toContain("fee-invoice");
  });

  it("admin caller key is namespaced by kind+actor", () => {
    expect(broadcastDedupeBase(broadcast("fee-invoice:inv1"), admin)).toBe(
      "broadcast:a1:fee-invoice:inv1"
    );
    expect(broadcastDedupeBase(broadcast(), admin).startsWith("broadcast:a1:")).toBe(true);
  });

  it("occurrence honoured for admin only", () => {
    expect(effectiveOccurrence("x", teacher)).toBeUndefined();
    expect(effectiveOccurrence("x", admin)).toBe("x");
    expect(effectiveOccurrence(undefined, admin)).toBeUndefined();
  });
});

describe("cumulative daily caps", () => {
  it("admin caps are higher but finite; test caps are low", () => {
    const t = notificationCaps("Teacher");
    const a = notificationCaps("Admin");
    expect(a.smsActorPerDay).toBeGreaterThan(t.smsActorPerDay);
    expect(a.smsRecipientPerDay).toBeGreaterThan(t.smsRecipientPerDay);
    for (const caps of [t, a]) {
      expect(caps.smsActorPerDay).toBeLessThanOrEqual(10000);
      expect(caps.testSmsActorPerDay).toBeLessThanOrEqual(20);
      expect(caps.testSmsRecipientPerDay).toBeLessThanOrEqual(5);
    }
    expect(t.smsMaxSegments).toBe(3);
  });

  it("reserveUsage blocks once the counter exceeds the cap", async () => {
    let count = 0;
    const increment = async (_id: string, units: number) => (count += units);
    expect(await reserveUsage(increment, "c", 3, 5)).toBe(true);
    expect(await reserveUsage(increment, "c", 3, 5)).toBe(false); // 6 > 5
    expect(await reserveUsage(increment, "c", 0, 5)).toBe(false);
  });

  it("counter ids are stable and distinct per actor/recipient/day", () => {
    const base = usageCounterId(["2026-12-20", "sms", "actor", "t1"]);
    expect(base).toBe(usageCounterId(["2026-12-20", "sms", "actor", "t1"]));
    expect(base).not.toBe(usageCounterId(["2026-12-21", "sms", "actor", "t1"]));
    const recipient = usageCounterId([
      "2026-12-20", "sms", "recipient", "t1", "+9779812345678",
    ]);
    expect(base).not.toBe(recipient);
    expect(recipient).not.toContain("9812345678"); // phone not in doc id
  });
});

describe("decodeDoc identity", () => {
  it("stored id field cannot overwrite the document id", () => {
    const doc = decodeDoc({
      name: "projects/p/databases/(default)/documents/students/stu-1",
      fields: {
        id: { stringValue: "victim" },
        name: { stringValue: "Aarav" },
        class_id: { stringValue: "c1" },
      },
    });
    expect(doc.id).toBe("stu-1");
    expect(doc.name).toBe("Aarav");
  });
});
