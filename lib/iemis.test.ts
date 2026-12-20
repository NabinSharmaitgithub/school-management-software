import { describe, expect, it } from "vitest";
import {
  adToBs,
  aggregateAchievement,
  aggregateAttendance,
  aggregateEnrolment,
  aggregateTeachers,
  aggregateTransitions,
  buildExportTables,
  canCompleteChecklistTask,
  checklistProgress,
  computeIemisReport,
  currentBsYear,
  exportTableToCsv,
  exportTablesForFlash,
  importTemplateCsv,
  isTeachingRole,
  isValidBsDate,
  normalizeQualification,
  normalizeTraining,
  overallCompleteness,
  internalEfficiency,
  normalizeEthnicity,
  parseCsv,
  parseGrade,
  parseIemisImportCsv,
  printableSummary,
  resolveImportMatches,
  summarizeFinance,
  survivalRate,
  validateEnrolment,
  validateFinance,
  validateStudentRecords,
  validateTransitions,
  withClearedFields,
  type IemisClassInput,
  type IemisDataset,
  type IemisStaffInput,
  type IemisStudentInput,
} from "@/lib/iemis";

const classes: IemisClassInput[] = [
  { id: "c-eced", name: "ECED", section: "A" },
  { id: "c1a", name: "Grade 1", section: "A" },
  { id: "c1b", name: "Grade 1", section: "B" },
  { id: "c5", name: "Grade 5", section: "A" },
  { id: "cX", name: "Special", section: "A" },
];

const students: IemisStudentInput[] = [
  { id: "s1", name: "Asha", class_id: "c1a", gender: "Female", dob: "2019-05-01",
    admission_number: "ADM-1", iemis_ethnicity: "janajati", iemis_disability: "none",
    iemis_scholarship: "girls", iemis_mother_tongue: "Tamang", iemis_status: "passed" },
  { id: "s2", name: "Bikash", class_id: "c1a", gender: "Male", dob: "2018-08-01",
    admission_number: "ADM-2", iemis_ethnicity: "Dalit", iemis_disability: "none",
    iemis_scholarship: "dalit", iemis_mother_tongue: "Nepali", iemis_status: "repeated" },
  { id: "s3", name: "Chandra", class_id: "c1b", gender: "female", dob: "2019-01-15",
    admission_number: "ADM-3", iemis_ethnicity: "brahmin_chhetri",
    iemis_disability: "visual", iemis_scholarship: "disability",
    iemis_mother_tongue: "Nepali", iemis_status: "passed_transfer" },
  { id: "s4", name: "Dipak", class_id: "c5", gender: "male", dob: "2015-03-03",
    admission_number: "ADM-4", iemis_status: "dropout", iemis_new_admission: true },
  { id: "s5", name: "Elina", class_id: "c-eced", gender: "female", dob: "2021-06-01",
    admission_number: "ADM-5", iemis_ethnicity: "tharu", iemis_disability: "none",
    iemis_scholarship: "none", iemis_mother_tongue: "Tharu" },
  { id: "s6", name: "Farhan", class_id: "cX", gender: "male",
    admission_number: "ADM-6", iemis_ethnicity: "muslim" },
  { id: "s7", name: "Gone", class_id: "c1a", gender: "male", archived: true },
];

const staff: IemisStaffInput[] = [
  { id: "t1", name: "Hari", role: "Teacher", department: "Maths", status: "active",
    email: "hari@example.com", joined: "2016-04-01", iemis_gender: "male",
    iemis_employment_type: "permanent", iemis_qualification: "bachelor",
    iemis_training: "trained", iemis_teaching_level: "6-8",
    iemis_subject: "Mathematics", iemis_ethnicity: "brahmin_chhetri" },
  { id: "t2", name: "Ishita", role: "Teacher", department: "English", status: "on_leave",
    email: "ishita@example.com", iemis_gender: "female",
    iemis_employment_type: "rahat", iemis_qualification: "master",
    iemis_training: "partial", iemis_teaching_level: "9-10",
    iemis_experience_years: 3 },
  { id: "t3", name: "Old", role: "Teacher", department: "Science", status: "inactive" },
];

const refDate = new Date("2026-05-01T00:00:00");

