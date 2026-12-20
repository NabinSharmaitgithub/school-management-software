// Split from iemis.ts to keep each module under the
// deployment upload size limit. Public import path is unchanged:
// importers should keep using "@/lib/iemis".

/* ------------------------------------------------------------------ levels */

export const IEMIS_LEVELS = [
  "ECED", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12",
] as const;

export type IemisLevel = (typeof IEMIS_LEVELS)[number];

export function levelLabel(level: IemisLevel): string {
  return level === "ECED" ? "ECED (pre-primary)" : `Grade ${level}`;
}

/** Level band used for teacher positions / reporting. */
export function levelBand(level: IemisLevel): string {
  if (level === "ECED") return "ECED";
  const n = Number(level);
  if (n <= 5) return "1-5 (basic, primary)";
  if (n <= 8) return "6-8 (basic, lower secondary)";
  if (n <= 10) return "9-10 (secondary)";
  return "11-12 (higher secondary)";
}

export const LEVEL_BANDS = [
  "ECED", "1-5 (basic, primary)", "6-8 (basic, lower secondary)",
  "9-10 (secondary)", "11-12 (higher secondary)",
] as const;

/**
 * Map an app class name ("Grade 5", "5", "Class 10", "Nursery", "KG",
 * "Montessori", "ECED") to an IEMIS level. Returns null when unmappable —
 * those students are reported as unmapped, never silently dropped.
 */
