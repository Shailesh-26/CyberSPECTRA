"""Phase 5: detectors, the three missing-evidence outcomes, findings with evidence, the policy register, access rules,
CSV export and the detector scorecard."""

import csv
import io
import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select, update

from app.core.security import hash_password
from app.db.scoping import scope_to
from app.db.session import SessionLocal
from app.detect.engine import detect_in_session, normalise_note, priority
from app.detect.policies import BASELINE_RULES, BASELINE_WORKFLOW, Workflow, weaker_than_baseline
from app.detect.scoring import score
from app.models.accounts import Membership, Organisation, SupervisionLink, User
from app.models.soc import (
    Analyst,
    Asset,
    Case,
    CaseEvent,
    Dataset,
    EscalationPolicy,
    Finding,
    FindingEvidence,
    PolicyChange,
    Submission,
)
from app.seed.loader import generate_dataset
from tests.conftest import login_with_mfa

MONTH = date(2026, 11, 1)
T0 = datetime(2026, 11, 10, 9, 0, tzinfo=UTC)
KINDS = ("alerts", "cases", "case_events", "asset_inventory", "log_source_health")


# ---------------------------------------------------------------- a small hand-built workspace


class Workspace:
    """Writes exactly the records a test needs. No stored rules: the CyberSPECTRA baseline applies."""

    def __init__(self, db, org: Organisation, events_status: str = "received") -> None:
        self.db, self.org = db, org
        scope_to(db, [org.id])
        self.ds = Dataset(organisation_id=org.id, name="Hand-built", provenance="synthetic", source="test",
                          period_start=MONTH, period_end=date(2026, 11, 30))
        db.add(self.ds)
        db.flush()
        for kind in KINDS:
            status = events_status if kind == "case_events" else "received"
            db.add(Submission(organisation_id=org.id, dataset_id=self.ds.id, period=MONTH, export_kind=kind,
                              status=status, received_at=None if status == "missing" else T0, row_count=1))
        self.assets: dict[str, uuid.UUID] = {}
        self.analysts: dict[str, uuid.UUID] = {}

    def base(self) -> dict:
        return {"organisation_id": self.org.id, "dataset_id": self.ds.id}

    def asset(self, name: str, criticality: int) -> uuid.UUID:
        if name not in self.assets:
            a = Asset(**self.base(), name=name, asset_type="database", criticality=criticality)
            self.db.add(a)
            self.db.flush()
            self.assets[name] = a.id
        return self.assets[name]

    def analyst(self, handle: str) -> uuid.UUID:
        if handle not in self.analysts:
            a = Analyst(**self.base(), handle=handle)
            self.db.add(a)
            self.db.flush()
            self.analysts[handle] = a.id
        return self.analysts[handle]

    def case(self, ext: str, severity: int, asset: str | None, criticality: int = 3, *, opened: datetime = T0,
             triage: float | None = None, escalate: float | None = None, close: float | None = None,
             note: str = "Looked at it.", analyst: str = "A-01", disposition: str = "false_positive") -> uuid.UUID:
        """Minutes after opening (triage, close) and after triage (escalate)."""
        triaged = opened + timedelta(minutes=triage) if triage is not None else None
        escalated = (triaged or opened) + timedelta(minutes=escalate) if escalate is not None else None
        closed = opened + timedelta(minutes=close) if close is not None else None
        who = self.analyst(analyst)
        c = Case(**self.base(), external_id=ext, title=f"Test case {ext}", severity=severity,
                 status="closed" if closed else "open", disposition=disposition if closed else None,
                 asset_id=self.asset(asset, criticality) if asset else None, assigned_analyst_id=who,
                 opened_at=opened, triaged_at=triaged, escalated_at=escalated, closed_at=closed,
                 closure_note=note if closed else None, alert_count=0)
        self.db.add(c)
        self.db.flush()
        for at, action in ((opened, "created"), (triaged, "triage_started"), (escalated, "escalated"), (closed, "closed")):
            if at is not None:
                self.db.add(CaseEvent(**self.base(), case_id=c.id, occurred_at=at, action=action, analyst_id=who))
        self.db.flush()
        return c.id

    def run(self):
        scope_to(self.db, [self.org.id])
        return detect_in_session(self.db, self.org.id, "manual")

    def findings(self, status: str = "open") -> dict[str, list[Finding]]:
        out: dict[str, list[Finding]] = {}
        for f in self.db.scalars(select(Finding).where(Finding.organisation_id == self.org.id, Finding.status == status)):
            out.setdefault(f.detector, []).append(f)
        return out


