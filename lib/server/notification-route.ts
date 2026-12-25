import { NextRequest, NextResponse } from "next/server";
import { clientIpFromHeaders, constantTimeEqual, rateLimit } from "@/lib/security";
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
  const ip = clientIpFromHeaders(req.headers);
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

/**
 * Read a JSON body with a hard byte cap enforced while streaming — a
 * Content-Length check alone is bypassed by chunked requests. Returns
 * null on oversize/invalid/non-object bodies.
 */
export async function readJsonCapped(
  req: NextRequest,
  maxBytes: number
): Promise<Record<string, unknown> | null> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) return null;
  let text: string;
  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
    const buf = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) { buf.set(c, offset); offset += c.byteLength; }
    text = new TextDecoder().decode(buf);
  } else {
    text = await req.text().catch(() => "");
    if (text.length > maxBytes) return null;
  }
  try {
    const body = JSON.parse(text) as unknown;
    return body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Cron guard shared by both cron routes: per-IP rate limit (secret guessing
 * was previously unthrottled) + constant-time Bearer comparison. Returns an
 * error response, or null when authorised. Disabled entirely when
 * CRON_SECRET is unset. Owner: keep CRON_SECRET long/random (see
 * .env.example); rotating it needs the Vercel env updated in step.
 */
export function requireCron(req: NextRequest): NextResponse | null {
  const ip = clientIpFromHeaders(req.headers);
  if (!rateLimit(`cron:ip:${ip}`, 10, 60_000).allowed) {
    return jsonError("Too many requests.", 429);
  }
  const secret = process.env.CRON_SECRET;
  if (!secret) return jsonError("Cron is not configured.", 503);
  const header = req.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!presented || !constantTimeEqual(presented, secret)) {
    return jsonError("Unauthorized.", 401);
  }
  return null;
}
