# Firebase Setup — School Management Software

Backend: Firebase Auth (Email/Password + Google) + Cloud Firestore.
Profile photos/logo: Cloudinary, signed by `app/api/cloudinary/sign`.

> **⚠️ Rotate previously committed credentials first.**
> Earlier revisions of this repo committed demo seed-account passwords
> (in `scripts/seed.mjs` and these docs) and the app previously allowed any
> authenticated account to read every collection. Treat every account whose
> password was ever committed as **compromised**: in Firebase Console →
> Authentication, verify each old demo account (including any
> `admin@school.local` / `teacher@school.local` accounts) is **deleted or
> disabled**, or reset its password to a new strong one nobody else knows,
> before deploying the new rules. No demo password is documented here or in
> the seed script any more, and none must ever be added back — seed
> credentials come from the environment only. Also rotate the Cloudinary
> API secret if it was ever shared, and delete any `smtp_pass` value stored
> in `settings/admin_settings` (rotating that mailbox password too). Git
> history still contains the old values — rotation/deletion, not history
> rewriting, is what makes them useless.

## 1. Identity model (provisioning)

Signing in grants **nothing** by itself. Access comes from a provisioned
record an admin creates:

```
users/{uid} = {
  email: "person@school.edu",
  role: "Admin" | "Teacher" | "Student" | "Parent",
  student_id: "<students doc id>",   // Student/Parent linkage (optional)
  student_ids: ["<id>", ...],        // Parent with several children (optional)
  staff_id: "<staff doc id>",        // Teacher linkage for payslips/leave (optional)
}
```

- `users/{uid}` is the canonical key and the **sole source of truth** for
  role/linkage. The rules also accept a legacy `users/{email}` record
  **only when the token email is verified** (Google sign-in, or
  email/password after verification). An unverified email/password account
  can claim any address, so it never unlocks an email-keyed record.
- **Never create duplicate uid + email copies.** A surviving duplicate
  resurrects a deleted/demoted identity. Provision uid-keyed only; the
  admin UI groups any legacy duplicates as one identity and
  delete/demote now updates/deletes *all* copies (uid, exact email,
  lowercase email) atomically.
- Only Admins can create/update/delete `users` records. There is no
  self-provisioning: the client must not create a `users` doc on sign-in
  (the old `ensureUser` behaviour). Unprovisioned users should see a
  "contact your administrator" screen.
- Teacher write scope comes from `assignments/ct_{classId}` (class teacher)
  and `assignments/st_{classId}_{subjectId}` (subject teacher) docs whose
  `email` matches the provisioned record's email.

### Bootstrap the first admin

The rules intentionally make it impossible to bootstrap the first admin from
the client. Do it once in the Firebase Console (console access bypasses
rules):

1. Authentication → Add user (email + strong password). Copy the user's UID.
2. Firestore → `users` collection → document with ID = that UID, fields
   `{ email: "<same email>", role: "Admin" }`.
3. Sign in to the app as that admin and provision everyone else.

### Migration from email-keyed users

For each existing `users/{email}` doc, create `users/{uid}` with the same
fields (look the UID up in Authentication), then **delete** the email-keyed
doc (exact and lowercase forms). The seed script does this automatically
for the seed admin/teacher. Until migrated, email-keyed users must have a
verified email to get in.

### Custom claims (ignored — do not use for roles)

`role` / `student_id` / `staff_id` custom claims are **deliberately ignored**
by both `firestore.rules` and the server verifier. A claim survives deletion
or demotion of the `users` record, so honouring it would resurrect revoked
access. If claims were ever set, clear them with the Admin SDK
(`setCustomUserClaims(uid, null)`) so nothing else mistakes them for
authorisation; the `users/{uid}` record alone decides access.

## 2. Firestore security rules

`firestore.rules` is deny-by-default with per-collection, per-role rules:

- **Admin** — full access, except audit/history collections
  (`fee_audit_logs`, `attendance_corrections`, `mark_revisions`,
  `promotion_history`) are append-only for everyone.
- **Teacher** — reads students/attendance only for classes they are class
  teacher of, marks only for assigned class/subject pairs, plus reference
  data (classes, subjects, timetable, …) and their own assignments;
  writes marks only for assigned class/subjects (student must belong to
  that class) and attendance only for their own class within a recent
  date window (last 7 days to tomorrow; admins unrestricted). Hostel
  rooms and library loans are admin-only. Own payslips/staff-attendance/
  leave via `staff_id`. No finance (payments, invoices, discounts,
  hostel/route fees), no other people's payroll, no settings (including
  `settings/notifications`, which holds SMS opt-out numbers), no audit
  logs. Known limit: a subject-only teacher cannot list a class roster in
  rules (assignments are per-subject docs; rules cannot enumerate
  subjects), so bulk-marks roster loading needs a future teacher-class
  index doc — class-teacher flows are unaffected.
