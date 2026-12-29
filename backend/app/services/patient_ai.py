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


def default_posture_for_profile(patient_profile: dict[str, Any]) -> PostureName:
    demo = json.dumps(patient_profile).lower()
    if "belly" in demo or "stomach" in demo or "lower right" in demo:
        return "guarding_abdomen"
    if "whistl" in demo or "breathe" in demo:
        return "labored_breathing"
    if "chills" in demo or "103" in demo:
        return "shivering"
    return "idle_seated"


def _truth_table_fallback(
    message: str, patient_profile: dict[str, Any]
) -> tuple[str, ExpressionName, PostureName, str]:
    """Case-agnostic layperson responder driven by each case's symptom_truth_table."""
    text = message.lower()
    truth = patient_profile.get("symptom_truth_table", {})
    posture = default_posture_for_profile(patient_profile)
    name = str(patient_profile.get("persona_name", "the patient")).replace(" (Fictional)", "")

    if any(
        w in text
        for w in ["diagnos", "appendic", "dengue", "migraine", "asthma", "diabet", "what do you have"]
    ):
        return (
            "I honestly don't know what it is, doctor—that's why I came to see you.",
            "anxious",
            posture,
            "truth_table_fallback",
        )
    if any(
        w in text
        for w in ["vital", "bp", "blood pressure", "temp", "pulse", "spo2", "lab", "blood test", "scan", "xray", "ultrasound", "sugar", "hba1c"]
    ):
        return (
            "I haven't checked those yet, doctor. Could you use the exam or lab tools on your panel?",
            "attentive",
            posture,
            "truth_table_fallback",
        )
    if any(
        w in text
        for w in ["when", "start", "how long", "where", "onset", "migrat", "duration", "first", "begin"]
    ):
        return (
            truth.get("onset_and_migration", patient_profile.get("opening_statement", "")),
            "wince" if posture == "guarding_abdomen" else "fatigued",
            posture,
            "truth_table_fallback",
        )
    if any(
        w in text
        for w in ["worse", "better", "cough", "walk", "light", "noise", "lie", "flat", "dust", "aggravat", "reliev", "sleep", "night"]
    ):
        return (
            truth.get("aggravating_factors", "Moving or exertion makes me feel much more uncomfortable."),
            "squinting" if "light" in str(truth).lower() else "wince",
            posture,
            "truth_table_fallback",
        )
    if any(
        w in text
        for w in ["nausea", "vomit", "fever", "chills", "rash", "wheez", "thirst", "urin", "tingl", "blur", "appetite", "weight", "other", "associated", "vision", "eyes"]
    ):
        if any(w in text for w in ["urin", "bleed", "stool", "diarrhea", "surgery", "medic", "allerg", "smoke", "travel", "history", "no ", "any past"]):
            return (
                truth.get("pertinent_negatives", "No other major complaints or prior surgeries."),
                "concerned",
                "idle_seated",
                "truth_table_fallback",
            )
        return (
            truth.get("associated_symptoms", "I have been feeling generally unwell alongside the main problem."),
            "distressed" if posture == "labored_breathing" else "fatigued",
            posture,
            "truth_table_fallback",
        )
    if any(
        w in text
        for w in ["past", "history", "medic", "drug", "allerg", "bleed", "stool", "weakness", "seizure", "ulcer", "negative"]
    ):
        return (
            truth.get("pertinent_negatives", "No other significant medical history or allergies."),
            "concerned",
            "idle_seated",
            "truth_table_fallback",
        )
    if any(w in text for w in ["hello", "hi", "name", "age", "how are you", "help"]):
        return (
            f"Hello doctor, I'm {name}. " + patient_profile.get("opening_statement", ""),
            "anxious",
            posture,
            "truth_table_fallback",
        )
    return (
        patient_profile.get("opening_statement", "Could you ask me a bit more about what's bothering me?"),
        "concerned",
        posture,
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
        cleaned = re.sub(
            r"\b(appendicitis|dengue|migraine|asthma|neuropathy)\b",
            "this condition",
            parsed.reply,
            flags=re.IGNORECASE,
        )
        return cleaned, parsed.emotion, parsed.posture, "gemini-helium"
    except (APIError, ValidationError, httpx.HTTPError, ValueError) as exc:
        logger.warning("Patient AI fallback triggered: %s", exc)
        return _truth_table_fallback(message, patient_profile)
