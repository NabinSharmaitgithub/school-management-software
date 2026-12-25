"use client";

import { ContactBlock, LegalPage, Section, Ul } from "@/components/legal-page";


const ROWS: [string, string, string, string][] = [
  [
    "Firebase Authentication sign-in state",
    "Browser storage (IndexedDB/local storage managed by Firebase)",
    "Keeps you signed in securely and refreshes your session. Essential — the Portal cannot work without it.",
    "Until you sign out or the session expires; with Remember me off, only for the browser session",
  ],
  [
    "academix-theme",
    "localStorage",
    "Remembers your light / dark / system theme choice.",
    "Until you clear site data",
  ],
  [
    "academix-sidebar-collapsed",
    "localStorage",
    "Remembers whether the dashboard sidebar is collapsed.",
    "Until you clear site data",
  ],
  [
    "academix-sidebar-groups",
    "localStorage",
    "Remembers which dashboard sidebar groups you expanded or collapsed.",
    "Until you clear site data",
  ],
  [
    "iemis-session-bs",
    "localStorage",
    "Remembers the academic session (Bikram Sambat year) selected in IEMIS screens.",
    "Until you clear site data",
  ],
  [
    "academix-storage-notice-dismissed",
    "localStorage",
    "Remembers that you dismissed the storage notice so it is not shown again.",
    "Until you clear site data",
  ],
  [
    "academix-push-token",
    "localStorage",
    "Remembers this device's push-notification token so it can be removed when you sign out or turn notifications off. Only set if you enable push notifications.",
    "Until you sign out, turn push off, or clear site data",
  ],
  [
    "academix-push-prompt-dismissed",
    "localStorage",
    "Remembers that you dismissed the 'enable notifications' prompt so we do not nag you.",
    "Until you clear site data",
  ],
  [
    "Firebase Cloud Messaging service worker",
    "Service worker + browser push subscription",
    "Only registered if you enable push notifications; lets the browser receive school alerts when the Portal is closed. The device token is stored in the Portal database against your account and deleted on sign-out.",
    "Until you turn push off or clear site data",
  ],
  [
    "school_mgmt_cookie_consent (legacy)",
    "localStorage",
    "Stored by an earlier version's notice banner. No longer set or read; you may delete it.",
    "Until you clear site data",
  ],
];

export default function CookiePolicyContent() {
  return (
    <LegalPage
      title="Cookie Policy"
      current="/cookie-policy"
      intro="This page explains the cookies and similar browser storage the Academix portal actually uses. We checked the code for this version: the Portal sets no advertising, analytics or cross-site tracking cookies, so there is no tracking consent to accept — the storage below is either essential for sign-in or a preference you control. A short dismissible notice points here for transparency."
    >
      <Section title="1. What we store on your device">
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-surface">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold text-on-surface">Name</th>
                <th scope="col" className="px-4 py-3 font-semibold text-on-surface">Type</th>
                <th scope="col" className="px-4 py-3 font-semibold text-on-surface">Purpose</th>
                <th scope="col" className="px-4 py-3 font-semibold text-on-surface">Duration</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map(([name, type, purpose, duration]) => (
                <tr key={name} className="border-t border-border align-top">
                  <td className="px-4 py-3 font-medium text-on-surface">{name}</td>
                  <td className="px-4 py-3">{type}</td>
                  <td className="px-4 py-3">{purpose}</td>
                  <td className="px-4 py-3">{duration}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          The Portal itself does not set a CSRF cookie; photo uploads are authorised with
          your Firebase sign-in token instead. If that changes, this page will be updated
          before the change ships.
        </p>
      </Section>

      <Section title="2. Third parties">
        <Ul
          items={[
            "Google Firebase provides sign-in and the database; its SDK stores the sign-in state described above and contacts Google servers. If you enable push notifications, Firebase Cloud Messaging (Google) also delivers those alerts to your device.",
            "Google Fonts serves the Portal's fonts, so your browser contacts Google when pages load.",
            "Cloudinary serves uploaded photos and the school logo where the School has enabled them.",
            "Vercel hosts the Portal and may keep standard server logs (such as IP address and request time) for security and operation.",
          ]}
        />
        <p>
          None of these is used by the School to advertise to students or to track them
          across other websites. Their own privacy policies apply to their processing.
        </p>
      </Section>

      <Section title="3. Controlling storage">
        <p>
          You can clear cookies and site data in your browser settings at any time;
          doing so signs you out and resets theme/sidebar preferences. Blocking essential
          sign-in storage will prevent you from using the Portal. On shared computers,
          always sign out when you finish.
        </p>
      </Section>

      <Section title="4. Changes and contact">
        <p>
          If we ever add non-essential cookies or analytics, we will update this page
          and, where required, ask for consent before they are set.
        </p>
        <ContactBlock />
      </Section>
    </LegalPage>
  );
}
