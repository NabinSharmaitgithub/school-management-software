import { describe, expect, it } from "vitest";
import {
  aggregateAchievement,
  aggregateAttendance,
  aggregateEnrolment,
  aggregateTeachers,
  aggregateTransitions,
  buildExportTables,
  checklistProgress,
  computeIemisReport,
  currentBsYear,
  exportTableToCsv,
  importTemplateCsv,
  internalEfficiency,
  normalizeEthnicity,
  parseCsv,
  parseGrade,
  parseIemisImportCsv,
  printableSummary,
  summarizeFinance,
  survivalRate,
  validateEnrolment,
  validateTransitions,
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
    const may = agg.monthly.find((r) => r.period === "2026-05" && r.level === "ALL")!;
    expect(may.schoolDays).toBe(2);
    expect(may.attendancePct).toBe(75);
    expect(may.late).toBe(1);
    const annual = agg.annual.find((r) => r.level === "1")!;
    expect(annual.records).toBe(5);
    expect(annual.avgDaysPresentPerStudent).toBe(2);
  });

  it("aggregates final-exam achievement per grade", () => {
    const rows = aggregateAchievement([
      { student_id: "s1", subject_id: "math", exam_term: "Final", marks_obtained: 90, max_marks: 100 },
      { student_id: "s1", subject_id: "eng", exam_term: "Final", marks_obtained: 80, max_marks: 100 },
      { student_id: "s2", subject_id: "math", exam_term: "Final", marks_obtained: 30, max_marks: 100 },
      { student_id: "s2", subject_id: "eng", exam_term: "Final", marks_obtained: 30, max_marks: 100 },
      { student_id: "s1", subject_id: "math", exam_term: "Mid", marks_obtained: 0, max_marks: 100 },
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
    { student_id: "s1", subject_id: "math", exam_term: "Final", marks_obtained: 90, max_marks: 100 },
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
    expect(enrolment.filename).toBe("iemis-2083-enrolment-by-grade.csv");
    expect(enrolment.headers).toContain("Female");
    expect(enrolment.rows[enrolment.rows.length - 1][0]).toBe("TOTAL");
    // Aggregate tables must not leak student names.
    const aggregateCsv = tables
      .filter((t) => t.id !== "missing-fields")
      .map(exportTableToCsv).join("");
    expect(aggregateCsv).not.toContain("Asha");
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
