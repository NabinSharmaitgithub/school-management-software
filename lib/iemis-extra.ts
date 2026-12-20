// Split from iemis.ts to keep each module under the
// deployment upload size limit. Public import path is unchanged:
// importers should keep using "@/lib/iemis".
import { csvRow } from "@/lib/security";
import { ACHIEVEMENT_BANDS, DISABILITIES, DISABILITY_LABELS, EMPLOYMENT_LABELS, EMPLOYMENT_TYPES, ETHNICITIES, ETHNICITY_LABELS, GENDERS, IEMIS_LEVELS, LEVEL_BANDS, PROFILE_REQUIRED, QUALIFICATIONS, QUALIFICATION_LABELS, SCHOLARSHIPS, SCHOLARSHIP_LABELS, TRAINING_STATES, TRANSITION_LABELS, TRANSITION_STATUSES, activeStudents, adToBs, ageAt, aggregateAchievement, aggregateAttendance, aggregateEnrolment, aggregateTeachers, aggregateTransitions, defaultExamTerm, emptyGender, internalEfficiency, isKnownCategory, isTeachingRole, isValidAdDate, isValidBsDate, issue, levelLabel, normalizeDisability, normalizeEmployment, normalizeEthnicity, normalizeGender, normalizeMotherTongue, normalizeQualification, normalizeScholarship, normalizeTraining, normalizeTransition, overallCompleteness, recordInSession, sectionCompleteness, summarizeFinance, validateEnrolment, validateStudentRecords } from "./iemis-core";
import type { AchievementRow, AttendanceAggregate, CategoryRow, EfficiencyRates, EnrolmentAggregate, FinanceSummary, GenderCounts, IemisClassInput, IemisCommittees, IemisDataset, IemisFinance, IemisInfrastructure, IemisSchoolProfile, IemisStaffInput, IemisStudentInput, SectionCompleteness, TeacherAggregate, TransitionRow, ValidationIssue } from "./iemis-core";

export function validateStaffRecords(staff: IemisStaffInput[]): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const href = "/dashboard/iemis/teachers";
  const pool = staff.filter((x) => x.status !== "inactive" && isTeachingRole(x.role));
  const checks: [string, (x: IemisStaffInput) => string | undefined,
    readonly string[], (v: unknown) => string][] = [
    ["iemis_gender", (x) => x.iemis_gender ?? x.gender, GENDERS, normalizeGender],
    ["iemis_employment_type", (x) => x.iemis_employment_type, EMPLOYMENT_TYPES, normalizeEmployment],
    ["iemis_qualification", (x) => x.iemis_qualification, QUALIFICATIONS, normalizeQualification],
    ["iemis_training", (x) => x.iemis_training, TRAINING_STATES, normalizeTraining],
    ["iemis_ethnicity", (x) => x.iemis_ethnicity, ETHNICITIES, normalizeEthnicity],
  ];
  for (const [field, get, keys, normalize] of checks) {
    const bad = pool.filter((x) => !isKnownCategory(get(x), keys, normalize));
    if (bad.length) {
      out.push(issue("warning", "teachers", "category-unrecognised",
        `${bad.length} teacher(s) have an unrecognised ${field} value (e.g. "${get(bad[0])}") counted as Other/Not recorded.`,
        `Use a standard IEMIS category for ${field} (see the CSV import template).`, href));
    }
  }
  const levels = ["ECED", "1-5", "6-8", "9-10", "11-12", ...LEVEL_BANDS];
  const badLevel = pool.filter((x) => x.iemis_teaching_level?.trim()
    && !levels.includes(x.iemis_teaching_level.trim()));
  if (badLevel.length) {
    out.push(issue("warning", "teachers", "teaching-level-unrecognised",
      `${badLevel.length} teacher(s) have a non-standard teaching level (e.g. "${badLevel[0].iemis_teaching_level}").`,
      "Use ECED, 1-5, 6-8, 9-10 or 11-12.", href));
  }
  const badExp = pool.filter((x) => x.iemis_experience_years !== undefined
    && (!Number.isFinite(x.iemis_experience_years)
      || x.iemis_experience_years < 0 || x.iemis_experience_years > 60));
  if (badExp.length) {
    out.push(issue("error", "teachers", "experience-invalid",
      `${badExp.length} teacher(s) have invalid years of experience.`,
      "Experience must be between 0 and 60 years.", href));
  }
  if (staff.some((x) => x.status !== "inactive") && pool.length === 0) {
    out.push(issue("warning", "teachers", "no-teaching-roles",
      "No staff record has a teaching role (Teacher / Principal / Head Teacher / facilitator), so the IEMIS teacher count is 0.",
      "Set teaching designations on staff records; non-teaching staff are not counted as teachers.", href));
  }
  return out;
}

/** Enrolment grades must be levels the school is approved to run. */
export function validateLevels(
  profile: IemisSchoolProfile | null | undefined, enrolment: EnrolmentAggregate
): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const offered = profile?.levelsOffered ?? [];
  if (offered.length) {
    for (const row of enrolment.byGrade) {
      if (!offered.includes(row.level)) {
        out.push(issue("error", "profile", "level-not-offered",
          `${row.label} has ${row.counts.total} student(s) but is not in the school's approved levels offered.`,
          "Add the level to the school profile (if approved) or fix the class/level mapping.",
          "/dashboard/iemis/school-profile"));
      }
    }
    const empty = offered.filter(
      (l) => !enrolment.byGrade.some((r) => r.level === l));
    if (empty.length) {
      out.push(issue("warning", "profile", "level-no-enrolment",
        `Approved level(s) with no enrolment: ${empty.map(levelLabel).join(", ")}.`,
        "Confirm these levels are still offered, or remove them from the profile.",
        "/dashboard/iemis/school-profile"));
    }
  }
  const ecedEnrolment = enrolment.byGrade.find((r) => r.level === "ECED")?.counts.total ?? 0;
  if (ecedEnrolment > 0 && profile?.eced?.hasEced === false) {
    out.push(issue("warning", "profile", "eced-mismatch",
      `ECED has ${ecedEnrolment} student(s) but the profile says the school does not run ECED.`,
      "Correct the ECED flag/type in the school profile.",
      "/dashboard/iemis/school-profile"));
  }
  return out;
}

export function validateTransitions(rows: TransitionRow[]): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const row of rows) {
    if (row.recorded > row.enrolment) {
      out.push(issue("error", "transitions", "transition-exceeds",
        `${row.label}: status counts (${row.recorded}) exceed enrolment (${row.enrolment}).`,
        "Each student has exactly one year-end status.", "/dashboard/iemis/students"));
    } else if (row.balance > 0) {
      out.push(issue("warning", "transitions", "transition-balance",
        `${row.label}: ${row.balance} of ${row.enrolment} student(s) have no year-end status yet.`,
        "Record Passed / Repeated / Dropout / Transfer status for every student before Flash II.",
        "/dashboard/iemis/students"));
    }
  }
  return out;
}

export function validateAttendance(agg: AttendanceAggregate): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const row of [...agg.monthly, ...agg.annual]) {
    if (row.attendancePct !== null && (row.attendancePct < 0 || row.attendancePct > 100)) {
      out.push(issue("error", "attendance", "attendance-pct",
        `${row.periodLabel} ${row.label}: attendance ${row.attendancePct}% is outside 0-100.`,
        "Check for duplicate attendance records.", "/dashboard/attendance"));
    }
    if (row.present + row.absent !== row.records) {
      out.push(issue("error", "attendance", "attendance-sum",
        `${row.periodLabel} ${row.label}: present + absent does not equal records.`,
        "Check attendance statuses.", "/dashboard/attendance"));
    }
    if (row.avgDaysPresentPerStudent !== null
      && row.avgDaysPresentPerStudent > row.schoolDays) {
      out.push(issue("error", "attendance", "attendance-days",
        `${row.periodLabel} ${row.label}: average days present exceeds school days (${row.schoolDays}).`,
        "Likely duplicate records for the same student/day.", "/dashboard/attendance"));
    }
  }
  if (agg.annual.length === 0) {
    out.push(issue("warning", "attendance", "attendance-empty",
      "No attendance records found for IEMIS reporting.",
      "Mark daily attendance; Flash II needs monthly/annual attendance.",
      "/dashboard/attendance"));
  }
  return out;
}

