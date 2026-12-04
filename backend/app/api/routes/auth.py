"""Sign up, log in, log out, and "who am I"."""

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.deps import DB, CurrentUser, current_session
from app.api.schemas import CsrfOut, LoginIn, MeOut, SessionOut, SignupIn
from app.core.config import get_settings
from app.core.errors import FieldError
from app.core.csrf import CSRF_COOKIE
from app.core.rate_limit import client_ip, enforce
from app.core.security import hash_password, password_problem, verify_password
from app.core.text import clean_email
from app.models.accounts import AuthSession, Membership, Organisation, User, utcnow
from app.models.enums import OrgKind, Role
from app.services import audit
from app.services.auth import SESSION_COOKIE, clear_cookies, find_session, me_payload, set_csrf_cookie, start_session

router = APIRouter(prefix="/auth", tags=["auth"])

WRONG_LOGIN = "Email or password is incorrect."
TOO_MANY = "Too many attempts. Wait a few minutes, then try again."


@router.get("/csrf", response_model=CsrfOut, summary="Get a CSRF token (also set as a cookie)")
def csrf(request: Request, response: Response) -> CsrfOut:
    existing = request.cookies.get(CSRF_COOKIE)
    token = existing if existing and 20 <= len(existing) <= 100 else None
    return CsrfOut(csrf_token=set_csrf_cookie(response, token))


@router.post("/signup", response_model=MeOut, status_code=status.HTTP_201_CREATED, summary="Create an entity workspace")
def signup(body: SignupIn, request: Request, response: Response, db: DB) -> MeOut:
    ip = client_ip(request)
    enforce(f"signup:{ip}", limit=5, window_seconds=600, message=TOO_MANY)

    problem = password_problem(body.password, body.email)
    if problem:
        raise FieldError("password", problem)
    if db.scalar(select(User.id).where(User.email == body.email, User.deleted_at.is_(None))):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Log in instead.",
        )

    organisation = Organisation(
        name=body.organisation_name, kind=OrgKind.ENTITY, sector=body.sector, size_band=body.size_band
    )
    user = User(email=body.email, full_name=body.full_name, password_hash=hash_password(body.password))
    try:
        db.add_all([organisation, user])
        db.flush()  # the unique email index is checked here
        db.add(Membership(user_id=user.id, organisation_id=organisation.id, role=Role.ENTITY_ADMIN))
        start_session(db, user, request, response)
        user.last_login_at = utcnow()
        audit.record(db, "account.signup", actor_user_id=user.id, organisation_id=organisation.id, ip=ip)
        db.commit()
    except IntegrityError:  # two sign-ups with the same email at the same moment: the database lets one win
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists. Log in instead."
        ) from None
    return me_payload(db, user)


@router.post("/login", response_model=MeOut, summary="Log in")
def login(body: LoginIn, request: Request, response: Response, db: DB) -> MeOut:
    settings = get_settings()
    ip = client_ip(request)
    email = clean_email(body.email)
    enforce(f"login-ip:{ip}", limit=20, window_seconds=60, message=TOO_MANY)
    enforce(f"login-email:{email}", limit=10, window_seconds=900, message=TOO_MANY)

    user = db.scalar(select(User).where(User.email == email, User.deleted_at.is_(None)))
    now = utcnow()
    if user and user.locked_until and user.locked_until > now:
        verify_password(body.password, None)  # same timing as a normal attempt
        audit.record(db, "auth.login_blocked_locked", actor_user_id=user.id, ip=ip)
        db.commit()
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=TOO_MANY)

    if not verify_password(body.password, user.password_hash if user else None):
        if user:
            user.failed_login_count += 1
            if user.failed_login_count >= settings.lockout_threshold:
                user.locked_until = now + timedelta(minutes=settings.lockout_minutes)
                user.failed_login_count = 0
                audit.record(db, "auth.account_locked", actor_user_id=user.id, ip=ip)
            audit.record(db, "auth.login_failed", actor_user_id=user.id, ip=ip)
        else:
            audit.record(db, "auth.login_failed_unknown_email", ip=ip)
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=WRONG_LOGIN)

    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now
    start_session(db, user, request, response)
    audit.record(db, "auth.login", actor_user_id=user.id, ip=ip)
    db.commit()
    return me_payload(db, user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, summary="Log out")
def logout(request: Request, response: Response, db: DB, session: AuthSession = Depends(current_session)) -> Response:
    session.revoked_at = utcnow()
    audit.record(db, "auth.logout", actor_user_id=session.user_id, ip=client_ip(request))
    db.commit()
    clear_cookies(response)
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get("/session", response_model=SessionOut, summary="Who is logged in, or null (never a 401)")
def session_status(request: Request, db: DB) -> SessionOut:
    # The website calls this on every page load; answering 200 keeps the browser console clean for visitors.
    session = find_session(db, request.cookies.get(SESSION_COOKIE))
    return SessionOut(me=me_payload(db, session.user) if session else None)


@router.get("/me", response_model=MeOut, summary="The logged-in user and their workspaces")
def me(user: CurrentUser, db: DB) -> MeOut:
    return me_payload(db, user)
