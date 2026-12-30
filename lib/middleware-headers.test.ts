import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";

describe("middleware security headers", () => {
  it("sets CORP + cross-domain policy + core headers", () => {
    const res = middleware(new NextRequest("https://academixgo.vercel.app/"));
    expect(res.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
    expect(res.headers.get("X-Permitted-Cross-Domain-Policies")).toBe("none");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  });
  it("pins API CORS to own origin", () => {
    const res = middleware(new NextRequest("https://academixgo.vercel.app/api/backup"));
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://academixgo.vercel.app");
  });
});
