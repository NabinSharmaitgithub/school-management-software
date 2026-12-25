import { describe, expect, it } from "vitest";
import {
  channelAllowed,
  dedupeKey,
  deliveryRetryable,
  dispatchOutcome,
  hrefForRole,
  isPhoneOptedOut,
  maskPhone,
  mergePreferences,
  nepalLocalPhone,
  normalizeNepalPhone,
  mergeSchoolNotificationSettings,
  resolveRecipients,
  smsSegments,
  smsText,
  splitSchoolNotificationSettings,
  templates,
  truncateSmsToSegments,
  unprovisionedStaffMatchesRole,
} from "./notifications";

describe("Nepal phone normalisation", () => {
  it("accepts local, 977 and +977 forms with separators", () => {
    expect(normalizeNepalPhone("9812345678")).toBe("+9779812345678");
    expect(normalizeNepalPhone("9779812345678")).toBe("+9779812345678");
    expect(normalizeNepalPhone("+977 981-234 5678")).toBe("+9779812345678");
    expect(normalizeNepalPhone("9712345678")).toBe("+9779712345678");
  });
  it("rejects landlines, short numbers and non-strings", () => {
    expect(normalizeNepalPhone("01-4412345")).toBeNull();
    expect(normalizeNepalPhone("981234567")).toBeNull();
    expect(normalizeNepalPhone("")).toBeNull();
    expect(normalizeNepalPhone(undefined)).toBeNull();
    expect(normalizeNepalPhone(9812345678)).toBeNull();
  });
  it("local form and masking", () => {
    expect(nepalLocalPhone("+9779812345678")).toBe("9812345678");
    expect(maskPhone("+9779812345678")).toBe("+977 98••••678");
  });
});

describe("SMS segments", () => {
  it("GSM-7: 160 single, 153 per part", () => {
    expect(smsSegments("a".repeat(160))).toEqual({ segments: 1, unicode: false, units: 160 });
    expect(smsSegments("a".repeat(161)).segments).toBe(2);
    expect(smsSegments("a".repeat(306)).segments).toBe(2);
    expect(smsSegments("a".repeat(307)).segments).toBe(3);
  });
  it("GSM-7 extension characters count double", () => {
    expect(smsSegments("€".repeat(80)).segments).toBe(1);
    expect(smsSegments("€".repeat(81)).segments).toBe(2);
  });
  it("Nepali (Unicode): 70 single, 67 per part", () => {
    const nepali = "विद्यालय बन्द छ।"; // Devanagari
    const seg = smsSegments(nepali);
    expect(seg.unicode).toBe(true);
    expect(seg.segments).toBe(1);
    expect(smsSegments("क".repeat(70)).segments).toBe(1);
    expect(smsSegments("क".repeat(71)).segments).toBe(2);
    expect(smsSegments("क".repeat(134)).segments).toBe(2);
    expect(smsSegments("क".repeat(135)).segments).toBe(3);
  });
});

