import type { Metadata } from "next";
import { LegalLink, LegalPage, Section, Ul } from "@/components/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Accessibility · Academix" };

export default function AccessibilityPage() {
  return (
    <LegalPage
      title="Accessibility Statement"
      current="/accessibility"
      intro={`${LEGAL.schoolName} wants every student, guardian and staff member to be able to use the Academix portal, including people who use assistive technology. This statement explains what we aim for, known limitations, and how to get help or report a barrier.`}
    >
      <Section title="1. Our aim">
        <p>
          We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.1 level AA
          for the Portal&rsquo;s main journeys: signing in, viewing attendance, marks,
          fees and notices, and the administration screens staff use daily. This is a
          target we work toward and test against; we do not claim the whole Portal is
          fully conformant today.
        </p>
      </Section>

      <Section title="2. What we have built in">
        <Ul
          items={[
            "Keyboard access with a visible focus indicator and a “skip to main content” link.",
            "Form labels associated with their inputs, error messages in text (not colour alone), and status shown with text as well as colour.",
            "Light and dark themes following your system preference, with a manual toggle.",
            "Touch targets of at least about 44px for key controls, including attendance marking.",
            "Responsive layouts: tables become cards on small screens, and navigation collapses on mobile.",
            "Text that can be enlarged in the browser without losing content or function in the main journeys.",
          ]}
        />
      </Section>

      <Section title="3. Known limitations">
        <Ul
          items={[
            "Some older administration screens and dense tables may still be difficult with a screen reader or at high zoom; we are improving these as screens are rebuilt.",
            "Printed documents (report cards, ID cards, certificates) are generated for paper/PDF and may not be fully tagged for screen readers. Ask the school office for the same information in an accessible format.",
            "Uploaded photos and scanned documents may not have text alternatives unless the uploader provides them.",
            "Charts summarise data visually; the underlying figures are available in the related tables or from the school office on request.",
          ]}
        />
      </Section>

      <Section title="4. Report a barrier or ask for another format">
        <p>
          If any part of the Portal is hard to use, or you need information in another
          format (for example large print, a plain-text summary, or help completing a
          task), contact us and tell us the page, what happened, and the assistive
          technology or browser you use if you know it:
        </p>
        <address className="rounded-md border border-border bg-surface px-4 py-3 not-italic leading-relaxed">
          {LEGAL.schoolName}
          <br />
          Accessibility contact: {LEGAL.accessibilityEmail}
          <br />
          Phone: {LEGAL.schoolPhone}
          <br />
          General contact: <LegalLink href="/contact">Contact &amp; Grievances</LegalLink>
        </address>
        <p>
          We will acknowledge your message, offer a practical workaround where we can,
          and add confirmed barriers to our fix list. Accessibility feedback will not
          affect a student&rsquo;s standing at the School.
        </p>
      </Section>

      <Section title="5. Review">
        <p>
          This statement is reviewed when major screens change. The date and version at
          the top show the current edition.
        </p>
      </Section>
    </LegalPage>
  );
}
