"""Phase 4: Log Lens (raw log formats, column kinds and roles, dashboards, cross-filtering, insights, rows,
sending a file on to Submissions) and its access rules and safety checks."""

import io
import json
import uuid
from datetime import date
from pathlib import Path
from urllib.parse import quote

import pytest
from sqlalchemy import select

from app.db.scoping import scope_to
from app.db.session import SessionLocal
from app.ingest import files
from app.lens import parse
from app.models.accounts import Membership, User
from app.models.soc import LensDataset
from app.seed.loader import seed_demo

PACK = Path(__file__).resolve().parents[2] / "demo" / "datasets"
LENS = PACK / "2-log-lens"


def entity(make_api, signup_body, email="asha@a.example", org="Bank A"):
    client = make_api()
    r = client.post("/api/v1/auth/signup", {**signup_body, "email": email, "organisation_name": org})
    assert r.status_code == 201, r.text
    return client, r.json()["memberships"][0]["organisation"]["id"]


def add(client, org, name, content: bytes):
    return client.client.post(f"/api/v1/organisations/{org}/lens", files={"file": (name, io.BytesIO(content))},
                              headers={"X-CSRF-Token": client.client.cookies.get("cs_csrf")})


def add_pack(client, org, name):
    r = add(client, org, name, (LENS / name).read_bytes())
    assert r.status_code == 202, r.text
    d = client.get(f"/api/v1/organisations/{org}/lens/{r.json()['id']}").json()
    assert d["status"] == "ready", d
    return d


def view(client, org, lens_id, filters=None):
    q = f"?f={quote(json.dumps(filters))}" if filters is not None else ""
    return client.get(f"/api/v1/organisations/{org}/lens/{lens_id}/view{q}")


def key(d, name):
    return next(c["key"] for c in d["profile"]["columns"] if c["name"] == name)


def role(d, r):
    return next((c for c in d["profile"]["columns"] if c.get("role") == r), None)


# ---------------------------------------------------------------- formats, kinds and roles


@pytest.mark.parametrize("name, fmt, expected_roles", [
    ("web_access.log", "apache", {"time", "source_ip", "outcome", "event", "bytes"}),
    ("linux_auth_syslog.log", "syslog", {"time", "host", "severity", "source_ip", "user"}),
    ("firewall_cef.log", "cef", {"time", "source_ip", "destination_ip", "outcome", "port", "severity"}),
    ("zeek_conn.log", "zeek", {"time", "source_ip", "destination_ip", "port", "outcome"}),
    ("web_proxy_logfmt.log", "logfmt", {"time", "user", "host", "bytes"}),
    ("payments_app.log", "lines", {"time", "severity", "message"}),
    ("windows_security_events.jsonl", "jsonl", {"time", "event", "outcome", "host", "user", "source_ip"}),
    ("cloudtrail.json", "json", {"time", "event", "source_ip", "user"}),
    ("vpn_sessions.parquet", "parquet", {"time", "user", "source_ip", "bytes"}),
])
def test_every_demo_log_format_is_read_and_understood(make_api, signup_body, name, fmt, expected_roles):
    client, org = entity(make_api, signup_body)
    d = add_pack(client, org, name)
    assert d["source_format"] == fmt
    roles = {c.get("role") for c in d["profile"]["columns"]}
    assert expected_roles <= roles, (name, roles)
    assert d["profile"]["time_key"] and d["profile"]["time_range"][0].startswith("2026-11-2")
    v = view(client, org, d["id"]).json()
    assert v["matched"] == v["total"] == d["row_count"] > 0
    assert v["timeline"] and sum(v["timeline"]["total"]) > 0 and v["panels"]


