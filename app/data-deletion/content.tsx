"use client";

import Link from "next/link";
import { ContactBlock, LegalLink, LegalPage, Section, Ul, useLegal } from "@/components/legal-page";

export default function DataDeletionContent() {
  const LEGAL = useLegal();
  return (
    <LegalPage
      title="Data Deletion & Rights Requests"
      current="/data-deletion"
      intro="How students, guardians and staff can ask to access, correct, export or delete personal information held in the Portal — and what the School checks before acting."
    >
      <Section title="1. How to make a request">
        <Ul
          items={[
            "Signed in? Use My Account → Privacy & your data to file a request (access, correction, deletion, export or other). It is recorded and reviewed by a school administrator; filing a request never deletes anything by itself.",
            "No account, or the account belongs to your child? Contact the School using the details below, or visit the school office.",
            "Say who you are, your relationship to the student (for guardian requests), the student's name, class and admission number, and exactly what you want accessed, corrected, exported or deleted.",
          ]}
        />
        <p>
          <Link href="/dashboard/my-account" className="font-semibold text-primary underline">
            Go to My Account to file a request
          </Link>
        </p>
      </Section>
      <Section title="2. Identity checks">
        <p>
          Before disclosing or deleting records, the School verifies identity and, for
          children&rsquo;s records, guardianship. This protects children from records
          being released to the wrong person. Never send your password — School staff
          will never ask for it.
        </p>
      </Section>
      <Section title="3. What deletion means — and its limits">
        <Ul
          items={[
            "Account and contact details, photos and optional documents can usually be deleted on request.",
            "Academic, attendance, examination and fee records may need to be kept for the periods the School is required or reasonably expected to keep them (retention: " + LEGAL.retentionSchedule + "). Where deletion is not possible yet, the School should explain why and when the record will be deleted or anonymised.",
            "Deleting a Portal account does not delete the underlying school record, and deleting a school record does not automatically delete backups immediately; backups are overwritten on their normal cycle.",
            "Withdrawal of photo/social-media consent stops future publication; it cannot recall copies already shared outside the Portal.",
          ]}
        />
      </Section>
      <Section title="4. Response time">
        <p>
          The School aims to respond within {LEGAL.rightsResponseTime}, or explain why
          more time is needed. If you are not satisfied, you may ask school leadership
          to review the decision and retain any right to complain to a competent
          authority in Nepal. See also{" "}
          <LegalLink href="/children-privacy">Children&rsquo;s Privacy &amp; Data Rights</LegalLink>{" "}
          and the <LegalLink href="/privacy-policy">Privacy Policy</LegalLink>.
        </p>
      </Section>
      <Section title="5. Contact">
        <ContactBlock />
      </Section>
    </LegalPage>
  );
}
