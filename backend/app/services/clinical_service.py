from __future__ import annotations

from typing import Any

from fastapi import HTTPException, status

from app.core.supabase_admin import SupabaseAdminClient


async def get_owned_session(
    admin: SupabaseAdminClient,
    session_id: str,
    user_id: str,
    *,
    allow_faculty: bool = False,
    user_role: str = "student",
) -> dict[str, Any]:
    res = await admin.rest(
        "GET",
        "simulation_sessions",
        params={"id": f"eq.{session_id}", "select": "*"},
    )
    if res.status_code != 200 or not res.json():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    session = res.json()[0]
    if session["student_id"] != user_id and not (allow_faculty and user_role == "faculty"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not session owner")
    return session


async def get_case_secrets(admin: SupabaseAdminClient, case_version_id: str) -> dict[str, Any]:
    res = await admin.rest(
        "GET",
        "case_version_secrets",
        params={"case_version_id": f"eq.{case_version_id}", "select": "*"},
    )
    if res.status_code != 200 or not res.json():
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Case clinical secrets missing",
        )
    return res.json()[0]


def build_sanitized_manifests(secrets: dict[str, Any]) -> dict[str, list[dict[str, str]]]:
    exams = secrets.get("examinations_json", {})
    labs = secrets.get("investigations_json", {})
    return {
        "available_exams": [
            {"key": k, "label": v.get("label", k.replace("_", " ").title())}
            for k, v in exams.items()
        ],
        "available_investigations": [
            {
                "key": k,
                "label": v.get("label", k.replace("_", " ")),
                "cost_tier": str(v.get("cost_tier", "medium")),
            }
            for k, v in labs.items()
        ],
    }
