"""Turns a mapped upload into SOC records. Runs in the background; progress is saved as it goes.

Rules:
- One import = one new dataset, in ONE transaction: either every valid row lands, or nothing does.
- Rows missing a required value, or with a value that cannot be converted, are skipped and listed (row number,
  field, reason). The first 100 problems are kept.
- Copies are imported once: alert and case IDs already in the workspace are skipped, as are repeated log
  source days and repeated case events.
- Analyst names are replaced by pseudonyms (A-3F9C) derived with a keyed hash, so the same person keeps the same
  pseudonym in every upload of that organisation but the name is never stored.
- Email addresses and IP addresses are removed from free-text notes.
- Alerts that name a case not uploaded yet keep the case ID and are linked when the cases arrive.
"""

from __future__ import annotations

import hashlib
import hmac
import uuid
from collections import Counter
from datetime import UTC, date, datetime

from sqlalchemy import func, insert, select, text, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.scoping import scope_to
from app.db.session import SessionLocal
from app.detect.engine import run_detection
from app.ingest import engine, files
from app.ingest.mapping import convert_row
from app.ingest.schema import KIND_LABEL, SCHEMAS, redact
from app.models.soc import (
    Alert,
    Analyst,
    Asset,
    Case,
    CaseEvent,
    CoverageExpectation,
    Dataset,
    LogSource,
    LogSourceDay,
    Submission,
    Upload,
)
from app.services import audit

MAX_PROBLEMS = 100
VALID_SOURCES = {"firewall", "edr", "windows_security", "dns", "proxy", "ids", "cloud_audit", "database_audit",
                 "scada_historian", "email_gateway"}


def pseudonym(organisation_id: uuid.UUID, name: str) -> str:
    key = hashlib.sha256(f"{get_settings().secret_key}|analyst".encode()).digest()
    digest = hmac.new(key, f"{organisation_id}|{name.strip().lower()}".encode(), hashlib.sha256).hexdigest()
    return f"A-{digest[:4].upper()}"


