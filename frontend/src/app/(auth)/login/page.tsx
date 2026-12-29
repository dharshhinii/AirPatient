import Link from "next/link";

export default function LoginPage() {
  return (
    <main className="ab-grid-bg flex min-h-screen items-center justify-center px-6">
      <div className="ab-glass w-full max-w-md rounded-2xl p-8">
        <h1 className="font-[family-name:var(--font-space-grotesk)] text-2xl font-bold text-white">
          Sign in to AirPatient XR
        </h1>
        <p className="mt-2 text-sm text-[var(--ab-text-muted)]">
          Supabase Auth integration will be wired in Step 2–7 after deploying{" "}
          <code className="text-sky-300">001_initial_schema.sql</code>.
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
