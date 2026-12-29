"""Idempotent Case 1 & demo account seeder for AirPatient XR."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

from app.core.supabase_admin import SupabaseAdminClient

CASE1_PATH = (
    Path(__file__).resolve().parents[3]
    / "supabase"
    / "seed"
    / "cases"
    / "case_01_abdominal_pain.json"
)


async def ensure_profile(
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
        prof = await admin.rest("GET", "profiles", params={"email": f"eq.{email}", "select": "id"})
        if prof.status_code != 200 or not prof.json():
            raise RuntimeError(f"Could not create or find {email}: {res.text}")
        user_id = prof.json()[0]["id"]
        await admin.auth_admin("PUT", f"users/{user_id}", json={"password": password})

    patch = await admin.rest(
        "PATCH",
        "profiles",
        params={"id": f"eq.{user_id}"},
        json={"role": role, "is_medical_approver": is_medical_approver, "full_name": full_name},
    )
    if patch.status_code not in (200, 204):
        raise RuntimeError(f"Could not set role for {email}: {patch.text}")
    return user_id


async def seed_demo_data() -> dict[str, str]:
    admin = SupabaseAdminClient()
    demo_pw = "AirPatientDemo#2026"

    student_id = await ensure_profile(
        admin, "student@airpatient.test", demo_pw, "Rohan Verma (MBBS)", "student", False
    )
    author_id = await ensure_profile(
        admin, "author@airpatient.test", demo_pw, "Dr. Kavita Rao (Faculty)", "faculty", False
    )
    approver_id = await ensure_profile(
        admin,
        "approver@airpatient.test",
        demo_pw,
        "Dr. Arvind Menon (Approver)",
        "faculty",
        True,
    )

    case_data = json.loads(CASE1_PATH.read_text(encoding="utf-8"))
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
            return {
                "case_id": case_id,
                "case_version_id": ver_res.json()[0]["id"],
                "student_id": student_id,
                "author_id": author_id,
                "approver_id": approver_id,
            }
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
            raise RuntimeError(f"Failed creating clinical_case: {r_case.text}")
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
        raise RuntimeError(f"Failed creating case_version: {r_ver.text}")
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
        raise RuntimeError(f"Failed inserting case_version_secrets: {r_sec.text}")

    r_app = await admin.rest(
        "PATCH",
        "case_versions",
        params={"id": f"eq.{version_id}"},
        json={"status": "approved", "approved_by": approver_id},
    )
    if r_app.status_code not in (200, 204):
        raise RuntimeError(f"Failed approving Case 1: {r_app.text}")

    return {
        "case_id": case_id,
        "case_version_id": version_id,
        "student_id": student_id,
        "author_id": author_id,
        "approver_id": approver_id,
    }


if __name__ == "__main__":
    result = asyncio.run(seed_demo_data())
    print("Seeded Case 1 & demo accounts:", json.dumps(result, indent=2))
