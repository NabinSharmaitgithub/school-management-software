import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomBytes } from "crypto";
import {
  PLATFORMS,
  SOCIAL_TEMPLATES,
  canTransition,
  captionForPlatform,
  consentGate,
  countHashtags,
  duePosts,
  isStalePublishing,
  normalizeSocialPost,
  publishClaimDecision,
  publishablePlatforms,
  renderTemplate,
  selectMetaAccount,
  statusForResults,
  validateCaption,
  validateScheduleTime,
  whatsappShareUrl,
  xWeightedLength,
  type SocialPost,
} from "./social";
import {
  SocialCryptoError,
  decryptToken,
  encryptToken,
  isEncryptionConfigured,
} from "./server/social-crypto";
import {
  assertTikTokPrivacyAllowed,
  fetchPublicHttps,
  isPublicHttpsUrl,
  isPublicIpAddress,
  readBodyWithCap,
  validatePublicHttpsUrl,
} from "./server/social-providers";

describe("capability registry honesty", () => {
  it("WhatsApp can never publish, connect or report analytics", () => {
    const wa = PLATFORMS.whatsapp.capabilities;
    expect(wa.connect).toBe(false);
    expect(wa.publishText).toBe(false);
    expect(wa.publishImage).toBe(false);
    expect(wa.publishVideo).toBe(false);
    expect(wa.publishLink).toBe(false);
    expect(wa.scheduleViaQueue).toBe(false);
    expect(wa.analytics).toBe(false);
    expect(wa.manualShare).toBe(true);
    expect(PLATFORMS.whatsapp.note).toMatch(/no Channel publishing API/i);
    expect(PLATFORMS.whatsapp.note).toMatch(/not broadcast posting/i);
  });

  it("publishablePlatforms excludes WhatsApp", () => {
    expect(publishablePlatforms(["facebook", "whatsapp", "x"])).toEqual(["facebook", "x"]);
  });

  it("Instagram/TikTok/YouTube require media; inbox is not claimed anywhere", () => {
    expect(PLATFORMS.instagram.mediaRequired).toBe(true);
    expect(PLATFORMS.instagram.capabilities.publishText).toBe(false);
    expect(PLATFORMS.tiktok.mediaRequired).toBe(true);
    expect(PLATFORMS.youtube.capabilities.publishImage).toBe(false);
    for (const info of Object.values(PLATFORMS)) expect(info.capabilities.inbox).toBe(false);
  });
});

describe("caption validation", () => {
  it("enforces X 280 weighted characters with URLs counting as 23", () => {
    expect(xWeightedLength("hello https://example.com/a/very/long/path?x=1")).toBe(6 + 23);
    const ok = validateCaption("x", { text: "a".repeat(280) });
    expect(ok.ok).toBe(true);
    expect(ok.remaining).toBe(0);
    const over = validateCaption("x", { text: "a".repeat(281) });
    expect(over.ok).toBe(false);
    expect(over.errors.join(" ")).toMatch(/280/);
  });

  it("counts CJK/emoji double on X", () => {
    expect(xWeightedLength("विद्यालय")).toBeGreaterThan(0);
    expect(xWeightedLength("😀")).toBe(2);
  });

  it("enforces Instagram 2200 chars, 30 hashtags and media requirement", () => {
    const noMedia = validateCaption("instagram", { text: "Hello" });
    expect(noMedia.ok).toBe(false);
    expect(noMedia.errors.join(" ")).toMatch(/requires a photo or video/);

    const tags = Array.from({ length: 31 }, (_, i) => `#tag${i}`).join(" ");
    const tooMany = validateCaption("instagram", {
      text: tags,
      media: [{ type: "image", url: "https://example.com/a.jpg" }],
    });
    expect(tooMany.ok).toBe(false);
    expect(tooMany.hashtagCount).toBe(31);

    const long = validateCaption("instagram", {
      text: "a".repeat(2201),
      media: [{ type: "image", url: "https://example.com/a.jpg" }],
    });
    expect(long.ok).toBe(false);
  });

  it("warns that Instagram/TikTok caption links are not clickable", () => {
    const v = validateCaption("instagram", {
      text: "Admissions open",
      link: "https://school.example/admissions",
      media: [{ type: "image", url: "https://example.com/a.jpg" }],
    });
    expect(v.warnings.join(" ")).toMatch(/not clickable/);
    // Link is appended to the caption for platforms without a link field.
    expect(captionForPlatform("instagram", { text: "Hi", link: "https://x.example" })).toBe(
      "Hi\nhttps://x.example"
    );
    // Facebook takes the link natively, so the caption stays clean.
    expect(captionForPlatform("facebook", { text: "Hi", link: "https://x.example" })).toBe("Hi");
  });

  it("rejects images for YouTube and bad media/link URLs", () => {
    const v = validateCaption("youtube", {
      text: "Assembly",
      media: [{ type: "image", url: "https://example.com/a.jpg" }],
    });
    expect(v.ok).toBe(false);
    const bad = validateCaption("facebook", {
      text: "Hi",
      link: "not a url",
      media: [{ type: "image", url: "ftp://example.com/a.jpg" }],
    });
    expect(bad.ok).toBe(false);
  });

  it("counts hashtags", () => {
    expect(countHashtags("Hello #School #admissions2026 not#atag")).toBe(2);
  });
});

