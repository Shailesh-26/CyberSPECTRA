"""Phase 2: SOC records schema, row-level security, the seed simulator, demo accounts and the records API."""

import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.db.scoping import scope_to
from app.db.session import SessionLocal
from app.models.accounts import Membership, Organisation, User
from app.models.soc import RLS_TABLES, Case, CaseEvent, LogSourceDay, SeedScenario, Submission
from app.seed.loader import DEMO_ENTITIES, generate_dataset, seed_demo
from app.seed.simulator import BULK_NOTE, Simulator

END = date(2026, 11, 30)


def _superuser() -> bool:
    with SessionLocal() as db:
        return bool(db.execute(text("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")).scalar())


@pytest.fixture
def rls_db(db_clean):
    if _superuser():
        pytest.skip("The test database user is a superuser; PostgreSQL superusers always bypass row-level security.")


def _org(db, name: str, kind: str = "entity", size: str = "small") -> Organisation:
    org = Organisation(name=name, kind=kind, sector="banking_finance_insurance", size_band=size)
    db.add(org)
    db.flush()
    return org


def signup(make_api, body, email, org):
    client = make_api()
    r = client.post("/api/v1/auth/signup", {**body, "email": email, "organisation_name": org})
    assert r.status_code == 201, r.text
    return client, r.json()["memberships"][0]["organisation"]["id"]


def demo_client(make_api, persona: str):
    client = make_api()
    r = client.post("/api/v1/auth/demo", {"persona": persona})
    assert r.status_code == 200, r.text
    return client, r.json()["me"]


# ---------------------------------------------------------------- row-level security


def test_rls_is_enabled_and_forced_on_every_soc_table(rls_db):
    with SessionLocal() as db:
        rows = db.execute(
            text("SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = ANY(:t)"),
            {"t": list(RLS_TABLES)},
        ).all()
    assert {r[0] for r in rows} == set(RLS_TABLES)
    assert all(r[1] and r[2] for r in rows)


def test_rls_hides_every_row_without_a_scope_and_other_organisations_with_one(rls_db):
    with SessionLocal() as db:
        a, b = _org(db, "Bank A"), _org(db, "Bank B")
        db.commit()
        generate_dataset(db, a, profile="typical", seed=1, end=END, days=14)
        generate_dataset(db, b, profile="typical", seed=2, end=END, days=14)
        db.commit()
        a_id, b_id = a.id, b.id

    with SessionLocal() as db:
        # No scope at all: nothing, even though the rows exist.
        assert db.execute(text("SELECT count(*) FROM cases")).scalar() == 0
        # Scoped to A: asking for B's rows by ID still returns nothing (a forgotten WHERE cannot leak).
        scope_to(db, [a_id])
        assert db.execute(text("SELECT count(*) FROM cases WHERE organisation_id = :b"), {"b": b_id}).scalar() == 0
        assert db.execute(text("SELECT count(*) FROM cases")).scalar() > 0
        assert db.execute(text("SELECT count(DISTINCT organisation_id) FROM alerts")).scalar() == 1


def test_rls_blocks_writing_rows_for_another_organisation(rls_db):
    with SessionLocal() as db:
        a, b = _org(db, "Bank A"), _org(db, "Bank B")
        db.commit()
        generate_dataset(db, b, profile="typical", seed=3, end=END, days=14)
        db.commit()
        b_id = b.id
        scope_to(db, [a.id])
        with pytest.raises(DBAPIError):
            db.execute(
                text("INSERT INTO datasets (id, organisation_id, name, provenance, source, period_start, period_end, "
                     "row_counts, created_at) VALUES (:id, :o, 'x', 'synthetic', 'test', now(), now(), '{}', now())"),
                {"id": uuid.uuid4(), "o": b_id},
            )
        db.rollback()


def test_scope_does_not_leak_into_the_next_transaction(db_clean):
    with SessionLocal() as db:
        db.execute(text("SELECT set_config('cs.org_ids', :v, true)"), {"v": str(uuid.uuid4())})
        db.commit()
        assert db.execute(text("SELECT coalesce(current_setting('cs.org_ids', true), '')")).scalar() == ""


# ---------------------------------------------------------------- simulator


def _run(seed: int, profile: str = "weak", days: int = 45):
    org, ds = uuid.UUID(int=1), uuid.UUID(int=2)
    sim = Simulator(org, ds, prefix="TST", size_band="medium", profile=profile, seed=seed, end=END, days=days)
    out = sim.run()
    sim.strip_private_keys()
    return out


def test_simulator_is_reproducible():
    one, two, other = _run(42), _run(42), _run(43)
    assert one.counts() == two.counts()
    assert [c["title"] for c in one.rows["cases"]] == [c["title"] for c in two.rows["cases"]]
    assert [c["id"] for c in one.rows["cases"]] == [c["id"] for c in two.rows["cases"]]
    assert [c["title"] for c in one.rows["cases"]] != [c["title"] for c in other.rows["cases"]]


