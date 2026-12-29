"""Phase 3: universal upload (detection, profiling, mapping, import, removal), file safety, and the idle timeout."""

import codecs
import io
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import select, update

from app.core.config import get_settings
from app.db.scoping import scope_to
from app.db.session import SessionLocal
from app.ingest import files
from app.ingest.schema import SCHEMAS, Invalid, convert, redact, to_datetime, to_severity
from app.models.accounts import AuthSession, Membership, User
from app.models.soc import Alert, Case, Upload

SAMPLES = Path(__file__).resolve().parents[2] / "frontend" / "public" / "samples"
ORDER = ["assets.csv", "cases.json", "case_events.jsonl", "alerts.csv", "log_source_health.parquet"]


def entity(make_api, signup_body, email="asha@a.example", org="Bank A"):
    client = make_api()
    r = client.post("/api/v1/auth/signup", {**signup_body, "email": email, "organisation_name": org})
    assert r.status_code == 201, r.text
    return client, r.json()["memberships"][0]["organisation"]["id"]


def send(client, org, name, content: bytes, headers=None):
    return client.client.post(
        f"/api/v1/organisations/{org}/uploads",
        files={"file": (name, io.BytesIO(content))},
        headers={"X-CSRF-Token": client.client.cookies.get("cs_csrf"), **(headers or {})},
    )


def send_sample(client, org, name):
    return send(client, org, name, (SAMPLES / name).read_bytes())


def do_import(client, org, upload, provenance="synthetic"):
    r = client.post(f"/api/v1/organisations/{org}/uploads/{upload['id']}/import",
                    {"export_kind": upload["export_kind"], "mapping": upload["mapping"], "provenance": provenance})
    assert r.status_code == 202, r.text
    return client.get(f"/api/v1/organisations/{org}/uploads/{upload['id']}").json()


# ---------------------------------------------------------------- the happy path


