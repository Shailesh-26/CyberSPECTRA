"""SOC records of one organisation: overview, cases, alerts, coverage, submissions, datasets; and a supervisor's
portfolio of linked entities.

Access: require_org() / require_supervisor() check who may read (404 otherwise) and scope row-level security
to exactly those organisations for the rest of the request. Every query below also filters by organisation_id.
"""

import random
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request, Response, status
from sqlalchemy import and_, delete, func, or_, select, text
from sqlalchemy.orm import aliased

from app.api.deps import DB, CurrentUser
from app.api.schemas import OrganisationOut
from app.api.schemas_records import (
    AlertPage,
    AlertRow,
    CaseDetail,
    CaseFinding,
    CaseEventOut,
    CasePage,
    CaseRow,
    CoverageOut,
    DatasetOut,
    OverviewOut,
    PortfolioEntity,
    PortfolioFindings,
    PortfolioOut,
    SampleDataIn,
    SubmissionOut,
)
from app.core.rate_limit import client_ip, enforce
from app.detect.engine import DETECTOR_LABEL, run_detection
from app.models.accounts import SupervisionLink
from app.models.enums import OrgKind, Provenance, Role
from app.models.soc import Alert, Analyst, Asset, Case, CaseEvent, Dataset, EscalationPolicy, Finding, FindingEvidence
from app.seed.loader import generate_dataset
from app.services import audit, records, search
from app.services.access import require_org, require_supervisor

router = APIRouter(prefix="/organisations", tags=["records"])

Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0, le=100_000)]
Severity = Annotated[list[int] | None, Query(max_length=4)]
SearchText = Annotated[str | None, Query(max_length=80)]
SAMPLE_ROLES = {Role.ENTITY_ADMIN, Role.DATA_STEWARD}


def _org_out(org) -> OrganisationOut:
    return OrganisationOut.model_validate(org, from_attributes=True)


def _datasets(db, org_id: uuid.UUID) -> list[DatasetOut]:
    rows = db.scalars(select(Dataset).where(Dataset.organisation_id == org_id).order_by(Dataset.created_at))
    return [DatasetOut.model_validate(d, from_attributes=True) for d in rows]


# ---------------------------------------------------------------- overview


