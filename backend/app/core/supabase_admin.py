from typing import Any

import httpx

from app.core.config import get_settings


class SupabaseAdminClient:
    """Server-authoritative HTTP client using sb_secret_ via apikey header only."""

    def __init__(self, supabase_url: str | None = None, secret_key: str | None = None) -> None:
        settings = get_settings()
        self.base_url = (supabase_url or settings.supabase_url).rstrip("/")
        self.secret_key = secret_key or settings.supabase_secret_key

    def _headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        headers = {
            "apikey": self.secret_key,
            "Content-Type": "application/json",
            # Explicit non-browser User-Agent so Supabase secret-key browser guard never triggers
            "User-Agent": "AirPatient-FastAPI/0.1",
        }
        if extra:
            headers.update(extra)
        return headers

    async def rest(
        self,
        method: str,
        path: str,
        *,
        json: Any = None,
        params: dict[str, str] | None = None,
        prefer: str | None = None,
    ) -> httpx.Response:
        extra = {"Prefer": prefer} if prefer else None
        async with httpx.AsyncClient(timeout=20.0) as client:
            return await client.request(
                method,
                f"{self.base_url}/rest/v1/{path.lstrip('/')}",
                headers=self._headers(extra),
                json=json,
                params=params,
            )

    async def auth_admin(
        self,
        method: str,
        path: str,
        *,
        json: Any = None,
        params: dict[str, str] | None = None,
    ) -> httpx.Response:
        async with httpx.AsyncClient(timeout=20.0) as client:
            return await client.request(
                method,
                f"{self.base_url}/auth/v1/admin/{path.lstrip('/')}",
                headers=self._headers(),
                json=json,
                params=params,
            )

    async def rpc(self, fn_name: str, payload: dict[str, Any]) -> httpx.Response:
        return await self.rest("POST", f"rpc/{fn_name}", json=payload)
