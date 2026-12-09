"""Sign up, log in (with MFA), log out, password reset, MFA setup and session management."""

import hashlib
import uuid
import secrets
from datetime import timedelta

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import DB, CurrentSession, CurrentUser, SessionUser
from app.api.schemas import (
    ChangePasswordIn,
    CsrfOut,
    ForgotPasswordIn,
    LoginIn,
    LoginOut,
    MeOut,
    MessageOut,
    MfaCodeIn,
    MfaDisableIn,
    MfaSetupOut,
    MfaVerifyIn,
    PasswordConfirmIn,
    RecoveryCodesOut,
    ResetPasswordIn,
    SessionInfo,
    SessionOut,
    SignupIn,
)
from app.core import totp
from app.core.config import get_settings
from app.core.crypto import decrypt, encrypt
from app.core.csrf import CSRF_COOKIE
from app.core.errors import FieldError
from app.core.rate_limit import client_ip, enforce
from app.core.security import hash_password, hash_token, new_token, password_problem, verify_password
from app.core.text import clean_email
from app.models.accounts import (
    AuthSession,
    MfaChallenge,
    Membership,
    Organisation,
    PasswordResetToken,
    RecoveryCode,
    User,
    utcnow,
)
from app.models.enums import OrgKind, Role
from app.services import audit, mailer
from app.services.auth import (
    SESSION_COOKIE,
    clear_cookies,
    find_session,
    me_payload,
    requires_mfa,
    revoke_sessions,
    set_csrf_cookie,
    start_session,
)

router = APIRouter(prefix="/auth", tags=["auth"])

WRONG_LOGIN = "Email or password is incorrect."
TOO_MANY = "Too many attempts. Wait a few minutes, then try again."
MFA_COOKIE = "cs_mfa"
RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I/L


def _normalise_code(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


def _code_hash(code: str) -> str:
    return hashlib.sha256(_normalise_code(code).encode()).hexdigest()


def _new_recovery_codes(db, user: User) -> list[str]:
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    codes = []
    for _ in range(8):
        raw = "".join(secrets.choice(RECOVERY_ALPHABET) for _ in range(10))
        codes.append(f"{raw[:5]}-{raw[5:]}")
        db.add(RecoveryCode(user_id=user.id, code_hash=_code_hash(raw)))
    return codes


# ---------------------------------------------------------------- tokens and sign-up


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
    user = User(
        email=body.email, full_name=body.full_name, password_hash=hash_password(body.password), password_changed_at=utcnow()
    )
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


# ---------------------------------------------------------------- login, MFA step, logout


@router.post("/login", response_model=LoginOut, summary="Log in (step 1: email and password)")
def login(body: LoginIn, request: Request, response: Response, db: DB) -> LoginOut:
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

    if user.mfa_enabled_at is not None:
        # Password is right; now ask for the authenticator code. No session yet.
        token = new_token()
        db.add(MfaChallenge(token_hash=hash_token(token), user_id=user.id, expires_at=now + timedelta(minutes=5)))
        audit.record(db, "auth.mfa_challenge", actor_user_id=user.id, ip=ip)
        db.commit()
        response.set_cookie(
            MFA_COOKIE, token, httponly=True, samesite="strict", secure=settings.cookie_secure, max_age=300, path="/api/v1/auth"
        )
        return LoginOut(status="mfa_required")

    user.last_login_at = now
    start_session(db, user, request, response)
    audit.record(db, "auth.login", actor_user_id=user.id, ip=ip)
    db.commit()
    return LoginOut(status="ok", me=me_payload(db, user))


@router.post("/mfa/verify", response_model=LoginOut, summary="Log in (step 2: authenticator or recovery code)")
def mfa_verify(body: MfaVerifyIn, request: Request, response: Response, db: DB) -> LoginOut:
    ip = client_ip(request)
    enforce(f"mfa-ip:{ip}", limit=15, window_seconds=60, message=TOO_MANY)
    token = request.cookies.get(MFA_COOKIE)
    now = utcnow()
    challenge = (
        db.scalar(select(MfaChallenge).where(MfaChallenge.token_hash == hash_token(token)).with_for_update())
        if token
        else None
    )
    if challenge is None or challenge.used_at or challenge.expires_at <= now or challenge.attempts >= 5:
        response.delete_cookie(MFA_COOKIE, path="/api/v1/auth")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="This sign-in expired. Log in again.")

    user = db.get(User, challenge.user_id)
    ok = False
    if body.code and user.mfa_secret_enc:
        secret = decrypt(user.mfa_secret_enc)
        step = totp.verify(secret, body.code, user.mfa_last_step) if secret else None
        if step is not None:
            user.mfa_last_step = step
            ok = True
    elif body.recovery_code:
        code = db.scalar(
            select(RecoveryCode).where(
                RecoveryCode.user_id == user.id,
                RecoveryCode.code_hash == _code_hash(body.recovery_code),
                RecoveryCode.used_at.is_(None),
            )
        )
        if code:
            code.used_at = now
            ok = True
            audit.record(db, "auth.recovery_code_used", actor_user_id=user.id, ip=ip)

    if not ok:
        challenge.attempts += 1
        audit.record(db, "auth.mfa_failed", actor_user_id=user.id, ip=ip)
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="That code is not correct.")

    challenge.used_at = now
    user.last_login_at = now
    start_session(db, user, request, response)
    audit.record(db, "auth.login", actor_user_id=user.id, ip=ip, detail={"mfa": True})
    db.commit()
    response.delete_cookie(MFA_COOKIE, path="/api/v1/auth")
    return LoginOut(status="ok", me=me_payload(db, user))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, summary="Log out")
