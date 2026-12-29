import Link from "next/link";
import { ArrowRight, ClipboardCheck, FileCheck2, Mic, Stethoscope } from "lucide-react";

const workflowSteps = [
  {
    step: "01",
    icon: Mic,
    title: "Structured History-Taking",
    description:
      "Interview simulated patients by voice or text. Symptoms unfold only when clinically elicited—never volunteered upfront.",
  },
  {
    step: "02",
    icon: Stethoscope,
    title: "Bedside Exam & Auscultation",
    description:
      "Check vitals, listen to heart and lung sounds, and perform targeted palpation or neurological checks directly in 3D.",
  },
  {
    step: "03",
    icon: FileCheck2,
    title: "Diagnostic Stewardship",
    description:
      "Order blood panels, cultures, or imaging on demand while the rubric tracks clinical necessity and cost discipline.",
  },
  {
    step: "04",
    icon: ClipboardCheck,
    title: "OSCE Rubric & Faculty Review",
    description:
      "Submit a locked diagnosis and management plan for 6-criterion evidence grading with faculty audit overrides.",
  },
];

const seededCases = [
  { code: "CASE-01", title: "Acute RLQ Abdominal Pain", patient: "Arjun Nair, 24M", tag: "Surgery" },
  { code: "CASE-02", title: "High-Grade Fever & Myalgia", patient: "Meera Krishnan, 29F", tag: "Medicine" },
  { code: "CASE-03", title: "Unilateral Throbbing Headache", patient: "Raghav Menon, 34M", tag: "Neurology" },
  { code: "CASE-04", title: "Acute Dyspnea & Wheezing", patient: "Lakshmi Devi, 52F", tag: "Pulmonology" },
  { code: "CASE-05", title: "Polyuria & Foot Neuropathy", patient: "Suresh Babu, 56M", tag: "Endocrinology" },
];

export default function HomePage() {
  return (
    <div className="ab-grid-bg min-h-screen flex flex-col">
      <div className="border-b border-amber-500/20 bg-amber-950/30 px-4 py-2 text-center text-xs text-amber-200/90">
        Medical Education Simulation Only — All clinical scenarios use fictional patient records.
      </div>

      <header className="sticky top-0 z-30 border-b border-[var(--ab-border)] bg-[var(--ab-bg)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#14b8a6] font-[family-name:var(--font-space-grotesk)] text-sm font-bold text-slate-950">
              AP
            </div>
            <div className="leading-none">
              <span className="block font-[family-name:var(--font-space-grotesk)] text-base font-semibold tracking-tight text-white">
                AirPatient XR
              </span>
              <span className="mt-0.5 block text-[11px] text-[var(--ab-text-muted)]">
                AirBrain Clinical OSCE Suite
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-6 text-sm text-[var(--ab-text-muted)] md:flex">
            <Link href="/student" className="transition hover:text-white">
              Student Workspace
            </Link>
            <Link href="/faculty" className="transition hover:text-white">
              Faculty Console
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="rounded-lg border border-[var(--ab-border)] px-3.5 py-1.5 text-sm font-medium text-slate-200 transition hover:border-white/20 hover:bg-white/5"
            >
              Sign in
            </Link>
            <Link
              href="/student"
              className="hidden items-center gap-1.5 rounded-lg bg-[#14b8a6] px-4 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-[#2dd4bf] sm:inline-flex"
            >
              Open Lab
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6 pb-20 pt-16">
        {/* Hero */}
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#14b8a6]">
              MBBS Clinical Skills & OSCE Training
            </p>
            <h1 className="mt-3 font-[family-name:var(--font-space-grotesk)] text-4xl font-bold tracking-tight text-white sm:text-5xl sm:leading-[1.1]">
              Bedside clinical reasoning, practiced on demand.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[var(--ab-text-muted)]">
              Conduct full voice and 3D consultations across Medicine, Surgery, Neurology,
              Pulmonology, and Endocrinology. Elicit histories, listen to heart and lung sounds,
              order investigations, and receive rubric-cited feedback from medically approved cases.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-lg bg-[#14b8a6] px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-[#2dd4bf]"
              >
                Start Clinical Session
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/faculty"
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] px-5 py-2.5 text-sm font-medium text-slate-200 transition hover:border-white/20"
              >
                Faculty & Approver Portal
              </Link>
            </div>
          </div>

          {/* Case Curriculum Preview Card */}
          <div className="ab-glass rounded-xl p-5 lg:col-span-5">
            <div className="mb-3 flex items-center justify-between border-b border-[var(--ab-border)] pb-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Approved Case Library (5)
              </span>
              <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                OSCE Ready
              </span>
            </div>
            <div className="divide-y divide-[var(--ab-border)]">
              {seededCases.map((c) => (
                <div key={c.code} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="text-sm font-medium text-white">{c.title}</p>
                    <p className="text-xs text-[var(--ab-text-muted)]">
                      {c.code} • {c.patient}
                    </p>
                  </div>
                  <span className="rounded border border-[var(--ab-border)] bg-white/5 px-2 py-0.5 text-[11px] text-slate-300">
                    {c.tag}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 4-Step OSCE Workflow */}
        <section className="mt-20 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {workflowSteps.map(({ step, icon: Icon, title, description }) => (
            <div
              key={step}
              className="ab-glass rounded-xl p-5 transition hover:border-white/15"
            >
              <div className="mb-4 flex items-center justify-between">
                <Icon className="h-5 w-5 text-[#14b8a6]" />
                <span className="font-mono text-xs text-slate-500">{step}</span>
              </div>
              <h2 className="font-[family-name:var(--font-space-grotesk)] text-sm font-semibold text-white">
                {title}
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-[var(--ab-text-muted)]">
                {description}
              </p>
            </div>
          ))}
        </section>
      </main>

      <footer className="border-t border-[var(--ab-border)] px-6 py-5 text-center text-xs text-[var(--ab-text-muted)]">
        AirBrain Technologies Private Limited • AirPatient XR Clinical Education Platform
      </footer>
    </div>
  );
}
