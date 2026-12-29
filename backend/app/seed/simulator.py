"""Seed simulator: realistic, reproducible SOC records for one organisation.

Same seed + same end date + same profile = exactly the same records, so experiments can be repeated.

What it produces for one organisation over `days` days:
  assets (some decommissioned), log sources, the expected monitoring coverage registry, daily event counts per
  log source, pseudonymous analysts on shifts, escalation policies, alerts with MITRE ATT&CK tactics, cases
  grouped from alerts, the full case workflow log, and the monthly submission manifest.

On top of normal behaviour it plants weaknesses, at a rate set by the profile (strong, typical, weak), and
writes each one to an answer key (seed_scenarios) so the detectors of phases 5 and 6 can be scored:
  missed_escalation  qualifying case closed without the escalation its policy requires
  late_triage        triage started long after the policy's limit
  bulk_closure       one analyst closes many cases within minutes, same note, all false positive
  templated_note     one analyst pastes the same closure note into most of their cases
  mis_disposition    a case with strong signs of a real attack closed as a false positive
  silent_log_source  an expected log source stops sending for days
  unmonitored_asset  an expected log source was never connected at all
  missing_export     an export for a month never arrived (findings there are "submission incomplete")
  failed_export      an export arrived but could not be read
And decoys that must NOT be flagged (should_flag = False):
  decommissioned_silence  a retired asset whose log sources rightly stopped
"""

from __future__ import annotations

import math
import random
import uuid
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta

PROFILES = ("strong", "typical", "weak")

# How often each weakness is planted, per profile.
RATES = {
    "strong": dict(missed_escalation=0.02, late_triage=0.02, mis_disposition=0.0, bulk_episodes=0, templated=False,
                   silent_sources=1, unmonitored=0, missing_exports=0, failed_exports=0),
    "typical": dict(missed_escalation=0.08, late_triage=0.07, mis_disposition=0.03, bulk_episodes=1, templated=False,
                    silent_sources=2, unmonitored=1, missing_exports=0, failed_exports=1),
    "weak": dict(missed_escalation=0.24, late_triage=0.18, mis_disposition=0.08, bulk_episodes=3, templated=True,
                 silent_sources=4, unmonitored=2, missing_exports=1, failed_exports=0),
}

SIZE = {  # alerts per day, assets, analysts
    "small": (22, 18, 5),
    "medium": (42, 26, 8),
    "large": (70, 36, 12),
    "very_large": (105, 48, 16),
}

ASSET_TYPES = [  # type, code, weight, criticality weights (low, medium, high, crown jewel), expected sources
    ("domain_controller", "DC", 2, (0, 0, 2, 3), ("windows_security", "edr")),
    ("database", "DB", 3, (0, 1, 3, 3), ("database_audit", "edr")),
    ("application_server", "APP", 5, (1, 3, 3, 1), ("edr", "windows_security")),
    ("web_server", "WEB", 3, (1, 2, 3, 1), ("edr", "proxy")),
    ("firewall", "FW", 2, (0, 0, 3, 2), ("firewall",)),
    ("email_gateway", "MAIL", 1, (0, 1, 3, 0), ("email_gateway",)),
    ("endpoint_group", "EPG", 5, (3, 3, 1, 0), ("edr",)),
    ("cloud_tenant", "CLD", 1, (0, 1, 2, 1), ("cloud_audit",)),
    ("ot_controller", "OT", 2, (0, 0, 2, 2), ("scada_historian", "ids")),
    ("dns_server", "DNS", 1, (0, 1, 3, 0), ("dns",)),
]

SOURCE_VOLUME = {  # typical events per day (median)
    "firewall": 180_000, "edr": 26_000, "windows_security": 54_000, "dns": 120_000, "proxy": 75_000,
    "ids": 9_000, "cloud_audit": 6_500, "database_audit": 14_000, "scada_historian": 3_200, "email_gateway": 11_000,
}

