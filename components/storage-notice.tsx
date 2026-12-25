"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const KEY = "academix-storage-notice-dismissed";

/** Transparency notice (not a tracking-consent wall): the Portal uses only
 *  essential sign-in storage and device preferences — see /cookie-policy.
 *  Dismissible, remembered on this device, no dark pattern. */
export function StorageNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try { setShow(localStorage.getItem(KEY) !== "1"); } catch { setShow(false); }
  }, []);
  if (!show) return null;
  return (
    <div
      role="note"
      aria-label="Storage notice"
      className="no-print fixed inset-x-4 bottom-4 z-[95] mx-auto max-w-xl rounded-2xl border border-border bg-surface p-4 shadow-lg sm:inset-x-auto sm:right-6 sm:mx-0"
    >
      <p className="text-sm text-on-surface-v2">
        This portal stores only what it needs to work: sign-in state and small
        preferences (theme, layout) on your device. No advertising or analytics
        cookies.{" "}
        <Link href="/cookie-policy" className="font-semibold text-primary underline">
          Cookie Policy
        </Link>
      </p>
      <button
        type="button"
        onClick={() => { try { localStorage.setItem(KEY, "1"); } catch { /* ignore */ } setShow(false); }}
        className="mt-3 min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
      >
        Got it
      </button>
    </div>
  );
}
