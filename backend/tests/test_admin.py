from .conftest import paid_order, product_by_sku

NEW_PRODUCT = {"sku": "CASE-P8-GRN", "name": "Green Silicone Case", "category_id": 1, "price": 199.9,
               "compatible_models": "Google Pixel 8", "stock_qty": 10}


# ---------------------------------------------------------------- products & categories (UC-15, UC-16)
def test_create_and_update_product(client, admin):
    r = client.post("/api/admin/products", json=NEW_PRODUCT, headers=admin)
    assert r.status_code == 201
    product = r.json["product"]
    assert product["low_stock_threshold"] == 5 and product["stock_qty"] == 10
    r = client.patch(f"/api/admin/products/{product['id']}", json={"price": 179.9}, headers=admin)
    assert r.json["product"]["price"] == 179.9
    movements = client.get(f"/api/admin/inventory/{product['id']}/movements", headers=admin).json["movements"]
    assert movements[0]["reason"] == "adjustment" and movements[0]["new_qty"] == 10


def test_product_validation(client, admin):
    assert client.post("/api/admin/products", json={**NEW_PRODUCT, "price": 0}, headers=admin).status_code == 400
    assert client.post("/api/admin/products", json={**NEW_PRODUCT, "price": "NaN"}, headers=admin).status_code == 400
    assert client.post("/api/admin/products", json={**NEW_PRODUCT, "price": True}, headers=admin).status_code == 400
    assert client.post("/api/admin/products", json={**NEW_PRODUCT, "stock_qty": -1}, headers=admin).status_code == 400
    assert client.post("/api/admin/products", json={**NEW_PRODUCT, "category_id": 999}, headers=admin).status_code == 400
    client.post("/api/admin/products", json=NEW_PRODUCT, headers=admin)
    assert client.post("/api/admin/products", json=NEW_PRODUCT, headers=admin).status_code == 409


def test_stock_not_editable_through_product_update(app, client, admin):
    p = product_by_sku(app, "CB-C2C-1M")
    r = client.patch(f"/api/admin/products/{p['id']}", json={"stock_qty": 500}, headers=admin)
    assert r.status_code == 400


def test_category_rules(client, admin):
    r = client.post("/api/admin/categories", json={"name": "Smart Watch Bands"}, headers=admin)
    assert r.status_code == 201
    assert client.post("/api/admin/categories", json={"name": "smart watch bands"}, headers=admin).status_code == 409
    assert client.delete("/api/admin/categories/1", headers=admin).status_code == 409        # has products
    assert client.delete(f"/api/admin/categories/{r.json['category']['id']}", headers=admin).status_code == 200


# ---------------------------------------------------------------- inventory (UC-17)
def test_adjust_stock(app, client, admin):
    p = product_by_sku(app, "HD-RING-GRP")        # stock 5
    r = client.post(f"/api/admin/inventory/{p['id']}/adjust", json={"change": -2, "reason": "Damaged"}, headers=admin)
    assert r.json["product"]["stock_qty"] == 3
    r = client.post(f"/api/admin/inventory/{p['id']}/adjust", json={"new_quantity": 12, "reason": "Stock count"}, headers=admin)
    assert r.json["product"]["stock_qty"] == 12
    assert client.post(f"/api/admin/inventory/{p['id']}/adjust", json={"change": -50, "reason": "x"}, headers=admin).status_code == 400
    assert client.post(f"/api/admin/inventory/{p['id']}/adjust", json={"change": 1}, headers=admin).status_code == 400


# ---------------------------------------------------------------- DT-3 low stock, reduced rules R1-R6 (section 5.6)
def _alert(client, admin, product_id):
    alerts = client.get("/api/admin/alerts", headers=admin).json["alerts"]
    return next((a for a in alerts if a["product_id"] == product_id), None)


def test_dt3_r6_inactive_product_no_alert(app, client, admin):
    p = product_by_sku(app, "SP-UNI-CAM")         # stock 0
    client.post(f"/api/admin/products/{p['id']}/deactivate", headers=admin)
    assert _alert(client, admin, p["id"]) is None


def test_dt3_r1_stock_ok_no_alert(app, client, admin):
    assert _alert(client, admin, product_by_sku(app, "CB-C2C-1M")["id"]) is None


def test_dt3_r3_low_stock_suggests_order(app, client, admin):
    a = _alert(client, admin, product_by_sku(app, "CASE-S24-RUG")["id"])   # 4 <= 5
    assert a["alert"] == "LOW" and a["reorder_pending"] is False and a["suggested_action"] == "suggest_supplier_order"


def test_dt3_r5_out_of_stock_suggests_order(app, client, admin):
    a = _alert(client, admin, product_by_sku(app, "SP-UNI-CAM")["id"])
    assert a["alert"] == "OUT" and a["suggested_action"] == "suggest_supplier_order"


