from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).resolve().parents[2] / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    supabase_url: str = ""
    supabase_secret_key: str = ""
    supabase_jwks_url: str = ""
    gemini_api_key: str = ""
    allowed_origins: str = "http://localhost:3000"
    max_concurrent_ws_per_user: int = 1
    max_session_duration_seconds: int = 1200

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def has_live_supabase(self) -> bool:
        return (
            self.supabase_url.startswith("https://")
            and self.supabase_secret_key.startswith("sb_secret_")
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
