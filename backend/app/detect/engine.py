"""The detectors: compare an organisation's records with its rules and keep the results as findings with evidence.

Checks (all rule-based and deterministic: the same records and rules always give the same findings):
  missed_escalation      a closed case that a rule says must be escalated, with no escalation on record
  late_escalation        escalated, but later after triage than the rule allows
  late_triage            triage started later than the rule allows, or still not started past the limit
  closed_without_triage  closed with no triage record at all (workflow standard)
  bulk_closure           one analyst closing many cases within minutes (workflow standard)
  note_reuse             one analyst pasting the same closure note into most closures (workflow standard)
  export_missing         an expected monthly export that never arrived or could not be read

Missing evidence has three outcomes, never mixed up:
  potential_gap          the export that would hold the record arrived, and the record is not there
  submission_incomplete  that export is missing or unreadable for the month, so the finding is held back:
                         an absent record cannot be told apart from an absent file
  no evidence expected   the export arrived and no case needed the check that month (a clear cell in the
                         rule-by-month summary, not a finding)

Running again updates findings in place (same fingerprint), adds new ones and withdraws those no longer found.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import uuid
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, insert, select, text, update
from sqlalchemy.orm import Session

from app.db.scoping import scope_to
from app.db.session import SessionLocal
from app.detect.policies import (
    ENGINE_VERSION,
    Rule,
    Workflow,
    effective_rules,
    effective_workflow,
    limits,
    minutes_text,
    weaker_than_baseline,
)
from app.models.enums import CRITICALITY_LABEL, SEVERITY_LABEL
from app.models.soc import DetectionRun, Finding, FindingEvidence
from app.services import records

log = logging.getLogger("cyberspectra")

DETECTORS = ("missed_escalation", "late_escalation", "late_triage", "closed_without_triage", "bulk_closure",
             "note_reuse", "export_missing")
DETECTOR_LABEL = {
    "missed_escalation": "Missed escalation",
    "late_escalation": "Late escalation",
    "late_triage": "Late triage",
    "closed_without_triage": "Closed without triage",
    "bulk_closure": "Bulk closure",
    "note_reuse": "Reused closure note",
    "export_missing": "Export missing",
    "closure_sweep_any": "Closure sweeps, any check",
}
EXPORT_LABEL = {"alerts": "Alerts", "cases": "Cases", "case_events": "Case events", "asset_inventory": "Asset inventory",
                "log_source_health": "Log source health"}
# Which checks cannot run without each export (shown on export findings and held-back cells).
EXPORT_BLOCKS = {
    "cases": "every case check",
    "case_events": "escalation and triage checks",
    "alerts": "linking alerts to cases",
    "asset_inventory": "asset criticality, which decides which rules apply",
    "log_source_health": "log source coverage checks (phase 6)",
}
EXPORT_PRIORITY = {"cases": 85, "case_events": 80, "asset_inventory": 65, "alerts": 60, "log_source_health": 55}
DISPOSITION_LABEL = {"true_positive": "true positive", "benign_positive": "benign positive", "false_positive": "false positive"}
MAX_EVENTS = 60
MAX_ALERTS = 25
MAX_GROUP_CASES = 200
STALE_RUN = timedelta(minutes=15)


# ---------------------------------------------------------------- small helpers


def month_of(value: datetime | date) -> date:
    d = value.astimezone(UTC).date() if isinstance(value, datetime) else value
    return d.replace(day=1)


def month_label(m: date) -> str:
    return m.strftime("%B %Y")


def months_between(start: date, end: date) -> list[date]:
    out, cursor = [], start.replace(day=1)
    while cursor <= end:
        out.append(cursor)
        cursor = (cursor + timedelta(days=32)).replace(day=1)
    return out


def duration(minutes: float) -> str:
    minutes = max(0, round(minutes))
    if minutes < 60:
        return f"{minutes} min"
    hours, rest = divmod(minutes, 60)
    if hours < 48:
        return f"{hours} h {rest} min" if rest else f"{hours} h"
    days, hours = divmod(hours, 24)
    return f"{days} d {hours} h" if hours else f"{days} d"


def when(value: datetime) -> str:
    v = value.astimezone(UTC)
    return f"{v.day} {v.strftime('%b %Y, %H:%M')} UTC"


SEVERITY_WEIGHT = {1: 0.25, 2: 0.45, 3: 0.7, 4: 1.0}
CRITICALITY_WEIGHT = {1: 0.3, 2: 0.5, 3: 0.75, 4: 1.0}


def priority(severity: int | None, criticality: int | None, overrun: float) -> tuple[int, dict]:
    """0 to 100, explained in the finding's facts.

    impact  = half the case severity, plus half severity x asset criticality (a critical case matters on any asset,
              but most on a crown jewel)
    urgency = how far past the limit: 0.5 at the limit, 1.0 at four times it or more (a missing step counts as 4x)
    priority = 70% impact + 30% urgency. Bands: high 75+, medium 50 to 74, low below 50.
    """
    s = SEVERITY_WEIGHT.get(severity or 2, 0.45)
    c = CRITICALITY_WEIGHT.get(criticality or 0, 0.5)
    impact = 0.5 * s + 0.5 * s * c
    o = min(max(overrun, 1.0), 4.0)
    urgency = 0.5 + 0.5 * (o - 1) / 3
    score = round(100 * (0.7 * impact + 0.3 * urgency))
    return max(0, min(100, score)), {"severity": severity, "criticality": criticality, "overrun": round(overrun, 2),
                                     "impact": round(impact, 3), "urgency": round(urgency, 3),
                                     "weights": {"impact": 70, "urgency": 30}}


def fingerprint(detector: str, subject_kind: str, subject_id: str) -> str:
    return hashlib.sha256(f"{detector}|{subject_kind}|{subject_id}".encode()).hexdigest()


def _is_uuid(value: str) -> bool:
    try:
        uuid.UUID(value)
    except ValueError:
        return False
    return True


def short_hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()[:16]


def normalise_note(note: str) -> str:
    return re.sub(r"\s+", " ", note.strip().lower()).rstrip(" .!")


# ---------------------------------------------------------------- data the checks read


@dataclass
class CaseRow:
    id: uuid.UUID
    external_id: str
    title: str
    severity: int
    status: str
    disposition: str | None
    asset_id: uuid.UUID | None
    asset_name: str | None
    criticality: int | None
    analyst_id: uuid.UUID | None
    analyst: str | None
    opened_at: datetime
    triaged_at: datetime | None
    escalated_at: datetime | None
    closed_at: datetime | None
    closure_note: str | None
    dataset_id: uuid.UUID
    alert_count: int
    closer_id: uuid.UUID | None = None  # who closed it (the closing event's analyst, else the assigned analyst)
    closer: str | None = None
    closer_uncertain: bool = False  # taken from the assignee because that month's event log never arrived

    def snapshot(self, source: dict | None) -> dict:
        def iso(v):
            return v.isoformat() if v else None
        return {"external_id": self.external_id, "title": self.title, "severity": self.severity, "status": self.status,
                "disposition": self.disposition, "asset": self.asset_name, "criticality": self.criticality,
                "analyst": self.analyst, "opened_at": iso(self.opened_at), "triaged_at": iso(self.triaged_at),
                "escalated_at": iso(self.escalated_at), "closed_at": iso(self.closed_at),
                "closure_note": self.closure_note, "closed_by": self.closer if self.status == "closed" else None,
                "alert_count": self.alert_count, "source": source}


@dataclass
class Candidate:
    detector: str
    state: str
    subject_kind: str
    subject_id: str
    subject_label: str
    title: str
    summary: str
    period: date | None
    priority: int
    severity: int | None
    criticality: int | None
    facts: dict
    case_ids: list[uuid.UUID] = field(default_factory=list)  # cases whose records become evidence
    expected: dict | None = None  # the record the rule calls for that does not exist
    rule: Rule | None = None
    submission: dict | None = None

    @property
    def fingerprint(self) -> str:
        return fingerprint(self.detector, self.subject_kind, self.subject_id)


class Context:
    def __init__(self, db: Session, org_id: uuid.UUID) -> None:
        self.db = db
        self.org = org_id
        self.rules, self.rules_source = effective_rules(db, org_id)
        self.workflow: Workflow = effective_workflow(db, org_id)
        manifest = records.submissions(db, org_id)
        self.manifest = {(m["period"], m["export_kind"]): m["status"] for m in manifest}
        self.months = sorted({m["period"] for m in manifest})
        self.cases = self._cases()
        self.sources = self._sources()
        self.as_of = self._as_of()

    def _cases(self) -> list[CaseRow]:
        rows = self.db.execute(text(
            """
            SELECT c.id, c.external_id, c.title, c.severity, c.status, c.disposition, c.asset_id, a.name, a.criticality,
                   c.assigned_analyst_id, an.handle, c.opened_at,
                   coalesce(c.triaged_at, ev.triage), coalesce(c.escalated_at, ev.escalation), c.closed_at,
                   c.closure_note, c.dataset_id, c.alert_count,
                   cl.analyst_id, cla.handle
            FROM cases c
            LEFT JOIN assets a ON a.id = c.asset_id
            LEFT JOIN analysts an ON an.id = c.assigned_analyst_id
            LEFT JOIN (
              SELECT case_id,
                     min(occurred_at) FILTER (WHERE action = 'triage_started') AS triage,
                     min(occurred_at) FILTER (WHERE action = 'escalated') AS escalation
              FROM case_events WHERE organisation_id = :o GROUP BY case_id
            ) ev ON ev.case_id = c.id
            LEFT JOIN LATERAL (
              SELECT analyst_id FROM case_events
              WHERE case_id = c.id AND organisation_id = :o AND action = 'closed' AND analyst_id IS NOT NULL
              ORDER BY occurred_at DESC, id DESC LIMIT 1
            ) cl ON true
            LEFT JOIN analysts cla ON cla.id = cl.analyst_id
            WHERE c.organisation_id = :o
            ORDER BY c.opened_at, c.id
            """), {"o": self.org}).all()
        cases = [CaseRow(*r) for r in rows]
        # Who closed a case comes from its closing event. Without one, the assigned analyst stands in. When that
        # month's event log never arrived the stand-in is uncertain (tier 2 often closes what tier 1 was assigned),
        # so findings that lean on it are held back as "submission incomplete" rather than reported as gaps.
        for c in cases:
            if c.closer_id is not None or c.closed_at is None:
                continue
            c.closer_id, c.closer = c.analyst_id, c.analyst
            c.closer_uncertain = self.export_status(month_of(c.closed_at), "case_events") != "received"
        return cases

    def _sources(self) -> dict[uuid.UUID, dict]:
        rows = self.db.execute(text(
            """
            SELECT d.id, d.name, d.provenance, u.original_name
            FROM datasets d LEFT JOIN uploads u ON u.dataset_id = d.id
            WHERE d.organisation_id = :o
            """), {"o": self.org}).all()
        return {r[0]: {"dataset": r[1], "provenance": r[2], "file": r[3]} for r in rows}

    def _as_of(self) -> datetime | None:
        latest = self.db.execute(text(
            """
            SELECT greatest(
              (SELECT max(greatest(opened_at, coalesce(closed_at, opened_at))) FROM cases WHERE organisation_id = :o),
              (SELECT max(occurred_at) FROM case_events WHERE organisation_id = :o),
              (SELECT max(detected_at) FROM alerts WHERE organisation_id = :o))
            """), {"o": self.org}).scalar()
        return latest

    def export_status(self, month: date, kind: str) -> str:
        return self.manifest.get((month, kind), "missing")

    def events_gap(self, start: datetime, end: datetime | None) -> tuple[date, str] | None:
        """The first month between start and end whose case-events export did not arrive, if any."""
        last = end or self.as_of or start
        for m in months_between(month_of(start), month_of(last)):
            status = self.export_status(m, "case_events")
            if status != "received":
                return m, status
        return None


# ---------------------------------------------------------------- the checks


class Matrix:
    """Rule-by-month results: how many cases each check covered, how many passed, failed or were held back."""

    def __init__(self) -> None:
        self.rows: dict[str, dict] = {}

    def row(self, key: str, label: str, kind: str, detail: str) -> dict:
        return self.rows.setdefault(key, {"key": key, "label": label, "kind": kind, "detail": detail, "cells": {}})

    def add(self, key: str, month: date, outcome: str) -> None:
        cell = self.rows[key]["cells"].setdefault(month.isoformat(), {"checked": 0, "clear": 0, "gaps": 0, "held": 0,
                                                                     "unknown": 0})
        if outcome != "unknown":
            cell["checked"] += 1
        cell[outcome] += 1


def _held_phrase(gap: tuple[date, str]) -> str:
    m, status = gap
    word = "never arrived" if status == "missing" else "could not be read"
    return f"the case-events export for {month_label(m)} {word}"


def _case_bits(c: CaseRow) -> tuple[str, str]:
    sev = SEVERITY_LABEL[c.severity].capitalize()
    if c.asset_name:
        crit = CRITICALITY_LABEL.get(c.criticality or 0, "unknown")
        where = f"on {c.asset_name} ({crit} criticality)"
    else:
        where = "on an asset not in the inventory"
    return sev, where


def check_cases(ctx: Context, matrix: Matrix, bulk_cases: set[uuid.UUID]) -> list[Candidate]:
    out: list[Candidate] = []
    wf = ctx.workflow
    as_of = ctx.as_of
    for rule in ctx.rules:
        if rule.requires_escalation:
            matrix.row(f"escalation:{rule.key}", rule.name, "escalation",
                       f"Escalation within {minutes_text(rule.escalate_within_minutes or 0)} of triage for {rule.scope()}")
        matrix.row(f"triage:{rule.key}", rule.name, "triage",
                   f"Triage within {minutes_text(rule.triage_within_minutes)} of opening for {rule.scope()}")
    if wf.require_triage_before_close:
        matrix.row("workflow:triage_before_close", "Every closed case has a triage record", "workflow",
                   "Workflow standard: no case is closed without triage")

    for c in ctx.cases:
        lim = limits(ctx.rules, c.severity, c.criticality)
        sev_word, where = _case_bits(c)
        closed = c.status == "closed" and c.closed_at is not None

        # Escalation: checked once the case is closed (an open case may still be escalated).
        if lim.escalation and closed:
            limit, rule = lim.escalation
            key = f"escalation:{rule.key}"
            closure_month = month_of(c.closed_at)
            if c.escalated_at is None:
                gap = ctx.events_gap(c.opened_at, c.closed_at)
                state = "submission_incomplete" if gap else "potential_gap"
                matrix.add(key, closure_month, "held" if gap else "gaps")
                start = c.triaged_at or c.opened_at
                score, why = priority(c.severity, c.criticality, 4.0)
                disp = DISPOSITION_LABEL.get(c.disposition or "", "closed")
                summary = (f"{sev_word} case {where} was closed as {disp} on {when(c.closed_at)} with no escalation on "
                           f"record. The rule \u201c{rule.name}\u201d requires escalation within {minutes_text(limit)} of "
                           f"triage.")
                if gap:
                    summary += (f" This is held back: {_held_phrase(gap)}, so the escalation may only be missing "
                                f"from the file.")
                out.append(Candidate(
                    "missed_escalation", state, "case", str(c.id), f"{c.external_id} {c.title}"[:160],
                    f"{c.external_id} closed without escalation", summary, closure_month, score, c.severity, c.criticality,
                    {"required": f"Escalation within {minutes_text(limit)} of triage",
                     "recorded": "No escalation in the case record or its event log",
                     "limit_minutes": limit, "priority": why,
                     "held_back": {"month": gap[0].isoformat(), "status": gap[1]} if gap else None},
                    [c.id], {"action": "escalated", "due_at": (start + timedelta(minutes=limit)).isoformat(),
                             "text": f"Escalation expected by {when(start + timedelta(minutes=limit))}"}, rule))
            else:
                start = c.triaged_at or c.opened_at
                delay = (c.escalated_at - start).total_seconds() / 60
                if delay > limit:
                    matrix.add(key, closure_month, "gaps")
                    score, why = priority(c.severity, c.criticality, delay / limit)
                    out.append(Candidate(
                        "late_escalation", "potential_gap", "case", str(c.id), f"{c.external_id} {c.title}"[:160],
                        f"{c.external_id} escalated late", f"{sev_word} case {where} was escalated {duration(delay)} after "
                        f"triage started. The rule \u201c{rule.name}\u201d allows {minutes_text(limit)}.",
                        closure_month, score, c.severity, c.criticality,
                        {"required": f"Escalation within {minutes_text(limit)} of triage",
                         "recorded": f"Escalated {duration(delay)} after triage", "limit_minutes": limit,
                         "actual_minutes": round(delay), "priority": why}, [c.id], None, rule))
                else:
                    matrix.add(key, closure_month, "clear")
        if lim.unknown:
            # The asset is unknown, so rules that depend on its criticality cannot be checked for this case.
            for rule in ctx.rules:
                if rule.applies(c.severity, c.criticality) is None:
                    matrix.add(f"triage:{rule.key}", month_of(c.opened_at), "unknown")
                    if rule.requires_escalation and closed:
                        matrix.add(f"escalation:{rule.key}", month_of(c.closed_at), "unknown")

        # Triage: measured from opening; an open case still waiting past its limit counts too.
        if lim.triage:
            limit, rule = lim.triage
            key = f"triage:{rule.key}"
            opened_month = month_of(c.opened_at)
            if c.triaged_at is not None:
                delay = (c.triaged_at - c.opened_at).total_seconds() / 60
                if delay > limit:
                    matrix.add(key, opened_month, "gaps")
                    score, why = priority(c.severity, c.criticality, delay / limit)
                    out.append(Candidate(
                        "late_triage", "potential_gap", "case", str(c.id), f"{c.external_id} {c.title}"[:160],
                        f"{c.external_id} triaged late", f"{sev_word} case {where} waited {duration(delay)} for triage. "
                        f"The rule \u201c{rule.name}\u201d allows {minutes_text(limit)}.",
                        opened_month, score, c.severity, c.criticality,
                        {"required": f"Triage within {minutes_text(limit)} of opening",
                         "recorded": f"Triage started {duration(delay)} after opening", "limit_minutes": limit,
                         "actual_minutes": round(delay), "priority": why}, [c.id], None, rule))
                else:
                    matrix.add(key, opened_month, "clear")
            elif not closed and as_of is not None:
                waited = (as_of - c.opened_at).total_seconds() / 60
                if waited > limit:
                    gap = ctx.events_gap(c.opened_at, as_of)
                    matrix.add(key, opened_month, "held" if gap else "gaps")
                    score, why = priority(c.severity, c.criticality, waited / limit)
                    summary = (f"{sev_word} case {where} opened on {when(c.opened_at)} and has no triage record "
                               f"{duration(waited)} later (the newest records end {when(as_of)}). The rule "
                               f"\u201c{rule.name}\u201d allows {minutes_text(limit)}.")
                    if gap:
                        summary += f" This is held back: {_held_phrase(gap)}."
                    out.append(Candidate(
                        "late_triage", "submission_incomplete" if gap else "potential_gap", "case", str(c.id),
                        f"{c.external_id} {c.title}"[:160], f"{c.external_id} still waiting for triage", summary,
                        opened_month, score, c.severity, c.criticality,
                        {"required": f"Triage within {minutes_text(limit)} of opening",
                         "recorded": f"No triage {duration(waited)} after opening", "limit_minutes": limit,
                         "actual_minutes": round(waited), "open": True, "priority": why,
                         "held_back": {"month": gap[0].isoformat(), "status": gap[1]} if gap else None},
                        [c.id], {"action": "triage_started",
                                 "due_at": (c.opened_at + timedelta(minutes=limit)).isoformat(),
                                 "text": f"Triage expected by {when(c.opened_at + timedelta(minutes=limit))}"}, rule))
                else:
                    pass  # still within its limit: not checked yet
            # closed with no triage: handled by the workflow check below

        # Workflow standard: no closure without triage. Cases inside a bulk closure are reported there instead.
        if wf.require_triage_before_close and closed and c.triaged_at is None:
            closure_month = month_of(c.closed_at)
            gap = ctx.events_gap(c.opened_at, c.closed_at)
            if c.id in bulk_cases:
                matrix.add("workflow:triage_before_close", closure_month, "held" if gap else "gaps")
                continue
            matrix.add("workflow:triage_before_close", closure_month, "held" if gap else "gaps")
            score, why = priority(c.severity, c.criticality, 2.0)
            disp = DISPOSITION_LABEL.get(c.disposition or "", "closed")
            summary = (f"{sev_word} case {where} was closed as {disp} on {when(c.closed_at)} with no triage in the case "
                       f"record or its event log. Your workflow standard requires triage before closure.")
            if gap:
                summary += f" This is held back: {_held_phrase(gap)}, so the triage may only be missing from the file."
            out.append(Candidate(
                "closed_without_triage", "submission_incomplete" if gap else "potential_gap", "case", str(c.id),
                f"{c.external_id} {c.title}"[:160], f"{c.external_id} closed without triage", summary, closure_month,
                score, c.severity, c.criticality,
                {"required": "A triage record before closure", "recorded": "No triage record",
                 "priority": why, "held_back": {"month": gap[0].isoformat(), "status": gap[1]} if gap else None},
                [c.id], {"action": "triage_started", "due_at": c.closed_at.isoformat(),
                         "text": "Triage expected before the closure"}, None))
        elif wf.require_triage_before_close and closed:
            matrix.add("workflow:triage_before_close", month_of(c.closed_at), "clear")
    return out


def check_bulk(ctx: Context, matrix: Matrix) -> tuple[list[Candidate], set[uuid.UUID]]:
    wf = ctx.workflow
    n, window = wf.bulk_max_closures, timedelta(minutes=wf.bulk_window_minutes)
    matrix.row("workflow:bulk", f"No analyst closes {n} or more cases within {minutes_text(wf.bulk_window_minutes)}",
               "workflow", "Workflow standard: closure bursts")
    by_analyst: dict[uuid.UUID, list[CaseRow]] = defaultdict(list)
    for c in ctx.cases:
        if c.status == "closed" and c.closed_at and c.closer_id:
            by_analyst[c.closer_id].append(c)
            matrix.add("workflow:bulk", month_of(c.closed_at), "clear")
    out: list[Candidate] = []
    covered: set[uuid.UUID] = set()
    for _analyst, cases in by_analyst.items():
        cases.sort(key=lambda c: (c.closed_at, c.external_id))
        times = [c.closed_at for c in cases]
        spans: list[list[int]] = []
        j = 0
        for i in range(len(times)):
            j = max(j, i)
            while j < len(times) and times[j] - times[i] < window:
                j += 1
            if j - i >= n:
                if spans and i <= spans[-1][1]:
                    spans[-1][1] = max(spans[-1][1], j - 1)
                else:
                    spans.append([i, j - 1])
        for start, end in spans:
            group = cases[start : end + 1]
            covered.update(c.id for c in group)
            first, last = group[0], group[-1]
            span_min = (last.closed_at - first.closed_at).total_seconds() / 60
            untriaged = sum(1 for c in group if c.triaged_at is None)
            dispositions = Counter(c.disposition for c in group)
            top_disp, top_disp_n = dispositions.most_common(1)[0]
            notes = Counter(normalise_note(c.closure_note) for c in group if c.closure_note)
            same_note = notes.most_common(1)[0][1] if notes else 0
            max_sev = max(c.severity for c in group)
            max_crit = max((c.criticality or 0) for c in group) or None
            score, why = priority(max_sev, max_crit, len(group) / n)
            month = month_of(first.closed_at)
            uncertain = [c for c in group if c.closer_uncertain]
            for c in group:
                cell = matrix.rows["workflow:bulk"]["cells"][month_of(c.closed_at).isoformat()]
                cell["clear"] -= 1
                cell["held" if uncertain else "gaps"] += 1
            bits = [f"{untriaged} had no triage record" if untriaged else "every one had a triage record",
                    f"{top_disp_n} were closed as {DISPOSITION_LABEL.get(top_disp or '', 'closed')}"]
            if same_note > 1:
                bits.append(f"{same_note} used the same closure note")
            summary = (f"Analyst {first.closer} closed {len(group)} cases between {when(first.closed_at)} and "
                       f"{last.closed_at.astimezone(UTC).strftime('%H:%M')} UTC ({duration(span_min) if span_min >= 1 else 'under a minute'}). "
                       f"Your workflow standard flags {n} or more closures within {minutes_text(wf.bulk_window_minutes)}. "
                       f"Of these cases, {', '.join(bits[:-1])} and {bits[-1]}.")
            gap = (month_of(uncertain[0].closed_at), ctx.export_status(month_of(uncertain[0].closed_at), "case_events")) if uncertain else None
            if gap:
                summary += (f" This is held back: {_held_phrase(gap)}, so who closed {len(uncertain)} of these cases is "
                            f"taken from the case assignee and cannot be confirmed.")
            out.append(Candidate(
                "bulk_closure", "submission_incomplete" if gap else "potential_gap", "analyst", f"{first.closer_id}:{short_hash(str(first.id))}",
                f"Analyst {first.closer}", f"{first.closer} closed {len(group)} cases in {duration(span_min) if span_min >= 1 else 'under a minute'}",
                summary, month, score, max_sev, max_crit,
                {"required": f"Fewer than {n} closures by one analyst within {minutes_text(wf.bulk_window_minutes)}",
                 "recorded": f"{len(group)} closures within {duration(span_min) if span_min >= 1 else 'under a minute'}",
                 "count": len(group), "span_minutes": round(span_min, 1), "untriaged": untriaged,
                 "dispositions": dict(dispositions), "same_note": same_note, "analyst": first.closer,
                 "closures": [c.closed_at.isoformat() for c in group][:MAX_GROUP_CASES], "priority": why,
                 "held_back": {"month": gap[0].isoformat(), "status": gap[1]} if gap else None},
                [c.id for c in group][:MAX_GROUP_CASES]))
    return out, covered


def check_note_reuse(ctx: Context, bulk_cases: set[uuid.UUID]) -> list[Candidate]:
    """One note in more than the standard's share of an analyst's closures. The share is judged on closures whose
    closer is certain; closures whose closer is only the assignee (that month's event log is missing) can make the
    finding, but only as held back."""
    wf = ctx.workflow
    by_analyst: dict[uuid.UUID, list[CaseRow]] = defaultdict(list)
    for c in ctx.cases:
        if c.status == "closed" and c.closure_note and c.closer_id and c.id not in bulk_cases:
            by_analyst[c.closer_id].append(c)
    out: list[Candidate] = []
    for _analyst, cases in by_analyst.items():
        if len(cases) < wf.note_reuse_min_closures:
            continue
        certain = [c for c in cases if not c.closer_uncertain]
        pool = certain or cases
        note, _n = Counter(normalise_note(c.closure_note) for c in pool).most_common(1)[0]
        same_certain = sum(1 for c in certain if normalise_note(c.closure_note) == note)
        same_all = sum(1 for c in cases if normalise_note(c.closure_note) == note)
        share_certain = same_certain * 100 / len(certain) if certain else 0.0
        share_all = same_all * 100 / len(cases)
        if len(certain) >= wf.note_reuse_min_closures and share_certain > wf.note_reuse_max_share:
            state, count, closures, share = "potential_gap", same_certain, len(certain), share_certain
        elif share_all > wf.note_reuse_max_share or (certain and share_certain > wf.note_reuse_max_share):
            state, count, closures, share = "submission_incomplete", same_all, len(cases), max(share_all, share_certain)
        else:
            continue
        same = sorted((c for c in cases if normalise_note(c.closure_note) == note), key=lambda c: c.closed_at)
        original = same[-1].closure_note.strip()
        max_crit = max((c.criticality or 0) for c in same) or None
        max_sev = max(c.severity for c in same)
        score, why = priority(min(max_sev, 3), max_crit, share / wf.note_reuse_max_share)
        analyst = same[0].closer
        summary = (f"Analyst {analyst} closed {closures} cases and {count} of them ({round(share)}%) carry the same note: "
                   f"\u201c{original[:160]}\u201d. Your workflow standard flags one note used in more than "
                   f"{wf.note_reuse_max_share}% of an analyst's closures (from {wf.note_reuse_min_closures} closures). "
                   f"Copied notes can mean cases were closed without being investigated.")
        gap = None
        if state == "submission_incomplete":
            unsure = next(c for c in cases if c.closer_uncertain)
            gap = (month_of(unsure.closed_at), ctx.export_status(month_of(unsure.closed_at), "case_events"))
            summary += (f" This is held back: {_held_phrase(gap)}, so for {sum(1 for c in cases if c.closer_uncertain)} "
                        f"of these closures the closer is taken from the case assignee and cannot be confirmed.")
        out.append(Candidate(
            "note_reuse", state, "analyst", f"{same[0].closer_id}:{short_hash(note)}",
            f"Analyst {analyst}", f"{analyst} reused one closure note in {round(share)}% of closures", summary,
            month_of(same[-1].closed_at), score, max_sev, max_crit,
            {"required": f"No single note in more than {wf.note_reuse_max_share}% of closures",
             "recorded": f"{count} of {closures} closures ({round(share)}%) share one note",
             "note": original[:500], "count": count, "closures": closures, "share": round(share, 1), "analyst": analyst,
             "first": same[0].closed_at.isoformat(), "last": same[-1].closed_at.isoformat(), "priority": why,
             "held_back": {"month": gap[0].isoformat(), "status": gap[1]} if gap else None},
            [c.id for c in same][:MAX_GROUP_CASES]))
    return out


def check_exports(ctx: Context, matrix: Matrix) -> list[Candidate]:
    out: list[Candidate] = []
    ids = {(r[0], r[1]): r[2] for r in ctx.db.execute(text(
        "SELECT period, export_kind, id FROM submissions WHERE organisation_id = :o AND status <> 'received'"),
        {"o": ctx.org}).all()}
    for kind, label in EXPORT_LABEL.items():
        row = matrix.row(f"export:{kind}", f"{label} export", "export", f"Monthly {label.lower()} export received and readable")
        for month in ctx.months:
            status = ctx.export_status(month, kind)
            row["cells"][month.isoformat()] = {"status": status}
            if status == "received":
                continue
            word = "never arrived" if status == "missing" else "arrived but could not be read"
            subject = str(ids.get((month, kind)) or f"{month.isoformat()}:{kind}")
            out.append(Candidate(
                "export_missing", "submission_incomplete", "submission", subject, f"{label} export, {month_label(month)}",
                f"{label} export for {month_label(month)} {'missing' if status == 'missing' else 'unreadable'}",
                f"The {label.lower()} export for {month_label(month)} {word}. Until it is submitted, "
                f"{EXPORT_BLOCKS[kind]} for that month cannot be completed, and absences that depend on it are held back "
                f"instead of being reported as gaps. Ask the data steward to submit or fix the file.",
                month, EXPORT_PRIORITY[kind] - (0 if status == "missing" else 5), None, None,
                {"required": f"{label} export for {month_label(month)}", "recorded": word.capitalize(),
                 "export_kind": kind, "status": status, "blocks": EXPORT_BLOCKS[kind]},
                submission={"period": month.isoformat(), "export_kind": kind, "status": status}))
    return out


# ---------------------------------------------------------------- evidence and storage


def _evidence(ctx: Context, candidates: list[Candidate]) -> dict[str, list[dict]]:
    case_ids = {cid for cand in candidates for cid in cand.case_ids}
    cases = {c.id: c for c in ctx.cases if c.id in case_ids}
    events: dict[uuid.UUID, list] = defaultdict(list)
    alerts: dict[uuid.UUID, list] = defaultdict(list)
    single = [cand for cand in candidates if cand.subject_kind == "case"]
    single_ids = list({cid for cand in single for cid in cand.case_ids})
    for start in range(0, len(single_ids), 2000):
        chunk = single_ids[start : start + 2000]
        for case_id, eid, at, action, handle, detail in ctx.db.execute(text(
            """
            SELECT e.case_id, e.id, e.occurred_at, e.action, a.handle, e.detail FROM case_events e
            LEFT JOIN analysts a ON a.id = e.analyst_id
            WHERE e.organisation_id = :o AND e.case_id = ANY(:ids) ORDER BY e.occurred_at, e.id
            """), {"o": ctx.org, "ids": chunk}).all():
            events[case_id].append((eid, at, action, handle, detail))
        for case_id, aid, ext, at, rule_name, tactic, severity in ctx.db.execute(text(
            """
            SELECT case_id, id, external_id, detected_at, rule_name, tactic, severity FROM alerts
            WHERE organisation_id = :o AND case_id = ANY(:ids) ORDER BY detected_at, id
            """), {"o": ctx.org, "ids": chunk}).all():
            alerts[case_id].append((aid, ext, at, rule_name, tactic, severity))

    out: dict[str, list[dict]] = {}
    for cand in candidates:
        items: list[dict] = []

        def add(role: str, kind: str, record_id, label: str, snapshot: dict, items: list[dict] = items) -> None:
            items.append({"position": len(items), "role": role, "record_kind": kind,
                          "record_id": str(record_id) if record_id is not None else None,
                          "label": label[:200], "snapshot": snapshot})

        if cand.submission:
            add("subject", "submission", cand.subject_id if _is_uuid(cand.subject_id) else None,
                cand.subject_label, cand.submission)
        for cid in cand.case_ids:
            c = cases.get(cid)
            if c is None:
                continue
            add("subject" if cand.subject_kind == "case" else "supporting", "case", c.id,
                f"{c.external_id} {c.title}", c.snapshot(ctx.sources.get(c.dataset_id)))
        if cand.subject_kind == "case" and cand.case_ids:
            cid = cand.case_ids[0]
            for eid, at, action, handle, detail in events.get(cid, [])[:MAX_EVENTS]:
                add("supporting", "case_event", eid, action.replace("_", " "),
                    {"occurred_at": at.isoformat(), "action": action, "analyst": handle, "detail": detail})
            for aid, ext, at, rule_name, tactic, severity in alerts.get(cid, [])[:MAX_ALERTS]:
                add("supporting", "alert", aid, f"{ext} {rule_name}",
                    {"external_id": ext, "detected_at": at.isoformat(), "rule_name": rule_name, "tactic": tactic,
                     "severity": severity})
        if cand.rule is not None:
            add("supporting", "policy", cand.rule.key if cand.rule.origin != "baseline" else None, cand.rule.name,
                cand.rule.snapshot())
        if cand.expected:
            add("expected", "expected", None, cand.expected["text"], cand.expected)
        out[cand.fingerprint] = items
    return out


def _hash(cand: Candidate, items: list[dict]) -> str:
    body = json.dumps({"state": cand.state, "title": cand.title, "summary": cand.summary, "facts": cand.facts,
                       "items": items}, sort_keys=True, default=str)
    return hashlib.sha256(body.encode()).hexdigest()


def detect(db: Session, org_id: uuid.UUID, run: DetectionRun) -> dict:
    """Runs every check for one organisation inside the caller's transaction and stores the results."""
    db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"detect:{org_id}"})
    ctx = Context(db, org_id)
    matrix = Matrix()
    bulk, bulk_cases = check_bulk(ctx, matrix)
    candidates = check_cases(ctx, matrix, bulk_cases) + bulk + check_note_reuse(ctx, bulk_cases) + check_exports(ctx, matrix)
    # One finding per fingerprint (a case can only be missed or late for escalation, never both).
    unique: dict[str, Candidate] = {}
    for cand in candidates:
        unique.setdefault(cand.fingerprint, cand)
    candidates = list(unique.values())
    evidence = _evidence(ctx, candidates)
    now = datetime.now(UTC)

    existing = {f.fingerprint: f for f in db.scalars(select(Finding).where(Finding.organisation_id == org_id))}
    stats = Counter()
    new_rows, new_evidence, replace_evidence = [], [], []
    for cand in candidates:
        items = evidence[cand.fingerprint]
        digest = _hash(cand, items)
        values = {"detector": cand.detector, "state": cand.state, "status": "open", "priority": cand.priority,
                  "title": cand.title[:200], "summary": cand.summary, "period": cand.period,
                  "subject_kind": cand.subject_kind, "subject_id": cand.subject_id[:64],
                  "subject_label": cand.subject_label[:160], "severity": cand.severity, "criticality": cand.criticality,
                  "facts": json.loads(json.dumps(cand.facts, default=str)), "evidence_hash": digest,
                  "last_seen_at": now, "last_run_id": run.id, "withdrawn_at": None}
        found = existing.get(cand.fingerprint)
        if found is None:
            fid = uuid.uuid4()
            new_rows.append({"id": fid, "organisation_id": org_id, "fingerprint": cand.fingerprint, "first_seen_at": now,
                             "first_run_id": run.id, **values})
            new_evidence += [{"organisation_id": org_id, "finding_id": fid, **item} for item in items]
            stats["new"] += 1
            continue
        changed = found.evidence_hash != digest or found.status != "open"
        stats["updated" if changed else "unchanged"] += 1
        if found.evidence_hash != digest:
            replace_evidence.append(found.id)
            new_evidence += [{"organisation_id": org_id, "finding_id": found.id, **item} for item in items]
        db.execute(update(Finding).where(Finding.id == found.id).values(**values))
    if replace_evidence:
        db.execute(delete(FindingEvidence).where(FindingEvidence.finding_id.in_(replace_evidence)))
    for start in range(0, len(new_rows), 1000):
        db.execute(insert(Finding), new_rows[start : start + 1000])
    for start in range(0, len(new_evidence), 5000):
        db.execute(insert(FindingEvidence), new_evidence[start : start + 5000])
    gone = [f.id for fp, f in existing.items() if fp not in unique and f.status == "open"]
    if gone:
        db.execute(update(Finding).where(Finding.id.in_(gone)).values(status="withdrawn", withdrawn_at=now, last_run_id=run.id))
    stats["withdrawn"] = len(gone)

    by_detector: dict[str, dict] = {d: {"potential_gap": 0, "submission_incomplete": 0} for d in DETECTORS}
    for cand in candidates:
        by_detector[cand.detector][cand.state] += 1
    summary = {
        "engine_version": ENGINE_VERSION,
        "rules_source": ctx.rules_source,
        "rules": [r.snapshot() for r in ctx.rules],
        "workflow": ctx.workflow.snapshot(),
        "weaker": weaker_than_baseline(ctx.rules, ctx.workflow),
        "counts": {"potential_gap": sum(v["potential_gap"] for v in by_detector.values()),
                   "submission_incomplete": sum(v["submission_incomplete"] for v in by_detector.values()),
                   "by_detector": by_detector},
        "changes": {k: stats[k] for k in ("new", "updated", "unchanged", "withdrawn")},
        "checked": {"cases": len(ctx.cases), "closed": sum(1 for c in ctx.cases if c.status == "closed"),
                    "unknown_asset": sum(1 for c in ctx.cases if c.asset_id is None)},
        "months": [m.isoformat() for m in ctx.months],
        "matrix": list(matrix.rows.values()),
    }
    run.as_of = ctx.as_of
    run.summary = summary
    run.status = "done"
    run.finished_at = datetime.now(UTC)
    return summary


