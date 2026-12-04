"""Phase 1.2: password reset, password change and the session list."""

from datetime import timedelta

from sqlalchemy import select

from app.core.security import hash_token
from app.db.session import SessionLocal
from app.models.accounts import PasswordResetToken, utcnow


def reset_token_for(api, email, capsys) -> str:
    r = api.post("/api/v1/auth/password/forgot", {"email": email})
    assert r.status_code == 202
    printed = capsys.readouterr().out
    return printed.split("reset-password#token=")[1].split()[0]


def test_forgot_password_gives_the_same_answer_for_any_email(api, signup_body, capsys):
    api.post("/api/v1/auth/signup", signup_body)
    a = api.post("/api/v1/auth/password/forgot", {"email": signup_body["email"]})
    b = api.post("/api/v1/auth/password/forgot", {"email": "nobody@x.example"})
    assert a.status_code == b.status_code == 202
    assert a.json() == b.json()
    out = capsys.readouterr().out
    assert out.count("reset-password#token=") == 1  # only the real account gets an email


def test_reset_password_works_once_and_logs_out_everywhere(api, make_api, signup_body, capsys):
    api.post("/api/v1/auth/signup", signup_body)
    token = reset_token_for(make_api(), signup_body["email"], capsys)
    with SessionLocal() as db:
        stored = db.scalar(select(PasswordResetToken))
        assert stored.token_hash == hash_token(token) and token not in stored.token_hash

    other = make_api()
    weak = other.post("/api/v1/auth/password/reset", {"token": token, "password": "password123"})
    assert weak.status_code == 422
    ok = other.post("/api/v1/auth/password/reset", {"token": token, "password": "Brand-New-Pass-55"})
    assert ok.status_code == 200
    again = other.post("/api/v1/auth/password/reset", {"token": token, "password": "Another-Pass-66"})
    assert again.status_code == 400
    # The browser that was logged in before the reset is now logged out.
    assert api.get("/api/v1/auth/me").status_code == 401
    login = make_api().post("/api/v1/auth/login", {"email": signup_body["email"], "password": "Brand-New-Pass-55"})
    assert login.status_code == 200


def test_expired_reset_token_is_refused(api, make_api, signup_body, capsys):
    api.post("/api/v1/auth/signup", signup_body)
    token = reset_token_for(make_api(), signup_body["email"], capsys)
    with SessionLocal() as db:
        db.scalar(select(PasswordResetToken)).expires_at = utcnow() - timedelta(seconds=1)
        db.commit()
    r = make_api().post("/api/v1/auth/password/reset", {"token": token, "password": "Brand-New-Pass-55"})
    assert r.status_code == 400


def test_requesting_a_new_link_cancels_the_old_one(api, make_api, signup_body, capsys):
    api.post("/api/v1/auth/signup", signup_body)
    client = make_api()
    first = reset_token_for(client, signup_body["email"], capsys)
    reset_token_for(client, signup_body["email"], capsys)
    assert client.post("/api/v1/auth/password/reset", {"token": first, "password": "Brand-New-Pass-55"}).status_code == 400


def test_change_password_keeps_this_session_and_ends_others(api, make_api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    laptop = make_api()
    laptop.post("/api/v1/auth/login", {"email": signup_body["email"], "password": signup_body["password"]})
    wrong = api.post("/api/v1/auth/password/change", {"current_password": "Not-My-Pass-1", "new_password": "Brand-New-Pass-55"})
    assert wrong.status_code == 400
    ok = api.post("/api/v1/auth/password/change",
                  {"current_password": signup_body["password"], "new_password": "Brand-New-Pass-55"})
    assert ok.status_code == 200
    assert api.get("/api/v1/auth/me").status_code == 200
    assert laptop.get("/api/v1/auth/me").status_code == 401


def test_session_list_and_revoking(api, make_api, signup_body):
    api.post("/api/v1/auth/signup", signup_body)
    phone = make_api()
    phone.post("/api/v1/auth/login", {"email": signup_body["email"], "password": signup_body["password"]})
    sessions = api.get("/api/v1/auth/sessions").json()
    assert len(sessions) == 2 and sum(s["current"] for s in sessions) == 1
    other = next(s for s in sessions if not s["current"])
    assert api.client.delete(f"/api/v1/auth/sessions/{other['id']}",
                             headers={"X-CSRF-Token": api.client.cookies.get("cs_csrf")}).status_code == 204
    assert phone.get("/api/v1/auth/me").status_code == 401
    assert len(api.get("/api/v1/auth/sessions").json()) == 1


def test_cannot_revoke_someone_elses_session(make_api, signup_body):
    a = make_api()
    a.post("/api/v1/auth/signup", {**signup_body, "email": "a@x.example"})
    b = make_api()
    b.post("/api/v1/auth/signup", {**signup_body, "email": "b@x.example"})
    b_session = b.get("/api/v1/auth/sessions").json()[0]["id"]
    r = a.client.delete(f"/api/v1/auth/sessions/{b_session}", headers={"X-CSRF-Token": a.client.cookies.get("cs_csrf")})
    assert r.status_code == 404
    assert b.get("/api/v1/auth/me").status_code == 200


def test_api_responses_carry_a_content_security_policy(api):
    headers = api.get("/api/health").headers
    assert headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"
    assert headers["cache-control"] == "no-store"