export function validateTeachers(
  agg: TeacherAggregate, profile?: IemisSchoolProfile | null
): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const href = "/dashboard/iemis/teachers";
  const genderSum = agg.byGender.female + agg.byGender.male
    + agg.byGender.other + agg.byGender.unknown;
  if (genderSum !== agg.total) {
    out.push(issue("error", "teachers", "teacher-gender-sum",
      `Teacher gender totals (${genderSum}) do not equal teacher count (${agg.total}).`,
      "Re-check staff gender values.", href));
  }
  for (const [label, rows] of [
    ["Qualification", agg.byQualification],
    ["Employment type", agg.byEmployment],
    ["Training", agg.byTraining],
  ] as const) {
    const sum = rows.reduce((s, r) => s + r.counts.total, 0);
    if (sum !== agg.total) {
      out.push(issue("error", "teachers", "teacher-category-sum",
        `${label} totals (${sum}) do not equal teacher count (${agg.total}).`,
        `Each teacher needs exactly one ${label.toLowerCase()} value.`, href));
    }
    const unknown = rows.find((r) => r.key === "unknown")?.counts.total ?? 0;
    if (unknown > 0) {
      out.push(issue("warning", "teachers", "teacher-unknown",
        `${unknown} teacher(s) have no ${label.toLowerCase()} recorded.`,
        `Fill ${label.toLowerCase()} for every teacher before submission.`, href));
    }
  }
  const filledPositions = (profile?.teacherPositions ?? [])
    .reduce((sum, pos) => sum + (pos.filled || 0), 0);
  if (filledPositions > 0 && agg.total > 0 && filledPositions !== agg.total) {
    out.push(issue("warning", "teachers", "positions-headcount",
      `Filled teacher positions (${filledPositions}) do not match the teaching-staff headcount (${agg.total}).`,
      "Reconcile approved/filled positions with staff records (private-funded teachers may explain a difference).",
      "/dashboard/iemis/school-profile"));
  }
  for (const pos of profile?.teacherPositions ?? []) {
    if (pos.filled > pos.approved) {
      out.push(issue("warning", "teachers", "positions-overfilled",
        `${pos.band}: filled positions (${pos.filled}) exceed approved (${pos.approved}).`,
        "Check approved (darbandi) vs filled counts, or record private-funded teachers separately.",
        "/dashboard/iemis/school-profile"));
    }
    if (pos.approved < 0 || pos.filled < 0) {
      out.push(issue("error", "teachers", "positions-negative",
        `${pos.band}: teacher position counts cannot be negative.`,
        "Correct the position counts.", "/dashboard/iemis/school-profile"));
    }
  }
  return out;
}

export function validateProfile(
  profile: IemisSchoolProfile | null | undefined
): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const href = "/dashboard/iemis/school-profile";
  if (!profile) {
    out.push(issue("error", "profile", "profile-missing",
      "School IEMIS profile has not been filled in.",
      "Complete the school profile (IEMIS code, location, levels).", href));
    return out;
  }
  for (const key of PROFILE_REQUIRED) {
    const v = profile[key];
    if (v === undefined || v === null || v === ""
      || (Array.isArray(v) && v.length === 0)) {
      out.push(issue("error", "profile", "profile-field",
        `School profile field "${key}" is missing.`,
        "Fill it in the school profile form.", href));
    }
  }
  if (profile.iemisCode && !/^\d{9}$/.test(profile.iemisCode.trim())) {
    out.push(issue("warning", "profile", "iemis-code-format",
      `IEMIS code "${profile.iemisCode}" is not 9 digits.`,
      "CEHRD school codes are typically 9 digits; verify against the portal profile page (never enter your portal password here).",
      href));
  }
  if (profile.gpsLat !== undefined || profile.gpsLng !== undefined) {
    const { gpsLat: lat, gpsLng: lng } = profile;
    if (lat === undefined || lng === undefined
      || lat < 26 || lat > 31 || lng < 80 || lng > 89) {
      out.push(issue("warning", "profile", "gps-bounds",
        "GPS coordinates look outside Nepal (lat 26-31, lng 80-89).",
        "Re-check latitude/longitude order and values.", href));
    }
  }
  if (profile.ward !== undefined && (profile.ward < 1 || profile.ward > 35)) {
    out.push(issue("warning", "profile", "ward-range",
      `Ward number ${profile.ward} looks unusual.`,
      "Verify the ward number with the local level.", href));
  }
  const bsDates: [string, string | undefined][] = [
    ["registration date", profile.registrationDateBs],
    ["SMC formed date", profile.management?.smcFormedDateBs],
    ["PTA formed date", profile.management?.ptaFormedDateBs],
    ["social audit date", profile.management?.socialAuditDateBs],
  ];
  for (const [label, value] of bsDates) {
    if (value && !isValidBsDate(value)) {
      out.push(issue("error", "profile", "bs-date-invalid",
        `School profile ${label} "${value}" is not a real BS date.`,
        "Use a valid BS date in YYYY-MM-DD form.", href));
    }
  }
  if (profile.establishedYearBs !== undefined
    && (!Number.isInteger(profile.establishedYearBs)
      || profile.establishedYearBs < 1900
      || profile.establishedYearBs > currentBsYear() + 1)) {
    out.push(issue("error", "profile", "established-year-invalid",
      `Established year "${profile.establishedYearBs}" BS looks wrong.`,
      "Enter the BS year the school was established.", href));
  }
  const nonNegProfile: [string, number | undefined][] = [
    ["shifts", profile.shifts],
    ["ECED facilitators", profile.eced?.facilitators],
    ["trained ECED facilitators", profile.eced?.facilitatorTrained],
    ["ECED rooms", profile.eced?.rooms],
  ];
  for (const [label, value] of nonNegProfile) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      out.push(issue("error", "profile", "profile-negative",
        `School profile ${label} cannot be negative.`,
        "Correct the count in the school profile.", href));
    }
  }
  if ((profile.eced?.facilitatorTrained ?? 0) > (profile.eced?.facilitators ?? 0)
    && profile.eced?.facilitators !== undefined) {
    out.push(issue("error", "profile", "eced-trained-exceeds",
      "Trained ECED facilitators exceed total ECED facilitators.",
      "Trained must be a subset of total facilitators.", href));
  }
  return out;
}

export function validateInfrastructure(
  infra: IemisInfrastructure | null | undefined,
  enrolmentTotal: number
): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const href = "/dashboard/iemis/infrastructure";
  if (!infra) {
    out.push(issue("error", "infrastructure", "infra-missing",
      "Infrastructure inventory has not been filled in for this session.",
      "Complete classrooms, toilets, water, library/labs and ICT counts.", href));
    return out;
  }
  const nonNeg: (keyof IemisInfrastructure)[] = [
    "landAreaSqm", "buildings", "classroomsTotal", "classroomsUsable",
    "classroomsEcEd", "roomsOffice", "roomsStore", "toiletsGirls",
    "toiletsBoys", "toiletsTeachers", "toiletsAccessible", "libraryBooks",
    "computersTotal", "computersWorking", "playgroundAreaSqm",
  ];
  for (const k of nonNeg) {
    const v = infra[k];
    if (typeof v === "number" && (!Number.isFinite(v) || v < 0)) {
      out.push(issue("error", "infrastructure", "infra-negative",
        `Infrastructure field "${k}" is negative or invalid.`,
        "Counts and areas cannot be negative.", href));
    }
  }
  if ((infra.classroomsEcEd ?? 0) > (infra.classroomsTotal ?? 0)
    && infra.classroomsTotal !== undefined) {
    out.push(issue("error", "infrastructure", "eced-rooms-exceed",
      "ECED rooms exceed total classrooms.",
      "ECED rooms must be a subset of total classrooms.", href));
  }
  if ((infra.classroomsUsable ?? 0) > (infra.classroomsTotal ?? 0)
    && infra.classroomsTotal !== undefined) {
    out.push(issue("error", "infrastructure", "classrooms-usable",
      "Usable classrooms exceed total classrooms.",
      "Usable must be a subset of total.", href));
  }
  if ((infra.computersWorking ?? 0) > (infra.computersTotal ?? 0)
    && infra.computersTotal !== undefined) {
    out.push(issue("error", "infrastructure", "computers-working",
      "Working computers exceed total computers.",
      "Working must be a subset of total.", href));
  }
  if (enrolmentTotal > 0 && infra.toiletsGirls === 0) {
    out.push(issue("warning", "infrastructure", "toilets-girls",
      "No girls' toilets recorded.",
      "Verify; IEMIS reports toilets by gender.", href));
  }
  if (enrolmentTotal > 0 && infra.toiletsBoys === 0) {
    out.push(issue("warning", "infrastructure", "toilets-boys",
      "No boys' toilets recorded.",
      "Verify; IEMIS reports toilets by gender.", href));
  }
  return out;
}

