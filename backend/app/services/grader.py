from __future__ import annotations

import logging
from typing import Any

import httpx
from google import genai
from google.genai import types
from google.genai.errors import APIError
from pydantic import ValidationError

from app.core.config import get_settings
from app.core.supabase_admin import SupabaseAdminClient
from app.schemas.clinical import EvidenceCitation, LLMJudgeOutput

logger = logging.getLogger(__name__)


def compute_deterministic_breakdown(
    events: list[dict[str, Any]],
    rubric: dict[str, Any],
    investigations_json: dict[str, Any],
) -> dict[str, Any]:
    """Scores clinical_examination (20%) and investigation_selection (15%) deterministically."""
    unique_exam_keys = {
        e["item_key"]
        for e in events
        if e["event_type"] in ("vitals_requested", "physical_exam_requested", "auscultation_played")
    }
    unique_lab_keys = {
        e["item_key"]
        for e in events
        if e["event_type"] == "investigation_ordered"
    }

    required_exams: list[str] = rubric.get("required_exams", [])
    if not required_exams:
        exam_score = 100.0 if unique_exam_keys else 60.0
    else:
        exam_hits = sum(1 for req in required_exams if req in unique_exam_keys)
        exam_score = round((exam_hits / len(required_exams)) * 100.0, 2)

    required_labs: list[str] = rubric.get("required_investigations", [])
    if not required_labs:
        lab_base = 100.0
    else:
        lab_hits = sum(1 for req in required_labs if req in unique_lab_keys)
        lab_base = (lab_hits / len(required_labs)) * 100.0

    inappropriate_keys = [
        k
        for k in unique_lab_keys
        if k in investigations_json and not investigations_json[k].get("appropriate", True)
    ]
    penalty = 0.0
    for k in inappropriate_keys:
        tier = investigations_json[k].get("cost_tier", "medium")
        penalty += 25.0 if tier == "high" else 15.0

    lab_score = round(max(0.0, min(100.0, lab_base - penalty)), 2)

    weights = rubric.get("weights", {})
    w_exam = float(weights.get("clinical_examination", 20))
    w_lab = float(weights.get("investigation_selection", 15))
    combined_det = round(
        ((exam_score * w_exam) + (lab_score * w_lab)) / max(1.0, (w_exam + w_lab)),
        2,
    )

    return {
        "clinical_examination": exam_score,
        "investigation_selection": lab_score,
        "deterministic_combined": combined_det,
        "exam_keys_checked": sorted(unique_exam_keys),
        "lab_keys_ordered": sorted(unique_lab_keys),
        "inappropriate_labs": sorted(inappropriate_keys),
    }


