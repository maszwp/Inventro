import pytest

from app import create_app
from app.seed import seed


@pytest.fixture
def app(tmp_path):
    db_path = tmp_path / "test.db"
    app = create_app({"TESTING": True, "DATABASE": str(db_path)})
    seed(str(db_path))
    return app


@pytest.fixture
def client(app):
    return app.test_client()


def login(client, email, password):
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.json
    return {"Authorization": "Bearer " + r.json["token"]}


@pytest.fixture
def customer(client):
    return login(client, "customer@store.test", "Customer123")


@pytest.fixture
def staff(client):
    return login(client, "staff@store.test", "Staff12345")


@pytest.fixture
def admin(client):
    return login(client, "admin@store.test", "Admin12345")


def product_by_sku(app, sku):
    from app.db import _connect
    conn = _connect(app.config["DATABASE"])
    row = dict(conn.execute("SELECT * FROM products WHERE sku = ?", (sku,)).fetchone())
    conn.close()
    return row


def set_stock(app, sku, qty):
    from app.db import _connect
    conn = _connect(app.config["DATABASE"])
    conn.execute("UPDATE products SET stock_qty = ? WHERE sku = ?", (qty, sku))
    conn.close()


def paid_order(client, headers, product_id, quantity=1):
    """Creates a confirmed order and returns it."""
    client.delete("/api/cart", headers=headers)
    assert client.post("/api/cart/items", json={"product_id": product_id, "quantity": quantity}, headers=headers).status_code == 201
    order = client.post("/api/orders", json={}, headers=headers).json["order"]
    r = client.post(f"/api/orders/{order['id']}/pay", json={}, headers=headers)
    assert r.status_code == 200 and r.json["order"]["status"] == "Confirmed", r.json
    return r.json["order"]
