"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { getUserByEmail, listSubjects, teacherRoles } from "@/lib/data";
import type { TeacherRoles, UserRole } from "@/lib/data";

export type TeacherScope = TeacherRoles & {
  email: string | null;
  uid: string | null;
  role: UserRole | null;
  isAdmin: boolean;
  ready: boolean;
  /** Role lookup failed (vs. genuinely unprovisioned): UI must show an
   *  error/retry state, not "admins only" or perpetual loading. */
  error: string;
};

const EMPTY: TeacherRoles = { classIds: [], subjectByClass: {} };

/** Auth state: `ready` is false until Firebase reports the first auth
 *  state, so callers never flash a false "signed out" / empty scope. */
export function useAuthState(): {
  email: string | null;
  uid: string | null;
  ready: boolean;
} {
  const [state, setState] = useState<{
    email: string | null;
    uid: string | null;
    ready: boolean;
  }>({ email: null, uid: null, ready: false });
  useEffect(() => {
    if (!auth) {
      setState({ email: null, uid: null, ready: true });
      return;
    }
    const unsub = onAuthStateChanged(auth, (u) =>
      setState({ email: u?.email ?? null, uid: u?.uid ?? null, ready: true })
    );
    return () => unsub();
  }, []);
  return state;
}

/** Signed-in user's email; null before auth is known AND when signed out.
 *  Prefer useAuthState when the distinction matters. */
export function useAuthEmail(): string | null {
  return useAuthState().email;
}

/**
 * Resolved access for the signed-in user.
 * - Users with role "Admin" (stored in users/{email}): isAdmin = true, unrestricted.
 * - Everyone else: classIds (classes they manage as class teacher) and
 *   subjectByClass (subject teaching scope). Wait for `ready` before rendering.
 */
export function useTeacherScope(): TeacherScope {
  const { email, uid, ready: authReady } = useAuthState();
  const [scope, setScope] = useState<TeacherScope>({
    ...EMPTY,
    email: null,
    uid: null,
    role: null,
    isAdmin: false,
    ready: false,
    error: "",
  });

  useEffect(() => {
    if (!authReady) return; // never report ready before auth is known
    if (email === null) {
      setScope({ ...EMPTY, email: null, uid: null, role: null, isAdmin: false, ready: true, error: "" });
      return;
    }
    let cancelled = false;
    // Resolve role from the provisioned users record (uid-keyed preferred).
    getUserByEmail(email)
      .then((u) => {
        if (cancelled) return;
        const role = (u?.role as UserRole) ?? null;
        if (role === "Admin") {
          setScope((s) => ({ ...s, email, uid, role, isAdmin: true, ready: true, error: "", ...EMPTY }));
          return;
        }
        return listSubjects().then(async (subs) => ({ ...(await teacherRoles(email, subs)), __role: role }));
      })
      .then((roles) => {
        // Only reached for non-admin users: apply class/subject scope.
        if (roles && !cancelled) {
          const { __role, ...rest } = roles as typeof roles & { __role?: UserRole | null };
          setScope((s) => ({ ...rest, email, uid, role: __role ?? null, isAdmin: false, ready: true, error: "" }));
        }
      })
      .catch((e) => {
        if (!cancelled)
          setScope({
            ...EMPTY,
            email,
            uid,
            role: null,
            isAdmin: false,
            ready: true,
            error: (e as Error).message || "Could not load your account role.",
          });
      });
    return () => {
      cancelled = true;
    };
  }, [email, uid, authReady]);

  return scope;
}