- **Email-keyed data** (notification inbox by email, messenger threads,
  device tokens, notification preferences) additionally requires a
  **verified** token email matching the provisioned record's email, so an
  unverified email change cannot impersonate another recipient. Uid-keyed
  inbox access is unaffected. Server APIs also reject ID tokens issued
  before the account's revocation time (`validSince`).
- **Student/Parent** — only records linked via `student_id`/`student_ids`
  (own student record, published marks, attendance, invoices, payments,
  loans, …) plus reference data (classes, subjects, timetable, exams,
  books, routes, fee structures, published announcements).
- Field validation on writes (types, string sizes, marks within
  `0..max_marks`, money amounts > 0 / ≥ 0, date formats, enums), and
  `settings` writes are rejected if they contain an SMTP password.

Deploy rules + indexes (test in the emulator first — see §5):

```bash
firebase deploy --only firestore:rules,firestore:indexes --project <YOUR_PROJECT>
```

**Deploy order matters:** provision `users/{uid}` records (and remove the
client's self-provisioning on sign-in) *before* deploying these rules, or
existing users will be locked out until provisioned.

### Client query requirements

Rules are not filters. A list query is rejected unless every document it
could return is readable, so screens must constrain queries, e.g.
`fee_invoices where student_id == <linked id>`,
`marks where student_id == <linked id> && published == true` (parent),
`marks where class_id == <class> && subject_id == <subject>` (teacher),
`students where class_id == <own class>` and
`attendance where class_id == <own class> && date == <date>` (class
teacher), `assignments where email == <own email>` (teacher),
`announcements where audience in ["all", "parents"] && draft == false`.
Unfiltered "list everything then filter in the browser" calls only work for
Admin. Composite indexes for the scoped queries are in
`firestore.indexes.json`.

## 3. Authentication hardening (Firebase Console)

- Enable Email/Password and Google only if both are actually used.
- Turn on **email enumeration protection** (Authentication → Settings).
- Disable public sign-up if accounts are admin-created: with the client SDK
  anyone can call `signUp` against your project. Provisioning rules mean a
  self-registered account can read nothing, but Identity Platform
  **blocking functions** (or disabling the Email/Password provider's sign-up
  via `accounts:signUp` restrictions) stop account creation entirely.
  At minimum, never auto-provision a role on first sign-in.
- Require email verification for email/password accounts that rely on
  legacy email-keyed records.
- Consider MFA / password policy (Identity Platform) for Admin accounts.
- Restrict the web API key in Google Cloud Console (API restrictions:
  Identity Toolkit, Firestore, Secure Token; application restrictions:
  your domains). The key itself is not a secret, but restrictions limit
  abuse from other origins.

### App Check (recommended)

Enable **Firebase App Check** (reCAPTCHA Enterprise for web) and enforce it
for Firestore and Authentication. Rules decide *who* may access data;
App Check decides whether the request comes from your real app at all,
which blunts scripted abuse with stolen credentials. Roll out in
monitor mode first, then enforce. Note the CSP in `middleware.ts` already
allows the Google endpoints reCAPTCHA needs.

## 4. Seed data (demo only)

`scripts/seed.mjs` writes demo data as a pre-provisioned Admin. Credentials
come from the environment — there are no defaults:

```bash
SEED_ADMIN_EMAIL=admin@your-school.edu \
SEED_ADMIN_PASSWORD='<the admin password>' \
SEED_TEACHER_EMAIL=teacher@your-school.edu \
SEED_TEACHER_PASSWORD='<a strong password, 12+ chars>' \
SEED_CONFIRM_PROJECT=<project-id> \
node scripts/seed.mjs
```

Guards: `SEED_CONFIRM_PROJECT` must match the target project exactly, and
projects that don't look like dev/test/demo/staging are refused unless
`SEED_ALLOW_PRODUCTION=1` is also set. The seed admin must already exist in
Auth with an Admin `users` record (§1); the script verifies this, provisions
the teacher's uid-keyed `users` record only (deleting any legacy email-keyed
copies), and only then writes demo data. Passwords must be unique, strong
(12+ chars) and supplied via the environment — never a shared demo password.
Never seed a production project with demo students/payments.

