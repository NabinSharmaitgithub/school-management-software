"use client";

/**
 * Academix landing: Orbit Cards Hero (from Nabin's prompt.txt, adapted)
 * followed by non-video sections in the same cream Newsreader + Inter
 * style. No videos anywhere on this page, per Nabin's direction; the
 * cinematic journey code and assets stay in the repo, unrendered.
 * Demos use fictional data only; accounts are school-provisioned.
 */
import { useState } from "react";
import Link from "next/link";
import {
  Users, CalendarCheck, Wallet, BookOpenCheck, BarChart3, FileText,
  CalendarDays, Library, Bus, BedDouble, MessagesSquare, Share2,
  GraduationCap,
} from "lucide-react";
import { OrbitHero } from "@/components/ui/orbit-cards-hero";
import DashboardDemo from "@/components/cinematic/DashboardDemo";
import type { FeatureKey } from "@/components/cinematic/scenes";
import { LEGAL_LINKS } from "@/lib/legal";
import "@/components/cinematic/cinematic.css";
import "./landing.css";

const MODULES = [
  { icon: Users, name: "Students", body: "Admissions, guardians and every student record, organised in one place." },
  { icon: CalendarCheck, name: "Attendance", body: "Period-by-period attendance, marked in minutes, with reports that add up." },
  { icon: Wallet, name: "Fees", body: "Fee structures, invoices and receipts, from billing to payment history." },
  { icon: BookOpenCheck, name: "Exams", body: "Marks entry, grading and report cards without the spreadsheet chase." },
  { icon: BarChart3, name: "Reports", body: "The whole school at a glance, so decisions start from real numbers." },
  { icon: FileText, name: "IEMIS-format", body: "Reports prepared in IEMIS format, ready for you to review and submit." },
  { icon: CalendarDays, name: "Timetable", body: "Classes, subjects and teachers placed period by period." },
  { icon: Library, name: "Library", body: "Books issued, returned and tracked against each student." },
  { icon: Bus, name: "Transport", body: "Routes, buses and the students who ride them." },
  { icon: BedDouble, name: "Hostel", body: "Rooms, beds and occupancy for boarding students." },
  { icon: MessagesSquare, name: "Communication", body: "Notices and messages to guardians, staff and students." },
  { icon: Share2, name: "Social Media", body: "School posts for Facebook, Instagram and more, scheduled ahead." },
];

const DEMO_TABS: { key: FeatureKey; label: string }[] = [
  { key: "overview", label: "Dashboard" },
  { key: "students", label: "Students" },
  { key: "attendance", label: "Attendance" },
  { key: "fees", label: "Fees" },
  { key: "exams", label: "Exams" },
  { key: "reports", label: "Reports" },
];

const STEPS = [
  { n: "one", title: "Your school sets you up", body: "Accounts are provisioned by your school administrator. There is no public registration, so only your school community gets in." },
  { n: "two", title: "Sign in with your account", body: "Admins, teachers, students and guardians each see their own view, scoped to their role." },
  { n: "three", title: "Run the day in one place", body: "Attendance in the morning, fees at the desk, marks at term end. One record follows every student." },
];

export default function AcademixLanding() {
  const [feature, setFeature] = useState<FeatureKey>("overview");
  const scrollTo = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });

  return (
    <div className="al">
      <OrbitHero onJourney={() => scrollTo("modules")} onFeatures={() => scrollTo("features")} />

      <main id="main-content">
        <section id="modules" className="al-section">
          <div className="al-wrap">
            <h2 className="al-h2">Everything your school runs on, <em>orbiting one centre.</em></h2>
            <p className="al-lede">
              Twelve modules share one student record, so attendance, fees and results
              never disagree with each other.
            </p>
            <div className="al-grid">
              {MODULES.map((m) => (
                <article key={m.name} className="al-mod">
                  <span className="ic"><m.icon aria-hidden /></span>
                  <h3>{m.name}</h3>
                  <p>{m.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="features" className="al-section">
          <div className="al-wrap">
            <h2 className="al-h2">See the dashboard, <em>before you sign in.</em></h2>
            <p className="al-lede">
              A working demonstration with fictional data. Try the attendance toggles,
              the fee invoice and the editable marks.
            </p>
            <div className="al-tabs" role="tablist" aria-label="Dashboard demonstration">
              {DEMO_TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={feature === t.key}
                  className="al-tab"
                  onClick={() => setFeature(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="al-demo">
              <DashboardDemo feature={feature} />
            </div>
            <p className="al-note">Demonstration only. No real student records are shown or stored here.</p>
          </div>
        </section>

        <section id="how" className="al-section">
          <div className="al-wrap">
            <h2 className="al-h2">Calm to start, <em>calm every day.</em></h2>
            <div className="al-steps">
              {STEPS.map((s) => (
                <article key={s.n} className="al-step">
                  <p className="n">{s.n}</p>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>


        <section id="faq" className="al-section">
          <div className="al-wrap">
            <h2 className="al-h2">Questions schools <em>ask first.</em></h2>
            <div className="al-faq">
              <article>
                <h3>What is Academix?</h3>
                <p>Academix is school management software built for Nepali schools. Students, attendance, fees, examinations, reports, timetable, library, transport, hostel, communication and social media share one student record in a single web platform.</p>
              </article>
              <article>
                <h3>Does Academix support IEMIS reporting in Nepal?</h3>
                <p>Yes. Academix prepares reports in IEMIS format, ready for the school to review and submit through the official channel. Submission itself stays with the school; Academix does not claim automatic government synchronisation.</p>
              </article>
              <article>
                <h3>Who can use Academix?</h3>
                <p>School administrators, teachers, students and guardians. Accounts are provisioned by the school administrator and each role sees its own scoped view. There is no public registration.</p>
              </article>
              <article>
                <h3>Does Academix handle attendance, fees and examinations?</h3>
                <p>Yes. Attendance is marked period by period, fees run from fee structures to invoices and receipts, and examinations cover marks entry, grading and report cards, all linked to the same student record.</p>
              </article>
              <article>
                <h3>Does Academix show Nepali BS dates?</h3>
                <p>Yes, Academix is built for Nepali schools and includes Nepali BS dates alongside IEMIS-format reporting.</p>
              </article>
            </div>
          </div>
        </section>

        <section className="al-cta">
          <h2>The future of your school <em>starts here.</em></h2>
          <p>
            Accounts are provisioned by your school administrator. Sign in with the
            account your school issued you.
          </p>
          <div className="row">
            <Link href="/login" className="al-btn primary">Sign in</Link>
            <a href="#modules" className="al-btn ghost">Explore modules</a>
          </div>
          <nav className="al-legal" aria-label="Legal">
            {LEGAL_LINKS.map((l) => (
              <Link key={l.href} href={l.href}>{l.label}</Link>
            ))}
          </nav>
          <p className="al-foot">
            <GraduationCap aria-hidden style={{ display: "inline", width: 15, height: 15, verticalAlign: "-2px" }} />{" "}
            Academix, built for Nepali schools.
          </p>
        </section>
      </main>
    </div>
  );
}