DETECTOR = {
    "firewall": "Perimeter firewall", "edr": "Endpoint detection (EDR)", "windows_security": "SIEM correlation",
    "dns": "DNS analytics", "proxy": "Web proxy", "ids": "Network IDS", "cloud_audit": "Cloud security monitor",
    "database_audit": "Database activity monitor", "scada_historian": "OT anomaly monitor",
    "email_gateway": "Email security gateway",
}

# tactic, weight, technique, rule names, preferred log sources
TACTICS = [
    ("Initial Access", 14, "T1566", ["Phishing link clicked from external sender", "Macro-enabled attachment opened",
                                     "Login from new country after password spray"], ("email_gateway", "proxy", "cloud_audit")),
    ("Execution", 12, "T1059", ["Encoded PowerShell command", "Script interpreter spawned by office application",
                                "Unsigned binary run from temp folder"], ("edr",)),
    ("Persistence", 7, "T1053", ["Scheduled task created on server", "New service installed",
                                 "Registry run key added"], ("edr", "windows_security")),
    ("Privilege Escalation", 6, "T1078", ["Account added to privileged group", "Token manipulation detected"],
     ("windows_security", "edr")),
    ("Defense Evasion", 8, "T1562", ["Security agent stopped", "Event log cleared", "Process injection into lsass"],
     ("edr", "windows_security")),
    ("Credential Access", 9, "T1110", ["Multiple failed logins followed by success", "Credential dumping tool signature",
                                       "Kerberoasting pattern"], ("windows_security", "edr")),
    ("Discovery", 10, "T1046", ["Internal port scan", "Bulk LDAP enumeration", "Network share enumeration"],
     ("ids", "firewall", "windows_security")),
    ("Lateral Movement", 6, "T1021", ["Remote service creation on peer host", "RDP from workstation to server",
                                      "SMB admin share access"], ("windows_security", "ids")),
    ("Command and Control", 8, "T1071", ["Beaconing to newly registered domain", "DNS tunnelling pattern",
                                         "Connection to known C2 address"], ("dns", "proxy", "firewall")),
    ("Exfiltration", 4, "T1048", ["Large transfer to external host", "Upload to personal cloud storage"],
     ("proxy", "firewall", "database_audit")),
    ("Impact", 2, "T1486", ["Mass file rename pattern", "Backup deletion command", "Unauthorised setpoint change"],
     ("edr", "scada_historian")),
    ("Reconnaissance", 14, "T1595", ["External vulnerability scan", "Web directory brute force"],
     ("firewall", "proxy", "ids")),
]

SEVERITY_WEIGHTS = (50, 30, 15, 5)  # low, medium, high, critical
CASE_PROBABILITY = {1: 0.04, 2: 0.18, 3: 0.75, 4: 1.0}
TRUE_POSITIVE = {1: 0.05, 2: 0.12, 3: 0.3, 4: 0.45}
TRIAGE_MEDIAN_MIN = {1: 150, 2: 55, 3: 18, 4: 7}
RESOLVE_MEDIAN_MIN = {1: 90, 2: 160, 3: 300, 4: 520}

NOTES = {
    "true_positive": [
        "Confirmed malicious activity on {asset}. Host isolated, credentials reset, IOC blocked at the perimeter.",
        "Malicious {rule_l} confirmed. Contained by isolating {asset}; forensic image taken before cleanup.",
        "True positive. Attacker activity traced to a phished account; account disabled and sessions revoked.",
        "Confirmed. Payload removed from {asset}, hash added to EDR blocklist, related mailbox purged.",
    ],
    "benign_positive": [
        "Activity confirmed with the {team} team as an approved administrative task. No action needed.",
        "Expected behaviour from the scheduled maintenance window on {asset}. Change ticket verified.",
        "Authorised vulnerability scan by the internal red team. Source matches the approved scanner list.",
        "Legitimate admin script on {asset}; signed by the internal code-signing certificate.",
    ],
    "false_positive": [
        "Rule matched a known-good process on {asset}. Tuning request raised for the detection.",
        "No malicious indicators after reviewing process tree and network connections on {asset}.",
        "Destination reputation clean on re-check; alert caused by stale threat-intel entry.",
        "Signature false positive on a vendor update package. Hash verified with the vendor.",
    ],
}
TEMPLATED_NOTE = "Checked. No malicious activity observed. Closing."
BULK_NOTE = "No malicious activity observed. Closing."
TEAMS = ("infrastructure", "database", "network", "application", "identity", "OT operations", "cloud platform")


