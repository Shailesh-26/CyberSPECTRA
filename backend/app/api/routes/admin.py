"""Platform admin only: create supervisor workspaces, list organisations, read the audit log, rebuild the demo."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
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
from app.core.rate_limit import client_ip, enforce
from app.db.scoping import scope_to
from app.core.security import hash_password, password_problem
from app.models.accounts import Membership, Organisation, User
from app.models.audit import AuditEvent
from app.models.soc import Dataset, DetectionRun, SeedScenario
from app.api.schemas_findings import ScoreOut, ScorecardOut
from app.detect.engine import DETECTOR_LABEL
from app.detect.scoring import score as score_detectors
from app.seed.loader import seed_demo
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


# ---------------------------------------------------------------- demo workspace


class ScenarioCount(BaseModel):
    kind: str
    should_flag: bool
    count: int


class DemoInfoOut(BaseModel):
    ready: bool
    organisations: int
    rows: int
    period_end: str | None
    scenarios: list[ScenarioCount]


class DemoResetIn(BaseModel):
    seed: int = Field(default=2026, ge=0, le=2**31)
    days: int = Field(default=90, ge=14, le=180)


def _demo_info(db) -> DemoInfoOut:
    demo_orgs = list(db.scalars(select(Organisation.id).where(Organisation.is_demo.is_(True))))
    scope_to(db, demo_orgs)
    datasets = list(db.scalars(select(Dataset).where(Dataset.organisation_id.in_(demo_orgs or [None]))))
    scenarios = db.execute(
        select(SeedScenario.kind, SeedScenario.should_flag, func.count())
        .where(SeedScenario.organisation_id.in_(demo_orgs or [None]))
        .group_by(SeedScenario.kind, SeedScenario.should_flag)
        .order_by(SeedScenario.kind)
    ).all()
    return DemoInfoOut(
        ready=bool(datasets),
        organisations=len(demo_orgs),
        rows=sum(sum(d.row_counts.values()) for d in datasets),
        period_end=max((d.period_end for d in datasets), default=None) and str(max(d.period_end for d in datasets)),
        scenarios=[ScenarioCount(kind=k, should_flag=f, count=n) for k, f, n in scenarios],
    )


@router.get("/demo", response_model=DemoInfoOut, summary="Demo workspace status and its answer key summary")
def demo_info(db: DB, _: PlatformAdmin) -> DemoInfoOut:
    return _demo_info(db)


@router.post("/demo/reset", response_model=DemoInfoOut, summary="Rebuild the demo workspace")
def demo_reset(body: DemoResetIn, request: Request, db: DB, admin: PlatformAdmin) -> DemoInfoOut:
    enforce("demo-reset", limit=3, window_seconds=600, message="The demo was rebuilt recently. Wait a few minutes.")
    seed_demo(db, seed=body.seed, days=body.days)
    audit.record(db, "admin.demo_reset", actor_user_id=admin.id, ip=client_ip(request),
                 detail={"seed": body.seed, "days": body.days})
    db.commit()
    return _demo_info(db)


SCORE_NOTES = {
    "missed_escalation": "Closed cases that a rule required to be escalated, with no escalation on record.",
    "late_triage": "Triage later than the strictest rule that applies, or still waiting past it.",
    "bulk_closure": "Planted closure sweeps. A sweep smaller than the burst standard is not a burst; its cases are "
                    "found as closed without triage instead.",
    "note_reuse": "Analysts who paste one note into most of their closures.",
    "export_missing": "Monthly exports that never arrived or could not be read.",
    "late_escalation": "Nothing of this kind is planted, so any flag here would be a false alarm.",
    "closed_without_triage": "Nothing of its own is planted; flags count as correct when they land on a planted "
                             "closure sweep.",
    "closure_sweep_any": "Planted closure sweeps found by the burst check or the closed-without-triage check: the "
                         "weakness (cases closed without being looked at) is found either way.",
}


@router.get("/demo/scorecard", response_model=ScorecardOut,
            summary="Precision and recall of every detector against the demo answer key")
def demo_scorecard(db: DB, _: PlatformAdmin) -> ScorecardOut:
    """Aggregate counts only: the admin still sees no organisation's records or findings."""
    demo_orgs = list(db.scalars(select(Organisation.id).where(Organisation.is_demo.is_(True),
                                                              Organisation.kind == OrgKind.ENTITY)))
    scope_to(db, demo_orgs)
    checked = db.scalar(select(func.max(DetectionRun.finished_at)).where(
        DetectionRun.organisation_id.in_(demo_orgs or [None]), DetectionRun.status == "done"))
    if not demo_orgs or checked is None:
        return ScorecardOut(ready=False, organisations=len(demo_orgs), target=0.85, scores=[], checked_at=None)
    scores = score_detectors(db, demo_orgs)
    return ScorecardOut(
        ready=True, organisations=len(demo_orgs), target=0.85, checked_at=checked,
        scores=[ScoreOut(detector=s.detector, label=DETECTOR_LABEL[s.detector], planted=s.planted, flagged=s.flagged,
                         true_positive=s.true_positive, held_back=s.held_back,
                         precision=None if s.precision is None else round(s.precision, 3),
                         recall=None if s.recall is None else round(s.recall, 3), note=SCORE_NOTES[s.detector])
                for s in scores],
    )