def test_dt3_r2_low_stock_reorder_pending(app, client, admin):
    p = product_by_sku(app, "CASE-S24-RUG")
    client.post("/api/admin/supplier-orders", json={"supplier_id": 3, "items": [{"product_id": p["id"], "quantity": 20}]},
                headers=admin)
    a = _alert(client, admin, p["id"])
    assert a["alert"] == "LOW" and a["reorder_pending"] is True and a["suggested_action"] == "reorder_pending"


def test_dt3_r4_out_of_stock_reorder_pending(app, client, admin):
    p = product_by_sku(app, "SP-UNI-CAM")         # stock 0
    client.post("/api/admin/supplier-orders", json={"supplier_id": 1, "items": [{"product_id": p["id"], "quantity": 30}]},
                headers=admin)
    a = _alert(client, admin, p["id"])
    assert a["alert"] == "OUT" and a["reorder_pending"] is True and a["suggested_action"] == "reorder_pending"


def test_alert_clears_after_delivery(app, client, admin):
    p = product_by_sku(app, "CASE-S24-RUG")       # stock 4, threshold 5
    oid = client.post("/api/admin/supplier-orders", json={"supplier_id": 3, "items": [{"product_id": p["id"], "quantity": 20}]},
                      headers=admin).json["supplier_order"]["id"]
    client.post(f"/api/admin/supplier-orders/{oid}/receive", json={"items": [{"product_id": p["id"], "received_qty": 20}]},
                headers=admin)
    assert _alert(client, admin, p["id"]) is None


def test_threshold_at_boundary(app, client, admin):
    p = product_by_sku(app, "HD-RING-GRP")        # stock 5, threshold 5 -> LOW
    assert _alert(client, admin, p["id"])["alert"] == "LOW"
    client.patch(f"/api/admin/inventory/{p['id']}/threshold", json={"low_stock_threshold": 4}, headers=admin)
    assert _alert(client, admin, p["id"]) is None


# ---------------------------------------------------------------- suppliers and supplier orders (UC-19 .. UC-21)
def test_supplier_crud(client, admin):
    body = {"company_name": "Galata Mobile Parts", "email": "buy@galata.example", "phone": "0212 000 00 00"}
    r = client.post("/api/admin/suppliers", json=body, headers=admin)
    assert r.status_code == 201
    assert client.post("/api/admin/suppliers", json=body, headers=admin).status_code == 409
    assert client.post("/api/admin/suppliers", json={**body, "company_name": "X", "email": "bad"}, headers=admin).status_code == 400
    sid = r.json["supplier"]["id"]
    assert client.post(f"/api/admin/suppliers/{sid}/deactivate", headers=admin).json["supplier"]["is_active"] is False


def test_supplier_order_flow_increases_stock(app, client, admin):
    p = product_by_sku(app, "PB-20K-PD")          # stock 2
    r = client.post("/api/admin/supplier-orders",
                    json={"supplier_id": 1, "expected_date": "2026-12-20", "items": [{"product_id": p["id"], "quantity": 10}]},
                    headers=admin)
    assert r.status_code == 201 and r.json["supplier_order"]["status"] == "Ordered"
    oid = r.json["supplier_order"]["id"]
    assert client.post(f"/api/admin/supplier-orders/{oid}/send", headers=admin).json["supplier_order"]["status"] == "Sent"

    r = client.post(f"/api/admin/supplier-orders/{oid}/receive",
                    json={"items": [{"product_id": p["id"], "received_qty": 4}]}, headers=admin)
    assert r.json["supplier_order"]["status"] == "Partially Received"
    assert product_by_sku(app, "PB-20K-PD")["stock_qty"] == 6

    bad = client.post(f"/api/admin/supplier-orders/{oid}/receive",
                      json={"items": [{"product_id": p["id"], "received_qty": 7}]}, headers=admin)
    assert bad.status_code == 400                 # only 6 left

    r = client.post(f"/api/admin/supplier-orders/{oid}/receive",
                    json={"items": [{"product_id": p["id"], "received_qty": 6}]}, headers=admin)
    assert r.json["supplier_order"]["status"] == "Received"
    assert product_by_sku(app, "PB-20K-PD")["stock_qty"] == 12
    reasons = [m["reason"] for m in client.get(f"/api/admin/inventory/{p['id']}/movements", headers=admin).json["movements"]]
    assert reasons.count("supplier_delivery") == 2


def test_one_open_supplier_order_per_product(app, client, admin):
    p = product_by_sku(app, "SP-S24-PRV")
    body = {"supplier_id": 1, "items": [{"product_id": p["id"], "quantity": 5}]}
    assert client.post("/api/admin/supplier-orders", json=body, headers=admin).status_code == 201
    assert client.post("/api/admin/supplier-orders", json=body, headers=admin).status_code == 409


