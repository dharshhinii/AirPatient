"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Brain, Lock, Mail, Sparkles } from "lucide-react";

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
      <div className="ab-glass w-full max-w-md rounded-2xl p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500">
            <Brain className="h-5 w-5 text-slate-950" />
          </div>
          <div>
            <h1 className="font-[family-name:var(--font-space-grotesk)] text-xl font-bold text-white">
              AirPatient XR Sign In
            </h1>
            <p className="text-xs text-[var(--ab-text-muted)]">
              Role-isolated Supabase Auth (Student & Faculty)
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
                className="w-full rounded-xl border border-[var(--ab-border)] bg-slate-950/70 py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-sky-400"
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
                className="w-full rounded-xl border border-[var(--ab-border)] bg-slate-950/70 py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-sky-400"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-gradient-to-r from-sky-400 to-indigo-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
          >
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>

        {/* Quick 1-Click Demo Logins */}
        <div className="mt-6 border-t border-[var(--ab-border)] pt-5">
          <div className="mb-3 flex items-center gap-1.5 text-xs font-medium text-sky-300">
            <Sparkles className="h-3.5 w-3.5" />
            Quick Demo Access (Seeded Accounts)
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                void signInWithPassword("student@airpatient.test", "AirPatientDemo#2026", "/student")
              }
              className="rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-200 transition hover:bg-sky-500/20"
            >
              Demo Student
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                void signInWithPassword("approver@airpatient.test", "AirPatientDemo#2026", "/faculty")
              }
              className="rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3 py-2 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/20"
            >
              Demo Faculty
            </button>
          </div>
        </div>

        <Link
          href="/"
          className="mt-6 inline-block text-xs font-medium text-[var(--ab-text-muted)] hover:text-white"
        >
          ← Back to AirPatient XR home
        </Link>
      </div>
    </main>
  );
}