describe("state machine", () => {
  it("allows the approval pipeline and rejects shortcuts", () => {
    expect(canTransition("draft", "pending_approval")).toBe(true);
    expect(canTransition("pending_approval", "approved")).toBe(true);
    expect(canTransition("pending_approval", "draft")).toBe(true); // rejected
    expect(canTransition("approved", "scheduled")).toBe(true);
    expect(canTransition("approved", "queued")).toBe(true);
    expect(canTransition("scheduled", "publishing")).toBe(true);
    expect(canTransition("publishing", "published")).toBe(true);
    expect(canTransition("publishing", "partial")).toBe(true);
    expect(canTransition("partial", "queued")).toBe(true); // retry
    expect(canTransition("failed", "queued")).toBe(true);

    expect(canTransition("pending_approval", "publishing")).toBe(false);
    expect(canTransition("pending_approval", "scheduled")).toBe(false);
    expect(canTransition("published", "draft")).toBe(false);
    expect(canTransition("draft", "published")).toBe(false);
  });

  it("aggregates results honestly (manual WhatsApp is never 'published')", () => {
    expect(
      statusForResults(
        { facebook: { status: "published", external_post_id: "123_456" } },
        ["facebook"]
      )
    ).toBe("published");
    expect(
      statusForResults(
        {
          facebook: { status: "published", external_post_id: "123_456" },
          whatsapp: { status: "manual_required" },
        },
        ["facebook", "whatsapp"]
      )
    ).toBe("partial");
    expect(
      statusForResults({ x: { status: "not_connected" } }, ["x"])
    ).toBe("failed");
    expect(statusForResults({}, ["x"])).toBe("failed");
  });

  it("never counts a published result with an empty/missing post id", () => {
    expect(
      statusForResults({ facebook: { status: "published" } }, ["facebook"])
    ).toBe("failed");
    expect(
      statusForResults(
        { facebook: { status: "published", external_post_id: "  " } },
        ["facebook"]
      )
    ).toBe("failed");
    expect(
      statusForResults(
        {
          facebook: { status: "published", external_post_id: "" },
          x: { status: "published", external_post_id: "tweet-1" },
        },
        ["facebook", "x"]
      )
    ).toBe("partial");
  });

  it("manual_completed resolves a WhatsApp partial", () => {
    expect(
      statusForResults(
        {
          facebook: { status: "published", external_post_id: "1" },
          whatsapp: { status: "manual_completed" },
        },
        ["facebook", "whatsapp"]
      )
    ).toBe("published");
    expect(
      statusForResults({ whatsapp: { status: "manual_completed" } }, ["whatsapp"])
    ).toBe("published");
    expect(canTransition("partial", "published")).toBe(true);
  });

  it("publish claim blocks fresh publishing/published, allows stale recovery", () => {
    const now = new Date("2026-12-18T12:00:00.000Z");
    expect(publishClaimDecision({ status: "approved" }, now).ok).toBe(true);
    expect(publishClaimDecision({ status: "partial" }, now).ok).toBe(true);
    expect(publishClaimDecision({ status: "failed" }, now).ok).toBe(true);
    expect(publishClaimDecision({ status: "published" }, now).ok).toBe(false);
    expect(publishClaimDecision({ status: "pending_approval" }, now).ok).toBe(false);
    const fresh = { status: "publishing" as const, updated_at: "2026-12-18T11:55:00.000Z" };
    const stale = { status: "publishing" as const, updated_at: "2026-12-18T11:30:00.000Z" };
    expect(isStalePublishing(fresh, now)).toBe(false);
    expect(publishClaimDecision(fresh, now).ok).toBe(false);
    expect(isStalePublishing(stale, now)).toBe(true);
    expect(publishClaimDecision(stale, now).ok).toBe(true);
  });

  it("Meta selection is explicit, never first-account fallback", () => {
    const pages = [
      { id: "111", name: "School Page" },
      { id: "222", name: "Personal Page" },
    ];
    expect(selectMetaAccount([pages[0]], undefined, "META_FACEBOOK_PAGE_ID", "Facebook Page")).toBe(pages[0]);
    expect(selectMetaAccount(pages, "222", "META_FACEBOOK_PAGE_ID", "Facebook Page")).toBe(pages[1]);
    expect(() =>
      selectMetaAccount(pages, undefined, "META_FACEBOOK_PAGE_ID", "Facebook Page")
    ).toThrow(/META_FACEBOOK_PAGE_ID/);
    expect(() =>
      selectMetaAccount(pages, "999", "META_FACEBOOK_PAGE_ID", "Facebook Page")
    ).toThrow(/School Page \(111\)/);
  });
});

