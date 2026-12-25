"use client";
import { Icon } from "@/components/ui/icon";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, signOut, updatePassword, reauthenticateWithCredential, EmailAuthProvider } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { getUserByEmail, getStudent } from "@/lib/data";
import type { UserRecord, Student } from "@/lib/data";
import { useTeacherScope } from "@/components/dashboard/teacher-scope";
import { Alert, Field, GlassButton, GlassCard, Input, Skeleton } from "@/components/ui";
import { NotificationPreferencesPanel } from "@/components/dashboard/notification-preferences";
import { PrivacyRequestPanel } from "@/components/dashboard/privacy-requests";
import { disablePushOnThisDevice } from "@/lib/notification-client";

export default function MyAccountPage() {
  const scope = useTeacherScope();
  const router = useRouter();
  const [user, setUser] = useState<UserRecord | null>(null);
  const [linked, setLinked] = useState<Student[]>([]);
  const [profileError, setProfileError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!scope.ready || !scope.email) { setLoading(false); return; }
    let cancelled = false;
    (async () => {
      try {
        const u = await getUserByEmail(scope.email!);
        if (cancelled) return;
        setUser(u);
        const ids = [...new Set([...(u?.student_ids ?? []), ...(u?.student_id ? [u.student_id] : [])])];
        if (ids.length > 0) {
          const sts = await Promise.all(ids.map((id) => getStudent(id)));
          if (!cancelled) setLinked(sts.filter(Boolean) as Student[]);
        }
        if (!cancelled) setProfileError("");
      } catch (e) {
        if (!cancelled) setProfileError((e as Error).message || "Could not load your profile.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [scope.ready, scope.email, reloadKey]);

  async function onChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    if (!current || !next || !confirm) {
      setError("All three password fields are required.");
      return;
    }
    if (next !== confirm) {
      setError("New password and confirmation do not match.");
      return;
    }
    if (next.length < 10) {
      setError("Password must be at least 10 characters long.");
      return;
    }
    const cu = auth!.currentUser;
    if (!cu) { setError("You are signed out. Please log in again."); return; }
    setSaving(true);
    try {
      // Firebase requires a recent login for password changes — reauthenticate first.
      await reauthenticateWithCredential(cu, EmailAuthProvider.credential(cu.email!, current));
      await updatePassword(cu, next);
      setMessage("Password updated.");
      setCurrent(""); setNext(""); setConfirm("");
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      if (code.includes("wrong-password")) setError("Current password is incorrect.");
      else if (code.includes("weak-password")) setError("Password must be at least 10 characters long.");
      else setError("Could not update the password. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function onSignOut() {
    await disablePushOnThisDevice().catch(() => {});
    await signOut(auth!);
    router.replace("/");
  }

  if (loading || !scope.ready) {
    return (
      <div className="space-y-3" role="status" aria-label="Loading account">
        <Skeleton className="h-16 w-full" />
        {profileError && (
        <div className="space-y-2">
          <Alert message={profileError} type="error" />
          <GlassButton variant="ghost" onClick={() => { setLoading(true); setReloadKey((k) => k + 1); }}>Retry</GlassButton>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-on-surface">My Account</h1>
          <p className="text-sm text-on-surface-v2">Your profile and sign-in settings</p>
        </div>
        {scope.isAdmin && (
          <Link href="/dashboard/settings" className="glass-btn-ghost inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium">
            <Icon name="settings" className="h-5 w-5" />
            Admin Settings
          </Link>
        )}
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <GlassCard className="p-4 space-y-4">
          <h2 className="font-semibold text-sm">Profile</h2>
          <Field label="Email">
            <Input value={user?.email ?? scope.email ?? ""} readOnly />
          </Field>
          <Field label="Role">
            <Input value={user?.role ?? ""} readOnly />
          </Field>
          <Field label={linked.length > 1 ? "Linked student records" : "Linked student record"}>
            {linked.length > 0 ? (
              <ul className="space-y-1">
                {linked.map((st) => (
                  <li key={st.id}>
                    <Link href={`/dashboard/students/${st.id}`} className="text-sm text-primary hover:underline">
                      {st.name}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">{user ? "None" : "—"}</p>
            )}
          </Field>
          <div>
            <GlassButton variant="ghost" onClick={onSignOut}>
              <Icon name="logout" className="h-5 w-5" />
              Sign out
            </GlassButton>
          </div>
        </GlassCard>

        <GlassCard className="p-4">
          <h2 className="font-semibold text-sm mb-4">Change password</h2>
          <form className="space-y-4" onSubmit={onChangePassword}>
            <Field label="Current password *">
              <Input
                type="password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                autoComplete="current-password"
                required
              />
            </Field>
            <Field label="New password *">
              <Input
                type="password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                autoComplete="new-password"
                minLength={10}
                required
              />
            </Field>
            <Field label="Confirm new password *">
              <Input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                minLength={10}
                required
              />
            </Field>
            {error && (
              <p className="text-xs text-rose bg-rose/10 border border-rose/20 rounded-lg px-3 py-2">{error}</p>
            )}
            {message && (
              <p className="text-xs text-success bg-success/10 border border-success/20 rounded-lg px-3 py-2">{message}</p>
            )}
            <div className="flex justify-end pt-1">
              <GlassButton type="submit" disabled={saving}>
                {saving ? "Updating…" : "Update password"}
              </GlassButton>
            </div>
          </form>
        </GlassCard>
      </div>

      <GlassCard className="p-4">
        <h2 className="font-semibold text-sm mb-1">Notifications</h2>
        <p className="text-sm text-on-surface-v2 mb-4">
          Choose how the school reaches you: push on this device, SMS, or in-app only.
        </p>
        <NotificationPreferencesPanel />
      </GlassCard>

      <GlassCard className="p-4">
        <h2 className="font-semibold text-sm mb-4">Privacy &amp; your data</h2>
        <PrivacyRequestPanel />
      </GlassCard>
    </div>
  );
}
