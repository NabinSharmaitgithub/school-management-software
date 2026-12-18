/**
 * Session-restore decision for the sign-in page.
 *
 * Firebase Auth persists the session locally by default, but the sign-in
 * page is the site root: without checking for an existing session on
 * load, every visit showed the login form even when the user was still
 * signed in. This helper decides what the page should do once auth
 * state has resolved.
 */
export const SESSION_ROLES = ["Admin", "Teacher", "Student", "Parent"] as const;

export type SessionDecision =
  | "checking" // auth state not resolved yet — show loading, not the form
  | "show-login" // definitely signed out
  | "go-dashboard" // signed in with a provisioned profile
  | "sign-out-unprovisioned"; // signed in but no valid profile — clear it

export function sessionDecision(input: {
  authResolved: boolean;
  hasUser: boolean;
  profileRole?: string | null;
  profileChecked?: boolean;
}): SessionDecision {
  if (!input.authResolved) return "checking";
  if (!input.hasUser) return "show-login";
  // Signed in: wait for the provisioned-profile check before deciding,
  // so a valid user never sees the login form flash.
  if (!input.profileChecked) return "checking";
  return input.profileRole && (SESSION_ROLES as readonly string[]).includes(input.profileRole)
    ? "go-dashboard"
    : "sign-out-unprovisioned";
}