describe("parseGrade", () => {
  it("maps ECED aliases and numeric grades", () => {
    expect(parseGrade("ECED")).toBe("ECED");
    expect(parseGrade("Nursery")).toBe("ECED");
    expect(parseGrade("KG A")).toBe("ECED");
    expect(parseGrade("Grade 5")).toBe("5");
    expect(parseGrade("Class 12")).toBe("12");
    expect(parseGrade("10")).toBe("10");
    expect(parseGrade("Special")).toBeNull();
    expect(parseGrade("Grade 13")).toBeNull();
    expect(parseGrade(undefined)).toBeNull();
  });
});

describe("aggregateEnrolment", () => {
  const agg = aggregateEnrolment(students, classes, { refDate });

  it("excludes archived and counts by gender/grade/section", () => {
    expect(agg.total).toBe(6);
    expect(agg.byGender).toMatchObject({ female: 3, male: 3, total: 6 });
    const g1 = agg.byGrade.find((r) => r.level === "1")!;
    expect(g1.counts.total).toBe(3);
    expect(g1.sections.map((s) => [s.section, s.counts.total]))
      .toEqual([["A", 2], ["B", 1]]);
    expect(agg.byGrade.find((r) => r.level === "ECED")!.counts.total).toBe(1);
    expect(agg.newAdmissions).toBe(1);
  });

  it("aggregates equity categories and reports unmapped + missing", () => {
    expect(agg.byEthnicity.find((r) => r.key === "dalit")!.counts.total).toBe(1);
    expect(agg.byDisability.find((r) => r.key === "visual")!.counts.female).toBe(1);
    expect(agg.byScholarship.find((r) => r.key === "unknown")!.counts.total).toBe(2);
    expect(agg.byMotherTongue.find((r) => r.key === "Nepali")!.counts.total).toBe(2);
    expect(agg.unmapped.map((u) => u.id)).toEqual(["s6"]);
    expect(agg.missing.some((m) => m.recordId === "s4" && m.field === "iemis_ethnicity"))
      .toBe(true);
    expect(agg.missing.some((m) => m.recordId === "s6" && m.field === "grade")).toBe(true);
  });

  it("normalizes ethnicity aliases", () => {
    expect(normalizeEthnicity("Brahmin")).toBe("brahmin_chhetri");
    expect(normalizeEthnicity("Newar")).toBe("janajati");
    expect(normalizeEthnicity("")).toBe("unknown");
    expect(normalizeEthnicity("Chepang")).toBe("other");
  });
});

describe("validation balance", () => {
  it("flags unmapped classes as errors and unknown subsets as warnings", () => {
    const agg = aggregateEnrolment(students, classes, { refDate });
    const issues = validateEnrolment(agg);
    expect(issues.some((i) => i.code === "unmapped-class" && i.severity === "error"))
      .toBe(true);
    expect(issues.some((i) => i.code === "subset-unknown")).toBe(true);
    expect(issues.every((i) => i.href.startsWith("/dashboard"))).toBe(true);
  });

  it("detects a hand-broken aggregate whose gender sum != total", () => {
    const agg = aggregateEnrolment(students, classes, { refDate });
    const broken = { ...agg, total: agg.total + 5 };
    expect(validateEnrolment(broken).some((i) => i.code === "gender-sum")).toBe(true);
  });

  it("transition balance must reach zero", () => {
    const rows = aggregateTransitions(students, classes);
    const g1 = rows.find((r) => r.level === "1")!;
    expect(g1.enrolment).toBe(3);
    expect(g1.counts).toMatchObject({ passed: 1, repeated: 1, passed_transfer: 1 });
    expect(g1.balance).toBe(0);
    const eced = rows.find((r) => r.level === "ECED")!;
    expect(eced.balance).toBe(1); // Elina has no status yet
    const issues = validateTransitions(rows);
    expect(issues.some((i) => i.code === "transition-balance")).toBe(true);
    const over = [{ ...g1, recorded: 99, balance: -96 }];
    expect(validateTransitions(over).some((i) => i.code === "transition-exceeds")).toBe(true);
  });
});

describe("internal efficiency", () => {
  it("computes promotion/repetition/dropout rates", () => {
    const rows = aggregateTransitions(students, classes);
    const eff = internalEfficiency(rows);
    // enrolment in mapped grades: ECED 1 + G1 3 + G5 1 = 5
    expect(eff.enrolment).toBe(5);
    expect(eff.promotionRate).toBe(40); // passed + passed&transfer = 2/5
    expect(eff.repetitionRate).toBe(20);
    expect(eff.dropoutRate).toBe(20);
    expect(survivalRate(80, 100)).toBe(80);
    expect(survivalRate(80, 0)).toBeNull();
  });
});

