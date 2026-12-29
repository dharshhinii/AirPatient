"""Mandatory Step 3 Security Smoke Tests against live Supabase PostgreSQL + RLS.

Tests skip automatically in CI when live Supabase credentials are not configured.
When live credentials exist in backend/.env + frontend/.env.local, this suite
verifies all zero-trust database, trigger, RLS, RPC, and storage invariants.
"""

from __future__ import annotations

import os
import uuid
from pathlib import Path

import httpx
import pytest

from app.core.config import get_settings
from app.core.supabase_admin import SupabaseAdminClient


def _load_publishable_key() -> str:
    env_key = os.getenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "")
    if env_key.startswith("sb_publishable_"):
        return env_key
    fe_env = Path(__file__).resolve().parents[2] / "frontend" / ".env.local"
    if fe_env.exists():
        for line in fe_env.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="):
                val = line.split("=", 1)[1].strip()
                if val.startswith("sb_publishable_"):
                    return val
    return ""


SETTINGS = get_settings()
PUBLISHABLE_KEY = _load_publishable_key()
HAS_LIVE_ENV = SETTINGS.has_live_supabase and PUBLISHABLE_KEY.startswith("sb_publishable_")

pytestmark = pytest.mark.skipif(
    not HAS_LIVE_ENV,
    reason="Live Supabase credentials not configured (expected in CI without secrets).",
)


async def _ensure_user(
    admin: SupabaseAdminClient,
    email: str,
    password: str,
    full_name: str,
    role: str,
    is_medical_approver: bool,
) -> str:
    res = await admin.auth_admin(
        "POST",
        "users",
        json={
            "email": email,
            "password": password,
            "email_confirm": True,
            "user_metadata": {"full_name": full_name},
        },
    )
    if res.status_code in (200, 201):
        user_id = res.json()["id"]
    else:
        prof = await admin.rest(
            "GET",
            "profiles",
            params={"email": f"eq.{email}", "select": "id"},
        )
        assert prof.status_code == 200 and prof.json(), (
            f"Failed creating/finding {email}: {res.text}"
        )
        user_id = prof.json()[0]["id"]
        upd = await admin.auth_admin("PUT", f"users/{user_id}", json={"password": password})
        assert upd.status_code == 200, upd.text

    patch = await admin.rest(
        "PATCH",
        "profiles",
        params={"id": f"eq.{user_id}"},
        json={"role": role, "is_medical_approver": is_medical_approver, "full_name": full_name},
    )
    assert patch.status_code in (200, 204), f"Failed updating profile role: {patch.text}"
    return user_id


async def _sign_in(email: str, password: str) -> str:
    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.post(
            f"{SETTINGS.supabase_url.rstrip('/')}/auth/v1/token",
            params={"grant_type": "password"},
            headers={"apikey": PUBLISHABLE_KEY, "Content-Type": "application/json"},
            json={"email": email, "password": password},
        )
    assert res.status_code == 200, f"Login failed for {email}: {res.text}"
    return res.json()["access_token"]


async def _client_rest(
    method: str,
    path: str,
    jwt: str,
    *,
    json: dict | None = None,
    params: dict[str, str] | None = None,
) -> httpx.Response:
    async with httpx.AsyncClient(timeout=20.0) as client:
        return await client.request(
            method,
            f"{SETTINGS.supabase_url.rstrip('/')}/rest/v1/{path.lstrip('/')}",
            headers={
                "apikey": PUBLISHABLE_KEY,
                "Authorization": f"Bearer {jwt}",
                "Content-Type": "application/json",
            },
            json=json,
            params=params,
        )


