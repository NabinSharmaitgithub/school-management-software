"use client";

/**
 * Scroll-reveal for every dashboard tab, applied once from the shell so
 * pages don't each wire their own observer.
 *
 * Progressive enhancement: content is visible by default; this component
 * only adds the `.reveal` (pre-animation) class from JS when
 * IntersectionObserver exists and the user hasn't asked for reduced
 * motion. If anything fails, content simply stays visible. Transform +
 * opacity only, each element animates once, print CSS forces visibility.
 */
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { isRevealCandidate, staggerDelay } from "@/lib/reveal";

export function ScrollReveal() {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const main = document.getElementById("main-content");
    if (!main) return;

    let counter = 0;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.06, rootMargin: "0px 0px -32px 0px" }
    );

    const scan = () => {
      // Page root's direct sections/cards + anything opting in explicitly.
      const targets = main.querySelectorAll<HTMLElement>(
        ".page-enter > div > *, .page-enter > section, .page-enter > div > div > section, [data-reveal]"
      );
      targets.forEach((el) => {
        if (el.dataset.revealBound === "1") return;
        if (!isRevealCandidate(el)) return;
        // Skip tiny/inline bits (badges, spacers) — animate real blocks.
        if (el.offsetHeight > 0 && el.offsetHeight < 24) return;
        el.dataset.revealBound = "1";
        el.style.setProperty("--reveal-delay", `${staggerDelay(counter++)}ms`);
        el.classList.add("reveal");
        io.observe(el);
      });
    };

    scan();
    // Async data swaps skeletons for real cards — pick those up too.
    let queued = false;
    const mo = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        scan();
      });
    });
    mo.observe(main, { childList: true, subtree: true });

    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, [pathname]);

  return null;
}