def new_org(db, name="Test Bank") -> Organisation:
    org = Organisation(name=name, kind="entity", sector="banking_finance_insurance", size_band="medium")
    db.add(org)
    db.flush()
    return org


def by_case(findings: dict[str, list[Finding]], detector: str) -> set[str]:
    return {f.title.split(" ")[0] for f in findings.get(detector, [])}


@pytest.fixture
def ws(db_clean):
    with SessionLocal() as db:
        yield Workspace(db, new_org(db))
        db.rollback()


# ---------------------------------------------------------------- each rule at its boundary


def test_each_rule_is_checked_exactly_at_its_limit(ws):
    ws.case("C01", 3, "DB-1", triage=30, escalate=60, close=200)  # exactly at both limits: clear
    ws.case("C02", 3, "DB-1", triage=31, escalate=10, close=200)  # triage one minute over 30
    ws.case("C03", 3, "DB-1", triage=10, escalate=61, close=200)  # escalation one minute over 60
    ws.case("C04", 3, "DB-1", triage=10, close=200)  # escalation required, never happened
    ws.case("C05", 2, "DB-4", 4, triage=50, close=200)  # medium severity: no rule asks for escalation
    ws.case("C06", 4, "WS-1", 1, triage=16, close=100)  # critical on a low asset: 15-minute triage rule only
    ws.case("C07", 2, "WS-2", 2, close=90)  # closed, never triaged
    ws.case("C08", 4, None, triage=5, close=100)  # asset unknown: B-1 cannot be checked, B-2 can
    ws.case("C09", 4, "DB-1", opened=T0 + timedelta(hours=3), triage=None)  # still waiting, past 15 minutes
    ws.case("C10", 3, "DB-1", opened=T0 + timedelta(hours=3, minutes=20), triage=None)  # waiting, within 30 minutes
    # The newest record (3 h 40 min after T0) is "now" for open cases: C09 has waited 40 minutes, C10 only 20.
    ws.case("C11", 1, "WS-1", 1, triage=5, close=190, opened=T0 + timedelta(minutes=30))
    run = ws.run()
    f = ws.findings()
    assert by_case(f, "late_triage") == {"C02", "C06", "C09"}
    assert by_case(f, "late_escalation") == {"C03"}
    assert by_case(f, "missed_escalation") == {"C04"}
    assert by_case(f, "closed_without_triage") == {"C07"}
    assert all(x.state == "potential_gap" for group in f.values() for x in group)
    waiting = next(x for x in f["late_triage"] if x.title.startswith("C09"))
    assert waiting.facts["open"] is True and "still waiting" in waiting.title
    assert run.summary["checked"]["unknown_asset"] == 1
    cells = {row["key"]: row["cells"] for row in run.summary["matrix"]}
    assert cells["escalation:baseline-b1"][MONTH.isoformat()]["unknown"] == 1  # C08 could not be checked
    assert run.summary["rules_source"] == "baseline"


def test_missed_escalation_carries_its_evidence_and_the_expected_step(ws):
    case_id = ws.case("C04", 4, "DB-9", 4, triage=5, close=300, disposition="true_positive")
    ws.run()
    finding = ws.findings()["missed_escalation"][0]
    assert finding.priority == 100 and finding.severity == 4 and finding.criticality == 4
    assert "requires escalation within 1 hour of triage" in finding.summary
    items = list(ws.db.scalars(select(FindingEvidence).where(FindingEvidence.finding_id == finding.id)
                               .order_by(FindingEvidence.position)))
    kinds = [(i.role, i.record_kind) for i in items]
    assert kinds[0] == ("subject", "case") and items[0].record_id == str(case_id)
    assert ("supporting", "case_event") in kinds and ("supporting", "policy") in kinds
    expected = items[-1]
    assert (expected.role, expected.record_kind) == ("expected", "expected")
    assert expected.snapshot["due_at"] == (T0 + timedelta(minutes=65)).isoformat()  # triage + 60 minutes
    assert items[0].snapshot["source"]["dataset"] == "Hand-built"