export function validateCommittees(
  committees: IemisCommittees | null | undefined
): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const href = "/dashboard/iemis/committees";
  if (!committees || (committees.smc.length === 0 && committees.pta.length === 0)) {
    out.push(issue("warning", "committees", "committees-missing",
      "SMC / PTA members have not been recorded.",
      "Add School Management Committee and Parent-Teacher Association members.", href));
    return out;
  }
  for (const [label, value] of [
    ["SMC formed date", committees.smcFormedDateBs],
    ["PTA formed date", committees.ptaFormedDateBs],
  ] as const) {
    if (value && !isValidBsDate(value)) {
      out.push(issue("error", "committees", "bs-date-invalid",
        `${label} "${value}" is not a real BS date.`,
        "Use a valid BS date in YYYY-MM-DD form.", href));
    }
  }
  for (const [label, members] of [["SMC", committees.smc], ["PTA", committees.pta]] as const) {
    if (members.filter((m) => /chair/i.test(m.role)).length > 1) {
      out.push(issue("warning", "committees", "committee-multiple-chairs",
        `${label} has more than one chairperson recorded.`,
        "Mark exactly one member as Chairperson.", href));
    }
    if (members.length === 0) {
      out.push(issue("warning", "committees", "committee-empty",
        `${label} has no members recorded.`, `Add ${label} members.`, href));
      continue;
    }
    if (!members.some((m) => /chair/i.test(m.role))) {
      out.push(issue("warning", "committees", "committee-chair",
        `${label} has no chairperson recorded.`,
        "Mark one member's role as Chairperson.", href));
    }
    const unnamed = members.filter((m) => !m.name.trim()).length;
    if (unnamed > 0) {
      out.push(issue("error", "committees", "committee-unnamed",
        `${label} has ${unnamed} member(s) without a name.`,
        "Every committee member needs a name.", href));
    }
  }
  return out;
}

export function validateFinance(
  finance: IemisFinance | null | undefined
): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const href = "/dashboard/iemis/export";
  if (!finance) {
    out.push(issue("warning", "finance", "finance-missing",
      "Finance & grants summary has not been filled in.",
      "Enter grants, income and expenditure for Flash II.", href));
    return out;
  }
  const financeFields: [string, number | undefined][] = [
    ["opening balance", finance.openingBalance],
    ...Object.entries(finance.grants ?? {}).map(([k, v]) => [`grants.${k}`, v] as [string, number | undefined]),
    ...Object.entries(finance.income ?? {}).map(([k, v]) => [`income.${k}`, v] as [string, number | undefined]),
    ...Object.entries(finance.expenditure ?? {}).map(([k, v]) => [`expenditure.${k}`, v] as [string, number | undefined]),
  ];
  for (const [label, value] of financeFields) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      out.push(issue("error", "finance", "finance-negative",
        `Finance field "${label}" is negative or invalid (NPR ${value}).`,
        "Grants, income, expenditure and opening balance cannot be negative; record refunds/adjustments as expenditure notes, not negative income.", href));
    }
  }
  if (finance.auditDateBs && !isValidBsDate(finance.auditDateBs)) {
    out.push(issue("error", "finance", "bs-date-invalid",
      `Audit date "${finance.auditDateBs}" is not a real BS date.`,
      "Use a valid BS date in YYYY-MM-DD form.", href));
  }
  if (finance.auditDone && !finance.auditDateBs) {
    out.push(issue("warning", "finance", "finance-audit-date-missing",
      "Audit is marked done but no audit date (BS) is recorded.",
      "Record the audit date.", href));
  }
  const summary = summarizeFinance(finance);
  if (summary.closingBalance < 0) {
    out.push(issue("warning", "finance", "finance-negative-balance",
      `Closing balance is negative (NPR ${summary.closingBalance.toLocaleString("en-IN")}).`,
      "Check opening balance, grants/income and expenditure figures.", href));
  }
  if (summary.expenditureTotal > 0 && !finance.auditDone) {
    out.push(issue("warning", "finance", "finance-audit",
      "Expenditure recorded but audit not marked done.",
      "Record the audit status/date when the audit is complete.", href));
  }
  return out;
}

/* ------------------------------------------------------- Flash I / Flash II */

/** Current BS (Bikram Sambat) year for an AD date (see adToBs table). */
export function currentBsYear(date: Date = new Date()): number {
  const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return adToBs(iso)?.year ?? date.getFullYear() + 57;
}

export function sessionOptions(
  current: number = currentBsYear(), count = 5
): string[] {
  return Array.from({ length: count }, (_, i) => String(current - i));
}

export type FlashKind = "flash1" | "flash2";

export const FLASH_LABELS: Record<FlashKind, string> = {
  flash1: "Flash I (start of session)",
  flash2: "Flash II (end of session)",
};

/**
 * Default deadlines as BS month/day labels. CEHRD/local levels announce the
 * exact dates each year (Flash I around Jestha, Flash II around Asar in
 * recent practice) — these are configurable defaults, NOT official dates.
 */
export type FlashDeadlines = Record<FlashKind, { bsMonth: string; bsDay: number; note: string }>;

export const DEFAULT_FLASH_DEADLINES: FlashDeadlines = {
  flash1: { bsMonth: "Jestha", bsDay: 31, note: "Default only — confirm this year's CEHRD/local-level notice." },
  flash2: { bsMonth: "Asar", bsDay: 31, note: "Default only — confirm this year's CEHRD/local-level notice." },
};

export type FlashTask = {
  id: string;
  flash: FlashKind;
  section: string;
  label: string;
  href: string;
};

/** Checklist mirroring the CEHRD Flash I / II task groups. */
export const FLASH_TASKS: FlashTask[] = [
  { id: "f1-profile", flash: "flash1", section: "profile", label: "Verify school profile (IEMIS code, location, levels, ECED)", href: "/dashboard/iemis/school-profile" },
  { id: "f1-enrolment", flash: "flash1", section: "students", label: "Grade/section enrolment by gender, incl. new admissions", href: "/dashboard/iemis/students" },
  { id: "f1-equity", flash: "flash1", section: "students", label: "Caste/ethnicity, disability, scholarship, mother-tongue counts", href: "/dashboard/iemis/students" },
  { id: "f1-teachers", flash: "flash1", section: "teachers", label: "Teacher details: qualification, employment type, training, positions", href: "/dashboard/iemis/teachers" },
  { id: "f1-infra", flash: "flash1", section: "infrastructure", label: "Infrastructure, toilets, water, library/labs, ICT inventory", href: "/dashboard/iemis/infrastructure" },
  { id: "f1-committees", flash: "flash1", section: "committees", label: "SMC and PTA member lists", href: "/dashboard/iemis/committees" },
  { id: "f1-validate", flash: "flash1", section: "validation", label: "Clear all validation errors in this app", href: "/dashboard/iemis" },
  { id: "f1-export", flash: "flash1", section: "export", label: "Export Flash I files and enter them manually in the CEHRD portal", href: "/dashboard/iemis/export" },
  { id: "f2-attendance", flash: "flash2", section: "attendance", label: "Monthly/annual student attendance", href: "/dashboard/iemis/export" },
  { id: "f2-achievement", flash: "flash2", section: "achievement", label: "Final exam achievement by grade", href: "/dashboard/iemis/export" },
  { id: "f2-status", flash: "flash2", section: "transitions", label: "Year-end status: passed/repeated/dropout/transfer (balanced vs enrolment)", href: "/dashboard/iemis/students" },
  { id: "f2-efficiency", flash: "flash2", section: "transitions", label: "Review promotion, repetition and dropout rates", href: "/dashboard/iemis" },
  { id: "f2-finance", flash: "flash2", section: "finance", label: "Grants, income, expenditure and audit status", href: "/dashboard/iemis/export" },
  { id: "f2-infra-update", flash: "flash2", section: "infrastructure", label: "Update infrastructure changes / damage (EiE) if any", href: "/dashboard/iemis/infrastructure" },
  { id: "f2-validate", flash: "flash2", section: "validation", label: "Clear all validation errors in this app", href: "/dashboard/iemis" },
  { id: "f2-export", flash: "flash2", section: "export", label: "Export Flash II files and enter them manually in the CEHRD portal", href: "/dashboard/iemis/export" },
];

