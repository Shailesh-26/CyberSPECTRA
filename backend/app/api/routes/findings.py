"""Findings: what the detectors found, with the evidence behind each one, for an entity and for its supervisors.

Access follows the records routes: members of the organisation and supervisors linked to it may read; anyone else
gets 404. Running the checks again is open to the entity admin and data steward, and to lead examiners and
examiners of a linked supervisor. Demo accounts are read-only (enforced for every route in app/api/deps.py).
Nothing here confirms or rejects a finding: human review arrives in phase 7.
"""

import csv
import io
import re
import uuid
from datetime import UTC, date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request, Response, status
from sqlalchemy import and_, case, func, select
from sqlalchemy.sql.elements import ColumnElement

from app.api.deps import DB, CurrentUser
from app.api.routes.records import _org_out
from app.api.schemas_findings import (
    CountPair,
    Detector,
    EntityFindings,
    EvidenceOut,
    FindingDetail,
    FindingPage,
    FindingRow,
    FindingsSummary,
    RunOut,
    RunStarted,
    SupervisionSummary,
    band_of,
)
from app.core.rate_limit import client_ip, enforce
from app.detect.engine import DETECTOR_LABEL, DETECTORS, STALE_RUN, latest_finished, latest_run, run_detection
from app.detect.policies import effective_rules, effective_workflow, weaker_than_baseline
from app.models.accounts import Organisation
from app.models.enums import OrgKind, Role
from app.models.soc import Case, DetectionRun, Finding, FindingEvidence
from app.services import audit, search
from app.services.access import OrgAccess, require_org, require_supervisor

router = APIRouter(prefix="/organisations", tags=["findings"])

Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0, le=100_000)]
Detectors = Annotated[list[Detector] | None, Query(max_length=7)]
StateQ = Literal["potential_gap", "submission_incomplete"] | None
BandQ = Literal["high", "medium", "low"] | None
Sort = Literal["priority", "newest", "oldest", "period"]
RUN_ROLES_ENTITY = {Role.ENTITY_ADMIN, Role.DATA_STEWARD}
RUN_ROLES_SUPERVISOR = {Role.LEAD_EXAMINER, Role.EXAMINER}
CSV_LIMIT = 5000
NOT_FOUND = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")


def run_out(run: DetectionRun | None) -> RunOut | None:
    if run is None:
        return None
    return RunOut(id=run.id, status=run.status, trigger=run.trigger, started_at=run.started_at, finished_at=run.finished_at,
                  as_of=run.as_of, engine_version=run.engine_version, error=run.error)


def row_out(f: Finding, organisation: Organisation | None = None) -> FindingRow:
    return FindingRow(
        id=f.id, detector=f.detector, detector_label=DETECTOR_LABEL[f.detector], state=f.state, status=f.status,
        priority=f.priority, band=band_of(f.priority), title=f.title, summary=f.summary, period=f.period,
        subject_kind=f.subject_kind, subject_label=f.subject_label,
        case_id=uuid.UUID(f.subject_id) if f.subject_kind == "case" else None,
        severity=f.severity, criticality=f.criticality, first_seen_at=f.first_seen_at, last_seen_at=f.last_seen_at,
        withdrawn_at=f.withdrawn_at, organisation=_org_out(organisation) if organisation is not None else None,
    )


def _conditions(db, org_ids: list[uuid.UUID], *, detector, state, band, period, q, finding_status) -> list[ColumnElement]:
    conditions: list[ColumnElement] = [Finding.organisation_id.in_(org_ids), Finding.status == finding_status]
    if detector:
        conditions.append(Finding.detector.in_(detector))
    if state:
        conditions.append(Finding.state == state)
    if band == "high":
        conditions.append(Finding.priority >= 75)
    elif band == "medium":
        conditions.append(and_(Finding.priority >= 50, Finding.priority < 75))
    elif band == "low":
        conditions.append(Finding.priority < 50)
    if period:
        conditions.append(Finding.period == period.replace(day=1))
    if (match := search.matches(db, q, Finding.title, Finding.subject_label, Finding.summary,
                                fuzzy=(Finding.subject_label,))) is not None:
        conditions.append(match)
    return conditions


