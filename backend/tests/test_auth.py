import itertools

import pytest

from app.rules import check_registration

from .conftest import login

VALID = {"full_name": "Ayse Yilmaz", "email": "ayse@example.com", "password": "Secret123", "phone": "0555 111 22 33"}


# ---------------------------------------------------------------- DT-1, all 16 rules of the complete table
@pytest.mark.parametrize("c1,c2,c3,c4", list(itertools.product([True, False], repeat=4)))
def test_dt1_complete_table(c1, c2, c3, c4):
    data = {
        "full_name": "Test User" if c1 else "",
        "email": "user@example.com" if c2 else "user-at-example",
        "password": "Secret123" if c4 else "short",
    }
    result = check_registration(data, lambda _email: c3)
    if not c1:
        expected = "Please fill in all required fields"              # A2
    elif not c2:
        expected = "The e-mail address format is not valid"           # A3
    elif c3:
        expected = "This e-mail address is already registered"        # A4
    elif not c4:
        expected = "Password must be at least 8 characters and contain letters and digits"  # A5
    else:
        expected = None                                               # A1
    assert (result[1] if result else None) == expected


# ---------------------------------------------------------------- DT-1 reduced rules (R1-R5 of section 5.6) through the API
def test_dt1_r2_all_checks_pass(client):
    r = client.post("/api/auth/register", json=VALID)
    assert r.status_code == 201
    assert r.json["user"]["role"] == "customer"
    assert "password_hash" not in r.json["user"]


def test_dt1_r5_missing_required_field(client):
    r = client.post("/api/auth/register", json={**VALID, "full_name": " "})
    assert r.status_code == 400 and r.json["field"] == "full_name"


def test_dt1_r4_invalid_email_format(client):
    r = client.post("/api/auth/register", json={**VALID, "email": "ayse.example.com"})
    assert r.status_code == 400 and r.json["field"] == "email"


def test_dt1_r1_email_already_registered(client):
    client.post("/api/auth/register", json=VALID)
    r = client.post("/api/auth/register", json={**VALID, "email": "AYSE@example.com"})
    assert r.status_code == 409


def test_dt1_r3_weak_password(client):
    r = client.post("/api/auth/register", json={**VALID, "password": "onlyletters"})
    assert r.status_code == 400 and r.json["field"] == "password"


def test_password_is_hashed(app, client):
    client.post("/api/auth/register", json=VALID)
    from app.db import _connect
    conn = _connect(app.config["DATABASE"])
    stored = conn.execute("SELECT password_hash FROM users WHERE email = ?", (VALID["email"],)).fetchone()[0]
    conn.close()
    assert stored != VALID["password"] and len(stored) > 30


# ---------------------------------------------------------------- login / logout / roles
def test_login_and_me(client):
    client.post("/api/auth/register", json=VALID)
    headers = login(client, VALID["email"], VALID["password"])
    r = client.get("/api/auth/me", headers=headers)
    assert r.status_code == 200 and r.json["user"]["email"] == VALID["email"]


def test_login_errors_are_generic(client):
    wrong_password = client.post("/api/auth/login", json={"email": "customer@store.test", "password": "nope12345"})
    unknown_user = client.post("/api/auth/login", json={"email": "nobody@store.test", "password": "nope12345"})
    assert wrong_password.status_code == unknown_user.status_code == 401
    assert wrong_password.json["error"] == unknown_user.json["error"]


def test_logout_ends_session(client, customer):
    assert client.post("/api/auth/logout", headers=customer).status_code == 200
    assert client.get("/api/auth/me", headers=customer).status_code == 401


def test_expired_token_is_rejected(app, client, customer):
    from app.db import _connect
    conn = _connect(app.config["DATABASE"])
    conn.execute("UPDATE sessions SET expires_at = '2000-01-01 00:00:00'")
    conn.close()
    assert client.get("/api/auth/me", headers=customer).status_code == 401


def test_role_checks(client, customer, staff):
    assert client.get("/api/admin/products").status_code == 401
    assert client.get("/api/admin/products", headers=customer).status_code == 403
    assert client.get("/api/admin/products", headers=staff).status_code == 403
    assert client.get("/api/staff/orders", headers=customer).status_code == 403


def test_update_profile(client, customer):
    r = client.put("/api/auth/me", json={"address": "Besiktas, Istanbul"}, headers=customer)
    assert r.status_code == 200 and r.json["user"]["address"] == "Besiktas, Istanbul"
