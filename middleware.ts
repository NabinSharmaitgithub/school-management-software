import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isProbePath } from "@/lib/probe-paths";

/**
 * Security headers for every page and API route.
 *
 * CSP notes:
 * - `script-src 'unsafe-inline'` remains because Next.js App Router emits
 *   inline bootstrap/RSC scripts and this app has no nonce plumbing;
 *   removing it requires per-request nonces in middleware (which forces
 *   dynamic rendering everywhere). `'unsafe-eval'` is dev-only (HMR).
 * - `style-src 'unsafe-inline'` remains for Tailwind/inline style attrs.
 * - connect-src is pinned to the exact Firebase/Cloudinary endpoints the
 *   client SDKs use instead of `*.googleapis.com` / `*.google.com`.
 * - frame-src allows the Firebase Auth handler + Google sign-in popup;
 *   frame-ancestors 'none' stops anyone framing this app.
 */
export function middleware(req: NextRequest) {
  const isProd = process.env.NODE_ENV === "production";
  // Bot probes (.env, wp-admin, .git/config, backups, credentials,
  // traversal/encoded variants — lib/probe-paths.ts) get a bare 404
  // before any page/API rendering. This is the WAF-equivalent layer
  // available on Vercel; real authorisation still lives in Firestore
  // rules + per-route token verification, not in path obscurity.
  const probe = isProbePath(req.nextUrl.pathname);
  const res = probe
    ? new NextResponse("Not Found", { status: 404 })
    : NextResponse.next();
  if (probe) res.headers.set("Cache-Control", "no-store");

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"} https://apis.google.com https://www.gstatic.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://res.cloudinary.com https://lh3.googleusercontent.com",
    [
      "connect-src 'self'",
      "https://firestore.googleapis.com",
      "https://identitytoolkit.googleapis.com",
      "https://securetoken.googleapis.com",
      "https://firebaseinstallations.googleapis.com",
      // FCM web-push registration (getToken) + send endpoints
      "https://fcmregistrations.googleapis.com",
      "https://fcm.googleapis.com",
      "https://www.googleapis.com",
      "https://api.cloudinary.com",
      // lib/pdf-font.ts fetches the Noto Sans Devanagari TTF from gstatic
      // at PDF-export time (fetch is governed by connect-src, not font-src)
      "https://fonts.gstatic.com",
      // Firebase Auth popup/redirect handler + App Check (reCAPTCHA) if enabled
      "https://*.firebaseapp.com",
      "https://www.google.com",
      ...(isProd ? [] : ["ws://localhost:*", "http://localhost:*"]),
    ].join(" "),
    "frame-src https://accounts.google.com https://*.firebaseapp.com https://www.google.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isProd ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  res.headers.set("Content-Security-Policy", csp);
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  // allow-popups keeps the Google sign-in popup able to talk back.
  res.headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  // Responses (pages + API JSON) are not meant to be embedded/fetched
  // cross-origin; CORP same-origin blocks no-cors cross-site reads.
  res.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  res.headers.set("X-Permitted-Cross-Domain-Policies", "none");
  res.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
  );
  if (req.nextUrl.pathname.startsWith("/api/")) {
    // API is same-origin only (Bearer auth, no CORS consumers): pin ACAO
    // to our own origin instead of the platform default "*".
    res.headers.set("Access-Control-Allow-Origin", req.nextUrl.origin);
    res.headers.set("Vary", "Origin");
  }
  if (isProd) {
    res.headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
  return res;
}

export const config = {
  // Everything except the image optimizer and favicon — including dotted
  // paths and _next/static, so probe paths (.env, backup.zip, *.js.map)
  // hit the blocker above and every response carries security headers.
  // (The previous static-extension exclusion let dotted probes skip
  // middleware entirely.)
  matcher: ["/((?!_next/image|favicon.ico).*)"],
};
