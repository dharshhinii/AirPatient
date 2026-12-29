from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException

from app.core.auth import AuthenticatedUser, require_faculty
from app.core.supabase_admin import SupabaseAdminClient
from app.schemas.clinical import CriterionOverrideRequest

router = APIRouter(prefix="/api/v1/faculty", tags=["faculty"])


@router.get("/overview")
async def get_faculty_overview(
    faculty: Annotated[AuthenticatedUser, Depends(require_faculty)],
) -> dict[str, Any]:
    admin = SupabaseAdminClient()
    sessions_res = await admin.rest(
        "GET",
        "simulation_sessions",
        params={
            "status": "in.(submitted,graded)",
            "select": (
                "id,student_id,case_version_id,mode,status,grading_status,"
                "started_at,submitted_at,graded_at,submitted_diagnosis,"
                "submitted_differential,submitted_management,"
                "profiles:student_id(full_name,email),"
                "case_versions(title,patient_display_name),"
                "assessment_reports(id,ai_overall_score,final_overall_score,deterministic_score,grading_model_version)"
            ),
            "order": "submitted_at.desc",
        },
    )
    cases_res = await admin.rest(
        "GET",
        "case_versions",
        params={
            "select": "id,title,status,version_num,patient_display_name,chief_complaint,approved_at",
            "order": "created_at.desc",
        },
    )
    return {
        "faculty": faculty.__dict__,
        "attempts": sessions_res.json() if sessions_res.status_code == 200 else [],
        "case_versions": cases_res.json() if cases_res.status_code == 200 else [],
    }


@router.post("/reports/{report_id}/override")
async def override_criterion(
    report_id: str,
    body: CriterionOverrideRequest,
    faculty: Annotated[AuthenticatedUser, Depends(require_faculty)],
) -> dict[str, Any]:
    admin = SupabaseAdminClient()
    rep_res = await admin.rest(
        "GET", "assessment_reports", params={"id": f"eq.{report_id}", "select": "*"}
    )
    if rep_res.status_code != 200 or not rep_res.json():
        raise HTTPException(status_code=404, detail="Assessment report not found")
    report = rep_res.json()[0]

    criteria = report["ai_rubric_scores_json"].get("criteria", {})
    if body.criterion_key not in criteria:
        raise HTTPException(status_code=400, detail=f"Unknown criterion: {body.criterion_key}")

    original_ai_score = float(criteria[body.criterion_key]["score"])
    ins_res = await admin.rest(
        "POST",
        "assessment_criterion_overrides",
        json={
            "report_id": report_id,
            "criterion_key": body.criterion_key,
            "original_ai_score": original_ai_score,
            "override_score": body.override_score,
            "override_reason": body.override_reason.strip(),
            "overridden_by": faculty.id,
        },
        prefer="return=representation",
    )
    if ins_res.status_code != 201:
        raise HTTPException(status_code=400, detail=ins_res.text)

    # Fetch all overrides (latest per criterion_key) and recompute final_overall_score
    ov_res = await admin.rest(
        "GET",
        "assessment_criterion_overrides",
        params={"report_id": f"eq.{report_id}", "order": "created_at.desc"},
    )
    latest_overrides: dict[str, float] = {}
    for row in ov_res.json():
        if row["criterion_key"] not in latest_overrides:
            latest_overrides[row["criterion_key"]] = float(row["override_score"])

    weights = report["ai_rubric_scores_json"].get("weights", {})
    final_score = round(
        sum(
            latest_overrides.get(k, float(criteria[k]["score"])) * float(weights.get(k, 0))
            for k in criteria
        )
        / 100.0,
        2,
    )

    upd_res = await admin.rest(
        "PATCH",
        "assessment_reports",
        params={"id": f"eq.{report_id}"},
        json={"final_overall_score": final_score},
    )
    if upd_res.status_code not in (200, 204):
        raise HTTPException(status_code=400, detail=upd_res.text)

    return {
        "override": ins_res.json()[0],
        "final_overall_score": final_score,
        "latest_overrides": latest_overrides,
    }