ORDER = {
    "priority": (Finding.priority.desc(), Finding.period.desc().nulls_last(), Finding.title),
    "newest": (Finding.first_seen_at.desc(), Finding.priority.desc(), Finding.title),
    "oldest": (Finding.first_seen_at.asc(), Finding.priority.desc(), Finding.title),
    "period": (Finding.period.desc().nulls_last(), Finding.priority.desc(), Finding.title),
}


def can_run(access: OrgAccess, user) -> bool:
    if user.is_demo:
        return False
    if access.relation == "member":
        return access.organisation.kind == OrgKind.ENTITY and access.role in RUN_ROLES_ENTITY
    return access.role in RUN_ROLES_SUPERVISOR


# ---------------------------------------------------------------- one organisation


@router.get("/{organisation_id}/findings", response_model=FindingPage, summary="Findings, filtered and paginated")
def list_findings(
    organisation_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    limit: Limit = 25,
    offset: Offset = 0,
    detector: Detectors = None,
    state: StateQ = None,
    band: BandQ = None,
    period: date | None = None,
    q: Annotated[str | None, Query(max_length=80)] = None,
    finding_status: Annotated[Literal["open", "withdrawn"], Query(alias="status")] = "open",
    sort: Sort = "priority",
) -> FindingPage:
    require_org(db, user, organisation_id)
    conditions = _conditions(db, [organisation_id], detector=detector, state=state, band=band, period=period, q=q,
                             finding_status=finding_status)
    total = db.scalar(select(func.count()).select_from(Finding).where(and_(*conditions))) or 0
    rows = db.scalars(select(Finding).where(and_(*conditions)).order_by(*ORDER[sort], Finding.id).limit(limit).offset(offset))
    return FindingPage(items=[row_out(f) for f in rows], total=total, limit=limit, offset=offset)


def _counts(db, org_ids: list[uuid.UUID]) -> tuple[dict, dict, int]:
    by_detector = {d: CountPair() for d in DETECTORS}
    bands = {"high": 0, "medium": 0, "low": 0}
    band = case((Finding.priority >= 75, "high"), (Finding.priority >= 50, "medium"), else_="low")
    for detector, state, prio, n in db.execute(
        select(Finding.detector, Finding.state, band, func.count())
        .where(Finding.organisation_id.in_(org_ids), Finding.status == "open")
        .group_by(Finding.detector, Finding.state, band)
    ).all():
        setattr(by_detector[detector], state, getattr(by_detector[detector], state) + n)
        if state == "potential_gap":
            bands[prio] += n
    withdrawn = db.scalar(select(func.count()).select_from(Finding).where(
        Finding.organisation_id.in_(org_ids), Finding.status == "withdrawn")) or 0
    return by_detector, bands, withdrawn


@router.get("/{organisation_id}/findings/summary", response_model=FindingsSummary,
            summary="Counts, the last run, and the rule-by-month results")
def findings_summary(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> FindingsSummary:
    access = require_org(db, user, organisation_id)
    by_detector, bands, withdrawn = _counts(db, [organisation_id])
    finished = latest_finished(db, organisation_id)
    summary = finished.summary if finished else {}
    rules, source = effective_rules(db, organisation_id)
    return FindingsSummary(
        organisation=_org_out(access.organisation), relation=access.relation,
        last_run=run_out(latest_run(db, organisation_id)), last_finished=run_out(finished),
        by_detector=by_detector, bands=bands, open_gaps=sum(v.potential_gap for v in by_detector.values()),
        held_back=sum(v.submission_incomplete for v in by_detector.values()), withdrawn=withdrawn,
        months=[date.fromisoformat(m) for m in summary.get("months", [])], matrix=summary.get("matrix", []),
        checked=summary.get("checked", {}), rules_source=source,
        weaker=weaker_than_baseline(rules, effective_workflow(db, organisation_id)), can_run=can_run(access, user),
    )


def _csv_cell(value) -> str:
    """Spreadsheet programs run cells that start with = + - @ as formulas; a leading apostrophe keeps them as text."""
    text_value = "" if value is None else str(value)
    if text_value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text_value
    return text_value


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40] or "organisation"