def logout(request: Request, response: Response, db: DB, session: CurrentSession) -> Response:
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
    return SessionOut(me=me_payload(db, session.user) if session else None,
                      idle_timeout_minutes=get_settings().session_idle_minutes)


@router.get("/heartbeat", response_model=MessageOut, summary="Keeps an active session alive (the website calls it while you work)")
def heartbeat(_: SessionUser) -> MessageOut:
    # Finding the session already refreshed its last-seen time; nothing else to do.
    return MessageOut(detail="ok")


@router.get("/me", response_model=MeOut, summary="The logged-in user and their workspaces")
def me(user: SessionUser, db: DB) -> MeOut:
    return me_payload(db, user)


# ---------------------------------------------------------------- passwords

FORGOT_REPLY = "If an account exists for that email, a reset link is on its way. It works for 15 minutes."


@router.post("/password/forgot", response_model=MessageOut, status_code=status.HTTP_202_ACCEPTED, summary="Send a reset link")
def forgot_password(body: ForgotPasswordIn, request: Request, db: DB) -> MessageOut:
    ip = client_ip(request)
    email = clean_email(body.email)
    enforce(f"forgot-ip:{ip}", limit=5, window_seconds=900, message=TOO_MANY)
    enforce(f"forgot-email:{email}", limit=3, window_seconds=3600, message=TOO_MANY)
    user = db.scalar(select(User).where(User.email == email, User.deleted_at.is_(None)))
    if user and not user.is_demo:
        now = utcnow()
        # Older links stop working as soon as a new one is requested.
        for old in db.scalars(
            select(PasswordResetToken).where(PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None))
        ):
            old.used_at = now
        token = new_token()
        db.add(PasswordResetToken(token_hash=hash_token(token), user_id=user.id, expires_at=now + timedelta(minutes=15)))
        audit.record(db, "auth.password_reset_requested", actor_user_id=user.id, ip=ip)
        db.commit()
        # The token sits after "#", so it never reaches server logs or Referer headers.
        link = f"{get_settings().app_url}/reset-password#token={token}"
        mailer.send(
            user.email,
            "Reset your CyberSPECTRA password",
            f"Hello {user.full_name},\n\nUse this link within 15 minutes to choose a new password:\n{link}\n\n"
            "If you did not ask for this, ignore this email. Your password stays the same.",
        )
    return MessageOut(detail=FORGOT_REPLY)