class Importer:
    def __init__(self, db: Session, upload: Upload, user_id: uuid.UUID | None) -> None:
        self.db = db
        self.upload = upload
        self.org = upload.organisation_id
        self.user_id = user_id
        self.kind = upload.export_kind
        self.mapping: dict[str, str] = upload.mapping
        self.columns = list(dict.fromkeys(self.mapping.values()))
        self.problems: list[dict] = []
        self.invalid = 0
        self.stats: Counter = Counter()
        self.months: Counter = Counter()
        self.dates: list[date] = []
        self._assets: dict[str, uuid.UUID] | None = None
        self._analysts: dict[str, uuid.UUID] = {}
        self._sources: dict[str, uuid.UUID] = {}

    # ---------------------------------------------------------------- helpers

    def problem(self, row: int, field: str | None, message: str) -> None:
        if len(self.problems) < MAX_PROBLEMS:
            self.problems.append({"row": row, "field": field, "message": message})

    def base(self) -> dict:
        return {"organisation_id": self.org, "dataset_id": self.dataset.id}

    def note_date(self, value: date | datetime) -> None:
        d = value.date() if isinstance(value, datetime) else value
        self.dates.append(d)
        self.months[d.replace(day=1)] += 1

    def asset_id(self, name: str | None) -> uuid.UUID | None:
        if not name:
            return None
        assets = self._load_assets()
        key = name.strip().lower()
        if key not in assets:
            new_id = uuid.uuid4()
            self.db.execute(insert(Asset), [{**self.base(), "id": new_id, "name": name.strip()[:120], "asset_type": "unknown",
                                             "criticality": 2, "status": "active"}])
            assets[key] = new_id
            self.stats["assets_created"] += 1
        return assets[key]

    def _load_assets(self) -> dict[str, uuid.UUID]:
        if self._assets is None:
            rows = self.db.execute(select(Asset.id, Asset.name).where(Asset.organisation_id == self.org)).all()
            self._assets = {name.lower(): asset_id for asset_id, name in rows}
        return self._assets

    def analyst_id(self, name: str | None) -> uuid.UUID | None:
        if not name:
            return None
        handle = pseudonym(self.org, name)
        if handle not in self._analysts:
            existing = self.db.scalar(select(Analyst.id).where(Analyst.organisation_id == self.org, Analyst.handle == handle).limit(1))
            if existing is None:
                existing = uuid.uuid4()
                self.db.execute(insert(Analyst), [{**self.base(), "id": existing, "handle": handle, "tier": None, "shift": None}])
                self.stats["analysts"] += 1
            self._analysts[handle] = existing
        return self._analysts[handle]

    def text(self, value: str | None) -> str | None:
        cleaned, removed = redact(value)
        self.stats["redacted"] += removed
        return cleaned

    # ---------------------------------------------------------------- run

    def run(self, on_progress) -> dict:
        path = files.stored_path(self.org, self.upload.stored_name)
        self.dataset = Dataset(
            organisation_id=self.org, name=f"Upload: {self.upload.original_name[:80]}", provenance=self.upload.provenance,
            source="upload", period_start=date.today(), period_end=date.today(), created_by=self.user_id,
            profile=None, seed=None,
        )
        self.db.add(self.dataset)
        self.db.flush()
        total = max(1, self.upload.row_count)
        done = 0
        handler = getattr(self, f"_rows_{self.kind}")
        seen: set = set()
        for batch in engine.text_rows(path, self.upload.detected_format, self.columns):
            typed = []
            for offset, raw in enumerate(batch):
                row_no = done + offset + 2  # +1 for the header line, +1 for counting from 1
                values, problems = convert_row(self.kind, self.mapping, self.columns, raw)
                required_bad = [p for p in problems if SCHEMAS[self.kind].get(p[0]).required]
                for field_name, message in problems:
                    self.problem(row_no, field_name, message)
                if required_bad:
                    self.invalid += 1
                    continue
                typed.append((row_no, values))
            handler(typed, seen)
            done += len(batch)
            on_progress(min(95, int(done / total * 95)))
        self._finish()
        return self.result()

    def result(self) -> dict:
        warnings = []
        if self.stats["assets_created"]:
            warnings.append(f"{self.stats['assets_created']} assets were not in your inventory yet. They were added with "
                            "medium criticality; upload the asset inventory to set the real values.")
        if self.stats["unlinked"]:
            warnings.append(f"{self.stats['unlinked']} alerts name a case that is not uploaded yet. They will be linked "
                            "when that case arrives.")
        if self.stats["redacted"]:
            warnings.append(f"{self.stats['redacted']} email or IP addresses were removed from notes.")
        if self.stats["no_case"]:
            warnings.append(f"{self.stats['no_case']} events name a case that is not in this workspace. Upload the cases "
                            "export first, then this file again.")
        return {
            "inserted": self.stats["inserted"],
            "updated": self.stats["updated"],
            "skipped_duplicates": self.stats["duplicates"],
            "skipped_invalid": self.invalid + self.stats["no_case"],
            "linked": self.stats["linked"],
            "assets_created": self.stats["assets_created"],
            "analysts": self.stats["analysts"],
            "redacted": self.stats["redacted"],
            "months": sorted(m.isoformat() for m in self.months),
            "warnings": warnings,
            "problems": self.problems,
        }

    def _finish(self) -> None:
        if self.kind == "asset_inventory":
            # An inventory describes the present, not a month of activity: it counts for the latest month on file.
            latest = self.db.scalar(select(func.max(Submission.period)).where(Submission.organisation_id == self.org))
            month = latest or date.today().replace(day=1)
            self.dates, self.months = [month], Counter({month: self.stats["inserted"] + self.stats["updated"]})
        if self.dates:
            self.dataset.period_start, self.dataset.period_end = min(self.dates), max(self.dates)
        self.dataset.row_counts = {"rows": self.stats["inserted"]}
        for month, count in sorted(self.months.items()):
            self.db.execute(insert(Submission), [{**self.base(), "id": uuid.uuid4(), "period": month,
                                                  "export_kind": self.kind, "status": "received",
                                                  "received_at": datetime.now(UTC), "row_count": count}])

    # ---------------------------------------------------------------- per kind

    def _rows_alerts(self, rows, seen) -> None:
        ids = [v["external_id"] for _, v in rows]
        existing = set(self.db.scalars(select(Alert.external_id).where(Alert.organisation_id == self.org,
                                                                       Alert.external_id.in_(ids))))
        refs = {v["case_ref"] for _, v in rows if v.get("case_ref")}
        cases = dict(self.db.execute(select(Case.external_id, Case.id).where(Case.organisation_id == self.org,
                                                                            Case.external_id.in_(refs))).all()) if refs else {}
        out = []
        for _, v in rows:
            if v["external_id"] in existing or v["external_id"] in seen:
                self.stats["duplicates"] += 1
                continue
            seen.add(v["external_id"])
            case_id = cases.get(v.get("case_ref"))
            if v.get("case_ref") and not case_id:
                self.stats["unlinked"] += 1
            self.note_date(v["detected_at"])
            out.append({**self.base(), "id": uuid.uuid4(), "external_id": v["external_id"], "detected_at": v["detected_at"],
                        "detector": (v.get("detector") or "Unknown")[:60], "rule_name": v["rule_name"],
                        "tactic": (v.get("tactic") or "Unknown")[:40], "technique": v.get("technique"),
                        "severity": v["severity"], "asset_id": self.asset_id(v.get("asset")), "log_source_id": None,
                        "case_id": case_id, "case_ref": v.get("case_ref")})
        if out:
            self.db.execute(insert(Alert), out)
            self.stats["inserted"] += len(out)
            linked = Counter(r["case_id"] for r in out if r["case_id"])
            for case_id, n in linked.items():
                self.db.execute(update(Case).where(Case.id == case_id).values(alert_count=Case.alert_count + n))
            self.stats["linked"] += sum(linked.values())

    def _rows_cases(self, rows, seen) -> None:
        ids = [v["external_id"] for _, v in rows]
        existing = set(self.db.scalars(select(Case.external_id).where(Case.organisation_id == self.org, Case.external_id.in_(ids))))
        out = []
        for row_no, v in rows:
            if v["external_id"] in existing or v["external_id"] in seen:
                self.stats["duplicates"] += 1
                continue
            closed = v.get("closed_at")
            if closed and closed < v["opened_at"]:
                self.problem(row_no, "closed_at", "is before the case was opened")
                self.invalid += 1
                continue
            status = v.get("status") or ("closed" if closed else "open")
            seen.add(v["external_id"])
            self.note_date(v["opened_at"])
            out.append({**self.base(), "id": uuid.uuid4(), "external_id": v["external_id"], "title": v["title"],
                        "severity": v["severity"], "status": status,
                        "disposition": v.get("disposition") if status == "closed" else None,
                        "asset_id": self.asset_id(v.get("asset")), "assigned_analyst_id": self.analyst_id(v.get("analyst")),
                        "opened_at": v["opened_at"], "triaged_at": v.get("triaged_at"), "escalated_at": v.get("escalated_at"),
                        "closed_at": closed if status == "closed" else None, "closure_note": self.text(v.get("closure_note")),
                        "alert_count": 0})
        if out:
            self.db.execute(insert(Case), out)
            self.stats["inserted"] += len(out)
            # Alerts uploaded earlier that named these cases are linked now.
            for row in out:
                linked = self.db.execute(
                    update(Alert).where(Alert.organisation_id == self.org, Alert.case_ref == row["external_id"],
                                        Alert.case_id.is_(None)).values(case_id=row["id"])).rowcount
                if linked:
                    self.db.execute(update(Case).where(Case.id == row["id"]).values(alert_count=linked))
                    self.stats["linked"] += linked

    def _rows_case_events(self, rows, seen) -> None:
        refs = {v["case_ref"] for _, v in rows}
        cases = dict(self.db.execute(select(Case.external_id, Case.id).where(Case.organisation_id == self.org,
                                                                            Case.external_id.in_(refs))).all())
        out = []
        for row_no, v in rows:
            case_id = cases.get(v["case_ref"])
            if case_id is None:
                self.stats["no_case"] += 1
                self.problem(row_no, "case_ref", f"case '{v['case_ref'][:40]}' is not in this workspace")
                continue
            key = (case_id, v["occurred_at"], v["action"])
            if key in seen:
                self.stats["duplicates"] += 1
                continue
            seen.add(key)
            self.note_date(v["occurred_at"])
            out.append({**self.base(), "case_id": case_id, "occurred_at": v["occurred_at"], "action": v["action"],
                        "analyst_id": self.analyst_id(v.get("analyst")), "detail": self.text(v.get("detail"))})
        if out:
            self.db.execute(insert(CaseEvent), out)
            self.stats["inserted"] += len(out)
            touched = list({r["case_id"] for r in out})
            # Cases without these times get them from their workflow log (the first triage, escalation, closure).
            for action, column in (("triage_started", "triaged_at"), ("escalated", "escalated_at"), ("closed", "closed_at")):
                self.db.execute(text(
                    f"""
                    UPDATE cases c SET {column} = e.first
                    FROM (SELECT case_id, min(occurred_at) AS first FROM case_events
                          WHERE organisation_id = :o AND action = :a AND case_id = ANY(:ids) GROUP BY case_id) e
                    WHERE c.id = e.case_id AND c.{column} IS NULL AND e.first >= c.opened_at
                    """), {"o": self.org, "a": action, "ids": touched})
            self.db.execute(text("UPDATE cases SET status = 'closed' WHERE id = ANY(:ids) AND closed_at IS NOT NULL"),
                            {"ids": touched})

    def _rows_asset_inventory(self, rows, seen) -> None:
        self._load_assets()
        for row_no, v in rows:
            key = v["name"].strip().lower()
            if key in seen:
                self.stats["duplicates"] += 1
                continue
            seen.add(key)
            retired = v.get("decommissioned_on")
            status = "decommissioned" if retired or (v.get("status") or "").lower() in ("decommissioned", "retired",
                                                                                       "inactive", "disposed") else "active"
            values = {"asset_type": (v.get("asset_type") or "unknown")[:30], "criticality": v["criticality"],
                      "status": status, "decommissioned_on": retired, "owner_team": v.get("owner_team")}
            if key in self._assets:
                self.db.execute(update(Asset).where(Asset.id == self._assets[key]).values(**values))
                asset_id = self._assets[key]
                self.stats["updated"] += 1
            else:
                asset_id = uuid.uuid4()
                self.db.execute(insert(Asset), [{**self.base(), "id": asset_id, "name": v["name"].strip()[:120], **values}])
                self._assets[key] = asset_id
                self.stats["inserted"] += 1
            for source in (v.get("expected_sources") or "").replace(";", ",").split(","):
                source = source.strip().lower().replace(" ", "_")
                if not source:
                    continue
                if source not in VALID_SOURCES:
                    self.problem(row_no, "expected_sources", f"'{source[:30]}' is not a known log source type")
                    continue
                exists = self.db.scalar(select(func.count()).select_from(CoverageExpectation).where(
                    CoverageExpectation.asset_id == asset_id, CoverageExpectation.source_type == source))
                if not exists:
                    self.db.execute(insert(CoverageExpectation), [{**self.base(), "id": uuid.uuid4(), "asset_id": asset_id,
                                                                    "source_type": source, "expected_frequency": "daily",
                                                                    "required_by": f"Uploaded inventory ({self.upload.original_name[:60]})"}])

    def _rows_log_source_health(self, rows, seen) -> None:
        out = []
        for _, v in rows:
            name = v["source_name"].strip()
            source_id = self._sources.get(name.lower())
            if source_id is None:
                source_id = self.db.scalar(select(LogSource.id).where(LogSource.organisation_id == self.org,
                                                                      func.lower(LogSource.name) == name.lower()).limit(1))
                if source_id is None:
                    source_id = uuid.uuid4()
                    source_type = v.get("source_type") or "other"
                    self.db.execute(insert(LogSource), [{**self.base(), "id": source_id, "asset_id": self.asset_id(v.get("asset")),
                                                         "source_type": source_type, "name": name[:120]}])
                self._sources[name.lower()] = source_id
            key = (source_id, v["day"])
            if key in seen:
                self.stats["duplicates"] += 1
                continue
            seen.add(key)
            self.note_date(v["day"])
            out.append({**self.base(), "log_source_id": source_id, "day": v["day"], "event_count": v["event_count"]})
        if out:
            existing = set(self.db.execute(select(LogSourceDay.log_source_id, LogSourceDay.day).where(
                LogSourceDay.organisation_id == self.org,
                LogSourceDay.log_source_id.in_({r["log_source_id"] for r in out}))).all())
            fresh = [r for r in out if (r["log_source_id"], r["day"]) not in existing]
            self.stats["duplicates"] += len(out) - len(fresh)
            if fresh:
                self.db.execute(insert(LogSourceDay), fresh)
                self.stats["inserted"] += len(fresh)


