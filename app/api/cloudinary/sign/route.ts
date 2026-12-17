import { createHash, randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  rateLimit,
  isAllowedUploadFolder,
  sanitizeUploadPublicId,
} from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/cloudinary/sign — sign a Cloudinary upload.
 *
 * Auth: `Authorization: Bearer <Firebase ID token>` is required. The token
 * is verified with Google's Identity Toolkit `accounts:lookup` endpoint
 * (signature, expiry and revocation are checked server-side by Google; no
 * firebase-admin dependency needed), then the caller's provisioned role is
 * read from Firestore (`users/{uid}`, falling back to legacy
 * `users/{email}` for verified emails, then to a `role` custom claim).
 * Only Admin/Teacher may obtain a signature.
 *
 * Because auth rides in an Authorization header (never attached cross-site
 * by browsers), no CSRF cookie/token is needed — the previous double-submit
 * scheme was broken anyway (the cookie was httpOnly, so the client could
 * never read it back to echo in the header).
 *
 * Client contract:
 *   const idToken = await auth.currentUser.getIdToken();
 *   fetch("/api/cloudinary/sign", {
 *     method: "POST",
 *     headers: { "Content-Type": "application/json",
 *                Authorization: `Bearer ${idToken}` },
 *     body: JSON.stringify({ folder }), // allowlisted folder, see lib/security
 *   })
 * Response: { cloudName, apiKey, timestamp, signature, folder, public_id }
 */

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

function jsonError(error: string, status: number) {
  return NextResponse.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

/** The old CSRF-token GET endpoint is gone; auth is via Authorization header. */
export async function GET() {
  return jsonError("Method not allowed. POST with a Firebase ID token.", 405);
}

type VerifiedUser = {
  uid: string;
  email: string;
  emailVerified: boolean;
  customRole: string;
};

/**
 * Verify a Firebase ID token via Identity Toolkit. Returns null for any
 * invalid/expired/revoked token or disabled account.
 */
async function verifyIdToken(
  idToken: string,
  apiKey: string,
  projectId: string
): Promise<VerifiedUser | null> {
  // Cheap consistency checks on the (still unverified) payload; the lookup
  // call below is what actually verifies the signature with Google.
  try {
    const parts = idToken.split(".");
    if (parts.length !== 3) return null;
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    ) as Record<string, unknown>;
    const now = Math.floor(Date.now() / 1000);
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof payload.exp !== "number" || payload.exp <= now) return null;
    if (typeof payload.iat !== "number" || payload.iat > now + 300) return null;
    if (typeof payload.sub !== "string" || !payload.sub) return null;
  } catch {
    return null;
  }

  let res: Response;
  try {
    res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      }
    );
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    users?: Array<Record<string, unknown>>;
  } | null;
  const user = data?.users?.[0];
  if (!user || typeof user.localId !== "string" || user.disabled === true) {
    return null;
  }
  let customRole = "";
  if (typeof user.customAttributes === "string") {
    try {
      const claims = JSON.parse(user.customAttributes) as Record<string, unknown>;
      if (typeof claims.role === "string") customRole = claims.role;
    } catch {
      /* ignore malformed claims */
    }
  }
  return {
    uid: user.localId,
    email: typeof user.email === "string" ? user.email : "",
    emailVerified: user.emailVerified === true,
    customRole,
  };
}

/** Read users/{docId}.role via Firestore REST, authorised as the caller. */
async function fetchProvisionedRole(
  idToken: string,
  projectId: string,
  docId: string
): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
        `/databases/(default)/documents/users/${encodeURIComponent(docId)}`,
      {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      }
    );
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const doc = (await res.json().catch(() => null)) as {
    fields?: Record<string, { stringValue?: string }>;
  } | null;
  return doc?.fields?.role?.stringValue ?? null;
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!rateLimit(`sign:ip:${ip}`, 30, 60_000).allowed) {
    return jsonError("Too many requests.", 429);
  }

  // Defence in depth: reject cross-origin browser calls outright.
  const origin = req.headers.get("origin");
  if (origin) {
    const expectedHost =
      req.headers.get("x-forwarded-host")?.split(",")[0].trim() ||
      req.headers.get("host");
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      return jsonError("Invalid origin.", 403);
    }
    if (expectedHost && originHost !== expectedHost) {
      return jsonError("Cross-origin requests are not allowed.", 403);
    }
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";
  if (!idToken || idToken.length > 8192) {
    return jsonError("Sign-in required.", 401);
  }

  const apiKey =
    process.env.FIREBASE_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const cloudinaryApiKey = process.env.NEXT_PUBLIC_CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!apiKey || !projectId || !cloudName || !cloudinaryApiKey || !apiSecret) {
    return jsonError("Uploads are not configured.", 500);
  }

  const user = await verifyIdToken(idToken, apiKey, projectId);
  if (!user) return jsonError("Invalid or expired sign-in.", 401);

  if (!rateLimit(`sign:uid:${user.uid}`, 30, 60_000).allowed) {
    return jsonError("Too many requests.", 429);
  }

  // Authorise: provisioned Admin/Teacher only. users/{uid} first, then the
  // legacy email-keyed record (verified email only), then custom claims.
  let role = await fetchProvisionedRole(idToken, projectId, user.uid);
  if (!role && user.email && user.emailVerified) {
    role = await fetchProvisionedRole(idToken, projectId, user.email);
  }
  if (!role) role = user.customRole || null;
  if (role !== "Admin" && role !== "Teacher") {
    return jsonError("You do not have permission to upload files.", 403);
  }

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (contentLength > 4096) return jsonError("Request too large.", 413);
  const body = (await req.json().catch(() => null)) as {
    folder?: unknown;
    publicId?: unknown;
  } | null;
  if (!body || !isAllowedUploadFolder(body.folder)) {
    return jsonError("A valid upload folder is required.", 400);
  }
  const folder = body.folder;

  // Server-generated public_id unless the client supplies a safe one.
  let publicId: string;
  if (body.publicId === undefined || body.publicId === null) {
    publicId = randomUUID().replace(/-/g, "");
  } else {
    const sanitised = sanitizeUploadPublicId(body.publicId);
    if (!sanitised) return jsonError("Invalid publicId.", 400);
    publicId = sanitised;
  }

  const timestamp = Math.floor(Date.now() / 1000);
  // Cloudinary signature: alphabetically sorted params + API secret, SHA-1
  // (Cloudinary's default signature algorithm).
  const toSign = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = createHash("sha1").update(toSign, "utf8").digest("hex");

  return NextResponse.json(
    {
      cloudName,
      apiKey: cloudinaryApiKey,
      timestamp,
      signature,
      folder,
      public_id: publicId,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
