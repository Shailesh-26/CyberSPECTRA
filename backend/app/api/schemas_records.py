"""Response and request shapes for SOC records. Only these fields ever leave the server."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.api.schemas import OrganisationOut, StrictModel

Provenance = Literal["real_security", "real_workflow", "synthetic"]


class DatasetOut(BaseModel):
    id: uuid.UUID
    name: str
    provenance: Provenance
    source: str
    profile: str | None
    seed: int | None
    period_start: date
    period_end: date
    row_counts: dict[str, int]
    created_at: datetime


class DailyAlerts(BaseModel):
    day: date
    low: int
    medium: int
    high: int
    critical: int


class Indicators(BaseModel):
    alerts: int
    cases: int
    open_cases: int
    dispositions: dict[str, int]
    qualifying: int
    qualifying_without_escalation: int
    late_triage: int
    closed_without_triage: int
    median_triage_minutes: float | None
    p90_triage_minutes: float | None
    silent_sources: int
    unmonitored_expected: int
    missing_exports: int
    failed_exports: int
    closure_bursts: int
    top_identical_note_share: float  # percent


class TacticCount(BaseModel):
    tactic: str
    count: int


class SubmissionOut(BaseModel):
    period: date
    export_kind: str
    status: Literal["received", "missing", "failed_parse"]
    row_count: int
    received_at: datetime | None


class OverviewOut(BaseModel):
    organisation: OrganisationOut
    relation: Literal["member", "supervisor"]
    has_data: bool
    datasets: list[DatasetOut]
    window_start: date | None
    window_end: date | None
    indicators: Indicators
    daily: list[DailyAlerts]
    tactics: list[TacticCount]
    submissions: list[SubmissionOut]


class CaseRow(BaseModel):
    id: uuid.UUID
    external_id: str
    title: str
    severity: int
    status: str
    disposition: str | None
    asset_name: str | None
    asset_criticality: int | None
    analyst: str | None
    opened_at: datetime
    triaged_at: datetime | None
    escalated_at: datetime | None
    closed_at: datetime | None
    alert_count: int


class CasePage(BaseModel):
    items: list[CaseRow]
    total: int
    limit: int
    offset: int


class CaseEventOut(BaseModel):
    occurred_at: datetime
    action: str
    analyst: str | None
    detail: str | None


class AlertRow(BaseModel):
    id: uuid.UUID
    external_id: str
    detected_at: datetime
    detector: str
    rule_name: str
    tactic: str
    technique: str | None
    severity: int
    asset_name: str | None
    case_external_id: str | None
    case_id: uuid.UUID | None


class AlertPage(BaseModel):
    items: list[AlertRow]
    total: int
    limit: int
    offset: int


class CaseFinding(BaseModel):
    id: uuid.UUID
    detector_label: str
    title: str
    state: Literal["potential_gap", "submission_incomplete"]
    priority: int


class CaseDetail(BaseModel):
    case: CaseRow
    closure_note: str | None
    asset_type: str | None
    policy: str | None
    events: list[CaseEventOut]
    alerts: list[AlertRow]
    findings: list[CaseFinding] = []


class CoverageSource(BaseModel):
    source_type: str
    expected_frequency: str
    required_by: str | None
    log_source_id: uuid.UUID | None
    state: Literal["reporting", "silent", "never_connected", "retired"]
    last_event_day: date | None
    daily: list[int | None]


class CoverageAsset(BaseModel):
    id: uuid.UUID
    name: str
    asset_type: str
    criticality: int
    status: str
    decommissioned_on: date | None
    owner_team: str | None
    sources: list[CoverageSource]


class CoverageOut(BaseModel):
    days: list[date]
    assets: list[CoverageAsset]


class PortfolioFindings(BaseModel):
    open_gaps: int
    held_back: int
    high: int


class PortfolioEntity(BaseModel):
    organisation: OrganisationOut
    linked_at: datetime
    has_data: bool
    indicators: Indicators | None
    last_30_days: list[int]
    findings: PortfolioFindings | None = None


class PortfolioOut(BaseModel):
    supervisor: OrganisationOut
    entities: list[PortfolioEntity]


class SampleDataIn(StrictModel):
    profile: Literal["strong", "typical", "weak"] = "typical"
    days: int = Field(default=60, ge=14, le=120)
