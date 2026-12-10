"""Sessions, cookies and the "who am I" payload."""

from datetime import timedelta

from fastapi import Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.schemas import MeOut, MembershipOut, OrganisationOut, UserOut
from app.core.config import get_settings
from app.core.csrf import CSRF_COOKIE
from app.core.rate_limit import client_ip
from app.core.security import hash_token, new_token
from app.models.accounts import AuthSession, Membership, User, utcnow
from app.models.enums import OrgKind

SESSION_COOKIE = "cs_session"


def set_csrf_cookie(response: Response, token: str | None = None) -> str:
    settings = get_settings()
    token = token or new_token()
    response.set_cookie(
        CSRF_COOKIE, token, httponly=False, samesite="strict", secure=settings.cookie_secure, path="/"
    )
    return token


def start_session(db: Session, user: User, request: Request, response: Response) -> AuthSession:
    settings = get_settings()
    token = new_token()
    session = AuthSession(
        token_hash=hash_token(token),
        user_id=user.id,
        expires_at=utcnow() + timedelta(hours=settings.session_hours),
        ip=client_ip(request),
        user_agent=(request.headers.get("user-agent") or "")[:255],
    )
    db.add(session)
    response.set_cookie(
        SESSION_COOKIE,
        token,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.session_hours * 3600,
        path="/",
    )
    # A fresh CSRF token for the new login.
    set_csrf_cookie(response)
    return session


def revoke_sessions(db: Session, user_id, keep: AuthSession | None = None) -> int:
    """Logs the user out everywhere (except `keep`). Returns how many sessions were revoked."""
    now = utcnow()
    count = 0
    for session in db.scalars(
        select(AuthSession).where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
    ):
        if keep is not None and session.id == keep.id:
            continue
        session.revoked_at = now
        count += 1
    return count


def clear_cookies(response: Response) -> None:
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.delete_cookie(CSRF_COOKIE, path="/")


def find_session(db: Session, token: str | None) -> AuthSession | None:
    if not token or len(token) > 100:
        return None
    session = db.scalar(
        select(AuthSession)
        .options(selectinload(AuthSession.user))
        .where(AuthSession.token_hash == hash_token(token), AuthSession.revoked_at.is_(None))
    )
    now = utcnow()
    if session is None or session.expires_at <= now or session.user.deleted_at is not None:
        return None
    # Idle timeout: a session unused for longer than SESSION_IDLE_MINUTES is ended for good.
    if now - session.last_seen_at > timedelta(minutes=get_settings().session_idle_minutes):
        session.revoked_at = now
        db.commit()
        return None
    if now - session.last_seen_at > timedelta(seconds=30):
        session.last_seen_at = now
        db.commit()
    return session


def active_memberships(db: Session, user: User) -> list[Membership]:
    rows = db.scalars(
        select(Membership).options(selectinload(Membership.organisation)).where(Membership.user_id == user.id)
    ).all()
    return [m for m in rows if m.organisation.deleted_at is None]


def requires_mfa(db: Session, user: User) -> bool:
    """Supervisors and platform admins must use two-factor authentication (demo accounts are read-only, so exempt)."""
    if user.is_demo:
        return False
    if user.is_platform_admin:
        return True
    return any(m.organisation.kind == OrgKind.SUPERVISOR for m in active_memberships(db, user))


def me_payload(db: Session, user: User) -> MeOut:
    memberships = active_memberships(db, user)
    required = not user.is_demo and (
        user.is_platform_admin or any(m.organisation.kind == OrgKind.SUPERVISOR for m in memberships)
    )
    enabled = user.mfa_enabled_at is not None
    return MeOut(
        user=UserOut(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            is_platform_admin=user.is_platform_admin,
            mfa_enabled=enabled,
            mfa_required=required,
            mfa_setup_required=required and not enabled,
            is_demo=user.is_demo,
        ),
        memberships=[
            MembershipOut(organisation=OrganisationOut.model_validate(m.organisation, from_attributes=True), role=m.role)
            for m in memberships
        ],
    )
