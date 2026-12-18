/**
 * Student admission documents & identity fields (Nepal school records).
 * All optional and stored flat (snake_case) on the student doc, so
 * existing records need no migration. Document/photo fields hold
 * Cloudinary URLs; identity fields are plain text/dates.
 */

export type StudentDocumentField = {
  key: string;
  label: string;
  kind: "document" | "photo";
  hint?: string;
};

export const STUDENT_DOCUMENT_FIELDS: StudentDocumentField[] = [
  { key: "birth_certificate_url", label: "Birth certificate", kind: "document" },
  { key: "transfer_certificate_url", label: "Transfer certificate", kind: "document", hint: "From previous school, if any" },
  { key: "character_certificate_url", label: "Character certificate", kind: "document" },
  { key: "migration_certificate_url", label: "Migration certificate", kind: "document" },
  { key: "student_citizenship_url", label: "Student citizenship", kind: "document", hint: "If the student is 16 or older" },
  { key: "guardian_citizenship_url", label: "Guardian citizenship", kind: "document" },
  { key: "previous_report_card_url", label: "Previous report card / marksheet", kind: "document" },
  { key: "disability_card_url", label: "Disability / identity card", kind: "document", hint: "If applicable" },
  { key: "father_photo_url", label: "Father's photo", kind: "photo" },
  { key: "mother_photo_url", label: "Mother's photo", kind: "photo" },
  { key: "guardian_photo_url", label: "Guardian's photo", kind: "photo", hint: "If guardian is not a parent" },
];

export type StudentIdentityField = {
  key: string;
  label: string;
  kind: "text" | "date";
  placeholder?: string;
};

export const STUDENT_IDENTITY_FIELDS: StudentIdentityField[] = [
  { key: "birth_certificate_number", label: "Birth certificate number", kind: "text", placeholder: "Registration number" },
  { key: "citizenship_number", label: "Student citizenship number", kind: "text", placeholder: "e.g. 12-34-56-78901" },
  { key: "citizenship_issue_place", label: "Student citizenship issue place", kind: "text", placeholder: "District / office" },
  { key: "citizenship_issue_date", label: "Student citizenship issue date", kind: "date" },
  { key: "guardian_citizenship_number", label: "Guardian citizenship number", kind: "text", placeholder: "e.g. 12-34-56-78901" },
  { key: "guardian_citizenship_issue_place", label: "Guardian citizenship issue place", kind: "text", placeholder: "District / office" },
  { key: "guardian_citizenship_issue_date", label: "Guardian citizenship issue date", kind: "date" },
];

export const STUDENT_DOCUMENT_KEYS = [
  "birth_certificate_url", "transfer_certificate_url",
  "character_certificate_url", "migration_certificate_url",
  "student_citizenship_url", "guardian_citizenship_url",
  "previous_report_card_url", "disability_card_url",
  "father_photo_url", "mother_photo_url", "guardian_photo_url",
  "birth_certificate_number", "citizenship_number",
  "citizenship_issue_place", "citizenship_issue_date",
  "guardian_citizenship_number", "guardian_citizenship_issue_place",
  "guardian_citizenship_issue_date",
] as const;

export type StudentDocumentKey = (typeof STUDENT_DOCUMENT_KEYS)[number];

/** Empty form values for every document/identity field. */
export type StudentDocumentForm = Record<StudentDocumentKey, string>;

export function emptyStudentDocumentForm(): StudentDocumentForm {
  return Object.fromEntries(
    STUDENT_DOCUMENT_KEYS.map((k) => [k, ""])
  ) as StudentDocumentForm;
}

/** Form values from a stored student record (missing fields → ""). */
export function studentDocumentForm(
  student: Record<string, unknown> | null | undefined
): StudentDocumentForm {
  const form = emptyStudentDocumentForm();
  if (!student) return form;
  for (const key of STUDENT_DOCUMENT_KEYS) {
    const v = student[key];
    if (typeof v === "string") form[key] = v;
  }
  return form;
}

/** True when the record has at least one document/photo/identity value. */
export function hasStudentDocuments(
  student: Record<string, unknown> | null | undefined
): boolean {
  if (!student) return false;
  return STUDENT_DOCUMENT_KEYS.some(
    (k) => typeof student[k] === "string" && (student[k] as string).trim() !== ""
  );
}
