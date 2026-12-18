import { describe, expect, it } from "vitest";
import {
  eventAllowedForRole,
  fcmMessagePayload,
  parseEvent,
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
});
