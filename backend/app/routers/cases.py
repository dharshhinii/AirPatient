from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.auth import AuthenticatedUser, get_current_user
from app.core.supabase_admin import SupabaseAdminClient

router = APIRouter(prefix="/api/v1/cases", tags=["cases"])


@router.get("/approved")
async def list_approved_cases(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    admin = SupabaseAdminClient()
    ver_res = await admin.rest(
        "GET",
        "case_versions",
        params={
            "status": "eq.approved",
            "select": (
                "id,case_id,version_num,title,chief_complaint,patient_display_name,"
                "patient_age,patient_gender,avatar_glb_path,approved_at,"
                "clinical_cases(id,slug,category)"
            ),
            "order": "approved_at.desc",
        },
    )
    if ver_res.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed loading approved cases: {ver_res.text}",
        )
    return {"user": user.__dict__, "cases": ver_res.json()}
