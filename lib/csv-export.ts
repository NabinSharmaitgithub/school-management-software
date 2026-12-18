import { csvRow } from "@/lib/security";
import { safeFilenamePart } from "@/lib/utils";

/** Build CSV text (CRLF, formula-injection-safe via csvRow). Headers always present, even with zero rows. */
export function buildCsv(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return [csvRow(headers), ...rows.map((r) => csvRow(r))].join("\r\n") + "\r\n";
}

export function csvFilename(base: string, suffix?: string): string {
  const parts = [safeFilenamePart(base, "export")];
  if (suffix) parts.push(safeFilenamePart(suffix, ""));
  return `${parts.filter(Boolean).join("-").toLowerCase()}.csv`;
}

/** Download CSV with UTF-8 BOM so Excel renders Nepali text correctly. */
export function downloadCsv(filename: string, headers: readonly string[], rows: readonly (readonly unknown[])[]) {
  const blob = new Blob(["\uFEFF" + buildCsv(headers, rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking immediately can cancel the download in some browsers.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Rec = Record<string, unknown>;
const v = (r: Rec, k: string) => r[k] ?? "";

export const studentCsv = (rows: Rec[], className: (r: Rec) => string) => ({
  headers: ["Student ID", "Admission No", "Name", "Class", "Roll", "Gender", "Date of Birth", "Blood Group", "Guardian", "Guardian Phone", "Email", "Address", "Status"],
  rows: rows.map((s) => [v(s, "id"), v(s, "admission_number"), v(s, "name"), className(s), v(s, "roll_number"), v(s, "gender"), v(s, "dob") || v(s, "date_of_birth"), v(s, "blood_group"), v(s, "guardian_name") || v(s, "guardian") || v(s, "father_name"), v(s, "guardian_phone") || v(s, "phone"), v(s, "email"), v(s, "address"), s.archived ? "Archived" : v(s, "status") || "Active"]),
});

export const staffCsv = (rows: Rec[]) => ({
  headers: ["Staff ID", "Name", "Designation", "Department", "Subject", "Email", "Phone", "Status"],
  rows: rows.map((s) => [v(s, "id"), v(s, "name"), v(s, "designation") || v(s, "role"), v(s, "department"), v(s, "subject"), v(s, "email"), v(s, "phone"), v(s, "status") || "Active"]),
});

export const guardianCsv = (rows: Rec[]) => ({
  headers: ["Guardian", "Relation", "Student", "Class", "Phone", "Email", "Portal Access"],
  rows: rows.map((g) => [v(g, "name"), v(g, "relation"), v(g, "studentName"), v(g, "className"), v(g, "phone"), v(g, "email"), v(g, "portal")]),
});

export const invoiceCsv = (rows: Rec[]) => ({
  headers: ["Invoice ID", "Student", "Class", "Month", "Due Date", "Total (NPR)", "Discount (NPR)", "Late Fee (NPR)", "Payable (NPR)", "Paid (NPR)", "Balance (NPR)", "Status"],
  rows: rows.map((b) => [v(b, "id"), v(b, "student_name"), v(b, "class_name"), v(b, "month"), v(b, "due_date"), v(b, "total"), v(b, "discount"), v(b, "late_fee"), v(b, "payable"), v(b, "paid"), Math.max(0, Number(b.payable ?? 0) - Number(b.paid ?? 0)), v(b, "status")]),
});

export const paymentCsv = (rows: Rec[], studentName: (r: Rec) => string) => ({
  headers: ["Payment ID", "Student", "Description", "Amount (NPR)", "Date", "Method"],
  rows: rows.map((p) => [v(p, "id"), studentName(p), v(p, "description"), v(p, "amount"), v(p, "date"), v(p, "method")]),
});

export const attendanceCsv = (rows: Rec[]) => ({
  headers: ["Student", "Class", "Present", "Absent", "Late", "Total Days", "Attendance %"],
  rows: rows.map((r) => [v(r, "name"), v(r, "className"), v(r, "present"), v(r, "absent"), v(r, "late"), v(r, "total"), v(r, "pct")]),
});

export const marksCsv = (rows: Rec[]) => ({
  headers: ["Student", "Class", "Subject", "Exam Term", "Marks", "Max Marks", "Practical", "Max Practical", "Percentage", "Status"],
  rows: rows.map((m) => {
    const got = Number(m.marks_obtained ?? m.marks ?? 0) + (m.has_practical ? Number(m.practical_marks ?? 0) : 0);
    const max = Number(m.max_marks ?? 0) + (m.has_practical ? Number(m.max_practical_marks ?? 0) : 0);
    return [v(m, "student_name") || v(m, "studentName"), v(m, "class_name") || v(m, "className"), v(m, "subject_name") || v(m, "subjectName"), v(m, "exam_term"), v(m, "marks_obtained") || v(m, "marks"), v(m, "max_marks"), m.has_practical ? v(m, "practical_marks") : "", m.has_practical ? v(m, "max_practical_marks") : "", max > 0 ? `${((got / max) * 100).toFixed(1)}%` : "", v(m, "status")];
  }),
});

export const analyticsCsv = (summary: [string, unknown][], gradeDist: Rec[]) => ({
  headers: ["Metric", "Value"],
  rows: [...summary, ...gradeDist.map((g) => [`Grade ${g.grade ?? ""}`, g.count ?? 0] as [string, unknown])],
});