describe("scheduling", () => {
  const now = new Date("2026-12-18T00:00:00.000Z");
  const post = (id: string, status: SocialPost["status"], at: string | null) =>
    ({ id, status, scheduled_at: at }) as SocialPost;

  it("returns only due scheduled posts, oldest first, bounded", () => {
    const posts = [
      post("future", "scheduled", "2026-12-18T01:00:00.000Z"),
      post("due2", "scheduled", "2026-12-17T23:00:00.000Z"),
      post("due1", "scheduled", "2026-12-17T22:00:00.000Z"),
      post("draft", "draft", "2026-12-17T21:00:00.000Z"),
      post("none", "scheduled", null),
      post("bad", "scheduled", "not-a-date"),
    ];
    expect(duePosts(posts, now).map((p) => p.id)).toEqual(["due1", "due2"]);
    expect(duePosts(posts, now, 1).map((p) => p.id)).toEqual(["due1"]);
  });

  it("validates schedule times", () => {
    expect(validateScheduleTime("2026-12-18T01:00:00.000Z", now).ok).toBe(true);
    expect(validateScheduleTime("2026-12-17T23:00:00.000Z", now).ok).toBe(false);
    expect(validateScheduleTime(null, now).ok).toBe(false);
    expect(validateScheduleTime("garbage", now).ok).toBe(false);
    const tooFar = new Date(now.getTime() + 91 * 24 * 3600 * 1000).toISOString();
    expect(validateScheduleTime(tooFar, now).ok).toBe(false);
  });
});

