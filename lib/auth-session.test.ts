import { describe, expect, it } from "vitest";
import { sessionDecision } from "./auth-session";

describe("sessionDecision", () => {
  it("waits while auth state is unresolved (no login flash)", () => {
    expect(sessionDecision({ authResolved: false, hasUser: false })).toBe("checking");
    expect(sessionDecision({ authResolved: false, hasUser: true })).toBe("checking");
  });

  it("shows login when signed out", () => {
    expect(sessionDecision({ authResolved: true, hasUser: false })).toBe("show-login");
  });

  it("waits for the profile check when a session exists", () => {
    expect(sessionDecision({ authResolved: true, hasUser: true })).toBe("checking");
  });

  it("goes to dashboard for provisioned roles", () => {
    for (const role of ["Admin", "Teacher", "Student", "Parent"]) {
      expect(
        sessionDecision({ authResolved: true, hasUser: true, profileChecked: true, profileRole: role })
      ).toBe("go-dashboard");
    }
  });

  it("signs out unprovisioned or unknown-role sessions", () => {
    expect(
      sessionDecision({ authResolved: true, hasUser: true, profileChecked: true, profileRole: null })
    ).toBe("sign-out-unprovisioned");
    expect(
      sessionDecision({ authResolved: true, hasUser: true, profileChecked: true, profileRole: "Superuser" })
    ).toBe("sign-out-unprovisioned");
  });
});