export type ChecklistEntry = {
  done: boolean;
  doneAt?: string; // ISO timestamp
  doneBy?: string; // email of the admin who ticked it
  note?: string;
};

export type SubmissionState = {
  session: string;
  flash: FlashKind;
  checklist: Record<string, ChecklistEntry>;
  deadlines?: FlashDeadlines;
  finance?: IemisFinance;
  /** Set after the manual portal entry is finished. No portal credentials. */
  portalSubmittedAt?: string;
  portalSubmittedBy?: string;
  note?: string;
  updatedAt?: string;
  updatedBy?: string;
};

export function checklistProgress(
  flash: FlashKind,
  checklist: Record<string, ChecklistEntry> | undefined
): { done: number; total: number; pct: number } {
  const tasks = FLASH_TASKS.filter((t) => t.flash === flash);
  const done = tasks.filter((t) => checklist?.[t.id]?.done).length;
  return {
    done, total: tasks.length,
    pct: tasks.length ? Math.round((done / tasks.length) * 100) : 0,
  };
}

/**
 * The "clear validation errors" and "export / portal entry" tasks cannot be
 * ticked while validation errors are outstanding — otherwise the checklist
 * can read 100% for a return that is not submittable. Other tasks may be
 * ticked as progress.
 */
export function canCompleteChecklistTask(
  taskId: string, issues: ValidationIssue[]
): { ok: boolean; reason?: string } {
  const errors = issues.filter((i) => i.severity === "error").length;
  if (errors > 0 && /-(validate|export)$/.test(taskId)) {
    return {
      ok: false,
      reason: `Fix ${errors} validation error(s) first — this task cannot be completed while errors are outstanding.`,
    };
  }
  return { ok: true };
}

/* ------------------------------------------------------------ full report */

export type IemisReport = {
  session: string;
  currentSession: string;
  /** True when the selected session is not the current one: student/staff
   *  enrolment is a current snapshot (no historical roster is stored), so
   *  those tables must not be exported under the selected session. */
  currentDataOnly: boolean;
  sessionNote: string | null;
  examTerm?: string;
  enrolment: EnrolmentAggregate;
  attendance: AttendanceAggregate;
  achievement: AchievementRow[];
  transitions: TransitionRow[];
  efficiency: EfficiencyRates;
  teachers: TeacherAggregate;
  financeSummary: FinanceSummary;
  completeness: SectionCompleteness[];
  issues: ValidationIssue[];
  overallPct: number;
  /** Ready only at 100% completeness with no validation errors, current session. */
  readyToSubmit: boolean;
};

export function computeIemisReport(ds: IemisDataset): IemisReport {
  const refDate = ds.refDate ?? new Date();
  const currentSession = ds.currentSession ?? String(currentBsYear(refDate));
  const currentDataOnly = ds.session !== currentSession;
  const examTerm = ds.examTerm === undefined
    ? defaultExamTerm(ds.marks.map((m) => m.exam_term))
    : (ds.examTerm || undefined);
  const enrolment = aggregateEnrolment(ds.students, ds.classes,
    { refDate, session: ds.session });
  const attendance = aggregateAttendance(ds.attendance, ds.students, ds.classes,
    { session: ds.session });
  const achievement = aggregateAchievement(ds.marks, ds.students, ds.classes,
    { examTerm, session: ds.session, currentSession });
  const transitions = aggregateTransitions(ds.students, ds.classes,
    { session: ds.session });
  // IEMIS teacher headcount is teaching staff only, never all staff.
  const teachers = aggregateTeachers(ds.staff,
    { refDate, teachersOnly: true, session: ds.session });
  const completeness = sectionCompleteness(
    ds, enrolment, teachers, transitions, attendance, achievement);
  const issues = [
    ...validateProfile(ds.profile),
    ...validateLevels(ds.profile, enrolment),
    ...validateEnrolment(enrolment),
    ...validateStudentRecords(ds.students, refDate),
    ...validateTeachers(teachers, ds.profile),
    ...validateStaffRecords(ds.staff),
    ...validateInfrastructure(ds.infrastructure, enrolment.total),
    ...validateCommittees(ds.committees),
    ...validateTransitions(transitions),
    ...validateAttendance(attendance),
    ...validateFinance(ds.finance),
  ];
  if (currentDataOnly) {
    issues.push(issue("warning", "session", "current-data-only",
      `Session ${ds.session} BS is not the current session (${currentSession} BS). Student/staff enrolment, year-end status and the school profile below are the CURRENT snapshot — no historical roster is stored — so they are excluded from ${ds.session} submission exports. Attendance, published marks, infrastructure, committees and finance are session-scoped.`,
      "Select the current session for enrolment/teacher submission tables, or use the session-scoped tables for a past session.",
      "/dashboard/iemis"));
  }
  const taggedElsewhere = activeStudents(ds.students).filter(
    (st) => recordInSession(st.academic_year, ds.session) === false).length;
  if (taggedElsewhere > 0) {
    issues.push(issue("warning", "session", "records-other-session",
      `${taggedElsewhere} active student(s) are tagged with a different academic year and are excluded from session ${ds.session} BS enrolment.`,
      "Update their academic_year if they belong to this session.",
      "/dashboard/iemis/students"));
  }
  if (achievement.length === 0 && ds.marks.length > 0) {
    issues.push(issue("warning", "achievement", "achievement-unpublished",
      `No published ${examTerm ? `"${examTerm}" ` : ""}marks count toward achievement for session ${ds.session} BS (unpublished, other-session, archived-student and duplicate marks are excluded).`,
      "Publish the final-exam marks for this session before Flash II.",
      "/dashboard/marks"));
  }
  const overallPct = overallCompleteness(completeness);
  const errorCount = issues.filter((i) => i.severity === "error").length;
  return {
    session: ds.session, currentSession, currentDataOnly,
    sessionNote: currentDataOnly
      ? `Current-data-only: enrolment/teachers/profile are the ${currentSession} BS snapshot, not ${ds.session} BS, and are omitted from ${ds.session} submission exports.`
      : null,
    examTerm,
    enrolment, attendance, achievement, transitions,
    efficiency: internalEfficiency(transitions), teachers,
    financeSummary: summarizeFinance(ds.finance), completeness, issues,
    overallPct,
    readyToSubmit: !currentDataOnly && overallPct >= 100 && errorCount === 0,
  };
}

/* ------------------------------------------------------------------ export */

export type ExportTable = {
  id: string;
  title: string;
  filename: string;
  headers: string[];
  rows: (string | number)[][];
  /** Which Flash return the table belongs to; "working" = admin working
   *  list (contains names), never part of a submission download. */
  flash: FlashKind | "both" | "working";
  submission: boolean;
};

/** CSV text with formula-injection-safe escaping (lib/security.ts). */
export function exportTableToCsv(table: ExportTable): string {
  return [csvRow(table.headers), ...table.rows.map((r) => csvRow(r))].join("\r\n") + "\r\n";
}

const genderCells = (c: GenderCounts): number[] =>
  [c.female, c.male, c.other, c.unknown, c.total];

const GENDER_HEADERS = ["Female", "Male", "Other", "Not recorded", "Total"];

const yesNo = (v: boolean | undefined): string =>
  v === undefined ? "" : v ? "Yes" : "No";

/**
 * Submission-ready tables per section, tagged Flash I / Flash II / both.
 * These are for MANUAL entry into the CEHRD portal (or attaching to
 * local-level reporting) — there is no API upload. Aggregate tables contain
 * no student names; the committees table DOES contain committee members'
 * names/roles (the portal asks for them) and the head teacher's name is in
 * the profile — treat those files as personal data. Only the working lists
 * (missing fields, validation) name individual students/teachers.
 *
 * For a non-current session, current-snapshot tables (profile, enrolment,
 * teachers, transitions) are omitted rather than mislabelled with that
 * session; session-scoped tables (attendance, achievement, infrastructure,
 * committees, finance) remain.
 */
