import { createHash, randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  clientIpFromHeaders,
  rateLimit,
  uploadFolderPolicy,
  canUploadToFolder,
  parseAuthenticatedDocumentUrl,
  parseCloudinaryAssetUrl,
} from "@/lib/security";
import { firebaseServerConfig, verifyCaller } from "@/lib/server/firebase-auth";
import { readJsonCapped } from "@/lib/server/notification-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/cloudinary/sign — sign a Cloudinary upload, or mint a signed
 * delivery URL for an authenticated identity document.
 *
 * Auth: `Authorization: Bearer <Firebase ID token>` is required and verified
 * by the shared server verifier (lib/server/firebase-auth verifyCaller:
 * Identity Toolkit lookup + provisioned users record / role claim).
 *
 * Upload signing (body `{ folder }`): the folder must be allowlisted and
 * the caller's role must be allowed for that folder (lib/security
 * UPLOAD_FOLDER_POLICIES — settings/logo is Admin-only). The public_id is
 * ALWAYS server-generated (a client-supplied publicId is ignored, so an
 * existing asset can never be targeted), and the signature binds
 * allowed_formats (per folder), overwrite=false and the delivery type —
 * identity documents (`students`) upload as type=authenticated, so their
 * stored URL is not publicly viewable. The client must echo every signed
 * parameter back to Cloudinary exactly as returned.
 *
 * Delivery signing (body `{ deliveryUrl }`): for a stored authenticated
 * identity-document URL, returns a signed delivery URL. Admin/Teacher
 * only, same as document upload/view in the staff UI. Legacy public
 * document URLs are rejected here (they need no signature — and should be
 * rotated to authenticated assets; see SECURITY-AUDIT-2026-12-20 X-462fdb4fb2).
 *
 * Because auth rides in an Authorization header (never attached cross-site
 * by browsers), no CSRF cookie/token is needed.
 *
 * Response (upload): { cloudName, apiKey, timestamp, signature, folder,
 *   public_id, allowed_formats, overwrite, type }
 * Response (delivery): { url }
 */