describe("attendance and achievement", () => {
  it("aggregates monthly/annual attendance with late as present", () => {
    const agg = aggregateAttendance([
      { date: "2026-05-01", class_id: "c1a", student_id: "s1", status: "present" },
      { date: "2026-05-01", class_id: "c1a", student_id: "s2", status: "absent" },
      { date: "2026-05-02", class_id: "c1a", student_id: "s1", status: "late" },
      { date: "2026-05-02", class_id: "c1a", student_id: "s2", status: "present" },
      { date: "2026-06-01", class_id: "c1a", student_id: "s1", status: "present" },
    ], students, classes);
    const may = agg.monthly.find((r) => r.period === "2083-01" && r.level === "ALL")!;
    expect(may.periodLabel).toBe("Baisakh 2083 BS");
    expect(may.schoolDays).toBe(2);
    expect(may.attendancePct).toBe(75);
    expect(may.late).toBe(1);
    const annual = agg.annual.find((r) => r.level === "1")!;
    expect(annual.records).toBe(5);
    expect(annual.avgDaysPresentPerStudent).toBe(2);
  });

  it("aggregates final-exam achievement per grade", () => {
    const rows = aggregateAchievement([
      { student_id: "s1", subject_id: "math", exam_term: "Final", marks_obtained: 90, max_marks: 100, published: true },
      { student_id: "s1", subject_id: "eng", exam_term: "Final", marks_obtained: 80, max_marks: 100, published: true },
      { student_id: "s2", subject_id: "math", exam_term: "Final", marks_obtained: 30, max_marks: 100, published: true },
      { student_id: "s2", subject_id: "eng", exam_term: "Final", marks_obtained: 30, max_marks: 100, published: true },
      { student_id: "s1", subject_id: "math", exam_term: "Mid", marks_obtained: 0, max_marks: 100, published: true },
    ], students, classes, { examTerm: "Final" });
    const g1 = rows.find((r) => r.level === "1")!;
    expect(g1.studentsAssessed).toBe(2);
    expect(g1.avgPct).toBe(57.5); // (85 + 30) / 2
    expect(g1.passCount).toBe(1);
    expect(g1.bands["A"]).toBe(1);
    expect(g1.bands["NG"]).toBe(1);
  });
});

describe("teachers", () => {
  it("aggregates qualification/employment/training/experience, excludes inactive", () => {
    const agg = aggregateTeachers(staff, { refDate });
    expect(agg.total).toBe(2);
    expect(agg.byEmployment.find((r) => r.key === "rahat")!.counts.female).toBe(1);
    expect(agg.byQualification.find((r) => r.key === "master")!.counts.total).toBe(1);
    expect(agg.byExperienceBand.find((r) => r.key === "10-14")!.counts.total).toBe(1);
    expect(agg.byExperienceBand.find((r) => r.key === "0-4")!.counts.total).toBe(1);
    expect(agg.missing.some((m) => m.recordId === "t2" && m.field === "iemis_ethnicity"))
      .toBe(false); // ethnicity is not a required teacher check
  });
});

describe("finance", () => {
  it("summarizes grants/income/expenditure balance", () => {
    const s = summarizeFinance({
      openingBalance: 1000,
      grants: { teacherSalary: 5000, scholarship: 500 },
      income: { fees: 2000 },
      expenditure: { teacherSalary: 4800, operations: 700 },
    });
    expect(s).toEqual({
      grantsTotal: 5500, incomeTotal: 2000, expenditureTotal: 5500,
      openingBalance: 1000, closingBalance: 3000,
    });
  });
});

const dataset: IemisDataset = {
  session: "2083",
  currentSession: "2083",
  profile: {
    iemisCode: "123456789", schoolName: "=HACK() School", schoolType: "community",
    levelsOffered: ["ECED", "1", "5"], establishedYearBs: 2040,
    province: "Bagmati", district: "Kathmandu", localLevel: "KMC", ward: 5,
    phone: "01-4000000", headTeacherName: "Hari",
    teacherPositions: [{ band: "1-5 (basic, primary)", approved: 3, filled: 2 }],
  },
  infrastructure: {
    buildings: 2, classroomsTotal: 10, classroomsUsable: 9,
    toiletsGirls: 3, toiletsBoys: 3, waterSource: "piped", library: true,
    scienceLab: false, computerLab: true, playground: true, electricity: true,
  },
  committees: {
    smc: [{ name: "Sita", role: "Chairperson", gender: "female" }],
    pta: [{ name: "Ram", role: "Chairperson", gender: "male" }],
  },
  finance: { grants: { teacherSalary: 100 }, income: { fees: 50 },
    expenditure: { operations: 40 }, auditDone: true },
  students, classes, staff,
  attendance: [
    { date: "2026-05-01", class_id: "c1a", student_id: "s1", status: "present" },
  ],
  marks: [
    { student_id: "s1", subject_id: "math", exam_term: "Final", marks_obtained: 90, max_marks: 100, published: true },
  ],
  examTerm: "Final",
  refDate,
};