def test_supplier_order_cancel_rules(app, client, admin):
    p = product_by_sku(app, "SP-S24-PRV")
    oid = client.post("/api/admin/supplier-orders", json={"supplier_id": 1, "items": [{"product_id": p["id"], "quantity": 5}]},
                      headers=admin).json["supplier_order"]["id"]
    assert client.post("/api/admin/suppliers/1/deactivate", headers=admin).status_code == 409      # open order
    assert client.post(f"/api/admin/supplier-orders/{oid}/cancel", headers=admin).json["supplier_order"]["status"] == "Cancelled"
    assert client.post(f"/api/admin/supplier-orders/{oid}/receive",
                       json={"items": [{"product_id": p["id"], "received_qty": 1}]}, headers=admin).status_code == 409


def test_inactive_supplier_cannot_get_orders(app, client, admin):
    client.post("/api/admin/suppliers/2/deactivate", headers=admin)
    p = product_by_sku(app, "SP-S24-PRV")
    r = client.post("/api/admin/supplier-orders", json={"supplier_id": 2, "items": [{"product_id": p["id"], "quantity": 5}]},
                    headers=admin)
    assert r.status_code == 409


# ---------------------------------------------------------------- admin orders (UC-22)
def test_admin_cancel_restores_stock(app, client, customer, admin):
    p = product_by_sku(app, "CB-C2C-1M")
    order = paid_order(client, customer, p["id"], 3)
    assert product_by_sku(app, "CB-C2C-1M")["stock_qty"] == p["stock_qty"] - 3
    r = client.post(f"/api/admin/orders/{order['id']}/cancel", json={"reason": "Customer called"}, headers=admin)
    assert r.status_code == 200 and r.json["order"]["status"] == "Cancelled"
    assert product_by_sku(app, "CB-C2C-1M")["stock_qty"] == p["stock_qty"]


def test_cannot_cancel_shipped_order(app, client, customer, staff, admin):
    order = paid_order(client, customer, product_by_sku(app, "CB-C2C-1M")["id"])
    client.post(f"/api/staff/orders/{order['id']}/start", headers=staff)
    for status in ("Ready for Dispatch", "Shipped"):
        client.patch(f"/api/staff/orders/{order['id']}/status", json={"status": status}, headers=staff)
    r = client.post(f"/api/admin/orders/{order['id']}/cancel", json={"reason": "late"}, headers=admin)
    assert r.status_code == 409


def test_staff_cannot_cancel(app, client, customer, staff):
    order = paid_order(client, customer, product_by_sku(app, "CB-C2C-1M")["id"])
    assert client.post(f"/api/admin/orders/{order['id']}/cancel", json={"reason": "x"}, headers=staff).status_code == 403


def test_admin_order_search(app, client, customer, admin):
    order = paid_order(client, customer, product_by_sku(app, "CB-C2C-1M")["id"])
    rows = client.get("/api/admin/orders?status=Confirmed&q=demo", headers=admin).json["orders"]
    assert [o["id"] for o in rows] == [order["id"]]
    assert client.get("/api/admin/orders?status=Lost", headers=admin).status_code == 400


# ---------------------------------------------------------------- reports and dashboard (UC-23)
def test_sales_report(app, client, customer, admin):
    p = product_by_sku(app, "CB-C2C-1M")
    paid_order(client, customer, p["id"], 2)
    paid_order(client, customer, p["id"], 1)
    r = client.get("/api/admin/reports/sales", headers=admin).json
    assert r["orders"] == 2 and r["items_sold"] == 3
    assert r["revenue"] == round(3 * p["price"], 2)
    assert r["best_sellers"][0]["product_id"] == p["id"]
    csv = client.get("/api/admin/reports/sales?format=csv", headers=admin)
    assert csv.mimetype == "text/csv" and csv.data.decode().startswith("day,orders,revenue")
    assert client.get("/api/admin/reports/sales?from=2026-13", headers=admin).status_code == 400


def test_cancelled_orders_not_counted_as_sales(app, client, customer, admin):
    order = paid_order(client, customer, product_by_sku(app, "CB-C2C-1M")["id"])
    client.post(f"/api/admin/orders/{order['id']}/cancel", json={"reason": "test"}, headers=admin)
    assert client.get("/api/admin/reports/sales", headers=admin).json["orders"] == 0


def test_stock_report_and_dashboard(app, client, admin):
    r = client.get("/api/admin/reports/stock", headers=admin).json
    assert len(r["products"]) == 20 and r["low_or_out"] >= 4
    d = client.get("/api/admin/dashboard", headers=admin).json
    assert d["out_of_stock_products"] == 1 and d["active_products"] == 20
    assert client.get("/api/admin/reports/supplier-orders?format=csv", headers=admin).mimetype == "text/csv"


# ---------------------------------------------------------------- data integrity
def test_stock_never_negative_in_database(app):
    import sqlite3
    from app.db import _connect
    conn = _connect(app.config["DATABASE"])
    try:
        conn.execute("UPDATE products SET stock_qty = -1 WHERE id = 1")
        raised = False
    except sqlite3.IntegrityError:
        raised = True
    conn.close()
    assert raised


def test_unknown_route_returns_json(client):
    r = client.get("/api/does-not-exist")
    assert r.status_code == 404 and "error" in r.json
