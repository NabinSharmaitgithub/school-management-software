import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/security";
import { verifyCaller, type VerifiedUser } from "@/lib/server/firebase-auth";
import type { NotificationEvent } from "@/lib/server/notifications";

export function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export function jsonOk(data: unknown) {
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}

/** Same-origin + rate-limit + verified provisioned caller, or an error response. */
export async function requireCaller(
  req: NextRequest,
  bucket: string,
  maxPerMinute = 30
): Promise<{ caller: VerifiedUser } | { response: NextResponse }> {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";
  if (!rateLimit(`${bucket}:ip:${ip}`, maxPerMinute, 60_000).allowed) {
    return { response: jsonError("Too many requests.", 429) };
  }
  const origin = req.headers.get("origin");
  if (origin) {
    const expectedHost =
      req.headers.get("x-forwarded-host")?.split(",")[0].trim() || req.headers.get("host");
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      return { response: jsonError("Invalid origin.", 403) };
    }
    if (expectedHost && originHost !== expectedHost) {
      return { response: jsonError("Cross-origin requests are not allowed.", 403) };
    }
  }
  const caller = await verifyCaller(req.headers.get("authorization"));
  if (!caller) return { response: jsonError("Sign-in required.", 401) };
  if (!rateLimit(`${bucket}:uid:${caller.uid}`, maxPerMinute, 60_000).allowed) {
    return { response: jsonError("Too many requests.", 429) };
  }
  if (!caller.role || !["Admin", "Teacher", "Student", "Parent"].includes(caller.role)) {
    return { response: jsonError("Account not provisioned.", 403) };
  }
  return { caller };
}

const strArr = (v: unknown, max = 500): string[] | null =>
  Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && x.length <= 200)
    ? (v as string[])
    : null;

/** Validate an untrusted event payload. Returns null when malformed. */
export function parseEvent(raw: unknown): NotificationEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  switch (e.kind) {
    case "attendance_absent": {
      const ids = strArr(e.student_ids, 200);
      if (!ids || typeof e.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return null;
      return {
        kind: "attendance_absent",
        date: e.date,
        class_id: typeof e.class_id === "string" ? e.class_id : undefined,
        student_ids: ids,
      };
    }
    case "fee_invoice": {
      const ids = strArr(e.invoice_ids);
      return ids ? { kind: "fee_invoice", invoice_ids: ids } : null;
    }
    case "fee_reminders":
      return { kind: "fee_reminders" };
    case "results_published": {
      const ids = strArr(e.student_ids);
      if (!ids || typeof e.exam_term !== "string" || !e.exam_term || e.exam_term.length > 100)
        return null;
      return { kind: "results_published", student_ids: ids, exam_term: e.exam_term };
    }
    case "leave_decision":
      return typeof e.leave_id === "string" && e.leave_id.length <= 200
        ? { kind: "leave_decision", leave_id: e.leave_id }
        : null;
    case "broadcast": {
      if (
        typeof e.title !== "string" || !e.title.trim() || e.title.length > 200 ||
        typeof e.body !== "string" || !e.body.trim() || e.body.length > 2000 ||
        !e.audience || typeof e.audience !== "object"
      )
        return null;
      const a = e.audience as Record<string, unknown>;
      const audience = {
        student_ids: a.student_ids === undefined ? undefined : strArr(a.student_ids) ?? undefined,
        class_ids: a.class_ids === undefined ? undefined : strArr(a.class_ids, 100) ?? undefined,
        roles:
          a.roles === undefined
            ? undefined
            : (strArr(a.roles, 10) ?? []).filter((r) =>
                ["Admin", "Teacher", "Student", "Parent"].includes(r)
              ),
        staff_ids: a.staff_ids === undefined ? undefined : strArr(a.staff_ids) ?? undefined,
      };
      if (
        !audience.student_ids?.length && !audience.class_ids?.length &&
        !audience.roles?.length && !audience.staff_ids?.length
      )
        return null;
      const ch = (e.channels ?? {}) as Record<string, unknown>;
      return {
        kind: "broadcast",
        title: e.title.trim(),
        body: e.body.trim(),
        audience,
        channels: { push: ch.push !== false, sms: ch.sms === true },
        dedupe_key: typeof e.dedupe_key === "string" ? e.dedupe_key.slice(0, 200) : undefined,
      };
    }
    case "test": {
      const ch = (e.channels ?? {}) as Record<string, unknown>;
      return { kind: "test", channels: { push: ch.push !== false, sms: ch.sms === true } };
    }
    default:
      return null;
  }
}

/**
 * Who may trigger what. Admin: everything. Teacher: attendance, results,
 * class broadcasts and a test to self. Student/Parent: nothing (they
 * receive; they never send). Fee/leave triggers are admin-only so a
 * teacher account can never spend SMS credits on money messages.
 */
export function eventAllowedForRole(event: NotificationEvent, role: string | null): boolean {
  if (role === "Admin") return true;
  if (role !== "Teacher") return false;
  switch (event.kind) {
    case "attendance_absent":
    case "results_published":
    case "test":
      return true;
    case "broadcast":
      return Boolean(
        event.audience.class_ids?.length &&
          !event.audience.roles?.length &&
          !event.audience.staff_ids?.length &&
          !event.audience.student_ids?.length
      );
    default:
      return false;
  }
}