@router.post("/password/reset", response_model=MessageOut, summary="Choose a new password with a reset link")
def reset_password(body: ResetPasswordIn, request: Request, db: DB) -> MessageOut:
    ip = client_ip(request)
    enforce(f"reset-ip:{ip}", limit=10, window_seconds=900, message=TOO_MANY)
    now = utcnow()
    record = db.scalar(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == hash_token(body.token)).with_for_update()
    )
    if record is None or record.used_at or record.expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="This reset link is invalid or has expired. Request a new one."
        )
    user = db.get(User, record.user_id)
    problem = password_problem(body.password, user.email)
    if problem:
        raise FieldError("password", problem)
    user.password_hash = hash_password(body.password)
    user.password_changed_at = now
    user.failed_login_count = 0
    user.locked_until = None
    record.used_at = now
    revoked = revoke_sessions(db, user.id)
    audit.record(db, "auth.password_reset", actor_user_id=user.id, ip=ip, detail={"sessions_revoked": revoked})
    db.commit()
    return MessageOut(detail="Password changed. Log in with your new password.")


@router.post("/password/change", response_model=MessageOut, summary="Change your password")
def change_password(body: ChangePasswordIn, request: Request, db: DB, user: CurrentUser, session: CurrentSession) -> MessageOut:
    enforce(f"change-pw:{user.id}", limit=5, window_seconds=900, message=TOO_MANY)
    if not verify_password(body.current_password, user.password_hash):
        raise FieldError("current_password", "Your current password is not correct.", status_code=status.HTTP_400_BAD_REQUEST)
    problem = password_problem(body.new_password, user.email)
    if problem:
        raise FieldError("new_password", problem)
    user.password_hash = hash_password(body.new_password)
    user.password_changed_at = utcnow()
    revoked = revoke_sessions(db, user.id, keep=session)
    audit.record(db, "auth.password_changed", actor_user_id=user.id, ip=client_ip(request), detail={"sessions_revoked": revoked})
    db.commit()
    return MessageOut(detail="Password changed. Other devices have been logged out.")


# ---------------------------------------------------------------- MFA setup


@router.post("/mfa/setup", response_model=MfaSetupOut, summary="Start setting up an authenticator app")
def mfa_setup(user: SessionUser, db: DB) -> MfaSetupOut:
    if user.mfa_enabled_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Two-factor authentication is already on.")
    # Reuse an unfinished setup, so a refresh (or a second request) shows the same QR code.
    secret = decrypt(user.mfa_pending_secret_enc) if user.mfa_pending_secret_enc else None
    if not secret:
        secret = totp.new_secret()
        user.mfa_pending_secret_enc = encrypt(secret)
        db.commit()
    return MfaSetupOut(secret=secret, otpauth_uri=totp.provisioning_uri(secret, user.email))


@router.post("/mfa/enable", response_model=RecoveryCodesOut, summary="Confirm the first code and turn MFA on")
def mfa_enable(body: MfaCodeIn, request: Request, user: SessionUser, db: DB) -> RecoveryCodesOut:
    enforce(f"mfa-enable:{user.id}", limit=10, window_seconds=600, message=TOO_MANY)
    if user.mfa_enabled_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Two-factor authentication is already on.")
    secret = decrypt(user.mfa_pending_secret_enc) if user.mfa_pending_secret_enc else None
    if not secret:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Start the setup again.")
    step = totp.verify(secret, body.code, None)
    if step is None:
        raise FieldError("code", "That code is not correct. Check the time on your phone and try the newest code.")
    user.mfa_secret_enc = user.mfa_pending_secret_enc
    user.mfa_pending_secret_enc = None
    user.mfa_enabled_at = utcnow()
    user.mfa_last_step = step
    codes = _new_recovery_codes(db, user)
    audit.record(db, "auth.mfa_enabled", actor_user_id=user.id, ip=client_ip(request))
    db.commit()
    return RecoveryCodesOut(recovery_codes=codes)