@pytest.mark.asyncio
async def test_security_smoke_suite() -> None:
    admin = SupabaseAdminClient()
    pw = "SmokeTest#AirPatient2026!"

    student_id = await _ensure_user(
        admin, "smoke_student@airpatient.test", pw, "Smoke Student", "student", False
    )
    author_id = await _ensure_user(
        admin, "smoke_author@airpatient.test", pw, "Smoke Author", "faculty", False
    )
    approver_id = await _ensure_user(
        admin, "smoke_approver@airpatient.test", pw, "Smoke Approver", "faculty", True
    )

    student_jwt = await _sign_in("smoke_student@airpatient.test", pw)
    slug_approved = "smoke-test-approved-case"
    slug_draft = f"smoke-draft-{uuid.uuid4().hex[:8]}"

    draft_case_id: str | None = None
    created_session_ids: list[str] = []

    try:
        # 1. Create a temporary draft case (cleaned up in finally)
        r_draft_case = await admin.rest(
            "POST",
            "clinical_cases",
            json={"slug": slug_draft, "category": "abdominal_pain", "created_by": author_id},
            prefer="return=representation",
        )
        assert r_draft_case.status_code == 201, r_draft_case.text
        draft_case_id = r_draft_case.json()[0]["id"]

        r_draft_ver = await admin.rest(
            "POST",
            "case_versions",
            json={
                "case_id": draft_case_id,
                "version_num": 1,
                "title": "Smoke Draft Case",
                "chief_complaint": "Fever",
                "patient_display_name": "Draft Patient",
                "patient_age": 30,
                "patient_gender": "Female",
                "avatar_glb_path": "avatars/default.glb",
                "status": "draft",
                "created_by": author_id,
            },
            prefer="return=representation",
        )
        assert r_draft_ver.status_code == 201, r_draft_ver.text
        draft_ver_id = r_draft_ver.json()[0]["id"]

        # Self-approval test on draft version: approver creates v2 and tries approving own work
        r_self_ver = await admin.rest(
            "POST",
            "case_versions",
            json={
                "case_id": draft_case_id,
                "version_num": 2,
                "title": "Self Approval Attempt",
                "chief_complaint": "Fever",
                "patient_display_name": "Draft Patient",
                "patient_age": 30,
                "patient_gender": "Female",
                "avatar_glb_path": "avatars/default.glb",
                "status": "pending_review",
                "created_by": approver_id,
            },
            prefer="return=representation",
        )
        assert r_self_ver.status_code == 201, r_self_ver.text
        self_ver_id = r_self_ver.json()[0]["id"]
        await admin.rest(
            "POST",
            "case_version_secrets",
            json={
                "case_version_id": self_ver_id,
                "patient_profile_json": {"persona_name": "Self"},
                "examinations_json": {},
                "investigations_json": {},
                "rubric_json": {},
            },
        )
        r_self_app = await admin.rest(
            "PATCH",
            "case_versions",
            params={"id": f"eq.{self_ver_id}"},
            json={"status": "approved", "approved_by": approver_id},
        )
        assert r_self_app.status_code >= 400, "Self-approval should be blocked by trigger"

        # 2. Reuse or create deterministic approved smoke case
        r_existing = await admin.rest(
            "GET", "clinical_cases", params={"slug": f"eq.{slug_approved}", "select": "id"}
        )
        assert r_existing.status_code == 200, r_existing.text
        if r_existing.json():
            app_case_id = r_existing.json()[0]["id"]
            r_existing_ver = await admin.rest(
                "GET",
                "case_versions",
                params={"case_id": f"eq.{app_case_id}", "status": "eq.approved", "select": "id"},
            )
            assert r_existing_ver.status_code == 200 and r_existing_ver.json()
            app_ver_id = r_existing_ver.json()[0]["id"]
        else:
            r_app_case = await admin.rest(
                "POST",
                "clinical_cases",
                json={"slug": slug_approved, "category": "abdominal_pain", "created_by": author_id},
                prefer="return=representation",
            )
            assert r_app_case.status_code == 201, r_app_case.text
            app_case_id = r_app_case.json()[0]["id"]

            # Direct INSERT as approved must be blocked
            r_direct_approve = await admin.rest(
                "POST",
                "case_versions",
                json={
                    "case_id": app_case_id,
                    "version_num": 1,
                    "title": "Bypass Attempt",
                    "chief_complaint": "Pain",
                    "patient_display_name": "Test",
                    "patient_age": 24,
                    "patient_gender": "Male",
                    "avatar_glb_path": "avatars/default.glb",
                    "status": "approved",
                    "approved_by": approver_id,
                    "created_by": author_id,
                },
            )
            assert r_direct_approve.status_code >= 400

            r_ver = await admin.rest(
                "POST",
                "case_versions",
                json={
                    "case_id": app_case_id,
                    "version_num": 1,
                    "title": "Smoke Approved Case",
                    "chief_complaint": "Right lower quadrant pain",
                    "patient_display_name": "Arjun Smoke",
                    "patient_age": 24,
                    "patient_gender": "Male",
                    "avatar_glb_path": "avatars/arjun.glb",
                    "status": "pending_review",
                    "created_by": author_id,
                },
                prefer="return=representation",
            )
            assert r_ver.status_code == 201, r_ver.text
            app_ver_id = r_ver.json()[0]["id"]

            r_sec = await admin.rest(
                "POST",
                "case_version_secrets",
                json={
                    "case_version_id": app_ver_id,
                    "patient_profile_json": {"persona_name": "Arjun"},
                    "examinations_json": {"vitals": {"hr": "104 bpm"}},
                    "investigations_json": {"CBC": {"result": "WBC 14800", "appropriate": True}},
                    "rubric_json": {"expected_primary_diagnosis": "Acute Appendicitis"},
                },
            )
            assert r_sec.status_code == 201, r_sec.text

            # Non-approver faculty cannot approve
            r_bad_app = await admin.rest(
                "PATCH",
                "case_versions",
                params={"id": f"eq.{app_ver_id}"},
                json={"status": "approved", "approved_by": author_id},
            )
            assert r_bad_app.status_code >= 400

            # Approver approves author's pending_review version -> succeeds
            r_good_app = await admin.rest(
                "PATCH",
                "case_versions",
                params={"id": f"eq.{app_ver_id}"},
                json={"status": "approved", "approved_by": approver_id},
            )
            assert r_good_app.status_code in (200, 204), r_good_app.text

        # TEST 5: Cannot mutate or repoint secrets of an approved version
        r_repoint = await admin.rest(
            "PATCH",
            "case_version_secrets",
            params={"case_version_id": f"eq.{app_ver_id}"},
            json={"case_version_id": draft_ver_id},
        )
        assert r_repoint.status_code >= 400

        # TEST 1: Student + sb_publishable_ CANNOT read case_version_secrets
        r_leak = await _client_rest("GET", "case_version_secrets", student_jwt, params={"select": "*"})
        assert r_leak.status_code in (401, 403), (
            f"Expected 401/403, got {r_leak.status_code}: {r_leak.text}"
        )

        # TEST 7: Student CAN read approved clinical_cases, CANNOT read draft clinical_cases
        r_cases = await _client_rest(
            "GET", "clinical_cases", student_jwt, params={"select": "id,slug"}
        )
        assert r_cases.status_code == 200, r_cases.text
        visible_slugs = {row["slug"] for row in r_cases.json()}
        assert slug_approved in visible_slugs
        assert slug_draft not in visible_slugs

        # TEST 3: Student cannot escalate role via auth.updateUser metadata
        async with httpx.AsyncClient(timeout=20.0) as client:
            r_meta = await client.put(
                f"{SETTINGS.supabase_url.rstrip('/')}/auth/v1/user",
                headers={
                    "apikey": PUBLISHABLE_KEY,
                    "Authorization": f"Bearer {student_jwt}",
                    "Content-Type": "application/json",
                },
                json={"data": {"role": "faculty", "is_medical_approver": True}},
            )
        assert r_meta.status_code == 200, r_meta.text
        r_prof = await admin.rest("GET", "profiles", params={"id": f"eq.{student_id}"})
        assert r_prof.json()[0]["role"] == "student"
        assert r_prof.json()[0]["is_medical_approver"] is False

        # Start a session as backend admin and verify TEST 2 & TEST 6
        r_sess = await admin.rest(
            "POST",
            "simulation_sessions",
            json={"student_id": student_id, "case_version_id": app_ver_id, "mode": "web3d"},
            prefer="return=representation",
        )
        assert r_sess.status_code == 201, r_sess.text
        session_id = r_sess.json()[0]["id"]
        created_session_ids.append(session_id)

        # TEST 2: Student cannot forge transcript directly
        r_forge_tx = await _client_rest(
            "POST",
            "session_transcripts",
            student_jwt,
            json={
                "session_id": session_id,
                "turn_index": 0,
                "speaker": "student",
                "input_channel": "text",
                "content": "Forged turn",
            },
        )
        assert r_forge_tx.status_code in (401, 403)

        # Submit session
        r_sub = await admin.rest(
            "PATCH",
            "simulation_sessions",
            params={"id": f"eq.{session_id}"},
            json={
                "status": "submitted",
                "grading_status": "pending",
                "submitted_diagnosis": "Acute Appendicitis",
                "submitted_differential": "Mesenteric lymphadenitis",
                "submitted_management": "NPO, IV fluids, urgent surgical consult",
                "submitted_at": "2026-12-29T12:00:00Z",
            },
        )
        assert r_sub.status_code in (200, 204), r_sub.text

        # TEST 6: Post-submit session rejects mutation, reversion, and late transcript insert
        r_mut = await admin.rest(
            "PATCH",
            "simulation_sessions",
            params={"id": f"eq.{session_id}"},
            json={"submitted_differential": "Changed after submit"},
        )
        assert r_mut.status_code >= 400

        r_rev = await admin.rest(
            "PATCH",
            "simulation_sessions",
            params={"id": f"eq.{session_id}"},
            json={"status": "active"},
        )
        assert r_rev.status_code >= 400

        r_late_tx = await admin.rest(
            "POST",
            "session_transcripts",
            json={
                "session_id": session_id,
                "turn_index": 1,
                "speaker": "student",
                "input_channel": "text",
                "content": "Late evidence",
            },
        )
        assert r_late_tx.status_code >= 400

        # Atomic grading RPC transitions submitted -> graded cleanly
        r_rpc = await admin.rpc(
            "complete_session_grading",
            {
                "p_session_id": session_id,
                "p_ai_rubric_scores_json": {"medical_history": 85},
                "p_deterministic_score": 90.0,
                "p_ai_overall_score": 87.5,
                "p_evidence_citations_json": [],
                "p_feedback_summary": "Smoke test evaluation.",
                "p_grading_model_version": "smoke-test-v1",
            },
        )
        assert r_rpc.status_code in (200, 201), r_rpc.text

        # Private clinical-assets bucket rejects student listing
        async with httpx.AsyncClient(timeout=20.0) as client:
            r_priv = await client.post(
                f"{SETTINGS.supabase_url.rstrip('/')}/storage/v1/object/list/clinical-assets",
                headers={
                    "apikey": PUBLISHABLE_KEY,
                    "Authorization": f"Bearer {student_jwt}",
                    "Content-Type": "application/json",
                },
                json={"prefix": ""},
            )
        assert r_priv.status_code in (400, 401, 403, 404) or r_priv.json() == []

    finally:
        for sid in created_session_ids:
            await admin.rest("DELETE", "simulation_sessions", params={"id": f"eq.{sid}"})
        if draft_case_id:
            await admin.rest("DELETE", "clinical_cases", params={"id": f"eq.{draft_case_id}"})
