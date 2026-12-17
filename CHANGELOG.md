# Changelog

## Unreleased — security, logic and UI redesign (`redesign-security-fixes`)

### Security
- Firestore rules rewritten deny-by-default: no wildcard authenticated read.
  Access requires a provisioned `users/{uid}` record (legacy email-keyed
  records only with a verified email); per-role, per-collection read/write
  rules with field validation. Deploy order and migration: FIREBASE_SETUP.md.
- Public self-registration removed. Signing in alone grants no access;
  unprovisioned accounts are signed back out. Role handling fails closed
  (unknown role gets no navigation, never Admin).
- Seed script is env-driven with project-confirmation guards; previously
  committed demo credentials removed — **rotate/disable those accounts**.
- Cloudinary signing endpoint requires a verified Firebase ID token from an
  Admin/Teacher, with folder allowlist, server-generated public IDs and
  rate limits. SMTP password storage in Firestore removed (rotate if saved).
- CSP tightened, `next.config.js` actually exported, CSV formula-injection
  escaping, `.gitignore` secret patterns, `.env.example` added.

### Logic
- Invoices: deterministic IDs (re-running generation never duplicates),
  fee frequency respected (quarterly/annual not charged monthly),
  academic-year-aware fee structures, canonical `2026-27` year format.
- Payments are transactional with late-fee-aware balances, overpayment
  rejection, sequential receipts; deleting a payment reverses the invoice.
- Attendance all-present days save; marks dropdown populated; bulk marks
  preload, blank ≠ 0, published marks protected; exam edit no longer
  duplicates; gap-free grade bands; report-card NaN/rank fixes.
- Library/hostel/transport race and double-count fixes; broadcasts are
  explicitly notice-board only; messenger threads keyed by stable IDs;
  payroll uses real `basic_salary` (flagged fallback); Asia/Kathmandu local
  dates everywhere; scoped queries for student/parent portals.

### UI
- New design system matching the approved light + dark mockups: deep teal
  identity, CSS-variable tokens, system theme + toggle, grouped collapsible
  sidebar, topbar search, shared components (PageHeader, DataTable with
  mobile cards, Tabs, EmptyState, Skeleton, Toast, FormField, StatusPill).
- Tailwind palette/radius fixed (133 previously dead classes restored),
  single Lucide icon system (Material Symbols font removed), accessibility
  pass (labels, focus, 44px targets, skip link).
- Printing fixed: documents/report cards/invoices print the document, not
  the shell; ID cards are true CR80 with class-sheet printing and no
  fabricated blood group or hardcoded school name.
