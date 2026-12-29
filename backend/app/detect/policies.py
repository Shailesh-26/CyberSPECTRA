"""The rules the detectors check: an organisation's own escalation and triage rules plus its workflow standards.

When an organisation has written no rules, the CyberSPECTRA baseline below is used and every finding says so.
The baseline is also the yardstick for "weaker than baseline", which supervisors see: an entity could otherwise
loosen its own rules until the gaps disappear.
"""

from __future__ import annotations

import uuid
from dataclasses import asdict, dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.enums import CRITICALITY_LABEL
from app.models.soc import EscalationPolicy, WorkflowStandards

ENGINE_VERSION = "5.0"
MAX_RULES = 20


@dataclass(frozen=True)
class Rule:
    key: str  # the stored rule's id, or the baseline code
    name: str
    reference: str | None
    min_severity: int
    min_criticality: int
    triage_within_minutes: int
    requires_escalation: bool
    escalate_within_minutes: int | None
    origin: str  # records, baseline, custom
    version: int = 1

    def applies(self, severity: int, criticality: int | None) -> bool | None:
        """True or False, or None when the asset is unknown and the rule depends on its criticality."""
        if severity < self.min_severity:
            return False
        if self.min_criticality <= 1:
            return True
        if criticality is None:
            return None
        return criticality >= self.min_criticality

    def snapshot(self) -> dict:
        return asdict(self)

    def scope(self) -> str:
        """Plain words for which cases the rule covers."""
        who = {1: "cases of any severity", 2: "medium, high and critical cases", 3: "high and critical cases",
               4: "critical cases"}[self.min_severity]
        if self.min_criticality <= 1:
            return f"{who} on any asset"
        crit = CRITICALITY_LABEL[self.min_criticality]
        where = "crown-jewel assets" if self.min_criticality == 4 else f"assets of {crit} criticality or above"
        return f"{who} on {where}"


BASELINE_RULES: tuple[Rule, ...] = (
    Rule("baseline-b1", "High and critical cases on high-criticality assets are escalated to tier 2",
         "CyberSPECTRA baseline B-1", 3, 3, 30, True, 60, "baseline"),
    Rule("baseline-b2", "Critical cases are triaged within 15 minutes", "CyberSPECTRA baseline B-2",
         4, 1, 15, False, None, "baseline"),
)


@dataclass(frozen=True)
class Workflow:
    require_triage_before_close: bool = True
    bulk_max_closures: int = 8
    bulk_window_minutes: int = 10
    note_reuse_max_share: int = 50
    note_reuse_min_closures: int = 20
    version: int = 0
    stored: bool = False

    def snapshot(self) -> dict:
        return asdict(self)


BASELINE_WORKFLOW = Workflow()


def _rule(p: EscalationPolicy) -> Rule:
    return Rule(str(p.id), p.name, p.reference, p.min_severity, p.min_criticality, p.triage_within_minutes,
                p.requires_escalation, p.escalate_within_minutes if p.requires_escalation else None, p.origin, p.version)


def stored_rules(db: Session, org_id: uuid.UUID) -> list[EscalationPolicy]:
    return list(db.scalars(
        select(EscalationPolicy)
        .where(EscalationPolicy.organisation_id == org_id)
        .order_by(EscalationPolicy.min_severity.desc(), EscalationPolicy.min_criticality.desc(), EscalationPolicy.name)
    ))


def effective_rules(db: Session, org_id: uuid.UUID) -> tuple[list[Rule], str]:
    """The active rules and where they come from: 'own' (the organisation's) or 'baseline' (none written)."""
    stored = stored_rules(db, org_id)
    if not stored:
        return list(BASELINE_RULES), "baseline"
    return [_rule(p) for p in stored if p.is_active], "own"


def effective_workflow(db: Session, org_id: uuid.UUID) -> Workflow:
    row = db.get(WorkflowStandards, org_id)
    if row is None:
        return BASELINE_WORKFLOW
    return Workflow(row.require_triage_before_close, row.bulk_max_closures, row.bulk_window_minutes,
                    row.note_reuse_max_share, row.note_reuse_min_closures, row.version, True)


