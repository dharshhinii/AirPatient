"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Brain, CheckCircle2, Clock, LogOut, Play, Stethoscope } from "lucide-react";

import { apiFetch } from "@/lib/api";
import { supabase } from "@/lib/supabaseClient";

interface ApprovedCase {
  id: string;
  title: string;
  chief_complaint: string;
  patient_display_name: string;
  patient_age: number;
  patient_gender: string;
  version_num: number;
  clinical_cases?: { slug: string; category: string } | null;
}

interface SessionSummary {
  id: string;
  status: string;
  mode: string;
  started_at: string;
  case_versions?: { title: string; patient_display_name: string } | null;
  assessment_reports?: { final_overall_score: number; ai_overall_score: number }[] | null;
}

export default function StudentDashboardPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("MBBS Student");
  const [cases, setCases] = useState<ApprovedCase[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        const casesData = await apiFetch<{
          user: { full_name?: string; email?: string };
          cases: ApprovedCase[];
        }>("/api/v1/cases/approved");
        setUserName(casesData.user.full_name || casesData.user.email || "MBBS Student");
        setCases(casesData.cases);

        const sessData = await apiFetch<{ sessions: SessionSummary[] }>("/api/v1/sessions/my");
        setSessions(sessData.sessions);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unable to load dashboard";
        if (msg.toLowerCase().includes("sign in")) {
          router.replace("/login");
          return;
        }
        setError(msg);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [router]);

  const handleStartCase = async (caseVersionId: string) => {
    setStartingId(caseVersionId);
    setError("");
    try {
      const res = await apiFetch<{ session: { id: string } }>("/api/v1/sessions/start", {
        method: "POST",
        body: JSON.stringify({ case_version_id: caseVersionId, mode: "web3d" }),
      });
      router.push(`/simulate/${res.session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start simulation");
      setStartingId(null);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push("/login");
  };

  return (
    <main className="ab-grid-bg min-h-screen px-6 py-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--ab-border)] pb-5">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500"
            >
              <Brain className="h-5 w-5 text-slate-950" />
            </Link>
            <div>
              <h1 className="font-[family-name:var(--font-space-grotesk)] text-xl font-bold text-white">
                Student Clinical Dashboard
              </h1>
              <p className="text-xs text-[var(--ab-text-muted)]">Signed in as {userName}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/faculty"
              className="rounded-lg border border-[var(--ab-border)] px-3 py-1.5 text-xs text-slate-300 hover:border-sky-400/40"
            >
              Faculty Console
            </Link>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ab-border)] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-[family-name:var(--font-space-grotesk)] text-lg font-semibold text-white">
              Medically Approved Clinical Cases
            </h2>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">
              Verified & Ready
            </span>
          </div>

          {loading ? (
            <div className="ab-glass rounded-2xl p-8 text-sm text-[var(--ab-text-muted)]">
              Loading approved clinical cases...
            </div>
          ) : (
            <div className="grid gap-5 md:grid-cols-2">
              {cases.map((c) => (
                <div
                  key={c.id}
                  className="ab-glass flex flex-col justify-between rounded-2xl p-6 transition hover:border-[var(--ab-border-strong)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-md border border-sky-400/30 bg-sky-400/10 px-2.5 py-0.5 text-[11px] font-medium uppercase text-sky-300">
                        {c.clinical_cases?.category?.replace(/_/g, " ") ?? "Clinical Case"}
                      </span>
                      <span className="text-xs text-[var(--ab-text-muted)]">v{c.version_num}</span>
                    </div>
                    <h3 className="mt-3 font-[family-name:var(--font-space-grotesk)] text-lg font-semibold text-white">
                      {c.title}
                    </h3>
                    <p className="mt-1 text-xs text-sky-200/80">
                      Patient: {c.patient_display_name} • {c.patient_age}y {c.patient_gender}
                    </p>
                    <p className="mt-3 rounded-xl border border-white/5 bg-slate-950/60 p-3 text-sm italic text-slate-300">
                      &ldquo;{c.chief_complaint}&rdquo;
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={startingId === c.id}
                    onClick={() => void handleStartCase(c.id)}
                    className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-indigo-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:brightness-110 disabled:opacity-60"
                  >
                    <Play className="h-4 w-4" />
                    {startingId === c.id
                      ? "Launching Consultation..."
                      : "Start 3D / AR / VR Consultation"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-4">
          <h2 className="font-[family-name:var(--font-space-grotesk)] text-lg font-semibold text-white">
            Your Simulation History
          </h2>

          {sessions.length === 0 ? (
            <div className="ab-glass rounded-2xl p-6 text-sm text-[var(--ab-text-muted)]">
              No consultation attempts yet. Start a case above to practice!
            </div>
          ) : (
            <div className="space-y-3">
              {sessions.map((s) => {
                const report = s.assessment_reports?.[0];
                return (
                  <div
                    key={s.id}
                    className="ab-glass flex flex-wrap items-center justify-between gap-4 rounded-xl px-5 py-4"
                  >
                    <div className="flex items-center gap-3">
                      <Stethoscope className="h-5 w-5 text-sky-400" />
                      <div>
                        <p className="text-sm font-semibold text-white">
                          {s.case_versions?.title ?? "Clinical Consultation"}
                        </p>
                        <p className="text-xs text-[var(--ab-text-muted)]">
                          {s.case_versions?.patient_display_name} • Mode: {s.mode.toUpperCase()} •{" "}
                          {new Date(s.started_at).toLocaleString()}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      {s.status === "graded" && report ? (
                        <>
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Score: {report.final_overall_score}%
                          </span>
                          <Link
                            href={`/simulate/${s.id}/report`}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-400/10"
                          >
                            View Report <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </>
                      ) : (
                        <Link
                          href={`/simulate/${s.id}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
                        >
                          <Clock className="h-3.5 w-3.5" />
                          Resume ({s.status})
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
