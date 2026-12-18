# IEMIS module (Nepal CEHRD Flash I / Flash II)

## Assumption — read this first

CEHRD's IEMIS portal (<https://emis.cehrd.gov.np>) has **no public API**.
This module therefore does **not** integrate with the portal directly:

- **No scraping, no automated login, no storing the IEMIS password** — ever.
  The only IEMIS credential-adjacent value stored is the school's IEMIS
  *code* (an identifier, not a secret).
- Instead, the module replicates the IEMIS data model and Flash I/II
  workflows inside this app: it maps existing student/staff/attendance/marks
  records into IEMIS aggregates, validates totals, tracks completeness and
  checklists, and exports **submission-ready CSV files + a printable
  summary** that an authorised school user enters **manually** into the
  portal.
- Category lists (caste/ethnicity, disability, scholarship, employment
  type, …) follow Nepal IEMIS-style groupings documented in `lib/iemis.ts`.
  CEHRD revises form labels over time; if portal wording differs, change
  the label in `lib/iemis.ts`, keep the stored key.
- Default deadlines (Flash I: end of Jestha; Flash II: end of Asar) are
  **configurable defaults, not official dates**. Confirm each year's
  CEHRD / local-level notice and adjust `DEFAULT_FLASH_DEADLINES` or the
  per-submission `deadlines` field.

## Routes (Admin only)

| Route | Purpose |
|---|---|
| `/dashboard/iemis` | Completeness per section, Flash I/II tabs + checklist, validation summary, Flash I/II submission downloads |
| `/dashboard/iemis/school-profile` | IEMIS code, type, levels ECED–12, registration, province/district/local level/ward, GPS, contact, ECED, management, teacher positions |
| `/dashboard/iemis/students` | Enrolment by grade/section/gender/age, caste-ethnicity, disability, scholarship, mother tongue; year-end status transitions + efficiency; missing fields; bulk CSV import |
| `/dashboard/iemis/teachers` | Qualification, experience bands, employment type (permanent/rahat/temporary/private), training, subject/level; positions; bulk CSV import |
| `/dashboard/iemis/infrastructure` | Classrooms, toilets by gender, water, library, science/IT labs, buildings, playground, ICT, damage/EiE |
| `/dashboard/iemis/committees` | SMC / PTA member lists |
| `/dashboard/iemis/export` | Per-section CSV downloads, printable summary, finance/grants form, mark manual portal entry done |

Every page is gated in the UI to the `Admin` role (`components/iemis/shared.tsx`
`IemisGate`), because caste/ethnicity and disability aggregates are
sensitive. Firestore rules must enforce the same (snippet below) — UI
gating alone is not security.

## Data model

New Firestore collections (client writes by Admin; rules snippet below):

| Collection | Doc id | Contents |
|---|---|---|
| `iemis_profile` | `school` | `IemisSchoolProfile` (identity, ECED, management, teacher positions) |
| `iemis_infrastructure` | BS session, e.g. `2083` | `IemisInfrastructure` |
| `iemis_committees` | BS session | `IemisCommittees` (`smc[]`, `pta[]`, formed dates) |
| `iemis_submissions` | `{session}-flash1` / `{session}-flash2` | `SubmissionState`: checklist state, deadlines, finance (Flash II), `portalSubmittedAt/By` |

All writes are merge-writes stamped with `updatedAt` / `updatedBy` (admin
email); cleared form fields are written as Firestore `deleteField()` so they
actually clear instead of resurrecting the old value. No composite indexes are needed (documents are fetched by id).
No new environment variables.

Existing records gain optional `iemis_*` fields (schema snippet below).
Until those fields are filled, aggregates show them as **“Not recorded”**
and validation warns — nothing is invented or defaulted silently.

## Field mapping (existing app → IEMIS)