describe("report, completeness and export", () => {
  const report = computeIemisReport(dataset);

  it("computes per-section completeness", () => {
    const profile = report.completeness.find((c) => c.id === "profile")!;
    expect(profile.pct).toBe(100);
    const committees = report.completeness.find((c) => c.id === "committees")!;
    expect(committees.pct).toBe(100);
    const transitions = report.completeness.find((c) => c.id === "transitions")!;
    expect(transitions.filled).toBe(4);
    expect(transitions.total).toBe(5);
    expect(report.overallPct).toBeGreaterThan(0);
    expect(report.overallPct).toBeLessThanOrEqual(100);
  });

  it("shapes export tables with safe filenames and headers", () => {
    const tables = buildExportTables(dataset, report);
    const enrolment = tables.find((t) => t.id === "enrolment-by-grade")!;
    expect(enrolment.filename).toBe("iemis-2083-flash1-enrolment-by-grade.csv");
    expect(enrolment.flash).toBe("flash1");
    expect(enrolment.headers).toContain("Female");
    expect(enrolment.rows[enrolment.rows.length - 1][0]).toBe("TOTAL");
    // Aggregate tables must not leak student names.
    const aggregateCsv = tables
      .filter((t) => t.submission && t.id !== "committees" && t.id !== "school-profile")
      .map(exportTableToCsv).join("");
    expect(aggregateCsv).not.toContain("Asha");
    // Working lists are never submission tables; Flash separation holds.
    expect(tables.find((t) => t.id === "missing-fields")!.submission).toBe(false);
    expect(exportTablesForFlash(tables, "flash1").some((t) => t.id === "finance")).toBe(false);
    expect(exportTablesForFlash(tables, "flash2").some((t) => t.id === "finance")).toBe(true);
    expect(exportTablesForFlash(tables, "flash2").some((t) => t.id === "enrolment-by-grade")).toBe(false);
    // Flash I and Flash II downloads must actually differ (ids + content).
    const f1 = exportTablesForFlash(tables, "flash1");
    const f2 = exportTablesForFlash(tables, "flash2");
    expect(f1.map((t) => t.id)).not.toEqual(f2.map((t) => t.id));
    expect(f1.map(exportTableToCsv).join("")).not.toBe(f2.map(exportTableToCsv).join(""));
    // Empty working list still exports its header row (never a no-op download).
    const missing = tables.find((t) => t.id === "missing-fields")!;
    expect(exportTableToCsv({ ...missing, rows: [] })).toBe(missing.headers.join(",") + "\r\n");
  });

  it("escapes spreadsheet formula injection in CSV export", () => {
    const tables = buildExportTables(dataset, report);
    const profileCsv = exportTableToCsv(tables.find((t) => t.id === "school-profile")!);
    expect(profileCsv).toContain("'=HACK() School");
    expect(profileCsv).not.toMatch(/(^|,)=HACK/m);
  });

  it("builds a printable summary shape", () => {
    const summary = printableSummary(dataset, report);
    expect(summary.session).toBe("2083");
    expect(summary.sections.some((s) => s.heading === "Enrolment")).toBe(true);
    expect(summary.errorCount).toBeGreaterThan(0); // unmapped class
  });
});

describe("Flash workflow", () => {
  it("approximates BS year and checklist progress", () => {
    expect(currentBsYear(new Date("2026-12-18T00:00:00"))).toBe(2083);
    expect(currentBsYear(new Date("2026-01-15T00:00:00"))).toBe(2082);
    const progress = checklistProgress("flash1", {
      "f1-profile": { done: true }, "f1-enrolment": { done: true },
      "f2-status": { done: true }, // other flash: ignored
    });
    expect(progress.done).toBe(2);
    expect(progress.total).toBe(8);
    expect(progress.pct).toBe(25);
  });
});

