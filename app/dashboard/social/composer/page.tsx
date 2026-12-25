"use client";

/**
 * Social composer: one caption, many platforms — with per-platform preview
 * and validation, templates, media (Cloudinary upload or public URL), the
 * guardian-consent checklist, and draft / submit / publish / schedule
 * actions. Teachers save drafts and submit for approval; only admins
 * publish or schedule (enforced again server-side).
 */
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, Copy, Save, Send, Share2, Trash2, Upload } from "lucide-react";
import {
  Alert,
  Button,
  Card,
  FormField,
  Input,
  Select,
  StatusPill,
  Textarea,
} from "@/components/ui";
import { SocialGate, SocialHeader } from "@/components/social/social-ui";
import {
  deleteDraft,
  fetchAccounts,
  listPosts,
  postAction,
  saveDraft,
  uploadSocialMedia,
  type AccountStatus,
} from "@/components/social/social-client";
import {
  PLATFORM_IDS,
  PLATFORMS,
  SOCIAL_TEMPLATES,
  captionForPlatform,
  consentGate,
  renderTemplate,
  validateScheduleTime,
  type PostStatus,
  validateCaption,
  whatsappShareUrl,
  type ConsentChecklist,
  type PlatformId,
  type SocialMedia,
} from "@/lib/social";

export default function SocialComposerPage() {
  return (
    <SocialGate>
      {({ isAdmin }) => (
        <Suspense fallback={<p role="status" className="text-sm text-muted">Loading…</p>}>
          <Composer isAdmin={isAdmin} />
        </Suspense>
      )}
    </SocialGate>
  );
}