def test_priority_rises_with_severity_criticality_and_overrun():
    assert priority(4, 4, 4.0)[0] == 100
    assert priority(3, 3, 4.0)[0] < priority(4, 4, 4.0)[0]
    assert priority(3, 3, 1.5)[0] < priority(3, 3, 3.0)[0]
    assert priority(2, 2, 2.0)[0] < 50 <= priority(3, 3, 2.0)[0] < 75 <= priority(4, 4, 2.0)[0]


# ---------------------------------------------------------------- bursts and copied notes


def test_bursts_are_found_with_a_sliding_window_across_bucket_edges(ws):
    edge = datetime(2026, 11, 12, 10, 57, tzinfo=UTC)
    for i in range(8):  # 8 closures from 10:57 to 11:04, across the 11:00 boundary a fixed 10-minute bucket would cut
        ws.case(f"B{i}", 2, "APP-1", 2, opened=edge - timedelta(hours=5), close=300 + i, analyst="A-07",
                note="No malicious activity observed. Closing.")
    for i in range(7):  # 7 closures in 5 minutes: below the standard of 8
        ws.case(f"S{i}", 2, "APP-1", 2, opened=edge - timedelta(days=2), triage=5, close=60 + i * 0.7, analyst="A-08")
    ws.run()
    f = ws.findings()
    assert len(f["bulk_closure"]) == 1
    burst = f["bulk_closure"][0]
    assert burst.facts["count"] == 8 and burst.facts["untriaged"] == 8 and burst.facts["same_note"] == 8
    assert burst.subject_label == "Analyst A-07"
    # The swept cases are reported inside the burst, not again one by one.
    assert "closed_without_triage" not in f
    cases_in_burst = ws.db.scalars(select(FindingEvidence.record_id).where(
        FindingEvidence.finding_id == burst.id, FindingEvidence.record_kind == "case")).all()
    assert len(cases_in_burst) == 8


def test_note_reuse_needs_more_than_the_share_and_ignores_case_and_spacing(ws):
    for i in range(20):  # A-21: 11 of 20 identical (55%) once spacing and case are ignored
        note = "Checked.  no malicious ACTIVITY observed" if i < 6 else "checked. No malicious activity observed."
        ws.case(f"N{i}", 1, "WS-1", 1, triage=5, close=30 + i * 60, analyst="A-21",
                note=note if i < 11 else f"Different note number {i}")
    for i in range(20):  # A-22: exactly 10 of 20 (50%): not more than the standard
        ws.case(f"M{i}", 1, "WS-1", 1, triage=5, close=30 + i * 60, analyst="A-22",
                note="Same text" if i < 10 else f"Other {i}")
    ws.run()
    reuse = ws.findings()["note_reuse"]
    assert [x.subject_label for x in reuse] == ["Analyst A-21"]
    assert reuse[0].facts["count"] == 11 and reuse[0].facts["share"] == 55.0
    assert normalise_note("  Closing. ") == normalise_note("closing")


# ---------------------------------------------------------------- the three missing-evidence outcomes


def test_a_missing_events_export_holds_findings_back_until_it_arrives(db_clean):
    with SessionLocal() as db:
        w = Workspace(db, new_org(db), events_status="missing")
        w.case("C04", 3, "DB-1", triage=10, close=200)
        w.case("C07", 2, "WS-1", 2, close=90)
        w.run()
        f = w.findings()
        held = f["missed_escalation"][0]
        assert held.state == "submission_incomplete" and "held back" in held.summary
        assert f["closed_without_triage"][0].state == "submission_incomplete"
        export = f["export_missing"][0]
        assert export.state == "submission_incomplete" and "Case events export for November 2026" in export.title

        # The export arrives: the same finding becomes a potential gap and the export finding is withdrawn.
        db.execute(update(Submission).where(Submission.organisation_id == w.org.id, Submission.export_kind == "case_events")
                   .values(status="received"))
        run = w.run()
        after = w.findings()
        assert after["missed_escalation"][0].id == held.id and after["missed_escalation"][0].state == "potential_gap"
        assert "export_missing" not in after and run.summary["changes"]["withdrawn"] == 1
        db.rollback()


