import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/security";
import { verifyCaller, type VerifiedUser } from "@/lib/server/firebase-auth";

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

// Event validation lives with the dispatch engine (processOutbox must
// re-validate the embedded event); re-exported for the dispatch route.
export { eventAllowedForRole, parseEvent } from "@/lib/server/notifications";