function getClientIp(req: NextRequest): string {
  return clientIpFromHeaders(req.headers);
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

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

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

  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const cloudinaryApiKey = process.env.NEXT_PUBLIC_CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const { apiKey, projectId } = firebaseServerConfig();
  if (!apiKey || !projectId || !cloudName || !cloudinaryApiKey || !apiSecret) {
    return jsonError("Uploads are not configured.", 500);
  }

  // Pre-auth IP throttle before parsing anything (chunked bodies bypass a
  // Content-Length check, so the cap is enforced while streaming).
  if (!rateLimit(`sign-pre:ip:${ip}`, 240, 60_000).allowed) {
    return jsonError("Too many requests.", 429);
  }
  const body = (await readJsonCapped(req, 16384)) as {
    folder?: unknown;
    deliveryUrl?: unknown;
    deleteUrls?: unknown;
  } | null;
  if (!body) return jsonError("A valid upload folder is required.", 400);

  // Upload signatures stay tightly limited; delivery-URL minting is a
  // per-document read (a student page mints several), so it gets its own,
  // roomier bucket. Both are checked before any signing happens.
  const isDelivery = body.deliveryUrl !== undefined;
  const isDelete = body.deleteUrls !== undefined;
  const limit = isDelivery ? 240 : 30;
  const bucket = isDelete ? "delete" : isDelivery ? "deliver" : "sign";
  if (!rateLimit(`${bucket}:ip:${ip}`, limit, 60_000).allowed) {
    return jsonError("Too many requests.", 429);
  }

  const user = await verifyCaller(req.headers.get("authorization"));
  if (!user) return jsonError("Invalid or expired sign-in.", 401);

  if (!rateLimit(`${bucket}:uid:${user.uid}`, limit, 60_000).allowed) {
    return jsonError("Too many requests.", 429);
  }

  // Signed delivery URL for an authenticated identity document.
  if (body.deliveryUrl !== undefined) {
    if (user.role !== "Admin" && user.role !== "Teacher") {
      return jsonError("You do not have permission to view documents.", 403);
    }
    const parsed = parseAuthenticatedDocumentUrl(body.deliveryUrl, cloudName);
    if (!parsed) return jsonError("Not an authenticated document URL.", 400);
    // Cloudinary signed-delivery signature: first 8 chars of the
    // URL-safe base64 SHA-1 of "<public_id>.<format>" + API secret.
    const signature = createHash("sha1")
      .update(`${parsed.path}${apiSecret}`, "utf8")
      .digest("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .slice(0, 8);
    return NextResponse.json(
      {
        url: `https://res.cloudinary.com/${cloudName}/image/authenticated/s--${signature}--/${parsed.path}`,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  // Asset deletion (data-deletion completeness): Admin only, only our own
  // allowlisted-folder assets, max 20 per call. Destroy is signed with the
  // API secret server-side; the client never sees it.
  if (isDelete) {
    if (user.role !== "Admin") {
      return jsonError("Only admins can delete uploaded files.", 403);
    }
    if (!Array.isArray(body.deleteUrls) || body.deleteUrls.length > 20) {
      return jsonError("deleteUrls must be an array of at most 20 URLs.", 400);
    }
    let deleted = 0;
    for (const value of body.deleteUrls) {
      const asset = parseCloudinaryAssetUrl(value, cloudName);
      if (!asset) continue;
      const timestamp = Math.floor(Date.now() / 1000);
      const toSign = `public_id=${asset.publicId}&timestamp=${timestamp}&type=${asset.type}${apiSecret}`;
      const signature = createHash("sha1").update(toSign, "utf8").digest("hex");
      const form = new FormData();
      form.append("public_id", asset.publicId);
      form.append("type", asset.type);
      form.append("timestamp", String(timestamp));
      form.append("api_key", cloudinaryApiKey);
      form.append("signature", signature);
      try {
        const res = await fetch(
          `https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`,
          { method: "POST", body: form, signal: AbortSignal.timeout(15_000) }
        );
        const data = (await res.json().catch(() => ({}))) as { result?: string };
        if (data.result === "ok" || data.result === "not found") deleted += 1;
      } catch {
        // Best effort per asset; count only confirmed deletions.
      }
    }
    return NextResponse.json(
      { deleted, requested: body.deleteUrls.length },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const policy = uploadFolderPolicy(body.folder);
  if (!policy || typeof body.folder !== "string") {
    return jsonError("A valid upload folder is required.", 400);
  }
  const folder = body.folder;
  if (!canUploadToFolder(user.role, folder)) {
    return jsonError("You do not have permission to upload to this folder.", 403);
  }

  // Always server-generated: a client-chosen public_id could target an
  // existing asset (logo, another student's photo) for overwrite.
  const publicId = randomUUID().replace(/-/g, "");
  const timestamp = Math.floor(Date.now() / 1000);
  // Cloudinary signature: alphabetically sorted params + API secret, SHA-1
  // (Cloudinary's default signature algorithm). Binding allowed_formats,
  // overwrite=false and type means the client cannot widen the upload to
  // other formats, overwrite an existing asset, or downgrade an identity
  // document to public delivery.
  const params: Record<string, string> = {
    allowed_formats: policy.allowedFormats,
    folder,
    overwrite: "false",
    public_id: publicId,
    timestamp: String(timestamp),
    type: policy.deliveryType,
  };
  const toSign =
    Object.keys(params)
      .sort()
      .map((k) => `${k}=${params[k]}`)
      .join("&") + apiSecret;
  const signature = createHash("sha1").update(toSign, "utf8").digest("hex");

  return NextResponse.json(
    {
      cloudName,
      apiKey: cloudinaryApiKey,
      timestamp,
      signature,
      folder,
      public_id: publicId,
      allowed_formats: policy.allowedFormats,
      overwrite: false,
      type: policy.deliveryType,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