def test_a_month_with_nothing_to_check_is_no_evidence_expected_not_a_gap(ws):
    ws.case("C11", 1, "WS-1", 1, triage=600, close=900)
    run = ws.run()
    assert ws.findings() == {}
    cells = {row["key"]: row["cells"] for row in run.summary["matrix"]}
    cell = cells["escalation:baseline-b1"].get(MONTH.isoformat())
    assert cell is None  # no qualifying case: nothing checked, nothing found
    assert cells["export:case_events"][MONTH.isoformat()] == {"status": "received"}


def test_running_again_updates_in_place_and_withdraws_what_is_gone(ws):
    ws.case("C04", 3, "DB-1", triage=10, close=200)
    gone = ws.case("C02", 3, "DB-1", triage=45, escalate=5, close=200)
    first = ws.run()
    assert first.summary["changes"]["new"] == 2
    second = ws.run()
    assert second.summary["changes"] == {"new": 0, "updated": 0, "unchanged": 2, "withdrawn": 0}
    ws.db.execute(update(Case).where(Case.id == gone).values(triaged_at=T0 + timedelta(minutes=20)))
    ws.db.query(CaseEvent).filter(CaseEvent.case_id == gone).delete()
    third = ws.run()
    assert third.summary["changes"]["withdrawn"] == 1
    assert by_case(ws.findings("withdrawn"), "late_triage") == {"C02"}


# ---------------------------------------------------------------- rules and the baseline


def test_weaker_than_baseline_sentences():
    assert weaker_than_baseline(list(BASELINE_RULES), BASELINE_WORKFLOW) == []
    loose = [r for r in BASELINE_RULES if r.key == "baseline-b2"]  # the escalation rule removed
    sentences = weaker_than_baseline(loose, Workflow(require_triage_before_close=False, bulk_max_closures=15))
    text = " ".join(sentences)
    assert "Escalation is not required" in text
    assert "triage" in text and "without any triage record" in text and "15 closures" in text


# ---------------------------------------------------------------- the answer key


def test_detectors_meet_the_target_on_simulated_data(db_clean):
    with SessionLocal() as db:
        org = new_org(db, "Scored Bank")
        generate_dataset(db, org, profile="weak", seed=4242, end=date(2026, 11, 30), days=90)
        scope_to(db, [org.id])
        detect_in_session(db, org.id, "evaluation")
        results = {s.detector: s for s in score(db, [org.id])}
        for detector in ("missed_escalation", "late_triage", "note_reuse", "export_missing", "closure_sweep_any"):
            s = results[detector]
            if s.planted:
                assert s.precision is None or s.precision >= 0.95, s
                assert s.recall is None or s.recall >= 0.85, s
        assert results["late_escalation"].flagged == 0  # nothing planted, nothing raised
        db.rollback()


# ---------------------------------------------------------------- the API


def signup(make_api, body, email, org):
    client = make_api()
    r = client.post("/api/v1/auth/signup", {**body, "email": email, "organisation_name": org})
    assert r.status_code == 201, r.text
    return client, r.json()["memberships"][0]["organisation"]["id"]


def with_sample(make_api, body, email="asha@a.example", org_name="Bank A"):
    client, org = signup(make_api, body, email, org_name)
    r = client.post(f"/api/v1/organisations/{org}/datasets/sample", {"profile": "weak", "days": 45})
    assert r.status_code == 201, r.text
    return client, org


def add_member(make_api, org: str, email: str, role: str):
    with SessionLocal() as db:
        user = User(email=email, full_name="Team Member", password_hash=hash_password("Member-Pass-123"))
        db.add(user)
        db.flush()
        db.add(Membership(user_id=user.id, organisation_id=uuid.UUID(org), role=role))
        db.commit()
    client = make_api()
    assert client.post("/api/v1/auth/login", {"email": email, "password": "Member-Pass-123"}).status_code == 200
    return client