export function parseGrade(className: string | undefined | null): IemisLevel | null {
  if (!className) return null;
  const s = className.trim().toLowerCase().replace(/[_]+/g, " ");
  if (/\b(eced|nursery|kindergarten|lkg|ukg|kg|montessori|pre[-\s]?primary|play\s?group|bal\s?bikash)\b/.test(s)) {
    return "ECED";
  }
  // Explicit "Grade 5" / "Class 10" / "Std 3" wins over any other number in
  // the name (room/section numbers must not become the grade).
  const explicit = s.match(/\b(?:grade|class|std|standard)\s*[-#]?\s*(\d{1,2})(?!\d)/);
  if (explicit) {
    const n = Number(explicit[1]);
    return n >= 1 && n <= 12 ? (String(n) as IemisLevel) : null;
  }
  const roman: Record<string, number> = {
    i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12,
  };
  const romanMatch = s.match(/\b(?:grade|class|std|standard)\s*[-#]?\s*(xii|xi|x|ix|viii|vii|vi|iv|v|iii|ii|i)\b/);
  if (romanMatch) return String(roman[romanMatch[1]]) as IemisLevel;
  // Ordinal forms: "5th", "1st grade".
  const ordinal = s.match(/\b(\d{1,2})(?:st|nd|rd|th)\b/);
  if (ordinal) {
    const n = Number(ordinal[1]);
    return n >= 1 && n <= 12 ? (String(n) as IemisLevel) : null;
  }
  // Bare level, optionally with a section letter: "5", "5A", "5-A", "10 B".
  const bare = s.match(/^(\d{1,2})\s*[- ]?\s*[a-z]?$/);
  if (bare) {
    const n = Number(bare[1]);
    return n >= 1 && n <= 12 ? (String(n) as IemisLevel) : null;
  }
  return null;
}

/* -------------------------------------------------------------- categories */

/**
 * Category lists follow Nepal IEMIS-style groupings. They are deliberately
 * documented here (and in IEMIS.md) because CEHRD revises form labels over
 * time: if the portal wording differs, change the label, keep the key.
 * `unknown` always means "not yet recorded in this app" — it must be driven
 * to zero before submission, it is not a portal category.
 */
export const GENDERS = ["female", "male", "other", "unknown"] as const;

export type Gender = (typeof GENDERS)[number];

export function normalizeGender(v: unknown): Gender {
  const s = String(v ?? "").trim().toLowerCase();
  if (["female", "f", "girl", "girls", "woman"].includes(s)) return "female";
  if (["male", "m", "boy", "boys", "man"].includes(s)) return "male";
  if (["other", "third gender", "non-binary", "nonbinary"].includes(s)) return "other";
  return "unknown";
}

export const ETHNICITIES = [
  "brahmin_chhetri", "janajati", "dalit", "madhesi", "muslim", "tharu",
  "other", "unknown",
] as const;

export type Ethnicity = (typeof ETHNICITIES)[number];

export const ETHNICITY_LABELS: Record<Ethnicity, string> = {
  brahmin_chhetri: "Brahmin/Chhetri",
  janajati: "Janajati (indigenous nationalities)",
  dalit: "Dalit",
  madhesi: "Madhesi",
  muslim: "Muslim",
  tharu: "Tharu",
  other: "Other",
  unknown: "Not recorded",
};

export function normalizeEthnicity(v: unknown): Ethnicity {
  const s = String(v ?? "").trim().toLowerCase().replace(/[\s/-]+/g, "_");
  if (!s) return "unknown";
  if ((ETHNICITIES as readonly string[]).includes(s)) return s as Ethnicity;
  if (/brahmin|chhetri|kshetri|bahun/.test(s)) return "brahmin_chhetri";
  if (/janajati|indigenous|newar|tamang|magar|gurung|rai|limbu|sherpa/.test(s)) return "janajati";
  if (/dalit/.test(s)) return "dalit";
  if (/madhesi|madheshi/.test(s)) return "madhesi";
  if (/muslim|islam/.test(s)) return "muslim";
  if (/tharu/.test(s)) return "tharu";
  return "other";
}

export const DISABILITIES = [
  "none", "physical", "visual", "hearing", "speech", "intellectual",
  "autism", "multiple", "other", "unknown",
] as const;

export type Disability = (typeof DISABILITIES)[number];

export const DISABILITY_LABELS: Record<Disability, string> = {
  none: "No disability",
  physical: "Physical disability",
  visual: "Visual impairment / blindness",
  hearing: "Hearing impairment / deaf",
  speech: "Speech impairment",
  intellectual: "Intellectual disability",
  autism: "Autism",
  multiple: "Multiple disabilities",
  other: "Other disability",
  unknown: "Not recorded",
};

export function normalizeDisability(v: unknown): Disability {
  const s = String(v ?? "").trim().toLowerCase().replace(/[\s/-]+/g, "_");
  if (!s) return "unknown";
  if ((DISABILITIES as readonly string[]).includes(s)) return s as Disability;
  if (/^(no|none|n\/a|not_applicable)$/.test(s)) return "none";
  if (/blind|visual|vision|low_vision/.test(s)) return "visual";
  if (/deaf|hearing/.test(s)) return "hearing";
  if (/speech|mute/.test(s)) return "speech";
  if (/intellectual|mental|down/.test(s)) return "intellectual";
  if (/autis/.test(s)) return "autism";
  if (/multiple/.test(s)) return "multiple";
  if (/physical|mobility|locomotor/.test(s)) return "physical";
  return "other";
}

export const SCHOLARSHIPS = [
  "none", "girls", "dalit", "marginalized", "disability", "poverty",
  "martyr_family", "conflict_victim", "merit", "other", "unknown",
] as const;

export type Scholarship = (typeof SCHOLARSHIPS)[number];

export const SCHOLARSHIP_LABELS: Record<Scholarship, string> = {
  none: "No scholarship",
  girls: "Girls' scholarship",
  dalit: "Dalit scholarship",
  marginalized: "Marginalized / endangered group scholarship",
  disability: "Disability scholarship",
  poverty: "Poverty-targeted scholarship",
  martyr_family: "Martyr family scholarship",
  conflict_victim: "Conflict-victim scholarship",
  merit: "Merit / talent scholarship",
  other: "Other scholarship",
  unknown: "Not recorded",
};

export function normalizeScholarship(v: unknown): Scholarship {
  const s = String(v ?? "").trim().toLowerCase().replace(/[\s/-]+/g, "_");
  if (!s) return "unknown";
  if ((SCHOLARSHIPS as readonly string[]).includes(s)) return s as Scholarship;
  if (/^(no|none|n\/a)$/.test(s)) return "none";
  if (/girl/.test(s)) return "girls";
  if (/dalit/.test(s)) return "dalit";
  if (/marginal|endangered|loponmukh/.test(s)) return "marginalized";
  if (/disab/.test(s)) return "disability";
  if (/poverty|poor|targeted/.test(s)) return "poverty";
  if (/martyr|sahid/.test(s)) return "martyr_family";
  if (/conflict/.test(s)) return "conflict_victim";
  if (/merit|talent/.test(s)) return "merit";
  return "other";
}

/** Common mother tongues in Nepal; free text is kept (title-cased). */
export const MOTHER_TONGUES = [
  "Nepali", "Maithili", "Bhojpuri", "Tharu", "Tamang", "Newar (Nepal Bhasa)",
  "Magar", "Awadhi", "Bajjika", "Doteli", "Urdu", "Hindi", "Rai", "Limbu",
  "Gurung", "Sherpa", "Other",
] as const;

export function normalizeMotherTongue(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!s) return "Not recorded";
  const hit = MOTHER_TONGUES.find((t) => t.toLowerCase() === s.toLowerCase());
  if (hit) return hit;
  if (/newari|nepal bhasa/i.test(s)) return "Newar (Nepal Bhasa)";
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

export const EMPLOYMENT_TYPES = [
  "permanent", "rahat", "temporary", "private", "other", "unknown",
] as const;

export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const EMPLOYMENT_LABELS: Record<EmploymentType, string> = {
  permanent: "Permanent (स्थायी)",
  rahat: "Rahat quota (राहत)",
  temporary: "Temporary / contract (अस्थायी/करार)",
  private: "Private / school-funded (निजी)",
  other: "Other",
  unknown: "Not recorded",
};

export function normalizeEmployment(v: unknown): EmploymentType {
  const s = String(v ?? "").trim().toLowerCase().replace(/[\s/-]+/g, "_");
  if (!s) return "unknown";
  if ((EMPLOYMENT_TYPES as readonly string[]).includes(s)) return s as EmploymentType;
  if (/permanent|स्थायी/.test(s)) return "permanent";
  if (/rahat|राहत/.test(s)) return "rahat";
  if (/temporary|contract|अस्थायी|करार/.test(s)) return "temporary";
  if (/private|school_funded|निजी/.test(s)) return "private";
  return "other";
}

export const QUALIFICATIONS = [
  "below_slc", "slc_see", "plus2", "bachelor", "master", "mphil_phd",
  "other", "unknown",
] as const;

export type Qualification = (typeof QUALIFICATIONS)[number];

export const QUALIFICATION_LABELS: Record<Qualification, string> = {
  below_slc: "Below SLC/SEE",
  slc_see: "SLC / SEE",
  plus2: "10+2 / PCL / intermediate",
  bachelor: "Bachelor's",
  master: "Master's",
  mphil_phd: "MPhil / PhD",
  other: "Other",
  unknown: "Not recorded",
};

export function normalizeQualification(v: unknown): Qualification {
  const s = String(v ?? "").trim().toLowerCase().replace(/[\s/-]+/g, "_");
  if (!s) return "unknown";
  if ((QUALIFICATIONS as readonly string[]).includes(s)) return s as Qualification;
  if (/phd|mphil|doctor/.test(s)) return "mphil_phd";
  if (/master|\bm\.?ed\b|\bm\.?a\b|\bm\.?sc\b|\bmba\b/.test(s)) return "master";
  if (/bachelor|\bb\.?ed\b|\bb\.?a\b|\bb\.?sc\b|\bbbs\b/.test(s)) return "bachelor";
  if (/plus_?2|10\+2|pcl|intermediate|higher_secondary/.test(s)) return "plus2";
  if (/below/.test(s)) return "below_slc";
  if (/slc|see/.test(s)) return "slc_see";
  return "other";
}

export const TRAINING_STATES = ["trained", "partial", "untrained", "unknown"] as const;

export type TrainingState = (typeof TRAINING_STATES)[number];

export function normalizeTraining(v: unknown): TrainingState {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return "unknown";
  if ((TRAINING_STATES as readonly string[]).includes(s)) return s as TrainingState;
  if (/partial|ongoing|in[\s-]?progress/.test(s)) return "partial";
  // Negations first: "not trained" / "no training" must never read as trained.
  if (/untrained|not\s+(?:yet\s+)?trained|no\s+training|without\s+training|^no$|^none$/.test(s)) return "untrained";
  if (/\btrained\b|\btpd\b|^yes$|complete/.test(s)) return "trained";
  return "unknown";
}

/** Year-end student status transitions reported in Flash II. */
export const TRANSITION_STATUSES = [
  "passed", "passed_transfer", "repeated", "repeated_transfer",
  "dropout", "double_promoted",
] as const;

export type TransitionStatus = (typeof TRANSITION_STATUSES)[number];

export const TRANSITION_LABELS: Record<TransitionStatus, string> = {
  passed: "Passed",
  passed_transfer: "Passed & Transfer",
  repeated: "Repeated",
  repeated_transfer: "Repeated & Transfer",
  dropout: "Dropout",
  double_promoted: "Double promoted",
};

export function normalizeTransition(v: unknown): TransitionStatus | null {
  const s = String(v ?? "").trim().toLowerCase().replace(/[\s&/-]+/g, "_").replace(/_+/g, "_");
  if (!s) return null;
  if ((TRANSITION_STATUSES as readonly string[]).includes(s)) return s as TransitionStatus;
  if (/double/.test(s)) return "double_promoted";
  if (/drop/.test(s)) return "dropout";
  if (/repeat/.test(s)) return /transfer/.test(s) ? "repeated_transfer" : "repeated";
  if (/pass|promot/.test(s)) return /transfer/.test(s) ? "passed_transfer" : "passed";
  return null;
}

/* ------------------------------------------------------------ input shapes */

/** Structural subset of lib/data.ts Student + optional IEMIS extensions. */
export type IemisStudentInput = {
  id: string;
  name: string;
  class_id: string;
  className?: string;
  gender?: string;
  dob?: string;
  archived?: boolean;
  graduated?: boolean;
  admission_number?: string;
  roll_number?: string;
  /** Optional session tag ("2083" BS or "2026-27" AD academic year). */
  academic_year?: string;
  iemis_ethnicity?: string;
  iemis_disability?: string;
  iemis_scholarship?: string;
  iemis_mother_tongue?: string;
  /** Year-end status for Flash II (see TRANSITION_STATUSES). */
  iemis_status?: string;
  /** New admission this session / transferred in (Flash I). */
  iemis_new_admission?: boolean;
};

export type IemisClassInput = { id: string; name: string; section: string };

/** Structural subset of lib/data.ts Staff + optional IEMIS extensions. */
export type IemisStaffInput = {
  id: string;
  name: string;
  role: string;
  department: string;
  email?: string;
  joined?: string;
  status: "active" | "on_leave" | "inactive";
  academic_year?: string;
  gender?: string;
  iemis_gender?: string;
  iemis_employment_type?: string;
  iemis_qualification?: string;
  iemis_training?: string;
  /** e.g. "1-5", "6-8", "9-10", "11-12", "ECED". */
  iemis_teaching_level?: string;
  iemis_subject?: string;
  iemis_experience_years?: number;
  iemis_ethnicity?: string;
  iemis_disability?: string;
};

export type IemisAttendanceInput = {
  date: string; // YYYY-MM-DD
  class_id: string;
  student_id: string;
  status: "present" | "absent" | "late";
};

export type IemisMarkInput = {
  student_id: string;
  class_id?: string;
  subject_id: string;
  exam_term: string;
  marks_obtained: number;
  max_marks: number;
  has_practical?: boolean;
  max_practical_marks?: number;
  practical_marks?: number;
  /** Only published marks count toward IEMIS achievement. */
  published?: boolean;
  academic_year?: string;
  status?: "marked" | "absent" | "exempt";
  percentage?: number;
};

export type IemisPaymentInput = { amount: number; date: string };

/* ------------------------------------------------------- profile / school */

export type SchoolType = "community" | "institutional" | "religious" | "other";

export type ManagementType =
  | "community_managed" | "government" | "private_trust" | "private_company"
  | "religious_trust" | "other";

export type TeacherPosition = {
  band: string; // one of LEVEL_BANDS
  approved: number;
  filled: number;
};

export type IemisSchoolProfile = {
  /** CEHRD IEMIS school code (typically 9 digits). Never a password. */
  iemisCode?: string;
  schoolName?: string;
  schoolType?: SchoolType;
  managementType?: ManagementType;
  /** Levels the school is approved to run. */
  levelsOffered?: IemisLevel[];
  establishedYearBs?: number;
  registrationNumber?: string;
  registrationDateBs?: string;
  province?: string;
  district?: string;
  localLevel?: string; // municipality / rural municipality
  ward?: number;
  tole?: string;
  gpsLat?: number;
  gpsLng?: number;
  phone?: string;
  email?: string;
  website?: string;
  headTeacherName?: string;
  headTeacherPhone?: string;
  mediumOfInstruction?: string; // Nepali / English / both / mother tongue
  shifts?: number;
  eced?: {
    hasEced?: boolean;
    type?: "school_based" | "community_based" | "private" | "none";
    facilitators?: number;
    facilitatorTrained?: number;
    rooms?: number;
  };
  management?: {
    smcFormedDateBs?: string;
    ptaFormedDateBs?: string;
    socialAuditDone?: boolean;
    socialAuditDateBs?: string;
    schoolImprovementPlan?: boolean;
  };
  teacherPositions?: TeacherPosition[];
  updatedAt?: string;
  updatedBy?: string;
};

export const NEPAL_PROVINCES = [
  "Koshi", "Madhesh", "Bagmati", "Gandaki", "Lumbini", "Karnali",
  "Sudurpashchim",
] as const;

/* ---------------------------------------------------------- infrastructure */

export type IemisInfrastructure = {
  session?: string; // BS year, e.g. "2082"
  landAreaSqm?: number;
  buildings?: number;
  classroomsTotal?: number;
  classroomsUsable?: number;
  classroomsEcEd?: number;
  roomsOffice?: number;
  roomsStore?: number;
  toiletsGirls?: number;
  toiletsBoys?: number;
  toiletsTeachers?: number;
  toiletsAccessible?: number;
  waterSource?: "piped" | "tubewell" | "well" | "jar" | "none" | "other";
  drinkingWaterSafe?: boolean;
  handwashingFacility?: boolean;
  library?: boolean;
  libraryBooks?: number;
  scienceLab?: boolean;
  computerLab?: boolean;
  computersTotal?: number;
  computersWorking?: number;
  internet?: boolean;
  electricity?: boolean;
  playground?: boolean;
  playgroundAreaSqm?: number;
  boundaryWall?: "full" | "partial" | "none";
  furnitureAdequate?: boolean;
  rampAccessible?: boolean;
  /** Disaster / Education-in-Emergencies (EiE) readiness. */
  buildingDamage?: "none" | "minor" | "major" | "destroyed";
  eiePlan?: boolean;
  firstAidKit?: boolean;
  fireExtinguisher?: boolean;
  updatedAt?: string;
  updatedBy?: string;
};

/* -------------------------------------------------------------- committees */

export type CommitteeMember = {
  name: string;
  role: string; // Chairperson, Member, Member-Secretary, …
  gender?: string;
  ethnicity?: string;
  phone?: string;
  isParent?: boolean;
  isTeacher?: boolean;
};

export type IemisCommittees = {
  session?: string;
  smc: CommitteeMember[];
  pta: CommitteeMember[];
  smcFormedDateBs?: string;
  ptaFormedDateBs?: string;
  updatedAt?: string;
  updatedBy?: string;
};

/* ----------------------------------------------------------------- finance */

export type IemisFinance = {
  session?: string;
  /** Government grants (NPR). */
  grants?: {
    teacherSalary?: number;
    perCapitaFunding?: number;
    scholarship?: number;
    textbook?: number;
    infrastructure?: number;
    other?: number;
  };
  income?: {
    fees?: number;
    localLevel?: number;
    donations?: number;
    other?: number;
  };
  expenditure?: {
    teacherSalary?: number;
    operations?: number;
    learningMaterials?: number;
    infrastructure?: number;
    other?: number;
  };
  openingBalance?: number;
  auditDone?: boolean;
  auditDateBs?: string;
};

export type FinanceSummary = {
  grantsTotal: number;
  incomeTotal: number;
  expenditureTotal: number;
  openingBalance: number;
  closingBalance: number;
};

const sumValues = (o?: Record<string, number | undefined>): number =>
  Object.values(o ?? {}).reduce<number>(
    (s, v) => s + (typeof v === "number" && Number.isFinite(v) ? v : 0), 0);

export function summarizeFinance(f: IemisFinance | undefined | null): FinanceSummary {
  const grantsTotal = sumValues(f?.grants);
  const incomeTotal = sumValues(f?.income);
  const expenditureTotal = sumValues(f?.expenditure);
  const openingBalance = f?.openingBalance ?? 0;
  return {
    grantsTotal, incomeTotal, expenditureTotal, openingBalance,
    closingBalance: openingBalance + grantsTotal + incomeTotal - expenditureTotal,
  };
}

/** Fee income actually collected in the app for an AD year prefix ("2026"). */
export function aggregateFeeIncome(
  payments: IemisPaymentInput[], yearPrefix: string
): number {
  return payments
    .filter((p) => p.date.startsWith(yearPrefix))
    .reduce((s, p) => s + (Number.isFinite(p.amount) ? p.amount : 0), 0);
}

/* --------------------------------------------------------- BS calendar */

/**
 * Bikram Sambat month lengths. BS month lengths vary by year and are set by
 * calendar committee, so this is a table (2070-2090), not a formula; years
 * outside the table fall back to the common 365-day pattern. Anchor:
 * 2082-01-01 BS = 2025-04-14 AD.
 */
export const BS_MONTH_NAMES = [
  "Baisakh", "Jestha", "Asar", "Shrawan", "Bhadra", "Ashwin",
  "Kartik", "Mangshir", "Poush", "Magh", "Falgun", "Chaitra",
] as const;

const BS_COMMON = [31, 31, 32, 32, 31, 30, 30, 30, 29, 30, 29, 30];

const BS_ALT = [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 30];

const BS_LEAP = [31, 31, 32, 32, 31, 30, 30, 30, 29, 30, 30, 30];

const BS_MONTH_DAYS: Record<number, number[]> = {
  2070: BS_COMMON, 2071: BS_COMMON, 2072: BS_ALT, 2073: BS_ALT,
  2074: BS_COMMON, 2075: BS_COMMON, 2076: BS_ALT, 2077: BS_ALT,
  2078: BS_COMMON, 2079: BS_COMMON, 2080: BS_ALT, 2081: BS_LEAP,
  2082: BS_COMMON, 2083: BS_COMMON, 2084: BS_COMMON, 2085: BS_LEAP,
  2086: BS_COMMON, 2087: BS_COMMON, 2088: BS_ALT, 2089: BS_LEAP,
  2090: BS_COMMON,
};

export function bsMonthDays(year: number, month1to12: number): number {
  return (BS_MONTH_DAYS[year] ?? BS_COMMON)[month1to12 - 1] ?? 30;
}

const BS_ANCHOR = { bsYear: 2082, adUtc: Date.UTC(2025, 3, 14) };

export type BsDate = { year: number; month: number; day: number; monthName: string };

/** Convert an AD YYYY-MM-DD date to BS. Null for non-real AD dates. */
export function adToBs(adDate: string): BsDate | null {
  if (!isValidAdDate(adDate)) return null;
  const [y, m, d] = adDate.split("-").map(Number);
  let remaining = Math.round((Date.UTC(y, m - 1, d) - BS_ANCHOR.adUtc) / 864e5);
  let year = BS_ANCHOR.bsYear;
  while (remaining < 0) {
    year -= 1;
    remaining += (BS_MONTH_DAYS[year] ?? BS_COMMON).reduce((a, b) => a + b, 0);
  }
  for (;;) {
    const yearDays = (BS_MONTH_DAYS[year] ?? BS_COMMON).reduce((a, b) => a + b, 0);
    if (remaining < yearDays) break;
    remaining -= yearDays;
    year += 1;
  }
  let month = 1;
  while (remaining >= bsMonthDays(year, month)) {
    remaining -= bsMonthDays(year, month);
    month += 1;
  }
  return { year, month, day: remaining + 1, monthName: BS_MONTH_NAMES[month - 1] };
}

/** True for a real AD calendar date in YYYY-MM-DD form (2026-02-30 is false). */
export function isValidAdDate(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** True for a real BS date in YYYY-MM-DD form (month lengths per table). */
export function isValidBsDate(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= bsMonthDays(y, mo);
}

/**
 * BS session a record's academic_year belongs to, or null when untagged /
 * unparseable. "2083" / "2083-84" are BS; "2026" / "2026-27" are AD academic
 * years starting in April (Baisakh), i.e. BS 2083.
 */
export function sessionOfAcademicYear(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /(\d{4})/.exec(v.trim());
  if (!m) return null;
  const year = Number(m[1]);
  if (year >= 2070 && year <= 2200) return String(year);
  if (year >= 1950 && year < 2070) return String(year + 57);
  return null;
}

/** Does a tagged record belong to `session`? Untagged records return null. */
export function recordInSession(
  academicYear: unknown, session: string
): boolean | null {
  const s = sessionOfAcademicYear(academicYear);
  return s === null ? null : s === session;
}

/* ------------------------------------------------------------- aggregation */

export type GenderCounts = Record<Gender, number> & { total: number };

export const emptyGender = (): GenderCounts =>
  ({ female: 0, male: 0, other: 0, unknown: 0, total: 0 });

export type SectionRow = { section: string; counts: GenderCounts };

export type GradeRow = {
  level: IemisLevel;
  label: string;
  counts: GenderCounts;
  sections: SectionRow[];
  newAdmissions: number;
};

export type MissingField = {
  recordId: string;
  name: string;
  field: string;
  hint: string;
};

export type CategoryRow<T extends string = string> = {
  key: T;
  label: string;
  counts: GenderCounts;
};

export type EnrolmentAggregate = {
  total: number;
  byGender: GenderCounts;
  byGrade: GradeRow[];
  byEthnicity: CategoryRow<Ethnicity>[];
  byDisability: CategoryRow<Disability>[];
  byScholarship: CategoryRow<Scholarship>[];
  byMotherTongue: CategoryRow[];
  byAgeBand: CategoryRow[];
  newAdmissions: number;
  /** Students whose class could not be mapped to a grade/ECED level. */
  unmapped: { id: string; name: string; className: string }[];
  /** Gender counts of unmapped students, so TOTAL rows reconcile. */
  unmappedCounts: GenderCounts;
  missing: MissingField[];
};

export function ageAt(dob: string | undefined, ref: Date): number | null {
  if (!isValidAdDate(dob)) return null;
  const d = new Date(`${dob}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  let age = ref.getFullYear() - d.getFullYear();
  const m = ref.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && ref.getDate() < d.getDate())) age -= 1;
  return age >= 0 && age <= 30 ? age : null;
}

export const AGE_BANDS = ["3-4", "5-9", "10-12", "13-15", "16-18", "19+", "unknown"] as const;

export function ageBand(age: number | null): string {
  if (age === null) return "unknown";
  if (age <= 4) return "3-4";
  if (age <= 9) return "5-9";
  if (age <= 12) return "10-12";
  if (age <= 15) return "13-15";
  if (age <= 18) return "16-18";
  return "19+";
}

function bump<T extends string>(
  map: Map<T, CategoryRow<T>>, key: T, label: string, gender: Gender
) {
  let row = map.get(key);
  if (!row) {
    row = { key, label, counts: emptyGender() };
    map.set(key, row);
  }
  row.counts[gender] += 1;
  row.counts.total += 1;
}

export function activeStudents<T extends IemisStudentInput>(students: T[]): T[] {
  return students.filter((s) => !s.archived && !s.graduated);
}

export function aggregateEnrolment(
  students: IemisStudentInput[],
  classes: IemisClassInput[],
  opts: { refDate?: Date; session?: string } = {}
): EnrolmentAggregate {
  const ref = opts.refDate ?? new Date();
  const classById = new Map(classes.map((c) => [c.id, c]));
  // Students explicitly tagged with another session never count here.
  // Untagged students are the current roster (see session-scope handling in
  // computeIemisReport: they are not a historical snapshot).
  const active = activeStudents(students).filter((st) =>
    !opts.session || recordInSession(st.academic_year, opts.session) !== false);
  const byGender = emptyGender();
  const gradeMap = new Map<IemisLevel, GradeRow>();
  const ethnicity = new Map<Ethnicity, CategoryRow<Ethnicity>>();
  const disability = new Map<Disability, CategoryRow<Disability>>();
  const scholarship = new Map<Scholarship, CategoryRow<Scholarship>>();
  const tongue = new Map<string, CategoryRow>();
  const ages = new Map<string, CategoryRow>();
  const unmapped: EnrolmentAggregate["unmapped"] = [];
  const unmappedCounts = emptyGender();
  const missing: MissingField[] = [];
  let newAdmissions = 0;

  for (const st of active) {
    const gender = normalizeGender(st.gender);
    byGender[gender] += 1;
    byGender.total += 1;
    if (st.iemis_new_admission) newAdmissions += 1;

    const cls = classById.get(st.class_id);
    const className = cls?.name ?? st.className ?? "";
    const level = parseGrade(className);
    if (!level) {
      unmapped.push({ id: st.id, name: st.name, className: className || "(no class)" });
      unmappedCounts[gender] += 1;
      unmappedCounts.total += 1;
      missing.push({
        recordId: st.id, name: st.name, field: "grade",
        hint: `Class "${className || "?"}" does not map to ECED or Grade 1-12. Rename the class (e.g. "Grade 5") or fix the student's class.`,
      });
    } else {
      let row = gradeMap.get(level);
      if (!row) {
        row = { level, label: levelLabel(level), counts: emptyGender(), sections: [], newAdmissions: 0 };
        gradeMap.set(level, row);
      }
      row.counts[gender] += 1;
      row.counts.total += 1;
      if (st.iemis_new_admission) row.newAdmissions += 1;
      const section = cls?.section?.trim() || "—";
      let sec = row.sections.find((x) => x.section === section);
      if (!sec) {
        sec = { section, counts: emptyGender() };
        row.sections.push(sec);
      }
      sec.counts[gender] += 1;
      sec.counts.total += 1;
    }

    const eth = normalizeEthnicity(st.iemis_ethnicity);
    bump(ethnicity, eth, ETHNICITY_LABELS[eth], gender);
    const dis = normalizeDisability(st.iemis_disability);
    bump(disability, dis, DISABILITY_LABELS[dis], gender);
    const sch = normalizeScholarship(st.iemis_scholarship);
    bump(scholarship, sch, SCHOLARSHIP_LABELS[sch], gender);
    const mt = normalizeMotherTongue(st.iemis_mother_tongue);
    bump(tongue, mt, mt, gender);
    const band = ageBand(ageAt(st.dob, ref));
    bump(ages, band, band === "unknown" ? "Age unknown (no DOB)" : `Age ${band}`, gender);

    const miss = (field: string, hint: string) =>
      missing.push({ recordId: st.id, name: st.name, field, hint });
    if (gender === "unknown") miss("gender", "Set gender on the student record.");
    if (!st.dob) miss("dob", "Add date of birth (needed for age-wise enrolment).");
    else if (!isValidAdDate(st.dob) || ageAt(st.dob, ref) === null) {
      miss("dob", `Date of birth "${st.dob}" is not a real / plausible date; correct it.`);
    }
    if (eth === "unknown") miss("iemis_ethnicity", "Record caste/ethnicity category (admin-only field).");
    if (dis === "unknown") miss("iemis_disability", "Record disability status — use 'none' when there is none.");
    if (sch === "unknown") miss("iemis_scholarship", "Record scholarship type — use 'none' when there is none.");
    if (mt === "Not recorded") miss("iemis_mother_tongue", "Record mother tongue.");
  }

  const ordered = <T extends string>(
    map: Map<T, CategoryRow<T>>, order: readonly T[]
  ): CategoryRow<T>[] =>
    order.filter((k) => map.has(k)).map((k) => map.get(k)!);

  return {
    total: active.length,
    byGender,
    byGrade: IEMIS_LEVELS.filter((l) => gradeMap.has(l)).map((l) => gradeMap.get(l)!),
    byEthnicity: ordered(ethnicity, ETHNICITIES),
    byDisability: ordered(disability, DISABILITIES),
    byScholarship: ordered(scholarship, SCHOLARSHIPS),
    byMotherTongue: [...tongue.values()].sort((a, b) => b.counts.total - a.counts.total),
    byAgeBand: ordered(ages, AGE_BANDS),
    newAdmissions,
    unmapped,
    unmappedCounts,
    missing,
  };
}

/* -------------------------------------------------------------- attendance */

export type AttendanceRow = {
  /** BS month "2083-02" for monthly rows, "annual" for the annual row. */
  period: string;
  /** Human label, e.g. "Jestha 2083 BS" / "Annual". */
  periodLabel: string;
  level: IemisLevel | "ALL";
  label: string;
  schoolDays: number; // distinct dates with any record in scope
  records: number;
  present: number; // present + late
  absent: number;
  late: number;
  attendancePct: number | null; // 0-100, null when no records
  avgDaysPresentPerStudent: number | null;
};

export type AttendanceAggregate = {
  monthly: AttendanceRow[];
  annual: AttendanceRow[];
  missing: MissingField[];
};

/**
 * Attendance bucketed by BS month (AD dates converted via adToBs) and, when
 * `session` is given, scoped to that BS session. Archived/graduated and
 * unknown students are excluded; duplicate records for the same
 * student+day count once (last record wins).
 */
export function aggregateAttendance(
  entries: IemisAttendanceInput[],
  students: IemisStudentInput[],
  classes: IemisClassInput[],
  opts: { session?: string } = {}
): AttendanceAggregate {
  const classById = new Map(classes.map((c) => [c.id, c]));
  const levelOfStudent = new Map<string, IemisLevel | null>();
  for (const st of activeStudents(students)) {
    if (opts.session && recordInSession(st.academic_year, opts.session) === false) continue;
    levelOfStudent.set(st.id, parseGrade(classById.get(st.class_id)?.name ?? st.className));
  }
  const deduped = new Map<string, IemisAttendanceInput>();
  for (const e of entries) {
    if (!levelOfStudent.has(e.student_id)) continue; // archived/unknown/other session
    if (!isValidAdDate(e.date)) continue;
    deduped.set(`${e.student_id}|${e.date}`, e);
  }
  type Acc = {
    dates: Set<string>; records: number; present: number; absent: number;
    late: number; students: Set<string>;
  };
  const acc = new Map<string, Acc>();
  const get = (key: string): Acc => {
    let a = acc.get(key);
    if (!a) {
      a = { dates: new Set(), records: 0, present: 0, absent: 0, late: 0, students: new Set() };
      acc.set(key, a);
    }
    return a;
  };
  for (const e of deduped.values()) {
    const bs = adToBs(e.date);
    if (!bs) continue;
    if (opts.session && String(bs.year) !== opts.session) continue;
    const month = `${bs.year}-${String(bs.month).padStart(2, "0")}`;
    const level = levelOfStudent.get(e.student_id) ?? null;
    for (const key of [`${month}|ALL`, `annual|ALL`,
      ...(level ? [`${month}|${level}`, `annual|${level}`] : [])]) {
      const a = get(key);
      a.dates.add(e.date);
      a.records += 1;
      a.students.add(e.student_id);
      if (e.status === "absent") a.absent += 1;
      else {
        a.present += 1;
        if (e.status === "late") a.late += 1;
      }
    }
  }
  const toRow = (key: string, a: Acc): AttendanceRow => {
    const [period, level] = key.split("|") as [string, IemisLevel | "ALL"];
    const monthNum = period === "annual" ? 0 : Number(period.slice(5, 7));
    return {
      period,
      periodLabel: period === "annual"
        ? "Annual"
        : `${BS_MONTH_NAMES[monthNum - 1]} ${period.slice(0, 4)} BS`,
      level,
      label: level === "ALL" ? "All grades" : levelLabel(level),
      schoolDays: a.dates.size,
      records: a.records, present: a.present, absent: a.absent, late: a.late,
      attendancePct: a.records ? Math.round((a.present / a.records) * 1000) / 10 : null,
      avgDaysPresentPerStudent: a.students.size
        ? Math.round((a.present / a.students.size) * 10) / 10 : null,
    };
  };
  const rows = [...acc.entries()].map(([k, a]) => toRow(k, a));
  const levelOrder = (l: IemisLevel | "ALL") =>
    l === "ALL" ? -1 : IEMIS_LEVELS.indexOf(l);
  const monthly = rows.filter((r) => r.period !== "annual")
    .sort((a, b) => a.period.localeCompare(b.period) || levelOrder(a.level) - levelOrder(b.level));
  const annual = rows.filter((r) => r.period === "annual")
    .sort((a, b) => levelOrder(a.level) - levelOrder(b.level));
  const missing: MissingField[] = annual.length === 0
    ? [{ recordId: "", name: "", field: "attendance",
        hint: opts.session
          ? `No attendance records in session ${opts.session} BS. Mark attendance before Flash II.`
          : "No attendance records found. Mark attendance before Flash II." }]
    : [];
  return { monthly, annual, missing };
}

/* ------------------------------------------------------------- achievement */

export type AchievementRow = {
  level: IemisLevel | "ALL";
  label: string;
  studentsAssessed: number;
  subjects: number;
  avgPct: number | null;
  passCount: number; // students whose overall % >= passMarkPct
  passPct: number | null;
  bands: Record<string, number>; // A+ A B+ B C+ C D NG by student overall %
};

export const ACHIEVEMENT_BANDS = ["A+", "A", "B+", "B", "C+", "C", "D", "NG"] as const;

export function achievementBand(pct: number): string {
  if (pct >= 90) return "A+";
  if (pct >= 80) return "A";
  if (pct >= 70) return "B+";
  if (pct >= 60) return "B";
  if (pct >= 50) return "C+";
  if (pct >= 40) return "C";
  if (pct >= 35) return "D";
  return "NG";
}

/**
 * Final-exam achievement per grade. Only PUBLISHED marks count, practical
 * marks are included in both obtained and max, and archived/graduated or
 * unknown students are excluded. `examTerm` filters to one term (undefined
 * = all terms; computeIemisReport defaults it to the final term). When
 * `session` is given, marks tagged with another academic year are excluded
 * and untagged marks count only for the current session — they must not be
 * relabelled as a past session's results. Duplicate rows for the same
 * student+subject+term+year count once (last wins).
 */
export function aggregateAchievement(
  marks: IemisMarkInput[],
  students: IemisStudentInput[],
  classes: IemisClassInput[],
  opts: {
    examTerm?: string; passMarkPct?: number;
    session?: string; currentSession?: string;
  } = {}
): AchievementRow[] {
  const passMark = opts.passMarkPct ?? 40;
  const classById = new Map(classes.map((c) => [c.id, c]));
  const levelOf = new Map<string, IemisLevel | null>();
  const classOfStudent = new Map<string, string>();
  for (const st of activeStudents(students)) {
    levelOf.set(st.id, parseGrade(classById.get(st.class_id)?.name ?? st.className));
    classOfStudent.set(st.id, st.class_id);
  }
  const deduped = new Map<string, IemisMarkInput>();
  for (const m of marks) {
    if (opts.examTerm && m.exam_term !== opts.examTerm) continue;
    if (!m.published) continue; // unpublished/draft marks never count
    if (m.status === "absent" || m.status === "exempt") continue;
    if (!levelOf.has(m.student_id)) continue; // archived/graduated/unknown
    // A mark recorded under a class the student is not enrolled in is
    // dropped, never bucketed under that class's grade (F-33382a01ce).
    if (m.class_id && m.class_id !== classOfStudent.get(m.student_id)) continue;
    if (opts.session) {
      const inSession = recordInSession(m.academic_year, opts.session);
      if (inSession === false) continue;
      if (inSession === null && opts.currentSession && opts.session !== opts.currentSession) {
        continue; // untagged marks cannot be claimed for a past session
      }
    }
    const yearKey = sessionOfAcademicYear(m.academic_year) ?? "untagged";
    deduped.set(`${m.student_id}|${m.subject_id}|${m.exam_term}|${yearKey}`, m);
  }
  const perStudent = new Map<string, {
    obtained: number; max: number; subjects: Set<string>; level: IemisLevel | null;
  }>();
  for (const m of deduped.values()) {
    const maxPractical = m.has_practical ? Math.max(0, m.max_practical_marks ?? 0) : 0;
    const max = Math.max(0, m.max_marks || 0) + maxPractical;
    if (!(max > 0)) continue;
    const obtained = Math.min(Math.max(m.marks_obtained || 0, 0), Math.max(0, m.max_marks || 0))
      + (m.has_practical
        ? Math.min(Math.max(m.practical_marks || 0, 0), maxPractical)
        : 0);
    let s = perStudent.get(m.student_id);
    if (!s) {
      s = {
        obtained: 0, max: 0, subjects: new Set(),
        // Level comes from the student's own class only — never from a
        // mark's class_id, which a teacher could spoof (F-33382a01ce).
        level: levelOf.get(m.student_id) ?? null,
      };
      perStudent.set(m.student_id, s);
    }
    s.obtained += obtained;
    s.max += max;
    s.subjects.add(m.subject_id);
  }
  type Acc = { pcts: number[]; subjects: Set<string> };
  const byLevel = new Map<IemisLevel | "ALL", Acc>();
  for (const s of perStudent.values()) {
    if (!s.max) continue;
    const pct = (s.obtained / s.max) * 100;
    for (const key of ["ALL", ...(s.level ? [s.level] : [])] as (IemisLevel | "ALL")[]) {
      let a = byLevel.get(key);
      if (!a) {
        a = { pcts: [], subjects: new Set() };
        byLevel.set(key, a);
      }
      a.pcts.push(pct);
      s.subjects.forEach((x) => a!.subjects.add(x));
    }
  }
  const order: (IemisLevel | "ALL")[] = ["ALL", ...IEMIS_LEVELS];
  return order.filter((l) => byLevel.has(l)).map((level) => {
    const a = byLevel.get(level)!;
    const bands: Record<string, number> = {};
    for (const b of ACHIEVEMENT_BANDS) bands[b] = 0;
    let pass = 0;
    for (const p of a.pcts) {
      bands[achievementBand(p)] += 1;
      if (p >= passMark) pass += 1;
    }
    return {
      level,
      label: level === "ALL" ? "All grades" : levelLabel(level),
      studentsAssessed: a.pcts.length,
      subjects: a.subjects.size,
      avgPct: a.pcts.length
        ? Math.round((a.pcts.reduce((x, y) => x + y, 0) / a.pcts.length) * 10) / 10
        : null,
      passCount: pass,
      passPct: a.pcts.length ? Math.round((pass / a.pcts.length) * 1000) / 10 : null,
      bands,
    };
  });
}

/** Default final-exam term: one containing "final", else the last term. */
export function defaultExamTerm(terms: string[]): string | undefined {
  const sorted = [...new Set(terms.filter(Boolean))].sort();
  return sorted.find((t) => /final/i.test(t)) ?? sorted[sorted.length - 1];
}

/* ---------------------------------------------- transitions and efficiency */

export type TransitionRow = {
  level: IemisLevel;
  label: string;
  enrolment: number;
  counts: Record<TransitionStatus, number>;
  recorded: number;
  /** enrolment - recorded; must be 0 for a balanced Flash II return. */
  balance: number;
};

export function aggregateTransitions(
  students: IemisStudentInput[],
  classes: IemisClassInput[],
  opts: { session?: string } = {}
): TransitionRow[] {
  const classById = new Map(classes.map((c) => [c.id, c]));
  const rows = new Map<IemisLevel, TransitionRow>();
  for (const st of activeStudents(students)) {
    if (opts.session && recordInSession(st.academic_year, opts.session) === false) continue;
    const level = parseGrade(classById.get(st.class_id)?.name ?? st.className);
    if (!level) continue;
    let row = rows.get(level);
    if (!row) {
      row = {
        level, label: levelLabel(level), enrolment: 0, recorded: 0, balance: 0,
        counts: {
          passed: 0, passed_transfer: 0, repeated: 0,
          repeated_transfer: 0, dropout: 0, double_promoted: 0,
        },
      };
      rows.set(level, row);
    }
    row.enrolment += 1;
    const status = normalizeTransition(st.iemis_status);
    if (status) {
      row.counts[status] += 1;
      row.recorded += 1;
    }
  }
  return IEMIS_LEVELS.filter((l) => rows.has(l)).map((l) => {
    const row = rows.get(l)!;
    row.balance = row.enrolment - row.recorded;
    return row;
  });
}

export type EfficiencyRates = {
  enrolment: number;
  promotionRate: number | null; // (passed + passed&transfer + double) / enrolment %
  repetitionRate: number | null;
  dropoutRate: number | null;
  transferOutRate: number | null;
};

const pct1 = (n: number, d: number): number | null =>
  d > 0 ? Math.round((n / d) * 1000) / 10 : null;

export function internalEfficiency(rows: TransitionRow[]): EfficiencyRates {
  const enrolment = rows.reduce((s, r) => s + r.enrolment, 0);
  const c = (k: TransitionStatus) => rows.reduce((s, r) => s + r.counts[k], 0);
  return {
    enrolment,
    promotionRate: pct1(c("passed") + c("passed_transfer") + c("double_promoted"), enrolment),
    repetitionRate: pct1(c("repeated") + c("repeated_transfer"), enrolment),
    dropoutRate: pct1(c("dropout"), enrolment),
    transferOutRate: pct1(c("passed_transfer") + c("repeated_transfer"), enrolment),
  };
}

/**
 * Cohort survival: % of a base-year grade cohort still enrolled in the
 * target grade (e.g. Grade 1 enrolment 5 years ago vs Grade 5 now).
 * Caller supplies both enrolments; returns null without a base.
 */
export function survivalRate(currentEnrolment: number, baseEnrolment: number): number | null {
  return pct1(currentEnrolment, baseEnrolment);
}

/* ---------------------------------------------------------------- teachers */

export type TeacherAggregate = {
  total: number; // active + on_leave (inactive excluded)
  byGender: GenderCounts;
  byQualification: CategoryRow<Qualification>[];
  byEmployment: CategoryRow<EmploymentType>[];
  byTraining: CategoryRow<TrainingState>[];
  byEthnicity: CategoryRow<Ethnicity>[];
  byExperienceBand: CategoryRow[];
  byTeachingLevel: CategoryRow[];
  bySubject: CategoryRow[];
  missing: MissingField[];
};

export const EXPERIENCE_BANDS = ["0-4", "5-9", "10-14", "15-19", "20+", "unknown"] as const;

export function experienceYears(
  staff: IemisStaffInput, ref: Date
): number | null {
  if (typeof staff.iemis_experience_years === "number"
    && Number.isFinite(staff.iemis_experience_years)) {
    return Math.max(0, staff.iemis_experience_years);
  }
  if (staff.joined && /^\d{4}-\d{2}-\d{2}$/.test(staff.joined)) {
    const j = new Date(`${staff.joined}T00:00:00`);
    if (!Number.isNaN(j.getTime())) {
      return Math.max(0, Math.floor((ref.getTime() - j.getTime()) / (365.25 * 864e5)));
    }
  }
  return null;
}

export function experienceBand(years: number | null): string {
  if (years === null) return "unknown";
  if (years < 5) return "0-4";
  if (years < 10) return "5-9";
  if (years < 15) return "10-14";
  if (years < 20) return "15-19";
  return "20+";
}

/** Teaching staff only: teachers, head/principal, facilitators, instructors.
 *  Explicitly non-teaching designations never count, even if they mention
 *  teachers (e.g. "Teacher's aide" is support staff for IEMIS headcount). */
export function isTeachingRole(role: string | undefined | null): boolean {
  const r = String(role ?? "").trim().toLowerCase();
  if (!r) return false;
  if (/aide|assistant|account|admin|librar|peon|driver|nurse|counsel|reception|security|cleaner|cook|clerk|office|manager|coordinator/.test(r)
    && !/principal|head\s*teacher/.test(r)) return false;
  return /teacher|principal|head|facilitator|instructor|lecturer|tutor/.test(r);
}

export function aggregateTeachers(
  staff: IemisStaffInput[],
  opts: { refDate?: Date; teachersOnly?: boolean; session?: string } = {}
): TeacherAggregate {
  const ref = opts.refDate ?? new Date();
  const pool = staff.filter((s) => s.status !== "inactive"
    && (!opts.teachersOnly || isTeachingRole(s.role))
    && (!opts.session || recordInSession(s.academic_year, opts.session) !== false)
    // Staff who joined after the selected session cannot have taught in it.
    && (!opts.session || !isValidAdDate(s.joined)
      || (adToBs(s.joined!)?.year ?? 0) <= Number(opts.session)));
  const byGender = emptyGender();
  const qualification = new Map<Qualification, CategoryRow<Qualification>>();
  const employment = new Map<EmploymentType, CategoryRow<EmploymentType>>();
  const training = new Map<TrainingState, CategoryRow<TrainingState>>();
  const ethnicity = new Map<Ethnicity, CategoryRow<Ethnicity>>();
  const experience = new Map<string, CategoryRow>();
  const level = new Map<string, CategoryRow>();
  const subject = new Map<string, CategoryRow>();
  const missing: MissingField[] = [];

  for (const s of pool) {
    const gender = normalizeGender(s.iemis_gender ?? s.gender);
    byGender[gender] += 1;
    byGender.total += 1;
    const q = normalizeQualification(s.iemis_qualification);
    bump(qualification, q, QUALIFICATION_LABELS[q], gender);
    const e = normalizeEmployment(s.iemis_employment_type);
    bump(employment, e, EMPLOYMENT_LABELS[e], gender);
    const t = normalizeTraining(s.iemis_training);
    bump(training, t, t === "unknown" ? "Not recorded" : t, gender);
    const eth = normalizeEthnicity(s.iemis_ethnicity);
    bump(ethnicity, eth, ETHNICITY_LABELS[eth], gender);
    const band = experienceBand(experienceYears(s, ref));
    bump(experience, band, band === "unknown" ? "Experience unknown" : `${band} years`, gender);
    const lvl = s.iemis_teaching_level?.trim() || "Not recorded";
    bump(level, lvl, lvl, gender);
    const subj = s.iemis_subject?.trim() || s.department?.trim() || "Not recorded";
    bump(subject, subj, subj, gender);

    const miss = (field: string, hint: string) =>
      missing.push({ recordId: s.id, name: s.name, field, hint });
    if (gender === "unknown") miss("iemis_gender", "Record staff gender.");
    if (q === "unknown") miss("iemis_qualification", "Record highest qualification.");
    if (e === "unknown") miss("iemis_employment_type", "Record employment type (permanent/rahat/temporary/private).");
    if (t === "unknown") miss("iemis_training", "Record training status (trained/partial/untrained).");
    if (!s.iemis_teaching_level) miss("iemis_teaching_level", "Record teaching level band (ECED, 1-5, 6-8, 9-10, 11-12).");
    if (band === "unknown") miss("joined", "Add joining date or years of experience.");
  }
  const ordered = <T extends string>(
    map: Map<T, CategoryRow<T>>, order: readonly T[]
  ): CategoryRow<T>[] => order.filter((k) => map.has(k)).map((k) => map.get(k)!);
  return {
    total: pool.length, byGender,
    byQualification: ordered(qualification, QUALIFICATIONS),
    byEmployment: ordered(employment, EMPLOYMENT_TYPES),
    byTraining: ordered(training, TRAINING_STATES),
    byEthnicity: ordered(ethnicity, ETHNICITIES),
    byExperienceBand: ordered(experience, EXPERIENCE_BANDS),
    byTeachingLevel: [...level.values()].sort((a, b) => b.counts.total - a.counts.total),
    bySubject: [...subject.values()].sort((a, b) => b.counts.total - a.counts.total),
    missing,
  };
}

/* ------------------------------------------------------------- completeness */

export type IemisDataset = {
  session: string; // BS year, e.g. "2082"
  /** Override "current" BS session (tests); defaults to currentBsYear(refDate). */
  currentSession?: string;
  profile?: IemisSchoolProfile | null;
  infrastructure?: IemisInfrastructure | null;
  committees?: IemisCommittees | null;
  finance?: IemisFinance | null;
  students: IemisStudentInput[];
  classes: IemisClassInput[];
  staff: IemisStaffInput[];
  attendance: IemisAttendanceInput[];
  marks: IemisMarkInput[];
  /** undefined = auto (final term); "" = all terms; otherwise that term. */
  examTerm?: string;
  refDate?: Date;
};

export type SectionCompleteness = {
  id: string;
  label: string;
  href: string;
  filled: number;
  total: number;
  pct: number; // 0-100
  missingCount: number;
  /** Weight in the overall % (sections are weighted, not raw field counts,
   *  so 500 students cannot drown out an untouched infrastructure form). */
  weight: number;
};

export const PROFILE_REQUIRED: (keyof IemisSchoolProfile)[] = [
  "iemisCode", "schoolName", "schoolType", "levelsOffered",
  "establishedYearBs", "province", "district", "localLevel", "ward",
  "phone", "headTeacherName",
];

const INFRA_REQUIRED: (keyof IemisInfrastructure)[] = [
  "buildings", "classroomsTotal", "classroomsUsable", "toiletsGirls",
  "toiletsBoys", "waterSource", "library", "scienceLab", "computerLab",
  "playground", "electricity",
];

const INFRA_BOOLEAN_REQUIRED: (keyof IemisInfrastructure)[] = [
  "library", "scienceLab", "computerLab", "playground", "electricity",
];

function filledCount<T extends object>(obj: T | null | undefined, keys: (keyof T)[]): number {
  if (!obj) return 0;
  return keys.filter((k) => {
    const v = obj[k];
    return v !== undefined && v !== null && v !== ""
      && !(Array.isArray(v) && v.length === 0);
  }).length;
}

function financeFilled(f: IemisFinance | null | undefined): boolean {
  if (!f) return false;
  const numeric = [f.openingBalance,
    ...Object.values(f.grants ?? {}), ...Object.values(f.income ?? {}),
    ...Object.values(f.expenditure ?? {})];
  return numeric.some((v) => typeof v === "number" && Number.isFinite(v))
    || f.auditDone === true || Boolean(f.auditDateBs);
}

export function sectionCompleteness(
  ds: IemisDataset,
  enrolment: EnrolmentAggregate,
  teachers: TeacherAggregate,
  transitions: TransitionRow[],
  attendance?: AttendanceAggregate,
  achievement?: AchievementRow[]
): SectionCompleteness[] {
  const mk = (
    id: string, label: string, href: string,
    filled: number, total: number, weight: number
  ): SectionCompleteness => ({
    id, label, href, filled, total, weight,
    pct: total > 0 ? Math.round((filled / total) * 100) : 0,
    missingCount: Math.max(0, total - filled),
  });
  // Student IEMIS checks per active student: gender, DOB, ethnicity,
  // disability, scholarship, mother tongue, mapped grade.
  const studentTotal = enrolment.total * 7;
  const teacherTotal = teachers.total * 6;
  const transitionRecorded = transitions.reduce((s, r) => s + r.recorded, 0);
  const transitionTotal = transitions.reduce((s, r) => s + r.enrolment, 0);
  // SMC + PTA: members recorded and a chairperson each.
  const committeeFilled = [ds.committees?.smc ?? [], ds.committees?.pta ?? []]
    .reduce((sum, members) => sum
      + (members.length > 0 ? 1 : 0)
      + (members.some((m) => /chair/i.test(m.role)) ? 1 : 0), 0);
  // Legacy untouched infrastructure docs were saved with every facility
  // checkbox false, which used to read as ~45% complete. Facility answers
  // only count once at least one count/select field has been filled; the
  // current form records explicit Yes/No/not-recorded per facility.
  const infraNonBoolean = INFRA_REQUIRED.filter(
    (k) => !INFRA_BOOLEAN_REQUIRED.includes(k));
  const infraCountsFilled = filledCount(ds.infrastructure, infraNonBoolean);
  const infraFilled = infraCountsFilled === 0
    ? 0
    : infraCountsFilled + filledCount(ds.infrastructure, INFRA_BOOLEAN_REQUIRED);
  const attendanceFilled = attendance
    ? (attendance.annual.length > 0 ? 1 : 0)
    : (ds.attendance.length > 0 ? 1 : 0);
  const achievementFilled = achievement
    ? (achievement.length > 0 ? 1 : 0)
    : (ds.marks.some((m) => m.published) ? 1 : 0);
  return [
    mk("profile", "School profile", "/dashboard/iemis/school-profile",
      filledCount(ds.profile, PROFILE_REQUIRED), PROFILE_REQUIRED.length, 10),
    mk("students", "Student enrolment fields", "/dashboard/iemis/students",
      Math.max(0, studentTotal - enrolment.missing.length), studentTotal, 25),
    mk("teachers", "Teacher fields", "/dashboard/iemis/teachers",
      Math.max(0, teacherTotal - teachers.missing.length), teacherTotal, 15),
    mk("infrastructure", "Infrastructure", "/dashboard/iemis/infrastructure",
      infraFilled, INFRA_REQUIRED.length, 10),
    mk("committees", "SMC / PTA committees", "/dashboard/iemis/committees",
      committeeFilled, 4, 5),
    mk("transitions", "Year-end status (Flash II)", "/dashboard/iemis/students",
      transitionRecorded, transitionTotal, 10),
    mk("attendance", "Attendance records (session)", "/dashboard/attendance",
      attendanceFilled, 1, 10),
    mk("achievement", "Published final exam marks", "/dashboard/marks",
      achievementFilled, 1, 10),
    mk("finance", "Finance & grants", "/dashboard/iemis/export",
      financeFilled(ds.finance) ? 1 : 0, 1, 5),
  ];
}

/**
 * The single shared overall-completeness computation used by the IEMIS page,
 * the dashboard card and the printable summary: weighted mean of section
 * percentages, ignoring sections with nothing to fill (total 0).
 */
export function overallCompleteness(sections: SectionCompleteness[]): number {
  const applicable = sections.filter((c) => c.total > 0);
  const weight = applicable.reduce((s, c) => s + c.weight, 0);
  if (!weight) return 0;
  return Math.round(
    applicable.reduce((s, c) => s + c.pct * c.weight, 0) / weight);
}

/* --------------------------------------------------------------- validation */

export type ValidationIssue = {
  severity: "error" | "warning";
  section: string;
  code: string;
  message: string;
  hint: string;
  href: string;
};

export const issue = (
  severity: ValidationIssue["severity"], section: string, code: string,
  message: string, hint: string, href: string
): ValidationIssue => ({ severity, section, code, message, hint, href });

export function validateEnrolment(agg: EnrolmentAggregate): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const href = "/dashboard/iemis/students";
  const genderSum = agg.byGender.female + agg.byGender.male
    + agg.byGender.other + agg.byGender.unknown;
  if (genderSum !== agg.total) {
    out.push(issue("error", "students", "gender-sum",
      `Gender totals (${genderSum}) do not equal enrolment (${agg.total}).`,
      "Re-check student gender values.", href));
  }
  const gradeSum = agg.byGrade.reduce((s, r) => s + r.counts.total, 0);
  if (gradeSum + agg.unmapped.length !== agg.total) {
    out.push(issue("error", "students", "grade-sum",
      `Grade totals (${gradeSum}) + unmapped (${agg.unmapped.length}) do not equal enrolment (${agg.total}).`,
      "Fix class names so every class maps to ECED or Grade 1-12.", href));
  }
  for (const row of agg.byGrade) {
    const secSum = row.sections.reduce((s, x) => s + x.counts.total, 0);
    if (secSum !== row.counts.total) {
      out.push(issue("error", "students", "section-sum",
        `${row.label}: section totals (${secSum}) do not equal grade total (${row.counts.total}).`,
        "Check section assignments.", href));
    }
    const g = row.counts.female + row.counts.male + row.counts.other + row.counts.unknown;
    if (g !== row.counts.total) {
      out.push(issue("error", "students", "grade-gender-sum",
        `${row.label}: gender split (${g}) does not equal grade total (${row.counts.total}).`,
        "Re-check gender values in this grade.", href));
    }
  }
  const subset = (label: string, rows: CategoryRow[], unknownKey: string) => {
    const known = rows.filter((r) => r.key !== unknownKey)
      .reduce((s, r) => s + r.counts.total, 0);
    if (known > agg.total) {
      out.push(issue("error", "students", "subset-exceeds",
        `${label} count (${known}) exceeds total enrolment (${agg.total}).`,
        `A student can have only one ${label.toLowerCase()} value.`, href));
    }
    const unknown = rows.find((r) => r.key === unknownKey)?.counts.total ?? 0;
    if (unknown > 0) {
      out.push(issue("warning", "students", "subset-unknown",
        `${unknown} student(s) have no ${label.toLowerCase()} recorded.`,
        `Fill ${label.toLowerCase()} for every student before submission (use the missing-fields list / CSV import).`, href));
    }
  };
  subset("Caste/ethnicity", agg.byEthnicity, "unknown");
  subset("Disability", agg.byDisability, "unknown");
  subset("Scholarship", agg.byScholarship, "unknown");
  if (agg.unmapped.length > 0) {
    out.push(issue("error", "students", "unmapped-class",
      `${agg.unmapped.length} student(s) are in classes that do not map to a grade.`,
      "Rename classes like \"Grade 5\" / \"ECED\" or move the students.", "/dashboard/academics"));
  }
  if (agg.byGender.unknown > 0) {
    out.push(issue("warning", "students", "gender-unknown",
      `${agg.byGender.unknown} student(s) have no gender recorded.`,
      "IEMIS enrolment is reported by gender; fill it for every student.", href));
  }
  return out;
}

export const isKnownCategory = (
  raw: string | undefined, keys: readonly string[],
  normalize: (v: unknown) => string
): boolean => {
  if (!raw || !raw.trim()) return true; // blank = not recorded, warned elsewhere
  const v = raw.trim().toLowerCase().replace(/[\s/-]+/g, "_");
  if (keys.includes(v)) return true;
  const n = normalize(raw);
  // Recognised aliases (Brahmin, Newar, rahat, ...) normalise to a real key;
  // anything landing in other/unknown without literally saying so is garbage
  // or a non-standard value that must not silently become a portal category.
  return n !== "other" && n !== "unknown";
};

export function validateStudentRecords(
  students: IemisStudentInput[], refDate: Date = new Date()
): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const href = "/dashboard/iemis/students";
  const active = activeStudents(students);
  const badDob = active.filter((st) => st.dob
    && (!isValidAdDate(st.dob) || ageAt(st.dob, refDate) === null));
  if (badDob.length) {
    out.push(issue("error", "students", "dob-invalid",
      `${badDob.length} student(s) have an invalid or implausible date of birth (e.g. ${badDob[0].name}: "${badDob[0].dob}").`,
      "Correct DOBs to real AD dates (YYYY-MM-DD); age-wise enrolment depends on them.", href));
  }
  const checks: [string, (st: IemisStudentInput) => string | undefined,
    readonly string[], (v: unknown) => string][] = [
    ["gender", (st) => st.gender, GENDERS, normalizeGender],
    ["iemis_ethnicity", (st) => st.iemis_ethnicity, ETHNICITIES, normalizeEthnicity],
    ["iemis_disability", (st) => st.iemis_disability, DISABILITIES, normalizeDisability],
    ["iemis_scholarship", (st) => st.iemis_scholarship, SCHOLARSHIPS, normalizeScholarship],
  ];
  for (const [field, get, keys, normalize] of checks) {
    const bad = active.filter((st) => !isKnownCategory(get(st), keys, normalize));
    if (bad.length) {
      out.push(issue("warning", "students", "category-unrecognised",
        `${bad.length} student(s) have an unrecognised ${field} value (e.g. "${get(bad[0])}") counted as Other/Not recorded.`,
        `Use a standard IEMIS category for ${field} (see the CSV import template).`, href));
    }
  }
  const badStatus = active.filter((st) => st.iemis_status?.trim()
    && normalizeTransition(st.iemis_status) === null);
  if (badStatus.length) {
    out.push(issue("error", "transitions", "status-unrecognised",
      `${badStatus.length} student(s) have an unrecognised year-end status (e.g. "${badStatus[0].iemis_status}").`,
      "Use passed / passed_transfer / repeated / repeated_transfer / dropout / double_promoted.", href));
  }
  return out;
}
