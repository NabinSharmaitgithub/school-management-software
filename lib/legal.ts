/**
 * Single source of truth for legal-page placeholders.
 *
 * TODO (school operator): replace every bracketed value below with the
 * school's real details before relying on these pages, and have the pages
 * reviewed by a qualified lawyer in Nepal. They are templates that reduce
 * risk; they do not guarantee legal compliance.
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
  lastUpdated: "17 December 2026",
  version: "2.1",
} as const;

export const LEGAL_LINKS = [
  { href: "/privacy-policy", label: "Privacy Policy" },
  { href: "/terms-of-service", label: "Terms of Service" },
  { href: "/children-privacy", label: "Children's Privacy & Data Rights" },
  { href: "/cookie-policy", label: "Cookie Policy" },
  { href: "/refund-policy", label: "Fees & Refunds" },
  { href: "/accessibility", label: "Accessibility" },
  { href: "/contact", label: "Contact & Grievances" },
] as const;

/** Fields still holding bracketed placeholders (never invent these). */
export const LEGAL_PLACEHOLDER_FIELDS: string[] = Object.entries(LEGAL)
  .filter(([, v]) => typeof v === "string" && /^\[.*\]$/.test(v.trim()))
  .map(([k]) => k);
export const LEGAL_PLACEHOLDERS_PRESENT = LEGAL_PLACEHOLDER_FIELDS.length > 0;