describe("CSV import", () => {
  it("parses quoted CSV", () => {
    expect(parseCsv('a,b\r\n"x,y","he said ""hi"""\r\n')).toEqual([
      ["a", "b"], ["x,y", 'he said "hi"'],
    ]);
  });

  it("validates student import rows and reports line errors", () => {
    const result = parseIemisImportCsv([
      "admission_number,gender,iemis_ethnicity,iemis_status,notes",
      "ADM-1,female,janajati,passed,ok",
      "ADM-2,male,not-a-group,passed,x",
      ",female,dalit,passed,x",
      "ADM-1,male,dalit,repeated,x",
      "ADM-3,,tharu,,x",
    ].join("\n"), "students");
    expect(result.updates).toHaveLength(2);
    expect(result.updates[0].fields).toEqual({
      gender: "female", iemis_ethnicity: "janajati", iemis_status: "passed",
    });
    expect(result.errors.map((e) => e.line)).toEqual(expect.arrayContaining([3, 4, 5]));
    expect(result.warnings.some((w) => w.message.includes("notes"))).toBe(true);
  });

  it("rejects a CSV without a key column and validates staff rows", () => {
    expect(parseIemisImportCsv("gender\nfemale", "students").errors).toHaveLength(1);
    const staffResult = parseIemisImportCsv(
      "email,iemis_employment_type,iemis_experience_years\n"
      + "a@example.com,rahat,5\nb@example.com,permanent,999",
      "staff");
    expect(staffResult.updates).toHaveLength(1);
    expect(staffResult.errors[0].line).toBe(3);
    expect(importTemplateCsv("students")).toContain("admission_number");
    expect(importTemplateCsv("staff")).toContain("iemis_employment_type");
  });
});

describe("QA regressions: BS calendar and session scoping", () => {
  it("converts AD dates to BS months", () => {
    expect(adToBs("2025-04-14")).toMatchObject({ year: 2082, month: 1, day: 1 });
    expect(adToBs("2026-05-01")).toMatchObject({ year: 2083, month: 1, monthName: "Baisakh" });
    expect(adToBs("2026-06-01")).toMatchObject({ year: 2083, month: 2, monthName: "Jestha" });
    expect(adToBs("2026-02-30")).toBeNull();
    expect(isValidBsDate("2083-02-31")).toBe(true);
    expect(isValidBsDate("2083-02-32")).toBe(false); // Jestha 2083 has 31 days
    expect(isValidBsDate("2083-13-01")).toBe(false);
  });

  it("scopes attendance to the BS session and excludes archived/duplicates", () => {
    const agg = aggregateAttendance([
      { date: "2026-05-01", class_id: "c1a", student_id: "s1", status: "present" },
      { date: "2026-05-01", class_id: "c1a", student_id: "s1", status: "absent" }, // duplicate day
      { date: "2025-05-01", class_id: "c1a", student_id: "s1", status: "present" }, // 2082 BS
      { date: "2026-05-01", class_id: "c1a", student_id: "s7", status: "present" }, // archived
      { date: "2026-05-01", class_id: "c1a", student_id: "ghost", status: "present" },
    ], students, classes, { session: "2083" });
    const annual = agg.annual.find((r) => r.level === "ALL")!;
    expect(annual.records).toBe(1);
    expect(annual.absent).toBe(1); // last duplicate wins
    expect([...new Set(agg.monthly.map((r) => r.period))]).toEqual(["2083-01"]);
  });

  it("past session: current snapshot labelled and omitted from submission export", () => {
    const report = computeIemisReport({ ...dataset, session: "2082" });
    expect(report.currentDataOnly).toBe(true);
    expect(report.readyToSubmit).toBe(false);
    expect(report.issues.some((i) => i.code === "current-data-only")).toBe(true);
    const tables = buildExportTables({ ...dataset, session: "2082" }, report);
    expect(tables.some((t) => t.id === "enrolment-by-grade")).toBe(false);
    expect(tables.some((t) => t.id === "teachers-by-qualification")).toBe(false);
    expect(tables.some((t) => t.id === "attendance-monthly")).toBe(true);
    // 2082 attendance: dataset record is 2026-05-01 (2083 BS), so none.
    expect(report.attendance.annual).toHaveLength(0);
  });
});

