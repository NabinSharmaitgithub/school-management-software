# School Management Software

Next.js 14 (App Router) school management system backed by Firebase
(Auth + Firestore) and Cloudinary photo uploads. Roles: Admin, Teacher,
Student, Parent — enforced by Firestore security rules, not just the UI.

- **Setup & security model:** [FIREBASE_SETUP.md](FIREBASE_SETUP.md)
  (provisioning, rules, migration, seed guards, App Check, rotation checklist)
- **Deployment:** [DEPLOY.md](DEPLOY.md)
- **SMS + push notifications:** [NOTIFICATIONS.md](NOTIFICATIONS.md)
  (FCM web push, Sparrow/Aakash/Twilio SMS, triggers, env vars, costs)

## Local development

```bash
npm install
cp .env.example .env.local   # fill in Firebase + Cloudinary values
npm run dev                  # http://localhost:3000
```

Access requires a provisioned `users/{uid}` record — see FIREBASE_SETUP.md §1
for bootstrapping the first admin. Signing in alone grants no access.

## Verification

```bash
npm run build
npm run lint
npx tsc --noEmit
npm test
```
