"""The policy register: the escalation and triage rules and the workflow standards the detectors check.

Reading: members of the organisation and its linked supervisors. Changing: only the entity admin of that entity.
Every change is versioned (optimistic locking: an edit based on an old version answers 409 with the current
values), written to the audit log and to policy_changes (which supervisors can read, with a flag when the rules
became weaker than the CyberSPECTRA baseline), and followed by a fresh run of the checks.
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, status
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.api.deps import DB, CurrentUser
from app.api.routes.records import _org_out
from app.api.schemas_findings import (
    PoliciesOut,
    PolicyChangeOut,
    RuleIn,
    RuleOut,
    RuleUpdateIn,
    VersionIn,
    WorkflowIn,
    WorkflowOut,
)
from app.core.rate_limit import client_ip, enforce
from app.detect.engine import run_detection
from app.detect.policies import (
    BASELINE_RULES,
    BASELINE_WORKFLOW,
    MAX_RULES,
    Rule,
    Workflow,
    effective_rules,
    effective_workflow,
    stored_rules,
    weaker_than_baseline,
)
from app.models.accounts import User
from app.models.enums import OrgKind, Role
from app.models.soc import EscalationPolicy, PolicyChange, WorkflowStandards
from app.services import audit
from app.services.access import OrgAccess, require_org

router = APIRouter(prefix="/organisations", tags=["policies"])
RULE_FIELDS = ("name", "reference", "min_severity", "min_criticality", "triage_within_minutes", "requires_escalation",
               "escalate_within_minutes")
WORKFLOW_FIELDS = ("require_triage_before_close", "bulk_max_closures", "bulk_window_minutes", "note_reuse_max_share",
                   "note_reuse_min_closures")


def _can_edit(access: OrgAccess, user: User) -> bool:
    return (not user.is_demo and access.relation == "member" and access.organisation.kind == OrgKind.ENTITY
            and access.role == Role.ENTITY_ADMIN)


def _require_editor(db: Session, user: User, organisation_id: uuid.UUID) -> OrgAccess:
    access = require_org(db, user, organisation_id)
    if access.relation != "member" or access.organisation.kind != OrgKind.ENTITY:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    if access.role != Role.ENTITY_ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the entity admin can change the rules.")
    enforce(f"policy:{organisation_id}", limit=60, window_seconds=3600, message="Too many rule changes. Try again in an hour.")
    # One change at a time per organisation, so version checks and the history stay in order.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"policy:{organisation_id}"})
    return access


def _rule_out(p: EscalationPolicy | Rule, names: dict) -> RuleOut:
    if isinstance(p, Rule):
        return RuleOut(id=None, key=p.key, name=p.name, reference=p.reference, min_severity=p.min_severity,
                       min_criticality=p.min_criticality, triage_within_minutes=p.triage_within_minutes,
                       requires_escalation=p.requires_escalation, escalate_within_minutes=p.escalate_within_minutes,
                       origin=p.origin, is_active=True, version=p.version, scope=p.scope(), updated_at=None, updated_by=None)
    rule = Rule(str(p.id), p.name, p.reference, p.min_severity, p.min_criticality, p.triage_within_minutes,
                p.requires_escalation, p.escalate_within_minutes, p.origin, p.version)
    return RuleOut(id=p.id, key=str(p.id), name=p.name, reference=p.reference, min_severity=p.min_severity,
                   min_criticality=p.min_criticality, triage_within_minutes=p.triage_within_minutes,
                   requires_escalation=p.requires_escalation, escalate_within_minutes=p.escalate_within_minutes,
                   origin=p.origin, is_active=p.is_active, version=p.version, scope=rule.scope(), updated_at=p.updated_at,
                   updated_by=names.get(p.updated_by))


def _workflow_out(w: Workflow) -> WorkflowOut:
    return WorkflowOut(**{k: getattr(w, k) for k in (*WORKFLOW_FIELDS, "version", "stored")})


def _values(p: EscalationPolicy) -> dict:
    return {k: getattr(p, k) for k in RULE_FIELDS} | {"is_active": p.is_active}


def _names(db: Session, ids) -> dict:
    ids = {i for i in ids if i}
    return dict(db.execute(select(User.id, User.full_name).where(User.id.in_(ids))).all()) if ids else {}


def _record(db: Session, request: Request, user: User, org_id: uuid.UUID, subject: str, action: str,
            policy_id: uuid.UUID | None, before: dict | None, after: dict | None) -> None:
    db.flush()
    rules, _ = effective_rules(db, org_id)
    weaker = bool(weaker_than_baseline(rules, effective_workflow(db, org_id)))
    db.add(PolicyChange(organisation_id=org_id, changed_by=user.id, subject=subject, action=action, policy_id=policy_id,
                        before=before, after=after, weaker_than_baseline=weaker))
    audit.record(db, f"policy.{subject}_{action}", actor_user_id=user.id, organisation_id=org_id, ip=client_ip(request),
                 detail={"policy_id": str(policy_id) if policy_id else None, "weaker_than_baseline": weaker})


def _conflict(current: RuleOut | WorkflowOut) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail={
        "message": "Someone else changed this since you opened it. The current values are shown; check them and try again.",
        "current": current.model_dump(mode="json")})


@router.get("/{organisation_id}/policies", response_model=PoliciesOut, summary="Rules, workflow standards and their history")
def get_policies(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> PoliciesOut:
    access = require_org(db, user, organisation_id)
    stored = stored_rules(db, organisation_id)
    rules, source = effective_rules(db, organisation_id)
    workflow = effective_workflow(db, organisation_id)
    history = list(db.scalars(select(PolicyChange).where(PolicyChange.organisation_id == organisation_id)
                              .order_by(PolicyChange.changed_at.desc(), PolicyChange.id.desc()).limit(50)))
    names = _names(db, [p.updated_by for p in stored] + [h.changed_by for h in history])
    row = db.get(WorkflowStandards, organisation_id)
    if row is not None and row.updated_by:
        names |= _names(db, [row.updated_by])
    return PoliciesOut(
        organisation=_org_out(access.organisation), relation=access.relation, source=source,
        rules=[_rule_out(p, names) for p in stored] if stored else [_rule_out(r, names) for r in BASELINE_RULES],
        baseline=[_rule_out(r, names) for r in BASELINE_RULES], workflow=_workflow_out(workflow),
        baseline_workflow=_workflow_out(BASELINE_WORKFLOW), weaker=weaker_than_baseline(rules, workflow),
        history=[PolicyChangeOut(id=h.id, changed_at=h.changed_at, changed_by=names.get(h.changed_by), subject=h.subject,
                                 action=h.action, before=h.before, after=h.after, weaker_than_baseline=h.weaker_than_baseline)
                 for h in history],
        can_edit=_can_edit(access, user), max_rules=MAX_RULES,
    )


@router.post("/{organisation_id}/policies/adopt-baseline", response_model=PoliciesOut, status_code=status.HTTP_201_CREATED,
             summary="Start your own rules from the CyberSPECTRA baseline")
def adopt_baseline(organisation_id: uuid.UUID, request: Request, user: CurrentUser, db: DB,
                   background: BackgroundTasks) -> PoliciesOut:
    _require_editor(db, user, organisation_id)
    if stored_rules(db, organisation_id):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This organisation already has its own rules.")
    now = datetime.now(UTC)
    for r in BASELINE_RULES:
        db.add(EscalationPolicy(organisation_id=organisation_id, dataset_id=None, name=r.name, reference=r.reference,
                                min_severity=r.min_severity, min_criticality=r.min_criticality,
                                triage_within_minutes=r.triage_within_minutes, requires_escalation=r.requires_escalation,
                                escalate_within_minutes=r.escalate_within_minutes, origin="baseline", is_active=True,
                                version=1, updated_at=now, updated_by=user.id))
    _record(db, request, user, organisation_id, "rule", "adopted_baseline", None, None,
            {"rules": [r.name for r in BASELINE_RULES]})
    db.commit()
    background.add_task(run_detection, organisation_id, "policy", user.id)
    return get_policies(organisation_id, user, db)


@router.post("/{organisation_id}/policies", response_model=RuleOut, status_code=status.HTTP_201_CREATED,
             summary="Add an escalation or triage rule")
def create_rule(organisation_id: uuid.UUID, body: RuleIn, request: Request, user: CurrentUser, db: DB,
                background: BackgroundTasks) -> RuleOut:
    _require_editor(db, user, organisation_id)
    count = db.scalar(select(func.count()).select_from(EscalationPolicy).where(EscalationPolicy.organisation_id == organisation_id))
    if count == 0:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="Start from the baseline first, so the rules you add sit next to it.")
    if count >= MAX_RULES:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=f"An organisation can keep at most {MAX_RULES} rules.")
    rule = EscalationPolicy(organisation_id=organisation_id, dataset_id=None, origin="custom", is_active=True, version=1,
                            updated_at=datetime.now(UTC), updated_by=user.id, **body.model_dump())
    db.add(rule)
    db.flush()
    _record(db, request, user, organisation_id, "rule", "created", rule.id, None, _values(rule))
    db.commit()
    background.add_task(run_detection, organisation_id, "policy", user.id)
    return _rule_out(rule, _names(db, [user.id]))


def _locked_rule(db: Session, organisation_id: uuid.UUID, policy_id: uuid.UUID) -> EscalationPolicy:
    rule = db.scalar(select(EscalationPolicy).where(EscalationPolicy.id == policy_id,
                                                    EscalationPolicy.organisation_id == organisation_id).with_for_update())
    if rule is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    return rule


@router.put("/{organisation_id}/policies/{policy_id}", response_model=RuleOut, summary="Change a rule")
def update_rule(organisation_id: uuid.UUID, policy_id: uuid.UUID, body: RuleUpdateIn, request: Request, user: CurrentUser,
                db: DB, background: BackgroundTasks) -> RuleOut:
    _require_editor(db, user, organisation_id)
    rule = _locked_rule(db, organisation_id, policy_id)
    if rule.version != body.version:
        raise _conflict(_rule_out(rule, _names(db, [rule.updated_by])))
    before = _values(rule)
    values = body.model_dump(exclude={"version"})
    if all(before[k] == values[k] for k in RULE_FIELDS):
        return _rule_out(rule, _names(db, [rule.updated_by]))
    for key, value in values.items():
        setattr(rule, key, value)
    # Once edited, a rule belongs to the organisation: removing the dataset it came with no longer removes it.
    rule.dataset_id = None
    rule.origin = "custom" if rule.origin == "records" else rule.origin
    rule.version += 1
    rule.updated_at, rule.updated_by = datetime.now(UTC), user.id
    _record(db, request, user, organisation_id, "rule", "updated", rule.id, before, _values(rule))
    db.commit()
    background.add_task(run_detection, organisation_id, "policy", user.id)
    return _rule_out(rule, _names(db, [user.id]))


def _set_active(organisation_id: uuid.UUID, policy_id: uuid.UUID, body: VersionIn, active: bool, request: Request,
                user: User, db: Session, background: BackgroundTasks) -> RuleOut:
    _require_editor(db, user, organisation_id)
    rule = _locked_rule(db, organisation_id, policy_id)
    if rule.version != body.version:
        raise _conflict(_rule_out(rule, _names(db, [rule.updated_by])))
    if rule.is_active == active:
        return _rule_out(rule, _names(db, [rule.updated_by]))
    before = _values(rule)
    rule.is_active = active
    rule.dataset_id = None
    rule.version += 1
    rule.updated_at, rule.updated_by = datetime.now(UTC), user.id
    _record(db, request, user, organisation_id, "rule", "reactivated" if active else "deactivated", rule.id, before, _values(rule))
    db.commit()
    background.add_task(run_detection, organisation_id, "policy", user.id)
    return _rule_out(rule, _names(db, [user.id]))


@router.post("/{organisation_id}/policies/{policy_id}/deactivate", response_model=RuleOut,
             summary="Stop checking a rule (kept in the history)")
def deactivate_rule(organisation_id: uuid.UUID, policy_id: uuid.UUID, body: VersionIn, request: Request, user: CurrentUser,
                    db: DB, background: BackgroundTasks) -> RuleOut:
    return _set_active(organisation_id, policy_id, body, False, request, user, db, background)


@router.post("/{organisation_id}/policies/{policy_id}/reactivate", response_model=RuleOut, summary="Check a rule again")
def reactivate_rule(organisation_id: uuid.UUID, policy_id: uuid.UUID, body: VersionIn, request: Request, user: CurrentUser,
                    db: DB, background: BackgroundTasks) -> RuleOut:
    return _set_active(organisation_id, policy_id, body, True, request, user, db, background)


@router.put("/{organisation_id}/workflow-standards", response_model=WorkflowOut, summary="Change the workflow standards")
def update_workflow(organisation_id: uuid.UUID, body: WorkflowIn, request: Request, user: CurrentUser, db: DB,
                    background: BackgroundTasks) -> WorkflowOut:
    _require_editor(db, user, organisation_id)
    row = db.scalar(select(WorkflowStandards).where(WorkflowStandards.organisation_id == organisation_id).with_for_update())
    current = effective_workflow(db, organisation_id)
    if (row.version if row else 0) != body.version:
        raise _conflict(_workflow_out(current))
    values = body.model_dump(exclude={"version"})
    before = {k: getattr(current, k) for k in WORKFLOW_FIELDS}
    if before == values:
        return _workflow_out(current)
    if row is None:
        row = WorkflowStandards(organisation_id=organisation_id, version=0, **values)
        db.add(row)
    for key, value in values.items():
        setattr(row, key, value)
    row.version = (row.version or 0) + 1
    row.updated_at, row.updated_by = datetime.now(UTC), user.id
    _record(db, request, user, organisation_id, "workflow", "updated", None, before, values)
    db.commit()
    background.add_task(run_detection, organisation_id, "policy", user.id)
    return _workflow_out(effective_workflow(db, organisation_id))