def test_simulator_answer_key_matches_the_records():
    out = _run(7, "weak", 60)
    cases = {str(c["id"]): c for c in out.rows["cases"]}
    events_by_case: dict[str, list[dict]] = {}
    for e in out.rows["case_events"]:
        events_by_case.setdefault(str(e["case_id"]), []).append(e)
    key = out.rows["seed_scenarios"]
    kinds = {s["kind"] for s in key}
    assert {"missed_escalation", "late_triage", "bulk_closure", "templated_note", "silent_log_source",
            "decommissioned_silence"} <= kinds

    for s in key:
        if s["kind"] == "missed_escalation":
            case = cases[s["target_id"]]
            assert case["escalated_at"] is None and case["severity"] >= 3
        if s["kind"] == "bulk_closure":
            case = cases[s["target_id"]]
            assert case["disposition"] == "false_positive" and case["closure_note"] == BULK_NOTE
            assert case["triaged_at"] is None
        if s["kind"] == "decommissioned_silence":
            assert s["should_flag"] is False
        if s["kind"] == "silent_log_source":
            first, last = date.fromisoformat(s["detail"]["first_silent_day"]), date.fromisoformat(s["detail"]["last_silent_day"])
            days = [d for d in out.rows["log_source_days"] if str(d["log_source_id"]) == s["target_id"]]
            assert all(d["event_count"] == 0 for d in days if first <= d["day"] <= last)
            assert any(d["event_count"] > 0 for d in days if not first <= d["day"] <= last)
    # Every case's events are in time order and closed cases end with a 'closed' event (unless the export is missing).
    missing_months = {date.fromisoformat(s["detail"]["period"]) for s in key if s["kind"] == "missing_export"}
    for case_id, case in cases.items():
        if case["status"] == "closed" and case["closed_at"].date().replace(day=1) not in missing_months:
            assert any(e["action"] == "closed" for e in events_by_case.get(case_id, [])), case["external_id"]
        if case["closed_at"]:
            assert case["closed_at"] >= case["opened_at"]


def test_missing_export_months_have_no_case_events():
    out = _run(11, "weak", 75)
    missing = [s for s in out.rows["seed_scenarios"] if s["kind"] == "missing_export"]
    assert missing
    for s in missing:
        month = date.fromisoformat(s["detail"]["period"])
        assert not [e for e in out.rows["case_events"]
                    if e["occurred_at"].year == month.year and e["occurred_at"].month == month.month]


def test_weak_profiles_plant_more_weaknesses_than_strong_ones():
    def rate(profile: str) -> float:
        out = _run(5, profile, 60)
        missed = sum(1 for s in out.rows["seed_scenarios"] if s["kind"] == "missed_escalation")
        return missed / max(1, len(out.rows["cases"]))

    assert rate("weak") > rate("typical") > rate("strong")


# ---------------------------------------------------------------- demo workspace


def test_demo_is_unavailable_until_built(api):
    assert api.get("/api/v1/auth/demo").json() == {"enabled": True, "ready": False}
    assert api.post("/api/v1/auth/demo", {"persona": "entity"}).status_code == 404


def test_demo_login_is_read_only_and_needs_no_mfa(make_api, db_clean):
    with SessionLocal() as db:
        summary = seed_demo(db, seed=9, days=14, end=END)
    assert summary.organisations == len(DEMO_ENTITIES) + 1
    client, me = demo_client(make_api, "supervisor")
    assert me["user"]["is_demo"] is True
    assert me["user"]["mfa_setup_required"] is False
    sup_id = me["memberships"][0]["organisation"]["id"]

    portfolio = client.get(f"/api/v1/organisations/{sup_id}/portfolio")
    assert portfolio.status_code == 200
    entities = portfolio.json()["entities"]
    assert len(entities) == len(DEMO_ENTITIES) and all(e["has_data"] for e in entities)

    # Every change is refused, whatever the route.
    assert client.post("/api/v1/auth/password/change", {"current_password": "x" * 10, "new_password": "y" * 12}).status_code == 403
    assert client.post(f"/api/v1/organisations/{sup_id}/link-codes").status_code == 403
    assert client.post("/api/v1/auth/mfa/setup").status_code == 403
    # Except logging out.
    assert client.post("/api/v1/auth/logout").status_code == 204
    # Demo accounts cannot be entered with a password or reset by email.
    assert make_api().post("/api/v1/auth/login", {"email": "lead.examiner@demo.cyberspectra.local", "password": "anything-at-all"}).status_code == 401

    # Rebuilding the demo keeps accounts but regenerates the records.
    with SessionLocal() as db:
        seed_demo(db, seed=9, days=14, end=END)
    client, _ = demo_client(make_api, "supervisor")
    assert len(client.get(f"/api/v1/organisations/{sup_id}/portfolio").json()["entities"]) == len(DEMO_ENTITIES)