@dataclass
class Limits:
    triage: tuple[int, Rule] | None = None  # the strictest triage limit and the rule that sets it
    escalation: tuple[int, Rule] | None = None  # the strictest escalation limit among rules that require it
    unknown: bool = False  # some rule might apply but the asset (and so its criticality) is unknown


def limits(rules: list[Rule] | tuple[Rule, ...], severity: int, criticality: int | None) -> Limits:
    out = Limits()
    for rule in rules:
        applies = rule.applies(severity, criticality)
        if applies is None:
            out.unknown = True
            continue
        if not applies:
            continue
        if out.triage is None or rule.triage_within_minutes < out.triage[0]:
            out.triage = (rule.triage_within_minutes, rule)
        if rule.requires_escalation and rule.escalate_within_minutes is not None and (
            out.escalation is None or rule.escalate_within_minutes < out.escalation[0]
        ):
            out.escalation = (rule.escalate_within_minutes, rule)
    return out


def _minutes(n: int) -> str:
    if n % 1440 == 0:
        days = n // 1440
        return f"{days} day" + ("s" if days != 1 else "")
    if n % 60 == 0 and n >= 60:
        hours = n // 60
        return f"{hours} hour" + ("s" if hours != 1 else "")
    return f"{n} minutes"


def weaker_than_baseline(rules: list[Rule], workflow: Workflow) -> list[str]:
    """Plain sentences for every way these rules ask less than the baseline. Empty when they ask as much or more."""
    out: list[str] = []
    for base in BASELINE_RULES:
        cells = [(s, c) for s in range(base.min_severity, 5) for c in range(max(base.min_criticality, 1), 5)]
        worst_triage = 0
        triage_missing = False
        escalation_missing = False
        worst_escalation = 0
        for severity, criticality in cells:
            own = limits(rules, severity, criticality)
            if own.triage is None:
                triage_missing = True
            else:
                worst_triage = max(worst_triage, own.triage[0])
            if base.requires_escalation:
                if own.escalation is None:
                    escalation_missing = True
                else:
                    worst_escalation = max(worst_escalation, own.escalation[0])
        scope = base.scope()
        if triage_missing:
            out.append(f"No rule sets a triage time for some {scope}; the baseline asks for triage within "
                       f"{_minutes(base.triage_within_minutes)}.")
        elif worst_triage > base.triage_within_minutes:
            out.append(f"Some {scope} may wait {_minutes(worst_triage)} for triage; the baseline allows "
                       f"{_minutes(base.triage_within_minutes)}.")
        if base.requires_escalation and base.escalate_within_minutes:
            if escalation_missing:
                out.append(f"Escalation is not required for some {scope}; the baseline requires it within "
                           f"{_minutes(base.escalate_within_minutes)} of triage.")
            elif worst_escalation > base.escalate_within_minutes:
                out.append(f"Some {scope} may be escalated up to {_minutes(worst_escalation)} after triage; the baseline "
                           f"allows {_minutes(base.escalate_within_minutes)}.")
    b = BASELINE_WORKFLOW
    if not workflow.require_triage_before_close:
        out.append("Cases may be closed without any triage record; the baseline requires triage before closure.")
    # A burst is N closures within M minutes: more closures or a shorter window both catch fewer bursts.
    if workflow.bulk_max_closures * b.bulk_window_minutes > b.bulk_max_closures * workflow.bulk_window_minutes:
        out.append(f"A closure burst counts only at {workflow.bulk_max_closures} closures within "
                   f"{_minutes(workflow.bulk_window_minutes)}; the baseline flags {b.bulk_max_closures} within "
                   f"{_minutes(b.bulk_window_minutes)}.")
    if workflow.note_reuse_max_share > b.note_reuse_max_share or workflow.note_reuse_min_closures > b.note_reuse_min_closures:
        out.append(f"Reused closure notes are flagged above {workflow.note_reuse_max_share}% of an analyst's closures "
                   f"(from {workflow.note_reuse_min_closures} closures); the baseline flags above "
                   f"{b.note_reuse_max_share}% from {b.note_reuse_min_closures}.")
    return out


def minutes_text(n: int) -> str:
    return _minutes(n)
