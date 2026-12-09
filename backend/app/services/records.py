"""Read-only queries over SOC records. Every query filters by organisation_id AND runs under row-level security.

The numbers here are raw indicators computed straight from the records. They are not findings: the detectors
with evidence trails and human review arrive in phases 5 to 7.
"""

import uuid
from datetime import date, timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session

SEVERITY = {1: "low", 2: "medium", 3: "high", 4: "critical"}


def window(db: Session, org_id: uuid.UUID) -> tuple[date, date] | None:
    # An uploaded asset inventory describes the present, not a period of activity, so it does not stretch the window.
    row = db.execute(
        text(
            """
            SELECT min(period_start), max(period_end) FROM datasets d
            WHERE organisation_id = :o AND NOT EXISTS (
              SELECT 1 FROM uploads u WHERE u.dataset_id = d.id AND u.export_kind = 'asset_inventory')
            """
        ),
        {"o": org_id},
    ).one()
    return (row[0], row[1]) if row[0] else None


def indicators(db: Session, org_id: uuid.UUID) -> dict:
    p = {"o": org_id}
    cases = db.execute(
        text(
            """
            SELECT
              count(*) AS cases,
              count(*) FILTER (WHERE c.status = 'open') AS open_cases,
              count(*) FILTER (WHERE c.disposition = 'true_positive') AS true_positive,
              count(*) FILTER (WHERE c.disposition = 'benign_positive') AS benign_positive,
              count(*) FILTER (WHERE c.disposition = 'false_positive') AS false_positive,
              count(*) FILTER (WHERE c.status = 'closed' AND c.severity >= 3 AND a.criticality >= 3) AS qualifying,
              count(*) FILTER (WHERE c.status = 'closed' AND c.severity >= 3 AND a.criticality >= 3
                               AND c.escalated_at IS NULL) AS qualifying_without_escalation,
              count(*) FILTER (WHERE c.triaged_at IS NOT NULL AND (
                    (c.severity >= 4 AND c.triaged_at - c.opened_at > interval '15 minutes')
                 OR (c.severity = 3 AND a.criticality >= 3 AND c.triaged_at - c.opened_at > interval '30 minutes')
              )) AS late_triage,
              count(*) FILTER (WHERE c.status = 'closed' AND c.triaged_at IS NULL) AS closed_without_triage,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM c.triaged_at - c.opened_at) / 60)
                FILTER (WHERE c.triaged_at IS NOT NULL) AS median_triage_minutes,
              percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM c.triaged_at - c.opened_at) / 60)
                FILTER (WHERE c.triaged_at IS NOT NULL) AS p90_triage_minutes
            FROM cases c LEFT JOIN assets a ON a.id = c.asset_id
            WHERE c.organisation_id = :o
            """
        ),
        p,
    ).mappings().one()
    alerts = db.execute(text("SELECT count(*) FROM alerts WHERE organisation_id = :o"), p).scalar_one()
    end = window(db, org_id)
    silent = 0
    if end:
        silent = db.execute(
            text(
                """
                SELECT count(*) FROM (
                  SELECT s.id
                  FROM log_sources s
                  JOIN assets a ON a.id = s.asset_id
                  JOIN coverage_expectations e ON e.asset_id = s.asset_id AND e.source_type = s.source_type
                  JOIN log_source_days d ON d.log_source_id = s.id
                  WHERE s.organisation_id = :o
                    AND d.event_count = 0
                    AND (a.decommissioned_on IS NULL OR d.day < a.decommissioned_on)
                  GROUP BY s.id HAVING count(*) >= 3
                ) silent
                """
            ),
            p,
        ).scalar_one()
    unmonitored = db.execute(
        text(
            """
            SELECT count(*) FROM coverage_expectations e
            JOIN assets a ON a.id = e.asset_id
            WHERE e.organisation_id = :o AND a.status = 'active'
              AND NOT EXISTS (SELECT 1 FROM log_sources s WHERE s.asset_id = e.asset_id AND s.source_type = e.source_type)
            """
        ),
        p,
    ).scalar_one()
    exports = db.execute(
        text(
            """
            SELECT count(*) FILTER (WHERE status = 'missing'), count(*) FILTER (WHERE status = 'failed_parse')
            FROM submissions WHERE organisation_id = :o
            """
        ),
        p,
    ).one()
    bursts = db.execute(
        text(
            """
            SELECT count(*) FROM (
              SELECT assigned_analyst_id, floor(extract(epoch FROM closed_at) / 600) AS bucket
              FROM cases WHERE organisation_id = :o AND closed_at IS NOT NULL
              GROUP BY 1, 2 HAVING count(*) >= 8
            ) b
            """
        ),
        p,
    ).scalar_one()
    # For each analyst with 20+ closures: the share of them that used one identical note. Highest share wins.
    repeated = db.execute(
        text(
            """
            SELECT coalesce(max(share), 0) FROM (
              SELECT assigned_analyst_id, max(n)::float * 100 / sum(n) AS share FROM (
                SELECT assigned_analyst_id, closure_note, count(*) AS n FROM cases
                WHERE organisation_id = :o AND closure_note IS NOT NULL GROUP BY 1, 2
              ) per_note GROUP BY 1 HAVING sum(n) >= 20
            ) per_analyst
            """
        ),
        p,
    ).scalar_one()

    def num(value):
        return None if value is None else round(float(value), 1)

    return {
        "alerts": alerts,
        "cases": cases["cases"],
        "open_cases": cases["open_cases"],
        "dispositions": {
            "true_positive": cases["true_positive"],
            "benign_positive": cases["benign_positive"],
            "false_positive": cases["false_positive"],
        },
        "qualifying": cases["qualifying"],
        "qualifying_without_escalation": cases["qualifying_without_escalation"],
        "late_triage": cases["late_triage"],
        "closed_without_triage": cases["closed_without_triage"],
        "median_triage_minutes": num(cases["median_triage_minutes"]),
        "p90_triage_minutes": num(cases["p90_triage_minutes"]),
        "silent_sources": silent,
        "unmonitored_expected": unmonitored,
        "missing_exports": exports[0],
        "failed_exports": exports[1],
        "closure_bursts": bursts,
        "top_identical_note_share": round(float(repeated), 1),
    }


