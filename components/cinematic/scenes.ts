/**
 * Academix cinematic landing — data-driven scene timeline.
 *
 * Every scene is independently replaceable: drop an optimized clip into
 * public/cinematic/ using the `video` base name below (plus `-mobile.mp4`
 * and `-poster.webp` siblings), flip `videoAvailable` to true, and the
 * scroll engine picks it up with no other code change. Scenes whose clip
 * has not been generated yet render their code layer only (dashboard demo
 * or gradient), which is the spec's intended design for 08–15 anyway:
 * generated footage is the visual foundation, real code is the interface.
 */

export type FeatureKey =
  | "overview"
  | "students"
  | "attendance"
  | "fees"
  | "exams"
  | "reports"
  | "unified";

export type SceneType = "video" | "screen-transition" | "dashboard" | "feature" | "cta";

export interface CinematicScene {
  id: string;
  type: SceneType;
  /** Overlay headline shown during the scene (website text, never in video). */
  headline: string;
  /** Supporting line for the static / reduced-motion narrative. */
  body: string;
  /** Base name under /cinematic/ (no extension), if the scene has footage. */
  video?: string;
  /** True when the optimized clip exists in public/cinematic/. */
  videoAvailable: boolean;
  /** Dashboard demo shown inside the computer for this scene. */
  feature?: FeatureKey;
  /** Scroll distance in px allocated to the scene (spec Part 5). */
  scrollDistance: number;
}

export const SCENES: readonly CinematicScene[] = [
  {
    id: "school-exterior",
    type: "video",
    headline: "Every great school begins with a vision.",
    body: "Academix is the technology behind a modern school — admissions, attendance, fees, examinations and reports, kept together in one place.",
    video: "01-school-exterior",
    videoAvailable: true,
    scrollDistance: 900,
  },
  {
    id: "school-entrance",
    type: "video",
    headline: "Now, step inside.",
    body: "Scroll and the camera walks with you — through the entrance and into the life of the school.",
    video: "02-school-entry",
    videoAvailable: true,
    scrollDistance: 1100,
  },
  {
    id: "corridor",
    type: "video",
    headline: "Behind every successful school is a team keeping everything together.",
    body: "Teachers, administrators and guardians each see the part of the school they are responsible for, with role-based access throughout.",
    video: "03-corridor",
    videoAvailable: true,
    scrollDistance: 1300,
  },
  {
    id: "administration-office",
    type: "video",
    headline: "Admissions. Attendance. Fees. Examinations. One team manages it all.",
    body: "The administration office runs the whole school from one workstation — no scattered registers, no duplicate records.",
    video: "04-admin-office",
    videoAvailable: true,
    scrollDistance: 1100,
  },
  {
    id: "workstation",
    type: "video",
    headline: "One workstation. The whole school.",
    body: "Approach the desk and the Academix dashboard is already open, showing the day at a glance.",
    video: "05-workstation",
    videoAvailable: true,
    scrollDistance: 900,
  },
  {
    id: "monitor-rotation",
    type: "video",
    headline: "The dashboard, front and centre.",
    body: "The camera arcs around the desk until the screen faces you — students, attendance, fees and the day's schedule in one view.",
    video: "06-monitor-rotation",
    videoAvailable: true,
    scrollDistance: 1200,
  },
  {
    id: "enter-screen",
    type: "screen-transition",
    headline: "Welcome to Academix.",
    body: "Step through the screen. From here on, everything you see is the real interface, demonstrated with fictional data.",
    video: "07-enter-screen",
    videoAvailable: true,
    feature: "overview",
    scrollDistance: 900,
  },
  {
    id: "dashboard-overview",
    type: "dashboard",
    headline: "Your entire school. In one place.",
    body: "Student and teacher totals, today's attendance, fees collected, the week's fee chart and today's schedule — the morning briefing, without opening a register.",
    video: "08-digital-reveal",
    videoAvailable: true,
    feature: "overview",
    scrollDistance: 1100,
  },
  {
    id: "students",
    type: "feature",
    headline: "Every student has a story. Keep it organized.",
    body: "Admissions, guardians, documents and class history live on one student record, searchable in seconds.",
    video: "09-students-transition",
    videoAvailable: true,
    feature: "students",
    scrollDistance: 1000,
  },
  {
    id: "attendance",
    type: "feature",
    headline: "Attendance, simplified.",
    body: "Pick the class, mark present or absent, and the day's summary updates itself. Try the demo toggles — nothing here touches real records.",
    video: "10-attendance-transition",
    videoAvailable: true,
    feature: "attendance",
    scrollDistance: 1000,
  },
  {
    id: "fees",
    type: "feature",
    headline: "From invoices to receipts. Everything accounted for.",
    body: "Fee structures, invoices, payments and printable receipts stay reconciled, with paid and pending balances always visible.",
    video: "11-fees-transition",
    videoAvailable: true,
    feature: "fees",
    scrollDistance: 1000,
  },
  {
    id: "examinations",
    type: "feature",
    headline: "Make academic progress easier to see.",
    body: "Enter marks once and grades, report cards and print-ready previews follow automatically.",
    video: "12-exams-transition",
    videoAvailable: true,
    feature: "exams",
    scrollDistance: 1000,
  },
  {
    id: "reports",
    type: "feature",
    headline: "Better information. Better decisions.",
    body: "Reports for management, and IEMIS-format exports prepared from your own records for manual submission to CEHRD.",
    video: "13-reports-transition",
    videoAvailable: true,
    feature: "reports",
    scrollDistance: 1000,
  },
  {
    id: "unified-dashboard",
    type: "dashboard",
    headline: "One school. One platform. Academix.",
    body: "Students, attendance, fees, examinations, reports and communication — one sign-in, one consistent interface, light and dark.",
    video: "14-unified-platform",
    videoAvailable: true,
    feature: "unified",
    scrollDistance: 900,
  },
  {
    id: "final-cta",
    type: "cta",
    headline: "The future of your school starts here.",
    body: "Accounts are provisioned by your school administrator — there is no public registration. Sign in with the account your school issued you.",
    video: "15-final-background",
    videoAvailable: true,
    scrollDistance: 700,
  },
] as const;

export const TOTAL_SCROLL = SCENES.reduce((sum, s) => sum + s.scrollDistance, 0);

/** Fraction (0–1) of the journey at which a scene starts. */
export function sceneStartFraction(id: string): number {
  let acc = 0;
  for (const scene of SCENES) {
    if (scene.id === id) return acc / TOTAL_SCROLL;
    acc += scene.scrollDistance;
  }
  return 0;
}

export function videoSrc(scene: CinematicScene, mobile: boolean): string | null {
  if (!scene.video || !scene.videoAvailable) return null;
  return `/cinematic/${scene.video}${mobile ? "-mobile" : ""}.mp4`;
}

export function posterSrc(scene: CinematicScene): string | null {
  if (!scene.video || !scene.videoAvailable) return null;
  return `/cinematic/${scene.video}-poster.webp`;
}
