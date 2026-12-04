"""Write and verify the hash-chained audit log."""

import hashlib
import json
import uuid
from datetime import UTC, datetime

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models.accounts import utcnow
from app.models.audit import AuditEvent

GENESIS = "0" * 64


def _digest(prev_hash: str, occurred_at: datetime, action: str, actor, org, ip, detail: dict) -> str:
    body = json.dumps(
        {
            "prev": prev_hash,
            # Always UTC: the database may hand times back in the server's local zone (e.g. IST).
            "at": occurred_at.astimezone(UTC).isoformat(),
            "action": action,
            "actor": str(actor) if actor else None,
            "org": str(org) if org else None,
            "ip": ip,
            "detail": detail,
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(body.encode()).hexdigest()


def record(
    db: Session,
    action: str,
    *,
    actor_user_id: uuid.UUID | None = None,
    organisation_id: uuid.UUID | None = None,
    ip: str | None = None,
    detail: dict | None = None,
) -> AuditEvent:
    """Adds an event in the current transaction. The caller commits."""
    # Serialise writers so two requests cannot both chain onto the same previous row.
    db.execute(text("SELECT pg_advisory_xact_lock(7311)"))
    prev = db.scalar(select(AuditEvent.hash).order_by(AuditEvent.id.desc()).limit(1)) or GENESIS
    occurred_at = utcnow()
    detail = detail or {}
    event = AuditEvent(
        occurred_at=occurred_at,
        action=action,
        actor_user_id=actor_user_id,
        organisation_id=organisation_id,
        ip=ip,
        detail=detail,
        prev_hash=prev,
        hash=_digest(prev, occurred_at, action, actor_user_id, organisation_id, ip, detail),
    )
    db.add(event)
    db.flush()
    return event


def verify_chain(db: Session) -> tuple[bool, int, int | None]:
    """Recomputes every hash. Returns (ok, events checked, id of the first broken event)."""
    prev = GENESIS
    checked = 0
    for event in db.scalars(select(AuditEvent).order_by(AuditEvent.id)):
        expected = _digest(
            prev, event.occurred_at, event.action, event.actor_user_id, event.organisation_id, event.ip, event.detail
        )
        if event.prev_hash != prev or event.hash != expected:
            return False, checked, event.id
        prev = event.hash
        checked += 1
    return True, checked, None