def detect_in_session(db: Session, org_id: uuid.UUID, trigger: str, user_id: uuid.UUID | None = None) -> DetectionRun:
    """Runs the checks in the caller's session and transaction (the caller commits). Used by the demo seeding."""
    run = DetectionRun(organisation_id=org_id, trigger=trigger, triggered_by=user_id, engine_version=ENGINE_VERSION,
                       status="running")
    db.add(run)
    db.flush()
    detect(db, org_id, run)
    db.flush()
    return run


def run_detection(org_id: uuid.UUID, trigger: str, user_id: uuid.UUID | None = None) -> uuid.UUID | None:
    """Background task: its own session. The run row is committed first so the website can show it is running."""
    db = SessionLocal()
    run_id = None
    try:
        scope_to(db, [org_id])
        run = DetectionRun(organisation_id=org_id, trigger=trigger, triggered_by=user_id, engine_version=ENGINE_VERSION,
                           status="running")
        db.add(run)
        db.commit()
        run_id = run.id
        detect(db, org_id, run)
        db.commit()
        return run_id
    except Exception:  # noqa: BLE001 - a failed run must end visibly as 'failed', never stay 'running'
        log.exception("Detection run failed for an organisation")
        db.rollback()
        if run_id is not None:
            db.execute(update(DetectionRun).where(DetectionRun.id == run_id).values(
                status="failed", finished_at=datetime.now(UTC),
                error="The checks stopped because of an unexpected error. Earlier findings are unchanged."))
            db.commit()
        return run_id
    finally:
        db.close()


def latest_run(db: Session, org_id: uuid.UUID) -> DetectionRun | None:
    run = db.scalar(select(DetectionRun).where(DetectionRun.organisation_id == org_id)
                    .order_by(DetectionRun.started_at.desc()).limit(1))
    if run is not None and run.status == "running" and datetime.now(UTC) - run.started_at > STALE_RUN:
        run.status = "failed"
        run.error = "The checks did not finish (the server may have restarted). Run them again."
    return run


def latest_finished(db: Session, org_id: uuid.UUID) -> DetectionRun | None:
    return db.scalar(select(DetectionRun).where(DetectionRun.organisation_id == org_id, DetectionRun.status == "done")
                     .order_by(DetectionRun.started_at.desc()).limit(1))
