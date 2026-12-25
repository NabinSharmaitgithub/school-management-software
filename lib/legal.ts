/**
 * Legal-page details.
 *
 * The school's real details are filled in by an admin in
 * Admin Settings → Legal and stored in Firestore at `settings/legal`
 * (publicly readable, admin-only writes — see firestore.rules).
 * The bracketed values below are fallbacks shown until a field is
 * filled in; never invent the school's details here. Have the legal
 * pages reviewed by a qualified lawyer in Nepal before relying on
 * them: they are templates that reduce risk, not legal advice.
 */
export const LEGAL = {
  schoolName: "[School Name]",
  schoolAddress: "[School Address]",
  privacyEmail: "[Privacy / Grievance Email]",
  schoolPhone: "[School Phone]",
  dataContact: "[Data Protection Contact Name and Role]",
  accessibilityEmail: "[Accessibility Contact Email]",
  governingLaw: "[Governing Law and Jurisdiction, e.g. the laws of Nepal]",
  rightsResponseTime: "[Response Time for Data-Rights Requests, e.g. 30 days]",
  refundTimeline: "[Refund Review and Processing Timeline]",
  retentionSchedule: "[Retention Periods by Record Type]",
  smsProvider: "[SMS Provider Name, e.g. Sparrow SMS / Aakash SMS]",
  lastUpdated: "17 December 2026",
  version: "2.1",
} as const;

export type LegalSettings = { -readonly [K in keyof typeof LEGAL]: string };

/** Fields an admin can edit in Admin Settings → Legal. */
export const LEGAL_EDITABLE_FIELDS = [
  "schoolName",
  "schoolAddress",
  "privacyEmail",
  "schoolPhone",
  "dataContact",
  "accessibilityEmail",
  "governingLaw",
  "rightsResponseTime",
  "refundTimeline",
  "retentionSchedule",
  "smsProvider",
] as const satisfies readonly (keyof LegalSettings)[];

export type LegalEditableField = (typeof LEGAL_EDITABLE_FIELDS)[number];

/**
 * Merge stored settings/legal values over the bracketed fallbacks.
 * Empty, whitespace-only, non-string and bracketed-placeholder values
 * count as not filled in, so the fallback shows instead.
 */
export function mergeLegalSettings(
  stored: Partial<Record<string, unknown>> | null | undefined,
): LegalSettings {
  const merged = { ...LEGAL } as LegalSettings;
  if (!stored) return merged;
  for (const key of Object.keys(LEGAL) as (keyof LegalSettings)[]) {
    const v = stored[key];
    if (typeof v === "string" && v.trim() && !/^\[.*\]$/.test(v.trim())) {
      merged[key] = v.trim();
    }
  }
  return merged;
}

/** Editable fields still showing a bracketed placeholder. */
export function legalPlaceholderFields(merged: LegalSettings): LegalEditableField[] {
  return LEGAL_EDITABLE_FIELDS.filter((k) => /^\[.*\]$/.test(merged[k].trim()));
}

export const LEGAL_LINKS = [
  { href: "/privacy-policy", label: "Privacy Policy" },
  { href: "/terms-of-service", label: "Terms of Service" },
  { href: "/children-privacy", label: "Children's Privacy & Data Rights" },
  { href: "/cookie-policy", label: "Cookie Policy" },
  { href: "/refund-policy", label: "Fees & Refunds" },
  { href: "/accessibility", label: "Accessibility" },
  { href: "/data-deletion", label: "Data Deletion & Rights" },
  { href: "/contact", label: "Contact & Grievances" },
] as const;
