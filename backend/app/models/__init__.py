"""Importing this package registers every table with SQLAlchemy (needed by Alembic)."""

from app.models.accounts import (
    AuthSession,
    Invitation,
    Membership,
    MfaChallenge,
    Organisation,
    PasswordResetToken,
    RecoveryCode,
    SupervisionLink,
    User,
)
from app.models.audit import AuditEvent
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

__all__ = [
    "Alert",
    "Analyst",
    "Asset",
    "Case",
    "CaseEvent",
    "CoverageExpectation",
    "Dataset",
    "EscalationPolicy",
    "LogSource",
    "LogSourceDay",
    "SeedScenario",
    "Submission",
    "AuditEvent",
    "AuthSession",
    "Invitation",
    "Membership",
    "MfaChallenge",
    "Organisation",
    "PasswordResetToken",
    "RecoveryCode",
    "SupervisionLink",
    "User",
]
