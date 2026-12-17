import type { Metadata } from "next";
import { ContactBlock, LegalLink, LegalPage, Section, Ul } from "@/components/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Fees & Refunds · Academix" };

export default function RefundPolicyPage() {
  return (
    <LegalPage
      title="Fees & Refunds"
      current="/refund-policy"
      intro={`How fee payments, overpayments, duplicate recordings and withdrawals are handled for ${LEGAL.schoolName}. The Portal records payments — it does not itself process card or wallet payments online.`}
    >
      <Section title="1. How payments work">
        <p>
          Fees are payable through the channels the School announces (for example the
          school office, bank deposit, or a wallet/bank method the School has separately
          arranged). School staff record each payment against the student&rsquo;s invoice
          in the Portal, which issues a receipt number. Please keep your own payment
          proof (bank/wallet confirmation or office receipt) until the payment appears
          correctly in the Portal, and report any mismatch promptly.
        </p>
        <p>
          Because the Portal does not take online payments, there is no online checkout,
          card refund, or payment-gateway chargeback process in the software. If the
          School later enables a payment gateway, this page and the{" "}
          <LegalLink href="/terms-of-service">Terms of Service</LegalLink> will be updated
          with that gateway&rsquo;s refund terms before it is used.
        </p>
      </Section>

      <Section title="2. Overpayments and credits">
        <p>
          If more is paid than an invoice requires, the excess is normally held as a
          credit toward the student&rsquo;s future invoices. A guardian may instead ask
          the School office to refund an overpayment; refunds require verification of
          the payer and approval by the School administration.
        </p>
      </Section>

      <Section title="3. Duplicate or wrongly recorded payments">
        <p>
          The Portal guards against duplicate invoice generation and records each payment
          against a specific invoice. If a payment is recorded twice or against the wrong
          student/invoice, tell the School office with the receipt number and payment
          proof. Verified errors will be corrected in the records, and any money owed
          back will be refunded or credited, as agreed with the payer.
        </p>
      </Section>

      <Section title="4. Withdrawal and prepaid fees">
        <p>
          If a student withdraws, treatment of prepaid fees (including any pro-rating,
          notice period, or non-refundable admission/examination/transport charges) is
          governed by the School&rsquo;s published fee and withdrawal policy and the
          enrolment agreement, not by the software. Ask the School office for that policy
          in writing when you enrol and when you give notice of withdrawal.
        </p>
      </Section>

      <Section title="5. How to request a refund">
        <Ul
          items={[
            "Submit a written request to the School office (or the contact below) with the student's name, admission number, invoice/receipt number, amount, and reason.",
            "Attach payment proof. Refunds are normally made to the original payer by a traceable method, not in cash to a third party.",
            `The School will review and process approved refunds within: ${LEGAL.refundTimeline}.`,
            "If a request is refused, the School should give the reason and explain how to raise a grievance.",
          ]}
        />
      </Section>

      <Section title="6. Contact">
        <ContactBlock />
      </Section>
    </LegalPage>
  );
}
