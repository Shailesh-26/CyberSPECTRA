"""Scores the detectors against the simulator's answer key (seed_scenarios): precision and recall per detector.

Only synthetic datasets have an answer key. A planted weakness counts as found when an open finding of the matching
detector names it (the case itself, a case inside a group finding, or the submission). Findings held back as
"submission incomplete" are counted apart: the detector correctly refused to call them gaps, so they are left out
of both precision and recall, and reported.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.orm import Session

# detector -> the answer-key kinds it is meant to find
SCORED = {
    "missed_escalation": ("missed_escalation",),
    "late_triage": ("late_triage",),
    "bulk_closure": ("bulk_closure",),
    "note_reuse": ("templated_note",),
    "export_missing": ("missing_export", "failed_export"),
}
# Detectors with no planted weakness of their own. Their flags count as correct only when they land on a planted
# weakness of a related kind (a planted closure sweep too small to be a burst still has no triage), else as false alarms.
UNPLANTED = {"late_escalation": (), "closed_without_triage": ("bulk_closure",)}


@dataclass
class Score:
    detector: str
    planted: int
    flagged: int
    true_positive: int
    held_back: int
    precision: float | None
    recall: float | None


def _targets(db: Session, org_ids: list[uuid.UUID]) -> dict[str, set[str]]:
    out: dict[str, set[str]] = defaultdict(set)
    for kind, target in db.execute(text(
        "SELECT kind, target_id FROM seed_scenarios WHERE organisation_id = ANY(:o) AND should_flag"),
        {"o": org_ids}).all():
        out[kind].add(target)
    return out


def _flags(db: Session, org_ids: list[uuid.UUID]) -> dict[tuple[str, str], set[str]]:
    """(detector, state) -> the record ids its open findings point at (cases, or submissions)."""
    out: dict[tuple[str, str], set[str]] = defaultdict(set)
    for detector, state, _kind, record_id in db.execute(text(
        """
        SELECT f.detector, f.state, e.record_kind, e.record_id FROM findings f
        JOIN finding_evidence e ON e.finding_id = f.id
        WHERE f.organisation_id = ANY(:o) AND f.status = 'open'
          AND ((f.subject_kind = 'case' AND e.role = 'subject' AND e.record_kind = 'case')
            OR (f.subject_kind = 'analyst' AND e.record_kind = 'case')
            OR (f.subject_kind = 'submission' AND e.record_kind = 'submission'))
        """), {"o": org_ids}).all():
        if record_id:
            out[(detector, state)].add(record_id)
    return out


def score(db: Session, org_ids: list[uuid.UUID]) -> list[Score]:
    targets = _targets(db, org_ids)
    flags = _flags(db, org_ids)
    out = []
    for detector, kinds in SCORED.items():
        planted = set().union(*(targets.get(k, set()) for k in kinds))
        flagged = flags.get((detector, "potential_gap"), set())
        held = flags.get((detector, "submission_incomplete"), set())
        if detector == "export_missing":  # an export finding is itself the "incomplete" outcome
            flagged, held = held, set()
        tp = len(flagged & planted)
        scorable = planted - held
        out.append(Score(detector, len(planted), len(flagged), tp, len(held & planted),
                         tp / len(flagged) if flagged else None, tp / len(scorable) if scorable else None))
    for detector, related in UNPLANTED.items():
        flagged = flags.get((detector, "potential_gap"), set())
        accepted = set().union(*(targets.get(k, set()) for k in related)) if related else set()
        tp = len(flagged & accepted)
        out.append(Score(detector, 0, len(flagged), tp, len(flags.get((detector, "submission_incomplete"), set())),
                         tp / len(flagged) if flagged else None, None))
    # The weakness behind a planted closure sweep (cases closed without being looked at) is found when either the
    # burst check or the closed-without-triage check names the case.
    planted = targets.get("bulk_closure", set())
    flagged = flags.get(("bulk_closure", "potential_gap"), set()) | flags.get(("closed_without_triage", "potential_gap"), set())
    held = (flags.get(("closed_without_triage", "submission_incomplete"), set())
            | flags.get(("bulk_closure", "submission_incomplete"), set())) - flagged
    found = flagged & planted
    scorable = planted - held
    swept = [f for f in flagged if f in planted or f in flags.get(("bulk_closure", "potential_gap"), set())]
    out.append(Score("closure_sweep_any", len(planted), len(swept), len(found), len(held & planted),
                     len(found) / len(swept) if swept else None, len(found) / len(scorable) if scorable else None))
    return out


def table(scores: list[Score]) -> str:
    def pct(v):
        return "n/a" if v is None else f"{v:.3f}"
    lines = ["| Detector | Planted | Flagged | Correct | Held back | Precision | Recall |", "| --- | ---: | ---: | ---: | ---: | ---: | ---: |"]
    for s in scores:
        lines.append(f"| {s.detector} | {s.planted} | {s.flagged} | {s.true_positive} | {s.held_back} | "
                     f"{pct(s.precision)} | {pct(s.recall)} |")
    return "\n".join(lines)