@router.get("/{organisation_id}/overview", response_model=OverviewOut, summary="Dashboard numbers for one organisation")
def overview(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> OverviewOut:
    access = require_org(db, user, organisation_id)
    span = records.window(db, organisation_id)
    return OverviewOut(
        organisation=_org_out(access.organisation),
        relation=access.relation,
        has_data=span is not None,
        datasets=_datasets(db, organisation_id),
        window_start=span[0] if span else None,
        window_end=span[1] if span else None,
        indicators=records.indicators(db, organisation_id),
        daily=records.daily_alerts(db, organisation_id),
        tactics=records.tactics(db, organisation_id),
        submissions=[SubmissionOut(**s) for s in records.submissions(db, organisation_id)],
    )


# ---------------------------------------------------------------- cases

CASE_SORT = {
    "opened_desc": Case.opened_at.desc(),
    "opened_asc": Case.opened_at.asc(),
    "severity_desc": Case.severity.desc(),
}


def _case_query(org_id: uuid.UUID):
    analyst = aliased(Analyst)
    return (
        select(Case, Asset.name, Asset.criticality, Asset.asset_type, analyst.handle)
        .outerjoin(Asset, Asset.id == Case.asset_id)
        .outerjoin(analyst, analyst.id == Case.assigned_analyst_id)
        .where(Case.organisation_id == org_id)
    )


def _case_row(case: Case, asset_name, criticality, analyst) -> CaseRow:
    return CaseRow(
        id=case.id, external_id=case.external_id, title=case.title, severity=case.severity, status=case.status,
        disposition=case.disposition, asset_name=asset_name, asset_criticality=criticality, analyst=analyst,
        opened_at=case.opened_at, triaged_at=case.triaged_at, escalated_at=case.escalated_at, closed_at=case.closed_at,
        alert_count=case.alert_count,
    )


@router.get("/{organisation_id}/cases", response_model=CasePage, summary="Cases, filtered and paginated")
def list_cases(
    organisation_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    limit: Limit = 25,
    offset: Offset = 0,
    severity: Severity = None,
    status_filter: Annotated[Literal["open", "closed"] | None, Query(alias="status")] = None,
    disposition: Literal["true_positive", "benign_positive", "false_positive"] | None = None,
    escalated: bool | None = None,
    flag: Literal["missed_escalation", "late_triage", "no_triage"] | None = None,
    q: SearchText = None,
    sort: Literal["opened_desc", "opened_asc", "severity_desc"] = "opened_desc",
) -> CasePage:
    require_org(db, user, organisation_id)
    conditions = [Case.organisation_id == organisation_id]
    # Same definitions as the raw indicators on the overview (app/services/records.py).
    if flag == "missed_escalation":
        conditions += [Case.status == "closed", Case.severity >= 3, Case.escalated_at.is_(None),
                       Case.asset_id.in_(select(Asset.id).where(Asset.organisation_id == organisation_id, Asset.criticality >= 3))]
    elif flag == "late_triage":
        critical_assets = select(Asset.id).where(Asset.organisation_id == organisation_id, Asset.criticality >= 3)
        conditions.append(or_(
            and_(Case.severity >= 4, Case.triaged_at - Case.opened_at > timedelta(minutes=15)),
            and_(Case.severity == 3, Case.asset_id.in_(critical_assets), Case.triaged_at - Case.opened_at > timedelta(minutes=30)),
        ))
    elif flag == "no_triage":
        conditions += [Case.status == "closed", Case.triaged_at.is_(None)]
    if severity:
        conditions.append(Case.severity.in_([s for s in severity if 1 <= s <= 4]))
    if status_filter:
        conditions.append(Case.status == status_filter)
    if disposition:
        conditions.append(Case.disposition == disposition)
    if escalated is not None:
        conditions.append(Case.escalated_at.is_not(None) if escalated else Case.escalated_at.is_(None))
    if (match := search.matches(db, q, Case.external_id, Case.title, fuzzy=(Case.title,))) is not None:
        conditions.append(match)
    total = db.scalar(select(func.count()).select_from(Case).where(and_(*conditions)))
    rows = db.execute(
        _case_query(organisation_id).where(and_(*conditions)).order_by(CASE_SORT[sort], Case.id).limit(limit).offset(offset)
    ).all()
    return CasePage(
        items=[_case_row(c, name, crit, handle) for c, name, crit, _type, handle in rows],
        total=total or 0, limit=limit, offset=offset,
    )


def _alert_rows(db, conditions, limit: int, offset: int) -> list[AlertRow]:
    case = aliased(Case)
    rows = db.execute(
        select(Alert, Asset.name, case.external_id)
        .outerjoin(Asset, Asset.id == Alert.asset_id)
        .outerjoin(case, case.id == Alert.case_id)
        .where(and_(*conditions))
        .order_by(Alert.detected_at.desc(), Alert.id)
        .limit(limit)
        .offset(offset)
    ).all()
    return [
        AlertRow(
            id=a.id, external_id=a.external_id, detected_at=a.detected_at, detector=a.detector, rule_name=a.rule_name,
            tactic=a.tactic, technique=a.technique, severity=a.severity, asset_name=asset_name,
            case_external_id=case_ext, case_id=a.case_id,
        )
        for a, asset_name, case_ext in rows
    ]


@router.get("/{organisation_id}/cases/{case_id}", response_model=CaseDetail, summary="One case with its timeline")
def get_case(organisation_id: uuid.UUID, case_id: uuid.UUID, user: CurrentUser, db: DB) -> CaseDetail:
    require_org(db, user, organisation_id)
    row = db.execute(_case_query(organisation_id).where(Case.id == case_id)).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    case, asset_name, criticality, asset_type, handle = row
    events = db.execute(
        select(CaseEvent, Analyst.handle)
        .outerjoin(Analyst, Analyst.id == CaseEvent.analyst_id)
        .where(CaseEvent.organisation_id == organisation_id, CaseEvent.case_id == case.id)
        .order_by(CaseEvent.occurred_at, CaseEvent.id)
    ).all()
    policy = None
    if criticality is not None:
        policy = db.scalar(
            select(EscalationPolicy.name)
            .where(
                EscalationPolicy.organisation_id == organisation_id,
                EscalationPolicy.is_active.is_(True),
                EscalationPolicy.min_severity <= case.severity,
                EscalationPolicy.min_criticality <= criticality,
            )
            .order_by(EscalationPolicy.triage_within_minutes)
            .limit(1)
        )
    # Open findings this case belongs to (as the subject, or inside a group such as a closure burst).
    findings = db.execute(
        select(Finding.id, Finding.detector, Finding.title, Finding.state, Finding.priority)
        .join(FindingEvidence, FindingEvidence.finding_id == Finding.id)
        .where(FindingEvidence.organisation_id == organisation_id, FindingEvidence.record_kind == "case",
               FindingEvidence.record_id == str(case.id), Finding.status == "open")
        .distinct().order_by(Finding.priority.desc())
    ).all()
    return CaseDetail(
        case=_case_row(case, asset_name, criticality, handle),
        closure_note=case.closure_note,
        asset_type=asset_type,
        policy=policy,
        events=[CaseEventOut(occurred_at=e.occurred_at, action=e.action, analyst=h, detail=e.detail) for e, h in events],
        alerts=_alert_rows(db, [Alert.organisation_id == organisation_id, Alert.case_id == case.id], 50, 0),
        findings=[CaseFinding(id=i, detector_label=DETECTOR_LABEL[d], title=t, state=st, priority=p)
                  for i, d, t, st, p in findings],
    )


# ---------------------------------------------------------------- alerts


@router.get("/{organisation_id}/alerts", response_model=AlertPage, summary="Alerts, filtered and paginated")
def list_alerts(
    organisation_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    limit: Limit = 25,
    offset: Offset = 0,
    severity: Severity = None,
    tactic: Annotated[str | None, Query(max_length=40)] = None,
    in_case: bool | None = None,
    q: SearchText = None,
) -> AlertPage:
    require_org(db, user, organisation_id)
    conditions = [Alert.organisation_id == organisation_id]
    if severity:
        conditions.append(Alert.severity.in_([s for s in severity if 1 <= s <= 4]))
    if tactic:
        conditions.append(Alert.tactic == tactic)
    if in_case is not None:
        conditions.append(Alert.case_id.is_not(None) if in_case else Alert.case_id.is_(None))
    if (match := search.matches(db, q, Alert.rule_name, Alert.external_id, fuzzy=(Alert.rule_name,))) is not None:
        conditions.append(match)
    total = db.scalar(select(func.count()).select_from(Alert).where(and_(*conditions)))
    return AlertPage(items=_alert_rows(db, conditions, limit, offset), total=total or 0, limit=limit, offset=offset)


# ---------------------------------------------------------------- coverage and submissions


@router.get("/{organisation_id}/coverage", response_model=CoverageOut, summary="Expected monitoring coverage vs received")
def coverage(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> CoverageOut:
    require_org(db, user, organisation_id)
    return CoverageOut(**records.coverage(db, organisation_id))


@router.get("/{organisation_id}/submissions", response_model=list[SubmissionOut], summary="Monthly export manifest")
def submissions(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> list[SubmissionOut]:
    require_org(db, user, organisation_id)
    return [SubmissionOut(**s) for s in records.submissions(db, organisation_id)]


# ---------------------------------------------------------------- datasets


@router.get("/{organisation_id}/datasets", response_model=list[DatasetOut], summary="Datasets and their provenance")
def datasets(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> list[DatasetOut]:
    require_org(db, user, organisation_id)
    return _datasets(db, organisation_id)


def _require_sample_rights(access) -> None:
    if access.relation != "member" or access.organisation.kind != OrgKind.ENTITY:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    if access.role not in SAMPLE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the entity admin or data steward can do this.")


@router.post(
    "/{organisation_id}/datasets/sample",
    response_model=DatasetOut,
    status_code=status.HTTP_201_CREATED,
    summary="Fill your workspace with simulated records (labelled synthetic)",
)
def create_sample(organisation_id: uuid.UUID, body: SampleDataIn, request: Request, user: CurrentUser, db: DB,
                  background: BackgroundTasks) -> DatasetOut:
    access = require_org(db, user, organisation_id)
    _require_sample_rights(access)
    enforce(f"sample:{organisation_id}", limit=3, window_seconds=3600, message="Sample data can be created 3 times an hour.")
    # One simulated dataset per workspace keeps synthetic and real records from piling up together.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": f"sample:{organisation_id}"})
    exists = db.scalar(
        select(func.count()).select_from(Dataset).where(
            Dataset.organisation_id == organisation_id, Dataset.provenance == Provenance.SYNTHETIC
        )
    )
    if exists:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This workspace already has simulated records. Remove them first.")
    dataset = generate_dataset(
        db, access.organisation, profile=body.profile, seed=random.SystemRandom().randrange(1, 2**31),
        end=datetime.now(UTC).date(), days=body.days, created_by=user.id,
        name=f"Simulated SOC records ({body.profile} profile)",
    )
    audit.record(db, "records.sample_created", actor_user_id=user.id, organisation_id=organisation_id,
                 ip=client_ip(request), detail={"dataset_id": str(dataset.id), "profile": body.profile, "days": body.days})
    db.commit()
    background.add_task(run_detection, organisation_id, "sample", user.id)
    return DatasetOut.model_validate(dataset, from_attributes=True)


@router.delete("/{organisation_id}/datasets/{dataset_id}", status_code=status.HTTP_204_NO_CONTENT,
               summary="Remove a dataset and every record in it")
def delete_dataset(organisation_id: uuid.UUID, dataset_id: uuid.UUID, request: Request, user: CurrentUser, db: DB,
                   background: BackgroundTasks) -> Response:
    access = require_org(db, user, organisation_id)
    _require_sample_rights(access)
    if access.role != Role.ENTITY_ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the entity admin can remove datasets.")
    result = db.execute(delete(Dataset).where(Dataset.id == dataset_id, Dataset.organisation_id == organisation_id))
    if result.rowcount == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    audit.record(db, "records.dataset_deleted", actor_user_id=user.id, organisation_id=organisation_id,
                 ip=client_ip(request), detail={"dataset_id": str(dataset_id)})
    db.commit()
    background.add_task(run_detection, organisation_id, "removal", user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------- supervisor portfolio


@router.get("/{organisation_id}/portfolio", response_model=PortfolioOut, summary="Linked entities with raw indicators")
def portfolio(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> PortfolioOut:
    supervisor, entities = require_supervisor(db, user, organisation_id)
    links = {
        link.entity_org_id: link.created_at
        for link in db.scalars(select(SupervisionLink).where(SupervisionLink.supervisor_org_id == organisation_id))
    }
    counts: dict = {}
    if entities:
        is_gap, is_high = Finding.state == "potential_gap", Finding.priority >= 75
        for org_id, gap, high, n in db.execute(
            select(Finding.organisation_id, is_gap, is_high, func.count())
            .where(Finding.organisation_id.in_([e.id for e in entities]), Finding.status == "open")
            .group_by(Finding.organisation_id, is_gap, is_high)
        ).all():
            c = counts.setdefault(org_id, {"open_gaps": 0, "held_back": 0, "high": 0})
            c["open_gaps" if gap else "held_back"] += n
            if gap and high:
                c["high"] += n
    out = []
    for entity in entities:
        has_data = records.window(db, entity.id) is not None
        daily = records.daily_alerts(db, entity.id, days=30) if has_data else []
        out.append(PortfolioEntity(
            organisation=_org_out(entity),
            linked_at=links[entity.id],
            has_data=has_data,
            indicators=records.indicators(db, entity.id) if has_data else None,
            last_30_days=[d["low"] + d["medium"] + d["high"] + d["critical"] for d in daily],
            findings=PortfolioFindings(**counts.get(entity.id, {"open_gaps": 0, "held_back": 0, "high": 0})) if has_data else None,
        ))
    return PortfolioOut(supervisor=_org_out(supervisor), entities=out)
