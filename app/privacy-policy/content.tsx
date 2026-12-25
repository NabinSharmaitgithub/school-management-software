"use client";

import { ContactBlock, LegalLink, LegalPage, Section, Ul, useLegal } from "@/components/legal-page";


export default function PrivacyPolicyContent() {
  const LEGAL = useLegal();
  return (
    <LegalPage
      title="Privacy Policy"
      current="/privacy-policy"
      intro={`This policy explains how ${LEGAL.schoolName} ("the School", "we") collects, uses, shares and protects personal information in the Academix school management portal ("the Portal"), which is used by administrators, teachers, students and parents/guardians. Because the Portal holds information about children, we treat it as sensitive and limit access by role.`}
    >
      <Section title="1. Who is responsible for your information">
        <p>
          The School decides why and how student, guardian and staff information is
          processed in the Portal and is responsible for that information. The software
          provider and the service providers listed in section 6 process information
          only to operate the Portal on the School&rsquo;s instructions. Questions about
          this policy can be sent to the contact in section 12.
        </p>
      </Section>

      <Section title="2. Information we collect">
        <Ul
          items={[
            "Student information: name, date of birth, gender where recorded, admission and roll numbers, class/section, address, photo where uploaded, attendance, marks, report cards, timetable, library, transport and hostel records, identity documents the School chooses to store (such as birth certificate, citizenship documents of the student and guardians, disability card and parent/guardian photos) with their document numbers, and documents such as admit cards and transfer certificates. For government census (IEMIS) reporting the Portal may also hold per-student fields such as ethnicity/caste category, disability status, scholarship status and mother tongue, and similar categories for staff; only aggregate counts are entered into IEMIS.",
            "Parent/guardian information: names and relationship to the student, and a shared guardian contact phone number, email address and address held on the student record, plus messages exchanged with the School through the Portal.",
            "Staff information: name, contact details, role, class/subject assignments, attendance and leave records, and payroll information such as basic salary and payslips.",
            "Account information: email address, role, and authentication data handled by Firebase Authentication. Passwords are managed by Firebase and are not stored by the Portal in plain text.",
            "Financial records: fee structures, invoices, discounts, late fees, payments recorded by the School, receipts and outstanding balances. The Portal records payments; it does not itself process card or wallet payments online (see the Fees & Refunds page).",
            "Technical information: sign-in and audit logs for administrative and financial actions, and the browser/device information needed to operate and secure the service. We do not use advertising trackers or third-party analytics in the Portal.",
            "Notification information: if you enable push notifications, a device token issued by Firebase Cloud Messaging that identifies your browser/device for message delivery (removed from the Portal when you sign out or turn push off on that device), together with the browser user-agent string recorded with the token; your notification preferences; and delivery records showing which alerts were sent to which account or phone number, when, and whether they succeeded. Guardian and staff phone numbers on file are used to send SMS alerts about absence, fees, results, school notices and leave decisions.",
          ]}
        />
        <p>
          Most information is provided by the School, by guardians during admission, or
          by staff in the course of teaching and administration, rather than collected
          directly from children online.
        </p>
      </Section>

      <Section title="3. Why we use it">
        <Ul
          items={[
            "To enrol students and run classes, attendance, examinations, marks and report cards.",
            "To manage fees, invoices, receipts, payroll, library, transport and hostel services.",
            "To communicate with guardians and staff about attendance, results, fees and school notices — in the Portal, by push notification to devices that have opted in, and by SMS to the guardian/staff phone number on file.",
            "To issue ID cards and official documents, and to keep the academic and financial records the School is required or reasonably expected to keep.",
            "To secure accounts, prevent misuse, keep audit trails, and fix problems.",
          ]}
        />
        <p>
          We rely on the School&rsquo;s educational and administrative functions, its
          contract/enrolment relationship with families and staff, legal obligations
          that apply to school records, and — where a feature is optional, such as a
          profile photo — consent, which can be withdrawn. We aim to handle personal
          information consistently with Nepal&rsquo;s privacy and information-technology
          laws, including the Individual Privacy Act, and with the heightened care
          expected for children&rsquo;s information. See also our{" "}
          <LegalLink href="/children-privacy">
            Children&rsquo;s Privacy &amp; Data Rights
          </LegalLink>{" "}
          page.
        </p>
        <p>
          Push notifications are sent only to a device after the person using it taps
          &ldquo;Enable notifications&rdquo; and grants the browser permission; SMS alerts
          are sent to the phone number the School holds for the guardian or staff member
          as part of running the school. You can turn push or SMS off at any time — for
          all alerts or per category — in My Account &rarr; Notifications, or ask the
          School office to opt your number out. Opting out of SMS does not stop in-Portal
          alerts, and the School may still contact you directly about urgent safety or
          fee matters.
        </p>
      </Section>

      <Section title="4. Children&rsquo;s information">
        <p>
          Student accounts are created by the School; there is no public self-registration
          for children. Guardians should review the Children&rsquo;s Privacy page, keep
          their contact details up to date, and contact the School to access, correct or
          object to the use of their child&rsquo;s information. We do not sell
          children&rsquo;s information, use it for advertising, or profile children for
          marketing.
        </p>
      </Section>

      <Section title="5. Who can see information inside the School">
        <p>
          Access is role-based: administrators manage the Portal; teachers see the
          classes and records they need for teaching; students and parents/guardians see
          only the records linked to them. Staff must only access information they need
          for their duties. Access rules are enforced in the database as well as in the
          interface, and administrative and financial actions are audit-logged.
        </p>
      </Section>

      <Section title="6. Service providers and sharing">
        <p>We do not sell or rent personal information. We share it only with:</p>
        <Ul
          items={[
            "Google Firebase (authentication, Firestore database hosting and Firebase Cloud Messaging) — account sign-in, Portal records, and delivery of push notifications to devices that opted in.",
            `An SMS provider chosen by the School — ${LEGAL.smsProvider} — which receives the recipient phone number and message text solely to deliver school alerts by SMS.`,
            "Cloudinary — storage of uploaded profile photos, identity documents, social-media images/videos and the school logo, where the School enables uploads. Identity documents are stored as authenticated assets and are only delivered through signed links to authorised staff.",
            "Vercel — hosting and delivery of the Portal web application.",
            "Google Fonts — font files loaded by your browser, which involves your browser contacting Google servers.",
            "CEHRD IEMIS (Government of Nepal) — aggregate school census counts (enrolment, attendance, staffing, infrastructure, and equity categories such as caste/ethnicity, disability and scholarship status) are prepared in the Portal and entered by School administrators into the official IEMIS portal or shared with the local level as required by law. The Portal never stores the School's IEMIS portal password.",
            "Social media platforms (Meta/Facebook/Instagram, TikTok, YouTube, X, LinkedIn, and WhatsApp where staff manually share a notice) — only where the School connects its official accounts and publishes announcements. Photos or videos showing identifiable students are published only where guardian consent is on file; see the Children's Privacy page.",
            "Authorities or advisers where disclosure is required by law, a court order, or to protect safety — limited to what is required.",
          ]}
        />
        <p>
          These providers may process data on servers outside Nepal. The School should
          keep its provider contracts and settings under review and tell families if its
          providers change in a way that materially affects this policy.
        </p>
      </Section>

      <Section title="7. How long we keep information">
        <p>
          We keep records only as long as needed for education, finance, safety and
          legal/accounting purposes. Academic and financial records for former students
          may be archived rather than deleted so the School can answer later verification
          requests. The School&rsquo;s retention periods are: {LEGAL.retentionSchedule}.
          When information is no longer needed, it should be deleted or anonymised.
        </p>
      </Section>

      <Section title="8. Security">
        <p>
          Measures in the Portal include provisioned accounts only (no public sign-up),
          role-based database rules that deny access by default, authenticated and
          restricted photo uploads, encryption in transit provided by our hosting and
          database providers, and audit logs. No system is perfectly secure: guardians
          and staff must keep passwords private, use unique passwords, and tell the
          School immediately if they suspect unauthorised access.
        </p>
      </Section>

      <Section title="9. Your rights">
        <p>
          Subject to applicable law and to the School&rsquo;s record-keeping duties, you
          may ask to access, correct, export, restrict or delete personal information,
          object to certain uses, and withdraw consent where processing is based on
          consent. Signed-in users can file a request in My Account → Privacy & your data, or use the{" "}
          <LegalLink href="/data-deletion">Data Deletion & Rights Requests</LegalLink> page. How requests, identity checks, response times and what
          happens if we cannot comply are explained on the{" "}
          <LegalLink href="/children-privacy">Data Rights</LegalLink> page. You may also
          complain to the School using the contact below, and to any competent authority
          in Nepal.
        </p>
      </Section>

      <Section title="10. Cookies and local storage">
        <p>
          The Portal uses only essential sign-in storage and small preference settings
          stored on your device (theme and sidebar layout). It does not use advertising
          or analytics cookies. Details are in our{" "}
          <LegalLink href="/cookie-policy">Cookie Policy</LegalLink>.
        </p>
      </Section>

      <Section title="11. Changes to this policy">
        <p>
          We may update this policy when the Portal, our providers or the law changes.
          The version and date at the top will change, and material changes should be
          announced through the Portal or by the School office before they take effect.
        </p>
      </Section>

      <Section title="12. Contact">
        <ContactBlock />
      </Section>
    </LegalPage>
  );
}
