import { describe, expect, it } from "vitest";
import {
  LEGAL, LEGAL_EDITABLE_FIELDS, LEGAL_LINKS, legalPlaceholderFields, mergeLegalSettings,
} from "./legal";

describe("mergeLegalSettings", () => {
  it("falls back to bracketed placeholders when nothing is stored", () => {
    expect(mergeLegalSettings(null)).toEqual({ ...LEGAL });
    expect(mergeLegalSettings(undefined)).toEqual({ ...LEGAL });
    expect(mergeLegalSettings({})).toEqual({ ...LEGAL });
  });

  it("uses filled-in values and trims them", () => {
    const merged = mergeLegalSettings({
      schoolName: "  Example School  ",
      governingLaw: "the laws of Nepal",
      lastUpdated: "18 December 2026",
    });
    expect(merged.schoolName).toBe("Example School");
    expect(merged.governingLaw).toBe("the laws of Nepal");
    expect(merged.lastUpdated).toBe("18 December 2026");
    expect(merged.schoolAddress).toBe(LEGAL.schoolAddress);
  });

  it("treats empty, whitespace, bracketed and non-string values as unfilled", () => {
    const merged = mergeLegalSettings({
      schoolName: "",
      schoolAddress: "   ",
      privacyEmail: "[Privacy / Grievance Email]",
      schoolPhone: 12345,
      dataContact: null,
    });
    expect(merged.schoolName).toBe(LEGAL.schoolName);
    expect(merged.schoolAddress).toBe(LEGAL.schoolAddress);
    expect(merged.privacyEmail).toBe(LEGAL.privacyEmail);
    expect(merged.schoolPhone).toBe(LEGAL.schoolPhone);
    expect(merged.dataContact).toBe(LEGAL.dataContact);
  });

  it("ignores unknown stored keys", () => {
    const merged = mergeLegalSettings({ schoolName: "Example School", hacker: "x" });
    expect(merged.schoolName).toBe("Example School");
    expect("hacker" in merged).toBe(false);
  });
});

describe("legalPlaceholderFields", () => {
  it("lists every editable field when nothing is filled", () => {
    expect(legalPlaceholderFields(mergeLegalSettings(null))).toEqual([
      ...LEGAL_EDITABLE_FIELDS,
    ]);
  });

  it("shrinks as fields are filled and is empty when all are filled", () => {
    const partial = mergeLegalSettings({ schoolName: "Example School" });
    expect(legalPlaceholderFields(partial)).not.toContain("schoolName");
    expect(legalPlaceholderFields(partial)).toHaveLength(LEGAL_EDITABLE_FIELDS.length - 1);

    const full = mergeLegalSettings(
      Object.fromEntries(LEGAL_EDITABLE_FIELDS.map((f) => [f, "filled"])),
    );
    expect(legalPlaceholderFields(full)).toEqual([]);
  });
});

describe("LEGAL_LINKS", () => {
  it("includes the data-deletion/rights page", () => {
    expect(LEGAL_LINKS.map((l) => l.href)).toContain("/data-deletion");
  });
});
