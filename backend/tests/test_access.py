"""Phase 1.1: access control (IDOR, admin-only areas), audit chain, and concurrent sign-ups."""

import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.db.session import SessionLocal
from tests.conftest import login_with_mfa


def signup(make_api, body, email, org):
    client = make_api()
    r = client.post("/api/v1/auth/signup", {**body, "email": email, "organisation_name": org})
    assert r.status_code == 201, r.text
    return client, r.json()["memberships"][0]["organisation"]["id"]


def test_users_only_see_their_own_organisation(make_api, signup_body):
    asha, asha_org = signup(make_api, signup_body, "asha@a.example", "Bank A")
    ravi, ravi_org = signup(make_api, signup_body, "ravi@b.example", "Bank B")
    assert asha.get(f"/api/v1/organisations/{asha_org}").status_code == 200
    # Changing the ID in the URL does not reveal another organisation.
    assert asha.get(f"/api/v1/organisations/{ravi_org}").status_code == 404
    assert ravi.get(f"/api/v1/organisations/{asha_org}").status_code == 404
    assert asha.get(f"/api/v1/organisations/{uuid.uuid4()}").status_code == 404


def test_bad_ids_are_rejected_cleanly(make_api, signup_body):
    asha, _ = signup(make_api, signup_body, "asha@a.example", "Bank A")
    r = asha.get("/api/v1/organisations/1%20OR%201=1")
    assert r.status_code == 422


def test_admin_area_is_invisible_to_normal_users(make_api, signup_body):
    asha, _ = signup(make_api, signup_body, "asha@a.example", "Bank A")
    assert asha.get("/api/v1/admin/organisations").status_code == 404
    assert asha.get("/api/v1/admin/audit").status_code == 404
    r = asha.post("/api/v1/admin/supervisors", {
        "organisation_name": "Fake Regulator", "lead_full_name": "Mallory", "lead_email": "m@x.example",
        "lead_password": "Mallory-Pass-123"})
    assert r.status_code == 404
    anonymous = make_api()
    assert anonymous.get("/api/v1/admin/organisations").status_code == 401


def test_admin_creates_a_supervisor_whose_lead_can_log_in(make_api, platform_admin):
    admin = make_api()
    login_with_mfa(admin, platform_admin)
    r = admin.post("/api/v1/admin/supervisors", {
        "organisation_name": "National Supervisor", "lead_full_name": "Dr. Meera Iyer",
        "lead_email": "meera@supervisor.example", "lead_password": "Lead-Examiner-77"})
    assert r.status_code == 201, r.text
    assert r.json()["kind"] == "supervisor"

    lead = make_api()
    result = lead.post("/api/v1/auth/login", {"email": "meera@supervisor.example", "password": "Lead-Examiner-77"}).json()
    assert result["status"] == "ok"
    assert result["me"]["memberships"][0]["role"] == "lead_examiner"
    # Supervisors must set up MFA before they can use anything else.
    assert result["me"]["user"]["mfa_setup_required"] is True
    org_id = result["me"]["memberships"][0]["organisation"]["id"]
    assert lead.get(f"/api/v1/organisations/{org_id}").status_code == 403

    page = admin.get("/api/v1/admin/organisations?limit=10").json()
    assert page["total"] == 1 and page["items"][0]["name"] == "National Supervisor"
    assert admin.get("/api/v1/admin/organisations?limit=1000").status_code == 422


def test_audit_chain_verifies_and_cannot_be_edited(make_api, signup_body, platform_admin):
    signup(make_api, signup_body, "asha@a.example", "Bank A")
    admin = make_api()
    login_with_mfa(admin, platform_admin)
    result = admin.get("/api/v1/admin/audit/verify").json()
    assert result["ok"] is True and result["checked"] >= 2
    with SessionLocal() as db, pytest.raises(DBAPIError):
        db.execute(text("UPDATE audit_events SET action = 'tampered'"))
        db.commit()
    with SessionLocal() as db, pytest.raises(DBAPIError):
        db.execute(text("DELETE FROM audit_events"))
        db.commit()


def test_two_signups_with_the_same_email_at_once(make_api, signup_body):
    clients = [make_api(), make_api()]
    for c in clients:
        c.csrf()

    def go(c):
        return c.post("/api/v1/auth/signup", {**signup_body, "email": "race@x.example"}).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        codes = sorted(pool.map(go, clients))
    assert codes == [201, 409]


def test_root_points_to_the_api(api):
    body = api.get("/").json()
    assert body["health"] == "/api/health"