export function buildExportTables(
  ds: IemisDataset, report: IemisReport
): ExportTable[] {
  const s = ds.session;
  const t = (
    id: string, title: string, flash: ExportTable["flash"],
    headers: string[], rows: (string | number)[][]
  ): ExportTable => ({
    id, title, headers, rows, flash,
    submission: flash !== "working",
    filename: flash === "flash1" || flash === "flash2"
      ? `iemis-${s}-${flash}-${id}.csv`
      : `iemis-${s}-${id}.csv`,
  });
  const p = ds.profile ?? {};
  const infra = ds.infrastructure ?? {};
  const fin = ds.finance ?? {};
  const e = report.enrolment;
  const categoryTable = (
    id: string, title: string, flash: ExportTable["flash"],
    firstHeader: string, rows: CategoryRow[], totalCounts: GenderCounts
  ) => t(id, title, flash, [firstHeader, ...GENDER_HEADERS], [
    ...rows.map((r) => [r.label, ...genderCells(r.counts)]),
    ["TOTAL", ...genderCells(totalCounts)],
  ]);
  // Every known category appears (zero rows included) so totals reconcile
  // against the portal form instead of silently omitting empty categories.
  const withAllCategories = <T extends string>(
    rows: CategoryRow<T>[], order: readonly T[], labels: Record<T, string>
  ): CategoryRow<T>[] => order.map((key) =>
    rows.find((r) => r.key === key)
    ?? { key, label: labels[key], counts: emptyGender() });
  const teacherTotal = report.teachers.byGender;

  const currentSnapshot: ExportTable[] = report.currentDataOnly ? [] : [
    t("school-profile", "School profile", "both", ["Field", "Value"], [
      ["Session (BS)", s],
      ["IEMIS code", p.iemisCode ?? ""],
      ["School name", p.schoolName ?? ""],
      ["School type", p.schoolType ?? ""],
      ["Management type", p.managementType ?? ""],
      ["Levels offered", (p.levelsOffered ?? []).join(", ")],
      ["Established (BS)", p.establishedYearBs ?? ""],
      ["Registration number", p.registrationNumber ?? ""],
      ["Registration date (BS)", p.registrationDateBs ?? ""],
      ["Province", p.province ?? ""],
      ["District", p.district ?? ""],
      ["Local level", p.localLevel ?? ""],
      ["Ward", p.ward ?? ""],
      ["Tole / village", p.tole ?? ""],
      ["GPS latitude", p.gpsLat ?? ""],
      ["GPS longitude", p.gpsLng ?? ""],
      ["Phone", p.phone ?? ""],
      ["Email", p.email ?? ""],
      ["Website", p.website ?? ""],
      ["Head teacher", p.headTeacherName ?? ""],
      ["Head teacher phone", p.headTeacherPhone ?? ""],
      ["Medium of instruction", p.mediumOfInstruction ?? ""],
      ["Shifts", p.shifts ?? ""],
      ["Runs ECED", yesNo(p.eced?.hasEced)],
      ["ECED type", p.eced?.type ?? ""],
      ["ECED facilitators", p.eced?.facilitators ?? ""],
      ["ECED facilitators (trained)", p.eced?.facilitatorTrained ?? ""],
      ["ECED rooms", p.eced?.rooms ?? ""],
      ["SMC formed date (BS)", p.management?.smcFormedDateBs ?? ""],
      ["PTA formed date (BS)", p.management?.ptaFormedDateBs ?? ""],
      ["Social audit done", yesNo(p.management?.socialAuditDone)],
      ["Social audit date (BS)", p.management?.socialAuditDateBs ?? ""],
      ["School Improvement Plan prepared", yesNo(p.management?.schoolImprovementPlan)],
    ]),
    t("enrolment-by-grade", "Enrolment by grade and gender", "flash1",
      ["Grade", ...GENDER_HEADERS, "New admissions"],
      [
        ...IEMIS_LEVELS.map((level) => {
          const row = e.byGrade.find((r) => r.level === level);
          return [levelLabel(level),
            ...genderCells(row?.counts ?? emptyGender()),
            row?.newAdmissions ?? 0];
        }),
        ...(e.unmapped.length
          ? [["Unmapped class (fix before submission)",
              ...genderCells(e.unmappedCounts), 0]]
          : []),
        ["TOTAL", ...genderCells(e.byGender), e.newAdmissions],
      ]),
    t("enrolment-by-section", "Enrolment by grade, section and gender", "flash1",
      ["Grade", "Section", ...GENDER_HEADERS],
      [
        ...e.byGrade.flatMap((r) =>
          r.sections.map((sec) => [r.label, sec.section, ...genderCells(sec.counts)])),
        ...(e.unmapped.length
          ? [["Unmapped class (fix before submission)", "—",
              ...genderCells(e.unmappedCounts)]]
          : []),
        ["TOTAL", "", ...genderCells(e.byGender)],
      ]),
    categoryTable("enrolment-by-ethnicity",
      "Enrolment by caste/ethnicity and gender", "flash1", "Caste/ethnicity",
      withAllCategories(e.byEthnicity, ETHNICITIES, ETHNICITY_LABELS), e.byGender),
    categoryTable("enrolment-by-disability",
      "Enrolment by disability and gender", "flash1", "Disability",
      withAllCategories(e.byDisability, DISABILITIES, DISABILITY_LABELS), e.byGender),
    categoryTable("enrolment-by-scholarship",
      "Enrolment by scholarship and gender", "flash1", "Scholarship",
      withAllCategories(e.byScholarship, SCHOLARSHIPS, SCHOLARSHIP_LABELS), e.byGender),
    categoryTable("enrolment-by-mother-tongue",
      "Enrolment by mother tongue and gender", "flash1", "Mother tongue",
      e.byMotherTongue, e.byGender),
    categoryTable("enrolment-by-age",
      "Enrolment by age band and gender", "flash1", "Age band",
      e.byAgeBand, e.byGender),
    t("status-transitions", "Year-end status transitions by grade", "flash2",
      ["Grade", "Enrolment",
        ...TRANSITION_STATUSES.map((k) => TRANSITION_LABELS[k]),
        "Recorded", "Balance (must be 0)"],
      [
        ...report.transitions.map((r) => [
          r.label, r.enrolment,
          ...TRANSITION_STATUSES.map((k) => r.counts[k]),
          r.recorded, r.balance,
        ]),
        ...(e.unmapped.length
          ? [["Unmapped class (fix before submission)", e.unmapped.length,
              ...TRANSITION_STATUSES.map(() => 0), 0, e.unmapped.length]]
          : []),
        ["TOTAL",
          report.transitions.reduce((sum, r) => sum + r.enrolment, 0) + e.unmapped.length,
          ...TRANSITION_STATUSES.map((k) =>
            report.transitions.reduce((sum, r) => sum + r.counts[k], 0)),
          report.transitions.reduce((sum, r) => sum + r.recorded, 0),
          report.transitions.reduce((sum, r) => sum + r.balance, 0) + e.unmapped.length],
      ]),
    categoryTable("teachers-by-qualification",
      "Teachers by qualification and gender", "flash1", "Qualification",
      withAllCategories(report.teachers.byQualification, QUALIFICATIONS,
        QUALIFICATION_LABELS), teacherTotal),
    categoryTable("teachers-by-employment",
      "Teachers by employment type and gender", "flash1", "Employment type",
      withAllCategories(report.teachers.byEmployment, EMPLOYMENT_TYPES,
        EMPLOYMENT_LABELS), teacherTotal),
    categoryTable("teachers-by-training",
      "Teachers by training and gender", "flash1", "Training",
      withAllCategories(report.teachers.byTraining, TRAINING_STATES,
        { trained: "Trained", partial: "Partially trained",
          untrained: "Untrained", unknown: "Not recorded" }), teacherTotal),
    categoryTable("teachers-by-experience",
      "Teachers by experience and gender", "flash1", "Experience",
      report.teachers.byExperienceBand, teacherTotal),
    categoryTable("teachers-by-level",
      "Teachers by teaching level and gender", "flash1", "Teaching level",
      report.teachers.byTeachingLevel, teacherTotal),
    categoryTable("teachers-by-subject",
      "Teachers by subject and gender", "flash1", "Subject",
      report.teachers.bySubject, teacherTotal),
    categoryTable("teachers-by-ethnicity",
      "Teachers by caste/ethnicity and gender", "flash1", "Caste/ethnicity",
      withAllCategories(report.teachers.byEthnicity, ETHNICITIES,
        ETHNICITY_LABELS), teacherTotal),
    t("teacher-positions", "Approved vs filled teacher positions", "flash1",
      ["Level band", "Approved", "Filled", "Vacant"],
      [
        ...(p.teacherPositions ?? []).map((pos) =>
          [pos.band, pos.approved, pos.filled, pos.approved - pos.filled]),
        ["TOTAL",
          (p.teacherPositions ?? []).reduce((sum, x) => sum + x.approved, 0),
          (p.teacherPositions ?? []).reduce((sum, x) => sum + x.filled, 0),
          (p.teacherPositions ?? []).reduce((sum, x) => sum + x.approved - x.filled, 0)],
      ]),
  ];

  const sessionScoped: ExportTable[] = [
    t("attendance-monthly", "Attendance by BS month and grade", "flash2",
      ["BS month", "Grade", "School days", "Records", "Present (incl. late)",
        "Absent", "Late", "Attendance %", "Avg days present / student"],
      report.attendance.monthly.flatMap((r) => {
        const rows: (string | number)[][] = [[
          r.periodLabel, r.label, r.schoolDays, r.records, r.present, r.absent,
          r.late, r.attendancePct ?? "", r.avgDaysPresentPerStudent ?? "",
        ]];
        if (r.level === "ALL") {
          // Students in unmapped classes count in ALL but in no grade row;
          // show the difference explicitly so grade rows reconcile to ALL.
          const graded = report.attendance.monthly.filter(
            (x) => x.period === r.period && x.level !== "ALL");
          const unmappedRecords = r.records
            - graded.reduce((sum, x) => sum + x.records, 0);
          if (unmappedRecords > 0) {
            rows.push([r.periodLabel,
              "Unmapped class (fix before submission)", "",
              unmappedRecords,
              r.present - graded.reduce((sum, x) => sum + x.present, 0),
              r.absent - graded.reduce((sum, x) => sum + x.absent, 0),
              r.late - graded.reduce((sum, x) => sum + x.late, 0), "", ""]);
          }
        }
        return rows;
      })),
    t("attendance-annual", "Annual attendance by grade", "flash2",
      ["Grade", "School days", "Records", "Present (incl. late)", "Absent",
        "Late", "Attendance %", "Avg days present / student"],
      report.attendance.annual.flatMap((r) => {
        const rows: (string | number)[][] = [[
          r.label, r.schoolDays, r.records, r.present, r.absent, r.late,
          r.attendancePct ?? "", r.avgDaysPresentPerStudent ?? "",
        ]];
        if (r.level === "ALL") {
          const graded = report.attendance.annual.filter((x) => x.level !== "ALL");
          const unmappedRecords = r.records
            - graded.reduce((sum, x) => sum + x.records, 0);
          if (unmappedRecords > 0) {
            rows.push(["Unmapped class (fix before submission)", "",
              unmappedRecords,
              r.present - graded.reduce((sum, x) => sum + x.present, 0),
              r.absent - graded.reduce((sum, x) => sum + x.absent, 0),
              r.late - graded.reduce((sum, x) => sum + x.late, 0), "", ""]);
          }
        }
        return rows;
      })),
    t("achievement", "Final exam achievement by grade (published marks, incl. practical)",
      "flash2",
      ["Grade", "Exam term", "Students assessed", "Average %", "Passed", "Pass %",
        ...ACHIEVEMENT_BANDS],
      report.achievement.map((r) => [
        r.label, report.examTerm ?? "All terms", r.studentsAssessed,
        r.avgPct ?? "", r.passCount, r.passPct ?? "",
        ...ACHIEVEMENT_BANDS.map((b) => r.bands[b] ?? 0),
      ])),
    t("infrastructure", "Infrastructure inventory", "both", ["Item", "Value"], [
      ["Session (BS)", s],
      ["Land area (sq m)", infra.landAreaSqm ?? ""],
      ["Buildings", infra.buildings ?? ""],
      ["Classrooms (total)", infra.classroomsTotal ?? ""],
      ["Classrooms (usable)", infra.classroomsUsable ?? ""],
      ["ECED rooms", infra.classroomsEcEd ?? ""],
      ["Office rooms", infra.roomsOffice ?? ""],
      ["Store rooms", infra.roomsStore ?? ""],
      ["Toilets - girls", infra.toiletsGirls ?? ""],
      ["Toilets - boys", infra.toiletsBoys ?? ""],
      ["Toilets - teachers", infra.toiletsTeachers ?? ""],
      ["Toilets - accessible", infra.toiletsAccessible ?? ""],
      ["Water source", infra.waterSource ?? ""],
      ["Safe drinking water", yesNo(infra.drinkingWaterSafe)],
      ["Handwashing facility", yesNo(infra.handwashingFacility)],
      ["Library", yesNo(infra.library)],
      ["Library books", infra.libraryBooks ?? ""],
      ["Science lab", yesNo(infra.scienceLab)],
      ["Computer lab", yesNo(infra.computerLab)],
      ["Computers (total)", infra.computersTotal ?? ""],
      ["Computers (working)", infra.computersWorking ?? ""],
      ["Internet", yesNo(infra.internet)],
      ["Electricity", yesNo(infra.electricity)],
      ["Playground", yesNo(infra.playground)],
      ["Playground area (sq m)", infra.playgroundAreaSqm ?? ""],
      ["Boundary wall", infra.boundaryWall ?? ""],
      ["Furniture adequate", yesNo(infra.furnitureAdequate)],
      ["Ramp / accessible entry", yesNo(infra.rampAccessible)],
      ["Building damage", infra.buildingDamage ?? ""],
      ["EiE / disaster plan", yesNo(infra.eiePlan)],
      ["First-aid kit", yesNo(infra.firstAidKit)],
      ["Fire extinguisher", yesNo(infra.fireExtinguisher)],
    ]),
    // Personal data: committee member names are required by the portal.
    t("committees", "SMC / PTA members (contains member names)", "flash1",
      ["Committee", "Name", "Role", "Gender", "Caste/ethnicity",
        "Committee formed (BS)"],
      [
        ...(ds.committees?.smc ?? []).map((m) =>
          ["SMC", m.name, m.role, m.gender ?? "", m.ethnicity ?? "",
            ds.committees?.smcFormedDateBs ?? ""]),
        ...(ds.committees?.pta ?? []).map((m) =>
          ["PTA", m.name, m.role, m.gender ?? "", m.ethnicity ?? "",
            ds.committees?.ptaFormedDateBs ?? ""]),
      ]),
    t("finance", "Finance and grants breakdown (NPR)", "flash2",
      ["Item", "Amount (NPR)"], [
        ["Opening balance", fin.openingBalance ?? ""],
        ["Grant — teacher salary", fin.grants?.teacherSalary ?? ""],
        ["Grant — per-capita funding (PCF)", fin.grants?.perCapitaFunding ?? ""],
        ["Grant — scholarship", fin.grants?.scholarship ?? ""],
        ["Grant — textbooks", fin.grants?.textbook ?? ""],
        ["Grant — infrastructure", fin.grants?.infrastructure ?? ""],
        ["Grant — other", fin.grants?.other ?? ""],
        ["Government grants (total)", report.financeSummary.grantsTotal],
        ["Income — fees collected", fin.income?.fees ?? ""],
        ["Income — local level", fin.income?.localLevel ?? ""],
        ["Income — donations", fin.income?.donations ?? ""],
        ["Income — other", fin.income?.other ?? ""],
        ["Other income (total)", report.financeSummary.incomeTotal],
        ["Expenditure — teacher salary", fin.expenditure?.teacherSalary ?? ""],
        ["Expenditure — operations", fin.expenditure?.operations ?? ""],
        ["Expenditure — learning materials", fin.expenditure?.learningMaterials ?? ""],
        ["Expenditure — infrastructure", fin.expenditure?.infrastructure ?? ""],
        ["Expenditure — other", fin.expenditure?.other ?? ""],
        ["Expenditure (total)", report.financeSummary.expenditureTotal],
        ["Closing balance", report.financeSummary.closingBalance],
        ["Audit done", yesNo(fin.auditDone)],
        ["Audit date (BS)", fin.auditDateBs ?? ""],
      ]),
  ];

  const working: ExportTable[] = [
    t("validation-issues", "Validation issues to fix before submission (working list)",
      "working", ["Severity", "Section", "Message", "How to fix"],
      report.issues.map((i) => [i.severity, i.section, i.message, i.hint])),
    t("missing-fields", "Missing IEMIS fields (admin working list — contains names)",
      "working", ["Record", "Field", "How to fix"],
      [
        ...report.enrolment.missing.map((m) => [m.name, m.field, m.hint]),
        ...report.teachers.missing.map((m) => [m.name, m.field, m.hint]),
      ]),
  ];

  return [...currentSnapshot, ...sessionScoped, ...working];
}

