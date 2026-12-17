/**
 * Nepal IEMIS (CEHRD) module — pure data model, aggregation, validation,
 * Flash I / Flash II workflow, export shaping and import parsing.
 *
 * ASSUMPTION (see IEMIS.md): CEHRD's IEMIS portal (emis.cehrd.gov.np) has no
 * public API. This module NEVER scrapes the portal, never automates a login
 * and never stores an IEMIS password. It replicates the IEMIS data model and
 * Flash I/II workflows inside this app, maps existing records into IEMIS
 * aggregates, validates them, and produces submission-ready files/checklists
 * for MANUAL entry into the portal by an authorised school user.
 *
 * Everything here is pure (no Firestore, no React) so it is unit-testable.
 * Inputs are structural: the app's Student/Staff/Class/AttendanceEntry/Mark
 * records (lib/data.ts) satisfy them, with optional `iemis_*` extension
 * fields that the parent integration adds to those records (see IEMIS.md).
 * CSV cells are escaped with lib/security.ts (formula-injection safe).
 */
import { csvRow } from "@/lib/security";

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
  const s = className.trim().toLowerCase();
  if (/eced|nursery|kindergarten|\bkg\b|montessori|pre[-\s]?primary|play\s?group|bal\s?bikash/.test(s)) {
    return "ECED";
  }
  const m = s.match(/\d{1,2}/);
  if (m) {
    const n = Number(m[0]);
    if (n >= 1 && n <= 12) return String(n) as IemisLevel;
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
  none: "No disability recorded as none",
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
  if (/master|m\.?ed|m\.?a|m\.?sc|mba/.test(s)) return "master";
  if (/bachelor|b\.?ed|b\.?a|b\.?sc|bbs/.test(s)) return "bachelor";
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
  if (/partial|ongoing|in.progress/.test(s)) return "partial";
  if (/untrained|no\b|none/.test(s)) return "untrained";
  if (/trained|tpd|yes|complete/.test(s)) return "trained";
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

/* ------------------------------------------------------------- aggregation */

export type GenderCounts = Record<Gender, number> & { total: number };
const emptyGender = (): GenderCounts =>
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
  missing: MissingField[];
};

export function ageAt(dob: string | undefined, ref: Date): number | null {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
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
  opts: { refDate?: Date } = {}
): EnrolmentAggregate {
  const ref = opts.refDate ?? new Date();
  const classById = new Map(classes.map((c) => [c.id, c]));
  const active = activeStudents(students);
  const byGender = emptyGender();
  const gradeMap = new Map<IemisLevel, GradeRow>();
  const ethnicity = new Map<Ethnicity, CategoryRow<Ethnicity>>();
  const disability = new Map<Disability, CategoryRow<Disability>>();
  const scholarship = new Map<Scholarship, CategoryRow<Scholarship>>();
  const tongue = new Map<string, CategoryRow>();
  const ages = new Map<string, CategoryRow>();
  const unmapped: EnrolmentAggregate["unmapped"] = [];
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
    missing,
  };
}

/* -------------------------------------------------------------- attendance */

