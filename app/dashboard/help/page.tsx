"use client";

/** Real guidance for the signed-in role; links only to pages that exist. */
import Link from "next/link";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { Card, PageHeader, Skeleton } from "@/components/ui";
import { LEGAL_LINKS } from "@/lib/legal";

type Section = { title: string; roles: string[]; items: { text: string; href?: string; link?: string }[] };

const SECTIONS: Section[] = [
  {
    title: "Getting started",
    roles: ["Admin", "Teacher", "Student", "Parent"],
    items: [
      { text: "Your dashboard shows today's attendance, timetable and balances for your role.", href: "/dashboard", link: "Open dashboard" },
      { text: "Change your password and notification choices in My Account.", href: "/dashboard/my-account", link: "My Account" },
      { text: "Accounts are created by the school administrator — there is no public sign-up. If your role or linked student looks wrong, contact the school office." },
    ],
  },
  {
    title: "Teachers: attendance and marks",
    roles: ["Admin", "Teacher"],
    items: [
      { text: "Mark class attendance for today (Nepal date). Every student must be marked present, late or absent before saving — unmarked students are never silently counted present.", href: "/dashboard/attendance", link: "Attendance" },
      { text: "Enter marks in bulk per class/subject/term, or add/edit single marks. Switching subject clears the grid and reloads that subject's marks.", href: "/dashboard/marks", link: "Marks" },
      { text: "Report cards use the pass mark from Settings and rank only students who have marks.", href: "/dashboard/report-cards", link: "Report Cards" },
      { text: "Guardian contacts come from student records.", href: "/dashboard/guardians", link: "Guardians" },
    ],
  },
  {
    title: "Families: fees",
    roles: ["Student", "Parent"],
    items: [
      { text: "My Fees lists invoices for every child linked to your login, with payable, paid and balance. A void invoice owes nothing.", href: "/dashboard/my-fees", link: "My Fees" },
      { text: "To pay, contact the school office and quote the invoice number. Payments recorded by the office reduce the invoice balance." },
    ],
  },
  {
    title: "Admin: setup order",
    roles: ["Admin"],
    items: [
      { text: "1. Settings is the single source of truth for school name, address, logo, timezone (Asia/Kathmandu), currency (NPR रु), pass mark, bank name and ID-card validity.", href: "/dashboard/settings", link: "Settings" },
      { text: "2. Create classes and subjects in Academics, then assign class/subject teachers.", href: "/dashboard/academics", link: "Academics" },
      { text: "3. Add students and staff; link parent/student logins to children in Settings → Portal access (multiple children supported).", href: "/dashboard/students", link: "Students" },
      { text: "4. Set fee structures and late-fee rules, then generate invoices in Finance. Assigned transport fees are added to invoices automatically.", href: "/dashboard/finance", link: "Finance" },
      { text: "5. Mark staff attendance from the Staff page so My Attendance has records.", href: "/dashboard/staff", link: "Staff" },
      { text: "Documents (certificates, TC, admit cards, ID cards) print only with the required student/exam details; a TC archives the student when issued.", href: "/dashboard/documents", link: "Documents" },
    ],
  },
  {
    title: "Admin: configuration that needs credentials",
    roles: ["Admin"],
    items: [
      { text: "Firebase, notifications (push/SMS), social posting and IEMIS submission each need their own credentials/configuration. Until those are set, the related screens say so honestly instead of pretending to send or submit. See the setup guides in the project repository: FIREBASE_SETUP.md, DEPLOY.md, NOTIFICATIONS.md, IEMIS.md and SOCIAL.md." },
      { text: "Backups: Admin Settings can export school data as JSON. That is a data export, not a full Firestore backup — use the Firebase Console for managed Firestore export/import and restore.", href: "/dashboard/admin-settings", link: "Admin Settings" },
      { text: "Legal pages contain bracketed placeholders until the school fills in lib/legal.ts and gets Nepal legal review. Never invent school details there." },
    ],
  },
];

export default function HelpPage() {
  const scope = useTeacherScope();
  if (!scope.ready) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading help">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  const role = scope.role ?? "";
  const sections = SECTIONS.filter((s) => s.roles.includes(role));
  return (
    <div className="space-y-5">
      <PageHeader title="Help" description="How to use this portal, for your role." />
      {sections.map((s) => (
        <Card key={s.title} className="space-y-3 p-5">
          <h2 className="text-base font-bold tracking-tight text-on-surface">{s.title}</h2>
          <ul className="list-disc space-y-2 pl-5 text-sm text-on-surface-v2">
            {s.items.map((item, i) => (
              <li key={i}>
                {item.text}{" "}
                {item.href && item.link && (
                  <Link href={item.href} className="font-medium text-primary hover:underline">
                    {item.link}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Card>
      ))}
      <Card className="space-y-3 p-5">
        <h2 className="text-base font-bold tracking-tight text-on-surface">Legal</h2>
        <nav aria-label="Legal pages" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {LEGAL_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="py-1 text-primary hover:underline">
              {l.label}
            </Link>
          ))}
        </nav>
      </Card>
    </div>
  );
}