/** Tables for one Flash return ("both" tables belong to each). */
export function exportTablesForFlash(
  tables: ExportTable[], flash: FlashKind
): ExportTable[] {
  return tables.filter((x) => x.submission && (x.flash === flash || x.flash === "both"));
}

export type PrintableSummary = {
  title: string;
  session: string;
  schoolName: string;
  iemisCode: string;
  overallPct: number;
  errorCount: number;
  warningCount: number;
  sections: { heading: string; rows: [string, string][] }[];
};

export function printableSummary(
  ds: IemisDataset, report: IemisReport
): PrintableSummary {
  const n = (v: number) => v.toLocaleString("en-IN");
  const eff = report.efficiency;
  return {
    title: "IEMIS submission summary (for manual CEHRD portal entry)",
    session: ds.session,
    schoolName: ds.profile?.schoolName ?? "(school name not set)",
    iemisCode: ds.profile?.iemisCode ?? "(not set)",
    overallPct: report.overallPct,
    errorCount: report.issues.filter((i) => i.severity === "error").length,
    warningCount: report.issues.filter((i) => i.severity === "warning").length,
    sections: [
      {
        heading: "Enrolment",
        rows: [
          ["Total students", n(report.enrolment.total)],
          ["Female / Male / Other / Not recorded",
            `${report.enrolment.byGender.female} / ${report.enrolment.byGender.male} / ${report.enrolment.byGender.other} / ${report.enrolment.byGender.unknown}`],
          ["New admissions", n(report.enrolment.newAdmissions)],
          ["Grades reported", report.enrolment.byGrade.map((r) => r.label).join(", ") || "—"],
        ],
      },
      {
        heading: "Teachers",
        rows: [
          ["Total teachers counted (teaching staff only)", n(report.teachers.total)],
          ["Female / Male / Other / Not recorded",
            `${report.teachers.byGender.female} / ${report.teachers.byGender.male} / ${report.teachers.byGender.other} / ${report.teachers.byGender.unknown}`],
        ],
      },
      {
        heading: "Internal efficiency (Flash II)",
        rows: [
          ["Promotion rate", eff.promotionRate === null ? "—" : `${eff.promotionRate}%`],
          ["Repetition rate", eff.repetitionRate === null ? "—" : `${eff.repetitionRate}%`],
          ["Dropout rate", eff.dropoutRate === null ? "—" : `${eff.dropoutRate}%`],
        ],
      },
      {
        heading: "Finance (NPR)",
        rows: [
          ["Grants", n(report.financeSummary.grantsTotal)],
          ["Income", n(report.financeSummary.incomeTotal)],
          ["Expenditure", n(report.financeSummary.expenditureTotal)],
          ["Closing balance", n(report.financeSummary.closingBalance)],
        ],
      },
      {
        heading: "Completeness by section",
        rows: [
          ["Ready to submit", report.readyToSubmit ? "Yes" : "No"],
          ...(report.sessionNote
            ? [["Session scope", report.sessionNote] as [string, string]]
            : []),
          ...report.completeness.map((c) =>
            [c.label, `${c.pct}% (${c.filled}/${c.total})`] as [string, string]),
        ],
      },
    ],
  };
}

