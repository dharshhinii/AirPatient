"""Idempotent seeder for all 5 clinical cases, demo accounts, and 1 graded demo attempt."""

from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime
from pathlib import Path

from app.core.supabase_admin import SupabaseAdminClient
from app.services.grader import run_hybrid_grading
from app.services.seed_case1 import ensure_profile

CASES_DIR = Path(__file__).resolve().parents[3] / "supabase" / "seed" / "cases"


async def _seed_single_case(
    admin: SupabaseAdminClient,
    case_path: Path,
    author_id: str,
    approver_id: str,
) -> dict[str, str]:
    case_data = json.loads(case_path.read_text(encoding="utf-8"))
    slug = case_data["slug"]

    existing = await admin.rest(
        "GET", "clinical_cases", params={"slug": f"eq.{slug}", "select": "id"}
    )
    if existing.status_code == 200 and existing.json():
        case_id = existing.json()[0]["id"]
        ver_res = await admin.rest(
            "GET",
            "case_versions",
            params={"case_id": f"eq.{case_id}", "status": "eq.approved", "select": "id"},
        )
        if ver_res.status_code == 200 and ver_res.json():
            return {"slug": slug, "case_version_id": ver_res.json()[0]["id"]}
    else:
        r_case = await admin.rest(
            "POST",
            "clinical_cases",
            json={
                "slug": slug,
                "category": case_data["category"],
                "created_by": author_id,
            },
            prefer="return=representation",
        )
        if r_case.status_code != 201:
            raise RuntimeError(f"Failed creating {slug}: {r_case.text}")
        case_id = r_case.json()[0]["id"]

    r_ver = await admin.rest(
        "POST",
        "case_versions",
        json={
            "case_id": case_id,
            "version_num": case_data["version_num"],
            "title": case_data["title"],
            "chief_complaint": case_data["chief_complaint"],
            "patient_display_name": case_data["patient_display_name"],
            "patient_age": case_data["patient_age"],
            "patient_gender": case_data["patient_gender"],
            "avatar_glb_path": case_data["avatar_glb_path"],
            "status": "pending_review",
            "created_by": author_id,
        },
        prefer="return=representation",
    )
    if r_ver.status_code != 201:
        raise RuntimeError(f"Failed creating version for {slug}: {r_ver.text}")
    version_id = r_ver.json()[0]["id"]

    r_sec = await admin.rest(
        "POST",
        "case_version_secrets",
        json={
            "case_version_id": version_id,
            "patient_profile_json": case_data["patient_profile_json"],
            "examinations_json": case_data["examinations_json"],
            "investigations_json": case_data["investigations_json"],
            "rubric_json": case_data["rubric_json"],
        },
    )
    if r_sec.status_code != 201:
        raise RuntimeError(f"Failed inserting secrets for {slug}: {r_sec.text}")

    r_app = await admin.rest(
        "PATCH",
        "case_versions",
        params={"id": f"eq.{version_id}"},
        json={"status": "approved", "approved_by": approver_id},
    )
    if r_app.status_code not in (200, 204):
        raise RuntimeError(f"Failed approving {slug}: {r_app.text}")

    return {"slug": slug, "case_version_id": version_id}


async def _ensure_sample_graded_attempt(
    admin: SupabaseAdminClient, student_id: str, case_version_id: str
) -> str | None:
    existing = await admin.rest(
        "GET",
        "simulation_sessions",
        params={
            "student_id": f"eq.{student_id}",
            "status": "eq.graded",
            "select": "id",
            "limit": "1",
        },
    )
    if existing.status_code == 200 and existing.json():
        return existing.json()[0]["id"]

    r_sess = await admin.rest(
        "POST",
        "simulation_sessions",
        json={
            "student_id": student_id,
            "case_version_id": case_version_id,
            "mode": "web3d",
            "status": "active",
        },
        prefer="return=representation",
    )
    if r_sess.status_code != 201:
        return None
    sid = r_sess.json()[0]["id"]

    turns = [
        ("patient", "text", "Doctor, I have had a really sharp pain in the lower right side of my stomach since last night.", "anxious", "guarding_abdomen"),
        ("student", "voice", "When did the pain start, and did it begin somewhere else before moving?", None, None),
        ("patient", "voice", "Started as a dull ache around my belly button 18 hours ago and moved to the lower right side 6 hours ago.", "wince", "guarding_abdomen"),
        ("student", "voice", "Does coughing or walking make it worse, and do you have nausea, fever, or urinary burning?", None, None),
        ("patient", "voice", "Worse when coughing or walking. I felt nauseous this morning with mild fever, but no burning urination.", "wince", "guarding_abdomen"),
    ]
    for idx, (spk, ch, txt, emo, pos) in enumerate(turns):
        await admin.rest(
            "POST",
            "session_transcripts",
            json={
                "session_id": sid,
                "turn_index": idx,
                "speaker": spk,
                "input_channel": ch,
                "content": txt,
                "emotion_tag": emo,
                "posture_tag": pos,
            },
        )

    events = [
        ("vitals_requested", "vitals", True),
        ("auscultation_played", "heart_sounds", True),
        ("physical_exam_requested", "abdomen_palpation", True),
        ("physical_exam_requested", "rovsing_sign", True),
        ("investigation_ordered", "CBC", True),
        ("investigation_ordered", "USG_Abdomen", True),
    ]
    for ev_type, item_key, app in events:
        await admin.rest(
            "POST",
            "session_events",
            json={
                "session_id": sid,
                "event_type": ev_type,
                "item_key": item_key,
                "was_appropriate": app,
            },
        )

    await admin.rest(
        "PATCH",
        "simulation_sessions",
        params={"id": f"eq.{sid}"},
        json={
            "status": "submitted",
            "grading_status": "processing",
            "grading_attempts": 1,
            "submitted_diagnosis": "Acute Appendicitis",
            "submitted_differential": "Mesenteric lymphadenitis, Right ureteric colic",
            "submitted_management": "Keep NPO, IV isotonic fluids, appropriate analgesia, urgent general surgery consult for appendectomy.",
            "submitted_at": datetime.now(UTC).isoformat(),
        },
    )
    await run_hybrid_grading(admin, sid)
    return sid


async def seed_all() -> dict[str, object]:
    admin = SupabaseAdminClient()
    demo_pw = "AirPatientDemo#2026"

    student_id = await ensure_profile(
        admin, "student@airpatient.test", demo_pw, "Rohan Verma (MBBS)", "student", False
    )
    author_id = await ensure_profile(
        admin, "author@airpatient.test", demo_pw, "Dr. Kavita Rao (Faculty)", "faculty", False
    )
    approver_id = await ensure_profile(
        admin, "approver@airpatient.test", demo_pw, "Dr. Arvind Menon (Approver)", "faculty", True
    )

    seeded_cases = []
    for path in sorted(CASES_DIR.glob("case_*.json")):
        seeded_cases.append(await _seed_single_case(admin, path, author_id, approver_id))

    sample_session = None
    if seeded_cases:
        sample_session = await _ensure_sample_graded_attempt(
            admin, student_id, seeded_cases[0]["case_version_id"]
        )

    return {
        "cases": seeded_cases,
        "sample_graded_session_id": sample_session,
        "student_id": student_id,
    }


if __name__ == "__main__":
    print(json.dumps(asyncio.run(seed_all()), indent=2))
