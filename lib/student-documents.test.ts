import { describe, expect, it } from "vitest";
import {
  STUDENT_DOCUMENT_FIELDS,
  STUDENT_DOCUMENT_KEYS,
  STUDENT_IDENTITY_FIELDS,
  emptyStudentDocumentForm,
  hasStudentDocuments,
  studentDocumentForm,
} from "./student-documents";

describe("student documents", () => {
  it("covers the requested certificates, citizenship and guardian photos", () => {
    const keys = STUDENT_DOCUMENT_FIELDS.map((f) => f.key);
    for (const k of [
      "birth_certificate_url",
      "transfer_certificate_url",
      "character_certificate_url",
      "migration_certificate_url",
      "guardian_citizenship_url",
      "father_photo_url",
      "mother_photo_url",
      "guardian_photo_url",
    ]) expect(keys).toContain(k);
    const idKeys = STUDENT_IDENTITY_FIELDS.map((f) => f.key);
    for (const k of [
      "citizenship_number",
      "citizenship_issue_place",
      "citizenship_issue_date",
      "guardian_citizenship_number",
      "guardian_citizenship_issue_place",
      "guardian_citizenship_issue_date",
    ]) expect(idKeys).toContain(k);
  });

  it("keys are unique snake_case", () => {
    expect(new Set(STUDENT_DOCUMENT_KEYS).size).toBe(STUDENT_DOCUMENT_KEYS.length);
    for (const k of STUDENT_DOCUMENT_KEYS) expect(k).toMatch(/^[a-z_]+$/);
  });

  it("empty form has every field blank (existing students unaffected)", () => {
    const form = emptyStudentDocumentForm();
    expect(Object.keys(form).sort()).toEqual([...STUDENT_DOCUMENT_KEYS].sort());
    expect(Object.values(form).every((v) => v === "")).toBe(true);
    expect(studentDocumentForm(null)).toEqual(form);
    expect(studentDocumentForm({ name: "Old Record" })).toEqual(form);
  });

  it("form round-trips stored values and ignores non-strings", () => {
    const form = studentDocumentForm({
      birth_certificate_url: "https://example.com/bc.jpg",
      citizenship_number: "12-34-56-78901",
      citizenship_issue_date: 20200101,
    });
    expect(form.birth_certificate_url).toBe("https://example.com/bc.jpg");
    expect(form.citizenship_number).toBe("12-34-56-78901");
    expect(form.citizenship_issue_date).toBe("");
  });

  it("hasStudentDocuments detects any filled value", () => {
    expect(hasStudentDocuments(null)).toBe(false);
    expect(hasStudentDocuments({})).toBe(false);
    expect(hasStudentDocuments({ guardian_photo_url: "  " })).toBe(false);
    expect(hasStudentDocuments({ guardian_citizenship_number: "1-2-3" })).toBe(true);
  });
});