describe("QA regressions: achievement", () => {
  const mark = (over: Record<string, unknown>) => ({
    student_id: "s1", subject_id: "math", exam_term: "Final",
    marks_obtained: 40, max_marks: 75, published: true, ...over,
  }) as never;

  it("includes practical marks in obtained and max", () => {
    const rows = aggregateAchievement([
      mark({ has_practical: true, practical_marks: 20, max_practical_marks: 25 }),
    ], students, classes, { examTerm: "Final" });
    expect(rows.find((r) => r.level === "ALL")!.avgPct).toBe(60); // 60/100
  });

  it("excludes unpublished, archived-student, duplicate and other-year marks", () => {
    const rows = aggregateAchievement([
      mark({ marks_obtained: 75, academic_year: "2083" }),
      mark({ marks_obtained: 0, academic_year: "2083" }), // duplicate: last wins
      mark({ student_id: "s2", published: false, marks_obtained: 75 }),
      mark({ student_id: "s7", marks_obtained: 75 }), // archived
      mark({ student_id: "s3", subject_id: "eng", marks_obtained: 75, academic_year: "2082" }),
    ], students, classes, { examTerm: "Final", session: "2083", currentSession: "2083" });
    const all = rows.find((r) => r.level === "ALL")!;
    expect(all.studentsAssessed).toBe(1);
    expect(all.avgPct).toBe(0);
  });

  it("untagged marks are not claimed for a past session", () => {
    const rows = aggregateAchievement([mark({})], students, classes,
      { examTerm: "Final", session: "2082", currentSession: "2083" });
    expect(rows).toHaveLength(0);
  });
});

describe("QA regressions: teachers", () => {
  it("counts teaching staff only; gender-missing teachers stay in totals", () => {
    const pool: IemisStaffInput[] = [
      { id: "a", name: "A", role: "Teacher", department: "Maths", status: "active" },
      { id: "b", name: "B", role: "Principal", department: "Office", status: "active", iemis_gender: "female" },
      { id: "c", name: "C", role: "Accountant", department: "Finance", status: "active", iemis_gender: "male" },
      { id: "d", name: "D", role: "Librarian", department: "Library", status: "active" },
      { id: "e", name: "E", role: "ECED Facilitator", department: "ECED", status: "on_leave", iemis_gender: "female" },
    ];
    expect(isTeachingRole("Head Teacher")).toBe(true);
    expect(isTeachingRole("Accountant")).toBe(false);
    const agg = aggregateTeachers(pool, { refDate, teachersOnly: true });
    expect(agg.total).toBe(3);
    expect(agg.byGender).toMatchObject({ female: 2, unknown: 1, total: 3 });
    for (const rows of [agg.byQualification, agg.byEmployment, agg.byTraining]) {
      expect(rows.reduce((sum, r) => sum + r.counts.total, 0)).toBe(3);
    }
    // Report path passes teachersOnly too.
    const report = computeIemisReport({ ...dataset, staff: pool });
    expect(report.teachers.total).toBe(3);
  });
});

describe("QA regressions: completeness", () => {
  it("untouched infrastructure (legacy all-false) is 0%, not ~45%", () => {
    const report = computeIemisReport({
      ...dataset,
      infrastructure: {
        library: false, scienceLab: false, computerLab: false,
        playground: false, electricity: false,
      },
    });
    expect(report.completeness.find((c) => c.id === "infrastructure")!.pct).toBe(0);
  });

  it("overall is the shared weighted computation; ready needs no errors", () => {
    const report = computeIemisReport(dataset);
    expect(report.overallPct).toBe(overallCompleteness(report.completeness));
    expect(report.readyToSubmit).toBe(false); // unmapped-class error exists
    const blocked = canCompleteChecklistTask("f1-validate", report.issues);
    expect(blocked.ok).toBe(false);
    expect(canCompleteChecklistTask("f1-profile", report.issues).ok).toBe(true);
    expect(canCompleteChecklistTask("f1-export", []).ok).toBe(true);
  });

  it("export TOTAL rows reconcile including unmapped students", () => {
    const report = computeIemisReport(dataset);
    const tables = buildExportTables(dataset, report);
    const grade = tables.find((t) => t.id === "enrolment-by-grade")!;
    const unmapped = grade.rows.find((r) => String(r[0]).startsWith("Unmapped"))!;
    const total = grade.rows[grade.rows.length - 1];
    expect(unmapped[5]).toBe(1);
    expect(total[5]).toBe(report.enrolment.total);
    const ethnicity = tables.find((t) => t.id === "enrolment-by-ethnicity")!;
    expect(ethnicity.rows[ethnicity.rows.length - 1][5]).toBe(report.enrolment.total);
    const finance = tables.find((t) => t.id === "finance")!;
    expect(finance.rows.some((r) => r[0] === "Grant — teacher salary" && r[1] === 100)).toBe(true);
  });
});