@router.get("/{organisation_id}/findings/export.csv", summary="Findings as a CSV file (same filters as the list)")
def export_findings(
    organisation_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    detector: Detectors = None,
    state: StateQ = None,
    band: BandQ = None,
    period: date | None = None,
    q: Annotated[str | None, Query(max_length=80)] = None,
    finding_status: Annotated[Literal["open", "withdrawn"], Query(alias="status")] = "open",
) -> Response:
    access = require_org(db, user, organisation_id)
    enforce(f"findings-csv:{user.id}", limit=20, window_seconds=3600, message="Exports are limited to 20 an hour. Try again later.")
    conditions = _conditions(db, [organisation_id], detector=detector, state=state, band=band, period=period, q=q,
                             finding_status=finding_status)
    rows = db.scalars(select(Finding).where(and_(*conditions)).order_by(*ORDER["priority"], Finding.id).limit(CSV_LIMIT))
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["Priority", "Band", "Check", "Outcome", "Status", "Title", "About", "Month", "Severity", "Criticality",
                     "What the records show", "First found (UTC)", "Last checked (UTC)", "Finding ID"])
    for f in rows:
        writer.writerow([_csv_cell(v) for v in (
            f.priority, band_of(f.priority), DETECTOR_LABEL[f.detector],
            "Potential gap" if f.state == "potential_gap" else "Submission incomplete", f.status, f.title, f.subject_label,
            f.period.strftime("%Y-%m") if f.period else "", f.severity or "", f.criticality or "", f.summary,
            f.first_seen_at.astimezone(UTC).strftime("%Y-%m-%d %H:%M"), f.last_seen_at.astimezone(UTC).strftime("%Y-%m-%d %H:%M"),
            f.id)])
    name = f"findings-{_slug(access.organisation.name)}-{datetime.now(UTC).date().isoformat()}.csv"
    # The byte order mark lets Excel open the file as UTF-8 (names and notes keep their accents).
    return Response(content="\ufeff" + buffer.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})


@router.get("/{organisation_id}/findings/{finding_id}", response_model=FindingDetail, summary="One finding with its evidence")
def get_finding(organisation_id: uuid.UUID, finding_id: uuid.UUID, user: CurrentUser, db: DB) -> FindingDetail:
    access = require_org(db, user, organisation_id)
    finding = db.scalar(select(Finding).where(Finding.id == finding_id, Finding.organisation_id == organisation_id))
    if finding is None:
        raise NOT_FOUND
    evidence = list(db.scalars(select(FindingEvidence).where(FindingEvidence.finding_id == finding.id,
                                                             FindingEvidence.organisation_id == organisation_id)
                               .order_by(FindingEvidence.position)))
    case_ids = [uuid.UUID(e.record_id) for e in evidence if e.record_kind == "case" and e.record_id]
    present = set(db.scalars(select(Case.id).where(Case.organisation_id == organisation_id, Case.id.in_(case_ids)))) if case_ids else set()
    runs = {r.id: r for r in db.scalars(select(DetectionRun).where(
        DetectionRun.id.in_([i for i in (finding.first_run_id, finding.last_run_id) if i]),
        DetectionRun.organisation_id == organisation_id))}
    return FindingDetail(
        finding=row_out(finding), facts=finding.facts,
        evidence=[EvidenceOut(position=e.position, role=e.role, record_kind=e.record_kind, record_id=e.record_id,
                              label=e.label, snapshot=e.snapshot,
                              still_present=(uuid.UUID(e.record_id) in present) if e.record_kind == "case" and e.record_id else None)
                  for e in evidence],
        fingerprint=finding.fingerprint, first_run=run_out(runs.get(finding.first_run_id)),
        last_run=run_out(runs.get(finding.last_run_id)), relation=access.relation,
    )