describe("guardian-consent gate", () => {
  const media = [{ type: "image" as const, url: "https://example.com/a.jpg" }];

  it("requires the identifiable-students answer when media is attached", () => {
    const gate = consentGate({
      media,
      consent: { no_sensitive_info: true, caption_approved: true },
    });
    expect(gate.required).toBe(true);
    expect(gate.ok).toBe(false);
    expect(gate.blockers.join(" ")).toMatch(/identifiable students/);
  });

  it("blocks identifiable students without guardian consent", () => {
    const gate = consentGate({
      media,
      consent: {
        identifiable_students: true,
        guardian_consent_confirmed: false,
        no_sensitive_info: true,
        caption_approved: true,
      },
    });
    expect(gate.ok).toBe(false);
    expect(gate.blockers.join(" ")).toMatch(/guardian consent/);
  });

  it("passes with consent, or with no identifiable students", () => {
    expect(
      consentGate({
        media,
        consent: {
          identifiable_students: true,
          guardian_consent_confirmed: true,
          no_sensitive_info: true,
          caption_approved: true,
        },
      }).ok
    ).toBe(true);
    expect(
      consentGate({
        media,
        consent: {
          identifiable_students: false,
          no_sensitive_info: true,
          caption_approved: true,
        },
      }).ok
    ).toBe(true);
  });

  it("text-only posts still need the sensitive-info and caption checks", () => {
    const gate = consentGate({ media: [], consent: {} });
    expect(gate.required).toBe(false);
    expect(gate.ok).toBe(false);
    expect(gate.blockers).toHaveLength(2);
  });
});

describe("templates", () => {
  it("renders placeholders and reports missing ones", () => {
    const tpl = SOCIAL_TEMPLATES.find((t) => t.id === "admission-open")!;
    const full = renderTemplate(tpl, {
      school_name: "Sunrise School",
      academic_year: "2083",
      classes: "Nursery–Grade 10",
      deadline: "Chaitra 15",
      phone: "01-5551234",
    });
    expect(full.missing).toEqual([]);
    expect(full.text).toContain("Sunrise School");
    expect(full.text).not.toContain("{{");

    const partial = renderTemplate(tpl, { school_name: "Sunrise School" });
    expect(partial.missing).toContain("deadline");
    expect(partial.text).toContain("{{deadline}}");
  });

  it("covers admission, results, events, holidays and notice", () => {
    const categories = new Set(SOCIAL_TEMPLATES.map((t) => t.category));
    for (const c of ["admission", "results", "events", "holidays", "notice"]) {
      expect(categories.has(c as never)).toBe(true);
    }
  });

  it("builds a WhatsApp share URL with the link appended once", () => {
    expect(whatsappShareUrl("Hello", "https://school.example")).toBe(
      `https://wa.me/?text=${encodeURIComponent("Hello\nhttps://school.example")}`
    );
    expect(whatsappShareUrl("See https://school.example", "https://school.example")).toBe(
      `https://wa.me/?text=${encodeURIComponent("See https://school.example")}`
    );
  });
});

describe("token encryption (AES-256-GCM)", () => {
  const original = process.env.SOCIAL_TOKEN_ENCRYPTION_KEY;
  beforeEach(() => {
    process.env.SOCIAL_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  });
  afterEach(() => {
    if (original === undefined) delete process.env.SOCIAL_TOKEN_ENCRYPTION_KEY;
    else process.env.SOCIAL_TOKEN_ENCRYPTION_KEY = original;
  });

  it("round-trips and never stores plaintext", () => {
    const stored = encryptToken("EAAB-secret-token-value", "facebook");
    expect(stored).not.toContain("EAAB-secret-token-value");
    expect(stored.startsWith("v1.")).toBe(true);
    expect(decryptToken(stored, "facebook")).toBe("EAAB-secret-token-value");
    // Random IV: same plaintext encrypts differently each time.
    expect(encryptToken("EAAB-secret-token-value", "facebook")).not.toBe(stored);
  });

  it("binds ciphertext to the platform (AAD)", () => {
    const stored = encryptToken("token-123", "facebook");
    expect(() => decryptToken(stored, "instagram")).toThrow(SocialCryptoError);
  });

  it("rejects tampered ciphertext", () => {
    const stored = encryptToken("token-123", "x");
    const parts = stored.split(".");
    parts[3] = Buffer.from("tampered!!").toString("base64url");
    expect(() => decryptToken(parts.join("."), "x")).toThrow(SocialCryptoError);
  });

  it("fails closed without a valid 32-byte key", () => {
    delete process.env.SOCIAL_TOKEN_ENCRYPTION_KEY;
    expect(isEncryptionConfigured()).toBe(false);
    expect(() => encryptToken("t", "x")).toThrow(SocialCryptoError);
    expect(() => decryptToken("v1.a.b.c", "x")).toThrow(SocialCryptoError);

    process.env.SOCIAL_TOKEN_ENCRYPTION_KEY = Buffer.from("too-short").toString("base64");
    expect(isEncryptionConfigured()).toBe(false);
    expect(() => encryptToken("t", "x")).toThrow(/32 bytes/);
  });
});