describe("QA regressions: import safety", () => {
  it("rejects substring-trap categories and invalid DOBs", () => {
    expect(normalizeTraining("not trained")).toBe("untrained");
    expect(normalizeTraining("no training")).toBe("untrained");
    expect(normalizeQualification("Basic")).toBe("other");
    const staffResult = parseIemisImportCsv(
      "email,iemis_training,iemis_qualification\n"
      + "a@example.com,not trained,Basic\n"
      + "b@example.com,trained,Bachelor's",
      "staff");
    expect(staffResult.updates).toHaveLength(1);
    expect(staffResult.updates[0].fields.iemis_training).toBe("trained");
    expect(staffResult.errors[0].line).toBe(2);
    const studentResult = parseIemisImportCsv(
      "admission_number,dob\nADM-1,2019-02-30\nADM-2,2019-02-28", "students");
    expect(studentResult.updates).toHaveLength(1);
    expect(studentResult.errors[0].line).toBe(2);
  });

  it("detects duplicate headers; '-' clears, blank leaves unchanged", () => {
    expect(parseIemisImportCsv(
      "admission_number,gender,gender\nADM-1,female,female", "students")
      .errors.some((e) => e.message.includes("Duplicate column"))).toBe(true);
    const result = parseIemisImportCsv(
      "admission_number,iemis_ethnicity,iemis_scholarship\nADM-1,-,", "students");
    expect(result.updates[0].fields).toEqual({ iemis_ethnicity: null });
  });

  it("ambiguous roll-number matches are rejected, class-scoped ones resolve", () => {
    const roster: IemisStudentInput[] = [
      { id: "x1", name: "X1", class_id: "c1a", roll_number: "1" },
      { id: "x2", name: "X2", class_id: "c5", roll_number: "1" },
    ];
    const ambiguous = parseIemisImportCsv(
      "roll_number,iemis_ethnicity\n1,dalit", "students");
    const [match] = resolveImportMatches(ambiguous.updates, "students", roster, [], classes);
    expect(match.id).toBeNull();
    expect(match.error).toContain("ambiguous");
    const scoped = parseIemisImportCsv(
      "roll_number,class_name,section,iemis_ethnicity\n1,Grade 5,A,dalit", "students");
    const [scopedMatch] = resolveImportMatches(scoped.updates, "students", roster, [], classes);
    expect(scopedMatch.id).toBe("x2");
    const dupEmail = resolveImportMatches(
      parseIemisImportCsv("email,iemis_training\na@example.com,trained", "staff").updates,
      "staff", [], [
        { id: "t1", name: "T1", role: "Teacher", department: "", status: "active", email: "a@example.com" },
        { id: "t2", name: "T2", role: "Teacher", department: "", status: "active", email: "A@example.com" },
      ]);
    expect(dupEmail[0].id).toBeNull();
  });

  it("cleared fields become delete sentinels, arrays strip instead", () => {
    const DEL = Symbol("delete");
    const payload = withClearedFields(
      { phone: undefined, eced: { type: undefined, facilitators: 2 },
        members: [{ name: "Sita", gender: undefined }] }, DEL) as never as {
          phone: unknown; eced: Record<string, unknown>;
          members: Record<string, unknown>[];
        };
    expect(payload.phone).toBe(DEL);
    expect(payload.eced.type).toBe(DEL);
    expect(payload.eced.facilitators).toBe(2);
    expect("gender" in payload.members[0]).toBe(false);
  });
});

