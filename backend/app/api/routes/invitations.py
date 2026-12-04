"""Opening and accepting a team invitation link. The token travels in the request body, never the URL path."""

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.deps import DB
from app.api.schemas import InviteAcceptIn, InvitePreviewIn, InvitePreviewOut, MeOut
from app.core.errors import FieldError
from app.core.rate_limit import client_ip, enforce
from app.core.security import hash_password, hash_token, password_problem
from app.models.accounts import Invitation, Membership, User, utcnow
from app.services import audit
from app.services.auth import SESSION_COOKIE, find_session, me_payload, start_session

router = APIRouter(prefix="/invitations", tags=["invitations"])

INVALID = "This invitation is not valid. It may have expired, been cancelled or already been used."


def _open_invitation(db, token: str, lock: bool = False) -> Invitation:
    query = select(Invitation).where(Invitation.token_hash == hash_token(token), Invitation.kind == "team")
    invitation = db.scalar(query.with_for_update() if lock else query)
    if (
        invitation is None
        or invitation.accepted_at
        or invitation.revoked_at
        or invitation.expires_at <= utcnow()
        or invitation.organisation.deleted_at is not None
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=INVALID)
    return invitation


@router.post("/preview", response_model=InvitePreviewOut, summary="See what an invitation is for")
def preview(body: InvitePreviewIn, request: Request, db: DB) -> InvitePreviewOut:
    enforce(f"invite-preview:{client_ip(request)}", limit=30, window_seconds=600, message="Too many attempts. Try again later.")
    invitation = _open_invitation(db, body.token)
    exists = db.scalar(select(User.id).where(User.email == invitation.email, User.deleted_at.is_(None))) is not None
    return InvitePreviewOut(
        organisation_name=invitation.organisation.name,
        organisation_kind=invitation.organisation.kind,
        role=invitation.role,
        email=invitation.email,
        expires_at=invitation.expires_at,
        account_exists=exists,
    )


@router.post("/accept", response_model=MeOut, summary="Accept an invitation")
def accept(body: InviteAcceptIn, request: Request, response: Response, db: DB) -> MeOut:
    ip = client_ip(request)
    enforce(f"invite-accept:{ip}", limit=10, window_seconds=600, message="Too many attempts. Try again later.")
    # Row lock: if the same link is opened twice at once, only one acceptance wins.
    invitation = _open_invitation(db, body.token, lock=True)
    existing = db.scalar(select(User).where(User.email == invitation.email, User.deleted_at.is_(None)))
    session = find_session(db, request.cookies.get(SESSION_COOKIE))

    if existing:
        if session is None or session.user_id != existing.id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email already exists. Log in with it, then open the invitation link again.",
            )
        user = existing
    else:
        if not body.full_name:
            raise FieldError("full_name", "Enter your full name.")
        if not body.password:
            raise FieldError("password", "Choose a password.")
        problem = password_problem(body.password, invitation.email)
        if problem:
            raise FieldError("password", problem)
        user = User(
            email=invitation.email,
            full_name=body.full_name,
            password_hash=hash_password(body.password),
            password_changed_at=utcnow(),
        )
        db.add(user)

    try:
        db.flush()
        db.add(Membership(user_id=user.id, organisation_id=invitation.organisation_id, role=invitation.role))
        invitation.accepted_at = utcnow()
        invitation.accepted_by_user_id = user.id
        if session is None:
            start_session(db, user, request, response)
        audit.record(
            db, "org.invitation_accepted", actor_user_id=user.id, organisation_id=invitation.organisation_id, ip=ip,
            detail={"role": invitation.role},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You are already a member of this organisation.") from None
    return me_payload(db, user)
