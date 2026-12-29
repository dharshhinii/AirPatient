from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

ExpressionName = Literal[
    "neutral",
    "wince",
    "anxious",
    "distressed",
    "fatigued",
    "squinting",
    "concerned",
    "attentive",
    "shortness_of_breath",
]

PostureName = Literal[
    "idle_seated",
    "guarding_abdomen",
    "shivering",
    "labored_breathing",
]

CriterionKey = Literal[
    "medical_history",
    "patient_communication",
    "clinical_examination",
    "investigation_selection",
    "diagnostic_reasoning",
    "management_plan",
]


class StartSessionRequest(BaseModel):
    case_version_id: str
    mode: Literal["web3d", "ar", "vr"] = "web3d"
    assignment_id: str | None = None


class ExamRequest(BaseModel):
    item_key: str = Field(min_length=1, max_length=64)


class InvestigationRequest(BaseModel):
    item_key: str = Field(min_length=1, max_length=64)


class ChatTurnRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    input_channel: Literal["voice", "text"] = "text"


class SubmitSessionRequest(BaseModel):
    submitted_diagnosis: str = Field(min_length=2, max_length=500)
    submitted_differential: str = Field(default="", max_length=1000)
    submitted_management: str = Field(min_length=3, max_length=2000)


class CriterionOverrideRequest(BaseModel):
    criterion_key: CriterionKey
    override_score: float = Field(ge=0, le=100)
    override_reason: str = Field(min_length=5, max_length=1000)


class EvidenceCitation(BaseModel):
    criterion_key: CriterionKey
    turn_index: int | None = None
    quote: str
    verdict: Literal["strength", "deduction", "note"]


class JudgeCriterionOutput(BaseModel):
    score: float = Field(ge=0, le=100)
    rationale: str


class LLMJudgeOutput(BaseModel):
    medical_history: JudgeCriterionOutput
    patient_communication: JudgeCriterionOutput
    diagnostic_reasoning: JudgeCriterionOutput
    management_plan: JudgeCriterionOutput
    clinical_examination_note: str
    investigation_selection_note: str
    feedback_summary: str
    citations: list[EvidenceCitation] = Field(default_factory=list)