def test_sample_data_is_checked_at_once_and_findings_read_back(make_api, signup_body):
    client, org = with_sample(make_api, signup_body)
    summary = client.get(f"/api/v1/organisations/{org}/findings/summary").json()
    assert summary["last_run"]["status"] == "done" and summary["last_run"]["trigger"] == "sample"
    assert summary["open_gaps"] > 0 and summary["can_run"] is True and summary["relation"] == "member"
    page = client.get(f"/api/v1/organisations/{org}/findings?limit=5").json()
    assert page["total"] == summary["open_gaps"] + summary["held_back"]
    priorities = [i["priority"] for i in page["items"]]
    assert priorities == sorted(priorities, reverse=True)
    detail = client.get(f"/api/v1/organisations/{org}/findings/{page['items'][0]['id']}").json()
    assert detail["evidence"] and detail["fingerprint"] and detail["last_run"]["status"] == "done"
    case_id = next(i["case_id"] for i in page["items"] if i["case_id"])
    case = client.get(f"/api/v1/organisations/{org}/cases/{case_id}").json()
    assert case["findings"], "the case drawer lists the findings on that case"
    # filters
    only = client.get(f"/api/v1/organisations/{org}/findings?detector=late_triage&band=high").json()
    assert all(i["detector"] == "late_triage" and i["priority"] >= 75 for i in only["items"])
    assert client.get(f"/api/v1/organisations/{org}/findings?detector=nonsense").status_code == 422
    assert client.get(f"/api/v1/organisations/{org}/findings?q=%25%25").json()["total"] == 0  # % is literal


def test_findings_are_private_to_members_and_linked_supervisors(make_api, signup_body, platform_admin):
    client, org = with_sample(make_api, signup_body)
    fid = client.get(f"/api/v1/organisations/{org}/findings?limit=1").json()["items"][0]["id"]
    other, _ = signup(make_api, signup_body, "ravi@b.example", "Bank B")
    for path in ("/findings", "/findings/summary", f"/findings/{fid}", "/findings/export.csv", "/policies"):
        assert other.get(f"/api/v1/organisations/{org}{path}").status_code == 404, path
    assert other.post(f"/api/v1/organisations/{org}/detection/run").status_code == 404

    admin = make_api()
    login_with_mfa(admin, platform_admin)
    assert admin.get(f"/api/v1/organisations/{org}/findings").status_code == 404  # admins read no SOC records
    assert admin.get("/api/v1/admin/demo/scorecard").status_code == 200
    assert client.get("/api/v1/admin/demo/scorecard").status_code == 404

    # A linked supervisor reads; an unlinked one does not.
    with SessionLocal() as db:
        supervisor = Organisation(name="Regulator", kind="supervisor")
        lonely = Organisation(name="Other Regulator", kind="supervisor")
        db.add_all([supervisor, lonely])
        db.flush()
        db.add(SupervisionLink(supervisor_org_id=supervisor.id, entity_org_id=uuid.UUID(org)))
        db.commit()
        sup_id, lonely_id = str(supervisor.id), str(lonely.id)
    examiner = add_member(make_api, sup_id, "exam@reg.example", "examiner")
    with SessionLocal() as db:  # supervisors must use MFA; mark it on for this test account
        db.execute(update(User).where(User.email == "exam@reg.example").values(mfa_enabled_at=datetime.now(UTC)))
        db.commit()
    assert examiner.get(f"/api/v1/organisations/{org}/findings/{fid}").status_code == 200
    queue = examiner.get(f"/api/v1/organisations/{sup_id}/supervision/findings?limit=3").json()
    assert queue["total"] > 0 and queue["items"][0]["organisation"]["name"] == "Bank A"
    summary = examiner.get(f"/api/v1/organisations/{sup_id}/supervision/summary").json()
    assert summary["entities"][0]["open_gaps"] > 0
    portfolio = examiner.get(f"/api/v1/organisations/{sup_id}/portfolio").json()
    assert portfolio["entities"][0]["findings"]["open_gaps"] == summary["entities"][0]["open_gaps"]
    assert examiner.get(f"/api/v1/organisations/{sup_id}/supervision/findings?entity={uuid.uuid4()}").status_code == 404
    assert examiner.get(f"/api/v1/organisations/{lonely_id}/supervision/findings").status_code == 404
    assert examiner.post(f"/api/v1/organisations/{org}/detection/run").status_code == 202  # an examiner may re-run
    # but never edit the entity's rules
    assert examiner.post(f"/api/v1/organisations/{org}/policies/adopt-baseline").status_code == 404