describe("SSRF media fetch guards (F-0a3e2a93d7 / F-fff4020336)", () => {
  it("classifies IPv4 public vs private/reserved/special ranges", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "100.63.255.255", "100.128.0.1", "172.15.0.1", "172.32.0.1", "192.0.1.1", "198.17.0.1", "198.20.0.1", "223.255.255.1"])
      expect(isPublicIpAddress(ip), ip).toBe(true);
    for (const ip of [
      "0.0.0.0", "0.1.2.3", "10.0.0.1", "100.64.0.1", "100.127.255.255",
      "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255",
      "192.0.0.1", "192.0.0.255", "192.0.2.1", "192.88.99.1", "192.168.1.1",
      "198.18.0.1", "198.19.255.255", "198.51.100.1", "203.0.113.1",
      "224.0.0.1", "239.255.255.255", "240.0.0.1", "255.255.255.255",
      "999.1.1.1", "not-an-ip", "",
    ])
      expect(isPublicIpAddress(ip), ip).toBe(false);
  });

  it("classifies IPv6 public vs loopback/ULA/link-local/mapped/special", () => {
    for (const ip of ["2606:4700:4700::1111", "2001:4860:4860::8888", "2a00:1450:4000::1"])
      expect(isPublicIpAddress(ip), ip).toBe(true);
    for (const ip of [
      "::", "::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "::ffff:7f00:1",
      "fc00::1", "fd12:3456::1", "fe80::1", "febf::1", "ff02::1",
      "fec0::1", "64:ff9b::a9fe:a9fe", "100::1", "2001::1", "2001:2::1",
      "2001:db8::1", "2001:20::1", "2002:7f00:1::1", "3fff::1",
      "5f00::1", "fe80::1%eth0", "gggg::1",
    ])
      expect(isPublicIpAddress(ip), ip).toBe(false);
  });

  it("literal URL check: https only, no credentials, no private literals", () => {
    expect(isPublicHttpsUrl("https://res.cloudinary.com/x.jpg")).toBe(true);
    expect(isPublicHttpsUrl("https://8.8.8.8/x.jpg")).toBe(true);
    expect(isPublicHttpsUrl("https://[2606:4700:4700::1111]/x.jpg")).toBe(true);
    for (const url of [
      "http://res.cloudinary.com/x.jpg",
      "https://user:pass@res.cloudinary.com/x.jpg",
      "https://localhost/x.jpg",
      "https://foo.localhost/x.jpg",
      "https://printer.local/x.jpg",
      "https://db.internal/x.jpg",
      "https://127.0.0.1/x.jpg",
      "https://0x7f000001/x.jpg",
      "https://2130706433/x.jpg",
      "https://[::1]/x.jpg",
      "https://[::ffff:127.0.0.1]/x.jpg",
      "https://169.254.169.254/latest/meta-data/",
      "not a url",
    ])
      expect(isPublicHttpsUrl(url), url).toBe(false);
  });

  it("DNS validation rejects a name resolving to any non-public address", async () => {
    const mixed = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ];
    await expect(
      validatePublicHttpsUrl("https://media.example.com/x.jpg", mixed)
    ).rejects.toThrow(/public addresses/);
    const v6Private = async () => [{ address: "fd00::1", family: 6 }];
    await expect(
      validatePublicHttpsUrl("https://media.example.com/x.jpg", v6Private)
    ).rejects.toThrow(/public addresses/);
    const empty = async () => [];
    await expect(
      validatePublicHttpsUrl("https://media.example.com/x.jpg", empty)
    ).rejects.toThrow(/public addresses/);
    const boom = async () => {
      throw new Error("NXDOMAIN");
    };
    await expect(
      validatePublicHttpsUrl("https://media.example.com/x.jpg", boom)
    ).rejects.toThrow(/could not be resolved/);
    const ok = async () => [{ address: "93.184.216.34", family: 4 }];
    await expect(
      validatePublicHttpsUrl("https://media.example.com/x.jpg", ok)
    ).resolves.toBeInstanceOf(URL);
  });

  it("redirects are followed manually, re-validated per hop, capped at 3", async () => {
    const publicDns = async () => [{ address: "93.184.216.34", family: 4 }];
    // Redirect to a private literal must be refused before fetching it.
    const toPrivate = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("start")) 
        return new Response(null, { status: 302, headers: { location: "https://169.254.169.254/meta" } });
      throw new Error(`should not fetch ${url}`);
    };
    await expect(
      fetchPublicHttps("https://media.example.com/start.jpg", {
        fetchFn: toPrivate as typeof fetch,
        lookupFn: publicDns,
      })
    ).rejects.toThrow(/public https/);

    // Redirect downgrading to http must be refused.
    const toHttp = async () =>
      new Response(null, { status: 301, headers: { location: "http://media.example.com/x.jpg" } });
    await expect(
      fetchPublicHttps("https://media.example.com/start.jpg", {
        fetchFn: toHttp as typeof fetch,
        lookupFn: publicDns,
      })
    ).rejects.toThrow(/public https/);

    // A public redirect chain within the cap succeeds; manual mode is set.
    const seen: string[] = [];
    const chain = async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.redirect).toBe("manual");
      const url = String(input);
      seen.push(url);
      if (url.endsWith("/a.jpg"))
        return new Response(null, { status: 302, headers: { location: "/b.jpg" } });
      return new Response("bytes", { status: 200 });
    };
    const res = await fetchPublicHttps("https://media.example.com/a.jpg", {
      fetchFn: chain as typeof fetch,
      lookupFn: publicDns,
    });
    expect(res.status).toBe(200);
    expect(seen).toHaveLength(2);

    // Endless redirects stop after 3 hops.
    let calls = 0;
    const loop = async () => {
      calls += 1;
      return new Response(null, {
        status: 302,
        headers: { location: `https://media.example.com/${calls}.jpg` },
      });
    };
    await expect(
      fetchPublicHttps("https://media.example.com/0.jpg", {
        fetchFn: loop as typeof fetch,
        lookupFn: publicDns,
      })
    ).rejects.toThrow(/redirected too many times/);
    expect(calls).toBe(4); // initial + 3 followed redirects
  });

  it("streaming body cap aborts past the limit without full buffering", async () => {
    const chunk = new Uint8Array(1024).fill(1);
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(chunk); // endless body
      },
    });
    await expect(
      readBodyWithCap(new Response(body), 4096)
    ).rejects.toThrow(/128 MB/);
    expect(pulled).toBeLessThan(20); // aborted early, not drained

    const small = new Response(new Uint8Array([1, 2, 3]));
    await expect(readBodyWithCap(small, 4096)).resolves.toEqual(
      Buffer.from([1, 2, 3])
    );
  });
});

