"""Writes simulator output to the database: one organisation's sample dataset, or the whole demo workspace."""

from __future__ import annotations

import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.scoping import scope_to
from app.detect.engine import detect_in_session
from app.lens.demo import seed_lens
from app.models.accounts import Membership, Organisation, SupervisionLink, User
from app.models.enums import OrgKind, Provenance, Role
from app.models.soc import (
    Alert,
    Analyst,
    Asset,
    Case,
    CaseEvent,
    CoverageExpectation,
    Dataset,
    EscalationPolicy,
    LogSource,
    LogSourceDay,
    SeedScenario,
    Submission,
)
from app.seed.simulator import Simulator

# Insert order respects foreign keys.
TABLES = [
    ("assets", Asset),
    ("log_sources", LogSource),
    ("coverage_expectations", CoverageExpectation),
    ("log_source_days", LogSourceDay),
    ("analysts", Analyst),
    ("escalation_policies", EscalationPolicy),
    ("cases", Case),
    ("alerts", Alert),
    ("case_events", CaseEvent),
    ("submissions", Submission),
    ("seed_scenarios", SeedScenario),
]

DEMO_DOMAIN = "demo.cyberspectra.local"
DEMO_SUPERVISOR = ("Demo Sectoral Supervisor", None, None)
# Fictional organisations. Profiles differ so the supervisor's ranking has something to rank.
DEMO_ENTITIES = [
    ("Kaveri Cooperative Bank", "KCB", "banking_finance_insurance", "medium", "weak"),
    ("Deccan Grid Corporation", "DGC", "power_energy", "very_large", "typical"),
    ("Nilgiri Telecom", "NTL", "telecom", "large", "strong"),
    ("Sahyadri Payments", "SPL", "banking_finance_insurance", "small", "typical"),
    ("Narmada Power Distribution", "NPD", "power_energy", "large", "weak"),
    ("Godavari Metro Rail", "GMR", "transport", "medium", "strong"),
]
DEMO_PERSONAS = {
    "supervisor": (f"lead.examiner@{DEMO_DOMAIN}", "Demo Lead Examiner"),
    "entity": (f"ciso@{DEMO_DOMAIN}", "Demo CISO"),
}


def generate_dataset(
    db: Session,
    organisation: Organisation,
    *,
    profile: str,
    seed: int,
    end: date,
    days: int = 90,
    prefix: str | None = None,
    name: str | None = None,
    created_by: uuid.UUID | None = None,
) -> Dataset:
    """Generates and stores one synthetic dataset for one organisation. The caller commits."""
    scope_to(db, [organisation.id])
    dataset = Dataset(
        organisation_id=organisation.id,
        name=name or f"Simulated SOC records ({profile} profile)",
        provenance=Provenance.SYNTHETIC,
        source="seed_simulator",
        seed=seed,
        profile=profile,
        period_start=end - timedelta(days=days - 1),
        period_end=end,
        created_by=created_by,
    )
    db.add(dataset)
    db.flush()
    sim = Simulator(organisation.id, dataset.id, prefix=prefix or _prefix(organisation.name),
                    size_band=organisation.size_band or "medium", profile=profile, seed=seed, end=end, days=days)
    out = sim.run()
    sim.strip_private_keys()
    for table, model in TABLES:
        rows = out.rows.get(table, [])
        for start in range(0, len(rows), 5000):
            db.execute(insert(model), rows[start : start + 5000])
    dataset.row_counts = out.counts()
    db.flush()
    return dataset


def _prefix(name: str) -> str:
    letters = "".join(word[0] for word in name.split() if word[:1].isalpha()).upper()
    return (letters or "ORG")[:4]


def _demo_user(db: Session, email: str, full_name: str) -> User:
    user = db.scalar(select(User).where(User.email == email, User.deleted_at.is_(None)))
    if user is None:
        # A long random password nobody knows: demo accounts are entered only through the demo button.
        user = User(email=email, full_name=full_name, password_hash=hash_password(secrets.token_urlsafe(48)), is_demo=True)
        db.add(user)
        db.flush()
    user.is_demo = True  # an older account with this address becomes (or stays) a demo account
    return user


def _demo_org(db: Session, name: str, kind: str, sector: str | None, size_band: str | None) -> Organisation:
    org = db.scalar(select(Organisation).where(Organisation.name == name, Organisation.is_demo.is_(True)))
    if org is None:
        org = Organisation(name=name, kind=kind, sector=sector, size_band=size_band, is_demo=True)
        db.add(org)
        db.flush()
    return org


def _member(db: Session, user: User, org: Organisation, role: str) -> None:
    if db.scalar(select(Membership).where(Membership.user_id == user.id, Membership.organisation_id == org.id)) is None:
        db.add(Membership(user_id=user.id, organisation_id=org.id, role=role))


@dataclass
class DemoSummary:
    organisations: int
    datasets: int
    rows: int
    seconds: float
    end: date


def seed_demo(db: Session, *, seed: int = 2026, days: int = 90, end: date | None = None) -> DemoSummary:
    """Creates (or rebuilds) the demo workspace: one supervisor, six linked entities, two demo accounts.

    Organisations and accounts are kept between runs; their datasets are deleted and generated again.
    """
    started = datetime.now(UTC)
    end = end or datetime.now(UTC).date()
    supervisor = _demo_org(db, DEMO_SUPERVISOR[0], OrgKind.SUPERVISOR, None, None)
    entities = [(_demo_org(db, name, OrgKind.ENTITY, sector, size), prefix, profile)
                for name, prefix, sector, size, profile in DEMO_ENTITIES]

    lead = _demo_user(db, *DEMO_PERSONAS["supervisor"])
    ciso = _demo_user(db, *DEMO_PERSONAS["entity"])
    _member(db, lead, supervisor, Role.LEAD_EXAMINER)
    _member(db, ciso, entities[0][0], Role.ENTITY_ADMIN)
    for org, _prefix_code, _profile in entities:
        exists = db.scalar(select(SupervisionLink).where(SupervisionLink.supervisor_org_id == supervisor.id,
                                                         SupervisionLink.entity_org_id == org.id))
        if exists is None:
            db.add(SupervisionLink(supervisor_org_id=supervisor.id, entity_org_id=org.id))
    db.flush()

    entity_ids = [org.id for org, _p, _q in entities]
    scope_to(db, entity_ids)
    db.execute(delete(Dataset).where(Dataset.organisation_id.in_(entity_ids)))
    total = 0
    for index, (org, prefix, profile) in enumerate(entities):
        dataset = generate_dataset(db, org, profile=profile, seed=seed * 100 + index, end=end, days=days,
                                   prefix=prefix, name="Demo SOC records")
        total += sum(dataset.row_counts.values())
    for org, _prefix_code, _profile in entities:
        scope_to(db, [org.id])
        detect_in_session(db, org.id, "demo")  # findings are ready when the demo opens
    seed_lens(db, entities[0][0].id, ciso.id)  # Log Lens files for the demo CISO's own entity
    scope_to(db, [])
    db.commit()
    return DemoSummary(
        organisations=len(entities) + 1,
        datasets=len(entities),
        rows=total,
        seconds=(datetime.now(UTC) - started).total_seconds(),
        end=end,
    )
