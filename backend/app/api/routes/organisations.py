"""Organisation details, members, invitations and supervisor links.

Rules (all checked here, on the server):
- Only members of an organisation can see it (others get 404, so IDs cannot be probed).
- Entity admins invite entity roles; lead examiners invite supervisor roles.
- A lead examiner creates link codes; an entity admin enters one to link the entity to that supervisor.
"""

import hashlib
import secrets
import uuid
from datetime import timedelta

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.deps import DB, CurrentUser
from app.api.schemas import (
    InvitationOut,
    LinkCodeOut,
    LinkedOrganisationOut,
    LinkIn,
    MemberOut,
    OrganisationOut,
    TeamInviteIn,
    TeamInviteOut,
)
from app.core.config import get_settings
from app.core.rate_limit import client_ip, enforce
from app.core.security import hash_token, new_token
from app.models.accounts import Invitation, Membership, Organisation, SupervisionLink, User, utcnow
from app.models.enums import OrgKind, Role
from app.services import audit, mailer

router = APIRouter(prefix="/organisations", tags=["organisations"])

INVITABLE: dict[Role, set[Role]] = {
    Role.ENTITY_ADMIN: {Role.ENTITY_ADMIN, Role.DATA_STEWARD, Role.EXECUTIVE_VIEWER},
    Role.LEAD_EXAMINER: {Role.LEAD_EXAMINER, Role.EXAMINER, Role.AUDITOR},
}
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
INVITE_DAYS = 7


def link_code_hash(code: str) -> str:
    """Codes look like CS-ABCD-EFGH. Only the last 8 letters matter, so the prefix and dashes are optional."""
    normalised = "".join(ch for ch in code.upper() if ch.isalnum())[-8:]
    return hashlib.sha256(normalised.encode()).hexdigest()


def _membership(db, user: User, organisation_id: uuid.UUID) -> Membership:
    membership = db.scalar(
        select(Membership)
        .join(Organisation)
        .where(
            Membership.user_id == user.id,
            Membership.organisation_id == organisation_id,
            Organisation.deleted_at.is_(None),
        )
    )
    if membership is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    return membership


def _require_inviter(membership: Membership) -> None:
    if membership.role not in INVITABLE:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your role cannot manage invitations.")