/* ------------------------------------------------------------------ import */

/** Minimal RFC 4180 CSV parser (quoted cells, embedded commas/newlines). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      row.push(cell);
      cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export type ImportKind = "students" | "staff";

export type ImportRowUpdate = {
  line: number;
  /** Value of the key column (see keyField). */
  key: string;
  /** Which column the key came from: admission_number / roll_number / id / email. */
  keyField: string;
  /** Optional class disambiguator for roll_number keys. */
  className?: string;
  section?: string;
  /** Field values to set; null means explicitly clear the field. */
  fields: Record<string, string | number | boolean | null>;
};

export type ImportResult = {
  updates: ImportRowUpdate[];
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
};

/** Token that explicitly clears a field on import (blank = leave unchanged). */
export const IMPORT_CLEAR_TOKEN = "-";

/**
 * Import is strict: unrecognised category text errors instead of becoming
 * "other". Aliases that normalise to a real category are accepted; substring
 * traps are not ("not trained" is untrained, "Basic" is not a bachelor's).
 */
function strictCategory<T extends string>(
  normalize: (v: unknown) => T, v: string, allowOther = false
): T | null {
  const n = normalize(v);
  if (n === "unknown") return null;
  if (!allowOther && n === "other" && v.trim().toLowerCase() !== "other") return null;
  return n;
}

const TEACHING_LEVELS = ["ECED", "1-5", "6-8", "9-10", "11-12"] as const;

const STUDENT_IMPORT_COLUMNS: Record<string, (v: string) => string | boolean | null> = {
  gender: (v) => strictCategory(normalizeGender, v, true),
  iemis_ethnicity: (v) => strictCategory(normalizeEthnicity, v),
  iemis_disability: (v) => strictCategory(normalizeDisability, v),
  iemis_scholarship: (v) => strictCategory(normalizeScholarship, v),
  iemis_mother_tongue: (v) => normalizeMotherTongue(v),
  iemis_status: (v) => normalizeTransition(v),
  iemis_new_admission: (v) =>
    /^(true|yes|1)$/i.test(v) ? true : /^(false|no|0)$/i.test(v) ? false : null,
  dob: (v) => {
    if (!isValidAdDate(v)) return null;
    const age = ageAt(v, new Date());
    return age === null ? null : v; // real date, plausible student age
  },
};

const STAFF_IMPORT_COLUMNS: Record<string, (v: string) => string | number | null> = {
  iemis_gender: (v) => strictCategory(normalizeGender, v, true),
  iemis_employment_type: (v) => strictCategory(normalizeEmployment, v),
  iemis_qualification: (v) => strictCategory(normalizeQualification, v),
  iemis_training: (v) => strictCategory(normalizeTraining, v),
  iemis_ethnicity: (v) => strictCategory(normalizeEthnicity, v),
  iemis_teaching_level: (v) => {
    const hit = TEACHING_LEVELS.find(
      (l) => l.toLowerCase() === v.trim().toLowerCase());
    return hit ?? null;
  },
  iemis_subject: (v) => v.trim() || null,
  iemis_experience_years: (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= 60 ? n : null;
  },
};

/**
 * Parse + validate a bulk CSV of IEMIS-only fields. Returns preview updates
 * and per-line errors; NOTHING is written here — the UI shows the preview
 * (including match/ambiguity checks via resolveImportMatches) and only
 * applies on explicit admin confirmation.
 *
 * Students CSV header: admission_number (preferred unique key), or
 *   roll_number + class_name (+ optional section), or id; plus any of
 *   gender, dob, iemis_ethnicity, iemis_disability, iemis_scholarship,
 *   iemis_mother_tongue, iemis_status, iemis_new_admission
 * Staff CSV header: email (or id) + any of
 *   iemis_gender, iemis_employment_type, iemis_qualification,
 *   iemis_training, iemis_ethnicity, iemis_teaching_level, iemis_subject,
 *   iemis_experience_years
 * Blank cells leave values unchanged; "-" explicitly clears a field.
 * Duplicate headers and duplicate keys are errors.
 */
