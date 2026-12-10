"""Writes the sample exports offered on the upload page (frontend/public/samples/).

They come from the seed simulator (30 days, typical profile) but are written the way different real tools export
data: other column names, other date formats, mixed severity labels, a semicolon-separated file, JSON, JSON lines
and Parquet. A few problems are planted on purpose so the data quality report has something to show: exact copies,
unreadable dates, an empty severity, a value starting with '=', an email and an IP address inside a note.

    python -m app.scripts.make_samples
"""

import csv
import json
import random
import uuid
from datetime import UTC, date, datetime
from pathlib import Path

import duckdb

from app.seed.simulator import Simulator

OUT = Path(__file__).resolve().parents[3] / "frontend" / "public" / "samples"
NAMES = ["Ravi Kumar", "Priya Nair", "Arjun Mehta", "Sneha Reddy", "Karthik Iyer", "Ananya Das", "Vikram Singh", "Meera Pillai"]
SEV_STYLES = {1: ["Low", "low", "informational", "P4"], 2: ["Medium", "moderate", "P3", "2"], 3: ["High", "high", "P2", "3"],
              4: ["Critical", "P1", "4", "critical"]}
DISPOSITION = {"true_positive": "True Positive", "benign_positive": "Benign", "false_positive": "False Positive"}
ACTIONS = {"created": "Opened", "assigned": "Assigned", "triage_started": "In Progress", "escalated": "Escalated",
           "note": "Comment", "contained": "Contained", "closed": "Resolved"}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    rng = random.Random(42)
    sim = Simulator(uuid.UUID(int=7), uuid.UUID(int=8), prefix="SMP", size_band="small", profile="typical", seed=7,
                    end=date(2026, 11, 30), days=30)
    out = sim.run()
    sim.strip_private_keys()
    rows = out.rows
    assets = {a["id"]: a for a in rows["assets"]}
    analysts = {a["id"]: NAMES[i % len(NAMES)] for i, a in enumerate(rows["analysts"])}
    cases = {c["id"]: c for c in rows["cases"]}

    # alerts.csv: comma separated, day-first dates, mixed severity labels, problems planted.
    alerts = []
    for a in rows["alerts"]:
        case = cases.get(a["case_id"])
        alerts.append({"AlertId": a["external_id"], "Timestamp": a["detected_at"].strftime("%d/%m/%Y %H:%M"),
                       "Title": a["rule_name"], "Severity": rng.choice(SEV_STYLES[a["severity"]]), "Product": a["detector"],
                       "MitreTactic": a["tactic"], "Technique": a["technique"],
                       "DeviceName": assets[a["asset_id"]]["name"], "IncidentId": case["external_id"] if case else ""})
    alerts += [dict(alerts[i]) for i in (3, 10, 25)]  # exact copies
    alerts[5]["Timestamp"] = "yesterday evening"
    alerts[40]["Timestamp"] = "31/13/2026 10:00"
    alerts[60]["Severity"] = ""
    alerts[70]["Title"] = "=HYPERLINK(\"http://example.invalid\",\"open\")"
    with (OUT / "alerts.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(alerts[0]))
        writer.writeheader()
        writer.writerows(alerts)

    # cases.json: an IT service desk style export.
    case_rows = []
    for c in rows["cases"]:
        case_rows.append({
            "ticket_id": c["external_id"], "short_description": c["title"], "priority": 5 - c["severity"],
            "severity_label": SEV_STYLES[c["severity"]][0],
            "created": c["opened_at"].strftime("%Y-%m-%dT%H:%M:%SZ"), "state": "Resolved" if c["status"] == "closed" else "In Progress",
            "close_code": DISPOSITION.get(c["disposition"] or "", ""), "assigned_to": analysts.get(c["assigned_analyst_id"], ""),
            "cmdb_ci": assets[c["asset_id"]]["name"] if c["asset_id"] else "",
            "resolved_at": c["closed_at"].strftime("%Y-%m-%dT%H:%M:%SZ") if c["closed_at"] else None,
            "close_notes": c["closure_note"] or "",
        })
    case_rows[2]["close_notes"] += " Reported by soc.lead@example.in from 203.0.113.45."
    (OUT / "cases.json").write_text(json.dumps(case_rows, indent=1), encoding="utf-8")

    # case_events.jsonl: one record per line, epoch-second timestamps.
    with (OUT / "case_events.jsonl").open("w", encoding="utf-8") as f:
        for e in rows["case_events"]:
            f.write(json.dumps({"number": cases[e["case_id"]]["external_id"], "sys_updated_on": int(e["occurred_at"].timestamp()),
                                "activity": ACTIONS.get(e["action"], e["action"]), "user": analysts.get(e["analyst_id"], ""),
                                "comment": e["detail"] or ""}) + "\n")

    # assets.csv: semicolon separated, tiers instead of criticality words, expected log sources.
    expected: dict = {}
    for ce in rows["coverage_expectations"]:
        expected.setdefault(ce["asset_id"], []).append(ce["source_type"])
    tier = {4: "Tier 1", 3: "Tier 2", 2: "Tier 3", 1: "Tier 4"}
    with (OUT / "assets.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f, delimiter=";")
        writer.writerow(["hostname", "role", "business_criticality", "status", "owner", "required_logs", "retired_on"])
        for a in rows["assets"]:
            writer.writerow([a["name"], a["asset_type"], tier[a["criticality"]],
                             "Retired" if a["status"] == "decommissioned" else "In use", a["owner_team"],
                             ", ".join(expected.get(a["id"], [])), a["decommissioned_on"].isoformat() if a["decommissioned_on"] else ""])

    # log_source_health.parquet: written by DuckDB from a temporary CSV.
    sources = {s["id"]: s for s in rows["log_sources"]}
    tmp = OUT / "_health.csv"
    with tmp.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["feed", "date", "events", "log_type", "host"])
        for d in rows["log_source_days"]:
            s = sources[d["log_source_id"]]
            writer.writerow([s["name"], d["day"].isoformat(), d["event_count"], s["source_type"], assets[s["asset_id"]]["name"]])
    con = duckdb.connect()
    con.execute(f"COPY (SELECT * FROM read_csv('{tmp.as_posix()}', header=true)) TO '{(OUT / 'log_source_health.parquet').as_posix()}' (FORMAT parquet)")
    con.close()
    tmp.unlink()

    print(f"Wrote samples to {OUT} at {datetime.now(UTC):%H:%M:%S}:")
    for p in sorted(OUT.iterdir()):
        print(f"  {p.name:<26} {p.stat().st_size / 1024:8.1f} KB")


if __name__ == "__main__":
    main()
