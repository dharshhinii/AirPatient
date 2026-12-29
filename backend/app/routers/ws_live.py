from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import logging
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from google import genai
from google.genai import types
from google.genai.errors import APIError

from app.core.auth import load_user_profile, verify_supabase_jwt
from app.core.config import get_settings
from app.core.supabase_admin import SupabaseAdminClient
from app.routers.sessions import _get_session_lock
from app.services.clinical_service import get_case_secrets, get_owned_session
from app.services.patient_ai import build_patient_system_instruction, generate_patient_reply

logger = logging.getLogger(__name__)
router = APIRouter(tags=["websocket"])

_ACTIVE_USER_SOCKETS: dict[str, int] = {}


@router.websocket("/ws/sessions/{session_id}")
async def session_live_ws(websocket: WebSocket, session_id: str) -> None:
    await websocket.accept()
    settings = get_settings()
    admin = SupabaseAdminClient()

    # 1. Strict first-message JWT auth within 5 seconds (never pass JWT in query string)
    try:
        raw_auth = await asyncio.wait_for(websocket.receive_text(), timeout=5.0)
        auth_msg = json.loads(raw_auth)
        if auth_msg.get("type") != "auth" or not auth_msg.get("token"):
            with contextlib.suppress(WebSocketDisconnect, RuntimeError):
                await websocket.close(code=4001, reason="First frame must be auth")
            return
        payload = verify_supabase_jwt(auth_msg["token"])
        user = await load_user_profile(payload["sub"])
        session = await get_owned_session(admin, session_id, user.id)
        if session["status"] != "active":
            with contextlib.suppress(WebSocketDisconnect, RuntimeError):
                await websocket.close(code=4003, reason="Session is not active")
            return
    except WebSocketDisconnect:
        return
    except (TimeoutError, HTTPException, json.JSONDecodeError, KeyError, ValueError):
        with contextlib.suppress(WebSocketDisconnect, RuntimeError):
            await websocket.close(code=4001, reason="Unauthorized WebSocket handshake")
        return

    current_count = _ACTIVE_USER_SOCKETS.get(user.id, 0)
    if current_count >= settings.max_concurrent_ws_per_user:
        await websocket.close(code=4008, reason="Concurrent WebSocket limit reached")
        return

    _ACTIVE_USER_SOCKETS[user.id] = current_count + 1
    secrets = await get_case_secrets(admin, session["case_version_id"])
    patient_profile = secrets["patient_profile_json"]

    try:
        use_live_api = bool(settings.gemini_api_key and settings.gemini_api_key != "PASTE_HERE")
        if not use_live_api:
            await _run_fallback_ws_loop(websocket, admin, session_id, patient_profile)
        else:
            await _run_gemini_live_proxy(websocket, admin, session_id, patient_profile, settings.gemini_api_key)
    except WebSocketDisconnect:
        pass
    finally:
        _ACTIVE_USER_SOCKETS[user.id] = max(0, _ACTIVE_USER_SOCKETS.get(user.id, 1) - 1)


async def _persist_turn_pair(
    admin: SupabaseAdminClient,
    session_id: str,
    student_text: str,
    patient_text: str,
    channel: str,
    emotion: str,
    posture: str,
) -> tuple[dict[str, Any], dict[str, Any]]:
    async with _get_session_lock(session_id):
        tx_res = await admin.rest(
            "GET",
            "session_transcripts",
            params={"session_id": f"eq.{session_id}", "order": "turn_index.asc"},
        )
        history = tx_res.json() if tx_res.status_code == 200 else []
        next_idx = (history[-1]["turn_index"] + 1) if history else 0

        r_stu = await admin.rest(
            "POST",
            "session_transcripts",
            json={
                "session_id": session_id,
                "turn_index": next_idx,
                "speaker": "student",
                "input_channel": channel,
                "content": student_text,
            },
            prefer="return=representation",
        )
        r_pat = await admin.rest(
            "POST",
            "session_transcripts",
            json={
                "session_id": session_id,
                "turn_index": next_idx + 1,
                "speaker": "patient",
                "input_channel": channel,
                "content": patient_text,
                "emotion_tag": emotion,
                "posture_tag": posture,
            },
            prefer="return=representation",
        )
        return r_stu.json()[0], r_pat.json()[0]


async def _run_fallback_ws_loop(
    websocket: WebSocket,
    admin: SupabaseAdminClient,
    session_id: str,
    patient_profile: dict[str, Any],
) -> None:
    await websocket.send_json({"type": "ready", "mode": "fallback"})
    while True:
        raw = await websocket.receive_text()
        msg = json.loads(raw)
        if msg.get("type") == "text_turn":
            text = str(msg.get("content", "")).strip()
            if not text:
                continue
            tx_res = await admin.rest(
                "GET",
                "session_transcripts",
                params={"session_id": f"eq.{session_id}", "order": "turn_index.asc"},
            )
            history = tx_res.json() if tx_res.status_code == 200 else []
            reply, emotion, posture, _ = await generate_patient_reply(
                message=text, patient_profile=patient_profile, history=history
            )
            stu_row, pat_row = await _persist_turn_pair(
                admin, session_id, text, reply, msg.get("channel", "text"), emotion, posture
            )
            await websocket.send_json(
                {
                    "type": "turn_result",
                    "student_turn": stu_row,
                    "patient_turn": pat_row,
                    "emotion": emotion,
                    "posture": posture,
                }
            )


