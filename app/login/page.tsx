"use client";

/**
 * Sign-in only. Accounts are provisioned by the school administrator —
 * there is deliberately no self-registration and no Google sign-up here:
 * after Firebase authenticates, the account must already have a users/{email}
 * profile with a recognised role, otherwise it is signed straight back out.
 * (That is why the mockup's "Continue with Google" button is omitted: there
 * is no existing Google flow to reuse, and adding one would need the same
 * provisioned-only check wired and tested first.)
 *
 * Split-screen aurora / liquid-glass layout from the approved mockup; the
 * brand panel is CSS-only (no imagery asset, no fabricated testimonial).
 */
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  browserLocalPersistence,
  browserSessionPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  ArrowRight,
  BarChart3,
  Eye,
  EyeOff,
  GraduationCap,
  Landmark,
  LoaderCircle,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Users,
} from "lucide-react";
import { auth } from "@/lib/firebase";
import { SESSION_ROLES, sessionDecision } from "@/lib/auth-session";
import { getUserByEmail } from "@/lib/data";
import { Alert, FormField, Input, ThemeToggle } from "@/components/ui";

const ROLES: readonly string[] = SESSION_ROLES;

function mapAuthError(code?: string): string {
  if (code === "auth/invalid-credential" || code === "auth/user-not-found" || code === "auth/wrong-password")
    return "Invalid email or password.";
  if (code === "auth/invalid-email") return "Please enter a valid email address.";
  if (code === "auth/user-disabled") return "Invalid email or password."; // same as bad credentials: no account-existence leak
  if (code === "auth/too-many-requests") return "Too many failed attempts. Please try again later.";
  if (code === "auth/network-request-failed") return "Network error. Check your connection and try again.";
  return "Sign-in failed. Please try again.";
}

