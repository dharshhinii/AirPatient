from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, Request, status
from jwt import PyJWKClient

from app.core.config import get_settings
from app.core.supabase_admin import SupabaseAdminClient


@dataclass(frozen=True)
class AuthenticatedUser:
    id: str
    email: str
    full_name: str
    role: str
    is_medical_approver: bool


@lru_cache
def _get_jwks_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(jwks_url, cache_keys=True)


def verify_supabase_jwt(token: str) -> dict:
    settings = get_settings()
    if not settings.supabase_jwks_url:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="SUPABASE_JWKS_URL is not configured",
        )
    try:
        jwks_client = _get_jwks_client(settings.supabase_jwks_url)
        signing_key = jwks_client.get_signing_key_from_jwt(token)
        payload = jwt.decode(
            token,
            signing_key.key,
            algorithms=["ES256", "RS256"],
            audience="authenticated",
            options={"verify_exp": True},
        )
        return payload
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired authentication token: {exc}",
        ) from exc


async def load_user_profile(user_id: str) -> AuthenticatedUser:
    admin = SupabaseAdminClient()
    res = await admin.rest(
        "GET",
        "profiles",
        params={
            "id": f"eq.{user_id}",
            "select": "id,email,full_name,role,is_medical_approver",
        },
    )
    if res.status_code != 200 or not res.json():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User profile not found",
        )
    row = res.json()[0]
    return AuthenticatedUser(
        id=row["id"],
        email=row["email"],
        full_name=row.get("full_name", ""),
        role=row["role"],
        is_medical_approver=bool(row.get("is_medical_approver", False)),
    )


async def get_current_user(request: Request) -> AuthenticatedUser:
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer token",
        )
    token = auth_header.split(" ", 1)[1].strip()
    payload = verify_supabase_jwt(token)
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="JWT missing subject claim",
        )
    return await load_user_profile(user_id)


async def require_faculty(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> AuthenticatedUser:
    if user.role != "faculty":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Faculty role required",
        )
    return user
