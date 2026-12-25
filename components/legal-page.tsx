"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { GraduationCap } from "lucide-react";
import {
  LEGAL_LINKS, legalPlaceholderFields, mergeLegalSettings, type LegalSettings,
} from "@/lib/legal";
import { getLegalSettings } from "@/lib/data";
import { ThemeToggle } from "@/components/ui";

let legalCache: Promise<LegalSettings> | null = null;

/** Drop the cached legal details (after an admin saves new ones). */
export function invalidateLegalCache() {
  legalCache = null;
}

/**
 * Legal details from settings/legal merged over the bracketed
 * fallbacks. Starts with the fallbacks, then swaps in the school's
 * filled-in values once fetched (public read, works signed-out).
 */
export function useLegal(): LegalSettings {
  const [legal, setLegal] = useState<LegalSettings>(() => mergeLegalSettings(null));
  useEffect(() => {
    legalCache ??= getLegalSettings()
      .then(mergeLegalSettings)
      .catch(() => mergeLegalSettings(null));
    let live = true;
    void legalCache.then((v) => { if (live) setLegal(v); });
    return () => { live = false; };
  }, []);
  return legal;
}

/** Shared shell for public legal pages: token colours only (light + dark). */
export function LegalPage({
  title,
  intro,
  current,
  children,
}: {
  title: string;
  intro: string;
  current: string;
  children: ReactNode;
}) {
  const legal = useLegal();
  const placeholdersPresent = legalPlaceholderFields(legal).length > 0;
  return (
    <div className="min-h-screen bg-background text-on-surface">
      <header className="no-print border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 font-bold text-on-surface">
            <span className="grid h-10 w-10 place-items-center rounded-md bg-primary text-primary-foreground">
              <GraduationCap className="h-6 w-6" aria-hidden="true" />
            </span>
            Academix
            <span className="hidden text-sm font-normal text-muted sm:inline">
              School Management
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="rounded-md px-3 py-2 text-sm font-medium text-primary hover:underline"
            >
              Sign in
            </Link>
            <ThemeToggle />
          </div>
        </div>
        <nav aria-label="Legal pages" className="mx-auto max-w-5xl px-4 pb-3 sm:px-6">
          <ul className="flex flex-nowrap gap-x-1 overflow-x-auto pb-1 text-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {LEGAL_LINKS.map((l) => (
              <li key={l.href}>
                <Link
                  href={l.href}
                  aria-current={l.href === current ? "page" : undefined}
                  className={
                    l.href === current
                      ? "whitespace-nowrap rounded-full bg-primary px-3 py-1.5 font-medium text-primary-foreground"
                      : "whitespace-nowrap rounded-full px-3 py-1.5 text-muted transition-colors hover:bg-surface-muted hover:text-on-surface"
                  }
                >
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main id="main-content" className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
        <h1 className="text-3xl font-bold tracking-tight text-on-surface">{title}</h1>
        <p className="mt-3 text-sm text-muted">
          Last updated: {legal.lastUpdated} · Version {legal.version} · Applies to the
          Academix portal operated by {legal.schoolName}.
        </p>
        <p className="mt-6 leading-relaxed text-on-surface-v2">{intro}</p>

        <div
          role="note"
          className="mt-8 rounded-md border border-border bg-surface px-4 py-3 text-sm leading-relaxed text-muted"
        >
          <strong className="text-on-surface">Please note:</strong> this page is a
          template provided with the software.
          {placeholdersPresent && (
            <>
              {" "}Bracketed items such as {legal.schoolName} must be replaced with the
              school&rsquo;s real details (Admin Settings &rarr; Legal), and the page
            </>
          )}
          {!placeholdersPresent && <> The page</>} should be reviewed by a qualified
          lawyer in Nepal before the school relies on it. It is intended to reduce
          risk and explain our practices; it is not legal advice and does not by
          itself guarantee legal compliance.
        </div>

        <div className="mt-10 space-y-10">{children}</div>
      </main>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-semibold text-on-surface">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed text-on-surface-v2">{children}</div>
    </section>
  );
}

export function Ul({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-2 pl-6">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

export function LegalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-medium text-primary hover:underline">
      {children}
    </Link>
  );
}

export function ContactBlock() {
  const legal = useLegal();
  return (
    <address className="rounded-md border border-border bg-surface px-4 py-3 not-italic leading-relaxed">
      {legal.schoolName}
      <br />
      {legal.schoolAddress}
      <br />
      Privacy / grievance contact: {legal.dataContact}
      <br />
      Email:{" "}
      {legal.privacyEmail.includes("@") && !legal.privacyEmail.startsWith("[") ? (
        <a href={`mailto:${legal.privacyEmail}`} className="text-primary hover:underline">{legal.privacyEmail}</a>
      ) : legal.privacyEmail}
      <br />
      Phone:{" "}
      {!legal.schoolPhone.startsWith("[") ? (
        <a href={`tel:${legal.schoolPhone.replace(/[^+\d]/g, "")}`} className="text-primary hover:underline">{legal.schoolPhone}</a>
      ) : legal.schoolPhone}
    </address>
  );
}
