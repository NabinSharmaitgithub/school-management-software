/** Pure helpers for scroll-reveal animations (see ScrollReveal). */

/** Stagger delay for the nth revealed element, capped so long pages stay snappy. */
export function staggerDelay(index: number): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  return Math.min(index, 6) * 60;
}

/**
 * Whether an element should get a reveal animation. Skips print documents,
 * dialogs/modals, skeletons and anything explicitly opted out — animating
 * those would hurt print output or hide loading/accessibility states.
 */
export function isRevealCandidate(el: {
  className?: string;
  closest?: (selector: string) => unknown;
}): boolean {
  const cls = typeof el.className === "string" ? el.className : "";
  if (/\b(print-doc|no-print|animate-pulse)\b/.test(cls)) return false;
  if (el.closest?.(".print-doc, [role='dialog'], [data-no-reveal]")) return false;
  return true;
}