## 5. Local testing

```bash
firebase emulators:start --only auth,firestore   # ports in firebase.json
```

`scripts/firestore-rules-test.py` covers unprovisioned, Student/Parent
linked vs unlinked, Teacher in-scope vs out-of-scope students/marks/
attendance (including student↔class binding and the attendance date
window), email-impersonation, custom-claim-only access, settings/notifications
privacy, and Admin flows. Run it against the emulator before deploying:
rules changes without emulator tests have a long history of locking
everyone out — or letting everyone in.

## 6. Cloudinary uploads

`POST /api/cloudinary/sign` requires `Authorization: Bearer <Firebase ID
token>` and only signs for provisioned Admin/Teacher users, into allowlisted
folders (`students`, `staff`, `school`, plus legacy `photos/students`,
`photos/staff`, `settings/logo`). Server env: `CLOUDINARY_API_SECRET`
(never exposed to the browser), `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`,
`NEXT_PUBLIC_CLOUDINARY_API_KEY`, and the Firebase web config
(`NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`) used to
verify tokens. Set Cloudinary upload presets / restrictions (image-only,
max size) in the Cloudinary console as a second layer, since a signed
upload can still send any image the account accepts.

## 7. Env vars

`.env.local` (gitignored — see `.gitignore`; only `.env.example` may be
committed):

```
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=...
NEXT_PUBLIC_CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...        # server-only
```

Never store secrets (SMTP passwords, API secrets, service-account keys) in
Firestore documents or `NEXT_PUBLIC_*` variables.

## 8. Backups, monitoring & account hardening (owner console steps)

These are NOT enabled by code; an admin with console access must do them:

1. **Firestore point-in-time recovery (PITR):** Firebase Console →
   Firestore → Backups (or Google Cloud Console → Firestore → Databases →
   Edit) → enable PITR (7-day window). Note: PITR may require a billing plan.
2. **Scheduled backups:** same Backups screen → create a daily backup
   schedule with a retention you choose (e.g. 14–30 days). Test a restore
   into a *separate* database/project once; an untested backup is a hope.
3. **Auth users** are not covered by Firestore backups: periodically export
   users (Firebase CLI `auth:export`) and store the file securely offline.
4. **Cloudinary assets** (photos/documents) need their own backup/retention
   setting in the Cloudinary console; set max file size on upload presets.
5. **App Check:** Firebase Console → App Check → register the web app
   (reCAPTCHA Enterprise), then enforce for Authentication and Firestore
   after confirming legitimate traffic passes.
6. **Password policy / MFA:** Identity Platform settings — minimum length
   10+ and MFA for Admin accounts where the plan supports it. Disable
   public sign-up (Authentication → Settings) and enable email-enumeration
   protection. Confirm old demo accounts are deleted.
7. **API key restrictions:** Google Cloud Console → APIs & Services →
   Credentials → restrict the Firebase web API key to this app's domains
   and the APIs it needs.
8. **Monitoring:** Vercel → project → Logs/Alerts for function errors and
   cron failures (`/api/notifications/cron`, `/api/social/cron`); the app
   logs error digests only (no personal data) from its error page.

## 9. In-app Backup & Restore (Admin Settings → Backup)

Admins can download a full backup and restore it from the app itself.
The backup is one versioned JSON file with every school collection
(students, staff + payroll, fees, marks, attendance, settings incl.
legal, user roles, audit history, IEMIS, social posts, …) in raw
Firestore form, so IDs and timestamps restore exactly.

- **Never included:** login accounts/passwords, API secrets, social
  OAuth tokens, push device tokens, notification queues. Photo/document
  files stay in Cloudinary; only their links are backed up.
- **Restore replaces** current data in each backed-up collection with
  the backup contents (records created after the backup are removed),
  except append-only audit/history collections and user records, which
  are merged by ID and never deleted. The restoring admin's own user
  record is never overwritten, so admin access cannot be lost.
- Downloads and restores are Admin-only (verified server-side),
  rate-limited and written to the audit log. Uploads are validated
  strictly (format, version, collections, document shapes, size caps:
  20 MB compressed / 100 MB JSON).
- The file contains sensitive personal data (including payroll and
  identity-document links). Store backups encrypted/offline, keep
  several dated copies, and download a fresh backup before restoring.
  This complements — not replaces — Firestore PITR/scheduled backups
  in section 8.
