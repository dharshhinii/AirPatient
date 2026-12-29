from __future__ import annotations

import json
import logging
import re
from typing import Any

import httpx
from google import genai
from google.genai import types
from google.genai.errors import APIError
from pydantic import BaseModel, ValidationError

from app.core.config import get_settings
from app.schemas.clinical import ExpressionName, PostureName

logger = logging.getLogger(__name__)


class PatientTurnPayload(BaseModel):
    reply: str
    emotion: ExpressionName = "neutral"
    posture: PostureName = "idle_seated"


def build_patient_system_instruction(patient_profile: dict[str, Any]) -> str:
    """Builds strict persona-only system instruction (zero diagnosis/labs)."""
    guardrails = "\n".join(f"- {g}" for g in patient_profile.get("strict_guardrails", []))
    truth_table = json.dumps(patient_profile.get("symptom_truth_table", {}), indent=2)
    return (
        f"You are {patient_profile.get('persona_name', 'the virtual patient')}, "
        f"{patient_profile.get('demographics', '')}.\n"
        f"Communication style: {patient_profile.get('communication_style', 'Natural layperson.')}\n"
        f"Opening complaint: {patient_profile.get('opening_statement', '')}\n\n"
        f"SYMPTOM TRUTH TABLE (layperson facts only):\n{truth_table}\n\n"
        f"STRICT CLINICAL GUARDRAILS:\n{guardrails}\n"
        "Never break character. Never state medical diagnoses or test results."
    )


def _truth_table_fallback(
    message: str, patient_profile: dict[str, Any]
) -> tuple[str, ExpressionName, PostureName, str]:
    """Deterministic layperson responder used when GEMINI_API_KEY is not configured yet."""
    text = message.lower()
    truth = patient_profile.get("symptom_truth_table", {})

    if any(w in text for w in ["diagnos", "appendic", "what do you have", "tell me the condition"]):
        return (
            "I don't know what it is, doctor—that's why I came to you. It just hurts badly on my lower right side.",
            "anxious",
            "guarding_abdomen",
            "truth_table_fallback",
        )
    if any(w in text for w in ["vital", "bp", "blood pressure", "temp", "pulse", "lab", "blood test", "scan", "ultrasound", "xray"]):
        return (
            "I haven't had any tests checked yet, doctor. Could you use the exam or lab tools to check those?",
            "attentive",
            "guarding_abdomen",
            "truth_table_fallback",
        )
    if any(w in text for w in ["when", "start", "how long", "where", "move", "migrat", "belly", "onset"]):
        return (
            truth.get("onset_and_migration", "It started yesterday evening and moved to the lower right side."),
            "wince",
            "guarding_abdomen",
            "truth_table_fallback",
        )
    if any(w in text for w in ["worse", "cough", "walk", "move", "jump", "bump", "aggravat", "pain"]):
        return (
            truth.get("aggravating_factors", "Moving or coughing makes the pain spike sharply."),
            "wince",
            "guarding_abdomen",
            "truth_table_fallback",
        )
    if any(w in text for w in ["nausea", "vomit", "appetite", "eat", "breakfast", "fever", "chills", "other symptom"]):
        return (
            truth.get("associated_symptoms", "I felt nauseous this morning and slightly feverish."),
            "fatigued",
            "guarding_abdomen",
            "truth_table_fallback",
        )
    if any(w in text for w in ["urin", "pee", "diarrhea", "stool", "bowel", "surgery", "medic", "allerg", "history"]):
        return (
            truth.get("pertinent_negatives", "No burning urination, no diarrhea, no past surgeries or regular medicines."),
            "concerned",
            "idle_seated",
            "truth_table_fallback",
        )
    if any(w in text for w in ["hello", "hi", "name", "age", "how are you", "help"]):
        return (
            f"Hi doctor. I'm {patient_profile.get('persona_name', 'Arjun')}, 24. "
            + patient_profile.get("opening_statement", "My stomach hurts on the lower right side."),
            "anxious",
            "guarding_abdomen",
            "truth_table_fallback",
        )
    return (
        "It's a steady sharp ache in my lower right belly now, and I feel pretty uneasy. What else would you like to check?",
        "concerned",
        "guarding_abdomen",
        "truth_table_fallback",
    )


async def generate_patient_reply(
    *,
    message: str,
    patient_profile: dict[str, Any],
    history: list[dict[str, Any]],
) -> tuple[str, ExpressionName, PostureName, str]:
    settings = get_settings()
    if not settings.gemini_api_key or settings.gemini_api_key == "PASTE_HERE":
        return _truth_table_fallback(message, patient_profile)

    try:
        client = genai.Client(api_key=settings.gemini_api_key)
        transcript_lines = "\n".join(
            f"{t['speaker'].upper()}: {t['content']}" for t in history[-16:]
        )
        prompt = (
            f"Conversation so far:\n{transcript_lines}\n"
            f"STUDENT: {message}\n\n"
            "Respond ONLY as the patient in character. Pick the matching facial expression "
            "(neutral, wince, anxious, distressed, fatigued, squinting, concerned, attentive, shortness_of_breath) "
            "and body posture (idle_seated, guarding_abdomen, shivering, labored_breathing)."
        )
        resp = await client.aio.models.generate_content(
            model="gemini-helium",
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=build_patient_system_instruction(patient_profile),
                response_mime_type="application/json",
                response_schema=PatientTurnPayload,
                temperature=0.4,
            ),
        )
        parsed = PatientTurnPayload.model_validate_json(resp.text or "{}")
        # Extra output guardrail: strip leaked diagnosis terms if ever emitted
        cleaned = re.sub(r"\bappendicitis\b", "stomach problem", parsed.reply, flags=re.IGNORECASE)
        return cleaned, parsed.emotion, parsed.posture, "gemini-helium"
    except (APIError, ValidationError, httpx.HTTPError, ValueError) as exc:
        logger.warning("Patient AI fallback triggered: %s", exc)
        return _truth_table_fallback(message, patient_profile)