| IEMIS item | Source |
|---|---|
| Grade / ECED level | `classes.name` parsed by `parseGrade` (“Grade 5”, “ECED”, “Nursery”, “KG”); unmappable classes are reported, never dropped |
| Section | `classes.section` |
| Enrolment by gender | `students.gender` (active only: not archived/graduated) |
| Age bands | `students.dob` at report date |
| Caste/ethnicity, disability, scholarship, mother tongue | new `students.iemis_ethnicity / iemis_disability / iemis_scholarship / iemis_mother_tongue` |
| New admissions | new `students.iemis_new_admission` |
| Year-end status (Passed, Passed & Transfer, Repeated, Repeated & Transfer, Dropout, Double promoted) | new `students.iemis_status`; balance vs enrolment validated per grade |
| Attendance monthly/annual | `attendance` records converted to **BS months** (`adToBs`, month-length table 2070–2090) and scoped to the selected BS session; present + late = present; distinct dates = school days; archived/unknown students and duplicate student-days excluded |
| Final exam achievement | **Published** `marks` only, for the final term (auto-selected, overridable), **including practical marks** in obtained and max; scoped by `academic_year` to the selected session (untagged marks count only for the current session); archived/graduated-student and duplicate marks excluded; per-student overall % → pass % and A+…NG bands |
| Teachers | **Teaching staff only** (`isTeachingRole`: teacher/principal/head/facilitator/instructor; active + on leave — accountants, librarians etc. are not counted) + new `iemis_gender, iemis_employment_type, iemis_qualification, iemis_training, iemis_teaching_level, iemis_subject, iemis_experience_years, iemis_ethnicity`; experience falls back to `staff.joined` |
| School profile / ECED / positions | `iemis_profile/school` form |
| Infrastructure | `iemis_infrastructure/{session}` form |
| SMC / PTA | `iemis_committees/{session}` form |
| Finance & grants | `iemis_submissions/{session}-flash2.finance` form (grants, income, expenditure, audit) |

Bulk-fill the `iemis_*` fields with the CSV import on the Students /
Teachers pages (template download, preview with per-line errors, apply on
explicit confirmation). Matching must be **unique**: students by
`admission_number` (preferred), or `roll_number` + `class_name` (+
`section`), or id; staff by unique `email` / id. Ambiguous or unmatched
rows are preview errors and block applying — never first-match wins.
Editing the CSV invalidates the preview. Blank cells leave values
unchanged; `-` explicitly clears a field. Unrecognised category values
(including substring traps like “not trained” or “Basic”) and non-real
DOBs are errors, duplicate headers/keys are errors.

## Workflow

**Flash I (start of session, default end of Jestha):** verify school
profile → enrolment by grade/section/gender incl. new admissions →
ethnicity/disability/scholarship/mother-tongue counts → teacher details
and positions → infrastructure → SMC/PTA → clear validation errors →
export CSVs → enter manually in the portal → tick the checklist and mark
portal entry done on the Export page.

**Flash II (end of session, default end of Asar):** monthly/annual
attendance → final exam achievement → year-end status per student
(balance must be 0 per grade) → review promotion/repetition/dropout rates
→ finance/grants + audit → infrastructure changes/damage → clear errors
→ export → manual portal entry → mark done.

Validation (`lib/iemis.ts`) cross-checks: grade × gender sums = enrolment,
section sums = grade totals, ethnicity/disability/scholarship subsets ≤
enrolment, status transitions balance vs enrolment, attendance % within
0–100 and average days present ≤ school days, teacher category sums =
teacher count, filled ≤ approved positions and vs headcount, profile
completeness, IEMIS code format (9 digits, warning), GPS within Nepal
bounds, usable ≤ total classrooms/computers, committee chairpersons,
finance balance/audit, **invalid DOBs, unrecognised category values,
enrolment in levels not offered, negative finance/counts, and invalid BS
dates**. Every issue carries section, fix hint and a deep link. The
checklist's “clear validation errors” / “export” tasks and marking portal
entry done are blocked while validation errors are outstanding;
“Ready to submit” requires 100% weighted completeness, no errors, and the
current session. Completeness is a weighted mean of section percentages
(`overallCompleteness`), shared by the IEMIS page, dashboard card and
printable summary; untouched infrastructure reads 0%, not ~45%.