describe("TikTok privacy fail-closed (F-b2a640c934)", () => {
  it("refuses when the configured level is not offered", () => {
    expect(() =>
      assertTikTokPrivacyAllowed("SELF_ONLY", ["PUBLIC_TO_EVERYONE"])
    ).toThrow(/Refusing to post/);
    expect(() => assertTikTokPrivacyAllowed("SELF_ONLY", [])).toThrow(
      /Refusing to post/
    );
  });
  it("allows the configured level when offered, or creator-info unreachable", () => {
    expect(() =>
      assertTikTokPrivacyAllowed("SELF_ONLY", ["SELF_ONLY", "PUBLIC_TO_EVERYONE"])
    ).not.toThrow();
    expect(() => assertTikTokPrivacyAllowed("SELF_ONLY", null)).not.toThrow();
  });
});

describe("cron publish claim (F-b36684c8be)", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");
  it("cron requires still scheduled and due at claim time", () => {
    expect(
      publishClaimDecision(
        { status: "scheduled", scheduled_at: "2026-12-20T11:00:00.000Z" },
        now,
        "cron"
      ).ok
    ).toBe(true);
    // Unschedule / edit-back-to-draft after selection: no publish.
    for (const status of ["draft", "pending_approval", "approved", "queued", "partial", "failed"] as const)
      expect(
        publishClaimDecision(
          { status, scheduled_at: "2026-12-20T11:00:00.000Z" },
          now,
          "cron"
        ).ok,
        status
      ).toBe(false);
    // Scheduled but not yet due, or a bogus/missing time: no publish.
    expect(
      publishClaimDecision(
        { status: "scheduled", scheduled_at: "2026-12-20T13:00:00.000Z" },
        now,
        "cron"
      ).ok
    ).toBe(false);
    expect(
      publishClaimDecision({ status: "scheduled", scheduled_at: null }, now, "cron").ok
    ).toBe(false);
    expect(
      publishClaimDecision({ status: "scheduled", scheduled_at: "junk" }, now, "cron").ok
    ).toBe(false);
  });
  it("cron recovers stale publishing but not fresh publishing", () => {
    expect(
      publishClaimDecision(
        { status: "publishing", updated_at: "2026-12-20T11:30:00.000Z" },
        now,
        "cron"
      ).ok
    ).toBe(true);
    expect(
      publishClaimDecision(
        { status: "publishing", updated_at: "2026-12-20T11:55:00.000Z" },
        now,
        "cron"
      ).ok
    ).toBe(false);
  });
  it("admin publish_now may still start from draft", () => {
    expect(publishClaimDecision({ status: "draft" }, now, "admin").ok).toBe(true);
    expect(publishClaimDecision({ status: "draft" }, now).ok).toBe(true);
  });
});

