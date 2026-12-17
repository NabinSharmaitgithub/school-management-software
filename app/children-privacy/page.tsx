import type { Metadata } from "next";
import { ContactBlock, LegalLink, LegalPage, Section, Ul } from "@/components/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Children's Privacy & Data Rights · Academix",
};

export default function ChildrenPrivacyPage() {
  return (
    <LegalPage
      title="Children's Privacy & Data Rights"
      current="/children-privacy"
      intro={`The Portal holds information about students, many of whom are children. This page explains, in plain language, how ${LEGAL.schoolName} protects children's information and how parents/guardians (and staff, for their own information) can exercise their data rights. It supplements the Privacy Policy.`}
    >
      <Section title="1. Our commitments for children's data">
        <Ul
          items={[
            "No public sign-up: student and guardian accounts are created by the School, and unprovisioned accounts cannot access records.",
            "No advertising, marketing profiling, or sale of children's information — ever.",
            "Least access: teachers see the classes they teach; students and guardians see only their own linked records; database rules deny access by default.",
            "Only information the School needs for education, safety, communication and records is collected; optional items such as photos should only be uploaded with guardian knowledge.",
            "Children's information is never used to train public AI models by the School through this Portal.",
          ]}
        />
      </Section>

      <Section title="2. Guardian consent and responsibilities">
        <p>
          By enrolling a child and using a guardian account, the guardian acknowledges
          the School&rsquo;s processing described in the{" "}
          <LegalLink href="/privacy-policy">Privacy Policy</LegalLink> for educational
          purposes. Where the School asks for separate consent — for example publishing
          a photo beyond internal ID/report use — it should ask explicitly, explain the
          use, and respect a refusal or later withdrawal without penalising the child.
          Guardians must keep contact details current, protect their password, and tell
          the School about custody or guardianship changes that affect who may access a
          child&rsquo;s records.
        </p>
      </Section>

      <Section title="3. What guardians and students can see">
        <p>
          A guardian account shows the linked student&rsquo;s attendance, marks/report
          cards, fee invoices and receipts, notices and messages, as enabled by the
          School. If something is missing or wrong, contact the school office — records
          are corrected by authorised staff with an audit trail, not edited directly by
          guardians, so the history stays trustworthy.
        </p>
      </Section>

      <Section title="4. Your data rights">
        <p>Subject to applicable law, you may request:</p>
        <Ul
          items={[
            "Access — a copy or summary of personal information held about you or your child.",
            "Correction — fixing inaccurate names, contact details, dates or other records (academic judgements such as marks are reviewed through the School's academic process).",
            "Deletion — removal of information that is no longer needed, subject to records the School must retain for education, finance or legal reasons, which will be explained if they prevent full deletion.",
            "Restriction or objection — pausing or stopping a particular use, for example optional photo use.",
            "Withdrawal of consent — where processing is based on consent, without affecting earlier lawful processing.",
            "Export — a copy in a commonly readable format where reasonably practicable.",
          ]}
        />
      </Section>

      <Section title="5. How to make a request">
        <Ul
          items={[
            "Contact the School using the details below, stating the student's name and admission number (or your staff details), what you are asking for, and how to reply to you.",
            "We may verify identity and guardianship before disclosing a child's records, to prevent disclosure to the wrong person.",
            `We aim to respond within ${LEGAL.rightsResponseTime}. If a request is complex or we need more information, we will say so and explain the delay.`,
            "Requests are normally free. If a request is manifestly unfounded or excessive, we will explain the options allowed by law rather than simply refusing.",
            "If we cannot comply (for example, a record must be retained), we will explain why and how to complain.",
          ]}
        />
      </Section>

      <Section title="6. Safety and breach notification">
        <p>
          If we discover unauthorised access to personal information, the School will
          contain it, investigate, and — where there is a risk to affected students,
          guardians or staff — notify those affected and any competent authority as
          required by applicable law, without undue delay, explaining what happened,
          what information was involved, and what steps to take (such as changing a
          password). Report suspected unauthorised access to the contact below
          immediately; do not share another person&rsquo;s records to &ldquo;prove&rdquo;
          a problem.
        </p>
      </Section>

      <Section title="7. When a student leaves">
        <p>
          Portal access for the student and guardians is normally closed after leaving,
          while academic and financial records are archived for the retention periods in
          the Privacy Policy so transcripts and verification can still be provided.
          Guardians may request a copy of key records before access closes.
        </p>
      </Section>

      <Section title="8. Contact">
        <ContactBlock />
        <p>
          You may also raise a grievance through our{" "}
          <LegalLink href="/contact">Contact &amp; Grievances</LegalLink> page, and
          complain to any competent authority in Nepal if you believe your rights have
          not been respected.
        </p>
      </Section>
    </LegalPage>
  );
}