def test_nested_json_is_flattened_and_wrapped_documents_are_unwrapped(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    d = add_pack(client, org, "cloudtrail.json")  # {"Records": [...]}
    names = {c["name"] for c in d["profile"]["columns"]}
    assert {"userIdentity.userName", "additionalEventData.MFAUsed", "eventName"} <= names
    w = add_pack(client, org, "windows_security_events.jsonl")
    assert role(w, "host")["name"] == "host.name" and role(w, "user")["name"] == "user.name"


def test_bsd_syslog_without_a_year_and_apache_offsets_become_utc(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    lines = "<86>Nov 28 22:05:00 jump-01 sshd[1]: Failed password for root from 203.0.113.45 port 1 ssh2\n" * 3
    r = add(client, org, "auth.log", lines.encode())
    d = client.get(f"/api/v1/organisations/{org}/lens/{r.json()['id']}").json()
    assert d["source_format"] == "syslog" and d["profile"]["time_range"][0].endswith("T22:05:00")
    apache = '1.2.3.4 - - [28/Nov/2026:22:10:00 +0530] "GET / HTTP/1.1" 200 10 "-" "x"\n' * 2
    r = add(client, org, "access.log", apache.encode())
    d = client.get(f"/api/v1/organisations/{org}/lens/{r.json()['id']}").json()
    assert d["profile"]["time_range"][0] == "2026-11-28T16:40:00"  # 22:10 IST is 16:40 UTC


def test_text_formats_are_detected():
    assert parse.detect_text(['1.2.3.4 - - [28/Nov/2026:22:10:00 +0530] "GET / HTTP/1.1" 200 10']) == "apache"
    assert parse.detect_text(["<34>1 2026-11-28T10:00:00Z host app 12 ID47 - hello"]) == "syslog"
    assert parse.detect_text(["Nov 28 10:00:00 host sshd[12]: hello"]) == "syslog"
    assert parse.detect_text(["CEF:0|V|P|1|100|Name|5|src=1.2.3.4 dst=5.6.7.8"]) == "cef"
    assert parse.detect_text(["#separator \\x09", "#fields\tts\tuid"]) == "zeek"
    assert parse.detect_text(["time=1 user=a action=allow host=b"]) == "logfmt"
    assert parse.detect_text(["just some words", "and more words"]) == "lines"
    assert parse.plain_log(["2026-11-24 00:21:16,541 INFO started", "2026-11-24 00:21:17,002 ERROR failed"])


def test_cef_values_with_spaces_and_escaped_pipes():
    ext = parse._cef_extension("src=10.0.0.1 msg=Login failed for admin act=blocked")
    assert ext == {"src": "10.0.0.1", "msg": "Login failed for admin", "act": "blocked"}
    assert parse._cef_split("0|Ven\\|dor|Prod|1|id|Name|5|a=b", 8)[1] == "Ven|dor"


def test_terminal_escape_codes_and_control_characters_are_removed():
    assert parse.clean("\x1b[31mred\x1b[0m\x07 text\x00") == "red text"
    assert len(parse.clean("x" * 5000)) == parse.MAX_VALUE


# ---------------------------------------------------------------- dashboards, filters, insights


def test_cross_filtering_keeps_alternatives_and_narrows_everything_else(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    d = add_pack(client, org, "web_access.log")
    status, ip = key(d, "status"), key(d, "client_ip")
    v = view(client, org, d["id"], {"values": [{"col": status, "values": ["401"]}]}).json()
    assert 0 < v["matched"] < v["total"]
    panel = next(p for p in v["panels"] if p["key"] == status)
    assert len(panel["values"]) > 1 and panel["selected"] == ["401"]  # its own filter is not applied to itself
    ips = next(p for p in v["panels"] if p["key"] == ip)
    assert ips["values"][0]["value"] == "203.0.113.45"  # the credential-stuffing source tops the 401s
    excluded = view(client, org, d["id"], {"values": [{"col": status, "values": ["401"], "exclude": True}]}).json()
    assert excluded["matched"] == v["total"] - v["matched"]


def test_time_range_text_search_and_number_ranges(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    d = add_pack(client, org, "web_access.log")
    total = d["row_count"]
    day = view(client, org, d["id"], {"time": ["2026-11-28T00:00:00Z", "2026-11-29T00:00:00Z"]}).json()
    assert 0 < day["matched"] < total
    found = view(client, org, d["id"], {"q": "zgrab"}).json()
    assert found["matched"] == 420  # every request of the planted scanner, and nothing else
    size = key(d, "bytes")
    big = view(client, org, d["id"], {"ranges": [{"col": size, "min": 40000, "max": 1e9}]}).json()
    assert 0 < big["matched"] < total


def test_insights_name_the_planted_silence_and_concentration(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    d = add_pack(client, org, "web_access.log")
    insights = view(client, org, d["id"]).json()["insights"]
    silence = next(i for i in insights if i["kind"] == "silence")
    assert silence["from"].startswith("2026-11-26T20:") and silence["to"].startswith("2026-11-26T23:")
    status = key(d, "status")
    narrowed = view(client, org, d["id"], {"values": [{"col": status, "values": ["401"]}]}).json()["insights"]
    assert not any(i["kind"] == "silence" for i in narrowed)  # quiet among failures alone is not missing data
    assert all(i.get("ratio", 0) < 100 for i in narrowed)  # no ratio against a near-empty baseline
    z = add_pack(client, org, "zeek_conn.log")
    texts = " ".join(i["text"] for i in view(client, org, z["id"]).json()["insights"])
    assert "198.51.100.200" in texts  # the beaconing destination


def test_daily_reports_count_days_not_hours(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    r = add(client, org, "health.parquet", (PACK / "1-submissions" / "collector_health.parquet").read_bytes())
    d = client.get(f"/api/v1/organisations/{org}/lens/{r.json()['id']}").json()
    assert d["profile"]["date_only"] is True
    v = view(client, org, d["id"]).json()
    assert v["timeline"]["bucket"] == "1 day" and v["heatmap"] is None
    assert not any(i["kind"] == "silence" for i in v["insights"])


def test_rows_are_paged_newest_first(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    d = add_pack(client, org, "firewall_cef.log")
    first = client.get(f"/api/v1/organisations/{org}/lens/{d['id']}/rows?limit=50").json()
    second = client.get(f"/api/v1/organisations/{org}/lens/{d['id']}/rows?limit=50&offset=50").json()
    t = first["keys"].index(d["profile"]["time_key"]) + 1  # +1: the first value is the row number
    times = [r[t] for r in first["rows"] + second["rows"]]
    assert len(times) == 100 and times == sorted(times, reverse=True)
    assert client.get(f"/api/v1/organisations/{org}/lens/{d['id']}/rows?limit=500").status_code == 422


@pytest.mark.parametrize("filters", [
    {"values": [{"col": "c999", "values": ["x"]}]},  # a column the file does not have
    {"values": [{"col": "c1; DROP TABLE t", "values": ["x"]}]},  # not a column key at all
    {"values": [{"col": "c1", "values": ["x"], "sql": "1=1"}]},  # unknown field
    {"time": ["2026-11-29T00:00:00Z", "2026-11-28T00:00:00Z"]},  # end before start
    {"values": [{"col": "c1", "values": [str(i) for i in range(51)]}]},  # too many values
])
def test_bad_filters_are_refused(make_api, signup_body, filters):
    client, org = entity(make_api, signup_body)
    d = add_pack(client, org, "linux_auth_syslog.log")
    assert view(client, org, d["id"], filters).status_code == 422
    assert client.get(f"/api/v1/organisations/{org}/lens/{d['id']}/view?f=not-json").status_code == 422


def test_filter_values_are_data_never_sql(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    d = add_pack(client, org, "linux_auth_syslog.log")
    host = role(d, "host")["key"]
    v = view(client, org, d["id"], {"values": [{"col": host, "values": ["x' OR '1'='1"]}], "q": "'; DROP TABLE t; --"})
    assert v.status_code == 200 and v.json()["matched"] == 0
    assert view(client, org, d["id"]).json()["matched"] == d["row_count"]  # still all there


# ---------------------------------------------------------------- safety and access


@pytest.mark.parametrize("name", ["quarterly_risk_register.xlsx", "scan_results.csv", "windows_events.xml"])
def test_refused_files_stay_refused(make_api, signup_body, name):
    client, org = entity(make_api, signup_body)
    r = add(client, org, name, (PACK / "3-refused" / name).read_bytes())
    assert r.status_code == 422
    assert client.get(f"/api/v1/organisations/{org}/lens").json() == []


def test_plain_text_is_accepted_by_lens_but_not_by_submissions(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    notes = (PACK / "3-refused" / "meeting_notes.txt").read_bytes()
    assert add(client, org, "notes.txt", notes).status_code == 202
    sub = client.client.post(f"/api/v1/organisations/{org}/uploads", files={"file": ("notes.txt", io.BytesIO(notes))},
                             headers={"X-CSRF-Token": client.client.cookies.get("cs_csrf")})
    assert sub.status_code == 422


def test_hostile_content_is_stored_as_plain_text(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    evil = ('{"user": "<script>alert(1)</script>", "\\"); DROP TABLE x; --": "1", "time": "2026-11-28T10:00:00Z"}\n' * 3)
    r = add(client, org, "../../etc/passwd.jsonl", evil.encode())
    d = client.get(f"/api/v1/organisations/{org}/lens/{r.json()['id']}").json()
    assert d["status"] == "ready" and d["name"] == "passwd.jsonl"
    assert all(c["key"].startswith("c") for c in d["profile"]["columns"])  # the hostile name is only a label
    rows = client.get(f"/api/v1/organisations/{org}/lens/{d['id']}/rows").json()
    assert "<script>alert(1)</script>" in rows["rows"][0]  # returned as text; the page never renders it as HTML


def test_send_to_submissions_creates_a_profiled_upload(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    r = add(client, org, "servicenow_incidents.csv", (PACK / "1-submissions" / "servicenow_incidents.csv").read_bytes())
    lens_id = r.json()["id"]
    sent = client.post(f"/api/v1/organisations/{org}/lens/{lens_id}/send")
    assert sent.status_code == 201, sent.text
    upload = client.get(f"/api/v1/organisations/{org}/uploads/{sent.json()['upload_id']}").json()
    assert upload["status"] == "profiled" and upload["export_kind"] == "cases"
    raw = add_pack(client, org, "web_access.log")
    assert client.post(f"/api/v1/organisations/{org}/lens/{raw['id']}/send").status_code == 422  # raw logs stay in Lens


def test_removing_a_file_removes_both_stored_copies(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    d = add_pack(client, org, "payments_app.log")
    with SessionLocal() as db:
        scope_to(db, [uuid.UUID(org)])
        row = db.scalar(select(LensDataset))
        stored = [files.org_dir(row.organisation_id) / row.stored_name, files.org_dir(row.organisation_id) / row.table_name]
    assert all(p.exists() for p in stored)
    r = client.client.delete(f"/api/v1/organisations/{org}/lens/{d['id']}", headers={"X-CSRF-Token": client.client.cookies.get("cs_csrf")})
    assert r.status_code == 204
    assert not any(p.exists() for p in stored)
    assert client.get(f"/api/v1/organisations/{org}/lens/{d['id']}").status_code == 404


def test_lens_is_private_to_the_entity_and_editing_needs_the_right_role(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    d = add_pack(client, org, "payments_app.log")
    other, _ = entity(make_api, signup_body, "ravi@b.example", "Bank B")
    for path in ("", f"/{d['id']}", f"/{d['id']}/view", f"/{d['id']}/rows"):
        assert other.get(f"/api/v1/organisations/{org}/lens{path}").status_code == 404
    assert add(other, org, "x.log", b"hello\n").status_code == 404

    viewer = make_api()
    with SessionLocal() as db:
        from app.core.security import hash_password

        user = User(email="exec@a.example", full_name="Exec Viewer", password_hash=hash_password("Viewer-Pass-123"))
        db.add(user)
        db.flush()
        db.add(Membership(user_id=user.id, organisation_id=uuid.UUID(org), role="executive_viewer"))
        db.commit()
    viewer.post("/api/v1/auth/login", {"email": "exec@a.example", "password": "Viewer-Pass-123"})
    assert view(viewer, org, d["id"]).status_code == 200  # may explore
    assert add(viewer, org, "x.log", b"hello\n").status_code == 403  # may not add
    assert viewer.post(f"/api/v1/organisations/{org}/lens/{d['id']}/send").status_code == 403


def test_demo_ciso_explores_prebuilt_files_read_only_and_supervisors_never_see_them(make_api, db_clean):
    with SessionLocal() as db:
        seed_demo(db, seed=9, days=14, end=date(2026, 11, 30))
    ciso = make_api()
    me = ciso.post("/api/v1/auth/demo", {"persona": "entity"}).json()["me"]
    org = me["memberships"][0]["organisation"]["id"]
    files_ = ciso.get(f"/api/v1/organisations/{org}/lens").json()
    assert {f["name"] for f in files_} == {"web_access.log", "linux_auth_syslog.log", "windows_security_events.jsonl", "zeek_conn.log"}
    assert all(f["status"] == "ready" for f in files_)
    assert view(ciso, org, files_[0]["id"]).status_code == 200
    assert add(ciso, org, "x.log", b"hello\n").status_code == 403  # the demo is read-only
    supervisor = make_api()
    supervisor.post("/api/v1/auth/demo", {"persona": "supervisor"})
    assert supervisor.get(f"/api/v1/organisations/{org}/lens").status_code == 404  # linked, but Lens is private


def test_file_count_limit(make_api, signup_body, monkeypatch):
    from app.api.routes import lens as lens_routes

    monkeypatch.setattr(lens_routes, "MAX_DATASETS", 2)
    client, org = entity(make_api, signup_body)
    assert add(client, org, "a.log", b"one line\n").status_code == 202
    assert add(client, org, "b.log", b"one line\n").status_code == 202
    third = add(client, org, "c.log", b"one line\n")
    assert third.status_code == 409 and "Remove one" in third.json()["detail"]


def test_the_viewers_time_zone_shifts_what_is_shown_but_not_what_is_filtered(make_api, signup_body):
    client, org = entity(make_api, signup_body)
    d = add_pack(client, org, "web_access.log")
    base = f"/api/v1/organisations/{org}/lens/{d['id']}"
    window = {"time": ["2026-11-28T00:00:00Z", "2026-11-29T00:00:00Z"]}
    q = quote(json.dumps(window))
    utc = client.get(f"{base}/view?f={q}").json()
    ist = client.get(f"{base}/view?f={q}&tz=330").json()
    assert utc["matched"] == ist["matched"]  # the same events, whatever the viewer's zone
    silence = next(i for i in client.get(f"{base}/view?tz=330").json()["insights"] if i["kind"] == "silence")
    assert silence["from"].startswith("2026-11-27T01:") and "UTC+05:30" in silence["text"]  # 01:38 IST, as planted
    t = d["profile"]["time_key"]
    r0 = client.get(f"{base}/rows?limit=1").json()
    r1 = client.get(f"{base}/rows?limit=1&tz=330").json()
    i = r0["keys"].index(t) + 1
    from datetime import datetime as dt

    assert (dt.fromisoformat(r1["rows"][0][i]) - dt.fromisoformat(r0["rows"][0][i])).total_seconds() == 330 * 60
    assert r0["rows"][0][0] == r1["rows"][0][0]  # the same row
    assert client.get(f"{base}/view?tz=2000").status_code == 422