function Composer({ isAdmin }: { isAdmin: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("post") ?? undefined;

  const [accounts, setAccounts] = useState<AccountStatus[]>([]);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [media, setMedia] = useState<SocialMedia[]>([]);
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaType, setMediaType] = useState<"image" | "video">("image");
  const [platforms, setPlatforms] = useState<PlatformId[]>(["facebook"]);
  const [consent, setConsent] = useState<ConsentChecklist>({});
  const [scheduleAt, setScheduleAt] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [templateValues, setTemplateValues] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [loaded, setLoaded] = useState(!editId);
  const [loadedStatus, setLoadedStatus] = useState<PostStatus | null>(null);
  const [loadedSnapshot, setLoadedSnapshot] = useState("");
  const [appliedTemplateId, setAppliedTemplateId] = useState("");
  const [titleDirty, setTitleDirty] = useState(false);
  const [textDirty, setTextDirty] = useState(false);

  useEffect(() => {
    fetchAccounts()
      .then((r) => setAccounts(r.accounts))
      .catch(() => setAccounts([]));
  }, []);

  useEffect(() => {
    if (!editId) return;
    listPosts(isAdmin)
      .then((posts) => {
        const post = posts.find((p) => p.id === editId);
        if (!post) {
          setError("That post could not be found (it may belong to another teacher).");
          return;
        }
        setTitle(post.title ?? "");
        setText(post.text);
        setLink(post.link ?? "");
        setMedia(post.media);
        setPlatforms(post.platforms.length ? post.platforms : ["facebook"]);
        setConsent(post.consent);
        setLoadedStatus(post.status);
        setLoadedSnapshot(
          JSON.stringify({
            text: post.text,
            title: post.title ?? "",
            link: post.link ?? "",
            media: post.media,
            platforms: post.platforms.length ? post.platforms : ["facebook"],
            consent: post.consent,
          })
        );
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the post."))
      .finally(() => setLoaded(true));
  }, [editId, isAdmin]);

  const input = useMemo(
    () => ({ text, title, link, media }),
    [text, title, link, media]
  );
  const validations = useMemo(
    () => platforms.map((p) => validateCaption(p, input)),
    [platforms, input]
  );
  const gate = useMemo(() => consentGate({ media, consent }), [media, consent]);
  const hasErrors = validations.some((v) => !v.ok);
  const onlyWhatsapp = platforms.length > 0 && platforms.every((p) => p === "whatsapp");

  const accountFor = useCallback(
    (p: PlatformId) => accounts.find((a) => a.platform === p),
    [accounts]
  );

  function togglePlatform(p: PlatformId, checked: boolean) {
    setPlatforms((cur) => (checked ? [...cur, p] : cur.filter((x) => x !== p)));
  }

  function applyTemplate(id = templateId, values = templateValues) {
    const tpl = SOCIAL_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    const rendered = renderTemplate(tpl, values);
    setTitle(rendered.title);
    setText(rendered.text);
    setTitleDirty(false);
    setTextDirty(false);
    setAppliedTemplateId(id);
    setNotice(
      rendered.missing.length > 0
        ? `Template inserted. Fill in: ${rendered.missing.join(", ")} — the caption and previews update as you type.`
        : "Template inserted — review before posting."
    );
  }

  /** Placeholder edits re-render the caption/preview live (until the
   *  title/caption is edited by hand, which then wins). */
  function onTemplateValue(key: string, value: string) {
    const values = { ...templateValues, [key]: value };
    setTemplateValues(values);
    const tpl = SOCIAL_TEMPLATES.find((t) => t.id === appliedTemplateId);
    if (!tpl) return;
    const rendered = renderTemplate(tpl, values);
    if (!titleDirty) setTitle(rendered.title);
    if (!textDirty) setText(rendered.text);
  }

  async function onUpload(file: File | undefined) {
    if (!file) return;
    setBusy("upload");
    setError("");
    try {
      const uploaded = await uploadSocialMedia(file);
      setMedia((cur) => [...cur, uploaded]);
      setNotice("Media uploaded and attached.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy("");
    }
  }

  function addMediaUrl() {
    const url = mediaUrl.trim();
    if (!url) return;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
        throw new Error("bad protocol");
    } catch {
      setError("Media URL must be a public http(s) URL.");
      return;
    }
    setMedia((cur) => [...cur, { type: mediaType, url }]);
    setMediaUrl("");
    setError("");
  }

  /** Persist before a server action — but if nothing changed since load,
   *  skip the write entirely so an approved/scheduled post keeps its
   *  status and schedule instead of being reset to draft. A real edit
   *  returns the post to draft (approval no longer covers new content). */
  async function persist(): Promise<{ id: string; changed: boolean }> {
    const snapshot = JSON.stringify({ text, title, link, media, platforms, consent });
    if (editId && loadedSnapshot && snapshot === loadedSnapshot)
      return { id: editId, changed: false };
    const id = await saveDraft({ text, title, link, media, platforms, consent }, editId);
    setLoadedSnapshot(snapshot);
    if (editId) setLoadedStatus("draft");
    return { id, changed: true };
  }

  async function run(kind: "draft" | "submit" | "publish" | "schedule") {
    setBusy(kind);
    setError("");
    setNotice("");
    try {
      if (platforms.length === 0) throw new Error("Select at least one platform.");
      if (kind !== "draft") {
        if (hasErrors)
          throw new Error("Fix the platform validation errors below first.");
        if (!gate.ok) throw new Error(gate.blockers.join(" "));
        if ((kind === "publish" || kind === "schedule") && onlyWhatsapp)
          throw new Error(
            "WhatsApp cannot be posted automatically. Use Copy / Share to WhatsApp instead."
          );
        if (kind === "schedule") {
          const check = validateScheduleTime(
            scheduleAt ? new Date(scheduleAt).toISOString() : null
          );
          if (!check.ok) throw new Error(check.error);
        }
      }
      const { id, changed } = await persist();
      if (
        changed &&
        loadedStatus &&
        ["approved", "scheduled", "pending_approval"].includes(loadedStatus) &&
        kind === "draft"
      ) {
        setNotice(
          "Saved as draft. Editing returned the post to draft, so it needs approval again before publishing."
        );
        return;
      }
      if (kind === "draft") {
        setNotice("Draft saved.");
        if (!editId) router.replace(`/dashboard/social/composer?post=${id}`);
      } else if (kind === "submit") {
        await postAction(id, "submit_for_approval");
        setNotice("Submitted for admin approval.");
        router.push("/dashboard/social");
      } else if (kind === "publish") {
        const post = await postAction(id, "publish_now");
        setNotice(`Publish finished: post is ${post.status.replace(/_/g, " ")}.`);
        router.push("/dashboard/social");
      } else {
        await postAction(id, "schedule", new Date(scheduleAt).toISOString());
        setNotice("Post scheduled. A daily cron run publishes due posts, so it can go out up to a day after the chosen time.");
        router.push("/dashboard/social/calendar");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusy("");
    }
  }

  async function removeDraft() {
    if (!editId || !window.confirm("Delete this draft?")) return;
    setBusy("delete");
    try {
      await deleteDraft(editId);
      router.push("/dashboard/social");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed.");
      setBusy("");
    }
  }

  async function copyForWhatsapp() {
    const body = link && !text.includes(link) ? `${text}\n${link}` : text;
    await navigator.clipboard.writeText(body).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const selectedTemplate = SOCIAL_TEMPLATES.find((t) => t.id === templateId);

  if (!loaded) return <p role="status" className="text-sm text-muted">Loading post…</p>;

  return (
    <div className="space-y-6">
      <SocialHeader
        title={editId ? "Edit post" : "Compose post"}
        description={
          isAdmin
            ? "Write once, preview per platform, then publish now or schedule."
            : "Write a draft and submit it for admin approval."
        }
      />
      {error && <Alert type="error" message={error} />}
      {notice && <Alert type="success" message={notice} />}
      {loadedStatus && loadedStatus !== "draft" && (
        <Alert
          type="info"
          message={`This post is ${loadedStatus.replace(/_/g, " ")}. Publishing/scheduling without changes keeps that state; editing the content returns it to draft for re-approval.`}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <Card className="space-y-4 p-4">
            <h2 className="text-base font-bold tracking-tight text-on-surface">Template</h2>
            <div className="flex flex-wrap items-end gap-2">
              <FormField label="Start from a template" className="min-w-56 flex-1">
                <Select
                  value={templateId}
                  onChange={(e) => {
                    setTemplateId(e.target.value);
                    if (e.target.value) applyTemplate(e.target.value);
                    else setAppliedTemplateId("");
                  }}
                >
                  <option value="">No template</option>
                  {SOCIAL_TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} ({t.category})
                    </option>
                  ))}
                </Select>
              </FormField>
              <Button variant="ghost" disabled={!templateId} onClick={() => applyTemplate()}>
                Insert template
              </Button>
            </div>
            {selectedTemplate && (
              <div className="grid gap-3 sm:grid-cols-2">
                {selectedTemplate.placeholders.map((key) => (
                  <FormField key={key} label={key.replace(/_/g, " ")}>
                    <Input
                      value={templateValues[key] ?? ""}
                      onChange={(e) => onTemplateValue(key, e.target.value)}
                      placeholder={`{{${key}}}`}
                    />
                  </FormField>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-4 p-4">
            <h2 className="text-base font-bold tracking-tight text-on-surface">Post</h2>
            <FormField
              label="Title (YouTube/TikTok/LinkedIn article)"
              hint="Optional for most platforms; YouTube falls back to the first line."
            >
              <Input
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setTitleDirty(true);
                }}
                maxLength={200}
              />
            </FormField>
            <FormField label="Caption / text" required>
              <Textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setTextDirty(true);
                }}
                rows={7}
                placeholder="Write the announcement…"
                aria-describedby="caption-counts"
              />
            </FormField>
            <p id="caption-counts" className="text-xs text-muted" aria-live="polite">
              {validations.length === 0
                ? "Select a platform to see character limits."
                : validations
                    .map(
                      (v) =>
                        `${PLATFORMS[v.platform].label}: ${v.charCount}/${v.charLimit}`
                    )
                    .join(" · ")}
            </p>
            <FormField label="Link (optional)">
              <Input
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="https://school.example/admissions"
                inputMode="url"
              />
            </FormField>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-on-surface-v2">Media</h3>
              {media.length > 0 && (
                <ul className="space-y-1">
                  {media.map((m, i) => (
                    <li
                      key={`${m.url}-${i}`}
                      className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface-muted px-3 py-2 text-xs"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">
                          <span className="font-semibold">{m.type}</span> · {m.url}
                        </span>
                        {m.type === "image" && (
                          <Input
                            value={m.alt_text ?? ""}
                            maxLength={300}
                            placeholder="Alt text: describe this image for screen readers"
                            aria-label={`Alt text for image ${i + 1}`}
                            className="mt-2"
                            onChange={(e) => setMedia((cur) => cur.map((x, xi) => xi === i ? { ...x, alt_text: e.target.value } : x))}
                          />
                        )}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove media ${i + 1}`}
                        onClick={() => setMedia((cur) => cur.filter((_, x) => x !== i))}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <FormField label="Upload photo/video" className="min-w-48 flex-1">
                  <Input
                    type="file"
                    accept="image/*,video/*"
                    disabled={busy === "upload"}
                    onChange={(e) => onUpload(e.target.files?.[0])}
                  />
                </FormField>
                {busy === "upload" && (
                  <span role="status" className="inline-flex items-center gap-1 text-sm text-muted">
                    <Upload className="h-4 w-4 animate-pulse" aria-hidden="true" /> Uploading…
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <FormField label="…or paste a public media URL" className="min-w-56 flex-1">
                  <Input
                    value={mediaUrl}
                    onChange={(e) => setMediaUrl(e.target.value)}
                    placeholder="https://…/photo.jpg"
                    inputMode="url"
                  />
                </FormField>
                <FormField label="Type">
                  <Select
                    value={mediaType}
                    onChange={(e) => setMediaType(e.target.value as "image" | "video")}
                  >
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                  </Select>
                </FormField>
                <Button variant="ghost" onClick={addMediaUrl}>
                  Attach URL
                </Button>
              </div>
              <p className="text-xs text-muted">
                Media must be publicly reachable: Meta/TikTok fetch the URL, and the
                server downloads it for YouTube/X/LinkedIn uploads (128 MB limit).
              </p>
            </div>
          </Card>

          <Card className="space-y-3 p-4">
            <h2 className="text-base font-bold tracking-tight text-on-surface">
              Guardian-consent checklist
              {media.length > 0 && (
                <span className="ml-2 align-middle">
                  <StatusPill tone="warning">required — media attached</StatusPill>
                </span>
              )}
            </h2>
            <p className="text-sm text-muted">
              Required before a post can be submitted, approved, scheduled or published.
              Never post identifiable students without guardian consent on file.
            </p>
            {media.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-on-surface-v2">
                  Does the attached media show identifiable students?
                </legend>
                {(
                  [
                    [false, "No identifiable students are shown"],
                    [true, "Yes, identifiable students are shown"],
                  ] as const
                ).map(([value, label]) => (
                  <label key={label} className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="identifiable"
                      className="h-4 w-4 accent-teal-700"
                      checked={consent.identifiable_students === value}
                      onChange={() =>
                        setConsent((c) => ({ ...c, identifiable_students: value }))
                      }
                    />
                    {label}
                  </label>
                ))}
                {consent.identifiable_students && (
                  <label className="flex min-h-11 items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-teal-700"
                      checked={Boolean(consent.guardian_consent_confirmed)}
                      onChange={(e) =>
                        setConsent((c) => ({
                          ...c,
                          guardian_consent_confirmed: e.target.checked,
                        }))
                      }
                    />
                    <span>
                      Guardian consent is on file for <strong>every</strong> identifiable
                      student shown. <span aria-hidden="true">*</span>
                    </span>
                  </label>
                )}
              </fieldset>
            )}
            <label className="flex min-h-11 items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-teal-700"
                checked={Boolean(consent.no_sensitive_info)}
                onChange={(e) =>
                  setConsent((c) => ({ ...c, no_sensitive_info: e.target.checked }))
                }
              />
              <span>
                The post contains no sensitive information (marks, health, discipline or
                private contact details). <span aria-hidden="true">*</span>
              </span>
            </label>
            <label className="flex min-h-11 items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-teal-700"
                checked={Boolean(consent.caption_approved)}
                onChange={(e) =>
                  setConsent((c) => ({ ...c, caption_approved: e.target.checked }))
                }
              />
              <span>
                Names and details in the caption are approved for public posting.{" "}
                <span aria-hidden="true">*</span>
              </span>
            </label>
            {!gate.ok && (
              <Alert type="warning" message={gate.blockers.join(" ")} />
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="space-y-3 p-4">
            <h2 className="text-base font-bold tracking-tight text-on-surface">Platforms</h2>
            <ul className="space-y-2">
              {PLATFORM_IDS.map((p) => {
                const account = accountFor(p);
                const checked = platforms.includes(p);
                return (
                  <li key={p}>
                    <label className="flex min-h-11 items-center gap-3 rounded-md border border-border px-3 py-2 text-sm">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-teal-700"
                        checked={checked}
                        onChange={(e) => togglePlatform(p, e.target.checked)}
                      />
                      <span className="font-medium text-on-surface">{PLATFORMS[p].label}</span>
                      <span className="ml-auto">
                        {p === "whatsapp" ? (
                          <StatusPill tone="warning">manual copy/share</StatusPill>
                        ) : account?.connected ? (
                          <StatusPill tone="success" dot>
                            {account.displayName ?? "connected"}
                          </StatusPill>
                        ) : account?.configured ? (
                          <StatusPill tone="info">not connected</StatusPill>
                        ) : (
                          <StatusPill tone="neutral">not configured</StatusPill>
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-muted">
              Posts to not-connected platforms fail honestly with a “not connected”
              result — connect accounts on the Accounts tab first.
            </p>
          </Card>

          <section aria-label="Per-platform preview" className="space-y-3">
            <h2 className="text-base font-bold tracking-tight text-on-surface">Preview & validation</h2>
            {validations.length === 0 && (
              <p className="text-sm text-muted">Select at least one platform.</p>
            )}
            {validations.map((v) => (
              <Card key={v.platform} className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-medium text-on-surface">
                    {PLATFORMS[v.platform].label}
                  </h3>
                  <StatusPill tone={v.ok ? "success" : "error"}>
                    {v.charCount}/{v.charLimit} chars
                    {v.hashtagCount > 0 && ` · ${v.hashtagCount} hashtags`}
                  </StatusPill>
                </div>
                <p className="whitespace-pre-wrap rounded-md bg-surface-muted p-3 text-sm text-on-surface-v2">
                  {captionForPlatform(v.platform, input) || "(empty caption)"}
                  {PLATFORMS[v.platform].capabilities.publishLink && link.trim() && (
                    <span className="mt-1 block text-primary underline">{link.trim()}</span>
                  )}
                  {media.length > 0 && (
                    <span className="mt-1 block text-xs text-muted">
                      [{media.map((m) => m.type).join(", ")} attached]
                    </span>
                  )}
                </p>
                {v.errors.map((e) => (
                  <p key={e} role="alert" className="text-sm text-rose-700 dark:text-rose-300">
                    {e}
                  </p>
                ))}
                {v.warnings.map((w) => (
                  <p key={w} className="text-sm text-amber-700 dark:text-amber-300">
                    {w}
                  </p>
                ))}
              </Card>
            ))}
          </section>

          {platforms.includes("whatsapp") && (
            <Card className="space-y-2 p-4">
              <h2 className="text-base font-bold tracking-tight text-on-surface">WhatsApp (manual)</h2>
              <p className="text-sm text-muted">
                WhatsApp has no Channel publishing API, so this cannot be posted
                automatically. Copy the text or open WhatsApp share, then paste it
                into the school Channel/group yourself. WhatsApp Business messaging
                is 1:1/template messaging — it is not broadcast posting.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" onClick={copyForWhatsapp}>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  {copied ? "Copied" : "Copy text"}
                </Button>
                <a
                  href={whatsappShareUrl(text, link || undefined)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-surface px-4 py-2.5 text-sm font-medium text-on-surface-v2 transition-colors hover:bg-surface-muted"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" /> Share to WhatsApp
                </a>
              </div>
            </Card>
          )}

          <Card className="space-y-3 p-4">
            <h2 className="text-base font-bold tracking-tight text-on-surface">Actions</h2>
            {isAdmin && (
              <FormField
                label="Schedule for (admin)"
                hint="Published by a daily cron run, so it can go out up to a day after this time. Times are your local time."
              >
                <Input
                  type="datetime-local"
                  value={scheduleAt}
                  onChange={(e) => setScheduleAt(e.target.value)}
                />
              </FormField>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" loading={busy === "draft"} onClick={() => run("draft")}>
                <Save className="h-4 w-4" aria-hidden="true" /> Save draft
              </Button>
              <Button
                variant={isAdmin ? "ghost" : "primary"}
                loading={busy === "submit"}
                onClick={() => run("submit")}
              >
                <Send className="h-4 w-4" aria-hidden="true" /> Submit for approval
              </Button>
              {isAdmin && (
                <>
                  <Button loading={busy === "publish"} onClick={() => run("publish")}>
                    <Send className="h-4 w-4" aria-hidden="true" /> Publish now
                  </Button>
                  <Button
                    variant="ghost"
                    loading={busy === "schedule"}
                    onClick={() => run("schedule")}
                  >
                    <CalendarClock className="h-4 w-4" aria-hidden="true" /> Schedule
                  </Button>
                </>
              )}
              {editId &&
                loadedStatus &&
                (isAdmin
                  ? ["draft", "pending_approval", "failed", "partial"].includes(loadedStatus)
                  : ["draft", "pending_approval"].includes(loadedStatus)) && (
                <Button variant="danger" loading={busy === "delete"} onClick={removeDraft}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete draft
                </Button>
              )}
            </div>
            {!isAdmin && (
              <p className="text-xs text-muted">
                Teachers can save drafts and submit them; an admin approves and
                publishes or schedules.
              </p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