def test_supervisors_read_linked_entities_only_and_entities_never_read_others(make_api, signup_body, db_clean):
    with SessionLocal() as db:
        seed_demo(db, seed=4, days=14, end=END)
    supervisor, me = demo_client(make_api, "supervisor")
    sup_id = me["memberships"][0]["organisation"]["id"]
    entity_ids = [e["organisation"]["id"] for e in supervisor.get(f"/api/v1/organisations/{sup_id}/portfolio").json()["entities"]]

    outsider, outsider_org = signup(make_api, signup_body, "ravi@b.example", "Unlinked Bank")
    with SessionLocal() as db:
        generate_dataset(db, db.get(Organisation, uuid.UUID(outsider_org)), profile="typical", seed=5, end=END, days=14)
        db.commit()

    # Linked: readable. Unlinked: 404 for every records route.
    assert supervisor.get(f"/api/v1/organisations/{entity_ids[0]}/overview").json()["relation"] == "supervisor"
    for route in ("overview", "cases", "alerts", "coverage", "submissions", "datasets"):
        assert supervisor.get(f"/api/v1/organisations/{outsider_org}/{route}").status_code == 404
        assert outsider.get(f"/api/v1/organisations/{entity_ids[0]}/{route}").status_code == 404
    # An entity cannot open a supervisor portfolio, nor its own org as one.
    assert outsider.get(f"/api/v1/organisations/{sup_id}/portfolio").status_code == 404
    assert outsider.get(f"/api/v1/organisations/{outsider_org}/portfolio").status_code == 404
    # A case ID from another organisation is not found under your organisation.
    foreign_case = supervisor.get(f"/api/v1/organisations/{entity_ids[0]}/cases?limit=1").json()["items"][0]["id"]
    assert outsider.get(f"/api/v1/organisations/{outsider_org}/cases/{foreign_case}").status_code == 404


def test_platform_admin_does_not_read_soc_records(make_api, platform_admin):
    from tests.conftest import login_with_mfa

    with SessionLocal() as db:
        seed_demo(db, seed=4, days=14, end=END)
        entity = db.scalar(select(Organisation).where(Organisation.is_demo.is_(True), Organisation.kind == "entity"))
    admin = make_api()
    login_with_mfa(admin, platform_admin)
    assert admin.get(f"/api/v1/organisations/{entity.id}/overview").status_code == 404
    info = admin.get("/api/v1/admin/demo").json()
    assert info["ready"] is True and info["organisations"] == len(DEMO_ENTITIES) + 1
    assert any(s["should_flag"] is False for s in info["scenarios"])


def test_answer_key_and_admin_demo_routes_are_hidden_from_others(make_api, signup_body, db_clean):
    client, _ = signup(make_api, signup_body, "asha@a.example", "Bank A")
    assert client.get("/api/v1/admin/demo").status_code == 404
    assert client.post("/api/v1/admin/demo/reset", {}).status_code == 404


# ---------------------------------------------------------------- an entity's own sample data


def test_entity_admin_fills_and_empties_their_workspace(make_api, signup_body):
    client, org = signup(make_api, signup_body, "asha@a.example", "Bank A")
    empty = client.get(f"/api/v1/organisations/{org}/overview").json()
    assert empty["has_data"] is False and empty["indicators"]["cases"] == 0

    r = client.post(f"/api/v1/organisations/{org}/datasets/sample", {"profile": "typical", "days": 30})
    assert r.status_code == 201, r.text
    dataset = r.json()
    assert dataset["provenance"] == "synthetic" and dataset["profile"] == "typical"
    assert client.post(f"/api/v1/organisations/{org}/datasets/sample", {"profile": "weak"}).status_code == 409

    overview = client.get(f"/api/v1/organisations/{org}/overview").json()
    assert overview["has_data"] and len(overview["daily"]) == 30 and overview["indicators"]["alerts"] > 0
    assert overview["datasets"][0]["provenance"] == "synthetic"

    page = client.get(f"/api/v1/organisations/{org}/cases?limit=5&severity=3&severity=4&sort=severity_desc").json()
    assert len(page["items"]) <= 5 and all(c["severity"] >= 3 for c in page["items"])
    detail = client.get(f"/api/v1/organisations/{org}/cases/{page['items'][0]['id']}").json()
    assert detail["events"][0]["action"] == "created"
    assert client.get(f"/api/v1/organisations/{org}/alerts?limit=2&in_case=true").json()["items"][0]["case_id"]
    coverage = client.get(f"/api/v1/organisations/{org}/coverage").json()
    assert coverage["assets"] and len(coverage["days"]) == 30

    deleted = client.client.delete(f"/api/v1/organisations/{org}/datasets/{dataset['id']}",
                                   headers={"X-CSRF-Token": client.client.cookies.get("cs_csrf")})
    assert deleted.status_code == 204
    assert client.get(f"/api/v1/organisations/{org}/overview").json()["has_data"] is False


