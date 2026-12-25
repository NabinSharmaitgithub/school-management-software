"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // No PII: digest only, so Vercel logs can be matched to this report.
    console.error("portal_error", error.digest ?? "no-digest");
  }, [error]);
  return (
    <main id="main-content" tabIndex={-1} className="aurora-surface grid min-h-dvh place-items-center p-6">
      <div className="glass-card max-w-md p-8 text-center">
        <h1 className="text-2xl font-bold text-on-surface">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted">
          The page hit an unexpected error. Your data was not changed by this.
          {error.digest ? <> Reference: <span className="font-mono">{error.digest}</span>.</> : null}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={reset} className="btn-gradient inline-flex min-h-11 items-center rounded-full px-5 py-2.5 text-sm font-semibold">
            Try again
          </button>
          <Link href="/dashboard" className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-5 py-2.5 text-sm font-semibold text-on-surface-v2">
            Back to dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