def test_every_sample_format_is_recognised_mapped_and_imported(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    expected = {"assets.csv": ("csv", "asset_inventory"), "cases.json": ("json", "cases"),
                "case_events.jsonl": ("jsonl", "case_events"), "alerts.csv": ("csv", "alerts"),
                "log_source_health.parquet": ("parquet", "log_source_health")}
    results = {}
    for name in ORDER:
        r = send_sample(client, org, name)
        assert r.status_code == 201, r.text
        upload = r.json()
        assert (upload["detected_format"], upload["export_kind"]) == expected[name]
        # Every required field got a suggested column.
        required = {f.name for f in SCHEMAS[upload["export_kind"]].fields if f.required}
        assert required <= set(upload["mapping"]), (name, upload["mapping"])
        done = do_import(client, org, upload)
        assert done["status"] == "imported", done
        results[name] = done["result"]

    assert results["cases.json"]["redacted"] == 2  # an email and an IP removed from a note
    assert results["alerts.csv"]["skipped_duplicates"] == 3  # the planted exact copies
    assert results["alerts.csv"]["skipped_invalid"] == 3  # two unreadable dates and one empty severity
    assert results["alerts.csv"]["linked"] > 0  # alerts joined to the uploaded cases
    overview = client.get(f"/api/v1/organisations/{org}/overview").json()
    assert overview["has_data"] and overview["indicators"]["cases"] == results["cases.json"]["inserted"]
    assert overview["indicators"]["median_triage_minutes"] is not None  # triage times came from the event log
    assert {d["provenance"] for d in overview["datasets"]} == {"synthetic"}
    statuses = {(s["export_kind"], s["status"]) for s in overview["submissions"]}
    assert ("case_events", "received") in statuses and ("asset_inventory", "received") in statuses


def test_names_are_pseudonymised_and_notes_redacted(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    do_import(client, org, send_sample(client, org, "cases.json").json())
    page = client.get(f"/api/v1/organisations/{org}/cases?limit=100").json()
    assert all(c["analyst"] is None or c["analyst"].startswith("A-") for c in page["items"])
    with SessionLocal() as db:
        scope_to(db, [uuid.UUID(org)])
        notes = " ".join(n or "" for n in db.scalars(select(Case.closure_note)))
    assert "@example.in" not in notes and "203.0.113.45" not in notes and "[email]" in notes and "[ip]" in notes


def test_alerts_uploaded_before_their_cases_are_linked_later(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    alerts = do_import(client, org, send_sample(client, org, "alerts.csv").json())
    assert alerts["result"]["linked"] == 0 and any("not uploaded yet" in w for w in alerts["result"]["warnings"])
    cases = do_import(client, org, send_sample(client, org, "cases.json").json())
    assert cases["result"]["linked"] > 0
    with SessionLocal() as db:
        scope_to(db, [uuid.UUID(org)])
        assert db.scalar(select(Alert).where(Alert.case_ref.is_not(None), Alert.case_id.is_(None)).limit(1)) is None


def test_the_same_rows_are_never_imported_twice(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    first = do_import(client, org, send_sample(client, org, "cases.json").json())
    again = send_sample(client, org, "cases.json").json()
    assert again["duplicate_of"] == first["id"]
    second = do_import(client, org, again)
    assert second["status"] == "failed" and "already imported" in second["error"]
    assert client.post(f"/api/v1/organisations/{org}/uploads/{first['id']}/import",
                       {"export_kind": "cases", "mapping": first["mapping"], "provenance": "synthetic"}).status_code == 409


def test_removing_an_upload_removes_its_records_and_file(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    done = do_import(client, org, send_sample(client, org, "cases.json").json())
    with SessionLocal() as db:
        scope_to(db, [uuid.UUID(org)])
        stored = db.get(Upload, uuid.UUID(done["id"])).stored_name
    assert (files.org_dir(uuid.UUID(org)) / stored).exists()
    r = client.client.delete(f"/api/v1/organisations/{org}/uploads/{done['id']}",
                             headers={"X-CSRF-Token": client.client.cookies.get("cs_csrf")})
    assert r.status_code == 204
    assert not (files.org_dir(uuid.UUID(org)) / stored).exists()
    assert client.get(f"/api/v1/organisations/{org}/overview").json()["has_data"] is False


def test_preview_converts_rows_and_reports_problems(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    upload = send_sample(client, org, "alerts.csv").json()
    r = client.post(f"/api/v1/organisations/{org}/uploads/{upload['id']}/preview",
                    {"export_kind": "alerts", "mapping": upload["mapping"]})
    body = r.json()
    assert r.status_code == 200 and len(body["rows"]) == 20 and body["checked"] == upload["row_count"]
    assert body["field_problems"]["detected_at"]["count"] == 2
    assert body["rows"][0]["values"]["severity"] in (1, 2, 3, 4)
    issues = " ".join(i["message"] for i in upload["profile"]["issues"])
    assert "start with =" in issues and "exact copies" in issues
    # A column that is not in the file, or a missing required field, is refused.
    assert client.post(f"/api/v1/organisations/{org}/uploads/{upload['id']}/preview",
                       {"export_kind": "alerts", "mapping": {"external_id": "nope"}}).status_code == 422
    bad = dict(upload["mapping"])
    bad.pop("severity")
    r = client.post(f"/api/v1/organisations/{org}/uploads/{upload['id']}/import",
                    {"export_kind": "alerts", "mapping": bad, "provenance": "real_security"})
    assert r.status_code == 422 and "Severity" in r.json()["detail"]


# ---------------------------------------------------------------- file safety


@pytest.mark.parametrize("content, message", [
    (b"MZ\x90\x00 program", "Windows program"),
    (b"PK\x03\x04 zip", "ZIP archive"),
    (b"%PDF-1.7", "PDF"),
    (b"\x1f\x8b\x08 gzip", "compressed"),
    (b"", "empty"),
    (b"a,b\n1,\x002\n", "not a text file"),
    (b"<?xml version='1.0'?><a/>", "XML"),
    (b"just one long line of words\nwithout separators\n", "No columns"),
    (b'{"a": 1,\n "b": 2}', "list of records"),
    (b"a,b\n", "no rows"),
])
def test_dangerous_or_unreadable_files_are_refused(make_api, signup_body, content, message):
    client, org = entity(make_api, signup_body)
    r = send(client, org, "data.csv", content)
    assert r.status_code == 422 and message in r.json()["detail"], r.text
    assert not list(files.org_dir(uuid.UUID(org)).glob("*.bin"))  # nothing left on disk


def test_file_size_limit(make_api, signup_body, monkeypatch):
    client, org = entity(make_api, signup_body)
    monkeypatch.setattr(get_settings(), "upload_max_mb", 1)
    r = send(client, org, "big.csv", b"a,b\n" + b"1,2\n" * 300_000)
    assert r.status_code == 413
    assert not list(files.org_dir(uuid.UUID(org)).glob("*.bin"))


def test_file_names_and_column_names_cannot_inject_anything(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    hostile = 'id,"x"" FROM src; DROP TABLE src; --",severity\nA1,hello,high\n'.encode()
    r = send(client, org, "../../etc/passwd\x00.csv", hostile)
    assert r.status_code == 201, r.text
    upload = r.json()
    assert upload["original_name"].startswith("passwd") and "/" not in upload["original_name"] and ".." not in upload["original_name"]
    assert 'x" FROM src; DROP TABLE src; --' in [c["name"] for c in upload["profile"]["columns"]]


def test_other_encodings_are_converted(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    text = "case_id,title,severity,opened_at\nC1,Connexión rechazada,high,2026-11-02 10:00\n"
    r16 = send(client, org, "u16.csv", codecs.BOM_UTF16_LE + text.encode("utf-16-le"))
    assert r16.status_code == 201 and r16.json()["encoding"] == "utf-16"
    r1252 = send(client, org, "win.csv", text.encode("cp1252"))
    assert r1252.status_code == 201 and r1252.json()["encoding"] == "cp1252"
    assert "Connexión" in str(r1252.json()["profile"]["columns"])


def test_idempotency_key_returns_the_first_upload(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    content = (SAMPLES / "assets.csv").read_bytes()
    one = send(client, org, "assets.csv", content, {"Idempotency-Key": "same-key-123"}).json()
    two = send(client, org, "assets.csv", content, {"Idempotency-Key": "same-key-123"}).json()
    assert one["id"] == two["id"]
    assert len(client.get(f"/api/v1/organisations/{org}/uploads").json()) == 1
    assert send(client, org, "assets.csv", content, {"Idempotency-Key": "bad key!"}).status_code == 422


def test_only_the_admin_or_data_steward_of_that_entity_can_upload(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    upload = send_sample(client, org, "assets.csv").json()
    other, other_org = entity(make_api, signup_body, "ravi@b.example", "Bank B")
    for method, path in (("get", f"/uploads/{upload['id']}"), ("post", f"/uploads/{upload['id']}/preview"),
                         ("post", f"/uploads/{upload['id']}/import")):
        body = {"export_kind": "asset_inventory", "mapping": upload["mapping"]}
        if path.endswith("import"):
            body["provenance"] = "synthetic"
        r = other.get(f"/api/v1/organisations/{org}{path}") if method == "get" else other.post(f"/api/v1/organisations/{org}{path}", body)
        assert r.status_code == 404, (path, r.status_code)
    assert send(other, org, "assets.csv", b"a,b\n1,2\n").status_code == 404

    viewer = make_api()
    with SessionLocal() as db:
        from app.core.security import hash_password

        user = User(email="exec@a.example", full_name="Exec Viewer", password_hash=hash_password("Viewer-Pass-123"))
        db.add(user)
        db.flush()
        db.add(Membership(user_id=user.id, organisation_id=uuid.UUID(org), role="executive_viewer"))
        db.commit()
    viewer.post("/api/v1/auth/login", {"email": "exec@a.example", "password": "Viewer-Pass-123"})
    assert viewer.get(f"/api/v1/organisations/{org}/uploads").status_code == 200  # may look
    assert send(viewer, org, "a.csv", b"a,b\n1,2\n").status_code == 403  # may not upload


# ---------------------------------------------------------------- conversions


def test_value_conversions():
    assert [to_severity(v) for v in ("Low", "P1", "moderate", "3", "9.1", "75", "informational")] == [1, 4, 2, 3, 4, 3, 1]
    assert to_severity("1", priority_scale=True) == 4 and to_severity("4", priority_scale=True) == 1
    assert to_datetime("02/11/2026 10:30") == datetime(2026, 11, 2, 10, 30, tzinfo=UTC)  # day first
    assert to_datetime("1793606400") == datetime(2026, 11, 2, 8, 0, tzinfo=UTC)
    assert to_datetime("2026-11-02T10:30:00+05:30") == datetime(2026, 11, 2, 5, 0, tzinfo=UTC)
    for bad in ("yesterday", "31/13/2026 10:00", "1999-01-01", (datetime.now(UTC) + timedelta(days=5)).isoformat()):
        with pytest.raises(Invalid):
            to_datetime(bad)
    disposition = SCHEMAS["cases"].get("disposition")
    assert convert(disposition, "True Positive") == "true_positive" and convert(disposition, "FP") == "false_positive"
    assert convert(disposition, "  ") is None
    with pytest.raises(Invalid):
        convert(disposition, "maybe")
    assert redact("mail a.b@x.in from 10.0.0.1") == ("mail [email] from [ip]", 2)


# ---------------------------------------------------------------- idle timeout


def test_idle_sessions_end_and_activity_keeps_them_alive(make_api, signup_body):
    client, _ = entity(make_api, signup_body)
    assert client.get("/api/v1/auth/session").json()["idle_timeout_minutes"] == 15
    assert client.get("/api/v1/auth/heartbeat").status_code == 200
    with SessionLocal() as db:
        db.execute(update(AuthSession).values(last_seen_at=datetime.now(UTC) - timedelta(minutes=14)))
        db.commit()
    assert client.get("/api/v1/auth/heartbeat").status_code == 200  # 14 minutes idle: still fine, and refreshed
    with SessionLocal() as db:
        db.execute(update(AuthSession).values(last_seen_at=datetime.now(UTC) - timedelta(minutes=16)))
        db.commit()
    assert client.get("/api/v1/auth/me").status_code == 401
    with SessionLocal() as db:
        assert db.scalar(select(AuthSession.revoked_at).limit(1)) is not None  # ended for good, not just refused
    assert client.get("/api/v1/auth/session").json()["me"] is None


def test_the_demo_pack_exports_map_and_import_with_the_suggested_mapping_alone(make_api, signup_body):
    """demo/datasets/1-submissions: five exports written like five different tools; no manual mapping needed."""
    pack = Path(__file__).resolve().parents[2] / "demo" / "datasets" / "1-submissions"
    client, org = entity(make_api, signup_body)
    expected = {"asset_register.tsv": "asset_inventory", "servicenow_incidents.csv": "cases",
                "soar_case_history.json": "case_events", "sentinel_alerts.jsonl": "alerts",
                "collector_health.parquet": "log_source_health"}
    for name, kind in expected.items():
        upload = send(client, org, name, (pack / name).read_bytes()).json()
        assert upload["export_kind"] == kind, (name, upload["export_kind"])
        done = do_import(client, org, upload)
        assert done["status"] == "imported", (name, done["error"], done["result"])
        assert done["result"]["skipped_invalid"] == 0, (name, done["result"])
    overview = client.get(f"/api/v1/organisations/{org}/overview").json()["indicators"]
    assert overview["cases"] > 200 and overview["median_triage_minutes"] is not None
    assert overview["qualifying_without_escalation"] > 0  # the weak SOC profile shows through


def test_ticket_style_priorities():
    assert [to_severity(v, True) for v in ("1 - Critical", "2 - High", "3 - Moderate", "4 - Planning", "P2 - High")] == [4, 3, 2, 1, 3]
