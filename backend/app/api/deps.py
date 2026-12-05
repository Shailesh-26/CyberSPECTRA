"""Reusable checks that routes depend on. Every permission is decided here, on the server."""

from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.accounts import AuthSession, User
from app.services.auth import SESSION_COOKIE, find_session, requires_mfa

DB = Annotated[Session, Depends(get_db)]


DEMO_ALLOWED_WRITES = {"/api/v1/auth/logout"}


def current_session(request: Request, db: DB) -> AuthSession:
    session = find_session(db, request.cookies.get(SESSION_COOKIE))
    if session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Log in to continue.")
    # Demo accounts are read-only: every change is refused here, whatever the route.
    if session.user.is_demo and request.method not in ("GET", "HEAD", "OPTIONS") and request.url.path not in DEMO_ALLOWED_WRITES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The demo is read-only. Create your own workspace to make changes.",
        )
    return session


def session_user(session: Annotated[AuthSession, Depends(current_session)]) -> User:
    """Logged in, but MFA setup may still be pending. Only for the MFA setup and logout routes."""
    return session.user


def current_user(user: Annotated[User, Depends(session_user)], db: DB) -> User:
    """Logged in and fully set up. Supervisors and admins without MFA are stopped here."""
    if user.mfa_enabled_at is None and requires_mfa(db, user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Set up two-factor authentication to continue."
        )
    return user


def platform_admin(user: Annotated[User, Depends(current_user)]) -> User:
    if not user.is_platform_admin:
        # 404, not 403: the admin area should not even be confirmed to exist.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    return user


CurrentSession = Annotated[AuthSession, Depends(current_session)]
SessionUser = Annotated[User, Depends(session_user)]
CurrentUser = Annotated[User, Depends(current_user)]
PlatformAdmin = Annotated[User, Depends(platform_admin)]
