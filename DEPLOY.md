# Deployment — School Management System

This is a Next.js 14 App Router application backed by Firebase (Auth + Firestore +
Cloudinary). It is designed for server-side rendering, so the recommended live
hosting is **Firebase App Hosting** or **Vercel** (both support Next.js App Router
natively). Static export (`next export`) is NOT used because the app has dynamic
routes (`/dashboard/invoices/[id]`, `/dashboard/staff/[id]`,
`/dashboard/students/[id]`) that require request-time data.

## Prerequisites

1. A Firebase project with:
   - Authentication (Email/Password provider enabled)
   - Firestore (production mode)
   - Cloud Storage (optional; profile photos use Cloudinary)
2. A Cloudinary account (for photo/logo uploads).
3. The `.env.local` file (gitignored) populated with the values below.

## Environment variables (`.env.local`)

Copy the Firebase web-app config from the Firebase Console
(Project Settings → General → Your apps → Firebase SDK snippet → Config) and the
Cloudinary credentials from the Cloudinary Console:

```
# Firebase (from Firebase Console web app config)
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...

# Cloudinary (from Cloudinary Console dashboard)
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=...
NEXT_PUBLIC_CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...
```

> Never commit `.env.local`. It is gitignored.

## Firestore security rules

Deploy the rules and indexes from `firestore.rules` / `firestore.indexes.json`:

```
firebase deploy --only firestore:rules,firestore:indexes --project <YOUR_PROJECT>
```

The rules are deny-by-default and role-based (see `FIREBASE_SETUP.md` for the
full model):

- Access requires a provisioned `users/{uid}` record created by an admin;
  signing in alone grants nothing, and there is no self-provisioning.
- Admins manage finance/payroll/settings/provisioning; teachers write only
  their assigned classes' marks/attendance and cannot read finance or other
  people's payroll; students/parents read only their linked records.
- Audit/history collections are append-only for everyone, and writes are
  field-validated (marks within range, positive amounts, size caps).

**Before deploying rules to a live project:** bootstrap/provision
`users/{uid}` records (FIREBASE_SETUP.md §1), rotate any demo accounts whose
passwords were previously committed, and test the rules in the Firebase
emulator. Deploying first and provisioning later locks everyone out.

## Option A — Firebase App Hosting (recommended for Firebase)

Firebase App Hosting hosts Next.js App Runner with SSR, connects to your
Firebase project, and manages builds/deploys from GitHub.

1. In the Firebase Console, go to **App Hosting** → **Get started**.
2. Connect your GitHub repository.
3. Set the build command to `npm run build` and the runtime to Node.js.
4. Add the `NEXT_PUBLIC_FIREBASE_*` and Cloudinary env vars in the App Hosting
   environment configuration.
5. Deploy on push to your default branch.

App Hosting provisions a URL like `https://<project>-<hash>.uc.r.appspot.com`.

## Option B — Vercel

1. Push the repo to GitHub.
2. In Vercel, **Add New Project** → import the repository.
3. Framework preset: Next.js (detected automatically).
4. Add the same `NEXT_PUBLIC_*` and Cloudinary env vars in
   Project Settings → Environment Variables.
5. Deploy.

Vercel provisions a URL like `https://<project>.vercel.app`.

## Local development

```
npm install            # install dependencies
cp .env.example .env.local  # (create .env.local with real values)
npm run dev            # http://localhost:3000
```

## Seed data (optional, demo projects only)

`scripts/seed.mjs` takes credentials from the environment (no defaults) and
refuses to run against a production-looking project unless explicitly
allowed. The seed admin must already exist in Firebase Auth with a
provisioned Admin `users` record. See FIREBASE_SETUP.md §4 for the exact
command and guards. Never seed demo data into a production project.

## Verification before deploy

```
npm run build   # production build (must succeed)
npm run lint    # ESLint (must be clean)
npx tsc --noEmit # TypeScript check (must be clean)
npm test        # Vitest suite
```

## Security notes

- The `/api/cloudinary/sign` route requires a Firebase ID token
  (`Authorization: Bearer …`), verifies it with Google, and only signs
  uploads for provisioned Admin/Teacher users into allowlisted folders.
  It is rate-limited per IP and per user. There is no CSRF cookie: the
  Authorization header is never attached cross-site by browsers.
- Security middleware adds CSP (pinned Firebase/Cloudinary endpoints),
  `X-Content-Type-Options`, `X-Frame-Options: DENY`, Referrer-Policy,
  Permissions-Policy, COOP and HSTS (production).
- Firestore rules are the real access control — UI hiding is not. See
  FIREBASE_SETUP.md for provisioning, migration, App Check and the
  credential-rotation checklist.
- Do **not** hardcode credentials, API keys, or student data in the client
  bundle, and never store secrets (SMTP passwords, API secrets) in
  Firestore. Server secrets (`CLOUDINARY_API_SECRET`) stay server-side only.