describe("QA regressions: validation and parseGrade", () => {
  it("flags invalid DOB and garbage categories", () => {
    const issues = validateStudentRecords([
      { id: "z1", name: "Zed", class_id: "c1a", dob: "2019-02-30",
        iemis_ethnicity: "not-a-group", iemis_status: "vanished" },
    ], refDate);
    expect(issues.some((i) => i.code === "dob-invalid" && i.severity === "error")).toBe(true);
    expect(issues.some((i) => i.code === "category-unrecognised")).toBe(true);
    expect(issues.some((i) => i.code === "status-unrecognised")).toBe(true);
  });

  it("rejects negative finance", () => {
    const issues = validateFinance({ grants: { teacherSalary: -5 }, auditDateBs: "2083-02-32" });
    expect(issues.some((i) => i.code === "finance-negative" && i.severity === "error")).toBe(true);
    expect(issues.some((i) => i.code === "bs-date-invalid")).toBe(true);
  });

  it("parseGrade does not turn room/section numbers into grades", () => {
    expect(parseGrade("Room 101")).toBeNull();
    expect(parseGrade("Section 2")).toBeNull();
    expect(parseGrade("Grade 5 - Room 101")).toBe("5");
    expect(parseGrade("5A")).toBe("5");
    expect(parseGrade("5th Grade")).toBe("5");
    expect(parseGrade("Class X")).toBe("10");
    expect(parseGrade("LKG")).toBe("ECED");
    expect(parseGrade("Grade 13")).toBeNull();
  });
});

describe("security regressions: achievement class binding (F-33382a01ce)", () => {
  it("drops marks recorded under a class the student is not in, level from student only", () => {
    const rows = aggregateAchievement([
      // s1 is Grade 1 (c1a); this spoofed mark claims Grade 5 (c5).
      { student_id: "s1", class_id: "c5", subject_id: "math", exam_term: "Final", marks_obtained: 100, max_marks: 100, published: true },
      { student_id: "s1", class_id: "c1a", subject_id: "eng", exam_term: "Final", marks_obtained: 50, max_marks: 100, published: true },
      // s4 is Grade 5; untagged-class mark still counts under Grade 5.
      { student_id: "s4", subject_id: "math", exam_term: "Final", marks_obtained: 80, max_marks: 100, published: true },
    ], students, classes, { examTerm: "Final" });
    const g1 = rows.find((r) => r.level === "1")!;
    expect(g1.studentsAssessed).toBe(1);
    expect(g1.avgPct).toBe(50); // spoofed 100 not counted anywhere for s1
    const g5 = rows.find((r) => r.level === "5")!;
    expect(g5.studentsAssessed).toBe(1); // only s4, not s1 shifted in
    expect(g5.avgPct).toBe(80);
  });
});

describe("security regressions: import dedupe (F-73c0db54de)", () => {
  it("duplicate admission_number is an error even when class/section vary", () => {
    const result = parseIemisImportCsv(
      "admission_number,class_name,section,iemis_ethnicity\n"
      + "ADM-1,Grade 1,A,dalit\n"
      + "ADM-1,Grade 5,B,janajati",
      "students");
    expect(result.updates).toHaveLength(1);
    expect(result.errors.some((e) => e.line === 3 && e.message.includes("Duplicate key"))).toBe(true);
  });

  it("duplicate staff email/id is an error even when class columns vary", () => {
    const result = parseIemisImportCsv(
      "email,class_name,iemis_training\n"
      + "a@example.com,Grade 1,trained\n"
      + "A@example.com,Grade 5,untrained",
      "staff");
    expect(result.updates).toHaveLength(1);
    expect(result.errors.some((e) => e.message.includes("Duplicate key"))).toBe(true);
  });

  it("roll_number rows for different classes are still distinct", () => {
    const result = parseIemisImportCsv(
      "roll_number,class_name,section,iemis_ethnicity\n"
      + "1,Grade 1,A,dalit\n"
      + "1,Grade 5,A,janajati",
      "students");
    expect(result.errors).toHaveLength(0);
    expect(result.updates).toHaveLength(2);
  });

  it("resolveImportMatches rejects a second row resolving to the same record", () => {
    // Different keys (admission_number vs roll_number rows cannot mix in one
    // CSV, so simulate with two roll rows scoped to the same student).
    const roster: IemisStudentInput[] = [
      { id: "x1", name: "X1", class_id: "c1a", roll_number: "1", admission_number: "ADM-1" },
    ];
    const parsed = parseIemisImportCsv(
      "roll_number,class_name,section,iemis_ethnicity\n"
      + "1,Grade 1,A,dalit\n"
      + "1,Grade 1,,janajati",
      "students");
    const matches = resolveImportMatches(parsed.updates, "students", roster, [], classes);
    expect(matches[0].id).toBe("x1");
    expect(matches[1].id).toBeNull();
    expect(matches[1].error).toContain("already matched");
  });
});