Exports are aggregate CSVs per section, tagged Flash I / Flash II / both
(`iemis-{session}-flash1-{section}.csv` etc.), escaped against spreadsheet
formula injection via `lib/security.ts`. TOTAL rows reconcile, including an
explicit “Unmapped class” row when present; finance exports the full
breakdown and reflect the current edited draft (unsaved edits are labelled,
never silently stale). Aggregate files contain **no student names**; the
committees file **does contain committee members' names** and the profile
the head teacher's name, as the portal requires — treat those as personal
data. Admin working lists (`missing-fields`, `validation-issues`, which
name students/teachers) are separate and never part of a submission
download.

## Sensitive-data notes

- Caste/ethnicity and disability are sensitive personal data. They are
  collected only because CEHRD requires the aggregates; keep them
  Admin-only in UI **and** rules, never show them to Teacher/Student/Parent
  roles, and never include per-student equity data in exports shared
  outside the school office. The privacy policy must disclose this
  collection and the manual disclosure to CEHRD/local level (snippet
  below) — get Nepal counsel review with the other legal placeholders.
- Do not store the CEHRD portal password anywhere in this app or Firestore.
- Committee member phone numbers are optional in the model; the UI does
  not collect them.

## Parent integration snippets (shared files — not edited by this module)

### 1. Sidebar nav — `components/dashboard/nav.ts`

Add `Landmark` to the lucide imports, then one item (Admin only; sub-routes
inherit access via `isRestrictedFor`):

```ts
{ label: "IEMIS (CEHRD)", icon: Landmark, href: "/dashboard/iemis", group: "System", roles: ADMIN },
```

### 2. Firestore rules — `firestore.rules`

Add inside `match /databases/{database}/documents { … }`, before the
final deny comment. Deny-by-default, Admin-only, field-count capped, and
explicitly refusing any password-shaped field:

```js
    // ---------- IEMIS (CEHRD reporting; admin-only, sensitive aggregates) ----------
    function validIemisDoc(data) {
      return saneDoc(data)
        && !('password' in data)
        && !('iemis_password' in data)
        && !('portal_password' in data)
        && optStr(data, 'updatedBy', 254)
        && optStr(data, 'updatedAt', 64);
    }

    match /iemis_profile/{docId} {
      allow read: if isAdmin();
      allow create, update: if isAdmin() && validIemisDoc(request.resource.data)
        && request.resource.data.get('updatedBy', '') == tokenEmail();
      allow delete: if isAdmin();
    }
    match /iemis_infrastructure/{docId} {
      allow read: if isAdmin();
      allow create, update: if isAdmin() && validIemisDoc(request.resource.data)
        && request.resource.data.get('updatedBy', '') == tokenEmail();
      allow delete: if isAdmin();
    }
    match /iemis_committees/{docId} {
      allow read: if isAdmin();
      allow create, update: if isAdmin() && validIemisDoc(request.resource.data)
        && request.resource.data.get('updatedBy', '') == tokenEmail();
      allow delete: if isAdmin();
    }
    match /iemis_submissions/{docId} {
      allow read: if isAdmin();
      allow create, update: if isAdmin() && validIemisDoc(request.resource.data)
        && request.resource.data.get('updatedBy', '') == tokenEmail();
      allow delete: if isAdmin();
    }
```

Note: `saneDoc` caps documents at 40 top-level fields; the largest IEMIS
document (infrastructure, ~31 fields incl. stamps) stays under it. Deploy
rules **before** expecting saves to work; until then the UI shows a
“rules may not be deployed” warning and writes fail closed.

### 3. Schema fields — `lib/data.ts` types + rules validation

Add to the `Student` type:

```ts
  // IEMIS (CEHRD) reporting fields — admin-only, see IEMIS.md.
  iemis_ethnicity?: string;    // brahmin_chhetri|janajati|dalit|madhesi|muslim|tharu|other
  iemis_disability?: string;   // none|physical|visual|hearing|speech|intellectual|autism|multiple|other
  iemis_scholarship?: string;  // none|girls|dalit|marginalized|disability|poverty|martyr_family|conflict_victim|merit|other
  iemis_mother_tongue?: string;
  iemis_status?: string;       // passed|passed_transfer|repeated|repeated_transfer|dropout|double_promoted
  iemis_new_admission?: boolean;
```