@router.get("/{organisation_id}", response_model=OrganisationOut, summary="One organisation you belong to")
def get_organisation(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> OrganisationOut:
    if user.is_platform_admin:
        organisation = db.scalar(
            select(Organisation).where(Organisation.id == organisation_id, Organisation.deleted_at.is_(None))
        )
        if organisation is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    else:
        organisation = _membership(db, user, organisation_id).organisation
    return OrganisationOut.model_validate(organisation, from_attributes=True)


@router.get("/{organisation_id}/members", response_model=list[MemberOut], summary="People in this organisation")
def list_members(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> list[MemberOut]:
    _membership(db, user, organisation_id)
    rows = db.execute(
        select(Membership, User)
        .join(User, User.id == Membership.user_id)
        .where(Membership.organisation_id == organisation_id, User.deleted_at.is_(None))
        .order_by(Membership.created_at)
    ).all()
    return [
        MemberOut(
            user_id=u.id,
            full_name=u.full_name,
            email=u.email,
            role=m.role,
            joined_at=m.created_at,
            mfa_enabled=u.mfa_enabled_at is not None,
        )
        for m, u in rows
    ]


@router.get("/{organisation_id}/invitations", response_model=list[InvitationOut], summary="Pending invitations")
def list_invitations(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> list[InvitationOut]:
    _require_inviter(_membership(db, user, organisation_id))
    now = utcnow()
    rows = db.scalars(
        select(Invitation)
        .where(
            Invitation.organisation_id == organisation_id,
            Invitation.accepted_at.is_(None),
            Invitation.revoked_at.is_(None),
            Invitation.expires_at > now,
        )
        .order_by(Invitation.created_at.desc())
    ).all()
    return [InvitationOut.model_validate(i, from_attributes=True) for i in rows]


@router.post(
    "/{organisation_id}/invitations",
    response_model=TeamInviteOut,
    status_code=status.HTTP_201_CREATED,
    summary="Invite a teammate by email",
)
def invite_teammate(organisation_id: uuid.UUID, body: TeamInviteIn, request: Request, user: CurrentUser, db: DB) -> TeamInviteOut:
    membership = _membership(db, user, organisation_id)
    _require_inviter(membership)
    if body.role not in INVITABLE[Role(membership.role)]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You cannot invite someone with that role.")
    enforce(f"invite:{organisation_id}", limit=30, window_seconds=3600, message="Too many invitations. Try again later.")
    already = db.scalar(
        select(Membership.id)
        .join(User, User.id == Membership.user_id)
        .where(Membership.organisation_id == organisation_id, User.email == body.email, User.deleted_at.is_(None))
    )
    if already:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This person is already a member.")

    token = new_token()
    invitation = Invitation(
        token_hash=hash_token(token),
        kind="team",
        organisation_id=organisation_id,
        role=body.role,
        email=body.email,
        created_by_user_id=user.id,
        expires_at=utcnow() + timedelta(days=INVITE_DAYS),
    )
    db.add(invitation)
    db.flush()
    audit.record(
        db, "org.invitation_created", actor_user_id=user.id, organisation_id=organisation_id, ip=client_ip(request),
        detail={"role": body.role, "invitation_id": str(invitation.id)},
    )
    db.commit()
    link = f"{get_settings().app_url}/join#token={token}"
    mailer.send(
        body.email,
        f"You are invited to {membership.organisation.name} on CyberSPECTRA",
        f"{user.full_name} invited you to join {membership.organisation.name} on CyberSPECTRA.\n\n"
        f"Open this link within {INVITE_DAYS} days to accept:\n{link}\n",
    )
    return TeamInviteOut(id=invitation.id, email=body.email, role=body.role, link=link, expires_at=invitation.expires_at)


@router.post(
    "/{organisation_id}/link-codes",
    response_model=LinkCodeOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a code an entity can use to link to this supervisor",
)
def create_link_code(organisation_id: uuid.UUID, request: Request, user: CurrentUser, db: DB) -> LinkCodeOut:
    membership = _membership(db, user, organisation_id)
    if membership.organisation.kind != OrgKind.SUPERVISOR or membership.role != Role.LEAD_EXAMINER:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only a lead examiner can create link codes.")
    raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
    invitation = Invitation(
        token_hash=link_code_hash(raw),
        kind="entity_link",
        organisation_id=organisation_id,
        created_by_user_id=user.id,
        expires_at=utcnow() + timedelta(days=INVITE_DAYS),
    )
    db.add(invitation)
    db.flush()
    audit.record(db, "org.link_code_created", actor_user_id=user.id, organisation_id=organisation_id, ip=client_ip(request))
    db.commit()
    return LinkCodeOut(id=invitation.id, code=f"CS-{raw[:4]}-{raw[4:]}", expires_at=invitation.expires_at)


@router.delete("/{organisation_id}/invitations/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Cancel an invitation")
def revoke_invitation(organisation_id: uuid.UUID, invitation_id: uuid.UUID, request: Request, user: CurrentUser, db: DB) -> Response:
    _require_inviter(_membership(db, user, organisation_id))
    invitation = db.scalar(
        select(Invitation).where(Invitation.id == invitation_id, Invitation.organisation_id == organisation_id)
    )
    if invitation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    invitation.revoked_at = invitation.revoked_at or utcnow()
    audit.record(db, "org.invitation_revoked", actor_user_id=user.id, organisation_id=organisation_id, ip=client_ip(request))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{organisation_id}/links", response_model=list[LinkedOrganisationOut], summary="Linked supervisors or entities")
def list_links(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> list[LinkedOrganisationOut]:
    organisation = _membership(db, user, organisation_id).organisation
    if organisation.kind == OrgKind.SUPERVISOR:
        query = select(SupervisionLink, Organisation).join(Organisation, Organisation.id == SupervisionLink.entity_org_id)
        query = query.where(SupervisionLink.supervisor_org_id == organisation_id)
    else:
        query = select(SupervisionLink, Organisation).join(Organisation, Organisation.id == SupervisionLink.supervisor_org_id)
        query = query.where(SupervisionLink.entity_org_id == organisation_id)
    rows = db.execute(query.where(Organisation.deleted_at.is_(None)).order_by(SupervisionLink.created_at.desc())).all()
    return [
        LinkedOrganisationOut(organisation=OrganisationOut.model_validate(o, from_attributes=True), linked_at=link.created_at)
        for link, o in rows
    ]


@router.post("/{organisation_id}/link", response_model=LinkedOrganisationOut, status_code=status.HTTP_201_CREATED, summary="Link this entity to a supervisor")
def link_to_supervisor(organisation_id: uuid.UUID, body: LinkIn, request: Request, user: CurrentUser, db: DB) -> LinkedOrganisationOut:
    membership = _membership(db, user, organisation_id)
    if membership.organisation.kind != OrgKind.ENTITY or membership.role != Role.ENTITY_ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only an entity admin can link to a supervisor.")
    # Link codes are short, so guessing is slowed down hard.
    enforce(f"link:{user.id}", limit=10, window_seconds=3600, message="Too many attempts. Try again later.")
    now = utcnow()
    invitation = db.scalar(
        select(Invitation)
        .where(Invitation.token_hash == link_code_hash(body.code), Invitation.kind == "entity_link")
        .with_for_update()
    )
    if invitation is None or invitation.accepted_at or invitation.revoked_at or invitation.expires_at <= now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This code is not valid or has expired.")
    link = SupervisionLink(supervisor_org_id=invitation.organisation_id, entity_org_id=organisation_id)
    try:
        db.add(link)
        invitation.accepted_at = now
        invitation.accepted_by_user_id = user.id
        db.flush()
        audit.record(
            db, "org.linked_to_supervisor", actor_user_id=user.id, organisation_id=organisation_id, ip=client_ip(request),
            detail={"supervisor_org_id": str(invitation.organisation_id)},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Already linked to this supervisor.") from None
    supervisor = db.get(Organisation, invitation.organisation_id)
    return LinkedOrganisationOut(organisation=OrganisationOut.model_validate(supervisor, from_attributes=True), linked_at=link.created_at)
