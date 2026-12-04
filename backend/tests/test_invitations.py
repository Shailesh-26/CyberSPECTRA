"""Phase 1.2: team invitations and supervisor links."""

from concurrent.futures import ThreadPoolExecutor

from tests.conftest import login_with_mfa
from tests.test_mfa import setup_mfa


def entity(make_api, body, email="ciso@bank.example", org="Bank A"):
    client = make_api()
    me = client.post("/api/v1/auth/signup", {**body, "email": email, "organisation_name": org}).json()
    return client, me["memberships"][0]["organisation"]["id"]


def invite(client, org_id, email, role="data_steward"):
    return client.post(f"/api/v1/organisations/{org_id}/invitations", {"email": email, "role": role})


def token_of(response) -> str:
    return response.json()["link"].split("#token=")[1]


def test_entity_admin_invites_a_new_teammate(make_api, signup_body):
    ciso, org_id = entity(make_api, signup_body)
    r = invite(ciso, org_id, "steward@bank.example")
    assert r.status_code == 201
    token = token_of(r)

    newcomer = make_api()
    preview = newcomer.post("/api/v1/invitations/preview", {"token": token}).json()
    assert preview["organisation_name"] == "Bank A" and preview["role"] == "data_steward"
    assert preview["account_exists"] is False
    missing = newcomer.post("/api/v1/invitations/accept", {"token": token})
    assert missing.status_code == 422
    accepted = newcomer.post("/api/v1/invitations/accept",
                             {"token": token, "full_name": "Ravi Kumar", "password": "Strong-Team-Pass-81"})
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["memberships"][0]["role"] == "data_steward"
    members = ciso.get(f"/api/v1/organisations/{org_id}/members").json()
    assert {m["email"] for m in members} == {"ciso@bank.example", "steward@bank.example"}
    # Used once, then dead.
    assert make_api().post("/api/v1/invitations/preview", {"token": token}).status_code == 404


def test_roles_limit_who_can_invite_whom(make_api, signup_body):
    ciso, org_id = entity(make_api, signup_body)
    assert invite(ciso, org_id, "x@bank.example", role="lead_examiner").status_code == 403
    token = token_of(invite(ciso, org_id, "viewer@bank.example", role="executive_viewer"))
    viewer = make_api()
    viewer.post("/api/v1/invitations/accept", {"token": token, "full_name": "Exec Viewer", "password": "Strong-Team-Pass-82"})
    assert invite(viewer, org_id, "y@bank.example").status_code == 403


def test_outsiders_cannot_touch_another_organisations_invitations(make_api, signup_body):
    a, org_a = entity(make_api, signup_body, "a@a.example", "Bank A")
    b, _ = entity(make_api, signup_body, "b@b.example", "Bank B")
    assert invite(b, org_a, "z@a.example").status_code == 404
    assert b.get(f"/api/v1/organisations/{org_a}/members").status_code == 404
    assert b.get(f"/api/v1/organisations/{org_a}/invitations").status_code == 404


def test_cancelled_invitation_cannot_be_used(make_api, signup_body):
    ciso, org_id = entity(make_api, signup_body)
    r = invite(ciso, org_id, "late@bank.example")
    inv_id = r.json()["id"]
    assert ciso.client.delete(f"/api/v1/organisations/{org_id}/invitations/{inv_id}",
                              headers={"X-CSRF-Token": ciso.client.cookies.get("cs_csrf")}).status_code == 204
    assert make_api().post("/api/v1/invitations/accept",
                           {"token": token_of(r), "full_name": "Late Person", "password": "Strong-Team-Pass-84"}).status_code == 404


def test_same_invitation_accepted_twice_at_once(make_api, signup_body):
    ciso, org_id = entity(make_api, signup_body)
    token = token_of(invite(ciso, org_id, "race@bank.example"))
    clients = [make_api(), make_api()]
    for c in clients:
        c.csrf()

    def go(c):
        return c.post("/api/v1/invitations/accept",
                      {"token": token, "full_name": "Race Person", "password": "Strong-Team-Pass-83"}).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        codes = sorted(pool.map(go, clients))
    assert codes[0] == 200 and codes[1] in (404, 409)
    assert len(ciso.get(f"/api/v1/organisations/{org_id}/members").json()) == 2


def test_supervisor_link_code_links_an_entity(make_api, signup_body, platform_admin):
    admin = make_api()
    login_with_mfa(admin, platform_admin)
    admin.post("/api/v1/admin/supervisors", {"organisation_name": "Regulator", "lead_full_name": "Meera Iyer",
                                              "lead_email": "meera@reg.example", "lead_password": "Lead-Examiner-77"})
    lead = make_api()
    sup_id = lead.post("/api/v1/auth/login", {"email": "meera@reg.example", "password": "Lead-Examiner-77"}) \
        .json()["me"]["memberships"][0]["organisation"]["id"]
    setup_mfa(lead)
    code = lead.post(f"/api/v1/organisations/{sup_id}/link-codes").json()["code"]
    assert code.startswith("CS-") and len(code) == 12

    ciso, org_id = entity(make_api, signup_body)
    assert ciso.post(f"/api/v1/organisations/{org_id}/link", {"code": "CS-AAAA-AAAA"}).status_code == 400
    linked = ciso.post(f"/api/v1/organisations/{org_id}/link", {"code": code.lower().replace("-", "")})
    assert linked.status_code == 201, linked.text
    assert linked.json()["organisation"]["name"] == "Regulator"
    # Single use.
    other, other_id = entity(make_api, signup_body, "c@c.example", "Bank C")
    assert other.post(f"/api/v1/organisations/{other_id}/link", {"code": code}).status_code == 400
    # Both sides see the link.
    assert [x["organisation"]["name"] for x in lead.get(f"/api/v1/organisations/{sup_id}/links").json()] == ["Bank A"]
    assert [x["organisation"]["name"] for x in ciso.get(f"/api/v1/organisations/{org_id}/links").json()] == ["Regulator"]


def test_entities_cannot_create_link_codes(make_api, signup_body):
    ciso, org_id = entity(make_api, signup_body)
    assert ciso.post(f"/api/v1/organisations/{org_id}/link-codes").status_code == 403
