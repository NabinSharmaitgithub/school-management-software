import { describe, expect, it } from "vitest";
import { isProbePath } from "./probe-paths";

describe("isProbePath — scanner probes are blocked", () => {
  const probes = [
    // env / secrets
    "/.env",
    "/.env.local",
    "/.env.production",
    "/.ENV",
    "/.env/",
    "/.env.",
    "/app/.env",
    // WordPress / CMS
    "/wp-admin",
    "/wp-admin/",
    "/WP-LOGIN.PHP",
    "/wp-content/uploads/shell.php",
    "/xmlrpc.php",
    "/phpmyadmin/index.php",
    // scripts / backdoors
    "/shell.php",
    "/uploads/avatar.php",
    "/index.asp",
    "/page.aspx",
    "/x.jsp",
    // git / CI metadata
    "/.git/config",
    "/.git/HEAD",
    "/.svn/entries",
    // debug / server info
    "/phpinfo.php",
    "/server-status",
    "/actuator/env",
    "/_next/build-manifest.json",
    "/_next/static/chunks/main.js.map",
    // backups / config
    "/backup.sql",
    "/site.zip",
    "/config.php.bak",
    "/web.config",
    "/debug.log",
    // cloud / SSH credentials
    "/.aws/credentials",
    "/.ssh/id_rsa",
    "/id_rsa",
    "/id_ed25519.pub",
    "/server.pem",
    // traversal / tricky encodings
    "/../.env",
    "/dashboard/../../.env",
    "/%2e%2e/.env",
    "/%252e%252e/.env", // double-encoded
    "/..%2f.env",
    "/..\\.env",
    "/.env%00.png",
    "/wp-admin;/",
    "/.git%2fconfig",
  ];
  it.each(probes)("blocks %s", (p) => expect(isProbePath(p)).toBe(true));
});

describe("isProbePath — legitimate paths pass", () => {
  const legit = [
    "/",
    "/dashboard",
    "/dashboard/students",
    "/dashboard/students/john.doe",
    "/dashboard/fees",
    "/dashboard/social/composer",
    "/api/notifications/dispatch",
    "/api/social/callback/facebook",
    "/forgot-password",
    "/privacy-policy",
    "/firebase-messaging-sw.js",
    "/icon-192.png",
    "/favicon.ico",
    "/_next/static/chunks/main-abc123.js",
    "/_next/static/css/app.css",
    "/_next/image?url=%2Ficon-192.png&w=64&q=75",
    "/.well-known/security.txt",
  ];
  it.each(legit)("allows %s", (p) => expect(isProbePath(p)).toBe(false));
});
