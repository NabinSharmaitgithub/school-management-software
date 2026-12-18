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
