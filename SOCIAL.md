# Social Media Management

Publish school announcements to Facebook, Instagram, TikTok, YouTube, X and
LinkedIn from the dashboard (`/dashboard/social`), with drafts, teacher →
admin approval, scheduling, a calendar, and honest per-platform status.
WhatsApp is **manual copy/share only** (see below).

Design rules, same as notifications:

- Provider secrets live in **server env vars only** — never Firestore,
  never the client.
- Provider **tokens** are stored in Firestore `social_accounts` (denied to
  every client in `firestore.rules`) **AES-256-GCM encrypted** with
  `SOCIAL_TOKEN_ENCRYPTION_KEY`. There is no plaintext fallback; without the
  key, connect/publish fail closed with a clear error.
- Nothing is faked: unconfigured platforms say which env vars are missing,
  unconnected platforms produce `not_connected` results, and analytics show
  numbers only when a platform actually returned them.
- Publishing happens only in server routes (`/api/social/*`). Clients write
  drafts to `social_posts`; every state change beyond draft/pending-approval
  is server-side and audit-logged to `social_audit_logs`.

## Roles & workflow

| Action | Teacher | Admin |
| --- | --- | --- |
| Save/edit own draft, submit for approval | ✅ | ✅ |
| Approve / reject | ❌ | ✅ |
| Publish now / retry / schedule / unschedule | ❌ | ✅ |
| Connect / disconnect accounts | ❌ | ✅ |
| Analytics | ❌ | ✅ |

Post lifecycle:
`draft → pending_approval → approved → scheduled/queued → publishing →
published | partial | failed`. Admins may publish/schedule their own draft
directly. Retry never re-posts to a platform that already published.
Scheduled posts are dispatched by `GET /api/social/cron`
(`Authorization: Bearer $CRON_SECRET`, same secret as notifications).

**Guardian consent:** whenever media is attached, the author must confirm
whether identifiable students are shown, and — if they are — that guardian
consent is on file for every student shown. The no-sensitive-info and
caption-approved checks are always required. This is enforced in the UI
**and** re-checked server-side before submit/approve/schedule/publish.

## Common server setup (do this first)

1. Firebase service account configured (`FIREBASE_SERVICE_ACCOUNT_JSON` or
   the split pair — same as notifications, see `NOTIFICATIONS.md`).
2. `NEXT_PUBLIC_APP_URL` = the public HTTPS origin, e.g.
   `https://school.example.edu`. OAuth redirect URIs are derived from it:
   `https://school.example.edu/api/social/callback/{platform}`.
   Register that exact URI in every developer app below (per platform).
3. `SOCIAL_TOKEN_ENCRYPTION_KEY` — base64 32-byte key:
   `openssl rand -base64 32`. **Back it up**: losing/rotating it makes stored
   tokens undecryptable (accounts must reconnect; nothing else breaks).
4. `CRON_SECRET` set, and a cron hitting `/api/social/cron` (see Deploy).
5. Deploy the Firestore rules additions for `social_posts`,
   `social_accounts`, `social_oauth_states`, `social_audit_logs`
   (deny-by-default; accounts/states/audit are server-only).

Media: upload in the composer (Cloudinary folder `school`, existing signed
pattern) or paste a public URL. Meta/TikTok fetch the URL themselves, so it
must be publicly reachable; YouTube/X/LinkedIn uploads are downloaded by the
server (public https only, 128 MB cap).

## Per-platform setup

### Facebook Page + Instagram (Meta)

One Meta app covers both; they connect separately so the Page and the IG
account are chosen independently.

