-- ============================================================================
-- AirPatient XR — Migration 001 (Security-Hardened Production Schema)
-- Creates all 10 normalized tables, state-machine & immutability triggers,
-- atomic grading RPC, performance indexes, privilege revocations & RLS.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. PROFILES (Tamper-proof role storage; never authorize from user_metadata)
-- ----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default '',
  role text not null default 'student' check (role in ('student', 'faculty')),
  is_medical_approver boolean not null default false,
  created_at timestamptz not null default now(),
  constraint approver_must_be_faculty check (not (is_medical_approver and role <> 'faculty'))
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role, is_medical_approver)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'student',
    false
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_faculty()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'faculty'
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. CLINICAL CASES & PUBLIC/SECRET VERSION SPLIT
-- ----------------------------------------------------------------------------
create table public.clinical_cases (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  -- Flexible validation so Module 9 faculty can create new clinical categories
  category text not null check (length(trim(category)) between 2 and 64),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.case_versions (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.clinical_cases(id) on delete cascade,
  version_num int not null check (version_num > 0),
  title text not null,
  chief_complaint text not null,
  patient_display_name text not null,
  patient_age int not null check (patient_age between 0 and 120),
  patient_gender text not null,
  avatar_glb_path text not null,
  status text not null default 'draft'
    check (status in ('draft', 'pending_review', 'approved', 'archived')),
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (case_id, version_num)
);

-- Server-only clinical ground truth (ZERO client grants, ZERO RLS policies)
create table public.case_version_secrets (
  case_version_id uuid primary key references public.case_versions(id) on delete cascade,
  patient_profile_json jsonb not null,
  examinations_json jsonb not null,
  investigations_json jsonb not null,
  rubric_json jsonb not null,
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. ASSIGNMENTS, SESSIONS, EVIDENCE LOGS, ASSESSMENTS & OVERRIDES
-- ----------------------------------------------------------------------------
create table public.case_assignments (
  id uuid primary key default gen_random_uuid(),
  case_version_id uuid not null references public.case_versions(id),
  student_id uuid not null references public.profiles(id),
  assigned_by uuid not null references public.profiles(id),
  due_at timestamptz,
  created_at timestamptz not null default now(),
  unique (case_version_id, student_id)
);

create table public.simulation_sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id),
  case_version_id uuid not null references public.case_versions(id),
  assignment_id uuid references public.case_assignments(id),
  mode text not null default 'web3d' check (mode in ('web3d', 'ar', 'vr')),
  status text not null default 'active'
    check (status in ('active', 'submitted', 'graded', 'abandoned')),
  grading_status text
    check (grading_status is null or grading_status in ('pending', 'processing', 'completed', 'failed')),
  grading_attempts int not null default 0 check (grading_attempts >= 0),
  grading_error text,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  graded_at timestamptz,
  submitted_diagnosis text,
  submitted_differential text,
  submitted_management text,
  constraint submission_fields_required check (
    status in ('active', 'abandoned') or (
      submitted_diagnosis is not null and length(trim(submitted_diagnosis)) > 0
      and submitted_management is not null and length(trim(submitted_management)) > 0
      and submitted_at is not null
    )
  ),
  constraint graded_timestamp_required check (
    status <> 'graded' or graded_at is not null
  )
);

create table public.session_transcripts (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.simulation_sessions(id) on delete cascade,
  turn_index int not null check (turn_index >= 0),
  speaker text not null check (speaker in ('student', 'patient')),
  input_channel text not null check (input_channel in ('voice', 'text')),
  content text not null,
  emotion_tag text,
  posture_tag text,
  created_at timestamptz not null default now(),
  unique (session_id, turn_index)
);

-- Deliberately no UNIQUE on (session_id, event_type, item_key): students may
-- re-check vitals or replay auscultation audio; scorer deduplicates item_key.
create table public.session_events (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.simulation_sessions(id) on delete cascade,
  event_type text not null check (event_type in (
    'vitals_requested', 'physical_exam_requested', 'auscultation_played', 'investigation_ordered'
  )),
  item_key text not null,
  was_appropriate boolean,
  created_at timestamptz not null default now()
);

create table public.assessment_reports (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.simulation_sessions(id) on delete cascade,
  ai_rubric_scores_json jsonb not null,
  deterministic_score numeric(5, 2) not null check (deterministic_score between 0 and 100),
  ai_overall_score numeric(5, 2) not null check (ai_overall_score between 0 and 100),
  final_overall_score numeric(5, 2) not null check (final_overall_score between 0 and 100),
  evidence_citations_json jsonb not null,
  feedback_summary text not null,
  grading_model_version text not null,
  created_at timestamptz not null default now()
);

