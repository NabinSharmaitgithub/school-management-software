import type { Metadata } from "next";
import { ContactBlock, LegalLink, LegalPage, Section, Ul } from "@/components/legal-page";
import { LEGAL, LEGAL_PLACEHOLDERS_PRESENT } from "@/lib/legal";

export const metadata: Metadata = { title: "Contact & Grievances · Academix" };

export default function ContactPage() {
  return (
    <LegalPage
      title="Contact & Grievances"
      current="/contact"
      intro={`How to contact ${LEGAL.schoolName} about the Portal, privacy, fees, accessibility, or a complaint — and what happens next. For emergencies or child-safety concerns, contact the School office or local authorities directly rather than relying on email.`}
    >
      {LEGAL_PLACEHOLDERS_PRESENT && (
        <Section title="Contact details not yet published">
          <p>
            The school has not yet published its contact details on this page.
            Please contact the school office directly using the phone number or
            email address the school gave you when your account was created.
          </p>
        </Section>
      )}
      <Section title="1. Contact details">
        <ContactBlock />
        <p>
          Accessibility requests: {LEGAL.accessibilityEmail}. Please do not send
          passwords by email or message; School staff will never ask for your password.
        </p>
      </Section>

      <Section title="2. What to include">
        <Ul
          items={[
            "Your name, your role (guardian, student, staff), and a reply phone number or email.",
            "For student matters: the student's name, class and admission number.",
            "What happened, when, and what outcome you are asking for. Screenshots help, but please crop out other children's information.",
            "For fee matters: invoice/receipt numbers and payment proof.",
            "For privacy/data-rights requests: which right you are exercising (see the Data Rights page). We may verify identity and guardianship before disclosing records.",
          ]}
        />
      </Section>

      <Section title="3. How we handle grievances">
        <Ul
          items={[
            "We acknowledge receipt and give you a reference or the name of the person handling it.",
            "The matter is reviewed by someone with authority over it; privacy and child-data complaints go to the data protection contact above.",
            `We aim to respond substantively within ${LEGAL.rightsResponseTime}, or explain why more time is needed and give a new date.`,
            "If you are not satisfied, you may ask for the decision to be reviewed by school leadership, and you retain any right to complain to a competent authority or court in Nepal.",
            "Raising a grievance in good faith will not disadvantage a student or guardian.",
          ]}
        />
      </Section>

      <Section title="4. Account and security problems">
        <p>
          Locked out, wrong role, or a guardian link missing? Contact the school office
          — accounts are provisioned by the School and cannot be self-registered. If you
          suspect unauthorised access to an account or a child&rsquo;s records, contact
          us immediately by phone as well as email, change your password, and see the
          breach section of the{" "}
          <LegalLink href="/children-privacy">Children&rsquo;s Privacy</LegalLink> page.
        </p>
      </Section>

      <Section title="5. Related pages">
        <Ul
          items={[
            <LegalLink key="p" href="/privacy-policy">Privacy Policy</LegalLink>,
            <LegalLink key="c" href="/children-privacy">
              Children&rsquo;s Privacy &amp; Data Rights
            </LegalLink>,
            <LegalLink key="t" href="/terms-of-service">Terms of Service</LegalLink>,
            <LegalLink key="f" href="/refund-policy">Fees &amp; Refunds</LegalLink>,
            <LegalLink key="a" href="/accessibility">Accessibility Statement</LegalLink>,
            <LegalLink key="k" href="/cookie-policy">Cookie Policy</LegalLink>,
          ]}
        />
      </Section>
    </LegalPage>
  );
}
