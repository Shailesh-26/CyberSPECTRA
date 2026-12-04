"""Platform admin only: create supervisor workspaces, list organisations, read the audit log."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import DB, PlatformAdmin
from app.api.schemas import (
    AuditEventOut,
    AuditVerifyOut,
    CreateSupervisorIn,
    OrganisationOut,
    OrganisationPage,
)
from app.core.errors import FieldError
from app.core.rate_limit import client_ip
from app.core.security import hash_password, password_problem
from app.models.accounts import Membership, Organisation, User
from app.models.audit import AuditEvent
from app.models.enums import OrgKind, Role
from app.services import audit

router = APIRouter(prefix="/admin", tags=["admin"])


@router.post(
    "/supervisors",
    response_model=OrganisationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a supervisor workspace and its lead examiner",
)
def create_supervisor(body: CreateSupervisorIn, request: Request, db: DB, admin: PlatformAdmin) -> OrganisationOut:
    problem = password_problem(body.lead_password, body.lead_email)
    if problem:
        raise FieldError("lead_password", problem)
    if db.scalar(select(User.id).where(User.email == body.lead_email, User.deleted_at.is_(None))):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    organisation = Organisation(name=body.organisation_name, kind=OrgKind.SUPERVISOR)
    lead = User(email=body.lead_email, full_name=body.lead_full_name, password_hash=hash_password(body.lead_password))
    try:
        db.add_all([organisation, lead])
        db.flush()
        db.add(Membership(user_id=lead.id, organisation_id=organisation.id, role=Role.LEAD_EXAMINER))
        audit.record(
            db,
            "admin.supervisor_created",
            actor_user_id=admin.id,
            organisation_id=organisation.id,
            ip=client_ip(request),
            detail={"lead_user_id": str(lead.id)},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.") from None
    return OrganisationOut.model_validate(organisation, from_attributes=True)


@router.get("/organisations", response_model=OrganisationPage, summary="List organisations (paginated)")
def list_organisations(
    db: DB,
    _: PlatformAdmin,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> OrganisationPage:
    base = select(Organisation).where(Organisation.deleted_at.is_(None))
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = db.scalars(base.order_by(Organisation.created_at.desc()).limit(limit).offset(offset)).all()
    return OrganisationPage(
        items=[OrganisationOut.model_validate(o, from_attributes=True) for o in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/audit", response_model=list[AuditEventOut], summary="Latest audit events")
def list_audit(db: DB, _: PlatformAdmin, limit: Annotated[int, Query(ge=1, le=200)] = 50) -> list[AuditEventOut]:
    rows = db.scalars(select(AuditEvent).order_by(AuditEvent.id.desc()).limit(limit)).all()
    return [AuditEventOut.model_validate(e, from_attributes=True) for e in rows]


@router.get("/audit/verify", response_model=AuditVerifyOut, summary="Check the audit hash chain")
def verify_audit(db: DB, _: PlatformAdmin) -> AuditVerifyOut:
    ok, checked, broken = audit.verify_chain(db)
    return AuditVerifyOut(ok=ok, checked=checked, first_broken_id=broken)