-- Append-only override audit log (compute final score from latest row per criterion_key)
create table public.assessment_criterion_overrides (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.assessment_reports(id) on delete cascade,
  criterion_key text not null check (criterion_key in (
    'medical_history', 'patient_communication', 'clinical_examination',
    'investigation_selection', 'diagnostic_reasoning', 'management_plan'
  )),
  original_ai_score numeric(5, 2) not null check (original_ai_score between 0 and 100),
  override_score numeric(5, 2) not null check (override_score between 0 and 100),
  override_reason text not null check (length(trim(override_reason)) >= 5),
  overridden_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 4. MEDICAL APPROVER GATE, IMMUTABILITY & STATE-MACHINE TRIGGERS
-- ----------------------------------------------------------------------------
create or replace function public.enforce_case_version_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  approver_valid boolean;
  secrets_exist boolean;
begin
  -- Block direct INSERT as approved or archived
  if tg_op = 'INSERT' and new.status in ('approved', 'archived') then
    raise exception 'Case versions must start in draft or pending_review before approval';
  end if;

  -- Enforce DELETE lock on approved/archived versions
  if tg_op = 'DELETE' then
    if old.status in ('approved', 'archived') then
      raise exception 'Cannot delete an approved or archived case version';
    end if;
    return old;
  end if;

  -- Enforce full immutability once approved/archived (only approved -> archived status change allowed)
  if tg_op = 'UPDATE' and old.status in ('approved', 'archived') then
    if not (old.status = 'approved' and new.status = 'archived') then
      raise exception 'Approved or archived versions are immutable; create a new version';
    end if;
    if (new.case_id is distinct from old.case_id)
       or (new.version_num is distinct from old.version_num)
       or (new.title is distinct from old.title)
       or (new.chief_complaint is distinct from old.chief_complaint)
       or (new.patient_display_name is distinct from old.patient_display_name)
       or (new.patient_age is distinct from old.patient_age)
       or (new.patient_gender is distinct from old.patient_gender)
       or (new.avatar_glb_path is distinct from old.avatar_glb_path)
       or (new.approved_by is distinct from old.approved_by)
       or (new.approved_at is distinct from old.approved_at)
       or (new.created_by is distinct from old.created_by)
       or (new.created_at is distinct from old.created_at) then
      raise exception 'Cannot modify any metadata column of an approved case version';
    end if;
    return new;
  end if;

  -- Enforce pending_review -> approved gate with independent medical approver + existing secrets
  if new.status = 'approved' then
    if tg_op = 'UPDATE' and old.status <> 'pending_review' then
      raise exception 'Case version must be in pending_review before approval';
    end if;
    if new.approved_by is null then
      raise exception 'approved_by user ID is required';
    end if;
    if new.approved_by = new.created_by then
      raise exception 'Self-approval is forbidden; a different medical approver must sign off';
    end if;

    select exists (
      select 1
      from public.profiles
      where id = new.approved_by
        and role = 'faculty'
        and is_medical_approver = true
    ) into approver_valid;

    if not approver_valid then
      raise exception 'Only verified medical approvers (faculty + is_medical_approver) can approve cases';
    end if;

    select exists (
      select 1
      from public.case_version_secrets
      where case_version_id = new.id
    ) into secrets_exist;

    if not secrets_exist then
      raise exception 'Cannot approve a case version without a matching case_version_secrets row';
    end if;

    if new.approved_at is null then
      new.approved_at := now();
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_enforce_case_version_rules
  before insert or update or delete on public.case_versions
  for each row execute function public.enforce_case_version_rules();

-- Protect secrets across INSERT, UPDATE (blocking case_version_id repointing), and DELETE
create or replace function public.enforce_case_secrets_immutability()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  target_version_id uuid;
  parent_status text;
begin
  if tg_op = 'UPDATE' and new.case_version_id is distinct from old.case_version_id then
    raise exception 'Cannot reassign case_version_secrets to a different case_version_id';
  end if;

  if tg_op = 'INSERT' then
    target_version_id := new.case_version_id;
  else
    target_version_id := old.case_version_id;
  end if;

  select status into parent_status
  from public.case_versions
  where id = target_version_id;

  if parent_status in ('approved', 'archived') then
    raise exception 'Cannot modify clinical secrets for an approved or archived case version';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_enforce_case_secrets_immutability
  before insert or update or delete on public.case_version_secrets
  for each row execute function public.enforce_case_secrets_immutability();

-- Enforce valid assignment target (approved version, student assignee, faculty assigner)
create or replace function public.enforce_case_assignment_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.case_versions where id = new.case_version_id and status = 'approved'
  ) then
    raise exception 'Only approved case versions can be assigned to students';
  end if;

  if not exists (
    select 1 from public.profiles where id = new.student_id and role = 'student'
  ) then
    raise exception 'case_assignments.student_id must reference a student profile';
  end if;

  if not exists (
    select 1 from public.profiles where id = new.assigned_by and role = 'faculty'
  ) then
    raise exception 'case_assignments.assigned_by must reference a faculty profile';
  end if;

  return new;
