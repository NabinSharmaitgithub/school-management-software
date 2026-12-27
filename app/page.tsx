import type { Metadata } from "next";
import AcademixLanding from "@/components/landing/AcademixLanding";
import { SITE_URL } from "@/lib/seo";

const TITLE = "Academix — School Management Software for Nepali Schools";
const DESCRIPTION =
  "Academix is school management software built for Nepali schools: students, attendance, fees, examinations, report cards and IEMIS-format reports in one calm platform, with Nepali BS dates and role-based access for admins, teachers, students and guardians.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "school management software Nepal",
    "school management system Nepal",
    "IEMIS software Nepal",
    "student attendance software",
    "school fee management software",
    "examination and report card software",
    "Academix",
  ],
  alternates: { canonical: "/" },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "/",
    siteName: "Academix",
    locale: "en_NP",
    type: "website",
    images: [{ url: "/og-image.jpg", width: 1200, height: 630, alt: "Academix — your entire school, in one calm place" }],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og-image.jpg"] },
};

// Truthful structured data only: real features, provisioned accounts,
// IEMIS-format reporting (no automatic government submission claim),
// no ratings, reviews or prices. FAQ answers match the visible FAQ section.
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "Academix",
      url: SITE_URL,
      description: "School management software built for Nepali schools.",
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "Academix",
      publisher: { "@id": `${SITE_URL}/#organization` },
      inLanguage: "en",
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#software`,
      name: "Academix",
      url: SITE_URL,
      applicationCategory: "EducationalApplication",
      operatingSystem: "Web",
      description: DESCRIPTION,
      featureList: [
        "Student and guardian records",
        "Period-by-period attendance",
        "Fee structures, invoices and receipts",
        "Examinations, marks and report cards",
        "IEMIS-format reports for review and submission",
        "Timetable, library, transport and hostel management",
        "Communication and social media scheduling",
        "Nepali BS dates",
        "Role-based access for admins, teachers, students and guardians",
      ],
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "FAQPage",
      "@id": `${SITE_URL}/#faq`,
      mainEntity: [
        { "@type": "Question", name: "What is Academix?", acceptedAnswer: { "@type": "Answer", text: "Academix is school management software built for Nepali schools. Students, attendance, fees, examinations, reports, timetable, library, transport, hostel, communication and social media share one student record in a single web platform." } },
        { "@type": "Question", name: "Does Academix support IEMIS reporting in Nepal?", acceptedAnswer: { "@type": "Answer", text: "Yes. Academix prepares reports in IEMIS format, ready for the school to review and submit through the official channel. Submission itself stays with the school; Academix does not claim automatic government synchronisation." } },
        { "@type": "Question", name: "Who can use Academix?", acceptedAnswer: { "@type": "Answer", text: "School administrators, teachers, students and guardians. Accounts are provisioned by the school administrator and each role sees its own scoped view. There is no public registration." } },
        { "@type": "Question", name: "Does Academix handle attendance, fees and examinations?", acceptedAnswer: { "@type": "Answer", text: "Yes. Attendance is marked period by period, fees run from fee structures to invoices and receipts, and examinations cover marks entry, grading and report cards, all linked to the same student record." } },
        { "@type": "Question", name: "Does Academix show Nepali BS dates?", acceptedAnswer: { "@type": "Answer", text: "Yes, Academix is built for Nepali schools and includes Nepali BS dates alongside IEMIS-format reporting." } },
      ],
    },
  ],
};

/**
 * Public landing page. Authentication lives at /login and is untouched:
 * accounts remain school-provisioned, there is no public registration,
 * and the demonstrations on this page use fictional data only.
 */
export default function HomePage() {
  return (
    <>
      <link rel="preload" href="/fonts/orbit-newsreader.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      <link rel="preload" href="/fonts/orbit-inter.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
      <AcademixLanding />
    </>
  );
}
