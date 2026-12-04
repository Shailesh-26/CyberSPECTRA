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

__all__ = [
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
