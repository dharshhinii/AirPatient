from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException

from app.core.auth import AuthenticatedUser, get_current_user
from app.core.supabase_admin import SupabaseAdminClient
from app.schemas.clinical import (
    ChatTurnRequest,
    ExamRequest,
    InvestigationRequest,
    StartSessionRequest,
    SubmitSessionRequest,
)
from app.services.clinical_service import (
    build_sanitized_manifests,
    get_case_secrets,
    get_owned_session,
)
from app.services.grader import run_hybrid_grading
from app.services.patient_ai import default_posture_for_profile, generate_patient_reply

router = APIRouter(prefix="/api/v1/sessions", tags=["sessions"])

# Per-session lock prevents turn_index collisions during concurrent voice/text turns
_SESSION_LOCKS: dict[str, asyncio.Lock] = {}


def _get_session_lock(session_id: str) -> asyncio.Lock:
    if session_id not in _SESSION_LOCKS:
        _SESSION_LOCKS[session_id] = asyncio.Lock()
    return _SESSION_LOCKS[session_id]


@router.get("/my")
async def list_my_sessions(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    admin = SupabaseAdminClient()
    res = await admin.rest(
        "GET",
        "simulation_sessions",
        params={
            "student_id": f"eq.{user.id}",
            "select": (
                "id,case_version_id,mode,status,grading_status,started_at,submitted_at,graded_at,"
                "case_versions(title,patient_display_name,chief_complaint),"
                "assessment_reports("
                "id,ai_overall_score,final_overall_score,"
                "assessment_criterion_overrides(override_reason,created_at,profiles:overridden_by(full_name))"
                ")"
            ),
            "order": "started_at.desc",
        },
    )
    if res.status_code != 200:
        raise HTTPException(status_code=500, detail=res.text)
    sessions = res.json()
    for sess in sessions:
        reps = sess.get("assessment_reports") or []
        if reps:
            ovs = reps[0].get("assessment_criterion_overrides") or []
            app_row = next(
                (o for o in ovs if str(o.get("override_reason", "")).startswith("FACULTY_APPROVED:")),
                None,
            )
            reps[0]["approval"] = (
                {
                    "status": "approved",
                    "approved_by": (app_row.get("profiles") or {}).get("full_name", "Faculty"),
                }
                if app_row
                else {"status": "pending_approval"}
            )
    return {"sessions": sessions}


@router.post("/start")
async def start_session(
    body: StartSessionRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    admin = SupabaseAdminClient()
    ver_res = await admin.rest(
        "GET",
        "case_versions",
        params={
            "id": f"eq.{body.case_version_id}",
            "status": "eq.approved",
            "select": (
                "id,case_id,version_num,title,chief_complaint,patient_display_name,"
                "patient_age,patient_gender,avatar_glb_path"
            ),
        },
    )
    if ver_res.status_code != 200 or not ver_res.json():
        raise HTTPException(status_code=404, detail="Approved case version not found")
    case_version = ver_res.json()[0]

    secrets = await get_case_secrets(admin, body.case_version_id)
    manifests = build_sanitized_manifests(secrets)

    sess_res = await admin.rest(
        "POST",
        "simulation_sessions",
        json={
            "student_id": user.id,
            "case_version_id": body.case_version_id,
            "assignment_id": body.assignment_id,
            "mode": body.mode,
            "status": "active",
        },
        prefer="return=representation",
    )
    if sess_res.status_code != 201:
        raise HTTPException(status_code=400, detail=f"Could not start session: {sess_res.text}")
    session = sess_res.json()[0]

    opening = secrets["patient_profile_json"].get("opening_statement", "")
    initial_posture = default_posture_for_profile(secrets["patient_profile_json"])
    if opening:
        await admin.rest(
            "POST",
            "session_transcripts",
            json={
                "session_id": session["id"],
                "turn_index": 0,
                "speaker": "patient",
                "input_channel": "text",
                "content": opening,
                "emotion_tag": "anxious",
                "posture_tag": initial_posture,
            },
        )

    return {
        "session": session,
        "case": case_version,
        **manifests,
    }


@router.get("/{session_id}")
async def get_session_workspace(
    session_id: str,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    admin = SupabaseAdminClient()
    session = await get_owned_session(
        admin, session_id, user.id, allow_faculty=True, user_role=user.role
    )
    ver_res = await admin.rest(
        "GET",
        "case_versions",
        params={
            "id": f"eq.{session['case_version_id']}",
            "select": (
                "id,case_id,version_num,title,chief_complaint,patient_display_name,"
                "patient_age,patient_gender,avatar_glb_path"
            ),
        },
    )
    secrets = await get_case_secrets(admin, session["case_version_id"])
    manifests = build_sanitized_manifests(secrets)

    tx_res = await admin.rest(
        "GET",
        "session_transcripts",
        params={"session_id": f"eq.{session_id}", "order": "turn_index.asc"},
    )
    ev_res = await admin.rest(
        "GET",
        "session_events",
        params={"session_id": f"eq.{session_id}", "order": "id.asc"},
    )
    events = ev_res.json() if ev_res.status_code == 200 else []

    # Rehydrate already-revealed exam/lab items for this session (never reveal unrequested items)
    revealed_exams: dict[str, Any] = {}
    revealed_labs: dict[str, Any] = {}
    for ev in events:
        k = ev["item_key"]
        if ev["event_type"] == "investigation_ordered" and k in secrets["investigations_json"]:
            revealed_labs[k] = {
                "key": k,
                "label": secrets["investigations_json"][k].get("label", k),
                "result": secrets["investigations_json"][k].get("result", ""),
            }
        elif k in secrets["examinations_json"]:
            revealed_exams[k] = {
                "key": k,
                **secrets["examinations_json"][k],
            }

    return {
        "session": session,
        "case": ver_res.json()[0],
        **manifests,
        "transcripts": tx_res.json() if tx_res.status_code == 200 else [],
        "revealed_exams": revealed_exams,
        "revealed_investigations": revealed_labs,
    }


@router.post("/{session_id}/chat")
async def send_chat_turn(
    session_id: str,
    body: ChatTurnRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    admin = SupabaseAdminClient()
    session = await get_owned_session(admin, session_id, user.id)
    if session["status"] != "active":
        raise HTTPException(status_code=409, detail="Session is locked and no longer active")

    secrets = await get_case_secrets(admin, session["case_version_id"])

    async with _get_session_lock(session_id):
        tx_res = await admin.rest(
            "GET",
            "session_transcripts",
            params={"session_id": f"eq.{session_id}", "order": "turn_index.asc"},
        )
        history = tx_res.json() if tx_res.status_code == 200 else []
        next_turn = (history[-1]["turn_index"] + 1) if history else 0

        r_stu = await admin.rest(
            "POST",
            "session_transcripts",
            json={
                "session_id": session_id,
                "turn_index": next_turn,
                "speaker": "student",
                "input_channel": body.input_channel,
                "content": body.message.strip(),
            },
            prefer="return=representation",
        )
        if r_stu.status_code != 201:
            raise HTTPException(status_code=400, detail=r_stu.text)

        reply, emotion, posture, source = await generate_patient_reply(
            message=body.message.strip(),
            patient_profile=secrets["patient_profile_json"],
            history=history,
        )

        r_pat = await admin.rest(
            "POST",
            "session_transcripts",
            json={
                "session_id": session_id,
                "turn_index": next_turn + 1,
                "speaker": "patient",
                "input_channel": body.input_channel,
                "content": reply,
                "emotion_tag": emotion,
                "posture_tag": posture,
            },
            prefer="return=representation",
        )
        if r_pat.status_code != 201:
            raise HTTPException(status_code=400, detail=r_pat.text)

    return {
        "student_turn": r_stu.json()[0],
        "patient_turn": r_pat.json()[0],
        "emotion": emotion,
        "posture": posture,
        "model_source": source,
    }


@router.post("/{session_id}/exam")
async def request_exam_finding(
    session_id: str,
    body: ExamRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    admin = SupabaseAdminClient()
    session = await get_owned_session(admin, session_id, user.id)
    if session["status"] != "active":
        raise HTTPException(status_code=409, detail="Session is locked")

    secrets = await get_case_secrets(admin, session["case_version_id"])
    exams = secrets.get("examinations_json", {})
    if body.item_key not in exams:
        raise HTTPException(status_code=404, detail=f"Unknown exam key: {body.item_key}")

    finding = exams[body.item_key]
    if body.item_key == "vitals":
        event_type = "vitals_requested"
    elif body.item_key in ("heart_sounds", "lung_sounds"):
        event_type = "auscultation_played"
    else:
        event_type = "physical_exam_requested"

    ev_res = await admin.rest(
        "POST",
        "session_events",
        json={
            "session_id": session_id,
            "event_type": event_type,
            "item_key": body.item_key,
            "was_appropriate": bool(finding.get("appropriate", True)),
        },
    )
    if ev_res.status_code != 201:
        raise HTTPException(status_code=400, detail=ev_res.text)

    return {"key": body.item_key, **finding}


@router.post("/{session_id}/investigation")
async def order_investigation(
    session_id: str,
    body: InvestigationRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    admin = SupabaseAdminClient()
    session = await get_owned_session(admin, session_id, user.id)
    if session["status"] != "active":
        raise HTTPException(status_code=409, detail="Session is locked")

    secrets = await get_case_secrets(admin, session["case_version_id"])
    labs = secrets.get("investigations_json", {})
    if body.item_key not in labs:
        raise HTTPException(status_code=404, detail=f"Unknown investigation key: {body.item_key}")

    lab = labs[body.item_key]
    ev_res = await admin.rest(
        "POST",
        "session_events",
        json={
            "session_id": session_id,
            "event_type": "investigation_ordered",
            "item_key": body.item_key,
            "was_appropriate": bool(lab.get("appropriate", True)),
        },
    )
    if ev_res.status_code != 201:
        raise HTTPException(status_code=400, detail=ev_res.text)

    return {
        "key": body.item_key,
        "label": lab.get("label", body.item_key),
        "result": lab.get("result", ""),
    }


@router.post("/{session_id}/submit")
async def submit_session(
    session_id: str,
    body: SubmitSessionRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    admin = SupabaseAdminClient()
    session = await get_owned_session(admin, session_id, user.id)
    if session["status"] != "active":
        raise HTTPException(status_code=409, detail="Session already submitted or closed")

    lock_res = await admin.rest(
        "PATCH",
        "simulation_sessions",
        params={"id": f"eq.{session_id}", "status": "eq.active"},
        json={
            "status": "submitted",
            "grading_status": "processing",
            "grading_attempts": int(session.get("grading_attempts", 0)) + 1,
            "submitted_diagnosis": body.submitted_diagnosis.strip(),
            "submitted_differential": body.submitted_differential.strip(),
            "submitted_management": body.submitted_management.strip(),
            "submitted_at": datetime.now(UTC).isoformat(),
        },
    )
    if lock_res.status_code not in (200, 204):
        raise HTTPException(status_code=400, detail=f"Failed locking session: {lock_res.text}")

    grading = await run_hybrid_grading(admin, session_id)
    return {"status": "graded", **grading}


@router.get("/{session_id}/report")
async def get_session_report(
    session_id: str,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    admin = SupabaseAdminClient()
    session = await get_owned_session(
        admin, session_id, user.id, allow_faculty=True, user_role=user.role
    )

    rep_res = await admin.rest(
        "GET",
        "assessment_reports",
        params={"session_id": f"eq.{session_id}", "select": "*"},
    )
    if rep_res.status_code != 200 or not rep_res.json():
        raise HTTPException(status_code=404, detail="Assessment report not ready yet")
    report = rep_res.json()[0]

    ov_res = await admin.rest(
        "GET",
        "assessment_criterion_overrides",
        params={
            "report_id": f"eq.{report['id']}",
            "select": "*,profiles:overridden_by(full_name,email)",
            "order": "created_at.desc",
        },
    )
    tx_res = await admin.rest(
        "GET",
        "session_transcripts",
        params={"session_id": f"eq.{session_id}", "order": "turn_index.asc"},
    )
    ver_res = await admin.rest(
        "GET",
        "case_versions",
        params={
            "id": f"eq.{session['case_version_id']}",
            "select": "id,title,patient_display_name,chief_complaint",
        },
    )

    overrides = ov_res.json() if ov_res.status_code == 200 else []
    approval_row = next(
        (o for o in overrides if str(o.get("override_reason", "")).startswith("FACULTY_APPROVED:")),
        None,
    )
    score_overrides = [
        o for o in overrides if not str(o.get("override_reason", "")).startswith("FACULTY_APPROVED:")
    ]

    return {
        "session": session,
        "case": ver_res.json()[0] if ver_res.json() else {},
        "report": report,
        "approval": (
            {
                "status": "approved",
                "approved_at": approval_row["created_at"],
                "approved_by": (approval_row.get("profiles") or {}).get("full_name", "Faculty"),
            }
            if approval_row
            else {"status": "pending_approval"}
        ),
        "overrides": score_overrides,
        "transcripts": tx_res.json() if tx_res.status_code == 200 else [],
    }
