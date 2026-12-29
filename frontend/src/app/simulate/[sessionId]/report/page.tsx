"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Award, Quote, ShieldCheck } from "lucide-react";

import { apiFetch } from "@/lib/api";

interface ReportPayload {
  session: {
    id: string;
    submitted_diagnosis: string;
    submitted_differential: string;
    submitted_management: string;
    submitted_at: string;
  };
  case: { title: string; patient_display_name: string };
  report: {
    id: string;
    deterministic_score: number;
    ai_overall_score: number;
    final_overall_score: number;
    feedback_summary: string;
    grading_model_version: string;
    ai_rubric_scores_json: {
      criteria: Record<
        string,
        { score: number; weight: number; source: string; rationale: string }
      >;
    };
    evidence_citations_json: Array<{
      criterion_key: string;
      turn_index: number | null;
      quote: string;
      verdict: string;
    }>;
  };
  approval?: {
    status: "approved" | "pending_approval";
    approved_by?: string;
    approved_at?: string;
  };
  overrides: Array<{
    id: string;
    criterion_key: string;
    original_ai_score: number;
    override_score: number;
    override_reason: string;
    created_at: string;
    profiles?: { full_name?: string; email?: string };
  }>;
}

export default function SessionReportPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [data, setData] = useState<ReportPayload | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        const res = await apiFetch<ReportPayload>(`/api/v1/sessions/${sessionId}/report`);
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed loading report");
      }
    };
    void load();
  }, [sessionId]);

  if (!data) {
    return (
      <main className="ab-grid-bg flex min-h-screen items-center justify-center px-6">
        <div className="ab-glass rounded-xl p-8 text-sm text-slate-300">
          {error || "Loading OSCE Assessment Report..."}
        </div>
      </main>
    );
  }

  const latestOverrideByKey: Record<string, ReportPayload["overrides"][0]> = {};
  for (const ov of data.overrides) {
    if (!latestOverrideByKey[ov.criterion_key]) {
      latestOverrideByKey[ov.criterion_key] = ov;
    }
  }

  return (
    <main className="ab-grid-bg min-h-screen px-6 py-10">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/student"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ab-border)] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Workspace
          </Link>
          <span
            className={`inline-flex items-center gap-1.5 rounded border px-3 py-1 text-xs ${
              data.approval?.status === "approved"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-200"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {data.approval?.status === "approved"
              ? `Approved by ${data.approval.approved_by ?? "Faculty"}`
              : "Pending Faculty Approval"}{" "}
            • {data.report.grading_model_version}
          </span>
        </div>

        <section className="ab-glass rounded-xl p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#14b8a6]">
                OSCE Performance Evaluation
              </p>
              <h1 className="mt-1 font-[family-name:var(--font-space-grotesk)] text-2xl font-bold text-white">
                {data.case.title}
              </h1>
              <p className="mt-1 text-sm text-[var(--ab-text-muted)]">
                {data.report.feedback_summary}
              </p>
            </div>

            <div className="flex items-center gap-4 rounded-xl border border-teal-500/30 bg-teal-500/10 px-6 py-4">
              <Award className="h-8 w-8 text-[#14b8a6]" />
              <div>
                <p className="text-xs text-teal-200">Final Overall Score</p>
                <p className="font-[family-name:var(--font-space-grotesk)] text-3xl font-bold text-white">
                  {data.report.final_overall_score}%
                </p>
                <p className="text-[11px] text-slate-400">
                  Original AI: {data.report.ai_overall_score}% • Exam/Lab Deterministic:{" "}
                  {data.report.deterministic_score}%
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          {Object.entries(data.report.ai_rubric_scores_json.criteria).map(([key, item]) => {
            const ov = latestOverrideByKey[key];
            const displayedScore = ov ? ov.override_score : item.score;
            return (
              <div key={key} className="ab-glass rounded-xl p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-[family-name:var(--font-space-grotesk)] text-sm font-semibold capitalize text-white">
                    {key.replace(/_/g, " ")} ({item.weight}%)
                  </h2>
                  <span className="rounded bg-teal-500/15 px-2.5 py-0.5 text-sm font-bold text-teal-300">
                    {displayedScore}%
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-[#14b8a6]"
                    style={{ width: `${Math.min(100, Math.max(0, displayedScore))}%` }}
                  />
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-300">{item.rationale}</p>
                <p className="mt-2 text-[10px] uppercase tracking-wider text-slate-500">
                  Evaluated by: {item.source}
                </p>
                {ov && (
                  <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-950/30 p-2.5 text-xs text-amber-200">
                    Faculty Override ({ov.original_ai_score}% → {ov.override_score}%):{" "}
                    {ov.override_reason}
                  </div>
                )}
              </div>
            );
          })}
        </section>

        <section className="ab-glass rounded-xl p-6">
          <h2 className="mb-4 font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-white">
            Transcript & Clinical Action Evidence
          </h2>
          <div className="space-y-3">
            {data.report.evidence_citations_json.map((cit, i) => (
              <div
                key={i}
                className="flex items-start gap-3 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] p-3.5"
              >
                <Quote className="mt-0.5 h-4 w-4 shrink-0 text-[#14b8a6]" />
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold capitalize text-white">
                      {cit.criterion_key.replace(/_/g, " ")}
                    </span>
                    {cit.turn_index !== null && (
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                        Turn #{cit.turn_index}
                      </span>
                    )}
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                        cit.verdict === "strength"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {cit.verdict}
                    </span>
                  </div>
                  <p className="mt-1 text-xs italic text-slate-300">&ldquo;{cit.quote}&rdquo;</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