def run_import(upload_id: uuid.UUID, organisation_id: uuid.UUID, user_id: uuid.UUID | None, ip: str | None) -> None:
    """Background task. Its own sessions: one for the records (one transaction), one for progress updates."""
    progress_db = SessionLocal()
    db = SessionLocal()
    scope_to(progress_db, [organisation_id])
    scope_to(db, [organisation_id])

    def report(percent: int) -> None:
        progress_db.execute(update(Upload).where(Upload.id == upload_id).values(progress=percent, updated_at=datetime.now(UTC)))
        progress_db.commit()

    imported = False
    try:
        upload = db.get(Upload, upload_id)
        if upload is None or upload.status != "importing":
            return
        importer = Importer(db, upload, user_id)
        result = importer.run(report)
        if result["inserted"] == 0 and result["updated"] == 0:
            db.rollback()
            reason = ("Every row was already imported." if result["skipped_duplicates"] and not result["skipped_invalid"]
                      else "No row could be imported. See the problems listed.")
            _fail(progress_db, upload_id, reason, result)
            return
        upload.status = "imported"
        upload.progress = 100
        upload.result = result
        upload.dataset_id = importer.dataset.id
        upload.imported_at = upload.updated_at = datetime.now(UTC)
        audit.record(db, "records.upload_imported", actor_user_id=user_id, organisation_id=organisation_id, ip=ip,
                     detail={"upload_id": str(upload_id), "kind": upload.export_kind, "inserted": result["inserted"],
                             "label": KIND_LABEL.get(upload.export_kind, "")})
        db.commit()
        imported = True
    except Exception as exc:  # noqa: BLE001 - any failure must end as a visible 'failed' state, never a stuck import
        db.rollback()
        message = str(exc) if isinstance(exc, files.Rejected) else "The import stopped because of an unexpected error. Nothing was saved."
        _fail(progress_db, upload_id, message, None)
    finally:
        db.close()
        progress_db.close()
    if imported:
        # New records: check them against the rules (its own session and transaction).
        run_detection(organisation_id, "import", user_id)


def _fail(db: Session, upload_id: uuid.UUID, message: str, result: dict | None) -> None:
    values = {"status": "failed", "error": message, "progress": 0, "updated_at": datetime.now(UTC)}
    if result is not None:
        values["result"] = result
    db.execute(update(Upload).where(Upload.id == upload_id).values(**values))
    db.commit()
