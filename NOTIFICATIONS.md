# SMS + Push Notifications — Setup

In-app alerts, Firebase Cloud Messaging (FCM) web push, and SMS for
absence, fee, results, broadcast and leave events. Everything degrades
honestly: with nothing configured, events queue in the
`notification_outbox` collection and the delivery log records
`not_configured` — the app never claims a message was sent when it wasn't.

## How it works

```
trigger (attendance save, invoice generation, publish, broadcast, leave)
  → client writes notification_outbox/{dedupe-id}   (Firestore rules scope who)
  → POST /api/notifications/dispatch                (verifies ID token + role)
  → server resolves recipients, writes per-recipient inbox docs,
    sends FCM push + SMS, logs every attempt in notification_deliveries
```

- **Inbox**: `notifications` docs are per-recipient, written by the server
  only. The bell shows your own unread count; mark read/all, deep links.
- **Dedupe**: deterministic ids per event + recipient + channel, so
  re-saving attendance or re-publishing results never double-sends.
- **Opt-outs**: per-user preferences (My Account → Notifications) and
  school-wide switches (Admin Settings → Notifications) are both honoured
  server-side. Broadcast SMS is opt-in per message because it costs money.
- **Guardian phone**: in this data model the phone on the **student
  record** is the guardian contact number used for SMS. Keep it current.
  Staff SMS uses the phone on the staff record.
- **Secrets** live only in server environment variables — never in
  Firestore, never `NEXT_PUBLIC_`, never committed.

## What works with no configuration

- Notification Centre UI, preferences, admin panel, template previews.
- Triggers queue events in the outbox (visible to admins) instead of
  failing the attendance/invoice save that triggered them.
- Once the service account is set, queued events can be dispatched and
  in-app inbox alerts start working even before push/SMS are configured.

## 1. Firebase service account (required for any dispatch)

The server needs it to resolve recipients across collections, write inbox
+ delivery docs, and call FCM.

1. Firebase Console → Project settings → **Service accounts** →
   *Generate new private key*. This downloads a JSON file — treat it like
   a password.
2. Set **one** of these in your hosting env (Vercel → Project → Settings →
   Environment Variables), then redeploy:
   - `FIREBASE_SERVICE_ACCOUNT_JSON` — the whole JSON, pasted as one line
     (raw or base64 both work), **or**
   - `FIREBASE_SERVICE_ACCOUNT_EMAIL` + `FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY`
     (the `client_email` / `private_key` fields; keep the `\n` escapes).
3. Optional: `FIREBASE_PROJECT_ID` overrides the project id (otherwise
   taken from the service account / `NEXT_PUBLIC_FIREBASE_PROJECT_ID`).

## 2. Web push (FCM)

1. Firebase Console → Project settings → **Cloud Messaging** tab.
   Make sure the Firebase Cloud Messaging API (V1) is enabled.
2. Under **Web configuration → Web Push certificates**, generate a key
   pair. Copy the public key into `NEXT_PUBLIC_FIREBASE_VAPID_KEY`.
3. The `NEXT_PUBLIC_FIREBASE_*` web config (Project settings → Your apps →
   Web app) must also be set — push needs `apiKey`, `messagingSenderId`
   and `appId`. These are public identifiers, not secrets.
4. Set `NEXT_PUBLIC_APP_URL` to the deployed HTTPS origin
   (e.g. `https://your-school.vercel.app`) so push clicks deep-link.
5. Redeploy. Users enable push from the dashboard prompt or
   My Account → Notifications — permission is only requested on that tap,
   never on page load. Push requires HTTPS; on iPhone/iPad the portal must
   be added to the Home Screen first (iOS 16.4+).

Tokens are stored per user/device in `device_tokens` (own-user rules),
removed on sign-out, and pruned automatically when FCM reports them
invalid.

## 3. SMS provider (pick one)

Set `SMS_PROVIDER` to `sparrow`, `aakash`, `twilio` or `generic`
(if unset, the first fully-configured provider in that order is used).

### Sparrow SMS (Nepal)
1. Sign up at sparrowsms.com, buy credits, and get your **sender ID
   approved** (the `from` identity recipients see).