end;
$$;

create trigger trg_enforce_case_assignment_rules
  before insert or update on public.case_assignments
  for each row execute function public.enforce_case_assignment_rules();

-- Enforce valid assignment link on simulation_sessions (when provided)
create or replace function public.enforce_session_assignment_match()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.case_versions where id = new.case_version_id and status = 'approved'
  ) and tg_op = 'INSERT' then
    raise exception 'Simulation sessions can only start on approved case versions';
  end if;

  if new.assignment_id is not null then
    if not exists (
      select 1
      from public.case_assignments a
      where a.id = new.assignment_id
        and a.student_id = new.student_id
        and a.case_version_id = new.case_version_id
    ) then
      raise exception 'assignment_id does not match session student_id and case_version_id';
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_enforce_session_assignment_match
  before insert or update of student_id, case_version_id, assignment_id on public.simulation_sessions
  for each row execute function public.enforce_session_assignment_match();

-- Lock submitted/graded consultation attempts while still allowing grading worker status updates
create or replace function public.enforce_session_lock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status in ('submitted', 'graded') then
    if (new.student_id is distinct from old.student_id)
       or (new.case_version_id is distinct from old.case_version_id)
       or (new.assignment_id is distinct from old.assignment_id)
       or (new.mode is distinct from old.mode)
       or (new.started_at is distinct from old.started_at)
       or (new.submitted_diagnosis is distinct from old.submitted_diagnosis)
       or (new.submitted_differential is distinct from old.submitted_differential)
       or (new.submitted_management is distinct from old.submitted_management)
       or (new.submitted_at is distinct from old.submitted_at) then
      raise exception 'Submitted consultation attempt is locked';
    end if;

    if old.status = 'submitted' and new.status not in ('submitted', 'graded') then
      raise exception 'Submitted session cannot revert to active or abandoned';
    end if;

    if old.status = 'graded' and new.status <> 'graded' then
      raise exception 'Graded session cannot be reverted';
    end if;
  end if;

  if old.status = 'abandoned' and new.status <> 'abandoned' then
    raise exception 'Abandoned session cannot be reopened';
  end if;

  return new;
end;
$$;

create trigger trg_enforce_session_lock
  before update on public.simulation_sessions
  for each row execute function public.enforce_session_lock();

-- Append-only transcripts & events while session is active
create or replace function public.enforce_active_session_append()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.simulation_sessions where id = new.session_id and status = 'active'
  ) then
    raise exception 'Cannot append evidence to a non-active session';
  end if;
  return new;
end;
$$;

create trigger trg_transcript_active_only
  before insert on public.session_transcripts
  for each row execute function public.enforce_active_session_append();

create trigger trg_event_active_only
  before insert on public.session_events
  for each row execute function public.enforce_active_session_append();

-- Preserve every original AI assessment field; only final_overall_score can update
create or replace function public.preserve_original_ai_scores()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id is distinct from old.id)
     or (new.session_id is distinct from old.session_id)
     or (new.ai_rubric_scores_json is distinct from old.ai_rubric_scores_json)
     or (new.deterministic_score is distinct from old.deterministic_score)
     or (new.ai_overall_score is distinct from old.ai_overall_score)
     or (new.evidence_citations_json is distinct from old.evidence_citations_json)
     or (new.feedback_summary is distinct from old.feedback_summary)
     or (new.grading_model_version is distinct from old.grading_model_version)
     or (new.created_at is distinct from old.created_at) then
    raise exception 'Original AI scores and citations are immutable; insert a faculty override instead';
  end if;
  return new;
end;
$$;

create trigger trg_preserve_original_ai_scores
  before update on public.assessment_reports
  for each row execute function public.preserve_original_ai_scores();

-- Ensure only faculty can record criterion overrides
create or replace function public.enforce_override_faculty()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles where id = new.overridden_by and role = 'faculty'
  ) then
    raise exception 'Only faculty profiles can insert criterion overrides';
  end if;
  return new;
end;
$$;

create trigger trg_enforce_override_faculty
  before insert or update on public.assessment_criterion_overrides
  for each row execute function public.enforce_override_faculty();