def _heuristic_judge_fallback(
    *,
    session: dict[str, Any],
    transcripts: list[dict[str, Any]],
    rubric: dict[str, Any],
    det: dict[str, Any],
) -> tuple[LLMJudgeOutput, str]:
    """Case-agnostic transcript-grounded rubric scorer when GEMINI_API_KEY is unset."""
    student_turns = [t for t in transcripts if t["speaker"] == "student"]
    citations: list[EvidenceCitation] = []

    req_history: list[str] = rubric.get("required_history_points", [])
    history_buckets = [
        ["when", "start", "migrat", "duration", "long", "how"],
        ["worse", "cough", "walk", "light", "flat", "dust", "trigger", "pain", "tingl"],
        ["nausea", "vomit", "fever", "rash", "wheez", "thirst", "appetite", "weight", "vision"],
        ["urin", "bleed", "stool", "medic", "history", "red", "neck", "stiff", "ulcer"],
    ]

    hist_hits = 0
    for idx, keywords in enumerate(history_buckets):
        matched = next(
            (t for t in student_turns if any(k in t["content"].lower() for k in keywords)), None
        )
        if matched:
            hist_hits += 1
            citations.append(
                EvidenceCitation(
                    criterion_key="medical_history",
                    turn_index=matched["turn_index"],
                    quote=matched["content"][:160],
                    verdict="strength",
                )
            )
        elif idx < len(req_history):
            citations.append(
                EvidenceCitation(
                    criterion_key="medical_history",
                    turn_index=None,
                    quote=f"Missed history probe: {req_history[idx]}",
                    verdict="deduction",
                )
            )

    history_score = round((hist_hits / len(history_buckets)) * 100.0, 2)

    comm_score = 90.0 if len(student_turns) >= 3 else (70.0 if student_turns else 35.0)
    if student_turns:
        citations.append(
            EvidenceCitation(
                criterion_key="patient_communication",
                turn_index=student_turns[0]["turn_index"],
                quote=student_turns[0]["content"][:160],
                verdict="strength" if len(student_turns) >= 3 else "note",
            )
        )

    expected_dx = rubric.get("expected_primary_diagnosis", "").lower()
    sub_dx = (session.get("submitted_diagnosis") or "").lower()
    key_tokens = [tok for tok in expected_dx.split() if len(tok) > 3 and tok not in ("acute", "with", "type")]
    dx_match = any(tok in sub_dx for tok in key_tokens)
    diff_text = (session.get("submitted_differential") or "").lower()
    dx_score = 92.0 if (dx_match and len(diff_text) > 5) else (78.0 if dx_match else 35.0)
    citations.append(
        EvidenceCitation(
            criterion_key="diagnostic_reasoning",
            turn_index=None,
            quote=f"Submitted diagnosis: {session.get('submitted_diagnosis', '')}",
            verdict="strength" if dx_match else "deduction",
        )
    )

    mgmt_text = (session.get("submitted_management") or "").lower()
    expected_mgmt_tokens = {
        tok.strip(".,()/").lower()
        for line in rubric.get("expected_management", [])
        for tok in line.split()
        if len(tok.strip(".,()/")) > 3
    }
    mgmt_hits = sum(1 for tok in expected_mgmt_tokens if tok in mgmt_text)
    mgmt_score = round(min(100.0, 35.0 + mgmt_hits * 12.0), 2)
    citations.append(
        EvidenceCitation(
            criterion_key="management_plan",
            turn_index=None,
            quote=f"Submitted management: {session.get('submitted_management', '')[:160]}",
            verdict="strength" if mgmt_hits >= 3 else "deduction",
        )
    )

    if det["inappropriate_labs"]:
        citations.append(
            EvidenceCitation(
                criterion_key="investigation_selection",
                turn_index=None,
                quote=f"Unnecessary tests ordered: {', '.join(det['inappropriate_labs'])}",
                verdict="deduction",
            )
        )
    if det["exam_keys_checked"]:
        citations.append(
            EvidenceCitation(
                criterion_key="clinical_examination",
                turn_index=None,
                quote=f"Performed exams: {', '.join(det['exam_keys_checked'])}",
                verdict="strength",
            )
        )

    out = LLMJudgeOutput(
        medical_history={"score": history_score, "rationale": f"Covered {hist_hits}/4 core history areas."},
        patient_communication={"score": comm_score, "rationale": f"Conducted {len(student_turns)} consultation turns."},
        diagnostic_reasoning={"score": dx_score, "rationale": "Evaluated primary diagnosis and differential match."},
        management_plan={"score": mgmt_score, "rationale": "Checked alignment with approved management protocol."},
        clinical_examination_note=f"Checked: {', '.join(det['exam_keys_checked']) or 'none'}.",
        investigation_selection_note=f"Ordered: {', '.join(det['lab_keys_ordered']) or 'none'}.",
        feedback_summary=(
            "Completed consultation evaluated across deterministic exam/investigation logs "
            "and transcript-cited clinical reasoning criteria."
        ),
        citations=citations,
    )
    return out, "rubric-fallback-v1"


