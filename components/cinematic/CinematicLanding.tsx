"use client";

/**
 * "Step Into Academix" — scroll-controlled cinematic landing.
 *
 * Two complete experiences from one content source (scenes.ts):
 *  - Cinematic: pinned stage, GSAP ScrollTrigger scrubs each clip's
 *    currentTime with scroll (reverse scroll reverses the journey),
 *    crossfades into the real-code dashboard demos inside the computer.
 *  - Static: server-rendered narrative with posters and the same demos.
 *    This is what no-JS visitors, search engines and
 *    prefers-reduced-motion visitors get, and what "Simplified view"
 *    switches to. Sign-in is reachable in both without the journey.
 *
 * No production data is read or written here; demos use fictional data.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, GraduationCap, Play, RotateCcw, SkipForward } from "lucide-react";
import { LEGAL_LINKS } from "@/lib/legal";
import { SCENES, TOTAL_SCROLL, posterSrc, sceneStartFraction, videoSrc, type FeatureKey } from "./scenes";
import DashboardDemo from "./DashboardDemo";
import "./cinematic.css";

function VideoLayer({
  scene,
  isMobile,
  videoRefs,
  first,
  eager,
}: {
  scene: (typeof SCENES)[number];
  isMobile: boolean;
  videoRefs: React.MutableRefObject<Map<string, HTMLVideoElement>>;
  first: boolean;
  /** First two clips fetch fully up front; the engine upgrades the rest
      to preload="auto" as their scene approaches, so seeks always land
      on buffered data. */
  eager: boolean;
}) {
  const src = videoSrc(scene, isMobile);
  if (!src) return null;
  return (
    <div className="acx-layer" style={{ opacity: first ? 1 : 0 }}>
      <video
        ref={(el) => {
          if (el) videoRefs.current.set(scene.id, el);
          else videoRefs.current.delete(scene.id);
        }}
        src={src}
        poster={posterSrc(scene) ?? undefined}
        muted
        playsInline
        preload={eager ? "auto" : "metadata"}
        aria-hidden="true"
        tabIndex={-1}
      />
    </div>
  );
}

function Wordmark({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`flex items-center gap-2.5 font-extrabold tracking-tight ${dark ? "text-slate-900" : "text-white"}`}>
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[rgb(var(--acx-teal))] text-[rgb(var(--acx-on-teal))]">
        <GraduationCap className="h-5 w-5" aria-hidden />
      </span>
      <span className="text-lg">Academix</span>
    </span>
  );
}