@dataclass
class Generated:
    """Rows ready to insert, keyed by table name, plus row counts for the dataset record."""

    rows: dict[str, list[dict]] = field(default_factory=dict)

    def add(self, table: str, row: dict) -> dict:
        self.rows.setdefault(table, []).append(row)
        return row

    def counts(self) -> dict[str, int]:
        return {table: len(rows) for table, rows in self.rows.items()}


class Simulator:
    def __init__(self, organisation_id: uuid.UUID, dataset_id: uuid.UUID, *, prefix: str, size_band: str,
                 profile: str, seed: int, end: date, days: int = 90) -> None:
        if profile not in PROFILES:
            raise ValueError(f"profile must be one of {PROFILES}")
        self.org = organisation_id
        self.ds = dataset_id
        self.prefix = prefix
        self.size = SIZE.get(size_band or "medium", SIZE["medium"])
        self.profile = profile
        self.rates = RATES[profile]
        self.rng = random.Random(seed)
        self.end = end
        self.days = days
        self.start = end - timedelta(days=days - 1)
        self.out = Generated()
        self._case_no = 0
        self._alert_no = 0

    # ---------- helpers ----------
    def uid(self) -> uuid.UUID:
        return uuid.UUID(int=self.rng.getrandbits(128), version=4)

    def base(self) -> dict:
        return {"organisation_id": self.org, "dataset_id": self.ds}

    def lognormal_minutes(self, median: float, spread: float = 0.8) -> float:
        return max(0.5, median * math.exp(self.rng.gauss(0, spread)))

    def scenario(self, kind: str, table: str, target, should_flag: bool = True, **detail) -> None:
        self.out.add("seed_scenarios", {**self.base(), "id": self.uid(), "kind": kind, "target_table": table,
                                        "target_id": str(target), "should_flag": should_flag, "detail": detail})

    # ---------- generation ----------
    def run(self) -> Generated:
        self._assets()
        self._sources_and_coverage()
        self._source_days()
        self._analysts_and_policies()
        self._alerts_and_cases()
        self._plant_bulk_closures()
        self._submissions()
        return self.out

    def _assets(self) -> None:
        r = self.rng
        weights = [t[2] for t in ASSET_TYPES]
        counters: dict[str, int] = {}
        self.assets: list[dict] = []
        n = self.size[1]
        # Every SOC has at least one of the core types.
        chosen = [ASSET_TYPES[0], ASSET_TYPES[1], ASSET_TYPES[4], ASSET_TYPES[6]]
        chosen += r.choices(ASSET_TYPES, weights=weights, k=n - len(chosen))
        for kind, code, _w, crit_w, expected in chosen:
            counters[code] = counters.get(code, 0) + 1
            crit = r.choices((1, 2, 3, 4), weights=crit_w)[0]
            asset = self.out.add("assets", {
                **self.base(), "id": self.uid(), "name": f"{self.prefix}-{code}-{counters[code]:02d}", "asset_type": kind,
                "criticality": crit, "status": "active", "decommissioned_on": None,
                "owner_team": r.choice(TEAMS),
            })
            asset["_expected"] = expected
            self.assets.append(asset)
        # One high-criticality asset retired part-way through: its silence is expected (a decoy).
        candidates = [a for a in self.assets if a["criticality"] >= 3 and a["asset_type"] not in ("firewall", "domain_controller")]
        self.retired = r.choice(candidates) if candidates else None
        if self.retired:
            self.retired["status"] = "decommissioned"
            self.retired["decommissioned_on"] = self.start + timedelta(days=r.randint(self.days // 3, self.days * 2 // 3))

    def _sources_and_coverage(self) -> None:
        r = self.rng
        self.sources: list[dict] = []
        self.sources_by_asset: dict[uuid.UUID, list[dict]] = {}
        expected_pairs = []
        for asset in self.assets:
            for source_type in asset["_expected"]:
                if asset["criticality"] >= 3:
                    expected_pairs.append((asset, source_type))
                    self.out.add("coverage_expectations", {
                        **self.base(), "id": self.uid(), "asset_id": asset["id"], "source_type": source_type,
                        "expected_frequency": "continuous" if source_type in ("firewall", "edr", "windows_security") else "hourly",
                        "required_by": "Monitoring policy MP-4: critical assets must feed the SIEM",
                    })
        # Weakness: some expected sources were never connected.
        never = set()
        pool = [p for p in expected_pairs if p[0] is not self.retired]
        for asset, source_type in r.sample(pool, min(self.rates["unmonitored"], len(pool))):
            never.add((asset["id"], source_type))
            self.scenario("unmonitored_asset", "assets", asset["id"], asset=asset["name"], source_type=source_type)
        for asset in self.assets:
            for source_type in asset["_expected"]:
                if (asset["id"], source_type) in never:
                    continue
                # Low-criticality assets are monitored only some of the time (and nobody expects it).
                if asset["criticality"] < 3 and r.random() < 0.35:
                    continue
                src = self.out.add("log_sources", {
                    **self.base(), "id": self.uid(), "asset_id": asset["id"], "source_type": source_type,
                    "name": f"{asset['name']} / {source_type.replace('_', ' ')}",
                })
                src["_asset"] = asset
                self.sources.append(src)
                self.sources_by_asset.setdefault(asset["id"], []).append(src)

    def _source_days(self) -> None:
        r = self.rng
        self.silent: dict[uuid.UUID, tuple[date, date]] = {}
        expected_sources = [s for s in self.sources
                            if s["_asset"]["criticality"] >= 3 and s["_asset"] is not self.retired]
        for src in r.sample(expected_sources, min(self.rates["silent_sources"], len(expected_sources))):
            length = r.randint(3, max(3, min(16, self.days // 3)))
            # About half of the silences are still going on at the end of the period.
            latest_start = self.days - length - 3
            if r.random() < 0.5 or latest_start < 2:
                start = self.end - timedelta(days=length - 1)
            else:
                start = self.start + timedelta(days=r.randint(2, latest_start))
            end = start + timedelta(days=length - 1)
            self.silent[src["id"]] = (start, end)
            self.scenario("silent_log_source", "log_sources", src["id"], source=src["name"],
                          first_silent_day=start.isoformat(), last_silent_day=end.isoformat(),
                          ongoing=end == self.end)
        retired_sources = []
        for src in self.sources:
            median = SOURCE_VOLUME[src["source_type"]] * (0.4 + 0.15 * src["_asset"]["criticality"])
            silence = self.silent.get(src["id"])
            retired_on = src["_asset"]["decommissioned_on"]
            if retired_on:
                retired_sources.append(src)
            for offset in range(self.days):
                day = self.start + timedelta(days=offset)
                weekend = day.weekday() >= 5
                count = int(median * (0.62 if weekend else 1.0) * math.exp(r.gauss(0, 0.18)))
                if silence and silence[0] <= day <= silence[1]:
                    count = 0
                if retired_on and day >= retired_on:
                    count = 0
                self.out.add("log_source_days", {**self.base(), "log_source_id": src["id"], "day": day, "event_count": count})
        for src in retired_sources:
            self.scenario("decommissioned_silence", "log_sources", src["id"], should_flag=False, source=src["name"],
                          decommissioned_on=src["_asset"]["decommissioned_on"].isoformat())

    def _analysts_and_policies(self) -> None:
        r = self.rng
        n = self.size[2]
        self.analysts: list[dict] = []
        shifts = ("day", "evening", "night")
        for i in range(n):
            tier = 1 if i < math.ceil(n * 0.6) else 2 if i < math.ceil(n * 0.9) else 3
            self.analysts.append(self.out.add("analysts", {
                **self.base(), "id": self.uid(), "handle": f"A-{i + 1:02d}", "tier": tier, "shift": shifts[i % 3],
            }))
        self.policies = [
            self.out.add("escalation_policies", {
                **self.base(), "id": self.uid(),
                "name": "High and critical cases on high-criticality assets go to tier 2",
                "min_severity": 3, "min_criticality": 3, "escalate_within_minutes": 60, "triage_within_minutes": 30,
                "reference": "SOC runbook RB-2, section 4.1", "requires_escalation": True, "origin": "records",
            }),
            self.out.add("escalation_policies", {
                **self.base(), "id": self.uid(), "name": "Critical cases are triaged within 15 minutes",
                "min_severity": 4, "min_criticality": 1, "escalate_within_minutes": None, "triage_within_minutes": 15,
                "reference": "SOC runbook RB-2, section 3.2", "requires_escalation": False, "origin": "records",
            }),
        ]
        # The weak profile has one analyst who pastes the same note into most closures.
        self.templater = r.choice([a for a in self.analysts if a["tier"] == 1]) if self.rates["templated"] else None

    def _shift_analyst(self, when: datetime, tier: int) -> dict:
        hour = when.hour
        shift = "day" if 8 <= hour < 16 else "evening" if 16 <= hour < 24 else "night"
        pool = [a for a in self.analysts if a["shift"] == shift and a["tier"] == tier] or \
               [a for a in self.analysts if a["tier"] == tier] or self.analysts
        return self.rng.choice(pool)

    def _policy_for(self, severity: int, criticality: int) -> dict | None:
        applicable = [p for p in self.policies if severity >= p["min_severity"] and criticality >= p["min_criticality"]]
        return min(applicable, key=lambda p: p["triage_within_minutes"]) if applicable else None

    def _escalation_rule_for(self, severity: int, criticality: int) -> dict | None:
        """The rule that requires escalation for this case, with the shortest escalation limit."""
        applicable = [p for p in self.policies if p["requires_escalation"]
                      and severity >= p["min_severity"] and criticality >= p["min_criticality"]]
        return min(applicable, key=lambda p: p["escalate_within_minutes"]) if applicable else None

    def _event(self, case: dict, when: datetime, action: str, analyst: dict | None, detail: str | None = None) -> None:
        self.out.add("case_events", {**self.base(), "case_id": case["id"], "occurred_at": when, "action": action,
                                     "analyst_id": analyst["id"] if analyst else None, "detail": detail})

    def _alert_time(self, day: date) -> datetime:
        # Busier in office hours, never empty at night.
        hour = self.rng.choices(range(24), weights=[2, 1, 1, 1, 1, 2, 3, 5, 8, 10, 10, 10, 9, 10, 10, 9, 8, 6, 5, 4, 4, 3, 3, 2])[0]
        return datetime.combine(day, time(hour, self.rng.randrange(60), self.rng.randrange(60)), tzinfo=UTC)

    def _alerts_and_cases(self) -> None:
        r = self.rng
        tactic_weights = [t[1] for t in TACTICS]
        sources_by_type: dict[str, list[dict]] = {}
        for src in self.sources:
            sources_by_type.setdefault(src["source_type"], []).append(src)
        active_cases: dict[uuid.UUID, dict] = {}  # asset id -> latest open case (for correlation)
        self.cases: list[dict] = []
        now = datetime.combine(self.end, time(23, 59), tzinfo=UTC)

        for offset in range(self.days):
            day = self.start + timedelta(days=offset)
            rate = self.size[0] * (0.7 if day.weekday() >= 5 else 1.0)
            count = max(0, int(r.gauss(rate, math.sqrt(rate))))
            for detected in sorted(self._alert_time(day) for _ in range(count)):
                tactic, _w, technique, rules, preferred = r.choices(TACTICS, weights=tactic_weights)[0]
                # Pick a log source that was sending that day.
                candidates = [s for t in preferred for s in sources_by_type.get(t, [])]
                candidates = [s for s in candidates if not self._is_silent(s, day)]
                if not candidates:
                    continue
                src = r.choice(candidates)
                asset = src["_asset"]
                severity = r.choices((1, 2, 3, 4), weights=SEVERITY_WEIGHTS)[0]
                if asset["criticality"] == 4 and severity < 4 and r.random() < 0.15:
                    severity += 1
                self._alert_no += 1
                alert = self.out.add("alerts", {
                    **self.base(), "id": self.uid(), "external_id": f"AL-{self._alert_no:06d}", "detected_at": detected,
                    "detector": DETECTOR[src["source_type"]], "rule_name": r.choice(rules), "tactic": tactic,
                    "technique": technique, "severity": severity, "asset_id": asset["id"], "log_source_id": src["id"],
                    "case_id": None,
                })
                # Correlate into a recent open case on the same asset, or open a new case.
                existing = active_cases.get(asset["id"])
                if existing and detected - existing["opened_at"] < timedelta(hours=2) and r.random() < 0.6:
                    alert["case_id"] = existing["id"]
                    existing["alert_count"] += 1
                    existing["severity"] = max(existing["severity"], severity)
                    existing["_tactics"].add(tactic)
                    continue
                if r.random() >= CASE_PROBABILITY[severity]:
                    continue
                self._case_no += 1
                case = {
                    **self.base(), "id": self.uid(), "external_id": f"CS-{self._case_no:05d}",
                    "title": f"{alert['rule_name']} on {asset['name']}", "severity": severity, "status": "open",
                    "disposition": None, "asset_id": asset["id"], "assigned_analyst_id": None,
                    "opened_at": detected + timedelta(minutes=r.uniform(0.5, 8)), "triaged_at": None,
                    "escalated_at": None, "closed_at": None, "closure_note": None, "alert_count": 1,
                    "_asset": asset, "_tactics": {tactic}, "_rule": alert["rule_name"],
                }
                alert["case_id"] = case["id"]
                active_cases[asset["id"]] = case
                self.cases.append(case)

        for case in self.cases:
            self._work_case(case, now)
        for case in self.cases:
            for key in ("_asset", "_tactics", "_rule"):
                case.pop(key, None)
            self.out.add("cases", case)

    def _is_silent(self, src: dict, day: date) -> bool:
        silence = self.silent.get(src["id"])
        retired = src["_asset"]["decommissioned_on"]
        return bool((silence and silence[0] <= day <= silence[1]) or (retired and day >= retired))

    def _work_case(self, case: dict, now: datetime) -> None:
        """The case's life: created, assigned, triaged, maybe escalated, noted, contained, closed."""
        r = self.rng
        asset = case["_asset"]
        sev = case["severity"]
        opened = case["opened_at"]
        analyst = self._shift_analyst(opened, 1)
        case["assigned_analyst_id"] = analyst["id"]
        self._event(case, opened, "created", None, f"Opened from alert rule: {case['_rule']}")
        self._event(case, opened + timedelta(minutes=r.uniform(0.2, 4)), "assigned", analyst)

        policy = self._policy_for(sev, asset["criticality"])
        triage_delay = self.lognormal_minutes(TRIAGE_MEDIAN_MIN[sev], 0.7)
        if policy:
            triage_delay = min(triage_delay, policy["triage_within_minutes"] * r.uniform(0.3, 0.95))
            if r.random() < self.rates["late_triage"]:
                triage_delay = policy["triage_within_minutes"] * r.uniform(3, 9)
                self.scenario("late_triage", "cases", case["id"], case=case["external_id"],
                              limit_minutes=policy["triage_within_minutes"], actual_minutes=round(triage_delay))
        triaged = opened + timedelta(minutes=triage_delay)
        if triaged > now:
            return  # still waiting in the queue
        case["triaged_at"] = triaged
        self._event(case, triaged, "triage_started", analyst)

        rule = self._escalation_rule_for(sev, asset["criticality"])
        must_escalate = rule is not None
        skip_escalation = must_escalate and r.random() < self.rates["missed_escalation"]
        current = triaged
        tier2 = None
        if must_escalate and not skip_escalation:
            current = triaged + timedelta(minutes=r.uniform(4, rule["escalate_within_minutes"] * 0.8))
            tier2 = self._shift_analyst(current, 2)
            case["escalated_at"] = current
            self._event(case, current, "escalated", analyst, f"Escalated to tier 2 ({tier2['handle']}) per {rule['reference']}")
        elif sev == 2 and r.random() < 0.05:
            current = triaged + timedelta(minutes=r.uniform(10, 90))
            tier2 = self._shift_analyst(current, 2)
            case["escalated_at"] = current
            self._event(case, current, "escalated", analyst, f"Escalated to tier 2 ({tier2['handle']}) for a second opinion")

        disposition = ("true_positive" if r.random() < TRUE_POSITIVE[sev]
                       else "benign_positive" if r.random() < 0.38 else "false_positive")
        # Weakness: strong attack signs closed as a false positive.
        attack_signs = sev >= 3 and (asset["criticality"] >= 3) and \
            bool(case["_tactics"] & {"Exfiltration", "Impact", "Lateral Movement", "Credential Access"})
        mis = attack_signs and r.random() < self.rates["mis_disposition"]
        if mis:
            disposition = "false_positive"

        for _ in range(r.choice((0, 1, 1, 2))):
            current += timedelta(minutes=self.lognormal_minutes(25, 0.9))
            self._event(case, current, "note", tier2 or analyst, "Reviewed related alerts and host timeline.")
        # A few cases stall waiting for information from another team.
        if sev <= 3 and r.random() < 0.015:
            self._event(case, current + timedelta(minutes=r.uniform(20, 200)), "note", tier2 or analyst,
                        f"Waiting for the {asset['owner_team']} team to confirm the activity.")
            return
        if disposition == "true_positive":
            current += timedelta(minutes=self.lognormal_minutes(40, 0.8))
            self._event(case, current, "contained", tier2 or analyst, f"Containment applied on {asset['name']}.")

        closed = max(current, triaged) + timedelta(minutes=self.lognormal_minutes(RESOLVE_MEDIAN_MIN[sev], 0.9))
        # Recent cases may still be open.
        if closed > now:
            return
        closer = tier2 or analyst
        if self.templater and closer is self.templater and r.random() < 0.8:
            note = TEMPLATED_NOTE
            self.scenario("templated_note", "cases", case["id"], case=case["external_id"], analyst=closer["handle"])
        else:
            note = r.choice(NOTES[disposition]).format(asset=asset["name"], rule_l=case["_rule"].lower(),
                                                        team=asset["owner_team"])
        if mis:
            self.scenario("mis_disposition", "cases", case["id"], case=case["external_id"],
                          tactics=sorted(case["_tactics"]), asset_criticality=asset["criticality"])
        if skip_escalation:
            self.scenario("missed_escalation", "cases", case["id"], case=case["external_id"], policy=rule["name"])
        case.update(status="closed", disposition=disposition, closed_at=closed, closure_note=note)
        self._event(case, closed, "closed", closer, f"Closed as {disposition.replace('_', ' ')}.")

    def _plant_bulk_closures(self) -> None:
        """Weakness: a backlog left untouched for days, then cleared in minutes, every case 'false positive',
        same note, no triage recorded."""
        r = self.rng
        planted = {s["target_id"] for s in self.out.rows.get("seed_scenarios", []) if s["target_table"] == "cases"}
        if self.days < 20:
            return
        for episode in range(self.rates["bulk_episodes"]):
            when_day = self.start + timedelta(days=r.randint(6, self.days - 3))
            moment = datetime.combine(when_day, time(r.choice((7, 15, 23)), r.randrange(50)), tzinfo=UTC)
            analyst = self._shift_analyst(moment, 1)
            pool = [c for c in self.cases if c["severity"] <= 2 and not c["escalated_at"]
                    and moment - timedelta(days=5) <= c["opened_at"] < moment - timedelta(hours=2)
                    and str(c["id"]) not in planted]
            batch = r.sample(pool, min(len(pool), r.randint(16, 28)))
            ids = {c["id"] for c in batch}
            # Only 'created' and 'assigned' happened before the sweep; everything after is replaced.
            self.out.rows["case_events"] = [
                e for e in self.out.rows["case_events"] if e["case_id"] not in ids or e["action"] in ("created", "assigned")
            ]
            for i, case in enumerate(sorted(batch, key=lambda c: c["opened_at"])):
                closed = moment + timedelta(seconds=i * r.uniform(4, 11))
                planted.add(str(case["id"]))
                case.update(status="closed", disposition="false_positive", triaged_at=None, closed_at=closed,
                            closure_note=BULK_NOTE, assigned_analyst_id=analyst["id"])
                self._event(case, closed, "closed", analyst, "Closed as false positive.")
                self.scenario("bulk_closure", "cases", case["id"], case=case["external_id"], analyst=analyst["handle"],
                              episode=episode + 1, closed_at=closed.isoformat())

    def _submissions(self) -> None:
        r = self.rng
        months = []
        cursor = self.start.replace(day=1)
        while cursor <= self.end:
            months.append(cursor)
            cursor = (cursor + timedelta(days=32)).replace(day=1)

        def in_month(value: datetime | date, month: date) -> bool:
            d = value.date() if isinstance(value, datetime) else value
            return d.year == month.year and d.month == month.month

        rows = self.out.rows
        counts = {
            "alerts": lambda m: sum(1 for a in rows.get("alerts", []) if in_month(a["detected_at"], m)),
            "cases": lambda m: sum(1 for c in self.cases if in_month(c["opened_at"], m)),
            "case_events": lambda m: sum(1 for e in rows.get("case_events", []) if in_month(e["occurred_at"], m)),
            "asset_inventory": lambda m: len(self.assets),
            "log_source_health": lambda m: sum(1 for d in rows.get("log_source_days", []) if in_month(d["day"], m)),
        }
        # Earlier, complete months are the ones that can be missing (the current month may still be arriving).
        complete = months[:-1] or months
        missing = set()
        for _ in range(self.rates["missing_exports"]):
            missing.add((r.choice(complete), "case_events"))
        failed = set()
        for _ in range(self.rates["failed_exports"]):
            failed.add((r.choice(complete), r.choice(("alerts", "log_source_health"))))
        for month in months:
            for kind, counter in counts.items():
                key = (month, kind)
                status = "missing" if key in missing else "failed_parse" if key in failed else "received"
                received = datetime.combine(min(self.end, (month + timedelta(days=32)).replace(day=1) + timedelta(days=4)),
                                            time(10, 30), tzinfo=UTC)
                sub = self.out.add("submissions", {
                    **self.base(), "id": self.uid(), "period": month, "export_kind": kind, "status": status,
                    "received_at": None if status == "missing" else received,
                    "row_count": 0 if status != "received" else counter(month),
                })
                if status != "received":
                    self.scenario("missing_export" if status == "missing" else "failed_export", "submissions", sub["id"],
                                  period=month.isoformat(), export_kind=kind)
        # A missing case-events export means those events never reached CyberSPECTRA.
        for month, kind in missing:
            if kind == "case_events":
                rows["case_events"] = [e for e in rows["case_events"] if not in_month(e["occurred_at"], month)]

    def strip_private_keys(self) -> None:
        for table_rows in self.out.rows.values():
            for row in table_rows:
                for key in [k for k in row if k.startswith("_")]:
                    del row[key]