2. Set `SPARROW_SMS_TOKEN` and `SPARROW_SMS_FROM` (approved sender ID).
3. API used: `POST https://api.sparrowsms.com/v2/sms/` (form:
   `token`, `from`, `to` = 10-digit local number, `text`) —
   docs: https://docs.sparrowsms.com/sms/outgoing_sendsms/

### Aakash SMS (Nepal)
1. Sign up at aakashsms.com and get your auth token from the dashboard.
2. Set `AAKASH_SMS_AUTH_TOKEN`.
3. API used: `POST https://sms.aakashsms.com/sms/v3/send` (form:
   `auth_token`, `to`, `text`). **Verify this endpoint/response shape
   against your account's current docs before relying on it** — Aakash
   has published newer API versions; if yours differs, use the generic
   provider or update `lib/server/notifications.ts`.

### Twilio (international)
Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
(E.164). Note Twilio pricing/registration rules for Nepal numbers.

### Generic HTTP provider
For any other gateway: set `SMS_GENERIC_URL` and `SMS_GENERIC_API_KEY`
(optional `SMS_GENERIC_FROM`). The server POSTs JSON
`{ "to": "+97798…", "text": "…", "from": "…" }` with
`Authorization: Bearer <key>` and treats any 2xx as accepted.

### SMS cost notes
- Billed per **segment**: 160 chars for English (GSM-7), 70 for Nepali
  (Unicode); longer messages split at 153/67. Templates are written to
  fit one segment; the broadcast composer shows the segment count.
- Cost per event ≈ recipients × segments × your provider's per-segment
  rate. A whole-school SMS broadcast is the expensive case — the UI makes
  it an explicit opt-in with a cost warning.
- `SMS_MAX_PER_DISPATCH` (default 500) caps SMS sends per dispatch as a
  runaway-cost guard; excess is logged `skipped_cap`.

## 4. Fee reminders cron

Due-soon (within 3 days) and overdue (weekly, not daily) fee reminders
run from `GET/POST /api/notifications/cron`:

1. Set `CRON_SECRET` to a long random string.
2. `vercel.json` already schedules a daily Vercel Cron (03:15 UTC ≈
   09:00 Asia/Kathmandu); Vercel sends `Authorization: Bearer $CRON_SECRET`
   automatically when the env var exists. Any external scheduler can call
   the same endpoint with that header.
3. Admins can also run reminders immediately from
   Admin Settings → Notifications → *Run fee reminders now*.

Without `CRON_SECRET` the endpoint is disabled (503).

## 5. Deploy order

1. Deploy the updated `firestore.rules` (Firebase Console → Firestore →
   Rules, or `firebase deploy --only firestore:rules`). New collections:
   `notification_outbox`, `notification_deliveries`, `device_tokens`,
   `notification_preferences`; `notifications` becomes per-recipient
   (legacy global docs stay readable). Provision `users/{uid}` records
   first, as in FIREBASE_SETUP.md.
2. Set env vars (above) in the host and redeploy the app.
3. Admin Settings → Notifications should show each provider
   **configured**. Send a test to yourself (push, then SMS).
4. Mark a test student absent and confirm inbox + delivery log entries.

## Triggers reference

| Event | Recipients | Channels | Dedupe |
|---|---|---|---|
| Student marked absent | Guardian + student accounts | in-app, push, SMS | student + date |
| Fee invoice generated | Guardian + student | in-app, push, SMS | invoice id |
| Fee due soon / overdue | Guardian + student | in-app, push, SMS | invoice + due date (+weekly bucket) |
| Results published | Guardian + student | in-app, push, SMS | student + exam term |
| Broadcast | Targeted classes/roles | in-app, push, SMS opt-in | broadcast id |
| Leave approved/rejected | Staff member | in-app, push, SMS | leave id + decision |

Teachers may trigger attendance/results/class broadcasts; fee and leave
triggers are admin-only so SMS spend stays controlled. Notification
failures never block the underlying save.

## Privacy notes

Device tokens, phone numbers and delivery logs are personal data — see
the Privacy Policy page. Delivery logs mask phone numbers and are
admin-read only. Respect opt-outs: a user who turns SMS off in
My Account must not be texted; the server enforces this.
