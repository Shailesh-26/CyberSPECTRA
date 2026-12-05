"""One-click demo login. Demo accounts are read-only (app/api/deps.py) and see only the demo workspace."""

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import select

from app.api.deps import DB
from app.api.schemas import DemoLoginIn, DemoStatusOut, LoginOut
from app.core.config import get_settings
from app.core.rate_limit import client_ip, enforce
from app.models.accounts import User, utcnow
from app.seed.loader import DEMO_PERSONAS
from app.services import audit
from app.services.auth import me_payload, start_session

router = APIRouter(prefix="/auth/demo", tags=["demo"])

NOT_READY = "The demo workspace has not been built yet. Run: python -m app.scripts.seed_demo"


def _demo_user(db, persona: str) -> User | None:
    email = DEMO_PERSONAS[persona][0]
    return db.scalar(select(User).where(User.email == email, User.is_demo.is_(True), User.deleted_at.is_(None)))


@router.get("", response_model=DemoStatusOut, summary="Is the demo available?")
def demo_status(db: DB) -> DemoStatusOut:
    enabled = get_settings().demo_enabled
    return DemoStatusOut(enabled=enabled, ready=enabled and _demo_user(db, "supervisor") is not None)


@router.post("", response_model=LoginOut, summary="Log in to the read-only demo workspace")
def demo_login(body: DemoLoginIn, request: Request, response: Response, db: DB) -> LoginOut:
    if not get_settings().demo_enabled:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    ip = client_ip(request)
    enforce(f"demo-ip:{ip}", limit=20, window_seconds=600, message="Too many demo logins. Wait a few minutes.")
    user = _demo_user(db, body.persona)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=NOT_READY)
    user.last_login_at = utcnow()
    start_session(db, user, request, response)
    audit.record(db, "auth.demo_login", actor_user_id=user.id, ip=ip, detail={"persona": body.persona})
    db.commit()
    return LoginOut(status="ok", me=me_payload(db, user))
