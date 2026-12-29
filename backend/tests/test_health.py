"""Phase 0 tests. Run from the backend folder with:  pytest -v"""

import pytest
from fastapi.testclient import TestClient

from app import __version__
from app.core.config import Settings
from app.db import session as db_session
from app.main import app

client = TestClient(app)


def test_health_when_database_is_up(monkeypatch):
    monkeypatch.setattr(db_session, "check_database", lambda: True)
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == "connected"
    assert body["name"] == "CyberSPECTRA"
    assert body["version"] == __version__
    assert body["mode"] in {"online", "offline"}


def test_health_when_database_is_down(monkeypatch):
    monkeypatch.setattr(db_session, "check_database", lambda: False)
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "degraded"
    assert body["database"] == "unreachable"


def test_health_does_not_leak_secrets(monkeypatch):
    monkeypatch.setattr(db_session, "check_database", lambda: False)
    text = client.get("/api/health").text.lower()
    assert "password" not in text
    assert "postgresql" not in text


def test_security_headers_present(monkeypatch):
    monkeypatch.setattr(db_session, "check_database", lambda: True)
    headers = client.get("/api/health").headers
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"
    assert headers["referrer-policy"] == "no-referrer"


def test_cors_allows_the_frontend_only(monkeypatch):
    monkeypatch.setattr(db_session, "check_database", lambda: True)
    allowed = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert allowed.headers.get("access-control-allow-origin") == "http://localhost:5173"
    blocked = client.get("/api/health", headers={"Origin": "http://evil.example"})
    assert "access-control-allow-origin" not in blocked.headers


def test_unknown_route_returns_404():
    assert client.get("/api/does-not-exist").status_code == 404


@pytest.mark.parametrize("raw, expected", [("ONLINE", "online"), (" offline ", "offline")])
def test_mode_setting_is_normalised(raw, expected):
    assert Settings(app_mode=raw, _env_file=None).app_mode == expected


def test_invalid_mode_is_rejected():
    with pytest.raises(ValueError):
        Settings(app_mode="sometimes", _env_file=None)