function FinalCta({ onReplay, onExplore }: { onReplay?: () => void; onExplore?: () => void }) {
  return (
    <div className="mx-auto max-w-2xl px-6 text-center">
      <h2 className="acx-headline text-4xl font-extrabold leading-tight text-white sm:text-5xl">
        The future of your school starts here.
      </h2>
      <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-white/80">
        Accounts are provisioned by your school administrator. There is no public registration.
        Sign in with the account your school issued you.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/login"
          className="acx-btn-primary rounded-full px-7 py-3 text-base font-bold"
        >
          Sign In
        </Link>
        {onExplore ? (
          <button
            type="button"
            onClick={onExplore}
            className="acx-btn-ghost acx-glass rounded-full px-6 py-3 text-base font-semibold text-white"
          >
            Explore the Platform
          </button>
        ) : (
          <a
            href="#features"
            className="acx-btn-ghost acx-glass rounded-full px-6 py-3 text-base font-semibold text-white"
          >
            Explore the Platform
          </a>
        )}
        {onReplay && (
          <button
            type="button"
            onClick={onReplay}
            className="acx-btn-ghost acx-glass flex items-center gap-2 rounded-full px-6 py-3 text-base font-semibold text-white"
          >
            <RotateCcw className="h-4 w-4" aria-hidden /> Replay the Journey
          </button>
        )}
      </div>
      <nav aria-label="Legal" className="mt-10 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-white/70">
        {LEGAL_LINKS.map((l) => (
          <Link key={l.href} href={l.href} className="py-1 underline-offset-4 hover:text-white hover:underline">
            {l.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** Complete static narrative: SSR, no-JS, reduced-motion, simplified view. */
function StaticLanding({ onCinematic }: { onCinematic?: () => void }) {
  const journey = SCENES.filter((s) => s.type === "video" || s.type === "screen-transition");
  const features = SCENES.filter((s) => s.feature && s.id !== "enter-screen");
  return (
    <div className="acx acx-static">
      <header className="acx-static-hero sticky top-0 z-40">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Wordmark />
          <nav aria-label="Landing" className="flex items-center gap-2 sm:gap-3">
            <a href="#features" className="acx-btn-ghost hidden rounded-full px-4 py-2 text-sm font-semibold text-white sm:block">
              Explore features
            </a>
            {onCinematic && (
              <button
                type="button"
                onClick={onCinematic}
                className="acx-btn-ghost acx-glass flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-white"
              >
                <Play className="h-4 w-4" aria-hidden /> Cinematic view
              </button>
            )}
            <Link href="/login" className="acx-btn-primary rounded-full px-5 py-2 text-sm font-bold">
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <main id="main-content">
        <section className="acx-static-hero relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={posterSrc(SCENES[0]) ?? undefined}
            alt="A modern school entrance in morning light"
            className="h-[62svh] w-full object-cover opacity-80"
          />
          <div className="acx-scrim" aria-hidden />
          <div className="absolute inset-x-0 bottom-0">
            <div className="mx-auto max-w-6xl px-4 pb-10 sm:px-6">
              <h1 className="acx-headline max-w-3xl text-4xl font-extrabold leading-tight text-white sm:text-6xl">
                Step Into Academix
              </h1>
              <p className="mt-3 max-w-2xl text-lg text-white/85">{SCENES[0].headline} {SCENES[0].body}</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href="/login" className="acx-btn-primary rounded-full px-6 py-3 font-bold">
                  Sign in
                </Link>
                <a href="#features" className="acx-btn-ghost acx-glass rounded-full px-6 py-3 font-semibold text-white">
                  Explore the Platform
                </a>
              </div>
            </div>
          </div>
        </section>

        {journey.slice(1).map((scene) => (
          <section key={scene.id} className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="grid items-center gap-6 md:grid-cols-2">
              {posterSrc(scene) && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={posterSrc(scene) ?? undefined}
                  alt=""
                  loading="lazy"
                  className="aspect-video w-full rounded-3xl object-cover shadow-lg"
                />
              )}
              <div>
                <h2 className="acx-headline text-3xl font-extrabold leading-tight sm:text-4xl">{scene.headline}</h2>
                <p className="mt-3 leading-relaxed text-slate-600">{scene.body}</p>
              </div>
            </div>
          </section>
        ))}

        <div id="features">
          {features.map((scene) => (
            <section key={scene.id} className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
              <h2 className="acx-headline max-w-3xl text-3xl font-extrabold leading-tight sm:text-4xl">
                {scene.headline}
              </h2>
              <p className="mb-6 mt-3 max-w-2xl leading-relaxed text-slate-600">{scene.body}</p>
              {scene.feature && <DashboardDemo feature={scene.feature} />}
            </section>
          ))}
        </div>

        <section className="acx-static-hero py-20">
          <FinalCta />
        </section>
      </main>
    </div>
  );
}

export default function CinematicLanding() {
  const [mode, setMode] = useState<"static" | "cinematic">("static");
  const [motionOk, setMotionOk] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [feature, setFeature] = useState<FeatureKey>("overview");

  const stageRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef(new Map<string, HTMLVideoElement>());
  const dashRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const triggerStartRef = useRef(0);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setIsMobile(window.matchMedia("(max-width: 767px)").matches);
    setMotionOk(!reduced);
    if (!reduced) setMode("cinematic");
  }, []);

  useEffect(() => {
    if (mode !== "cinematic" || !stageRef.current) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    (async () => {
      const [{ default: gsap }, { ScrollTrigger }] = await Promise.all([
        import("gsap"),
        import("gsap/ScrollTrigger"),
      ]);
      if (cancelled || !stageRef.current) return;
      gsap.registerPlugin(ScrollTrigger);
      // Mobile browser chrome showing/hiding must not re-pin mid-scroll.
      ScrollTrigger.config({ ignoreMobileResize: true });

      // --- Smooth playhead -------------------------------------------------
      // Scroll only writes each clip's *target* time. A single rAF loop
      // eases the displayed time toward the target and seeks with strict
      // discipline: never while a seek is in flight (that restarts the
      // decoder on Android and is the main source of scrub jank), never
      // for sub-frame deltas, and only for the active scene and its
      // neighbours (crossfades). Pending seeks coalesce naturally: when
      // a seek finishes, the loop seeks straight to the latest eased time.
      const CLIP_END = 7.96;
      const targets = new Map<string, number>();
      const displayed = new Map<string, number>();
      const starts: number[] = [];
      {
        let acc = 0;
        for (const scene of SCENES) {
          starts.push(acc / TOTAL_SCROLL);
          acc += scene.scrollDistance;
        }
      }
      let activeIndex = 0;

      const upgradePreload = (index: number) => {
        for (let i = Math.max(0, index - 1); i <= Math.min(SCENES.length - 1, index + 2); i++) {
          const video = videoRefs.current.get(SCENES[i].id);
          if (video && video.preload !== "auto") {
            video.preload = "auto";
            // load() resets playback, so only kick it when nothing usable
            // is buffered yet; otherwise the attribute change suffices.
            if (video.readyState < 2) video.load();
          }
        }
      };

      let raf = 0;
      let lastTs = performance.now();
      const tick = (ts: number) => {
        raf = requestAnimationFrame(tick);
        const dt = Math.min(0.05, (ts - lastTs) / 1000);
        lastTs = ts;
        const ease = 1 - Math.exp(-dt * 14); // ~70ms time constant
        for (let i = Math.max(0, activeIndex - 1); i <= Math.min(SCENES.length - 1, activeIndex + 1); i++) {
          const scene = SCENES[i];
          const video = videoRefs.current.get(scene.id);
          if (!video) continue;
          const target = targets.get(scene.id) ?? (i < activeIndex ? CLIP_END : 0);
          let disp = displayed.get(scene.id) ?? video.currentTime;
          disp += (target - disp) * ease;
          if (Math.abs(target - disp) < 0.004) disp = target;
          displayed.set(scene.id, disp);
          if (video.readyState < 1 || video.seeking) continue;
          const delta = disp - video.currentTime;
          if (Math.abs(delta) <= 0.021) continue; // under half a frame at 24fps
          const fastSeek = (video as HTMLVideoElement & { fastSeek?: (t: number) => void }).fastSeek;
          if (Math.abs(delta) > 0.4 && fastSeek) fastSeek.call(video, disp);
          else video.currentTime = disp;
        }
      };
      raf = requestAnimationFrame(tick);

      const ctx = gsap.context(() => {
        const tl = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: {
            trigger: stageRef.current,
            start: "top top",
            end: `+=${TOTAL_SCROLL}`,
            pin: true,
            // Smoothing lag: the playhead glides after the scroll instead
            // of tracking every touch tick raw.
            scrub: 0.8,
            anticipatePin: 1,
            onRefresh: (self) => {
              triggerStartRef.current = self.start;
            },
            onUpdate: (self) => {
              if (progressRef.current) {
                progressRef.current.style.transform = `scaleX(${self.progress})`;
              }
              let idx = 0;
              for (let i = 0; i < starts.length; i++) {
                if (self.progress >= starts[i]) idx = i;
              }
              if (idx !== activeIndex) {
                activeIndex = idx;
                setSceneIndex(idx);
                const feature = SCENES[idx].feature;
                if (feature) setFeature(feature);
                upgradePreload(idx);
              }
            },
          },
        });

        let cursor = 0;
        SCENES.forEach((scene, i) => {
          const dur = scene.scrollDistance / 100;
          const start = cursor;
          const video = videoRefs.current.get(scene.id);
          const layer = video?.parentElement;

          if (layer && video) {
            if (i === 0) gsap.set(layer, { opacity: 1 });
            else tl.fromTo(layer, { opacity: 0 }, { opacity: 1, duration: dur * 0.14 }, start);
            // Scroll writes the target time only; the rAF playhead loop
            // above turns targets into eased, coalesced seeks.
            const proxy = { t: 0 };
            tl.to(
              proxy,
              {
                t: CLIP_END,
                duration: dur,
                onUpdate: () => {
                  targets.set(scene.id, proxy.t);
                },
              },
              start,
            );
            if (i < SCENES.length - 1) {
              tl.to(layer, { opacity: 0, duration: dur * 0.14 }, start + dur * 0.92);
            }
          }

          if (scene.id === "enter-screen" && dashRef.current && backdropRef.current) {
            tl.fromTo(
              backdropRef.current,
              { opacity: 0 },
              { opacity: 1, duration: dur * 0.7 },
              start + dur * 0.2,
            );
            tl.fromTo(
              dashRef.current,
              { opacity: 0, scale: 0.9, y: 36 },
              { opacity: 1, scale: 1, y: 0, duration: dur * 0.55, ease: "power2.out" },
              start + dur * 0.45,
            );
          }

          if (scene.id === "final-cta") {
            if (dashRef.current) {
              tl.to(dashRef.current, { opacity: 0, scale: 0.96, y: -24, duration: dur * 0.55 }, start);
            }
            if (ctaRef.current) {
              tl.fromTo(
                ctaRef.current,
                { opacity: 0, y: 32 },
                { opacity: 1, y: 0, duration: dur * 0.6, ease: "power2.out" },
                start + dur * 0.35,
              );
            }
          }

          cursor += dur;
        });
      }, stageRef);

      upgradePreload(0);
      cleanup = () => {
        cancelAnimationFrame(raf);
        ctx.revert();
      };
    })();

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [mode, isMobile]);

  const scrollToScene = (id: string) => {
    const top = triggerStartRef.current + sceneStartFraction(id) * TOTAL_SCROLL;
    window.scrollTo({ top, behavior: "smooth" });
  };

  if (mode === "static") {
    return <StaticLanding onCinematic={motionOk ? () => setMode("cinematic") : undefined} />;
  }

  const scene = SCENES[sceneIndex];
  const insideComputer = sceneIndex >= 7 && scene.id !== "final-cta";

  return (
    <div className="acx">
      <div ref={stageRef} className="acx-stage">
        {/* Physical-journey footage (scenes 01–07) */}
        {SCENES.slice(0, 7).map((s, i) => (
          <VideoLayer key={s.id} scene={s} isMobile={isMobile} videoRefs={videoRefs} first={i === 0} eager={i < 2} />
        ))}

        {/* Digital backdrop behind the dashboard once inside the computer.
            Scene 08–15 transition clips layer over this, under the demos. */}
        <div
          ref={backdropRef}
          className="acx-layer"
          style={{
            opacity: 0,
            background:
              "radial-gradient(120% 90% at 50% 0%, rgb(var(--acx-blue) / 0.35), transparent 55%), linear-gradient(160deg, rgb(var(--acx-navy)), rgb(var(--acx-midnight)) 70%)",
          }}
          aria-hidden
        />
        {SCENES.slice(7).map((s) => (
          <VideoLayer key={s.id} scene={s} isMobile={isMobile} videoRefs={videoRefs} first={false} eager={false} />
        ))}
        <div className="acx-scrim" aria-hidden />

        {/* Real-code dashboard inside the computer */}
        <div
          ref={dashRef}
          className="acx-layer flex flex-col items-center justify-center px-3 pb-20 pt-20 sm:px-6"
          style={{ opacity: 0, pointerEvents: insideComputer ? "auto" : "none" }}
          aria-hidden={!insideComputer}
        >
          <div className="max-h-full w-full max-w-6xl overflow-y-auto rounded-[1.4rem]">
            <DashboardDemo feature={feature} />
          </div>
        </div>

        {/* Final CTA */}
        <div
          ref={ctaRef}
          className="acx-layer flex items-center justify-center"
          style={{ opacity: 0, pointerEvents: scene.id === "final-cta" ? "auto" : "none" }}
          aria-hidden={scene.id !== "final-cta"}
        >
          <FinalCta
            onReplay={() => scrollToScene("school-exterior")}
            onExplore={() => scrollToScene("dashboard-overview")}
          />
        </div>

        {/* Persistent navigation */}
        <header className="absolute inset-x-0 top-0 z-40">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <Wordmark />
            <nav aria-label="Landing" className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => scrollToScene("dashboard-overview")}
                className="acx-btn-ghost hidden rounded-full px-4 py-2 text-sm font-semibold text-white sm:block"
              >
                Explore features
              </button>
              <button
                type="button"
                onClick={() => setMode("static")}
                className="acx-btn-ghost acx-glass hidden rounded-full px-4 py-2 text-sm font-semibold text-white md:block"
              >
                Simplified view
              </button>
              <button
                type="button"
                onClick={() => scrollToScene("dashboard-overview")}
                className="acx-btn-ghost acx-glass flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-white"
              >
                <SkipForward className="h-4 w-4" aria-hidden /> Skip
              </button>
              <Link href="/login" className="acx-btn-primary rounded-full px-5 py-2 text-sm font-bold">
                Sign in
              </Link>
            </nav>
          </div>
          <div className="h-0.5 w-full bg-white/10" aria-hidden>
            <div ref={progressRef} className="acx-progress h-full w-full" style={{ transform: "scaleX(0)" }} />
          </div>
        </header>

        {/* Scene headline overlay */}
        {scene.id !== "final-cta" && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30">
            <div className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 sm:pb-12">
              {sceneIndex === 0 && (
                <h1 className="acx-headline mb-2 text-5xl font-extrabold text-white sm:text-7xl">
                  Step Into Academix
                </h1>
              )}
              <p
                key={scene.id}
                className={`acx-headline acx-panel-in font-bold text-white ${
                  insideComputer
                    ? "mx-auto max-w-3xl text-center text-xl sm:text-3xl"
                    : "max-w-3xl text-2xl sm:text-4xl"
                }`}
              >
                {scene.headline}
              </p>
              {sceneIndex === 0 && (
                <p className="acx-scroll-cue mt-5 flex items-center gap-2 text-sm font-semibold text-white/85">
                  <ChevronDown className="h-5 w-5" aria-hidden /> Scroll to walk into the school
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Indexable narrative for crawlers and assistive tech that do not
          run the pinned experience; visually hidden, fully semantic. */}
      <main id="main-content" className="sr-only">
        <h2>Academix school management platform</h2>
        {SCENES.map((s) => (
          <section key={s.id}>
            <h3>{s.headline}</h3>
            <p>{s.body}</p>
          </section>
        ))}
        <p>
          <Link href="/login">Sign in to Academix</Link>
        </p>
      </main>
    </div>
  );
}
