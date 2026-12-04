"""Fixed lists used across the app. Stored as plain text in the database."""

from enum import StrEnum


class OrgKind(StrEnum):
    SUPERVISOR = "supervisor"  # a regulator workspace, e.g. an NCIIPC-like body
    ENTITY = "entity"  # one organisation, e.g. a bank


class Role(StrEnum):
    # Supervisor workspace roles
    LEAD_EXAMINER = "lead_examiner"
    EXAMINER = "examiner"
    AUDITOR = "auditor"
    # Entity workspace roles
    ENTITY_ADMIN = "entity_admin"
    DATA_STEWARD = "data_steward"
    EXECUTIVE_VIEWER = "executive_viewer"


SUPERVISOR_ROLES = {Role.LEAD_EXAMINER, Role.EXAMINER, Role.AUDITOR}
ENTITY_ROLES = {Role.ENTITY_ADMIN, Role.DATA_STEWARD, Role.EXECUTIVE_VIEWER}


class Sector(StrEnum):
    # The critical sectors NCIIPC works with, plus "other".
    BANKING_FINANCE_INSURANCE = "banking_finance_insurance"
    POWER_ENERGY = "power_energy"
    TELECOM = "telecom"
    TRANSPORT = "transport"
    GOVERNMENT = "government"
    STRATEGIC_PUBLIC = "strategic_public_enterprises"
    OTHER = "other"


class SizeBand(StrEnum):
    SMALL = "small"  # under 250 employees
    MEDIUM = "medium"  # 250 to 999
    LARGE = "large"  # 1,000 to 9,999
    VERY_LARGE = "very_large"  # 10,000 or more