def test_only_entity_admin_and_data_steward_create_sample_data(make_api, signup_body):
    client, org = signup(make_api, signup_body, "asha@a.example", "Bank A")
    viewer = make_api()
    with SessionLocal() as db:
        from app.core.security import hash_password

        user = User(email="exec@a.example", full_name="Exec Viewer", password_hash=hash_password("Viewer-Pass-123"))
        db.add(user)
        db.flush()
        db.add(Membership(user_id=user.id, organisation_id=uuid.UUID(org), role="executive_viewer"))
        db.commit()
    assert viewer.post("/api/v1/auth/login", {"email": "exec@a.example", "password": "Viewer-Pass-123"}).status_code == 200
    assert viewer.get(f"/api/v1/organisations/{org}/overview").status_code == 200
    assert viewer.post(f"/api/v1/organisations/{org}/datasets/sample", {}).status_code == 403


def test_records_queries_reject_bad_input_and_treat_search_text_literally(make_api, signup_body):
    client, org = signup(make_api, signup_body, "asha@a.example", "Bank A")
    client.post(f"/api/v1/organisations/{org}/datasets/sample", {"days": 14})
    base = f"/api/v1/organisations/{org}"
    assert client.get(f"{base}/cases?limit=1000").status_code == 422
    assert client.get(f"{base}/cases?offset=-1").status_code == 422
    assert client.get(f"{base}/cases?sort=drop_table").status_code == 422
    assert client.get(f"{base}/cases?q=" + "x" * 81).status_code == 422
    # SQL and LIKE wildcards in search are plain text, not code.
    assert client.get(f"{base}/cases?q=%25").json()["total"] == 0
    assert client.get(f"{base}/cases?q=' OR '1'='1").json()["total"] == 0
    assert client.get(f"{base}/cases/not-a-uuid").status_code == 422
    assert client.get(f"{base}/cases/{uuid.uuid4()}").status_code == 404
    assert client.post(f"{base}/datasets/sample", {"days": 5}).status_code == 422
    assert client.post(f"{base}/datasets/sample", {"profile": "evil"}).status_code == 422
    assert client.post(f"{base}/datasets/sample", {"profile": "weak", "extra": 1}).status_code == 422


def test_case_flags_match_the_overview_indicators(make_api, signup_body):
    client, org = signup(make_api, signup_body, "asha@a.example", "Bank A")
    client.post(f"/api/v1/organisations/{org}/datasets/sample", {"profile": "weak", "days": 45})
    indicators = client.get(f"/api/v1/organisations/{org}/overview").json()["indicators"]
    base = f"/api/v1/organisations/{org}/cases?limit=1&flag="
    assert client.get(base + "missed_escalation").json()["total"] == indicators["qualifying_without_escalation"]
    assert client.get(base + "late_triage").json()["total"] == indicators["late_triage"]
    assert client.get(base + "no_triage").json()["total"] == indicators["closed_without_triage"]
    assert client.get(base + "anything_else").status_code == 422


def test_dataset_deletion_removes_every_record(make_api, signup_body):
    client, org = signup(make_api, signup_body, "asha@a.example", "Bank A")
    ds = client.post(f"/api/v1/organisations/{org}/datasets/sample", {"days": 14}).json()
    client.client.delete(f"/api/v1/organisations/{org}/datasets/{ds['id']}",
                         headers={"X-CSRF-Token": client.client.cookies.get("cs_csrf")})
    with SessionLocal() as db:
        scope_to(db, [uuid.UUID(org)])
        for model in (Case, CaseEvent, LogSourceDay, Submission, SeedScenario):
            assert db.scalar(select(model).limit(1)) is None


def test_overview_window_matches_the_dataset(make_api, signup_body):
    client, org = signup(make_api, signup_body, "asha@a.example", "Bank A")
    client.post(f"/api/v1/organisations/{org}/datasets/sample", {"days": 21})
    o = client.get(f"/api/v1/organisations/{org}/overview").json()
    start, end = date.fromisoformat(o["window_start"]), date.fromisoformat(o["window_end"])
    assert end - start == timedelta(days=20)
    assert o["daily"][0]["day"] == o["window_start"] and o["daily"][-1]["day"] == o["window_end"]