def daily_alerts(db: Session, org_id: uuid.UUID, days: int | None = None) -> list[dict]:
    span = window(db, org_id)
    if not span:
        return []
    start = span[0] if days is None else max(span[0], span[1] - timedelta(days=days - 1))
    rows = db.execute(
        text(
            """
            SELECT (detected_at AT TIME ZONE 'UTC')::date AS day, severity, count(*) AS n
            FROM alerts WHERE organisation_id = :o AND detected_at >= :start
            GROUP BY 1, 2 ORDER BY 1
            """
        ),
        {"o": org_id, "start": start},
    ).all()
    by_day: dict[date, dict] = {}
    cursor = start
    while cursor <= span[1]:
        by_day[cursor] = {"day": cursor, "low": 0, "medium": 0, "high": 0, "critical": 0}
        cursor += timedelta(days=1)
    for day, severity, n in rows:
        if day in by_day:
            by_day[day][SEVERITY[severity]] = n
    return list(by_day.values())


def tactics(db: Session, org_id: uuid.UUID) -> list[dict]:
    rows = db.execute(
        text("SELECT tactic, count(*) FROM alerts WHERE organisation_id = :o GROUP BY 1 ORDER BY 2 DESC"),
        {"o": org_id},
    ).all()
    return [{"tactic": t, "count": n} for t, n in rows]