-- ----------------------------------------------------------------------------
-- 5. ATOMIC GRADING COMPLETION RPC (Server-only / service_role)
-- ----------------------------------------------------------------------------
create or replace function public.complete_session_grading(
  p_session_id uuid,
  p_ai_rubric_scores_json jsonb,
  p_deterministic_score numeric,
  p_ai_overall_score numeric,
  p_evidence_citations_json jsonb,
  p_feedback_summary text,
  p_grading_model_version text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report_id uuid;
begin
  insert into public.assessment_reports (
    session_id,
    ai_rubric_scores_json,
    deterministic_score,
    ai_overall_score,
    final_overall_score,
    evidence_citations_json,
    feedback_summary,
    grading_model_version
  ) values (
    p_session_id,
    p_ai_rubric_scores_json,
    p_deterministic_score,
    p_ai_overall_score,
    p_ai_overall_score,
    p_evidence_citations_json,
    p_feedback_summary,
    p_grading_model_version
  )
  returning id into v_report_id;

  update public.simulation_sessions
  set
    status = 'graded',
    grading_status = 'completed',
    grading_error = null,
    graded_at = now()
  where id = p_session_id
    and status = 'submitted';

  if not found then
    raise exception 'Session % is not in submitted state', p_session_id;
  end if;

  return v_report_id;
end;
$$;

revoke all on function public.complete_session_grading(
  uuid, jsonb, numeric, numeric, jsonb, text, text
) from public, anon, authenticated;

grant execute on function public.complete_session_grading(
  uuid, jsonb, numeric, numeric, jsonb, text, text
) to service_role;

-- ----------------------------------------------------------------------------
-- 6. PERFORMANCE INDEXES
-- ----------------------------------------------------------------------------
create index if not exists idx_case_versions_case_status
  on public.case_versions (case_id, status);
create index if not exists idx_case_assignments_student
  on public.case_assignments (student_id, due_at);
create index if not exists idx_simulation_sessions_student_status
  on public.simulation_sessions (student_id, status, started_at desc);
create index if not exists idx_simulation_sessions_grading_queue
  on public.simulation_sessions (grading_status, submitted_at)
  where status = 'submitted';
create index if not exists idx_session_transcripts_session_turn
  on public.session_transcripts (session_id, turn_index);
create index if not exists idx_session_events_session_type
  on public.session_events (session_id, event_type);
create index if not exists idx_overrides_report_criterion_latest
  on public.assessment_criterion_overrides (report_id, criterion_key, created_at desc);

-- ----------------------------------------------------------------------------
-- 7. PRIVILEGE HARDENING & ROW LEVEL SECURITY (CLIENT READ-ONLY)
-- ----------------------------------------------------------------------------
revoke all on table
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
from anon, authenticated;

grant select on table
  public.profiles,
  public.clinical_cases,
  public.case_versions,
  public.case_assignments,
  public.simulation_sessions,
  public.session_transcripts,
  public.session_events,
  public.assessment_reports,
  public.assessment_criterion_overrides
to authenticated;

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

alter table public.profiles enable row level security;
alter table public.clinical_cases enable row level security;
alter table public.case_versions enable row level security;
alter table public.case_version_secrets enable row level security;
alter table public.case_assignments enable row level security;
alter table public.simulation_sessions enable row level security;
alter table public.session_transcripts enable row level security;
alter table public.session_events enable row level security;
alter table public.assessment_reports enable row level security;
alter table public.assessment_criterion_overrides enable row level security;

create policy "profiles_select" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_faculty()));

create policy "clinical_cases_select" on public.clinical_cases
  for select to authenticated
  using (
    (select public.is_faculty())
    or exists (
      select 1
      from public.case_versions v
      where v.case_id = clinical_cases.id
        and v.status = 'approved'
    )
  );

create policy "case_versions_select" on public.case_versions
  for select to authenticated
  using (status = 'approved' or (select public.is_faculty()));

create policy "assignments_select" on public.case_assignments
  for select to authenticated
  using (student_id = (select auth.uid()) or (select public.is_faculty()));

create policy "sessions_select" on public.simulation_sessions
  for select to authenticated
  using (student_id = (select auth.uid()) or (select public.is_faculty()));

create policy "transcripts_select" on public.session_transcripts
  for select to authenticated
  using (
    (select public.is_faculty())
    or exists (
      select 1
      from public.simulation_sessions s
      where s.id = session_transcripts.session_id
        and s.student_id = (select auth.uid())
    )
  );

create policy "events_select" on public.session_events
  for select to authenticated
  using (
    (select public.is_faculty())
    or exists (
      select 1
      from public.simulation_sessions s
      where s.id = session_events.session_id
        and s.student_id = (select auth.uid())
    )
  );

create policy "reports_select" on public.assessment_reports
  for select to authenticated
  using (
    (select public.is_faculty())
    or exists (
      select 1
      from public.simulation_sessions s
      where s.id = assessment_reports.session_id
        and s.student_id = (select auth.uid())
    )
  );

create policy "overrides_select" on public.assessment_criterion_overrides
  for select to authenticated
  using (
    (select public.is_faculty())
    or exists (
      select 1
      from public.assessment_reports r
      join public.simulation_sessions s on s.id = r.session_id
      where r.id = assessment_criterion_overrides.report_id
        and s.student_id = (select auth.uid())
    )
  );
