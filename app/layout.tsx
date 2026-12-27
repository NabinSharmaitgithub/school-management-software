import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { LEGAL_LINKS } from "@/lib/legal";
import { SITE_URL } from "@/lib/seo";
import { StorageNotice } from "@/components/storage-notice";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Academix Portal",
  description: "School Management System",
  // Public Google Search Console ownership token (safe in code).
  icons: { icon: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
  verification: { google: "XBv0qIzHvI-_Fabf0WRKZW9-O3jHOuBw5eNsQfGYJvA" },
};

/**
 * No-flash theme bootstrap: runs before first paint, applies the stored
 * preference ("light" | "dark" | "system", default system) as a class on
 * <html>. ThemeToggle (components/ui) keeps it in sync afterwards.
 */
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("academix-theme")||"system";var dark=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",dark);document.documentElement.style.colorScheme=dark?"dark":"light";}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Noto+Sans+Devanagari:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-background text-on-surface">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[110] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-primary-foreground"
        >
          Skip to main content
        </a>
        {children}
        {/* Public pages only — hidden behind the dashboard shell (globals.css)
            and when printing. School name/address come from Settings and are
            shown inside the app, never hard-coded here. */}
        <footer className="no-print mt-auto border-t border-border bg-surface">
          <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-6 sm:px-6 md:flex-row lg:px-8">
            <p className="text-sm text-muted">Academix · School Management</p>
            <nav aria-label="Legal" className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted">
              {LEGAL_LINKS.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className="py-1 transition-colors hover:text-primary"
                >
                  {l.label}
                </Link>
              ))}
            </nav>
          </div>
        </footer>
        {/* Transparency notice only: essential sign-in storage + device
            preferences, no tracking (see /cookie-policy). Adding
            non-essential cookies/analytics requires real consent UI first. */}
        <StorageNotice />
      </body>
    </html>
  );
}