def submissions(db: Session, org_id: uuid.UUID) -> list[dict]:
    """The monthly manifest: for every month with any data, each expected export is received, unreadable or missing.

    Several datasets can cover the same month (for example two uploads), so their rows are combined here.
    """
    rows = db.execute(
        text(
            """
            SELECT period, export_kind,
                   CASE WHEN bool_or(status = 'received') THEN 'received'
                        WHEN bool_or(status = 'failed_parse') THEN 'failed_parse' ELSE 'missing' END AS status,
                   sum(row_count) FILTER (WHERE status = 'received') AS row_count,
                   max(received_at) AS received_at
            FROM submissions WHERE organisation_id = :o GROUP BY 1, 2
            """
        ),
        {"o": org_id},
    ).mappings().all()
    found = {(r["period"], r["export_kind"]): dict(r) for r in rows}
    activity = {r["period"] for r in rows if r["export_kind"] != "asset_inventory"}
    inventories = sorted((r["period"], r) for r in rows if r["export_kind"] == "asset_inventory" and r["status"] == "received")
    out = []
    for month in sorted(activity or {r["period"] for r in rows}):
        for kind in ("alerts", "cases", "case_events", "asset_inventory", "log_source_health"):
            row = found.get((month, kind))
            if row is None and kind == "asset_inventory":
                # An inventory stays valid until a newer one arrives, so it also covers later months.
                earlier = [r for period, r in inventories if period <= month] or [r for _, r in inventories]
                if earlier:
                    row = {**earlier[-1], "period": month}
            row = row or {"period": month, "export_kind": kind, "status": "missing", "row_count": 0, "received_at": None}
            row["row_count"] = row["row_count"] or 0
            out.append(row)
    return out


def coverage(db: Session, org_id: uuid.UUID, days: int = 30) -> dict:
    """Expected Monitoring Coverage Registry joined with what each expected source actually sent."""
    span = window(db, org_id)
    if not span:
        return {"days": [], "assets": []}
    start = max(span[0], span[1] - timedelta(days=days - 1))
    expectations = db.execute(
        text(
            """
            SELECT a.id AS asset_id, a.name, a.asset_type, a.criticality, a.status, a.decommissioned_on, a.owner_team,
                   e.source_type, e.expected_frequency, e.required_by, s.id AS log_source_id
            FROM coverage_expectations e
            JOIN assets a ON a.id = e.asset_id
            LEFT JOIN log_sources s ON s.asset_id = e.asset_id AND s.source_type = e.source_type
            WHERE e.organisation_id = :o
            ORDER BY a.criticality DESC, a.name, e.source_type
            """
        ),
        {"o": org_id},
    ).mappings().all()
    counts = db.execute(
        text(
            """
            SELECT d.log_source_id, d.day, d.event_count FROM log_source_days d
            WHERE d.organisation_id = :o AND d.day >= :start ORDER BY d.day
            """
        ),
        {"o": org_id, "start": start},
    ).all()
    series: dict[uuid.UUID, dict[date, int]] = {}
    for source_id, day, n in counts:
        series.setdefault(source_id, {})[day] = n
    days_list = [start + timedelta(days=i) for i in range((span[1] - start).days + 1)]

    assets: dict[uuid.UUID, dict] = {}
    for row in expectations:
        asset = assets.setdefault(row["asset_id"], {
            "id": row["asset_id"], "name": row["name"], "asset_type": row["asset_type"],
            "criticality": row["criticality"], "status": row["status"],
            "decommissioned_on": row["decommissioned_on"], "owner_team": row["owner_team"], "sources": [],
        })
        source_days = series.get(row["log_source_id"], {}) if row["log_source_id"] else {}
        values = [source_days.get(d) for d in days_list]
        retired = row["decommissioned_on"]
        if row["log_source_id"] is None:
            state = "never_connected" if row["status"] == "active" else "retired"
        elif retired and retired <= span[1]:
            state = "retired"
        else:
            zero_days = sum(1 for d, v in zip(days_list, values, strict=True) if v == 0 and not (retired and d >= retired))
            state = "silent" if zero_days >= 3 else "reporting"
        last = next((d for d, v in zip(reversed(days_list), reversed(values), strict=True) if v), None)
        asset["sources"].append({
            "source_type": row["source_type"], "expected_frequency": row["expected_frequency"],
            "required_by": row["required_by"], "log_source_id": row["log_source_id"], "state": state,
            "last_event_day": last, "daily": values,
        })
    return {"days": days_list, "assets": list(assets.values())}
