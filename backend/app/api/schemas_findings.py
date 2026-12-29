"""Shapes for findings, the evidence explorer, the policy register and the detector scorecard."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field, model_validator

from app.api.schemas import OrganisationOut, StrictModel, _name
from app.core.text import clean_text

Detector = Literal["missed_escalation", "late_escalation", "late_triage", "closed_without_triage", "bulk_closure",
                   "note_reuse", "export_missing"]
State = Literal["potential_gap", "submission_incomplete"]
Band = Literal["high", "medium", "low"]


def band_of(priority: int) -> Band:
    return "high" if priority >= 75 else "medium" if priority >= 50 else "low"


class RunOut(BaseModel):
    id: uuid.UUID
    status: Literal["running", "done", "failed"]
    trigger: str
    started_at: datetime
    finished_at: datetime | None
    as_of: datetime | None
    engine_version: str
    error: str | None


class FindingRow(BaseModel):
    id: uuid.UUID
    detector: Detector
    detector_label: str
    state: State
    status: Literal["open", "withdrawn"]
    priority: int
    band: Band
    title: str
    summary: str
    period: date | None
    subject_kind: Literal["case", "analyst", "submission"]
    subject_label: str
    case_id: uuid.UUID | None
    severity: int | None
    criticality: int | None
    first_seen_at: datetime
    last_seen_at: datetime
    withdrawn_at: datetime | None
    organisation: OrganisationOut | None = None  # set in the supervisor's cross-entity queue


class FindingPage(BaseModel):
    items: list[FindingRow]
    total: int
    limit: int
    offset: int


class EvidenceOut(BaseModel):
    position: int
    role: Literal["subject", "supporting", "expected"]
    record_kind: Literal["case", "alert", "case_event", "submission", "policy", "expected"]
    record_id: str | None
    label: str
    snapshot: dict
    still_present: bool | None  # for cases: is the record still in the workspace


class FindingDetail(BaseModel):
    finding: FindingRow
    facts: dict
    evidence: list[EvidenceOut]
    fingerprint: str
    first_run: RunOut | None
    last_run: RunOut | None
    relation: Literal["member", "supervisor"]


class CountPair(BaseModel):
    potential_gap: int = 0
    submission_incomplete: int = 0


class RuleOut(BaseModel):
    id: uuid.UUID | None  # None for baseline rules that are not stored
    key: str
    name: str
    reference: str | None
    min_severity: int
    min_criticality: int
    triage_within_minutes: int
    requires_escalation: bool
    escalate_within_minutes: int | None
    origin: Literal["records", "baseline", "custom"]
    is_active: bool
    version: int
    scope: str
    updated_at: datetime | None
    updated_by: str | None


class WorkflowOut(BaseModel):
    require_triage_before_close: bool
    bulk_max_closures: int
    bulk_window_minutes: int
    note_reuse_max_share: int
    note_reuse_min_closures: int
    version: int
    stored: bool


class FindingsSummary(BaseModel):
    organisation: OrganisationOut
    relation: Literal["member", "supervisor"]
    last_run: RunOut | None
    last_finished: RunOut | None
    by_detector: dict[str, CountPair]
    bands: dict[str, int]  # open potential gaps per band
    open_gaps: int
    held_back: int
    withdrawn: int
    months: list[date]
    matrix: list[dict]
    checked: dict
    rules_source: Literal["own", "baseline"]
    weaker: list[str]
    can_run: bool


class EntityFindings(BaseModel):
    organisation: OrganisationOut
    open_gaps: int
    held_back: int
    high: int
    by_detector: dict[str, int]
    last_run: RunOut | None
    weaker: bool


class SupervisionSummary(BaseModel):
    supervisor: OrganisationOut
    entities: list[EntityFindings]


class RunStarted(BaseModel):
    detail: str
    run_id: uuid.UUID | None


# ---------------------------------------------------------------- policy register

RuleName = Annotated[str, Field(max_length=400), AfterValidator(_name(3, 120))]


def _reference(value: str | None) -> str | None:
    if value is None:
        return None
    value = clean_text(value)
    if len(value) > 160:
        raise ValueError("Use at most 160 characters.")
    return value or None


class RuleIn(StrictModel):
    name: RuleName
    reference: Annotated[str | None, Field(max_length=400), AfterValidator(_reference)] = None
    min_severity: int = Field(ge=1, le=4)
    min_criticality: int = Field(ge=1, le=4)
    triage_within_minutes: int = Field(ge=1, le=1440)
    requires_escalation: bool
    escalate_within_minutes: int | None = Field(default=None, ge=1, le=10080)

    @model_validator(mode="after")
    def escalation_needs_a_limit(self):
        if self.requires_escalation and self.escalate_within_minutes is None:
            raise ValueError("Set how many minutes after triage escalation is due.")
        if not self.requires_escalation:
            self.escalate_within_minutes = None
        return self


class RuleUpdateIn(RuleIn):
    version: int = Field(ge=1)


class VersionIn(StrictModel):
    version: int = Field(ge=1)


class WorkflowIn(StrictModel):
    require_triage_before_close: bool
    bulk_max_closures: int = Field(ge=3, le=100)
    bulk_window_minutes: int = Field(ge=1, le=120)
    note_reuse_max_share: int = Field(ge=10, le=100)
    note_reuse_min_closures: int = Field(ge=5, le=1000)
    version: int = Field(ge=0)


class PolicyChangeOut(BaseModel):
    id: int
    changed_at: datetime
    changed_by: str | None
    subject: Literal["rule", "workflow"]
    action: str
    before: dict | None
    after: dict | None
    weaker_than_baseline: bool


class PoliciesOut(BaseModel):
    organisation: OrganisationOut
    relation: Literal["member", "supervisor"]
    source: Literal["own", "baseline"]
    rules: list[RuleOut]
    baseline: list[RuleOut]
    workflow: WorkflowOut
    baseline_workflow: WorkflowOut
    weaker: list[str]
    history: list[PolicyChangeOut]
    can_edit: bool
    max_rules: int


# ---------------------------------------------------------------- scorecard


class ScoreOut(BaseModel):
    detector: str
    label: str
    planted: int
    flagged: int
    true_positive: int
    held_back: int
    precision: float | None
    recall: float | None
    note: str


class ScorecardOut(BaseModel):
    ready: bool
    organisations: int
    target: float
    scores: list[ScoreOut]
    checked_at: datetime | None
