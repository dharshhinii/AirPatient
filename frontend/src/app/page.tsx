import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Brain,
  ClipboardCheck,
  Glasses,
  Mic,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";

const modules = [
  {
    icon: Mic,
    title: "Real-Time AI Virtual Patient",
    description:
      "Natural voice and text history-taking powered by Gemini Live 1 with strict persona guardrails and zero diagnosis leakage.",
  },
  {
    icon: Stethoscope,
    title: "Deterministic Exams & Labs",
    description:
      "Request vitals, heart/lung auscultation audio, physical exams, and investigations served directly from approved case records.",
  },
  {
    icon: Glasses,
    title: "Unified Web 3D, AR & VR",
    description:
      "Single React Three Fiber codebase scaling from browser 3D to Android ARCore and 72 FPS VR headsets.",
  },
  {
    icon: ClipboardCheck,
    title: "Evidence-Cited Assessment",
    description:
      "Hybrid deterministic + transcript-quoted LLM rubric grading with immutable AI scores and faculty overrides.",
  },
];

export default function HomePage() {
  return (
    <div className="ab-grid-bg min-h-screen flex flex-col">
      {/* Compliance Top Strip */}
      <div className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-center text-xs text-amber-200">
        Educational Simulation Only — Fictional clinical cases with zero real patient data (PHI).
      </div>

      {/* Navbar */}
      <header className="sticky top-0 z-30 border-b border-[var(--ab-border)] bg-[var(--ab-bg)]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 shadow-lg shadow-sky-500/20">
              <Brain className="h-5 w-5 text-slate-950" />
            </div>
            <div className="leading-tight">
              <span className="block font-[family-name:var(--font-space-grotesk)] text-base font-semibold tracking-tight text-white">
                AirPatient <span className="text-[var(--ab-primary)]">XR</span>
              </span>
              <span className="block text-[10px] uppercase tracking-[0.18em] text-[var(--ab-text-muted)]">
                by AirBrain
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-7 text-sm text-[var(--ab-text-muted)] md:flex">
            <Link href="/student" className="transition hover:text-white">
              Student Portal
            </Link>
            <Link href="/faculty" className="transition hover:text-white">
              Faculty Console
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="rounded-lg border border-[var(--ab-border)] px-4 py-2 text-sm font-medium text-white transition hover:border-[var(--ab-border-strong)] hover:bg-white/5"
            >
              Sign In
            </Link>
            <Link
              href="/student"
              className="hidden items-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-400 to-indigo-500 px-4 py-2 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:brightness-110 sm:inline-flex"
            >
              Launch Demo
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6 pb-20 pt-20">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-sky-400/25 bg-sky-400/10 px-3.5 py-1.5 text-xs font-medium text-sky-300">
            <Activity className="h-3.5 w-3.5" />
            Clinical AI Agents • Real-Time Voice & Spatial XR
          </div>

          <h1 className="font-[family-name:var(--font-space-grotesk)] text-4xl font-bold tracking-tight text-white sm:text-6xl sm:leading-[1.08]">
            Train clinical reasoning with{" "}
            <span className="bg-gradient-to-r from-sky-300 via-cyan-300 to-indigo-400 bg-clip-text text-transparent">
              AI virtual patients
            </span>
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-[var(--ab-text-muted)] sm:text-lg">
            Practice structured history-taking, physical exams, diagnostic ordering, and locked
            management plans across Web 3D, Mobile AR, and VR—backed by medically approved rubrics
            and server-authoritative evidence grading.
          </p>

          <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <Link
              href="/student"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-indigo-500 px-6 py-3 text-sm font-semibold text-slate-950 shadow-xl shadow-sky-500/20 transition hover:brightness-110 sm:w-auto"
            >
              Open Student Dashboard
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/faculty"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] px-6 py-3 text-sm font-medium text-white transition hover:border-[var(--ab-border-strong)] hover:bg-white/5 sm:w-auto"
            >
              Faculty & Approver Console
            </Link>
          </div>
        </div>

        {/* Feature Grid */}
        <section className="mt-20 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {modules.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="ab-glass rounded-2xl p-6 transition hover:border-[var(--ab-border-strong)]"
            >
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/20 bg-sky-400/10 text-sky-300">
                <Icon className="h-5 w-5" />
              </div>
              <h2 className="font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-white">
                {title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--ab-text-muted)]">
                {description}
              </p>
            </div>
          ))}
        </section>

        {/* Security Trust Strip */}
        <section className="ab-glass mt-12 flex flex-col items-start justify-between gap-4 rounded-2xl p-6 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <h3 className="text-sm font-semibold text-white">
                Security-Hardened Architecture
              </h3>
              <p className="mt-0.5 text-xs text-[var(--ab-text-muted)]">
                Zero client-side AI keys • Read-only Supabase RLS • Immutable approved case versions
                & locked post-submit evidence logs
              </p>
            </div>
          </div>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            Phase 1 Scaffold Ready
          </span>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--ab-border)] px-6 py-6 text-center text-xs text-[var(--ab-text-muted)]">
        © 2026 AirBrain Technologies Private Limited • AirPatient XR Simulation Platform
      </footer>
    </div>
  );
}
