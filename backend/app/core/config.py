"""Application settings, read from environment variables or the backend/.env file."""

from functools import lru_cache
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "CyberSPECTRA"
    app_title: str = "AI-Integrated SOC Supervisory Analytics and Cyber Risk Optimization System"
    environment: Literal["development", "production"] = "development"
    app_mode: Literal["online", "offline"] = "online"
    database_url: str = "postgresql+psycopg://cyberspectra:change-me@localhost:5432/cyberspectra"
    # Separate database used only by the automated tests. Its name must end in "_test".
    test_database_url: str | None = None
    cors_origins: str = "http://localhost:5173"

    # Secret used to encrypt MFA secrets. Required. Generate one with:
    #   python -c "import secrets; print(secrets.token_urlsafe(48))"
    secret_key: str | None = None
    # Address of the website, used in links inside emails (password reset, invitations).
    app_url: str = "http://localhost:5173"

    # Email (optional). Without SMTP_HOST, development prints emails in the backend terminal.
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str = "CyberSPECTRA <no-reply@cyberspectra.local>"

    # Sessions
    session_hours: int = 12
    # Lock an account for this many minutes after this many wrong passwords in a row.
    lockout_threshold: int = 5
    lockout_minutes: int = 15

    # Log out after this many minutes without any activity (the website warns 2 minutes before).
    session_idle_minutes: int = 15
    # Uploads: where files are kept (never inside the website), and the limits per file.
    upload_dir: str = "storage/uploads"
    upload_max_mb: int = 50
    upload_max_rows: int = 500_000

    # Demo workspace: one-click, read-only demo accounts (built by `python -m app.scripts.seed_demo`).
    demo_enabled: bool = True
    # Development only: wait this many milliseconds before answering data requests, to see loading skeletons.
    dev_latency_ms: int = 0

    @field_validator("app_mode", "environment", mode="before")
    @classmethod
    def _lowercase(cls, value: str) -> str:
        return value.strip().lower() if isinstance(value, str) else value

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def cookie_secure(self) -> bool:
        # Browsers only send Secure cookies over HTTPS; local development runs on plain http.
        return self.is_production


@lru_cache
def get_settings() -> Settings:
    return Settings()
