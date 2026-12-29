import Link from "next/link";

export default function FacultyDashboardPage() {
  return (
    <main className="ab-grid-bg min-h-screen px-6 py-16">
      <div className="mx-auto max-w-4xl ab-glass rounded-2xl p-8">
        <h1 className="font-[family-name:var(--font-space-grotesk)] text-2xl font-bold text-white">
          Faculty & Medical Approver Console
        </h1>
        <p className="mt-2 text-sm text-[var(--ab-text-muted)]">
          Case authoring, medical-approver sign-off queue, student assignments, transcript viewer,
          and per-criterion score overrides will live here.
        </p>
        <Link
          href="/"
          className="mt-6 inline-block text-sm font-medium text-sky-300 hover:text-sky-200"
        >
          ← Back to home
        </Link>
      </div>
    </main>
  );
}
