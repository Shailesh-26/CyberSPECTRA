"""Test setup. Database tests run against TEST_DATABASE_URL (a separate database whose name ends in _test).

The test database is wiped and rebuilt from the migrations at the start of every run,
which is why it must never be your real database.
"""

import os
import tempfile
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text

os.environ.setdefault("SECRET_KEY", "test-secret-key-for-automated-tests-only-0123456789")
# Uploaded files written by tests go to a throwaway folder, not backend/storage.
os.environ.setdefault("UPLOAD_DIR", tempfile.mkdtemp(prefix="cs-uploads-"))

from app.core.config import Settings, get_settings  # noqa: E402

TEST_URL = os.environ.get("TEST_DATABASE_URL") or Settings().test_database_url

if TEST_URL:
    if not TEST_URL.rsplit("/", 1)[-1].split("?")[0].endswith("_test"):
        raise RuntimeError("TEST_DATABASE_URL must point to a database whose name ends in _test.")
    # Point the app at the test database before it is imported anywhere.
    os.environ["DATABASE_URL"] = TEST_URL
    get_settings.cache_clear()

TABLES = (
    "seed_scenarios, case_events, alerts, cases, escalation_policies, analysts, log_source_days, "
    "coverage_expectations, log_sources, assets, submissions, datasets, "
    "audit_events, auth_sessions, memberships, mfa_recovery_codes, mfa_challenges, password_reset_tokens, "
    "invitations, supervision_links, users, organisations"
)


@pytest.fixture(scope="session")
def migrated_db():
    if not TEST_URL:
        pytest.skip("Set TEST_DATABASE_URL in backend/.env to run database tests.")
    from alembic import command
    from alembic.config import Config

    engine = create_engine(TEST_URL)
    with engine.begin() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE"))
        connection.execute(text("CREATE SCHEMA public"))
    engine.dispose()
    config = Config(str(Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.attributes["database_url"] = TEST_URL
    command.upgrade(config, "head")
    return TEST_URL


@pytest.fixture
def db_clean(migrated_db):
    from app.core.rate_limit import limiter
    from app.db.session import engine

    with engine.begin() as connection:
        connection.execute(text(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE"))
    limiter.reset()
    yield


class Api:
    """A test browser: keeps cookies and sends the CSRF header like the real website does."""

    def __init__(self) -> None:
        from fastapi.testclient import TestClient

        from app.main import app

        self.client = TestClient(app)

    def csrf(self) -> str:
        self.client.get("/api/v1/auth/csrf")
        return self.client.cookies.get("cs_csrf")

    def get(self, path: str, **kwargs):
        return self.client.get(path, **kwargs)

    def post(self, path: str, json: dict | None = None, csrf: bool = True, headers: dict | None = None):
        headers = dict(headers or {})
        if csrf:
            headers["X-CSRF-Token"] = self.client.cookies.get("cs_csrf") or self.csrf()
        return self.client.post(path, json=json, headers=headers)


@pytest.fixture
def api(db_clean) -> Api:
    return Api()


@pytest.fixture
def make_api(db_clean):
    return Api


SIGNUP = {
    "full_name": "Asha Verma",
    "email": "asha@bank.example",
    "password": "Correct-Horse-42",
    "organisation_name": "Example Bank",
    "sector": "banking_finance_insurance",
    "size_band": "large",
}


@pytest.fixture
def signup_body() -> dict:
    return dict(SIGNUP)


class Totp:
    """Produces valid authenticator codes for a secret, each one newer than the last (codes cannot be reused)."""

    def __init__(self, secret: str) -> None:
        self.secret = secret
        self.offset = -1

    def next(self) -> str:
        from app.core import totp

        if self.offset > 1:
            raise RuntimeError("Only three logins per 30 seconds can be simulated in one test.")
        code = totp.code_at(self.secret, totp.current_step() + self.offset)
        self.offset += 1
        return code


@pytest.fixture
def platform_admin(db_clean) -> dict:
    """Creates a platform admin with MFA already on, and returns its login plus a code generator."""
    from app.core import totp
    from app.core.crypto import encrypt
    from app.core.security import hash_password
    from app.db.session import SessionLocal
    from app.models.accounts import User, utcnow

    secret = totp.new_secret()
    login = {"email": "admin@cyberspectra.example", "password": "Admin-Strong-Pass-9"}
    with SessionLocal() as db:
        db.add(
            User(email=login["email"], full_name="Platform Admin", password_hash=hash_password(login["password"]),
                 is_platform_admin=True, mfa_secret_enc=encrypt(secret), mfa_enabled_at=utcnow())
        )
        db.commit()
    return {**login, "totp": Totp(secret)}


def login_with_mfa(client: Api, account: dict):
    """Logs in an account that has MFA on (password step, then code step)."""
    first = client.post("/api/v1/auth/login", {"email": account["email"], "password": account["password"]})
    assert first.status_code == 200 and first.json()["status"] == "mfa_required", first.text
    second = client.post("/api/v1/auth/mfa/verify", {"code": account["totp"].next()})
    assert second.status_code == 200, second.text
    return second
