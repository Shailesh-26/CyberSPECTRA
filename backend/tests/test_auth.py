"""Phase 1.1: sign-up, login, logout, sessions, CSRF, rate limits and lockout."""

from datetime import timedelta

from sqlalchemy import select

from app.db.session import SessionLocal
from app.models.accounts import AuthSession, User, utcnow
from app.models.audit import AuditEvent


def actions() -> list[str]:
    with SessionLocal() as db:
        return list(db.scalars(select(AuditEvent.action).order_by(AuditEvent.id)))


# ---------- sign-up ----------

def test_signup_creates_workspace_and_logs_in(api, signup_body):
    r = api.post("/api/v1/auth/signup", signup_body)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["user"]["email"] == "asha@bank.example"
    assert body["user"]["is_platform_admin"] is False
    assert body["memberships"][0]["role"] == "entity_admin"
    assert body["memberships"][0]["organisation"]["kind"] == "entity"
    session_cookie = r.headers.get_list("set-cookie")
    assert any("cs_session=" in c and "HttpOnly" in c and "SameSite=lax" in c for c in session_cookie)
    assert api.get("/api/v1/auth/me").status_code == 200
    assert "account.signup" in actions()


def test_signup_without_csrf_token_is_blocked(api, signup_body):
    r = api.post("/api/v1/auth/signup", signup_body, csrf=False)
    assert r.status_code == 403


def test_signup_with_wrong_csrf_token_is_blocked(api, signup_body):
    api.csrf()
    r = api.client.post("/api/v1/auth/signup", json=signup_body, headers={"X-CSRF-Token": "forged-value-123456789012"})
    assert r.status_code == 403


def test_request_from_unknown_origin_is_blocked(api, signup_body):
    r = api.post("/api/v1/auth/signup", signup_body, headers={"Origin": "http://evil.example"})
    assert r.status_code == 403


def test_weak_password_is_rejected_with_field_message(api, signup_body):
    signup_body["password"] = "password123"
    r = api.post("/api/v1/auth/signup", signup_body)
    assert r.status_code == 422
    assert r.json()["errors"][0]["field"] == "password"


def test_password_containing_email_name_is_rejected(api, signup_body):
    signup_body["password"] = "asha-is-great-2026"
    assert api.post("/api/v1/auth/signup", signup_body).status_code == 422


def test_short_email_names_do_not_block_passwords(api, signup_body):
    r = api.post("/api/v1/auth/signup", {**signup_body, "email": "c@c.example", "password": "Correct-Horse-42"})
    assert r.status_code == 201


def test_validation_errors_never_echo_the_password(api, signup_body):
    signup_body["email"] = "not-an-email"
    signup_body["password"] = "Secret-Value-Xyz-77"
    r = api.post("/api/v1/auth/signup", signup_body)
    assert r.status_code == 422
    assert "Secret-Value-Xyz-77" not in r.text
    assert r.json()["errors"][0]["field"] == "email"


def test_duplicate_email_is_rejected_even_with_case_and_spaces(api, signup_body):
    assert api.post("/api/v1/auth/signup", signup_body).status_code == 201
    other = api.__class__()
    signup_body["email"] = "  ASHA@Bank.Example "
    r = other.post("/api/v1/auth/signup", signup_body)
    assert r.status_code == 409


def test_user_cannot_choose_their_own_role_or_admin_flag(api, signup_body):
    for extra in ({"role": "lead_examiner"}, {"is_platform_admin": True}, {"organisation_id": "x"}):
        r = api.post("/api/v1/auth/signup", {**signup_body, **extra})
        assert r.status_code == 422, extra


def test_names_are_cleaned_and_unicode_is_kept(api, signup_body):
    signup_body["full_name"] = "  Ráchana   Reddy \U0001f600 "
    signup_body["organisation_name"] = " Bank   of\tTesting "
    r = api.post("/api/v1/auth/signup", signup_body)
    assert r.status_code == 201
    body = r.json()
    assert body["user"]["full_name"] == "Ráchana Reddy \U0001f600"
    assert body["memberships"][0]["organisation"]["name"] == "Bank of Testing"