const FEATURES = [
  {
    icon: Users,
    title: "Students, Teachers & Staff",
    sub: "One secure record for everyone",
  },
  {
    icon: BarChart3,
    title: "Fees, Attendance & Exams",
    sub: "Invoices, receipts and report cards in one place",
  },
  {
    icon: Landmark,
    title: "IEMIS-Format Reports",
    sub: "Prepared for manual entry into the CEHRD IEMIS portal",
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  // Session restore: Firebase persists sign-in locally, so on every
  // visit first check for an existing session instead of always
  // showing the login form. "checking" shows a loading state (no
  // login flash); a provisioned user goes straight to the dashboard.
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    if (!auth) {
      setCheckingSession(false);
      return;
    }
    const authInstance = auth;
    let cancelled = false;
    const unsub = onAuthStateChanged(authInstance, async (user) => {
      if (!user?.email) {
        if (!cancelled) setCheckingSession(false);
        return;
      }
      const profile = await getUserByEmail(user.email).catch(() => null);
      if (cancelled) return;
      const decision = sessionDecision({
        authResolved: true,
        hasUser: true,
        profileChecked: true,
        profileRole: profile?.role ?? null,
      });
      if (decision === "go-dashboard") {
        router.replace("/dashboard");
      } else {
        // Signed in but not provisioned: clear the session (same rule
        // as manual sign-in) and show the form with an explanation.
        await signOut(authInstance).catch(() => {});
        if (!cancelled) {
          setError(
            "This account has not been set up yet. Please contact your school administrator to activate your access."
          );
          setCheckingSession(false);
        }
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!auth) {
      setError("Authentication service unavailable. Please try again later.");
      return;
    }
    setLoading(true);
    try {
      const trimmed = email.trim();
      // Remember me (default): stay signed in across visits until
      // explicit sign-out. Unchecked: session ends with the tab/browser.
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      ).catch(() => {});
      await signInWithEmailAndPassword(auth, trimmed, password);
      // Provisioned accounts only: no profile / unknown role = no access,
      // and never auto-create one here.
      const profile = await getUserByEmail(trimmed).catch(() => null);
      if (!profile || !ROLES.includes(profile.role)) {
        await signOut(auth);
        setError(
          "This account has not been set up yet. Please contact your school administrator to activate your access."
        );
        return;
      }
      router.push("/dashboard");
    } catch (err: unknown) {
      setError(mapAuthError((err as { code?: string })?.code));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main id="main-content" className="grid min-h-dvh bg-[#FAF7F0] dark:bg-[#0F172A] lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel — aurora gradient, CSS only */}
      <section className="aurora-hero relative hidden overflow-hidden p-10 lg:flex lg:flex-col xl:p-12">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute -right-28 -top-28 h-96 w-96 rounded-full border border-white/15" />
          <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full border border-white/10" />
          <div className="absolute -bottom-40 -left-24 h-[28rem] w-[28rem] rounded-full bg-teal-300/15 blur-3xl" />
          <div className="absolute bottom-24 right-10 h-40 w-40 rounded-full bg-amber-200/15 blur-3xl" />
        </div>
        <div className="relative flex items-center gap-3">
          <span className="glass-on-dark grid h-12 w-12 place-items-center rounded-2xl">
            <GraduationCap className="h-7 w-7" aria-hidden="true" />
          </span>
          <span className="text-[22px] font-bold leading-tight tracking-tight">Academix</span>
        </div>

        <div className="relative my-auto max-w-lg py-12">
          <h2 className="text-[44px] font-bold leading-[1.12] tracking-tight">
            Run your{" "}
            <span className="underline decoration-teal-300 decoration-4 underline-offset-8">
              whole school
            </span>{" "}
            from one place
          </h2>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-teal-50/90">
            Admissions to results, fees to family communication — designed for
            Nepali schools.
          </p>
          <ul className="mt-9 space-y-5">
            {FEATURES.map(({ icon: Icon, title, sub }) => (
              <li
                key={title}
                className="flex items-center gap-3.5"
              >
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-teal-500/25" aria-hidden="true">
                  <Icon className="h-5 w-5" />
                </span>
                <span>
                  <span className="block text-[15px] font-semibold">{title}</span>
                  <span className="block text-sm text-teal-50/85">{sub}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative flex items-start gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3.5 text-sm leading-relaxed text-teal-50/95 backdrop-blur">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-white">Provisioned accounts only.</strong>{" "}
            Admins, teachers, students and parents sign in with the account their
            school created for them — there is no public sign-up.
          </span>
        </p>
      </section>

      {/* Sign-in panel */}
      <section className="relative flex flex-col px-4 py-5 sm:px-8 sm:py-6">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2.5 font-bold tracking-tight text-on-surface lg:invisible">
            <span className="btn-gradient grid h-10 w-10 place-items-center rounded-2xl">
              <GraduationCap className="h-6 w-6" aria-hidden="true" />
            </span>
            Academix
          </span>
          <ThemeToggle variant="pill" />
        </div>

        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-8">
          {/* Compact brand line for small screens (hero panel is desktop-only) */}
          <p className="mb-4 text-center text-sm font-medium text-on-surface-v2 lg:hidden">
            Run your whole school from one place
          </p>

          <div>
            {checkingSession ? (
              <div className="flex flex-col items-center gap-3 py-10 text-center" role="status" aria-label="Checking your session">
                <LoaderCircle className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
                <p className="text-sm text-muted">Checking your session…</p>
              </div>
            ) : (
              <>
            <h1 className="text-center text-[32px] font-bold tracking-tight text-on-surface">Welcome back</h1>
            <p className="mt-2 text-center text-sm leading-relaxed text-muted">
              Sign in to your Academix account
              <br />
              to continue.
            </p>

            <form onSubmit={handleSubmit} className="mt-7 space-y-4" noValidate={false}>
              {error && <Alert message={error} type="error" />}
              <FormField label="Email address" htmlFor="login-email" required>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted"
                    aria-hidden="true"
                  />
                  <Input
                    id="login-email"
                    type="email"
                    name="email"
                    autoComplete="email"
                    required
                    placeholder="you@school.edu.np"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="!rounded-[10px] !bg-surface-muted pl-10"
                  />
                </div>
              </FormField>
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="login-password" className="text-sm font-medium text-on-surface">
                    Password <span aria-hidden="true" className="text-rose-600">*</span>
                  </label>
                  <Link href="/forgot-password" className="py-1 text-sm font-medium text-primary hover:underline">
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <LockKeyhole
                    className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted"
                    aria-hidden="true"
                  />
                  <Input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    name="password"
                    autoComplete="current-password"
                    required
                    placeholder="••••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="!rounded-[10px] !bg-surface-muted pl-10 pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-on-surface"
                  >
                    {showPassword ? (
                      <EyeOff className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <Eye className="h-5 w-5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-on-surface">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-teal-700"
                  />
                  Remember me (not on shared devices)
                </label>
              </div>

              <button
                type="submit"
                disabled={loading}
                aria-busy={loading || undefined}
                className="btn-gradient flex min-h-12 w-full items-center justify-center gap-2 rounded-[10px] px-5 py-3 text-[15px] font-semibold disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Signing in…
                  </>
                ) : (
                  <>
                    Sign in
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>

            <p className="mt-6 rounded-[10px] border border-border bg-surface-muted px-4 py-3 text-center text-sm leading-relaxed text-muted">
              Don&rsquo;t have an account? Accounts are created by your school
              administrator — please contact the school office for access.
            </p>
              </>
            )}
          </div>

          <footer className="mt-8 text-center text-xs text-muted">
            <p>© {new Date().getFullYear()} Academix. All rights reserved.</p>
            <nav aria-label="Legal" className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1">
              <Link href="/terms-of-service" className="py-1 font-medium hover:text-primary hover:underline">Terms</Link>
              <span aria-hidden="true">·</span>
              <Link href="/privacy-policy" className="py-1 font-medium hover:text-primary hover:underline">Privacy</Link>
              <span aria-hidden="true">·</span>
              <Link href="/children-privacy" className="py-1 font-medium hover:text-primary hover:underline">Children&rsquo;s Privacy</Link>
              <span aria-hidden="true">·</span>
              <Link href="/cookie-policy" className="py-1 font-medium hover:text-primary hover:underline">Cookies</Link>
              <span aria-hidden="true">·</span>
              <Link href="/refund-policy" className="py-1 font-medium hover:text-primary hover:underline">Fees &amp; Refunds</Link>
              <span aria-hidden="true">·</span>
              <Link href="/accessibility" className="py-1 font-medium hover:text-primary hover:underline">Accessibility</Link>
              <span aria-hidden="true">·</span>
              <Link href="/data-deletion" className="py-1 font-medium hover:text-primary hover:underline">Data Deletion</Link>
            </nav>
          </footer>
        </div>
      </section>
    </main>
  );
}