describe("templates", () => {
  it("carry title, body and a deep link", () => {
    const absent = templates.attendanceAbsent({ studentName: "Aarav", date: "2026-12-18" });
    expect(absent.body).toContain("Aarav");
    expect(absent.body).toContain("2026-12-18");
    expect(absent.href).toMatch(/^\/dashboard\//);
    const fee = templates.feeInvoice({ studentName: "Aarav", amount: 12500, dueDate: "2026-12-28" });
    expect(fee.body).toContain("12,500");
    expect(templates.leaveDecision({ status: "approved", startDate: "2026-12-20", endDate: "2026-12-22" }).title).toBe("Leave approved");
  });
  it("default templates fit one SMS segment", () => {
    const msgs = [
      templates.attendanceAbsent({ studentName: "Aarav Sharma", date: "2026-12-18" }),
      templates.feeDueSoon({ studentName: "Aarav Sharma", amount: 12500, dueDate: "2026-12-28" }),
      templates.resultsPublished({ studentName: "Aarav Sharma", examTerm: "Second Term" }),
    ];
    for (const m of msgs) expect(smsSegments(smsText(m)).segments).toBe(1);
  });
  it("smsText truncates very long broadcasts", () => {
    const text = smsText(templates.broadcast({ title: "Notice", body: "x".repeat(1000) }));
    expect(text.length).toBeLessThanOrEqual(480);
  });
  it("every SMS carries the opt-out line, even when truncated", () => {
    const short = smsText(templates.attendanceAbsent({ studentName: "Aarav", date: "2026-12-18" }));
    expect(short).toContain("Stop SMS: contact school office.");
    const long = smsText(templates.broadcast({ title: "Notice", body: "x".repeat(1000) }));
    expect(long.endsWith("Stop SMS: contact school office.")).toBe(true);
  });
});

const directory = {
  users: [
    { id: "uid-parent", email: "parent@example.com", role: "Parent", student_ids: ["stu-1"] },
    { id: "uid-student", email: "student@example.com", role: "Student", student_id: "stu-1" },
    { id: "uid-teacher", email: "teacher@example.com", role: "Teacher", staff_id: "staff-1" },
    { id: "uid-admin", email: "admin@example.com", role: "Admin" },
  ],
  students: [
    { id: "stu-1", name: "Aarav", class_id: "class-1", phone: "9812345678", guardian: "Mother" },
    { id: "stu-2", name: "Bina", class_id: "class-1", phone: "+977 9851112222" },
    { id: "stu-3", name: "Old", class_id: "class-1", phone: "9811111111", archived: true },
  ],
  staff: [
    { id: "staff-1", name: "Teacher One", email: "teacher@example.com", phone: "9841234567", role: "Teacher" },
    { id: "staff-2", name: "No Account", email: "other@example.com", phone: "9861234567", role: "Mathematics Teacher" },
    { id: "staff-3", name: "Accountant", email: "accounts@example.com", phone: "9851234567", role: "Accountant" },
    { id: "staff-4", name: "Office Head", email: "office@example.com", phone: "9841112222", role: "Administrator" },
  ],
};

describe("recipient resolution", () => {
  it("student audience: parent account (with guardian phone merged) + student", () => {
    const r = resolveRecipients({ student_ids: ["stu-1"] }, directory);
    expect(r).toHaveLength(2);
    const parent = r.find((x) => x.role === "Parent")!;
    expect(parent.uid).toBe("uid-parent");
    expect(parent.phone).toBe("+9779812345678");
    expect(r.find((x) => x.role === "Student")?.uid).toBe("uid-student");
  });
  it("student without a parent account still reaches the guardian by SMS", () => {
    const r = resolveRecipients({ student_ids: ["stu-2"] }, directory);
    expect(r).toHaveLength(1);
    expect(r[0].phone).toBe("+9779851112222");
    expect(r[0].uid).toBeUndefined();
  });
  it("class audience skips archived students", () => {
    const r = resolveRecipients({ class_ids: ["class-1"] }, directory);
    expect(r.some((x) => x.student_id === "stu-3")).toBe(false);
    expect(r.some((x) => x.student_id === "stu-2")).toBe(true);
  });
  it("role audience includes staff without accounts for SMS, merged otherwise", () => {
    const r = resolveRecipients({ roles: ["Teacher"] }, directory);
    const teacher = r.find((x) => x.uid === "uid-teacher")!;
    expect(teacher.phone).toBe("+9779841234567");
    expect(r.some((x) => x.staff_id === "staff-2" && x.phone === "+9779861234567")).toBe(true);
    expect(r).toHaveLength(2);
  });
  it("staff audience resolves account + phone", () => {
    const r = resolveRecipients({ staff_ids: ["staff-1"] }, directory);
    expect(r).toHaveLength(1);
    expect(r[0].uid).toBe("uid-teacher");
    expect(r[0].phone).toBe("+9779841234567");
  });
  it("overlapping audiences never duplicate a person", () => {
    const r = resolveRecipients(
      { student_ids: ["stu-1"], class_ids: ["class-1"], roles: ["Parent"] },
      directory
    );
    expect(r.filter((x) => x.uid === "uid-parent")).toHaveLength(1);
  });
});

describe("dedupe keys", () => {
  it("are deterministic and distinct per event/recipient/channel", () => {
    const a = dedupeKey(["attendance:stu-1:2026-12-18", "uid-parent", "sms"]);
    expect(a).toBe(dedupeKey(["attendance:stu-1:2026-12-18", "uid-parent", "sms"]));
    expect(a).not.toBe(dedupeKey(["attendance:stu-1:2026-12-18", "uid-parent", "push"]));
    expect(a).not.toBe(dedupeKey(["attendance:stu-1:2026-12-19", "uid-parent", "sms"]));
    expect(a).toMatch(/^[A-Za-z0-9-]+$/); // Firestore-id safe
  });
});

describe("preference filtering", () => {
  it("defaults allow push and SMS for guardian categories", () => {
    const prefs = mergePreferences(null);
    expect(channelAllowed(prefs, null, "attendance", "sms")).toBe(true);
    expect(channelAllowed(prefs, null, "fee", "push")).toBe(true);
    expect(channelAllowed(prefs, null, "system", "sms")).toBe(true); // test SMS can send
  });
  it("master opt-outs win", () => {
    const prefs = mergePreferences({ sms_enabled: false });
    expect(channelAllowed(prefs, null, "attendance", "sms")).toBe(false);
    expect(channelAllowed(prefs, null, "attendance", "push")).toBe(true);
  });
  it("per-category opt-outs win", () => {
    const prefs = mergePreferences({ categories: { broadcast: { sms: false } } });
    expect(channelAllowed(prefs, null, "broadcast", "sms")).toBe(false);
    expect(channelAllowed(prefs, null, "broadcast", "push")).toBe(true);
    expect(channelAllowed(prefs, null, "fee", "sms")).toBe(true);
  });
  it("school-wide switches win over personal preferences", () => {
    const prefs = mergePreferences(null);
    expect(channelAllowed(prefs, { categories: { fee: { sms: false } } }, "fee", "sms")).toBe(false);
    expect(channelAllowed(prefs, { channels: { push: false } }, "fee", "push")).toBe(false);
    expect(channelAllowed(prefs, { enabled: false }, "fee", "push")).toBe(false);
  });
});

describe("broadcast guardian phones", () => {
  it("Parents role: account gets guardian phone, unprovisioned guardians included", () => {
    const r = resolveRecipients({ roles: ["Parent"] }, directory);
    const parent = r.find((x) => x.uid === "uid-parent")!;
    expect(parent.phone).toBe("+9779812345678");
    // stu-2 has no parent account: guardian-only recipient with phone.
    expect(r.some((x) => x.student_id === "stu-2" && x.phone === "+9779851112222")).toBe(true);
    expect(r.some((x) => x.student_id === "stu-3")).toBe(false); // archived
  });
  it("Students role never carries the guardian phone (parent opt-out)", () => {
    const r = resolveRecipients({ roles: ["Student"] }, directory);
    // Student account gets in-app/push only; the guardian number rides
    // on the Parent recipient whose preferences govern it.
    expect(r.find((x) => x.uid === "uid-student")?.phone).toBeUndefined();
    expect(r.some((x) => x.phone)).toBe(false);
    expect(r.some((x) => x.student_id === "stu-2")).toBe(false);
  });
  it("Parent+Student broadcast: phone only on the Parent recipient", () => {
    const r = resolveRecipients({ roles: ["Parent", "Student"] }, directory);
    const withPhone = r.filter((x) => x.phone === "+9779812345678");
    expect(withPhone).toHaveLength(1);
    expect(withPhone[0].role).toBe("Parent");
  });
});

describe("role-appropriate deep links + opt-out", () => {
  it("family never gets staff-only hrefs", () => {
    expect(hrefForRole("attendance", "Parent", "/dashboard/my-attendance")).toBe("/dashboard");
    expect(hrefForRole("results", "Student", "/dashboard/report-cards")).toBe("/dashboard");
    expect(hrefForRole("broadcast", "Parent", "/dashboard/communications")).toBe("/dashboard");
    expect(hrefForRole("fee", "Parent", "/dashboard/my-fees")).toBe("/dashboard/my-fees");
    expect(hrefForRole("broadcast", "Teacher", "/dashboard/communications")).toBe("/dashboard/communications");
  });
  it("office opt-out list matches normalised numbers", () => {
    expect(isPhoneOptedOut("+9779812345678", ["9812345678"])).toBe(true);
    expect(isPhoneOptedOut("+9779812345678", ["9851112222"])).toBe(false);
    expect(isPhoneOptedOut(null, ["9812345678"])).toBe(false);
  });
});

describe("dedupe retry + honest outcome", () => {
  it("failed/not_configured deliveries retry, sent never does", () => {
    expect(deliveryRetryable("failed")).toBe(true);
    expect(deliveryRetryable("not_configured")).toBe(true);
    expect(deliveryRetryable("skipped_cap")).toBe(true);
    expect(deliveryRetryable("sent")).toBe(false);
    expect(deliveryRetryable("queued", new Date().toISOString())).toBe(false);
    expect(
      deliveryRetryable("queued", new Date(Date.now() - 20 * 60_000).toISOString())
    ).toBe(true);
  });
  it("all-skipped is failed, not sent", () => {
    const base = { configured: true, recipients: 3, inapp: 0, push: { skipped_no_token: 3 }, sms: { skipped_opt_out: 3 } };
    expect(dispatchOutcome(base, { push: true, sms: true }).status).toBe("failed");
    expect(dispatchOutcome({ ...base, recipients: 0 }, {}).status).toBe("failed");
    expect(dispatchOutcome({ ...base, configured: false }, {}).status).toBe("queued_not_configured");
    expect(
      dispatchOutcome({ ...base, inapp: 3, sms: { sent: 2 } }, { push: true, sms: true }).status
    ).toBe("sent");
    expect(
      dispatchOutcome({ ...base, inapp: 3 }, { push: true, sms: true }).status
    ).toBe("partial");
  });
});

describe("unprovisioned staff designation (role broadcasts)", () => {
  it("Teacher role includes only teaching-designation unprovisioned staff", () => {
    const r = resolveRecipients({ roles: ["Teacher"] }, directory);
    expect(r.some((x) => x.staff_id === "staff-2")).toBe(true); // Mathematics Teacher
    expect(r.some((x) => x.staff_id === "staff-3")).toBe(false); // Accountant
    expect(r.some((x) => x.staff_id === "staff-4")).toBe(false); // Administrator
  });
  it("Admin role never expands to unprovisioned staff", () => {
    const r = resolveRecipients({ roles: ["Admin"] }, directory);
    expect(r.map((x) => x.uid)).toEqual(["uid-admin"]);
    expect(r.some((x) => x.phone)).toBe(false);
  });
  it("designation matching is strict", () => {
    expect(unprovisionedStaffMatchesRole({ id: "x", role: "Teacher" }, "Teacher")).toBe(true);
    expect(unprovisionedStaffMatchesRole({ id: "x", designation: "Head Teacher" }, "Teacher")).toBe(true);
    expect(unprovisionedStaffMatchesRole({ id: "x", role: "Teacher Assistant" }, "Teacher")).toBe(false);
    expect(unprovisionedStaffMatchesRole({ id: "x" }, "Teacher")).toBe(false);
    expect(unprovisionedStaffMatchesRole({ id: "x", role: "Administrator" }, "Admin")).toBe(false);
  });
});

describe("school settings split/merge (private opt-outs)", () => {
  it("split keeps opt-out phones out of the public settings", () => {
    const { publicSettings, privateSettings } = splitSchoolNotificationSettings({
      categories: { fee: { sms: false } },
      sms_opt_out_phones: ["9812345678"],
    });
    expect(publicSettings).not.toHaveProperty("sms_opt_out_phones");
    expect(publicSettings.categories?.fee?.sms).toBe(false);
    expect(privateSettings).toEqual({ sms_opt_out_phones: ["9812345678"] });
    expect(splitSchoolNotificationSettings({}).privateSettings).toBeNull();
  });
  it("merge reads opt-outs from private; legacy public only with server fallback", () => {
    const pub = { sms_opt_out_phones: ["9811111111"] };
    const priv = { sms_opt_out_phones: ["9822222222"] };
    expect(mergeSchoolNotificationSettings(pub, priv).sms_opt_out_phones).toEqual([
      "9822222222",
    ]);
    expect(
      mergeSchoolNotificationSettings(pub, priv, { legacyOptOutFallback: true })
        .sms_opt_out_phones
    ).toEqual(["9822222222", "9811111111"]);
    // Duplicate numbers in different forms collapse.
    expect(
      mergeSchoolNotificationSettings(
        { sms_opt_out_phones: ["+9779822222222"] },
        priv,
        { legacyOptOutFallback: true }
      ).sms_opt_out_phones
    ).toEqual(["9822222222"]);
  });
});

describe("SMS segment budget", () => {
  it("480-char cap kept, then truncated to the segment budget", () => {
    const long = smsText(templates.broadcast({ title: "Notice", body: "क".repeat(1000) }));
    expect(long.length).toBeLessThanOrEqual(480);
    expect(smsSegments(long).segments).toBeGreaterThan(3);
    const capped = truncateSmsToSegments(long, 3);
    expect(smsSegments(capped).segments).toBeLessThanOrEqual(3);
    expect(capped.endsWith("…")).toBe(true);
    expect(truncateSmsToSegments("short", 3)).toBe("short");
  });
});
