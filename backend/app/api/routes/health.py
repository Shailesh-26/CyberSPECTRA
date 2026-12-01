"""GET /api/health - tells the website whether the API and database are working."""

from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from app import __version__
from app.core.config import get_settings
from app.db import session as db_session

router = APIRouter(tags=["system"])


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    name: str
    title: str
    version: str
    mode: Literal["online", "offline"]
    environment: Literal["development", "production"]
    database: Literal["connected", "unreachable"]
    checked_at: datetime


@router.get("/health", response_model=HealthResponse, summary="System health check")
def health() -> HealthResponse:
    settings = get_settings()
    database_ok = db_session.check_database()
    return HealthResponse(
        status="ok" if database_ok else "degraded",
        name=settings.app_name,
        title=settings.app_title,
        version=__version__,
        mode=settings.app_mode,
        environment=settings.environment,
        database="connected" if database_ok else "unreachable",
        checked_at=datetime.now(UTC),
    )
