-- ============================================================================
-- AirPatient XR — Migration 003 (Explicit service_role Grants)
-- Ensures FastAPI (sb_secret_ / service_role) has explicit table, sequence,
-- and RPC execution privileges while anon/authenticated remain read-only.
-- ============================================================================

grant usage on schema public to service_role;

grant all on table
  public.profiles,
  public.clinical_cases,
  public.case_versions,
  public.case_version_secrets,
  public.case_assignments,
  public.simulation_sessions,
  public.session_transcripts,
  public.session_events,
  public.assessment_reports,
  public.assessment_criterion_overrides
to service_role;

grant usage, select on all sequences in schema public to service_role;

grant execute on function public.complete_session_grading(
  uuid, jsonb, numeric, numeric, jsonb, text, text
) to service_role;
