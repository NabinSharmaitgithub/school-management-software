import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main-content" tabIndex={-1} className="aurora-surface grid min-h-dvh place-items-center p-6">
      <div className="glass-card max-w-md p-8 text-center">
        <p className="text-sm font-semibold uppercase tracking-wider text-muted">404</p>
        <h1 className="mt-2 text-2xl font-bold text-on-surface">Page not found</h1>
        <p className="mt-2 text-sm text-muted">
          This page does not exist, or the link is out of date.
        </p>
        <Link
          href="/dashboard"
          className="btn-gradient mt-6 inline-flex min-h-11 items-center rounded-full px-5 py-2.5 text-sm font-semibold"
        >
          Back to dashboard
        </Link>
      </div>
    </main>
  );
}
