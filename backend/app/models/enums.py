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


class Provenance(StrEnum):
    """Where a dataset came from. Always shown next to any number derived from it."""

    REAL_SECURITY = "real_security"  # Microsoft GUIDE, WitFoo Precinct6
    REAL_WORKFLOW = "real_workflow"  # BPI Challenge 2013 / 2014 (IT service management, not SOC data)
    SYNTHETIC = "synthetic"  # seed simulator


class ExportKind(StrEnum):
    """The exports an entity is expected to submit for each reporting period."""

    ALERTS = "alerts"
    CASES = "cases"
    CASE_EVENTS = "case_events"
    ASSET_INVENTORY = "asset_inventory"
    LOG_SOURCE_HEALTH = "log_source_health"


SEVERITY_LABEL = {1: "low", 2: "medium", 3: "high", 4: "critical"}
CRITICALITY_LABEL = {1: "low", 2: "medium", 3: "high", 4: "crown jewel"}