def test_who_may_run_the_checks(make_api, signup_body):
    client, org = with_sample(make_api, signup_body)
    steward = add_member(make_api, org, "steward@a.example", "data_steward")
    viewer = add_member(make_api, org, "viewer@a.example", "executive_viewer")
    assert viewer.post(f"/api/v1/organisations/{org}/detection/run").status_code == 403
    r = steward.post(f"/api/v1/organisations/{org}/detection/run")
    assert r.status_code == 202, r.text
    assert client.get(f"/api/v1/organisations/{org}/findings/summary").json()["last_run"]["trigger"] == "manual"


def test_csv_export_neutralises_formulas_and_matches_the_list(make_api, signup_body):
    client, org = signup(make_api, signup_body, "asha@a.example", "Bank A")
    with SessionLocal() as db:
        w = Workspace(db, db.get(Organisation, uuid.UUID(org)))
        w.case("=HYPERLINK(\"http://x\")", 3, "DB-1", triage=10, close=200)
        w.run()
        db.commit()
    r = client.get(f"/api/v1/organisations/{org}/findings/export.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"] and r.headers["cache-control"] == "no-store"
    rows = list(csv.reader(io.StringIO(r.text.lstrip("\ufeff"))))
    assert rows[0][0] == "Priority" and len(rows) == 2
    assert rows[1][5].startswith("'=")  # the title cell cannot run as a formula


def test_policy_register_versions_changes_and_tells_supervisors(make_api, signup_body):
    client, org = with_sample(make_api, signup_body)
    policies = client.get(f"/api/v1/organisations/{org}/policies").json()
    assert policies["source"] == "own" and policies["can_edit"] and policies["weaker"] == []
    rule = next(r for r in policies["rules"] if r["requires_escalation"])
    before = client.get(f"/api/v1/organisations/{org}/findings/summary").json()["by_detector"]["missed_escalation"]
    assert before["potential_gap"] > 0

    # Stop checking the escalation rule: its findings are withdrawn and the change is flagged as weaker.
    r = client.post(f"/api/v1/organisations/{org}/policies/{rule['id']}/deactivate", {"version": rule["version"]})
    assert r.status_code == 200 and r.json()["is_active"] is False
    after = client.get(f"/api/v1/organisations/{org}/findings/summary").json()
    assert after["by_detector"]["missed_escalation"]["potential_gap"] == 0 and after["withdrawn"] > 0
    assert any("Escalation is not required" in s for s in after["weaker"])
    history = client.get(f"/api/v1/organisations/{org}/policies").json()["history"]
    assert history[0]["action"] == "deactivated" and history[0]["weaker_than_baseline"] is True

    # An edit based on an old version is refused with the current values.
    stale = client.client.put(f"/api/v1/organisations/{org}/policies/{rule['id']}",
                              json={**{k: rule[k] for k in ("name", "reference", "min_severity", "min_criticality",
                                                            "triage_within_minutes", "requires_escalation",
                                                            "escalate_within_minutes")}, "version": rule["version"]},
                              headers={"X-CSRF-Token": client.client.cookies.get("cs_csrf")})
    assert stale.status_code == 409 and stale.json()["detail"]["current"]["version"] == rule["version"] + 1
    back = client.post(f"/api/v1/organisations/{org}/policies/{rule['id']}/reactivate", {"version": rule["version"] + 1})
    assert back.status_code == 200
    restored = client.get(f"/api/v1/organisations/{org}/findings/summary").json()
    assert restored["by_detector"]["missed_escalation"]["potential_gap"] == before["potential_gap"]  # same findings reopen

    # Workflow standards: loosening is recorded as weaker; a wrong version conflicts.
    wf = {"require_triage_before_close": True, "bulk_max_closures": 20, "bulk_window_minutes": 10,
          "note_reuse_max_share": 50, "note_reuse_min_closures": 20}
    put = client.client.put(f"/api/v1/organisations/{org}/workflow-standards", json={**wf, "version": 0},
                            headers={"X-CSRF-Token": client.client.cookies.get("cs_csrf")})
    assert put.status_code == 200 and put.json()["version"] == 1
    again = client.client.put(f"/api/v1/organisations/{org}/workflow-standards", json={**wf, "version": 0},
                              headers={"X-CSRF-Token": client.client.cookies.get("cs_csrf")})
    assert again.status_code == 409
    with SessionLocal() as db:
        scope_to(db, [uuid.UUID(org)])
        last = db.scalars(select(PolicyChange).where(PolicyChange.organisation_id == uuid.UUID(org))
                          .order_by(PolicyChange.id.desc())).first()
        assert last.subject == "workflow" and last.weaker_than_baseline is True