describe("malformed stored post normalisation (F-13a74e8bc1)", () => {
  it("drops unknown platforms, bad media, non-string fields and statuses", () => {
    const post = normalizeSocialPost("p1", {
      text: 42,
      title: null,
      media: [null, "x", { type: "image" }, { type: "exe", url: "https://e/x" },
        { type: "image", url: "https://e/a.jpg", alt_text: 7 }],
      platforms: ["facebook", "unknown", 7, "facebook", null],
      status: "bogus",
      scheduled_at: 123,
      consent: { no_sensitive_info: "yes", caption_approved: true },
      created_by_uid: null,
      created_at: 1700000000,
      updated_at: undefined,
      results: {
        facebook: { status: "published", external_post_id: 9 },
        myspace: { status: "published", external_post_id: "1" },
        x: "nope",
        youtube: { status: "weird" },
      },
      last_error: { msg: "x" },
    });
    expect(post.text).toBe("");
    expect(post.title).toBeUndefined();
    expect(post.media).toEqual([{ type: "image", url: "https://e/a.jpg" }]);
    expect(post.platforms).toEqual(["facebook"]);
    expect(post.status).toBe("draft");
    expect(post.scheduled_at).toBeNull();
    expect(post.consent).toEqual({ caption_approved: true });
    expect(post.created_at).toBe("");
    expect(post.results).toEqual({
      facebook: {
        status: "published",
        external_post_id: undefined,
        url: undefined,
        error: undefined,
        attempted_at: undefined,
        manual_completed_by: undefined,
        manual_completed_at: undefined,
      },
    });
    expect(post.last_error).toBeUndefined();
    // Sorting on created_at can no longer crash on a numeric value.
    expect([post].sort((a, b) => b.created_at.localeCompare(a.created_at))).toHaveLength(1);
  });
  it("handles null / non-object documents", () => {
    for (const raw of [null, undefined, "junk", 7, []])
      expect(normalizeSocialPost("p", raw).status).toBe("draft");
  });
});
