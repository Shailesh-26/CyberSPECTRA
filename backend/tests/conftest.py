"""Test setup. Database tests run against TEST_DATABASE_URL (a separate database whose name ends in _test).

The test database is wiped and rebuilt from the migrations at the start of every run,
which is why it must never be your real database.
"""

import os
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text

from app.core.config import Settings, get_settings

TEST_URL = os.environ.get("TEST_DATABASE_URL") or Settings().test_database_url

if TEST_URL:
    if not TEST_URL.rsplit("/", 1)[-1].split("?")[0].endswith("_test"):
        raise RuntimeError("TEST_DATABASE_URL must point to a database whose name ends in _test.")
    # Point the app at the test database before it is imported anywhere.
    os.environ["DATABASE_URL"] = TEST_URL
    get_settings.cache_clear()

TABLES = "audit_events, auth_sessions, memberships, users, organisations"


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


@pytest.fixture
def platform_admin(db_clean) -> dict:
    """Creates a platform admin directly in the database and returns its login."""
    from app.core.security import hash_password
    from app.db.session import SessionLocal
    from app.models.accounts import User

    login = {"email": "admin@cyberspectra.example", "password": "Admin-Strong-Pass-9"}
    with SessionLocal() as db:
        db.add(
            User(email=login["email"], full_name="Platform Admin", password_hash=hash_password(login["password"]),
                 is_platform_admin=True)
        )
        db.commit()
    return login
