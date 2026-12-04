"""Phase 1.2: two-factor authentication."""

import base64
import time

from sqlalchemy import select

from app.core import totp
from app.db.session import SessionLocal
from app.models.accounts import User
from tests.conftest import Totp, login_with_mfa


def test_totp_matches_the_rfc_6238_test_vectors():
    secret = base64.b32encode(b"12345678901234567890").decode()
    assert totp.code_at(secret, 59 // 30) == "287082"
    assert totp.code_at(secret, 1111111109 // 30) == "081804"


def test_a_code_cannot_be_used_twice():
    secret = totp.new_secret()
    now = time.time()
    code = totp.code_at(secret, totp.current_step(now))
    step = totp.verify(secret, code, None, now)
    assert step is not None
    assert totp.verify(secret, code, step, now) is None


def setup_mfa(api) -> Totp:
    setup = api.post("/api/v1/auth/mfa/setup")
    assert setup.status_code == 200, setup.text
    body = setup.json()
    assert body["otpauth_uri"].startswith("otpauth://totp/CyberSPECTRA")
    gen = Totp(body["secret"])
    enable = api.post("/api/v1/auth/mfa/enable", {"code": gen.next()})
    assert enable.status_code == 200, enable.text
    codes = enable.json()["recovery_codes"]
    assert len(codes) == 8 and len(set(codes)) == 8
    gen.recovery_codes = codes
    return gen


def test_entity_user_turns_on_mfa_and_then_needs_a_code(api, make_api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    gen = setup_mfa(api)
    with SessionLocal() as db:
        user = db.scalar(select(User))
        # The secret is encrypted at rest.
        assert gen.secret not in (user.mfa_secret_enc or "")

    fresh = make_api()
    first = fresh.post("/api/v1/auth/login", {"email": signup_body["email"], "password": signup_body["password"]})
    assert first.json() == {"status": "mfa_required", "me": None}
    # No session yet: the password alone is not enough.
    assert fresh.get("/api/v1/auth/me").status_code == 401
    wrong = fresh.post("/api/v1/auth/mfa/verify", {"code": "000000"})
    assert wrong.status_code == 401
    right = fresh.post("/api/v1/auth/mfa/verify", {"code": gen.next()})
    assert right.status_code == 200
    assert right.json()["me"]["user"]["mfa_enabled"] is True


def test_recovery_code_works_once(api, make_api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    gen = setup_mfa(api)
    code = gen.recovery_codes[0]
    for attempt in (1, 2):
        client = make_api()
        client.post("/api/v1/auth/login", {"email": signup_body["email"], "password": signup_body["password"]})
        r = client.post("/api/v1/auth/mfa/verify", {"recovery_code": code.lower().replace("-", " ")})
        assert r.status_code == (200 if attempt == 1 else 401)


def test_mfa_challenge_allows_only_five_tries(api, make_api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    gen = setup_mfa(api)
    client = make_api()
    client.post("/api/v1/auth/login", {"email": signup_body["email"], "password": signup_body["password"]})
    for _ in range(5):
        assert client.post("/api/v1/auth/mfa/verify", {"code": "123456"}).status_code == 401
    final = client.post("/api/v1/auth/mfa/verify", {"code": gen.next()})
    assert final.status_code == 401
    assert "expired" in final.json()["detail"]


def test_verify_without_password_step_is_refused(api):
    assert api.post("/api/v1/auth/mfa/verify", {"code": "123456"}).status_code == 401


def test_supervisor_must_set_up_mfa_and_cannot_turn_it_off(make_api, platform_admin):
    admin = make_api()
    login_with_mfa(admin, platform_admin)
    admin.post("/api/v1/admin/supervisors", {
        "organisation_name": "Supervisor One", "lead_full_name": "Meera Iyer",
        "lead_email": "meera@sup.example", "lead_password": "Lead-Examiner-77"})
    lead = make_api()
    me = lead.post("/api/v1/auth/login", {"email": "meera@sup.example", "password": "Lead-Examiner-77"}).json()["me"]
    org_id = me["memberships"][0]["organisation"]["id"]
    assert lead.get(f"/api/v1/organisations/{org_id}/members").status_code == 403
    gen = setup_mfa(lead)
    assert lead.get(f"/api/v1/organisations/{org_id}/members").status_code == 200
    r = lead.post("/api/v1/auth/mfa/disable", {"password": "Lead-Examiner-77", "code": gen.next()})
    assert r.status_code == 403


def test_entity_user_can_turn_mfa_off_with_password_and_code(api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    gen = setup_mfa(api)
    bad = api.post("/api/v1/auth/mfa/disable", {"password": "wrong-password-x", "code": gen.next()})
    assert bad.status_code == 400
    ok = api.post("/api/v1/auth/mfa/disable", {"password": signup_body["password"], "code": gen.next()})
    assert ok.status_code == 200
    assert api.get("/api/v1/auth/me").json()["user"]["mfa_enabled"] is False


def test_setup_twice_returns_the_same_secret(api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    first = api.post("/api/v1/auth/mfa/setup").json()["secret"]
    second = api.post("/api/v1/auth/mfa/setup").json()["secret"]
    assert first == second