def test_empty_and_overlong_fields_are_rejected(api, signup_body):
    assert api.post("/api/v1/auth/signup", {**signup_body, "full_name": "   "}).status_code == 422
    assert api.post("/api/v1/auth/signup", {**signup_body, "full_name": "A" * 81}).status_code == 422
    assert api.post("/api/v1/auth/signup", {**signup_body, "organisation_name": "B" * 121}).status_code == 422
    assert api.post("/api/v1/auth/signup", {**signup_body, "sector": "space-pirates"}).status_code == 422


def test_signup_is_rate_limited_per_ip(make_api, signup_body):
    codes = []
    for i in range(6):
        codes.append(make_api().post("/api/v1/auth/signup", {**signup_body, "email": f"user{i}@x.example"}).status_code)
    assert codes[:5] == [201] * 5
    assert codes[5] == 429


# ---------- login ----------

def test_login_and_logout(api, make_api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    fresh = make_api()
    r = fresh.post("/api/v1/auth/login", {"email": "Asha@bank.example ", "password": signup_body["password"]})
    assert r.status_code == 200
    assert fresh.get("/api/v1/auth/me").json()["user"]["full_name"] == "Asha Verma"
    old_cookie = fresh.client.cookies.get("cs_session")
    assert fresh.post("/api/v1/auth/logout").status_code == 204
    assert fresh.get("/api/v1/auth/me").status_code == 401
    # The old cookie is useless after logout, even if someone copied it.
    replay = make_api()
    replay.client.cookies.set("cs_session", old_cookie)
    assert replay.get("/api/v1/auth/me").status_code == 401


def test_wrong_password_and_unknown_email_get_the_same_answer(api, make_api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    a = make_api().post("/api/v1/auth/login", {"email": signup_body["email"], "password": "Wrong-Password-1"})
    b = make_api().post("/api/v1/auth/login", {"email": "nobody@x.example", "password": "Wrong-Password-1"})
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json() == {"detail": "Email or password is incorrect."}


def test_account_locks_after_five_wrong_passwords(api, make_api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    client = make_api()
    for _ in range(5):
        assert client.post("/api/v1/auth/login", {"email": signup_body["email"], "password": "Nope-Nope-123"}).status_code == 401
    right = client.post("/api/v1/auth/login", {"email": signup_body["email"], "password": signup_body["password"]})
    assert right.status_code == 429
    assert "auth.account_locked" in actions()
    # After the lock expires, the right password works again.
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == signup_body["email"]))
        user.locked_until = utcnow() - timedelta(seconds=1)
        db.commit()
    again = client.post("/api/v1/auth/login", {"email": signup_body["email"], "password": signup_body["password"]})
    assert again.status_code == 200


def test_login_attempts_per_email_are_rate_limited(make_api):
    client = make_api()
    codes = [client.post("/api/v1/auth/login", {"email": "ghost@x.example", "password": "Whatever-123"}).status_code
             for _ in range(11)]
    assert codes[:10] == [401] * 10
    assert codes[10] == 429


# ---------- sessions ----------

def test_me_requires_login(api):
    assert api.get("/api/v1/auth/me").status_code == 401


def test_session_endpoint_answers_without_401(api, signup_body):
    r = api.get("/api/v1/auth/session")
    assert r.status_code == 200 and r.json() == {"me": None, "idle_timeout_minutes": 15}
    api.post("/api/v1/auth/signup", signup_body)
    assert api.get("/api/v1/auth/session").json()["me"]["user"]["email"] == "asha@bank.example"


def test_forged_session_cookie_is_rejected(api):
    api.client.cookies.set("cs_session", "made-up-token-value")
    assert api.get("/api/v1/auth/me").status_code == 401


def test_expired_session_is_rejected(api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    with SessionLocal() as db:
        for session in db.scalars(select(AuthSession)):
            session.expires_at = utcnow() - timedelta(minutes=1)
        db.commit()
    assert api.get("/api/v1/auth/me").status_code == 401


def test_secrets_are_stored_hashed(api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    cookie = api.client.cookies.get("cs_session")
    with SessionLocal() as db:
        user = db.scalar(select(User))
        session = db.scalar(select(AuthSession))
    assert user.password_hash.startswith("$argon2id$")
    assert signup_body["password"] not in user.password_hash
    assert session.token_hash != cookie and len(session.token_hash) == 64
