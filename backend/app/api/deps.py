"""Reusable checks that routes depend on. Every permission is decided here, on the server."""

from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.accounts import AuthSession, User
from app.services.auth import SESSION_COOKIE, find_session

DB = Annotated[Session, Depends(get_db)]


def current_session(request: Request, db: DB) -> AuthSession:
    session = find_session(db, request.cookies.get(SESSION_COOKIE))
    if session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Log in to continue.")
    return session


def current_user(session: Annotated[AuthSession, Depends(current_session)]) -> User:
    return session.user


def platform_admin(user: Annotated[User, Depends(current_user)]) -> User:
    if not user.is_platform_admin:
        # 404, not 403: the admin area should not even be confirmed to exist.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]
PlatformAdmin = Annotated[User, Depends(platform_admin)]