export function parseIemisImportCsv(text: string, kind: ImportKind): ImportResult {
  const result: ImportResult = { updates: [], errors: [], warnings: [] };
  const rows = parseCsv(text);
  if (rows.length < 2) {
    result.errors.push({ line: 1, message: "CSV needs a header row and at least one data row." });
    return result;
  }
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const seenHeaders = new Set<string>();
  for (const h of headers) {
    if (!h) continue;
    if (seenHeaders.has(h)) {
      result.errors.push({ line: 1, message: `Duplicate column header "${h}".` });
    }
    seenHeaders.add(h);
  }
  if (result.errors.length) return result;
  const keyColumns = kind === "students"
    ? ["admission_number", "roll_number", "id"]
    : ["email", "id"];
  const keyField = keyColumns.find((k) => headers.includes(k));
  if (!keyField) {
    result.errors.push({
      line: 1,
      message: `Missing key column: expected one of ${keyColumns.join(", ")}.`,
    });
    return result;
  }
  const keyIdx = headers.indexOf(keyField);
  const classIdx = headers.indexOf("class_name");
  const sectionIdx = headers.indexOf("section");
  if (kind === "students" && keyField === "roll_number" && classIdx < 0) {
    result.warnings.push({
      line: 1,
      message: "Matching by roll_number without a class_name column: roll numbers repeat across classes, so ambiguous rows will be rejected in the preview. Prefer admission_number, or add class_name (and section).",
    });
  }
  const allowed = kind === "students" ? STUDENT_IMPORT_COLUMNS : STAFF_IMPORT_COLUMNS;
  const fieldIdx: { idx: number; field: string }[] = [];
  headers.forEach((h, idx) => {
    if (idx === keyIdx || idx === classIdx || idx === sectionIdx) return;
    if (h in allowed) fieldIdx.push({ idx, field: h });
    else if (h) {
      result.warnings.push({ line: 1, message: `Ignoring unknown column "${h}".` });
    }
  });
  if (fieldIdx.length === 0) {
    result.errors.push({
      line: 1,
      message: `No importable columns. Expected any of: ${Object.keys(allowed).join(", ")}.`,
    });
    return result;
  }
  const seenKeys = new Set<string>();
  for (let r = 1; r < rows.length; r++) {
    const line = r + 1;
    const cells = rows[r];
    const key = (cells[keyIdx] ?? "").trim();
    if (!key) {
      result.errors.push({ line, message: `Missing ${keyField} value.` });
      continue;
    }
    if (kind === "staff" && keyField === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(key)) {
      result.errors.push({ line, message: `Invalid email key "${key}".` });
      continue;
    }
    const className = classIdx >= 0 ? (cells[classIdx] ?? "").trim() || undefined : undefined;
    const section = sectionIdx >= 0 ? (cells[sectionIdx] ?? "").trim() || undefined : undefined;
    // Duplicate detection is on the key alone for unique keys
    // (admission_number/id/email): varying class_name/section must not
    // let a second row for the same record through to silently override
    // the first (F-73c0db54de). Only roll_number, which repeats across
    // classes, is scoped by class/section.
    const dedupeKey = keyField === "roll_number"
      ? [keyField, key.toLowerCase(),
          (className ?? "").toLowerCase(), (section ?? "").toLowerCase()].join("|")
      : [keyField, key.toLowerCase()].join("|");
    if (seenKeys.has(dedupeKey)) {
      result.errors.push({ line, message: `Duplicate key "${key}" — each record may appear once.` });
      continue;
    }
    seenKeys.add(dedupeKey);
    const fields: Record<string, string | number | boolean | null> = {};
    let rowOk = true;
    for (const { idx, field } of fieldIdx) {
      const raw = (cells[idx] ?? "").trim();
      if (!raw) continue; // blank = leave unchanged
      if (raw === IMPORT_CLEAR_TOKEN) {
        fields[field] = null; // explicit clear
        continue;
      }
      const parsed = allowed[field](raw);
      if (parsed === null) {
        result.errors.push({
          line, message: `Invalid ${field} value "${raw}" for ${key}.`,
        });
        rowOk = false;
      } else {
        fields[field] = parsed;
      }
    }
    if (!rowOk) continue;
    if (Object.keys(fields).length === 0) {
      result.warnings.push({ line, message: `Row for ${key} has no values; skipped.` });
      continue;
    }
    result.updates.push({ line, key, keyField, className, section, fields });
  }
  return result;
}

export type ImportMatch = {
  update: ImportRowUpdate;
  /** Matched record id, or null when unmatched/ambiguous. */
  id: string | null;
  error: string | null;
};

/**
 * Resolve preview updates against actual records. A key must match exactly
 * one record: roll numbers are scoped by class_name/section when given,
 * duplicate admission numbers/emails in the data are ambiguous, and
 * ambiguous or unmatched rows are errors — never first-match wins.
 */
export function resolveImportMatches(
  updates: ImportRowUpdate[],
  kind: ImportKind,
  students: IemisStudentInput[],
  staff: IemisStaffInput[],
  classes: IemisClassInput[] = []
): ImportMatch[] {
  const classById = new Map(classes.map((c) => [c.id, c]));
  const matchedIds = new Set<string>();
  return updates.map((update) => {
    const k = update.key.trim().toLowerCase();
    let hits: { id: string }[] = [];
    if (kind === "students") {
      hits = students.filter((st) => {
        if (update.keyField === "id") return st.id.toLowerCase() === k;
        if (update.keyField === "admission_number") {
          return (st.admission_number ?? "").trim().toLowerCase() === k;
        }
        // roll_number, optionally scoped by class/section
        if ((st.roll_number ?? "").trim().toLowerCase() !== k) return false;
        const cls = classById.get(st.class_id);
        if (update.className) {
          const name = (cls?.name ?? st.className ?? "").trim().toLowerCase();
          if (name !== update.className.trim().toLowerCase()) return false;
        }
        if (update.section) {
          const sec = (cls?.section ?? "").trim().toLowerCase();
          if (sec !== update.section.trim().toLowerCase()) return false;
        }
        return true;
      });
    } else {
      hits = staff.filter((x) => update.keyField === "id"
        ? x.id.toLowerCase() === k
        : (x.email ?? "").trim().toLowerCase() === k);
    }
    if (hits.length === 1) {
      // Two rows resolving to the same record would batch-update it twice
      // with the last row winning (F-73c0db54de) — reject the repeat,
      // whatever keys the rows used.
      if (matchedIds.has(hits[0].id)) {
        return {
          update, id: null,
          error: `${update.keyField} "${update.key}" resolves to a record already matched by an earlier row — each record may appear once.`,
        };
      }
      matchedIds.add(hits[0].id);
      return { update, id: hits[0].id, error: null };
    }
    if (hits.length === 0) {
      return { update, id: null, error: `No ${kind === "students" ? "student" : "staff"} record matches ${update.keyField} "${update.key}"${update.className ? ` in class "${update.className}"` : ""}.` };
    }
    return {
      update, id: null,
      error: `${update.keyField} "${update.key}" matches ${hits.length} records — ambiguous, row rejected. Use a unique key (admission_number / id${kind === "students" ? ", or roll_number + class_name + section" : " / unique email"}).`,
    };
  });
}

/** Template CSV text for the bulk import (downloaded from the UI). */
export function importTemplateCsv(kind: ImportKind): string {
  return kind === "students"
    ? "admission_number,gender,dob,iemis_ethnicity,iemis_disability,iemis_scholarship,iemis_mother_tongue,iemis_status,iemis_new_admission\r\n"
      + "ADM-001,female,2015-04-12,janajati,none,girls,Tamang,,false\r\n"
    : "email,iemis_gender,iemis_employment_type,iemis_qualification,iemis_training,iemis_ethnicity,iemis_teaching_level,iemis_subject,iemis_experience_years\r\n"
      + "teacher@example.com,female,permanent,bachelor,trained,brahmin_chhetri,6-8,Mathematics,8\r\n";
}

/**
 * Prepare a Firestore merge-write payload in which cleared fields actually
 * clear: undefined/null map values become the delete sentinel (Firestore
 * deleteField in the UI layer) instead of being stripped, which previously
 * left the old value in place. Inside arrays, undefined/null entries are
 * stripped (delete sentinels are not allowed inside arrays; the whole array
 * is replaced on merge anyway).
 */
export function withClearedFields<T>(value: T, deleteSentinel: unknown): T {
  if (Array.isArray(value)) {
    return value.map((v) => {
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const out: Record<string, unknown> = {};
        for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
          if (val !== undefined && val !== null) {
            out[k] = withClearedFields(val, deleteSentinel);
          }
        }
        return out;
      }
      return withClearedFields(v, deleteSentinel);
    }) as T;
  }
  if (value && typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = v === undefined || v === null
        ? deleteSentinel
        : withClearedFields(v, deleteSentinel);
    }
    return out as T;
  }
  return value;
}