@router.post("/mfa/recovery-codes", response_model=RecoveryCodesOut, summary="Replace your recovery codes")
def mfa_new_recovery_codes(body: PasswordConfirmIn, request: Request, user: CurrentUser, db: DB) -> RecoveryCodesOut:
    if user.mfa_enabled_at is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Turn on two-factor authentication first.")
    if not verify_password(body.password, user.password_hash):
        raise FieldError("password", "Your password is not correct.", status_code=status.HTTP_400_BAD_REQUEST)
    codes = _new_recovery_codes(db, user)
    audit.record(db, "auth.recovery_codes_replaced", actor_user_id=user.id, ip=client_ip(request))
    db.commit()
    return RecoveryCodesOut(recovery_codes=codes)


@router.post("/mfa/disable", response_model=MessageOut, summary="Turn off two-factor authentication")
def mfa_disable(body: MfaDisableIn, request: Request, user: CurrentUser, db: DB) -> MessageOut:
    if user.mfa_enabled_at is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Two-factor authentication is already off.")
    if requires_mfa(db, user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Your role requires two-factor authentication, so it cannot be turned off."
        )
    if not verify_password(body.password, user.password_hash):
        raise FieldError("password", "Your password is not correct.", status_code=status.HTTP_400_BAD_REQUEST)
    secret = decrypt(user.mfa_secret_enc) if user.mfa_secret_enc else None
    if not secret or totp.verify(secret, body.code, user.mfa_last_step) is None:
        raise FieldError("code", "That code is not correct.", status_code=status.HTTP_400_BAD_REQUEST)
    user.mfa_secret_enc = None
    user.mfa_enabled_at = None
    user.mfa_last_step = None
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    audit.record(db, "auth.mfa_disabled", actor_user_id=user.id, ip=client_ip(request))
    db.commit()
    return MessageOut(detail="Two-factor authentication is off.")


# ---------------------------------------------------------------- sessions


@router.get("/sessions", response_model=list[SessionInfo], summary="Devices where you are logged in")
def list_sessions(user: CurrentUser, session: CurrentSession, db: DB) -> list[SessionInfo]:
    now = utcnow()
    rows = db.scalars(
        select(AuthSession)
        .where(AuthSession.user_id == user.id, AuthSession.revoked_at.is_(None), AuthSession.expires_at > now)
        .order_by(AuthSession.last_seen_at.desc())
    ).all()
    return [
        SessionInfo(
            id=s.id,
            created_at=s.created_at,
            last_seen_at=s.last_seen_at,
            expires_at=s.expires_at,
            ip=s.ip,
            user_agent=s.user_agent,
            current=s.id == session.id,
        )
        for s in rows
    ]


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Log out one device")
def revoke_session(session_id: uuid.UUID, request: Request, user: CurrentUser, db: DB) -> Response:
    target = db.scalar(select(AuthSession).where(AuthSession.id == session_id, AuthSession.user_id == user.id))
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    target.revoked_at = target.revoked_at or utcnow()
    audit.record(db, "auth.session_revoked", actor_user_id=user.id, ip=client_ip(request))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/sessions/revoke-others", response_model=MessageOut, summary="Log out every other device")
def revoke_other_sessions(request: Request, user: CurrentUser, session: CurrentSession, db: DB) -> MessageOut:
    count = revoke_sessions(db, user.id, keep=session)
    audit.record(db, "auth.sessions_revoked_others", actor_user_id=user.id, ip=client_ip(request), detail={"count": count})
    db.commit()
    return MessageOut(detail=f"Logged out {count} other device{'s' if count != 1 else ''}.")
