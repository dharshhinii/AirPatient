"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2, ClipboardEdit, ExternalLink, FolderCheck, LogOut } from "lucide-react";

import { apiFetch } from "@/lib/api";
import { supabase } from "@/lib/supabaseClient";

interface AttemptRow {
  id: string;
  mode: string;
  status: string;
  submitted_diagnosis: string;
  submitted_at: string;
  profiles?: { full_name?: string; email?: string } | null;
  case_versions?: { title?: string; patient_display_name?: string } | null;
  assessment_reports?: Array<{
    id: string;
    ai_overall_score: number;
    final_overall_score: number;
    deterministic_score: number;
    grading_model_version: string;
    approval?: { status: "approved" | "pending_approval"; approved_by?: string };
  }>;
}

interface CaseVersionRow {
  id: string;
  title: string;
  status: string;
  version_num: number;
  patient_display_name: string;
  chief_complaint: string;
}

const CRITERIA = [
  "medical_history",
  "patient_communication",
  "clinical_examination",
  "investigation_selection",
  "diagnostic_reasoning",
  "management_plan",
];

export default function FacultyDashboardPage() {
  const router = useRouter();
  const [attempts, setAttempts] = useState<AttemptRow[]>([]);
  const [caseVersions, setCaseVersions] = useState<CaseVersionRow[]>([]);
  const [facultyName, setFacultyName] = useState("Faculty");
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [criterionKey, setCriterionKey] = useState("diagnostic_reasoning");
  const [overrideScore, setOverrideScore] = useState("90");
  const [overrideReason, setOverrideReason] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");

  const loadOverview = async () => {
    try {
      const data = await apiFetch<{
        faculty: { full_name?: string; email?: string };
        attempts: AttemptRow[];
        case_versions: CaseVersionRow[];
      }>("/api/v1/faculty/overview");
      setFacultyName(data.faculty.full_name || data.faculty.email || "Faculty");
      setAttempts(data.attempts);
      setCaseVersions(data.case_versions.filter((v) => v.status === "approved"));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to load faculty console";
      if (msg.toLowerCase().includes("sign in")) {
        router.replace("/login");
        return;
      }
      setError(msg);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const handleApproveReport = async (reportId: string) => {
    setError("");
    setStatusMsg("");
    try {
      const res = await apiFetch<{ approved_by: string }>(
        `/api/v1/faculty/reports/${reportId}/approve`,
        {
          method: "POST",
          body: JSON.stringify({ note: "Reviewed and approved by faculty." }),
        }
      );
      setStatusMsg(`Report approved by ${res.approved_by} and released as Faculty Approved.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval failed");
    }
  };

  const handleOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReportId) return;
    setError("");
    setStatusMsg("");
    try {
      const res = await apiFetch<{ final_overall_score: number }>(
        `/api/v1/faculty/reports/${selectedReportId}/override`,
        {
          method: "POST",
          body: JSON.stringify({
            criterion_key: criterionKey,
            override_score: Number(overrideScore),
            override_reason: overrideReason,
          }),
        }
      );
      setStatusMsg(
        `Override recorded. Final overall score updated to ${res.final_overall_score}% (original AI score preserved).`
      );
      setOverrideReason("");
      setSelectedReportId(null);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Override failed");
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push("/login");
  };

  const pendingApprovals = attempts.filter(
    (a) => a.assessment_reports?.[0]?.approval?.status !== "approved"
  );
  const approvedAttempts = attempts.filter(
    (a) => a.assessment_reports?.[0]?.approval?.status === "approved"
  );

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
                Faculty & Medical Approver Console
              </h1>
              <p className="text-xs text-[var(--ab-text-muted)]">Reviewer: {facultyName}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/student"
              className="rounded-lg border border-[var(--ab-border)] px-3 py-1.5 text-xs text-slate-300 hover:border-white/20"
            >
              Student Workspace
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
        {statusMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-4 text-sm text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {statusMsg}
          </div>
        )}

        {/* Approved Cases Registry */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <FolderCheck className="h-4 w-4 text-[#14b8a6]" />
            <h2 className="font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-white">
              Medically Approved Case Versions ({caseVersions.length})
            </h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {caseVersions.map((cv) => (
              <div key={cv.id} className="ab-glass rounded-xl p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                    Approved
                  </span>
                  <span className="font-mono text-slate-500">v{cv.version_num}</span>
                </div>
                <p className="mt-2 text-sm font-semibold text-white">{cv.title}</p>
                <p className="mt-0.5 text-xs text-[var(--ab-text-muted)]">
                  Patient: {cv.patient_display_name}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Pending Faculty Approval Queue */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-white">
              Pending Faculty Approval ({pendingApprovals.length})
            </h2>
            <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs text-amber-200">
              Awaiting Sign-Off
            </span>
          </div>

          {pendingApprovals.length === 0 ? (
            <div className="ab-glass rounded-xl p-5 text-sm text-[var(--ab-text-muted)]">
              All submitted student reports have been reviewed and approved.
            </div>
          ) : (
            <div className="space-y-3">
              {pendingApprovals.map((a) => {
                const rep = a.assessment_reports?.[0];
                return (
                  <div
                    key={a.id}
                    className="ab-glass flex flex-wrap items-center justify-between gap-4 rounded-xl border-amber-500/25 p-5"
                  >
                    <div>
                      <p className="text-sm font-semibold text-white">
                        {a.profiles?.full_name || a.profiles?.email} — {a.case_versions?.title}
                      </p>
                      <p className="mt-1 text-xs text-[var(--ab-text-muted)]">
                        Submitted Diagnosis:{" "}
                        <span className="text-teal-200">{a.submitted_diagnosis}</span> •{" "}
                        {a.mode.toUpperCase()}
                      </p>
                    </div>

                    {rep && (
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="mr-1 text-right text-xs">
                          <p className="font-semibold text-amber-300">
                            Score: {rep.final_overall_score}%
                          </p>
                          <p className="text-slate-400">AI: {rep.ai_overall_score}%</p>
                        </div>
                        <Link
                          href={`/simulate/${a.id}/report`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--ab-border)] px-3 py-1.5 text-xs text-slate-200 hover:bg-white/5"
                        >
                          Inspect <ExternalLink className="h-3 w-3" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setSelectedReportId(rep.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
                        >
                          <ClipboardEdit className="h-3.5 w-3.5" />
                          Override
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApproveReport(rep.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#14b8a6] px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-[#2dd4bf]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve Report
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Approved Student Reports */}
        <section className="space-y-4">
          <h2 className="font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-white">
            Approved Student Reports ({approvedAttempts.length})
          </h2>

          {approvedAttempts.length === 0 ? (
            <div className="ab-glass rounded-xl p-5 text-sm text-[var(--ab-text-muted)]">
              No approved reports yet.
            </div>
          ) : (
            <div className="space-y-3">
              {approvedAttempts.map((a) => {
                const rep = a.assessment_reports?.[0];
                return (
                  <div
                    key={a.id}
                    className="ab-glass flex flex-wrap items-center justify-between gap-4 rounded-xl p-5"
                  >
                    <div>
                      <p className="text-sm font-semibold text-white">
                        {a.profiles?.full_name || a.profiles?.email} — {a.case_versions?.title}
                      </p>
                      <p className="mt-1 text-xs text-[var(--ab-text-muted)]">
                        Diagnosis: <span className="text-teal-200">{a.submitted_diagnosis}</span> •
                        Approved by {rep?.approval?.approved_by ?? "Faculty"}
                      </p>
                    </div>

                    {rep && (
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="text-right text-xs">
                          <p className="font-semibold text-emerald-300">
                            Final: {rep.final_overall_score}%
                          </p>
                          <p className="text-slate-400">Original AI: {rep.ai_overall_score}%</p>
                        </div>
                        <Link
                          href={`/simulate/${a.id}/report`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--ab-border)] px-3 py-1.5 text-xs text-slate-200 hover:bg-white/5"
                        >
                          Inspect Report <ExternalLink className="h-3 w-3" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setSelectedReportId(rep.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
                        >
                          <ClipboardEdit className="h-3.5 w-3.5" />
                          Override Score
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {selectedReportId && (
          <section className="ab-glass rounded-xl border border-amber-500/30 p-6">
            <h3 className="font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-white">
              Insert Append-Only Criterion Override
            </h3>
            <p className="mt-1 text-xs text-[var(--ab-text-muted)]">
              Original AI scores stay immutable; this writes an audited override row and
              recalculates Final Overall Score.
            </p>
            <form onSubmit={(e) => void handleOverride(e)} className="mt-4 grid gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-slate-300">Criterion</label>
                <select
                  value={criterionKey}
                  onChange={(e) => setCriterionKey(e.target.value)}
                  className="w-full rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] px-3 py-2 text-sm text-white"
                >
                  {CRITERIA.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">New Score (0-100)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  required
                  value={overrideScore}
                  onChange={(e) => setOverrideScore(e.target.value)}
                  className="w-full rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Mandatory Reason *</label>
                <input
                  required
                  minLength={5}
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Enter clinical justification"
                  className="w-full rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="flex items-center gap-3 md:col-span-3">
                <button
                  type="submit"
                  className="rounded-lg bg-amber-400 px-5 py-2 text-xs font-semibold text-slate-950 hover:brightness-110"
                >
                  Save Override
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedReportId(null)}
                  className="rounded-lg border border-[var(--ab-border)] px-4 py-2 text-xs text-slate-300"
                >
                  Cancel
                </button>
              </div>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}
