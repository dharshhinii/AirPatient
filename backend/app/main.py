from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.core.supabase_admin import SupabaseAdminClient
from app.routers import cases, faculty, sessions, ws_live
from app.services.grader import run_hybrid_grading

logger = logging.getLogger(__name__)
settings = get_settings()


async def _recover_stranded_gradings() -> None:
    if not settings.has_live_supabase:
        return
    try:
        admin = SupabaseAdminClient()
        res = await admin.rest(
            "GET",
            "simulation_sessions",
            params={
                "status": "eq.submitted",
                "grading_status": "in.(pending,processing)",
                "select": "id",
                "limit": "10",
            },
        )
        if res.status_code == 200:
            for row in res.json():
                await run_hybrid_grading(admin, row["id"])
    except (httpx.HTTPError, RuntimeError, ValueError) as exc:
        logger.warning("Startup grading recovery skipped: %s", exc)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(_recover_stranded_gradings())
    yield
    task.cancel()


app = FastAPI(
    title="AirPatient XR API",
    version="0.2.0",
    description="Server-authoritative clinical simulation backend for AirPatient XR.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(cases.router)
app.include_router(sessions.router)
app.include_router(faculty.router)
app.include_router(ws_live.router)


@app.get("/health", tags=["system"])
async def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "airpatient-xr-backend"}
