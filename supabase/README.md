# Supabase Migrations

Run these SQL files **in order** inside the Supabase SQL Editor (or via `supabase db push`):

1. `migrations/001_initial_schema.sql` — Creates all 10 tables, state-machine & immutability triggers, atomic grading RPC (`complete_session_grading`), performance indexes, privilege revocations, and read-only RLS policies.
2. `migrations/002_storage_buckets.sql` — Creates the **public** `avatars` bucket (Meshopt `.glb` files) and **private** `clinical-assets` bucket (auscultation `.mp3` clips and lab scans, served only via 60-second FastAPI signed URLs).
3. `migrations/003_grant_service_role.sql` — Explicitly grants `service_role` access to tables, sequences, and `complete_session_grading` (also included directly inside `001_initial_schema.sql` for fresh installs).

## Why This Order Matters

Always deploy and smoke-test the database locks **before** writing FastAPI or frontend feature code so `case_version_secrets`, transcripts, and AI scores are protected at the PostgreSQL layer.