@router.post("/{organisation_id}/detection/run", response_model=RunStarted, status_code=status.HTTP_202_ACCEPTED,
             summary="Run every check again (in the background)")
def start_run(organisation_id: uuid.UUID, request: Request, user: CurrentUser, db: DB, background: BackgroundTasks) -> RunStarted:
    access = require_org(db, user, organisation_id)
    if not can_run(access, user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Only the entity admin, the data steward, or a supervisor's examiner can run the checks.")
    current = latest_run(db, organisation_id)
    if current is not None and current.status == "running" and datetime.now(UTC) - current.started_at < STALE_RUN:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The checks are already running. Wait for them to finish.")
    enforce(f"detect:{organisation_id}", limit=12, window_seconds=3600, message="The checks can be run 12 times an hour.")
    audit.record(db, "findings.run_requested", actor_user_id=user.id, organisation_id=organisation_id, ip=client_ip(request),
                 detail={"relation": access.relation})
    db.commit()
    background.add_task(run_detection, organisation_id, "manual", user.id)
    return RunStarted(detail="The checks are running. Findings update in a few seconds.", run_id=None)


# ---------------------------------------------------------------- supervisor: every linked entity


@router.get("/{organisation_id}/supervision/summary", response_model=SupervisionSummary,
            summary="Open findings per linked entity")
def supervision_summary(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> SupervisionSummary:
    supervisor, entities = require_supervisor(db, user, organisation_id)
    ids = [e.id for e in entities]
    counts: dict[uuid.UUID, dict] = {i: {"gaps": 0, "held": 0, "high": 0, "by": {}} for i in ids}
    if ids:
        is_high = Finding.priority >= 75  # one expression object, so SELECT and GROUP BY share one parameter
        for org_id, detector, state, high, n in db.execute(
            select(Finding.organisation_id, Finding.detector, Finding.state, is_high, func.count())
            .where(Finding.organisation_id.in_(ids), Finding.status == "open")
            .group_by(Finding.organisation_id, Finding.detector, Finding.state, is_high)
        ).all():
            c = counts[org_id]
            if state == "potential_gap":
                c["gaps"] += n
                c["by"][detector] = c["by"].get(detector, 0) + n
                if high:
                    c["high"] += n
            else:
                c["held"] += n
    out = []
    for entity in entities:
        rules, _source = effective_rules(db, entity.id)
        c = counts[entity.id]
        out.append(EntityFindings(organisation=_org_out(entity), open_gaps=c["gaps"], held_back=c["held"], high=c["high"],
                                  by_detector=c["by"], last_run=run_out(latest_run(db, entity.id)),
                                  weaker=bool(weaker_than_baseline(rules, effective_workflow(db, entity.id)))))
    return SupervisionSummary(supervisor=_org_out(supervisor), entities=out)


@router.get("/{organisation_id}/supervision/findings", response_model=FindingPage,
            summary="Findings across every linked entity, highest priority first")
def supervision_findings(
    organisation_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    limit: Limit = 25,
    offset: Offset = 0,
    entity: uuid.UUID | None = None,
    detector: Detectors = None,
    state: StateQ = None,
    band: BandQ = None,
    period: date | None = None,
    q: Annotated[str | None, Query(max_length=80)] = None,
    sort: Sort = "priority",
) -> FindingPage:
    _supervisor, entities = require_supervisor(db, user, organisation_id)
    by_id = {e.id: e for e in entities}
    if entity is not None and entity not in by_id:
        raise NOT_FOUND
    ids = [entity] if entity else list(by_id)
    if not ids:
        return FindingPage(items=[], total=0, limit=limit, offset=offset)
    conditions = _conditions(db, ids, detector=detector, state=state, band=band, period=period, q=q, finding_status="open")
    total = db.scalar(select(func.count()).select_from(Finding).where(and_(*conditions))) or 0
    rows = db.scalars(select(Finding).where(and_(*conditions)).order_by(*ORDER[sort], Finding.id).limit(limit).offset(offset))
    return FindingPage(items=[row_out(f, by_id[f.organisation_id]) for f in rows], total=total, limit=limit, offset=offset)
