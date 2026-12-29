"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Clock, LogOut, Play, Stethoscope } from "lucide-react";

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
  assessment_reports?: {
    final_overall_score: number;
    ai_overall_score: number;
    approval?: { status: "approved" | "pending_approval"; approved_by?: string };
  }[] | null;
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
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#14b8a6] font-[family-name:var(--font-space-grotesk)] text-sm font-bold text-slate-950"
            >
              AP
            </Link>
            <div>
              <h1 className="font-[family-name:var(--font-space-grotesk)] text-lg font-bold text-white">
                Clinical OSCE Workspace
              </h1>
              <p className="text-xs text-[var(--ab-text-muted)]">Trainee: {userName}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/faculty"
              className="rounded-lg border border-[var(--ab-border)] px-3 py-1.5 text-xs text-slate-300 hover:border-white/20"
            >
              Faculty Console
            </Link>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ab-border)] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </header>

        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-950/40 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-white">
              Approved Clinical Cases ({cases.length})
            </h2>
            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
              Medically Verified
            </span>
          </div>

          {loading ? (
            <div className="ab-glass rounded-xl p-8 text-sm text-[var(--ab-text-muted)]">
              Loading approved clinical cases...
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {cases.map((c) => (
                <div
                  key={c.id}
                  className="ab-glass flex flex-col justify-between rounded-xl p-5 transition hover:border-white/20"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded border border-teal-500/30 bg-teal-500/10 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-teal-300">
                        {c.clinical_cases?.category?.replace(/_/g, " ") ?? "Clinical"}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">v{c.version_num}</span>
                    </div>
                    <h3 className="mt-3 font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-white">
                      {c.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-300">
                      {c.patient_display_name} • {c.patient_age}y {c.patient_gender}
                    </p>
                    <p className="mt-3 rounded-lg border border-white/5 bg-[var(--ab-bg)] p-3 text-xs italic leading-relaxed text-slate-300">
                      &ldquo;{c.chief_complaint}&rdquo;
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={startingId === c.id}
                    onClick={() => void handleStartCase(c.id)}
                    className="mt-5 inline-flex items-center justify-center gap-2 rounded-lg bg-[#14b8a6] px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-[#2dd4bf] disabled:opacity-60"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {startingId === c.id ? "Opening Exam Room..." : "Start Consultation"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-4">
          <h2 className="font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-white">
            Recent Attempts & Evaluations
          </h2>

          {sessions.length === 0 ? (
            <div className="ab-glass rounded-xl p-6 text-sm text-[var(--ab-text-muted)]">
              No consultation attempts yet. Start any case above.
            </div>
          ) : (
            <div className="space-y-2.5">
              {sessions.map((s) => {
                const report = s.assessment_reports?.[0];
                return (
                  <div
                    key={s.id}
                    className="ab-glass flex flex-wrap items-center justify-between gap-4 rounded-xl px-5 py-3.5"
                  >
                    <div className="flex items-center gap-3">
                      <Stethoscope className="h-4 w-4 text-[#14b8a6]" />
                      <div>
                        <p className="text-sm font-medium text-white">
                          {s.case_versions?.title ?? "Clinical Consultation"}
                        </p>
                        <p className="text-xs text-[var(--ab-text-muted)]">
                          {s.case_versions?.patient_display_name} • {s.mode.toUpperCase()} •{" "}
                          {new Date(s.started_at).toLocaleString()}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      {s.status === "graded" && report ? (
                        <>
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-semibold ${
                              report.approval?.status === "approved"
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                : "border-amber-500/30 bg-amber-500/10 text-amber-200"
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {report.final_overall_score}% •{" "}
                            {report.approval?.status === "approved"
                              ? "Faculty Approved"
                              : "Pending Faculty Approval"}
                          </span>
                          <Link
                            href={`/simulate/${s.id}/report`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--ab-border)] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#14b8a6]/50"
                          >
                            View Report <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </>
                      ) : (
                        <Link
                          href={`/simulate/${s.id}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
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