export type AttendanceRow = {
  /** "2026-05" for monthly rows, "annual" for the annual row. */
  period: string;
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

export function aggregateAttendance(
  entries: IemisAttendanceInput[],
  students: IemisStudentInput[],
  classes: IemisClassInput[]
): AttendanceAggregate {
  const classById = new Map(classes.map((c) => [c.id, c]));
  const levelOfStudent = new Map<string, IemisLevel | null>();
  for (const st of activeStudents(students)) {
    levelOfStudent.set(st.id, parseGrade(classById.get(st.class_id)?.name ?? st.className));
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
  for (const e of entries) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
    const month = e.date.slice(0, 7);
    const level = levelOfStudent.get(e.student_id)
      ?? parseGrade(classById.get(e.class_id)?.name);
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
    return {
      period, level,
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
  const missing: MissingField[] = entries.length === 0
    ? [{ recordId: "", name: "", field: "attendance",
        hint: "No attendance records found. Mark attendance before Flash II." }]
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
 * Final-exam achievement per grade. `examTerm` filters marks to one term
 * (pass the final term name); omitted = all marks. A student's overall % is
 * total obtained / total max across their marked subjects.
 */
export function aggregateAchievement(
  marks: IemisMarkInput[],
  students: IemisStudentInput[],
  classes: IemisClassInput[],
  opts: { examTerm?: string; passMarkPct?: number } = {}
): AchievementRow[] {
  const passMark = opts.passMarkPct ?? 40;
  const classById = new Map(classes.map((c) => [c.id, c]));
  const levelOf = new Map<string, IemisLevel | null>();
  for (const st of students) {
    levelOf.set(st.id, parseGrade(classById.get(st.class_id)?.name ?? st.className));
  }
  const perStudent = new Map<string, { obtained: number; max: number; subjects: Set<string> }>();
  for (const m of marks) {
    if (opts.examTerm && m.exam_term !== opts.examTerm) continue;
    if (m.status === "absent" || m.status === "exempt") continue;
    if (!(m.max_marks > 0)) continue;
    let s = perStudent.get(m.student_id);
    if (!s) {
      s = { obtained: 0, max: 0, subjects: new Set() };
      perStudent.set(m.student_id, s);
    }
    s.obtained += Math.min(Math.max(m.marks_obtained || 0, 0), m.max_marks);
    s.max += m.max_marks;
    s.subjects.add(m.subject_id);
  }
  type Acc = { pcts: number[]; subjects: Set<string> };
  const byLevel = new Map<IemisLevel | "ALL", Acc>();
  for (const [studentId, s] of perStudent) {
    if (!s.max) continue;
    const pct = (s.obtained / s.max) * 100;
    const level = levelOf.get(studentId);
    for (const key of ["ALL", ...(level ? [level] : [])] as (IemisLevel | "ALL")[]) {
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
  classes: IemisClassInput[]
): TransitionRow[] {
  const classById = new Map(classes.map((c) => [c.id, c]));
  const rows = new Map<IemisLevel, TransitionRow>();
  for (const st of activeStudents(students)) {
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

export function aggregateTeachers(
  staff: IemisStaffInput[],
  opts: { refDate?: Date; teachersOnly?: boolean } = {}
): TeacherAggregate {
  const ref = opts.refDate ?? new Date();
  const pool = staff.filter((s) => s.status !== "inactive"
    && (!opts.teachersOnly || /teacher|principal|head/i.test(s.role)));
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
  profile?: IemisSchoolProfile | null;
  infrastructure?: IemisInfrastructure | null;
  committees?: IemisCommittees | null;
  finance?: IemisFinance | null;
  students: IemisStudentInput[];
  classes: IemisClassInput[];
  staff: IemisStaffInput[];
  attendance: IemisAttendanceInput[];
  marks: IemisMarkInput[];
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
};

const PROFILE_REQUIRED: (keyof IemisSchoolProfile)[] = [
  "iemisCode", "schoolName", "schoolType", "levelsOffered",
  "establishedYearBs", "province", "district", "localLevel", "ward",
  "phone", "headTeacherName",
];
const INFRA_REQUIRED: (keyof IemisInfrastructure)[] = [
  "buildings", "classroomsTotal", "classroomsUsable", "toiletsGirls",
  "toiletsBoys", "waterSource", "library", "scienceLab", "computerLab",
  "playground", "electricity",
];

function filledCount<T extends object>(obj: T | null | undefined, keys: (keyof T)[]): number {
  if (!obj) return 0;
  return keys.filter((k) => {
    const v = obj[k];
    return v !== undefined && v !== null && v !== ""
      && !(Array.isArray(v) && v.length === 0);
  }).length;
}

export function sectionCompleteness(
  ds: IemisDataset,
  enrolment: EnrolmentAggregate,
  teachers: TeacherAggregate,
  transitions: TransitionRow[]
): SectionCompleteness[] {
  const mk = (
    id: string, label: string, href: string, filled: number, total: number
  ): SectionCompleteness => ({
    id, label, href, filled, total,
    pct: total > 0 ? Math.round((filled / total) * 100) : 0,
    missingCount: Math.max(0, total - filled),
  });
  // Student IEMIS fields: 6 checks per active student.
  const studentTotal = enrolment.total * 6;
  const studentMissing = enrolment.missing.filter((m) => m.field !== "grade").length
    + enrolment.unmapped.length;
  const teacherTotal = teachers.total * 6;
  const transitionRecorded = transitions.reduce((s, r) => s + r.recorded, 0);
  const transitionTotal = transitions.reduce((s, r) => s + r.enrolment, 0);
  const committeeTotal = 2; // SMC + PTA each with at least one member
  const committeeFilled =
    ((ds.committees?.smc.length ?? 0) > 0 ? 1 : 0)
    + ((ds.committees?.pta.length ?? 0) > 0 ? 1 : 0);
  return [
    mk("profile", "School profile", "/dashboard/iemis/school-profile",
      filledCount(ds.profile, PROFILE_REQUIRED), PROFILE_REQUIRED.length),
    mk("students", "Student enrolment fields", "/dashboard/iemis/students",
      Math.max(0, studentTotal - studentMissing), studentTotal),
    mk("teachers", "Teacher fields", "/dashboard/iemis/teachers",
      Math.max(0, teacherTotal - teachers.missing.length), teacherTotal),
    mk("infrastructure", "Infrastructure", "/dashboard/iemis/infrastructure",
      filledCount(ds.infrastructure, INFRA_REQUIRED), INFRA_REQUIRED.length),
    mk("committees", "SMC / PTA committees", "/dashboard/iemis/committees",
      committeeFilled, committeeTotal),
    mk("transitions", "Year-end status (Flash II)", "/dashboard/iemis/students",
      transitionRecorded, transitionTotal),
    mk("attendance", "Attendance records", "/dashboard/attendance",
      ds.attendance.length > 0 ? 1 : 0, 1),
    mk("achievement", "Final exam marks", "/dashboard/marks",
      ds.marks.length > 0 ? 1 : 0, 1),
    mk("finance", "Finance & grants", "/dashboard/iemis/export",
      ds.finance && (sumValues(ds.finance.grants) + sumValues(ds.finance.income)
        + sumValues(ds.finance.expenditure)) > 0 ? 1 : 0, 1),
  ];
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

const issue = (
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
        `${row.period} ${row.label}: attendance ${row.attendancePct}% is outside 0-100.`,
        "Check for duplicate attendance records.", "/dashboard/attendance"));
    }
    if (row.present + row.absent !== row.records) {
      out.push(issue("error", "attendance", "attendance-sum",
        `${row.period} ${row.label}: present + absent does not equal records.`,
        "Check attendance statuses.", "/dashboard/attendance"));
    }
    if (row.avgDaysPresentPerStudent !== null
      && row.avgDaysPresentPerStudent > row.schoolDays) {
      out.push(issue("error", "attendance", "attendance-days",
        `${row.period} ${row.label}: average days present exceeds school days (${row.schoolDays}).`,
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
    "buildings", "classroomsTotal", "classroomsUsable", "toiletsGirls",
    "toiletsBoys", "libraryBooks", "computersTotal", "computersWorking",
  ];
  for (const k of nonNeg) {
    const v = infra[k];
    if (typeof v === "number" && v < 0) {
      out.push(issue("error", "infrastructure", "infra-negative",
        `Infrastructure field "${k}" is negative.`, "Counts cannot be negative.", href));
    }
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
  for (const [label, members] of [["SMC", committees.smc], ["PTA", committees.pta]] as const) {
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

/**
 * Approximate current BS (Bikram Sambat) year: BS new year falls in
 * mid-April, so Jan-mid-Apr is AD+56 and the rest AD+57. Good enough for a
 * session selector default; the user can always pick another session.
 */
export function currentBsYear(date: Date = new Date()): number {
  const y = date.getFullYear();
  const afterNewYear = date.getMonth() > 3
    || (date.getMonth() === 3 && date.getDate() >= 14);
  return y + (afterNewYear ? 57 : 56);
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

/* ------------------------------------------------------------ full report */

export type IemisReport = {
  session: string;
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
};

export function computeIemisReport(ds: IemisDataset): IemisReport {
  const enrolment = aggregateEnrolment(ds.students, ds.classes, { refDate: ds.refDate });
  const attendance = aggregateAttendance(ds.attendance, ds.students, ds.classes);
  const achievement = aggregateAchievement(ds.marks, ds.students, ds.classes,
    { examTerm: ds.examTerm });
  const transitions = aggregateTransitions(ds.students, ds.classes);
  const teachers = aggregateTeachers(ds.staff, { refDate: ds.refDate });
  const completeness = sectionCompleteness(ds, enrolment, teachers, transitions);
  const issues = [
    ...validateProfile(ds.profile),
    ...validateEnrolment(enrolment),
    ...validateTeachers(teachers, ds.profile),
    ...validateInfrastructure(ds.infrastructure, enrolment.total),
    ...validateCommittees(ds.committees),
    ...validateTransitions(transitions),
    ...validateAttendance(attendance),
    ...validateFinance(ds.finance),
  ];
  const filled = completeness.reduce((s, c) => s + c.filled, 0);
  const total = completeness.reduce((s, c) => s + c.total, 0);
  return {
    session: ds.session, enrolment, attendance, achievement, transitions,
    efficiency: internalEfficiency(transitions), teachers,
    financeSummary: summarizeFinance(ds.finance), completeness, issues,
    overallPct: total > 0 ? Math.round((filled / total) * 100) : 0,
  };
}

/* ------------------------------------------------------------------ export */

export type ExportTable = {
  id: string;
  title: string;
  filename: string;
  headers: string[];
  rows: (string | number)[][];
};

/** CSV text with formula-injection-safe escaping (lib/security.ts). */
export function exportTableToCsv(table: ExportTable): string {
  return [csvRow(table.headers), ...table.rows.map((r) => csvRow(r))].join("\r\n") + "\r\n";
}

const genderCells = (c: GenderCounts): number[] =>
  [c.female, c.male, c.other, c.unknown, c.total];
const GENDER_HEADERS = ["Female", "Male", "Other", "Not recorded", "Total"];

/**
 * Submission-ready tables per section. These are for MANUAL entry into the
 * CEHRD portal (or attaching to local-level reporting) — there is no API
 * upload. Aggregate tables never contain student names; only the
 * missing-fields working list does, and it is admin-only.
 */
export function buildExportTables(
  ds: IemisDataset, report: IemisReport
): ExportTable[] {
  const s = ds.session;
  const t = (
    id: string, title: string, headers: string[], rows: (string | number)[][]
  ): ExportTable => ({
    id, title, headers, rows,
    filename: `iemis-${s}-${id}.csv`,
  });
  const p = ds.profile ?? {};
  const infra = ds.infrastructure ?? {};
  const tables: ExportTable[] = [
    t("school-profile", "School profile", ["Field", "Value"], [
      ["Session (BS)", s],
      ["IEMIS code", p.iemisCode ?? ""],
      ["School name", p.schoolName ?? ""],
      ["School type", p.schoolType ?? ""],
      ["Management type", p.managementType ?? ""],
      ["Levels offered", (p.levelsOffered ?? []).join(", ")],
      ["Established (BS)", p.establishedYearBs ?? ""],
      ["Registration number", p.registrationNumber ?? ""],
      ["Province", p.province ?? ""],
      ["District", p.district ?? ""],
      ["Local level", p.localLevel ?? ""],
      ["Ward", p.ward ?? ""],
      ["GPS latitude", p.gpsLat ?? ""],
      ["GPS longitude", p.gpsLng ?? ""],
      ["Phone", p.phone ?? ""],
      ["Email", p.email ?? ""],
      ["Head teacher", p.headTeacherName ?? ""],
      ["Medium of instruction", p.mediumOfInstruction ?? ""],
      ["ECED type", p.eced?.type ?? ""],
      ["ECED facilitators", p.eced?.facilitators ?? ""],
    ]),
    t("enrolment-by-grade", "Enrolment by grade and gender",
      ["Grade", ...GENDER_HEADERS, "New admissions"],
      [
        ...report.enrolment.byGrade.map((r) =>
          [r.label, ...genderCells(r.counts), r.newAdmissions]),
        ["TOTAL", ...genderCells(report.enrolment.byGender),
          report.enrolment.newAdmissions],
      ]),
    t("enrolment-by-section", "Enrolment by grade, section and gender",
      ["Grade", "Section", ...GENDER_HEADERS],
      report.enrolment.byGrade.flatMap((r) =>
        r.sections.map((sec) => [r.label, sec.section, ...genderCells(sec.counts)]))),
    t("enrolment-by-ethnicity", "Enrolment by caste/ethnicity and gender",
      ["Caste/ethnicity", ...GENDER_HEADERS],
      report.enrolment.byEthnicity.map((r) => [r.label, ...genderCells(r.counts)])),
    t("enrolment-by-disability", "Enrolment by disability and gender",
      ["Disability", ...GENDER_HEADERS],
      report.enrolment.byDisability.map((r) => [r.label, ...genderCells(r.counts)])),
    t("enrolment-by-scholarship", "Enrolment by scholarship and gender",
      ["Scholarship", ...GENDER_HEADERS],
      report.enrolment.byScholarship.map((r) => [r.label, ...genderCells(r.counts)])),
    t("enrolment-by-mother-tongue", "Enrolment by mother tongue and gender",
      ["Mother tongue", ...GENDER_HEADERS],
      report.enrolment.byMotherTongue.map((r) => [r.label, ...genderCells(r.counts)])),
    t("enrolment-by-age", "Enrolment by age band and gender",
      ["Age band", ...GENDER_HEADERS],
      report.enrolment.byAgeBand.map((r) => [r.label, ...genderCells(r.counts)])),
    t("attendance-monthly", "Attendance by month and grade",
      ["Month", "Grade", "School days", "Records", "Present (incl. late)",
        "Absent", "Late", "Attendance %", "Avg days present / student"],
      report.attendance.monthly.map((r) => [
        r.period, r.label, r.schoolDays, r.records, r.present, r.absent,
        r.late, r.attendancePct ?? "", r.avgDaysPresentPerStudent ?? "",
      ])),
    t("attendance-annual", "Annual attendance by grade",
      ["Grade", "School days", "Records", "Present (incl. late)", "Absent",
        "Late", "Attendance %", "Avg days present / student"],
      report.attendance.annual.map((r) => [
        r.label, r.schoolDays, r.records, r.present, r.absent, r.late,
        r.attendancePct ?? "", r.avgDaysPresentPerStudent ?? "",
      ])),
    t("achievement", "Final exam achievement by grade",
      ["Grade", "Students assessed", "Average %", "Passed", "Pass %",
        ...ACHIEVEMENT_BANDS],
      report.achievement.map((r) => [
        r.label, r.studentsAssessed, r.avgPct ?? "", r.passCount,
        r.passPct ?? "", ...ACHIEVEMENT_BANDS.map((b) => r.bands[b] ?? 0),
      ])),
    t("status-transitions", "Year-end status transitions by grade",
      ["Grade", "Enrolment",
        ...TRANSITION_STATUSES.map((k) => TRANSITION_LABELS[k]),
        "Recorded", "Balance (must be 0)"],
      report.transitions.map((r) => [
        r.label, r.enrolment,
        ...TRANSITION_STATUSES.map((k) => r.counts[k]),
        r.recorded, r.balance,
      ])),
    t("teachers-by-qualification", "Teachers by qualification and gender",
      ["Qualification", ...GENDER_HEADERS],
      report.teachers.byQualification.map((r) => [r.label, ...genderCells(r.counts)])),
    t("teachers-by-employment", "Teachers by employment type and gender",
      ["Employment type", ...GENDER_HEADERS],
      report.teachers.byEmployment.map((r) => [r.label, ...genderCells(r.counts)])),
    t("teachers-by-training", "Teachers by training and gender",
      ["Training", ...GENDER_HEADERS],
      report.teachers.byTraining.map((r) => [r.label, ...genderCells(r.counts)])),
    t("teachers-by-experience", "Teachers by experience and gender",
      ["Experience", ...GENDER_HEADERS],
      report.teachers.byExperienceBand.map((r) => [r.label, ...genderCells(r.counts)])),
    t("teacher-positions", "Approved vs filled teacher positions",
      ["Level band", "Approved", "Filled", "Vacant"],
      (p.teacherPositions ?? []).map((pos) =>
        [pos.band, pos.approved, pos.filled, pos.approved - pos.filled])),
    t("infrastructure", "Infrastructure inventory", ["Item", "Value"], [
      ["Land area (sq m)", infra.landAreaSqm ?? ""],
      ["Buildings", infra.buildings ?? ""],
      ["Classrooms (total)", infra.classroomsTotal ?? ""],
      ["Classrooms (usable)", infra.classroomsUsable ?? ""],
      ["ECED rooms", infra.classroomsEcEd ?? ""],
      ["Toilets - girls", infra.toiletsGirls ?? ""],
      ["Toilets - boys", infra.toiletsBoys ?? ""],
      ["Toilets - teachers", infra.toiletsTeachers ?? ""],
      ["Toilets - accessible", infra.toiletsAccessible ?? ""],
      ["Water source", infra.waterSource ?? ""],
      ["Safe drinking water", infra.drinkingWaterSafe === undefined ? "" : infra.drinkingWaterSafe ? "Yes" : "No"],
      ["Handwashing facility", infra.handwashingFacility === undefined ? "" : infra.handwashingFacility ? "Yes" : "No"],
      ["Library", infra.library === undefined ? "" : infra.library ? "Yes" : "No"],
      ["Library books", infra.libraryBooks ?? ""],
      ["Science lab", infra.scienceLab === undefined ? "" : infra.scienceLab ? "Yes" : "No"],
      ["Computer lab", infra.computerLab === undefined ? "" : infra.computerLab ? "Yes" : "No"],
      ["Computers (total)", infra.computersTotal ?? ""],
      ["Computers (working)", infra.computersWorking ?? ""],
      ["Internet", infra.internet === undefined ? "" : infra.internet ? "Yes" : "No"],
      ["Electricity", infra.electricity === undefined ? "" : infra.electricity ? "Yes" : "No"],
      ["Playground", infra.playground === undefined ? "" : infra.playground ? "Yes" : "No"],
      ["Boundary wall", infra.boundaryWall ?? ""],
      ["Ramp / accessible entry", infra.rampAccessible === undefined ? "" : infra.rampAccessible ? "Yes" : "No"],
      ["Building damage", infra.buildingDamage ?? ""],
      ["EiE / disaster plan", infra.eiePlan === undefined ? "" : infra.eiePlan ? "Yes" : "No"],
    ]),
    t("committees", "SMC / PTA members",
      ["Committee", "Name", "Role", "Gender", "Caste/ethnicity"],
      [
        ...(ds.committees?.smc ?? []).map((m) =>
          ["SMC", m.name, m.role, m.gender ?? "", m.ethnicity ?? ""]),
        ...(ds.committees?.pta ?? []).map((m) =>
          ["PTA", m.name, m.role, m.gender ?? "", m.ethnicity ?? ""]),
      ]),
    t("finance", "Finance and grants summary (NPR)", ["Item", "Amount (NPR)"], [
      ["Opening balance", report.financeSummary.openingBalance],
      ["Government grants (total)", report.financeSummary.grantsTotal],
      ["Other income (total)", report.financeSummary.incomeTotal],
      ["Expenditure (total)", report.financeSummary.expenditureTotal],
      ["Closing balance", report.financeSummary.closingBalance],
      ["Audit done", ds.finance?.auditDone ? "Yes" : "No"],
    ]),
    t("validation-issues", "Validation issues to fix before submission",
      ["Severity", "Section", "Message", "How to fix"],
      report.issues.map((i) => [i.severity, i.section, i.message, i.hint])),
    t("missing-fields", "Missing IEMIS fields (admin working list)",
      ["Record", "Field", "How to fix"],
      [
        ...report.enrolment.missing.map((m) => [m.name, m.field, m.hint]),
        ...report.teachers.missing.map((m) => [m.name, m.field, m.hint]),
      ]),
  ];
  return tables;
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
          ["Total teachers/staff counted", n(report.teachers.total)],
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
        rows: report.completeness.map((c) => [c.label, `${c.pct}% (${c.filled}/${c.total})`]),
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
  /** admission_number / roll_number / id for students; email / id for staff. */
  key: string;
  fields: Record<string, string | number | boolean>;
};
export type ImportResult = {
  updates: ImportRowUpdate[];
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
};

/** Import is strict: unrecognised category text errors instead of becoming "other". */
function strictCategory<T extends string>(
  normalize: (v: unknown) => T, v: string, allowOther = false
): T | null {
  const n = normalize(v);
  if (n === "unknown") return null;
  if (!allowOther && n === "other" && v.trim().toLowerCase() !== "other") return null;
  return n;
}

const STUDENT_IMPORT_COLUMNS: Record<string, (v: string) => string | boolean | null> = {
  gender: (v) => strictCategory(normalizeGender, v, true),
  iemis_ethnicity: (v) => strictCategory(normalizeEthnicity, v),
  iemis_disability: (v) => strictCategory(normalizeDisability, v),
  iemis_scholarship: (v) => strictCategory(normalizeScholarship, v),
  iemis_mother_tongue: (v) => normalizeMotherTongue(v),
  iemis_status: (v) => normalizeTransition(v),
  iemis_new_admission: (v) =>
    /^(true|yes|1)$/i.test(v) ? true : /^(false|no|0)$/i.test(v) ? false : null,
  dob: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null),
};
const STAFF_IMPORT_COLUMNS: Record<string, (v: string) => string | number | null> = {
  iemis_gender: (v) => strictCategory(normalizeGender, v, true),
  iemis_employment_type: (v) => strictCategory(normalizeEmployment, v),
  iemis_qualification: (v) => strictCategory(normalizeQualification, v),
  iemis_training: (v) => strictCategory(normalizeTraining, v),
  iemis_ethnicity: (v) => strictCategory(normalizeEthnicity, v),
  iemis_teaching_level: (v) => v.trim() || null,
  iemis_subject: (v) => v.trim() || null,
  iemis_experience_years: (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 60 ? n : null;
  },
};

/**
 * Parse + validate a bulk CSV of IEMIS-only fields. Returns preview updates
 * and per-line errors; NOTHING is written here — the UI shows the preview
 * and only applies on explicit admin confirmation.
 *
 * Students CSV header: admission_number (or roll_number / id) + any of
 *   gender, dob, iemis_ethnicity, iemis_disability, iemis_scholarship,
 *   iemis_mother_tongue, iemis_status, iemis_new_admission
 * Staff CSV header: email (or id) + any of
 *   iemis_gender, iemis_employment_type, iemis_qualification,
 *   iemis_training, iemis_ethnicity, iemis_teaching_level, iemis_subject,
 *   iemis_experience_years
 */
export function parseIemisImportCsv(text: string, kind: ImportKind): ImportResult {
  const result: ImportResult = { updates: [], errors: [], warnings: [] };
  const rows = parseCsv(text);
  if (rows.length < 2) {
    result.errors.push({ line: 1, message: "CSV needs a header row and at least one data row." });
    return result;
  }
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const keyColumns = kind === "students"
    ? ["admission_number", "roll_number", "id"]
    : ["email", "id"];
  const keyIdx = keyColumns.map((k) => headers.indexOf(k)).find((i) => i >= 0) ?? -1;
  if (keyIdx < 0) {
    result.errors.push({
      line: 1,
      message: `Missing key column: expected one of ${keyColumns.join(", ")}.`,
    });
    return result;
  }
  const allowed = kind === "students" ? STUDENT_IMPORT_COLUMNS : STAFF_IMPORT_COLUMNS;
  const fieldIdx: { idx: number; field: string }[] = [];
  headers.forEach((h, idx) => {
    if (idx === keyIdx) return;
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
      result.errors.push({ line, message: `Missing ${headers[keyIdx]} value.` });
      continue;
    }
    if (seenKeys.has(key.toLowerCase())) {
      result.errors.push({ line, message: `Duplicate key "${key}" — each record may appear once.` });
      continue;
    }
    seenKeys.add(key.toLowerCase());
    const fields: Record<string, string | number | boolean> = {};
    let rowOk = true;
    for (const { idx, field } of fieldIdx) {
      const raw = (cells[idx] ?? "").trim();
      if (!raw) continue; // blank = leave unchanged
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
    result.updates.push({ line, key, fields });
  }
  return result;
}

/** Template CSV text for the bulk import (downloaded from the UI). */
export function importTemplateCsv(kind: ImportKind): string {
  return kind === "students"
    ? "admission_number,gender,dob,iemis_ethnicity,iemis_disability,iemis_scholarship,iemis_mother_tongue,iemis_status,iemis_new_admission\r\n"
      + "ADM-001,female,2015-04-12,janajati,none,girls,Tamang,,false\r\n"
    : "email,iemis_gender,iemis_employment_type,iemis_qualification,iemis_training,iemis_ethnicity,iemis_teaching_level,iemis_subject,iemis_experience_years\r\n"
      + "teacher@example.com,female,permanent,bachelor,trained,brahmin_chhetri,6-8,Mathematics,8\r\n";
}
