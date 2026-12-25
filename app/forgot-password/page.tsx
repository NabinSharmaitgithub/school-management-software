"use client";
import { Icon } from "@/components/ui/icon";

import { useState } from "react";
import { sendPasswordResetEmail } from "firebase/auth";
import { auth } from "@/lib/firebase";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await sendPasswordResetEmail(auth!, email.trim());
    } catch (err) {
      // Account-enumeration guard: unknown-email and invalid-email get the
      // exact same response as success, so this form cannot be used to
      // probe which addresses have accounts. Only rate-limit / network
      // failures (which reveal nothing about the account) are surfaced.
      const code = (err as { code?: string })?.code ?? "";
      if (code === "auth/too-many-requests") {
        setError("Too many attempts. Please wait a few minutes and try again.");
        return;
      }
      if (code === "auth/network-request-failed") {
        setError("Network error. Check your connection and try again.");
        return;
      }
    }
    setSent(true);
  }

  return (
    <main id="main-content" tabIndex={-1} className="relative min-h-screen flex items-center justify-center p-4">
      <div className="ambient-bg">
        <div className="ambient-blob blob-1" />
        <div className="ambient-blob blob-2" />
      </div>

      <div className="w-full max-w-[420px] relative z-10">
        <div className="glass-panel p-8">
          <div className="text-center mb-8">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-slate-50 p-3 shadow-sm border border-slate-200 flex items-center justify-center text-primary">
              <Icon name="lock_reset" className="h-9 w-9" />
            </div>
            <h1 className="text-2xl font-semibold mb-2 tracking-tight">Forgot Password</h1>
            <p className="text-sm text-on-surface/70">
              {sent ? "If an account exists for that email, a reset link is on its way. Check your inbox." : "Enter your email and we'll send you a reset link."}
            </p>
          </div>

          {!sent ? (
            <form className="space-y-5" onSubmit={handleSubmit}>
              <div>
                <label className="block text-xs font-semibold text-on-surface/80 mb-1.5 ml-1" htmlFor="email">
                  Email
                </label>
                <div className="relative">
                  <Icon name="mail" className="h-6 w-6 absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-muted" />
                  <input
                    id="email"
                    type="email"
                    className="glass-input w-full pl-10 pr-4 py-2.5 rounded-lg text-sm"
                    placeholder="you@school.edu"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              </div>

              {error && (
                <p className="text-xs text-error bg-red-50/70 border border-red-200 rounded-lg px-3 py-2">{error}</p>
              )}

              <button type="submit" className="glass-btn-primary w-full py-3 rounded-lg text-white font-semibold">
                Send Reset Link
              </button>
            </form>
          ) : (
            <button
              onClick={() => (window.location.href = "/")}
              className="glass-btn-primary w-full py-3 rounded-lg text-white font-semibold"
            >
              Continue to Login
            </button>
          )}

          <p className="text-center mt-6 text-xs text-muted">
            <a href="/" className="text-primary hover:text-tertiary transition-colors">← Back to login</a>
          </p>
        </div>
      </div>
    </main>
  );
}
