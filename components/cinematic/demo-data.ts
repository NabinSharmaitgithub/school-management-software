/**
 * Isolated fictional demo data for the public landing demonstrations.
 * No production database calls, no real student records, no writes —
 * everything here is invented for illustration and labelled as demo
 * in the UI. Numbers are illustrative sample data, not product metrics.
 */

export const DEMO_STUDENTS = [
  { id: "demo-001", name: "Aarav Sharma", className: "Class 8 · A", roll: 4, status: "Active", guardian: "Demo Guardian" },
  { id: "demo-002", name: "Priya Thapa", className: "Class 8 · A", roll: 11, status: "Active", guardian: "Demo Guardian" },
  { id: "demo-003", name: "Sujan Gurung", className: "Class 9 · B", roll: 7, status: "Active", guardian: "Demo Guardian" },
  { id: "demo-004", name: "Anisha Rai", className: "Class 10 · A", roll: 2, status: "Active", guardian: "Demo Guardian" },
  { id: "demo-005", name: "Bibek KC", className: "Class 7 · C", roll: 18, status: "Active", guardian: "Demo Guardian" },
] as const;

export const DEMO_ATTENDANCE = DEMO_STUDENTS.map((s, i) => ({
  id: s.id,
  name: s.name,
  roll: s.roll,
  present: i !== 2,
}));

export const DEMO_FEE_BARS = [
  { day: "Sun", value: 42 },
  { day: "Mon", value: 68 },
  { day: "Tue", value: 55 },
  { day: "Wed", value: 80 },
  { day: "Thu", value: 62 },
  { day: "Fri", value: 91 },
  { day: "Sat", value: 35 },
] as const;

export const DEMO_SCHEDULE = [
  { time: "10:00", label: "Class 8 · A — Mathematics" },
  { time: "11:00", label: "Class 9 · B — Science" },
  { time: "12:30", label: "Staff meeting — Administration" },
  { time: "14:00", label: "Class 10 · A — English" },
] as const;

export const DEMO_MARKS = [
  { subject: "Mathematics", marks: 88 },
  { subject: "Science", marks: 92 },
  { subject: "English", marks: 84 },
  { subject: "Nepali", marks: 90 },
  { subject: "Social Studies", marks: 79 },
] as const;

export function gradeFor(marks: number): string {
  if (marks >= 90) return "A+";
  if (marks >= 80) return "A";
  if (marks >= 70) return "B+";
  if (marks >= 60) return "B";
  if (marks >= 50) return "C+";
  return "C";
}

export const DEMO_REPORT_ROWS = [
  { label: "Students by class and gender", format: "IEMIS-format table" },
  { label: "Teachers and staff summary", format: "IEMIS-format table" },
  { label: "Attendance summary by term", format: "CSV / PDF" },
  { label: "Fee collection summary", format: "CSV / PDF" },
] as const;

