"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, Mail, UserCheck } from "lucide-react";

import { supabase } from "@/lib/supabaseClient";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const signInWithPassword = async (targetEmail: string, targetPassword: string, dest: string) => {
    setError("");
    setLoading(true);
    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: targetEmail,
        password: targetPassword,
      });
      if (authErr) throw authErr;
      router.push(dest);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const dest = email.includes("author") || email.includes("approver") ? "/faculty" : "/student";
    await signInWithPassword(email, password, dest);
  };

  return (
    <main className="ab-grid-bg flex min-h-screen flex-col items-center justify-center px-6 py-12">
      <div className="ab-glass w-full max-w-md rounded-xl p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#14b8a6] font-[family-name:var(--font-space-grotesk)] text-sm font-bold text-slate-950">
            AP
          </div>
          <div>
            <h1 className="font-[family-name:var(--font-space-grotesk)] text-lg font-bold text-white">
              Sign in to AirPatient XR
            </h1>
            <p className="text-xs text-[var(--ab-text-muted)]">
              Access student OSCE cases or faculty grading review
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Email</label>
            <div className="relative">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@airpatient.test"
                className="w-full rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-[#14b8a6]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Password</label>
            <div className="relative">
              <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-[#14b8a6]"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#14b8a6] py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-[#2dd4bf] disabled:opacity-50"
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="mt-6 border-t border-[var(--ab-border)] pt-5">
          <div className="mb-3 flex items-center gap-1.5 text-xs font-medium text-slate-300">
            <UserCheck className="h-3.5 w-3.5 text-[#14b8a6]" />
            Demo Accounts
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                void signInWithPassword("student@airpatient.test", "AirPatientDemo#2026", "/student")
              }
              className="rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface-elevated)] px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-[#14b8a6]/60"
            >
              Student (Rohan)
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                void signInWithPassword("approver@airpatient.test", "AirPatientDemo#2026", "/faculty")
              }
              className="rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface-elevated)] px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-[#14b8a6]/60"
            >
              Faculty (Dr. Menon)
            </button>
          </div>
        </div>

        <Link
          href="/"
          className="mt-6 inline-block text-xs font-medium text-[var(--ab-text-muted)] hover:text-white"
        >
          ← Back to overview
        </Link>
      </div>
    </main>
  );
}
