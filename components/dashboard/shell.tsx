"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { onAuthStateChanged, signOut } from "firebase/auth";
import {
  ChevronDown,
  ChevronRight,
  GraduationCap,
  Headset,
  Landmark,
  LogOut,
  Menu,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { auth } from "@/lib/firebase";
import {
  isKnownRole,
  isRestrictedFor,
  navGroupsFor,
  navItemsFor,
  type NavItem,
  type NavRole,
} from "@/components/dashboard/nav";
import { acceptTerms, getLegalSettings, getSchoolSettings, getUserByEmail } from "@/lib/data";
import { NotificationBell } from "@/components/dashboard/notification-bell";
import { ScrollReveal } from "@/components/dashboard/scroll-reveal";
import { disablePushOnThisDevice } from "@/lib/notification-client";
import { Avatar, Button, Modal, Skeleton, ThemeToggle } from "@/components/ui";
import { cn } from "@/lib/cn";
import { LEGAL, LEGAL_LINKS, legalPlaceholderFields, mergeLegalSettings } from "@/lib/legal";

const COLLAPSE_KEY = "academix-sidebar-collapsed";
const GROUPS_KEY = "academix-sidebar-groups";

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  // Fail closed: role starts unknown and stays unknown (no nav, no pages)
  // until a provisioned profile with a recognised role is read.
  const [role, setRole] = useState<NavRole>(null);
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [schoolName, setSchoolName] = useState("Academix");
  const [schoolAddress, setSchoolAddress] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [legalPlaceholders, setLegalPlaceholders] = useState(0);
  const [termsAccepted, setTermsAccepted] = useState(true);
  const [termsSaving, setTermsSaving] = useState(false);
  const [termsError, setTermsError] = useState("");

  useEffect(() => {
    setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "true");
    try { setCollapsedGroups(JSON.parse(localStorage.getItem(GROUPS_KEY) ?? "{}")); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!auth) {
      setReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (user) => {
      if (!user) {
        router.replace("/");
        return;
      }
      setEmail(user.email ?? null);
      if (!user.email) {
        setRole(null);
        setReady(true);
        return;
      }
      getUserByEmail(user.email)
        .then((u) => {
          setRole(isKnownRole(u?.role) ? u.role : null);
          setTermsAccepted(!isKnownRole(u?.role) || u?.terms_version === LEGAL.version);
          setStudentIds(
            [...(u?.student_ids ?? []), ...(u?.student_id ? [u.student_id] : [])].filter(
              (v, i, a) => a.indexOf(v) === i
            )
          );
        })
        .catch(() => setRole(null))
        .finally(() => setReady(true));
      getSchoolSettings()
        .then((s) => {
          if (s.school_name?.trim()) setSchoolName(s.school_name.trim());
          if (s.school_address?.trim()) setSchoolAddress(s.school_address.trim());
        })
        .catch(() => {});
      getLegalSettings()
        .then((stored) => setLegalPlaceholders(legalPlaceholderFields(mergeLegalSettings(stored)).length))
        .catch(() => {});
    });
    return () => unsub();
  }, [router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMobileOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  useEffect(() => {
    if (ready && isKnownRole(role) && isRestrictedFor(role, pathname)) {
      router.replace("/dashboard");
    }
  }, [ready, role, pathname, router]);

  const groups = useMemo(() => navGroupsFor(role), [role]);
  const items = useMemo(() => navItemsFor(role), [role]);
  const displayName = email ? email.split("@")[0].replace(/[._-]+/g, " ") : "Account";

  async function logout() {
    // Remove this device's push token so the next user of a shared
    // device does not receive this account's notifications.
    await disablePushOnThisDevice().catch(() => {});
    if (auth) await signOut(auth);
    router.replace("/");
  }

  if (!ready) {
    return (
      <div className="app-shell aurora-surface flex min-h-dvh" role="status" aria-label="Loading">
        <div className="glass-card no-print m-4 mr-0 hidden w-64 shrink-0 space-y-3 p-4 md:block">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
        <div className="flex-1 space-y-4 p-4 md:p-6">
          <Skeleton className="h-11 w-64" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-36 w-full" />
            ))}
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  const sidebar = (mobile: boolean) => (
    <div className="flex h-full flex-col">
      <div
        className={cn(
          "flex items-center gap-3 px-4 pb-4 pt-5",
          collapsed && !mobile && "justify-center px-2"
        )}
      >
        <span className="btn-gradient grid h-10 w-10 shrink-0 place-items-center rounded-[10px]">
          <GraduationCap className="h-6 w-6" aria-hidden="true" />
        </span>
        {(!collapsed || mobile) && (
          <span className="min-w-0 flex-1 truncate text-[17px] font-bold tracking-tight text-on-surface">Academix</span>
        )}
        {!mobile && (
          <button
            type="button"
            onClick={() => {
              const value = !collapsed;
              setCollapsed(value);
              localStorage.setItem(COLLAPSE_KEY, String(value));
            }}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-muted hover:text-on-surface"
          >
            <ChevronRight className={cn("h-4 w-4 transition-transform", !collapsed && "rotate-180")} aria-hidden="true" />
          </button>
        )}
        {mobile && (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="ml-auto grid h-11 w-11 place-items-center rounded-full text-on-surface-v2 hover:bg-surface-muted"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {(!collapsed || mobile) && (
        <div className="mx-3 mb-3 flex items-center gap-2.5 border-y border-border px-1 py-3">
          <Landmark className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold leading-snug text-on-surface" title={schoolName}>
              {schoolName}
            </span>
            <span className="block truncate text-xs text-muted">
              {schoolAddress || "School workspace"}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        </div>
      )}

      <nav
        aria-label="Dashboard"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4"
      >
        {groups.map(({ group, items: groupItems }) => {
          const groupCollapsed = !mobile && collapsed ? false : collapsedGroups[group];
          return (
            <div key={group} className="mb-1">
              {collapsed && !mobile ? (
                <div className="mx-2 my-2 border-t border-border" aria-hidden="true" />
              ) : (
                <button
                  type="button"
                  aria-expanded={!groupCollapsed}
                  onClick={() =>
                    setCollapsedGroups((s) => {
                      const next = { ...s, [group]: !s[group] };
                      try { localStorage.setItem(GROUPS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
                      return next;
                    })
                  }
                  className="flex min-h-8 w-full items-center justify-between rounded-lg px-2.5 pt-2 text-xs font-medium text-muted hover:text-on-surface"
                >
                  {group}
                  <ChevronDown
                    className={cn("h-3.5 w-3.5 transition-transform", groupCollapsed && "-rotate-90")}
                    aria-hidden="true"
                  />
                </button>
              )}
              {!groupCollapsed &&
                groupItems.map((item) => {
                  const active =
                    pathname === item.href ||
                    (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      title={collapsed && !mobile ? item.label : undefined}
                      aria-label={collapsed && !mobile ? item.label : undefined}
                      className={cn(
                        "flex min-h-10 items-center gap-3 rounded-[10px] px-3 py-[9px] text-[14.5px] transition-colors",
                        collapsed && !mobile && "justify-center px-0",
                        active
                          ? "btn-gradient font-semibold"
                          : "text-on-surface-v2 hover:bg-surface-muted hover:text-on-surface"
                      )}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                      {(!collapsed || mobile) && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
            </div>
          );
        })}
      </nav>

      <div className="space-y-2 p-3 pt-1">
        {(!collapsed || mobile) && (
          <Link
            href="/dashboard/help"
            className="flex items-center gap-3 rounded-xl bg-teal-50 px-3.5 py-3 transition-colors hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-950"
          >
            <Headset className="h-6 w-6 shrink-0 text-teal-800 dark:text-teal-300" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-teal-900 dark:text-teal-100">Need help?</span>
              <span className="block text-xs text-teal-800/80 dark:text-teal-200/80">Visit Help Center</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-teal-800 dark:text-teal-300" aria-hidden="true" />
          </Link>
        )}
        <div
          className={cn(
            "flex items-center gap-3 rounded-xl px-2 py-1.5",
            collapsed && !mobile && "flex-col justify-center px-0"
          )}
        >
          <Avatar name={displayName} className="h-10 w-10" />
          {(!collapsed || mobile) && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold capitalize text-on-surface">
                {displayName}
              </span>
              <span className="block truncate text-xs text-muted">{role === "Admin" ? "Administrator" : role ?? "No role"}</span>
            </span>
          )}
          <button
            type="button"
            onClick={logout}
            aria-label="Sign out"
            title="Sign out"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-on-surface-v2 transition-colors hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950 dark:hover:text-rose-200"
          >
            <LogOut className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="app-shell aurora-surface flex min-h-dvh">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "no-print sticky top-0 hidden h-dvh shrink-0 transition-[width] md:block",
          collapsed ? "w-[88px]" : "w-[264px]"
        )}
      >
        <div className="h-full overflow-hidden border-r border-border bg-surface">
          {sidebar(false)}
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-[80] md:hidden">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside role="dialog" aria-modal="true" aria-label="Navigation menu" className="absolute inset-y-0 left-0 w-[84vw] max-w-xs overflow-hidden bg-surface shadow-lg">
            {sidebar(true)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="no-print sticky top-0 z-40 flex min-h-16 items-center gap-2 border-b border-border bg-surface/95 px-3 py-2 backdrop-blur sm:gap-3 sm:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-on-surface-v2 hover:bg-surface-muted md:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <QuickSearch items={items} />
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <ThemeToggle />
            <NotificationBell canBroadcast={role === "Admin"} studentIds={studentIds} />
            <Link
              href="/dashboard/my-account"
              className="flex min-h-11 items-center gap-2.5 rounded-xl px-1.5 py-1 transition-colors hover:bg-surface-muted"
              aria-label="My account"
            >
              <Avatar name={displayName} className="h-10 w-10" />
              <span className="hidden min-w-0 text-left lg:block">
                <span className="block max-w-36 truncate text-sm font-semibold capitalize leading-tight text-on-surface">{displayName}</span>
                <span className="block text-xs leading-tight text-muted">{role ?? "No role"}</span>
              </span>
              <ChevronDown className="hidden h-4 w-4 shrink-0 text-muted lg:block" aria-hidden="true" />
            </Link>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1440px] flex-1 p-4 outline-none sm:p-6 sm:pt-5"
        >
          {role === "Admin" && legalPlaceholders > 0 && (
            <div className="no-print mb-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" role="note">
              <strong>Legal pages need your details.</strong> {legalPlaceholders} field
              {legalPlaceholders === 1 ? "" : "s"} still show bracketed placeholders.{" "}
              <Link href="/dashboard/admin-settings?tab=Legal" className="font-semibold underline">
                Fill them in Admin Settings &rarr; Legal
              </Link>{" "}
              and have the pages reviewed by a lawyer in Nepal before relying on them.
            </div>
          )}
          {isKnownRole(role) && isRestrictedFor(role, pathname) ? (
            <div className="glass-card mx-auto mt-10 max-w-md p-8 text-center" role="status">
              <p className="text-sm text-muted">This page is not available for your role. Redirecting…</p>
            </div>
          ) : isKnownRole(role) ? (
            <div key={pathname} className="page-enter">
              {children}
            </div>
          ) : (
            <div className="glass-card mx-auto mt-10 max-w-md p-8 text-center">
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                <ShieldAlert className="h-7 w-7" aria-hidden="true" />
              </span>
              <h1 className="mt-4 text-xl font-bold text-on-surface">Account not provisioned</h1>
              <p className="mt-2 text-sm text-muted">
                {email ? `${email} is` : "This account is"} signed in, but no role has been
                assigned yet. Please contact your school administrator to activate your
                account.
              </p>
              <Button variant="ghost" onClick={logout} className="mt-6">
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </Button>
            </div>
          )}
          <ScrollReveal />
        </main>
        <footer className="no-print px-4 py-4 sm:px-6">
          <nav
            aria-label="Legal"
            className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted"
          >
            {LEGAL_LINKS.map((l) => (
              <Link key={l.href} href={l.href} className="py-1 transition-colors hover:text-primary">
                {l.label}
              </Link>
            ))}
          </nav>
        </footer>
      </div>
      <Modal open={!termsAccepted} onClose={() => {}} title="Terms of Service">
        <div className="space-y-4 text-sm text-on-surface-v2">
          <p>
            Please read and accept the current{" "}
            <Link href="/terms-of-service" className="font-semibold text-primary underline">
              Terms of Service
            </Link>{" "}
            (version {LEGAL.version}) and{" "}
            <Link href="/privacy-policy" className="font-semibold text-primary underline">
              Privacy Policy
            </Link>{" "}
            to continue using the Portal. Your acceptance and its time are recorded
            on your account.
          </p>
          {termsError && <p role="alert" className="text-danger">{termsError}</p>}
          <div className="flex flex-wrap gap-3">
            <Button
              loading={termsSaving}
              onClick={async () => {
                setTermsSaving(true); setTermsError("");
                try { await acceptTerms(LEGAL.version); setTermsAccepted(true); }
                catch (e) { setTermsError((e as Error).message || "Could not record acceptance."); }
                finally { setTermsSaving(false); }
              }}
            >
              I accept
            </Button>
            <Button variant="ghost" onClick={logout}>Sign out instead</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function QuickSearch({ items }: { items: NavItem[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const matches = q.trim()
    ? items.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase()))
    : [];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDoc);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDoc);
    };
  }, []);

  function go(href: string) {
    router.push(href);
    setQ("");
    setOpen(false);
    inputRef.current?.blur();
  }

  return (
    <div ref={boxRef} className="relative min-w-0 flex-1 max-w-xl">
      <Search
        className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        value={q}
        role="combobox"
        aria-expanded={open && Boolean(q)}
        aria-controls="quick-search-results"
        aria-label="Search dashboard pages"
        onChange={(e) => {
          setQ(e.target.value);
          setHighlight(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlight((h) => Math.min(h + 1, matches.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, 0));
          } else if (e.key === "Enter" && matches[highlight]) {
            go(matches[highlight].href);
          } else if (e.key === "Escape") {
            setQ("");
            setOpen(false);
          }
        }}
        placeholder="Search…"
        className="min-h-11 w-full rounded-[10px] border border-border bg-surface-muted py-2.5 pl-10 pr-14 text-sm text-on-surface placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/40"
      />
      <kbd
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded border border-border bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted"
      >
        ⌘K
      </kbd>
      {open && q.trim() && (
        <div
          id="quick-search-results"
          role="listbox"
          aria-label="Matching pages"
          className="glass-card absolute inset-x-0 top-full z-50 mt-2 max-h-72 overflow-y-auto p-1.5 shadow-lg"
        >
          {matches.length === 0 ? (
            <p className="px-3 py-2.5 text-sm text-muted">No matching pages</p>
          ) : (
            matches.map((m, i) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.href}
                  type="button"
                  role="option"
                  aria-selected={i === highlight}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => go(m.href)}
                  className={cn(
                    "flex min-h-11 w-full items-center gap-3 rounded-full px-3.5 py-2 text-left text-sm text-on-surface",
                    i === highlight && "bg-primary-light/70 dark:bg-primary-light"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="flex-1 truncate">{m.label}</span>
                  <span className="text-xs text-muted">{m.group}</span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