async def _run_gemini_live_proxy(
    websocket: WebSocket,
    admin: SupabaseAdminClient,
    session_id: str,
    patient_profile: dict[str, Any],
    api_key: str,
) -> None:
    client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
    tools = [
        {
            "function_declarations": [
                {
                    "name": "set_expression",
                    "description": "Update the 3D patient's facial expression.",
                    "parameters": {
                        "type": "OBJECT",
                        "properties": {
                            "emotion": {
                                "type": "STRING",
                                "enum": [
                                    "neutral", "wince", "anxious", "distressed",
                                    "fatigued", "squinting", "concerned", "attentive",
                                    "shortness_of_breath",
                                ],
                            },
                            "intensity": {"type": "NUMBER"},
                        },
                        "required": ["emotion"],
                    },
                },
                {
                    "name": "set_posture",
                    "description": "Update the 3D patient's body posture animation.",
                    "parameters": {
                        "type": "OBJECT",
                        "properties": {
                            "state": {
                                "type": "STRING",
                                "enum": [
                                    "idle_seated", "guarding_abdomen",
                                    "shivering", "labored_breathing",
                                ],
                            }
                        },
                        "required": ["state"],
                    },
                },
            ]
        }
    ]
    config = types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        system_instruction=build_patient_system_instruction(patient_profile),
        tools=tools,
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
        session_resumption=types.SessionResumptionConfig(),
        context_window_compression=types.ContextWindowCompressionConfig(
            sliding_window=types.SlidingWindow()
        ),
    )

    try:
        async with client.aio.live.connect(model="gemini-live-1", config=config) as live:
            await websocket.send_json({"type": "ready", "mode": "gemini-live-1"})
            current_emotion = "neutral"
            current_posture = "guarding_abdomen"
            student_buf: list[str] = []
            patient_buf: list[str] = []

            async def upstream_from_browser() -> None:
                while True:
                    raw = await websocket.receive_text()
                    msg = json.loads(raw)
                    mtype = msg.get("type")
                    if mtype == "audio_chunk" and msg.get("data"):
                        pcm = base64.b64decode(msg["data"])
                        await live.send_realtime_input(
                            audio=types.Blob(data=pcm, mime_type="audio/pcm;rate=16000")
                        )
                    elif mtype == "text_turn" and msg.get("content"):
                        text = str(msg["content"]).strip()
                        student_buf.append(text)
                        await live.send_client_content(
                            turns=types.Content(
                                role="user", parts=[types.Part.from_text(text=text)]
                            ),
                            turn_complete=True,
                        )

            async def downstream_from_gemini() -> None:
                nonlocal current_emotion, current_posture
                async for resp in live.receive():
                    if resp.tool_call:
                        responses = []
                        for call in resp.tool_call.function_calls:
                            if call.name == "set_expression":
                                current_emotion = str(call.args.get("emotion", "neutral"))
                                await websocket.send_json(
                                    {"type": "expression", "emotion": current_emotion}
                                )
                            elif call.name == "set_posture":
                                current_posture = str(call.args.get("state", "idle_seated"))
                                await websocket.send_json(
                                    {"type": "posture", "state": current_posture}
                                )
                            responses.append(
                                types.FunctionResponse(
                                    id=call.id, name=call.name, response={"ok": True}
                                )
                            )
                        await live.send_tool_response(function_responses=responses)

                    sc = resp.server_content
                    if not sc:
                        continue
                    if sc.input_transcription and sc.input_transcription.text:
                        student_buf.append(sc.input_transcription.text)
                    if sc.output_transcription and sc.output_transcription.text:
                        patient_buf.append(sc.output_transcription.text)
                    if sc.model_turn:
                        for part in sc.model_turn.parts:
                            if part.inline_data and part.inline_data.data:
                                await websocket.send_json(
                                    {
                                        "type": "audio_chunk",
                                        "data": base64.b64encode(part.inline_data.data).decode(),
                                    }
                                )
                    if sc.turn_complete or sc.interrupted:
                        s_text = " ".join(student_buf).strip() or "(voice turn)"
                        p_text = " ".join(patient_buf).strip()
                        student_buf.clear()
                        patient_buf.clear()
                        if p_text:
                            stu_row, pat_row = await _persist_turn_pair(
                                admin,
                                session_id,
                                s_text,
                                p_text,
                                "voice",
                                current_emotion,
                                current_posture,
                            )
                            await websocket.send_json(
                                {
                                    "type": "turn_result",
                                    "student_turn": stu_row,
                                    "patient_turn": pat_row,
                                    "emotion": current_emotion,
                                    "posture": current_posture,
                                }
                            )

            await asyncio.gather(upstream_from_browser(), downstream_from_gemini())
    except (APIError, httpx.HTTPError, OSError, RuntimeError, ValueError) as exc:
        logger.warning("Gemini Live session fallback triggered: %s", exc)
        await _run_fallback_ws_loop(websocket, admin, session_id, patient_profile)
