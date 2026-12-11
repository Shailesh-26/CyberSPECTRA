"""The standard SOC schema every upload is mapped onto, and how raw values are converted to it.

Each export kind has fields. A field says what it means, whether it is required, how its values are converted, and
which column names usually hold it (synonyms), so a mapping can be suggested for files from different tools.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

KINDS = ("alerts", "cases", "case_events", "asset_inventory", "log_source_health")
KIND_LABEL = {
    "alerts": "Alerts",
    "cases": "Cases",
    "case_events": "Case events (workflow log)",
    "asset_inventory": "Asset inventory",
    "log_source_health": "Log source health (daily event counts)",
}


@dataclass(frozen=True)
class Field:
    name: str
    label: str
    kind: str  # text, datetime, date, int, severity, criticality, disposition, status, action, source_type
    required: bool = False
    synonyms: tuple[str, ...] = ()
    help: str = ""
    max_len: int = 200


@dataclass(frozen=True)
class KindSchema:
    kind: str
    fields: tuple[Field, ...] = field(default_factory=tuple)

    def get(self, name: str) -> Field | None:
        return next((f for f in self.fields if f.name == name), None)


TIME = ("timestamp", "time", "datetime", "date_time", "@timestamp", "event_time", "created", "created_at", "date")

SCHEMAS: dict[str, KindSchema] = {
    "alerts": KindSchema("alerts", (
        Field("external_id", "Alert ID", "text", True, ("alert_id", "alertid", "id", "alert_number", "event_id", "uid", "system_alert_id", "notable_id"), max_len=40),
        Field("detected_at", "Detected at", "datetime", True, ("detected_at", "detected", "detection_time", "alert_time", "first_seen", "time_generated", "_time", *TIME)),
        Field("rule_name", "Rule or title", "text", True, ("rule", "rule_name", "title", "alert_name", "name", "signature", "detection", "description", "search_name", "display_name"), max_len=160),
        Field("severity", "Severity", "severity", True, ("severity", "priority", "level", "risk", "risk_level", "criticality", "sev", "alert_severity", "urgency")),
        Field("detector", "Detecting tool", "text", False, ("detector", "source", "product", "tool", "vendor", "detection_source", "sensor", "provider_name", "product_name"), max_len=60),
        Field("tactic", "ATT&CK tactic", "text", False, ("tactic", "mitre_tactic", "attack_tactic", "category", "kill_chain_phase", "tactics"), max_len=40),
        Field("technique", "ATT&CK technique", "text", False, ("technique", "mitre_technique", "technique_id", "attack_technique", "techniques"), max_len=20),
        Field("asset", "Asset or host", "text", False, ("asset", "host", "hostname", "device", "device_name", "computer", "endpoint", "server", "compromised_entity", "dest"), max_len=120),
        Field("case_ref", "Case ID", "text", False, ("case_id", "case", "incident_id", "incident", "ticket", "ticket_id", "case_number", "incident_number"), max_len=40),
    )),
    "cases": KindSchema("cases", (
        Field("external_id", "Case ID", "text", True, ("case_id", "caseid", "id", "incident_id", "ticket_id", "ticket", "case_number", "number"), max_len=40),
        Field("title", "Title", "text", True, ("title", "summary", "name", "subject", "short_description", "description"), max_len=200),
        Field("severity", "Severity", "severity", True, ("severity", "priority", "level", "risk", "sev", "impact")),
        Field("opened_at", "Opened at", "datetime", True, ("opened_at", "opened", "created", "created_at", "open_time", "start_time", "reported", *TIME)),
        Field("status", "Status", "status", False, ("status", "state", "case_status", "stage")),
        Field("disposition", "Disposition", "disposition", False, ("disposition", "classification", "verdict", "outcome", "resolution", "determination", "close_code", "grade")),
        Field("triaged_at", "Triage started at", "datetime", False, ("triaged_at", "triage_time", "acknowledged", "ack_time", "first_response", "in_progress_at")),
        Field("escalated_at", "Escalated at", "datetime", False, ("escalated_at", "escalation_time", "escalated")),
        Field("closed_at", "Closed at", "datetime", False, ("closed_at", "closed", "resolved_at", "resolved", "close_time", "end_time")),
        Field("analyst", "Analyst", "text", False, ("analyst", "assignee", "assigned_to", "owner", "handler", "assigned"), max_len=120),
        Field("asset", "Asset or host", "text", False, ("asset", "host", "hostname", "device", "computer", "affected_asset", "ci", "cmdb_ci", "configuration_item"), max_len=120),
        Field("closure_note", "Closure note", "text", False, ("closure_note", "resolution_notes", "close_notes", "notes", "comment", "comments", "work_notes"), max_len=4000),
    )),
    "case_events": KindSchema("case_events", (
        Field("case_ref", "Case ID", "text", True, ("case_id", "case", "incident_id", "ticket", "ticket_id", "case_number", "number", "case:concept:name", "sr_number"), max_len=40),
        Field("occurred_at", "When", "datetime", True, ("occurred_at", "event_time", "changed_at", "updated_at", "activity_time", "sys_updated_on", "updated_on", "sys_created_on", "complete_timestamp", "time:timestamp", *TIME)),
        Field("action", "What happened", "action", True, ("action", "activity", "event", "event_type", "change", "operation", "status", "concept:name", "lifecycle:transition")),
        Field("analyst", "By whom", "text", False, ("analyst", "user", "actor", "by", "changed_by", "resource", "org:resource"), max_len=120),
        Field("detail", "Detail", "text", False, ("detail", "details", "comment", "note", "message", "description"), max_len=4000),
    )),
    "asset_inventory": KindSchema("asset_inventory", (
        Field("name", "Asset name", "text", True, ("name", "asset", "asset_name", "hostname", "host", "device", "ci_name"), max_len=120),
        Field("asset_type", "Type", "text", False, ("type", "asset_type", "category", "class", "role"), max_len=30),
        Field("criticality", "Criticality", "criticality", True, ("criticality", "business_criticality", "importance", "tier", "priority", "crown_jewel")),
        Field("status", "Status", "text", False, ("status", "state", "lifecycle", "operational_status"), max_len=20),
        Field("decommissioned_on", "Retired on", "date", False, ("decommissioned_on", "retired_on", "decommission_date", "retired")),
        Field("owner_team", "Owner team", "text", False, ("owner", "owner_team", "team", "department", "support_group"), max_len=60),
        Field("expected_sources", "Expected log sources", "text", False,
              ("expected_sources", "expected_logs", "required_logs", "log_sources", "monitoring", "required_sources"),
              help="Comma-separated, e.g. edr, windows_security. Fills the expected coverage registry.", max_len=300),
    )),
    "log_source_health": KindSchema("log_source_health", (
        Field("source_name", "Log source", "text", True, ("source", "source_name", "log_source", "feed", "collector", "name"), max_len=120),
        Field("day", "Day", "date", True, ("day", "date", "report_date", *TIME)),
        Field("event_count", "Events that day", "int", True, ("event_count", "events", "count", "eps_total", "volume", "records")),
        Field("source_type", "Source type", "source_type", False, ("source_type", "type", "log_type", "category", "product")),
        Field("asset", "Asset or host", "text", False, ("asset", "host", "hostname", "device"), max_len=120),
    )),
}

# ---------------------------------------------------------------- value conversion

_SEVERITY = {
    "informational": 1, "info": 1, "low": 1, "minor": 1, "planning": 1, "p4": 1, "p5": 1, "sev4": 1,
    "medium": 2, "moderate": 2, "med": 2, "p3": 2, "sev3": 2, "warning": 2,
    "high": 3, "major": 3, "important": 3, "p2": 3, "sev2": 3,
    "critical": 4, "crit": 4, "severe": 4, "urgent": 4, "emergency": 4, "p1": 4, "sev1": 4,
}
_CRITICALITY = {"low": 1, "medium": 2, "moderate": 2, "high": 3, "critical": 4, "crown jewel": 4, "crown_jewel": 4,
                "tier 1": 4, "tier1": 4, "tier 2": 3, "tier2": 3, "tier 3": 2, "tier3": 2, "tier 4": 1, "tier4": 1,
                "yes": 4, "true": 4, "no": 2, "false": 2}
_DISPOSITION = {
    "tp": "true_positive", "true positive": "true_positive", "truepositive": "true_positive", "malicious": "true_positive",
    "confirmed": "true_positive", "incident": "true_positive", "true": "true_positive",
    "bp": "benign_positive", "benign positive": "benign_positive", "benignpositive": "benign_positive", "benign": "benign_positive",
    "expected": "benign_positive", "authorised": "benign_positive", "authorized": "benign_positive", "legitimate": "benign_positive",
    "fp": "false_positive", "false positive": "false_positive", "falsepositive": "false_positive", "not malicious": "false_positive",
    "false": "false_positive", "noise": "false_positive",
}
_STATUS = {"closed": "closed", "resolved": "closed", "done": "closed", "completed": "closed", "complete": "closed",
           "cancelled": "closed", "canceled": "closed",
           "open": "open", "new": "open", "active": "open", "in progress": "open", "investigating": "open",
           "pending": "open", "on hold": "open", "assigned": "open", "queued": "open", "reopened": "open"}
_ACTION = {
    "created": "created", "create": "created", "opened": "created", "open": "created", "new": "created", "accepted": "created",
    "assigned": "assigned", "assign": "assigned", "reassigned": "assigned", "assignment": "assigned",
    "triage": "triage_started", "triage started": "triage_started", "triage_started": "triage_started",
    "in progress": "triage_started", "investigating": "triage_started", "acknowledged": "triage_started",
    "investigation started": "triage_started", "investigation": "triage_started", "analysis started": "triage_started",
    "escalated": "escalated", "escalate": "escalated", "escalation": "escalated", "transferred": "escalated",
    "note": "note", "comment": "note", "commented": "note", "update": "note", "updated": "note", "work note": "note",
    "note added": "note", "comment added": "note", "work note added": "note",
    "contained": "contained", "containment": "contained", "mitigated": "contained", "isolated": "contained",
    "closed": "closed", "close": "closed", "resolved": "closed", "completed": "closed", "done": "closed",
    "reopened": "reopened", "reopen": "reopened",
}
_SOURCE_TYPES = {"firewall", "edr", "windows_security", "dns", "proxy", "ids", "cloud_audit", "database_audit",
                 "scada_historian", "email_gateway"}
_SOURCE_ALIASES = {"fw": "firewall", "endpoint": "edr", "windows": "windows_security", "wineventlog": "windows_security",
                   "security log": "windows_security", "web proxy": "proxy", "ips": "ids", "nids": "ids",
                   "cloudtrail": "cloud_audit", "cloud": "cloud_audit", "database": "database_audit", "db": "database_audit",
                   "ot": "scada_historian", "scada": "scada_historian", "historian": "scada_historian",
                   "email": "email_gateway", "mail": "email_gateway"}

_DATE_FORMATS = (
    "%Y-%m-%dT%H:%M:%S.%f%z", "%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M",
    "%Y-%m-%d %H:%M:%S.%f%z", "%Y-%m-%d %H:%M:%S%z", "%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M",
    "%Y/%m/%d %H:%M:%S", "%Y/%m/%d %H:%M", "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%d-%m-%Y %H:%M:%S", "%d-%m-%Y %H:%M",
    "%d %b %Y %H:%M:%S", "%d %b %Y %H:%M", "%b %d %Y %H:%M:%S", "%b %d, %Y %H:%M:%S", "%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y",
    "%Y/%m/%d", "%d %b %Y", "%b %d %Y",
)
_EARLIEST = datetime(2000, 1, 1, tzinfo=UTC)


class Invalid(ValueError):
    """A value that cannot be converted. The message is shown to the user."""


def clean(value: object) -> str | None:
    if value is None:
        return None
    text = str(value).replace("\x00", "").strip()
    return text or None


def to_datetime(raw: str) -> datetime:
    text = raw.strip()
    if re.fullmatch(r"\d{10}(\.\d+)?", text):  # epoch seconds
        dt = datetime.fromtimestamp(float(text), tz=UTC)
    elif re.fullmatch(r"\d{13}", text):  # epoch milliseconds
        dt = datetime.fromtimestamp(int(text) / 1000, tz=UTC)
    else:
        candidate = text.replace("Z", "+00:00") if text.endswith("Z") else text
        dt = None
        try:
            dt = datetime.fromisoformat(candidate)
        except ValueError:
            for fmt in _DATE_FORMATS:
                try:
                    dt = datetime.strptime(candidate, fmt)
                    break
                except ValueError:
                    continue
        if dt is None:
            raise Invalid(f"'{text[:40]}' is not a date and time")
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)  # times without a zone are taken as UTC (shown in the report)
    dt = dt.astimezone(UTC)
    if dt < _EARLIEST:
        raise Invalid(f"'{text[:40]}' is before 2000")
    if dt > datetime.now(UTC) + timedelta(days=1):
        raise Invalid(f"'{text[:40]}' is in the future")
    return dt


def to_severity(raw: str, priority_scale: bool = False) -> int:
    """Severity 1 (low) to 4 (critical). On a priority scale (a column called priority), 1 is the most urgent."""
    key = raw.strip().lower()
    if key in _SEVERITY:
        return _SEVERITY[key]
    # Ticketing tools often write a number and its name together: "1 - Critical", "P2 - High", "3 (Moderate)".
    if m := re.fullmatch(r"(p?\d)\s*[-:(]\s*([a-z ]+?)\)?", key):
        word = m.group(2).strip()
        if word in _SEVERITY:
            return _SEVERITY[word]
        key = m.group(1)
        if key in _SEVERITY:
            return _SEVERITY[key]
    try:
        n = float(key)
    except ValueError as exc:
        raise Invalid(f"'{raw[:30]}' is not a severity") from exc
    if priority_scale and n in (1, 2, 3, 4, 5):
        return {1: 4, 2: 3, 3: 2, 4: 1, 5: 1}[int(n)]
    if n in (1, 2, 3, 4):
        return int(n)
    if n == 5:
        return 4
    if 0 <= n <= 10:  # a 0-10 risk score
        return 4 if n >= 9 else 3 if n >= 7 else 2 if n >= 4 else 1
    if 0 <= n <= 100:  # a 0-100 risk score
        return 4 if n >= 90 else 3 if n >= 70 else 2 if n >= 40 else 1
    raise Invalid(f"'{raw[:30]}' is not a severity")


def to_criticality(raw: str) -> int:
    key = raw.strip().lower()
    if key in _CRITICALITY:
        return _CRITICALITY[key]
    if key in ("1", "2", "3", "4"):
        return int(key)
    raise Invalid(f"'{raw[:30]}' is not a criticality (use low, medium, high, crown jewel or 1 to 4)")


def _lookup(table: dict[str, str], raw: str, what: str) -> str:
    key = re.sub(r"[\s_\-]+", " ", raw.strip().lower())
    if key in table:
        return table[key]
    if key.replace(" ", "") in table:
        return table[key.replace(" ", "")]
    raise Invalid(f"'{raw[:30]}' is not a known {what}")


def is_priority_column(column: str | None) -> bool:
    return bool(column) and "priorit" in column.lower()


def convert(f: Field, raw: object, column: str | None = None):
    """Raw cell -> typed value, or None when empty. Raises Invalid with a readable message."""
    text = clean(raw)
    if text is None:
        return None
    if f.kind == "text":
        return text[: f.max_len]
    if f.kind == "datetime":
        return to_datetime(text)
    if f.kind == "date":
        return to_datetime(text).date()
    if f.kind == "int":
        try:
            n = int(float(text.replace(",", "")))
        except ValueError as exc:
            raise Invalid(f"'{text[:30]}' is not a whole number") from exc
        if n < 0:
            raise Invalid(f"'{text[:30]}' is negative")
        return n
    if f.kind == "severity":
        return to_severity(text, priority_scale=is_priority_column(column))
    if f.kind == "criticality":
        return to_criticality(text)
    if f.kind == "disposition":
        return _lookup(_DISPOSITION, text, "disposition")
    if f.kind == "status":
        return _lookup(_STATUS, text, "status")
    if f.kind == "action":
        return _lookup(_ACTION, text, "workflow action")
    if f.kind == "source_type":
        key = text.strip().lower().replace(" ", "_")
        if key in _SOURCE_TYPES:
            return key
        return _SOURCE_ALIASES.get(text.strip().lower(), "other")
    raise Invalid("unknown field type")


# ---------------------------------------------------------------- privacy on ingest

_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_IPV4 = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")


def redact(text: str | None) -> tuple[str | None, int]:
    """Removes email addresses and IPv4 addresses from free text. Returns the text and how many were removed."""
    if not text:
        return text, 0
    text, emails = _EMAIL.subn("[email]", text)
    text, ips = _IPV4.subn("[ip]", text)
    return text, emails + ips
