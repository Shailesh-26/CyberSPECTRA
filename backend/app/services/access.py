"""Who may read which organisation's SOC records.

- Members of an organisation read its records.
- Members of a supervisor organisation read the records of entities linked to it.
- Platform admins do NOT read SOC records (least privilege); they only manage workspaces.
Anything else answers 404, so organisation IDs cannot be probed.
"""

import uuid
from dataclasses import dataclass
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.scoping import scope_to
from app.models.accounts import Membership, Organisation, SupervisionLink, User
from app.models.enums import OrgKind

NOT_FOUND = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")


@dataclass
class OrgAccess:
    organisation: Organisation
    relation: Literal["member", "supervisor"]
    role: str  # the user's role in their own organisation (entity role, or supervisor role)


def _memberships(db: Session, user: User) -> list[Membership]:
    return list(
        db.scalars(
            select(Membership)
            .join(Organisation)
            .where(Membership.user_id == user.id, Organisation.deleted_at.is_(None))
        )
    )


def require_org(db: Session, user: User, organisation_id: uuid.UUID) -> OrgAccess:
    """Checks access to one organisation and scopes row-level security to it alone."""
    org = db.scalar(select(Organisation).where(Organisation.id == organisation_id, Organisation.deleted_at.is_(None)))
    if org is None:
        raise NOT_FOUND
    memberships = _memberships(db, user)
    own = next((m for m in memberships if m.organisation_id == organisation_id), None)
    if own is not None:
        access = OrgAccess(org, "member", own.role)
    else:
        supervisor_ids = {m.organisation_id: m.role for m in memberships if m.organisation.kind == OrgKind.SUPERVISOR}
        link = db.scalar(
            select(SupervisionLink).where(
                SupervisionLink.entity_org_id == organisation_id,
                SupervisionLink.supervisor_org_id.in_(supervisor_ids or [uuid.UUID(int=0)]),
            )
        )
        if link is None:
            raise NOT_FOUND
        access = OrgAccess(org, "supervisor", supervisor_ids[link.supervisor_org_id])
    scope_to(db, [organisation_id])
    return access


def require_supervisor(db: Session, user: User, organisation_id: uuid.UUID) -> tuple[Organisation, list[Organisation]]:
    """A supervisor organisation the user belongs to, and its linked entities (RLS scoped to those entities)."""
    membership = next((m for m in _memberships(db, user) if m.organisation_id == organisation_id), None)
    if membership is None or membership.organisation.kind != OrgKind.SUPERVISOR:
        raise NOT_FOUND
    entities = list(
        db.scalars(
            select(Organisation)
            .join(SupervisionLink, SupervisionLink.entity_org_id == Organisation.id)
            .where(SupervisionLink.supervisor_org_id == organisation_id, Organisation.deleted_at.is_(None))
            .order_by(Organisation.name)
        )
    )
    scope_to(db, [e.id for e in entities])
    return membership.organisation, entities