Add to the `Staff` type:

```ts
  gender?: string;
  // IEMIS (CEHRD) reporting fields — admin-only, see IEMIS.md.
  iemis_gender?: string;
  iemis_employment_type?: string; // permanent|rahat|temporary|private|other
  iemis_qualification?: string;   // below_slc|slc_see|plus2|bachelor|master|mphil_phd|other
  iemis_training?: string;        // trained|partial|untrained
  iemis_teaching_level?: string;  // ECED|1-5|6-8|9-10|11-12
  iemis_subject?: string;
  iemis_experience_years?: number;
  iemis_ethnicity?: string;
  iemis_disability?: string;
```

Rules: `validStudent` has no `hasOnly`, so the new fields already pass;
add explicit validation anyway, and likewise in the `staff` match:

```js
        && optStr(data, 'iemis_ethnicity', 32)
        && optStr(data, 'iemis_disability', 32)
        && optStr(data, 'iemis_scholarship', 32)
        && optStr(data, 'iemis_mother_tongue', 64)
        && optStr(data, 'iemis_status', 32)
        && (!('iemis_new_admission' in data)
            || data.iemis_new_admission is bool)
```

```js
        && optStr(request.resource.data, 'gender', 16)
        && optStr(request.resource.data, 'iemis_gender', 16)
        && optStr(request.resource.data, 'iemis_employment_type', 32)
        && optStr(request.resource.data, 'iemis_qualification', 32)
        && optStr(request.resource.data, 'iemis_training', 32)
        && optStr(request.resource.data, 'iemis_teaching_level', 16)
        && optStr(request.resource.data, 'iemis_subject', 100)
        && optNonNeg(request.resource.data, 'iemis_experience_years')
        && optStr(request.resource.data, 'iemis_ethnicity', 32)
        && optStr(request.resource.data, 'iemis_disability', 32)
```

Optional follow-up (not required): surface these fields in the student /
staff edit forms so they can be filled one record at a time; the bulk CSV
import already covers backfill. Consider whether Teacher-role reads of
`students`/`staff` should exclude `iemis_*` fields — Firestore rules
cannot redact fields, so if that matters, move equity fields to an
admin-only subcollection later.

### 4. Privacy page — `app/privacy-policy/page.tsx` (+ children's privacy)

Add a section (adapt with counsel; keep consistent with `lib/legal.ts`
placeholders):

> **Government education reporting (IEMIS).** To meet Nepal CEHRD
> reporting requirements (Flash I / Flash II), the school records
> additional information about students and staff, which may include
> caste/ethnicity category, disability status, scholarship type and
> mother tongue. This information is visible only to authorised school
> administrators in this system. Aggregate counts (not named student
> records, except where CEHRD or the local level lawfully requires
> student-level data) are entered by school staff into the Government of
> Nepal's IEMIS portal (emis.cehrd.gov.np) and shared with the local
> level / education authorities as required by law. The school does not
> store its IEMIS portal password in this system.

## Limits

- Attendance/marks are loaded in full (same pattern as Analytics); very
  large schools may want date-scoped queries later.
- Session scoping: attendance (by BS date), published marks (by
  `academic_year`), infrastructure, committees and finance are scoped to
  the selected BS session. Student/staff enrolment, year-end status and the
  school profile are a **current snapshot** — no historical roster is
  stored — so for a non-current session they are labelled current-data-only
  and omitted from that session's submission exports rather than
  mislabelled. Records explicitly tagged with another `academic_year`
  never count toward the selected session.
- Survival rate is provided as a cohort helper (`survivalRate`) but needs
  a prior-year base enrolment, which the app does not yet snapshot.
- Submission downloads trigger multiple browser downloads; some browsers
  ask for permission or block extras — per-file buttons always work.