def test_rules_are_validated_and_only_the_entity_admin_edits(make_api, signup_body):
    client, org = signup(make_api, signup_body, "asha@a.example", "Bank A")
    base = f"/api/v1/organisations/{org}/policies"
    good = {"name": "Crown jewels are triaged within 10 minutes", "min_severity": 2, "min_criticality": 4,
            "triage_within_minutes": 10, "requires_escalation": False}
    assert client.get(base).json()["source"] == "baseline"
    assert client.post(base, good).status_code == 409  # adopt the baseline first
    assert client.post(f"{base}/adopt-baseline").status_code == 201
    assert client.post(f"{base}/adopt-baseline").status_code == 409  # only once
    assert client.post(base, {**good, "requires_escalation": True}).status_code == 422  # needs a limit
    assert client.post(base, {**good, "min_severity": 5}).status_code == 422
    assert client.post(base, {**good, "triage_within_minutes": 0}).status_code == 422
    assert client.post(base, {**good, "organisation_id": str(uuid.uuid4())}).status_code == 422  # no mass assignment
    assert client.post(base, {**good, "name": "  "}).status_code == 422
    created = client.post(base, {**good, "name": "  <b>Crown</b>   jewels within 10 minutes "})
    assert created.status_code == 201 and created.json()["origin"] == "custom"
    assert created.json()["name"] == "<b>Crown</b> jewels within 10 minutes"  # stored as text, spacing cleaned
    steward = add_member(make_api, org, "steward@a.example", "data_steward")
    assert steward.get(base).status_code == 200
    assert steward.post(base, good).status_code == 403
    assert steward.post(f"{base}/{created.json()['id']}/deactivate", {"version": 1}).status_code == 403
    with SessionLocal() as db:
        scope_to(db, [uuid.UUID(org)])
        assert db.scalar(select(EscalationPolicy).where(EscalationPolicy.id == uuid.UUID(created.json()["id"]))).dataset_id is None


def test_upload_import_runs_the_checks(make_api, signup_body):
    from pathlib import Path

    pack = Path(__file__).resolve().parents[2] / "demo" / "datasets" / "1-submissions"
    client, org = signup(make_api, signup_body, "asha@a.example", "Bank A")
    for name in ("asset_register.tsv", "servicenow_incidents.csv", "soar_case_history.json"):
        r = client.client.post(f"/api/v1/organisations/{org}/uploads",
                               files={"file": (name, io.BytesIO((pack / name).read_bytes()))},
                               headers={"X-CSRF-Token": client.client.cookies.get("cs_csrf")})
        upload = r.json()
        done = client.post(f"/api/v1/organisations/{org}/uploads/{upload['id']}/import",
                           {"export_kind": upload["export_kind"], "mapping": upload["mapping"], "provenance": "synthetic"})
        assert done.status_code == 202
    summary = client.get(f"/api/v1/organisations/{org}/findings/summary").json()
    assert summary["last_run"]["trigger"] == "import" and summary["last_run"]["status"] == "done"
    assert summary["by_detector"]["missed_escalation"]["potential_gap"] > 0  # the weak SOC shows through
    # Alerts and log source health were never sent, so those exports are reported missing.
    assert summary["by_detector"]["export_missing"]["submission_incomplete"] >= 2


def test_search_tolerates_a_typo_and_keeps_wildcards_literal(make_api, signup_body):
    client, org = with_sample(make_api, signup_body)
    exact = client.get(f"/api/v1/organisations/{org}/cases?q=Kerberoasting&limit=100").json()
    typo = client.get(f"/api/v1/organisations/{org}/cases?q=Kerberoastng&limit=100").json()
    assert exact["total"] > 0 and typo["total"] == exact["total"]
    assert all("Kerberoasting" in c["title"] for c in typo["items"])
    alerts = client.get(f"/api/v1/organisations/{org}/alerts?q=Credentail dumping").json()
    assert alerts["total"] > 0
    assert client.get(f"/api/v1/organisations/{org}/cases?q=%25%25%25%25").json()["total"] == 0  # % stays literal
    assert client.get(f"/api/v1/organisations/{org}/cases?q=zzzzqqqq").json()["total"] == 0