async def run_hybrid_grading(
    admin: SupabaseAdminClient,
    session_id: str,
) -> dict[str, Any]:
    sess_res = await admin.rest("GET", "simulation_sessions", params={"id": f"eq.{session_id}"})
    session = sess_res.json()[0]

    sec_res = await admin.rest(
        "GET",
        "case_version_secrets",
        params={"case_version_id": f"eq.{session['case_version_id']}"},
    )
    secrets = sec_res.json()[0]
    rubric = secrets["rubric_json"]
    investigations_json = secrets["investigations_json"]

    tx_res = await admin.rest(
        "GET",
        "session_transcripts",
        params={"session_id": f"eq.{session_id}", "order": "turn_index.asc"},
    )
    transcripts = tx_res.json() if tx_res.status_code == 200 else []

    ev_res = await admin.rest(
        "GET",
        "session_events",
        params={"session_id": f"eq.{session_id}", "order": "id.asc"},
    )
    events = ev_res.json() if ev_res.status_code == 200 else []

    det = compute_deterministic_breakdown(events, rubric, investigations_json)

    settings = get_settings()
    judge_out: LLMJudgeOutput
    model_version: str

    if settings.gemini_api_key and settings.gemini_api_key != "PASTE_HERE":
        try:
            client = genai.Client(api_key=settings.gemini_api_key)
            tx_block = "\n".join(
                f"[turn {t['turn_index']}] {t['speaker'].upper()}: {t['content']}"
                for t in transcripts
            )
            prompt = (
                f"RUBRIC:\n{rubric}\n\n"
                f"DETERMINISTIC EXAM & LAB SUMMARY (already scored; DO NOT alter scores):\n{det}\n\n"
                f"TRANSCRIPT:\n{tx_block or '(no transcript turns recorded)'}\n\n"
                f"STUDENT SUBMISSION:\n"
                f"Primary Diagnosis: {session.get('submitted_diagnosis')}\n"
                f"Differential: {session.get('submitted_differential')}\n"
                f"Management Plan: {session.get('submitted_management')}\n\n"
                "Score medical_history, patient_communication, diagnostic_reasoning, and management_plan "
                "from 0 to 100. Every strength or deduction in citations MUST quote verbatim from the transcript or submission."
            )
            resp = await client.aio.models.generate_content(
                model="gemini-helium",
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=LLMJudgeOutput,
                    temperature=0.1,
                ),
            )
            judge_out = LLMJudgeOutput.model_validate_json(resp.text or "{}")
            model_version = "gemini-helium"
        except (APIError, ValidationError, httpx.HTTPError, ValueError) as exc:
            logger.warning("LLM judge fallback triggered: %s", exc)
            judge_out, model_version = _heuristic_judge_fallback(
                session=session, transcripts=transcripts, rubric=rubric, det=det
            )
    else:
        judge_out, model_version = _heuristic_judge_fallback(
            session=session, transcripts=transcripts, rubric=rubric, det=det
        )

    weights = rubric.get("weights", {})
    scores_map = {
        "medical_history": round(judge_out.medical_history.score, 2),
        "patient_communication": round(judge_out.patient_communication.score, 2),
        "clinical_examination": det["clinical_examination"],
        "investigation_selection": det["investigation_selection"],
        "diagnostic_reasoning": round(judge_out.diagnostic_reasoning.score, 2),
        "management_plan": round(judge_out.management_plan.score, 2),
    }
    ai_overall = round(
        sum(scores_map[k] * float(weights.get(k, 0)) for k in scores_map) / 100.0,
        2,
    )

    ai_rubric_json = {
        "criteria": {
            "medical_history": {
                "score": scores_map["medical_history"],
                "weight": weights.get("medical_history", 20),
                "source": model_version,
                "rationale": judge_out.medical_history.rationale,
            },
            "patient_communication": {
                "score": scores_map["patient_communication"],
                "weight": weights.get("patient_communication", 15),
                "source": model_version,
                "rationale": judge_out.patient_communication.rationale,
            },
            "clinical_examination": {
                "score": scores_map["clinical_examination"],
                "weight": weights.get("clinical_examination", 20),
                "source": "deterministic",
                "rationale": judge_out.clinical_examination_note,
            },
            "investigation_selection": {
                "score": scores_map["investigation_selection"],
                "weight": weights.get("investigation_selection", 15),
                "source": "deterministic",
                "rationale": judge_out.investigation_selection_note,
            },
            "diagnostic_reasoning": {
                "score": scores_map["diagnostic_reasoning"],
                "weight": weights.get("diagnostic_reasoning", 15),
                "source": model_version,
                "rationale": judge_out.diagnostic_reasoning.rationale,
            },
            "management_plan": {
                "score": scores_map["management_plan"],
                "weight": weights.get("management_plan", 15),
                "source": model_version,
                "rationale": judge_out.management_plan.rationale,
            },
        },
        "weights": weights,
    }

    rpc_res = await admin.rpc(
        "complete_session_grading",
        {
            "p_session_id": session_id,
            "p_ai_rubric_scores_json": ai_rubric_json,
            "p_deterministic_score": det["deterministic_combined"],
            "p_ai_overall_score": ai_overall,
            "p_evidence_citations_json": [c.model_dump() for c in judge_out.citations],
            "p_feedback_summary": judge_out.feedback_summary,
            "p_grading_model_version": model_version,
        },
    )
    if rpc_res.status_code not in (200, 201):
        await admin.rest(
            "PATCH",
            "simulation_sessions",
            params={"id": f"eq.{session_id}"},
            json={"grading_status": "failed", "grading_error": rpc_res.text[:500]},
        )
        raise RuntimeError(f"Atomic grading RPC failed: {rpc_res.text}")

    return {"report_id": rpc_res.json(), "overall_score": ai_overall}