1. [developers.facebook.com](https://developers.facebook.com) → create an
   app (type: Business). Add products **Facebook Login** and **Instagram**
   (Instagram API with Facebook Login).
2. Facebook Login → Settings → Valid OAuth Redirect URIs:
   `…/api/social/callback/facebook` and `…/api/social/callback/instagram`.
3. Env: `META_APP_ID`, `META_APP_SECRET`. Optional:
   `META_FACEBOOK_PAGE_ID` / `META_INSTAGRAM_ACCOUNT_ID` to pin which
   Page/IG account is used when the connecting admin manages several;
   `META_GRAPH_API_VERSION` (default `v21.0` — bump as Meta versions roll).
4. The Instagram account must be a **professional** (Business/Creator)
   account **linked to the Facebook Page** (Meta Business Settings →
   Instagram accounts).
5. Permissions requested: `pages_show_list`, `pages_manage_posts`,
   `pages_read_engagement` (Facebook) and additionally `instagram_basic`,
   `instagram_content_publish`, `instagram_manage_insights` (Instagram).
6. **App Review:** while the app is in Development mode only app
   admins/developers/testers can connect — fine for initial setup by the
   school admin who owns the app. To let other staff connect, submit for
   App Review for the permissions above (screencast of the connect +
   publish flow, privacy policy URL, data-deletion instructions) and switch
   the app to Live. Business verification may be required.
7. Tokens: the user token is exchanged for a long-lived token; the stored
   Page token is what publishes. Reconnect if Meta expires/revokes it
   (password change, permission removal).

Capabilities: Facebook text/link/photo/video + Page insights (followers,
impressions, engagements). Instagram photo/Reel only (no text-only posts,
caption links not clickable, 2,200 chars, ≤30 hashtags) + followers/reach.
Inbox/messaging is **not** implemented (extra Messenger permissions).

### TikTok

1. [developers.tiktok.com](https://developers.tiktok.com) → create an app,
   add **Login Kit** and **Content Posting API** products.
2. Redirect URI: `…/api/social/callback/tiktok`.
3. Env: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`. Optional:
   `TIKTOK_PRIVACY_LEVEL` (default `SELF_ONLY`).
4. **Domain/URL verification:** `PULL_FROM_URL` publishing requires the media
   URL's domain (or URL prefix) to be verified in the TikTok app settings.
   If media is on Cloudinary, verify that delivery domain/prefix, or host
   media on a verified school domain.
5. **Audit:** until the app passes TikTok's Content Posting API audit, all
   posts are forced **private (SELF_ONLY)** and limited to the developer's
   own account. After audit approval, set `TIKTOK_PRIVACY_LEVEL=PUBLIC_TO_EVERYONE`.
6. Scopes: `user.info.basic`, `video.publish`, `video.upload`. Access tokens
   last ~24h and are refreshed automatically (refresh token ~365 days).

Capabilities: video + photo posts. No analytics, no inbox.

### YouTube

1. [Google Cloud Console](https://console.cloud.google.com) → project →
   enable **YouTube Data API v3** → OAuth consent screen (External; add the
   school admin as test user while unverified) → Credentials → OAuth client
   (Web application).
2. Redirect URI: `…/api/social/callback/youtube`.
3. Env: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`. Optional:
   `YOUTUBE_PRIVACY_STATUS` (`private` default, `unlisted`, `public`).
4. **Quota:** default 10,000 units/day; one upload costs ~1,600 units
   (≈6 uploads/day). Request a quota increase in the console if needed.
5. **API audit:** uploads from an unaudited project are locked **private**
   regardless of the requested privacy. Complete Google's YouTube API
   compliance audit, then set `YOUTUBE_PRIVACY_STATUS=public`.
6. Scopes: `youtube.upload`, `youtube.readonly` (channel lookup at connect).
   Refresh tokens are stored; access tokens refresh automatically.
7. Videos are uploaded resumable, category Education, title = post title or
   first caption line (≤100 chars), description = caption (+ link).

Capabilities: video upload only. No analytics (YouTube Analytics API needs a
separate scope/audit), no Community posts (no public API).

### X (Twitter)

1. [developer.x.com](https://developer.x.com) → project + app → User
   authentication settings: OAuth 2.0, type **Confidential client**,
   callback `…/api/social/callback/x`.
2. Env: `X_CLIENT_ID`, `X_CLIENT_SECRET`.
3. **API tier:** posting requires a paid tier with write access (Basic or
   above at time of writing; the free tier is effectively read/post-limited
   for the account owner only). Check current pricing/limits before relying
   on it.
4. Scopes: `tweet.read tweet.write users.read media.write offline.access`
   (PKCE S256). Refresh tokens rotate and are re-stored automatically.
5. 280 weighted characters (URLs count as 23). Images upload directly;
   video uses chunked upload + processing poll.

Capabilities: text/link/image/video posts. No analytics (metrics need
higher tiers), no DMs/inbox.

### LinkedIn Page

1. [linkedin.com/developers](https://www.linkedin.com/developers) → create
   an app **associated with the school Page**. Add products **Sign In with
   LinkedIn using OpenID Connect** and **Community Management API**
   (partner approval required for posting as an organization).
2. Redirect URI: `…/api/social/callback/linkedin`.
3. Env: `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`,
   `LINKEDIN_ORGANIZATION_ID` (the numeric Page id from the Page admin URL,
   `linkedin.com/company/{id}/admin`). Optional `LINKEDIN_API_VERSION`
   (default `202411`; LinkedIn versions monthly and sunsets old ones —
   bump when posts start failing with version errors).
4. Scopes: `openid profile email w_organization_social`. The connecting
   admin must be a Page admin. Access tokens last ~60 days; refresh tokens
   are only issued to approved partners, otherwise reconnect when expired.
5. **Partner gate:** without Community Management API approval,
   `w_organization_social` will not be granted and Page posting will fail
   with a permission error. There is no workaround — apply via the
   developer portal.

Capabilities: text/article-link/image/video posts as the organization.
No analytics, no inbox.

### WhatsApp — manual only, by design

**WhatsApp has no Channel publishing API.** There is no official way for
this (or any) app to post to a WhatsApp Channel or broadcast to a group.
The composer therefore offers **Copy text** and **Share to WhatsApp**
(`wa.me` link) so a staff member can paste into the Channel/group
themselves. A post targeting WhatsApp + other platforms ends `partial`
with WhatsApp marked `manual_required` until a human shares it — it is
never reported as published.

**WhatsApp Business (Cloud API) is not broadcast posting.** It sends
1:1/template messages to users who opted in, per-message priced, with
template approval — suitable for parent notifications, not public posts.
It is intentionally not wired into this module; if the school wants parent
messaging, that is a separate notifications channel decision.

## Env var summary

```bash
# Common
SOCIAL_TOKEN_ENCRYPTION_KEY=        # openssl rand -base64 32 (server-only)
NEXT_PUBLIC_APP_URL=                # public HTTPS origin (already used)
CRON_SECRET=                        # already used by notifications cron
FIREBASE_SERVICE_ACCOUNT_JSON=      # already used by notifications

# Meta (Facebook + Instagram)
META_APP_ID=
META_APP_SECRET=
# META_FACEBOOK_PAGE_ID=
# META_INSTAGRAM_ACCOUNT_ID=
# META_GRAPH_API_VERSION=v21.0

# TikTok
TIKTOK_CLIENT_KEY=
TIKTOK_CLIENT_SECRET=
# TIKTOK_PRIVACY_LEVEL=SELF_ONLY    # PUBLIC_TO_EVERYONE after TikTok audit

# YouTube
YOUTUBE_CLIENT_ID=
YOUTUBE_CLIENT_SECRET=
# YOUTUBE_PRIVACY_STATUS=private    # public after Google API audit

# X
X_CLIENT_ID=
X_CLIENT_SECRET=

# LinkedIn
LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=
LINKEDIN_ORGANIZATION_ID=
# LINKEDIN_API_VERSION=202411
```

All of these are server-only secrets except `NEXT_PUBLIC_APP_URL`. Never
prefix a secret with `NEXT_PUBLIC_`, never commit real values.

OAuth redirect URIs to register (replace the origin):

```
https://YOUR-DOMAIN/api/social/callback/facebook
https://YOUR-DOMAIN/api/social/callback/instagram
https://YOUR-DOMAIN/api/social/callback/tiktok
https://YOUR-DOMAIN/api/social/callback/youtube
https://YOUR-DOMAIN/api/social/callback/x
https://YOUR-DOMAIN/api/social/callback/linkedin
```

## Deploy order

1. Merge code + Firestore rules additions + nav entry; deploy rules
   (`firebase deploy --only firestore:rules`) **before** or with the app —
   drafts need the `social_posts` rules, accounts are server-only either way.
2. Set env vars in Vercel (`SOCIAL_TOKEN_ENCRYPTION_KEY` first) and redeploy.
3. Add the cron: `{"path": "/api/social/cron", "schedule": "*/15 * * * *"}`
   in `vercel.json` — note Vercel **Hobby** plans only run crons daily, so
   on Hobby use an external scheduler (e.g. cron-job.org) calling the same
   URL with the `Authorization: Bearer $CRON_SECRET` header every 15 min,
   or accept daily dispatch. Pro plans run `*/15` natively.
4. Create developer apps (above), register redirect URIs, set platform env
   vars, redeploy.
5. Admin connects each account at `/dashboard/social`, publishes a test
   post to each, and confirms it on the platform. Expect TikTok/YouTube
   test posts to be private until their audits pass.
6. Update the privacy policy / children's privacy page to disclose social
   publishing, the platforms used, and the guardian-consent practice.

## Security notes

- Tokens: AES-256-GCM, per-platform AAD, encrypted refresh tokens too;
  `social_accounts`/`social_oauth_states`/`social_audit_logs` are denied to
  all clients; account status API returns names/status only.
- OAuth state: 32-byte random, stored SHA-256-hashed, single-use,
  10-minute expiry, bound to the connecting admin. X uses PKCE S256 with
  the verifier stored encrypted.
- Connect/publish/analytics routes: Firebase ID-token verification +
  provisioned role (same pattern as notifications), same-origin check,
  per-IP and per-user rate limits. Callback is rate-limited and state-gated.
- Server media downloads (YouTube/X/LinkedIn): public https only,
  private/loopback hosts refused, 128 MB cap.
- Every connect/disconnect/transition/publish/cron dispatch writes a
  `social_audit_logs` entry (actor, platform, post, outcome — never tokens).
- Disconnect revokes at the provider where an endpoint exists (Meta,
  TikTok, Google, X) and always deletes the local token. LinkedIn has no
  revoke endpoint for this flow — remove the app under LinkedIn Settings →
  Data privacy → Permitted services.

## Known limits

- One connected account per platform (the school's). Reconnecting replaces it.
- Inbox/comments are not implemented on any platform.
- Analytics: Facebook Page + Instagram only.
- TikTok/YouTube posts stay private until their platform audits pass;
  LinkedIn Page posting needs partner approval; X needs a paid tier;
  Meta needs App Review to go beyond app-role users.
- Scheduled dispatch granularity = cron interval; a post due at 09:05 with
  a 15-minute cron publishes by 09:15.
- Video size cap 128 MB for server-uploaded platforms (YouTube/X/LinkedIn).
