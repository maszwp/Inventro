from .conftest import paid_order, product_by_sku, set_stock


def _checkout(client, headers, product_id, quantity=1):
    client.delete("/api/cart", headers=headers)
    client.post("/api/cart/items", json={"product_id": product_id, "quantity": quantity}, headers=headers)
    return client.post("/api/orders", json={}, headers=headers)


# ---------------------------------------------------------------- DT-2 checkout, reduced rules R1-R5 (section 5.6)
def test_dt2_r5_not_logged_in(client):
    assert client.post("/api/orders", json={}).status_code == 401


def test_dt2_r4_empty_cart(client, customer):
    r = client.post("/api/orders", json={}, headers=customer)
    assert r.status_code == 400 and "empty" in r.json["error"].lower()


def test_dt2_r3_not_enough_stock(app, client, customer):
    p = product_by_sku(app, "CB-C2L-1M")
    client.post("/api/cart/items", json={"product_id": p["id"], "quantity": 3}, headers=customer)
    set_stock(app, "CB-C2L-1M", 1)                 # someone else bought it meanwhile
    r = client.post("/api/orders", json={}, headers=customer)
    assert r.status_code == 409 and r.json["unavailable_items"][0]["product_id"] == p["id"]


def test_dt2_r2_payment_failed_no_stock_change(app, client, customer):
    p = product_by_sku(app, "HD-CAR-VENT")
    order = _checkout(client, customer, p["id"], 2).json["order"]
    r = client.post(f"/api/orders/{order['id']}/pay", json={"simulate": "fail"}, headers=customer)
    assert r.status_code == 200
    assert r.json["payment"]["result"] == "failed" and r.json["order"]["status"] == "Payment Failed"
    assert product_by_sku(app, "HD-CAR-VENT")["stock_qty"] == p["stock_qty"]
    assert client.get("/api/cart", headers=customer).json["cart"]["item_count"] == 2   # cart kept for retry


def test_dt2_r1_payment_success(app, client, customer):
    p = product_by_sku(app, "HD-CAR-VENT")
    order = _checkout(client, customer, p["id"], 2).json["order"]
    assert order["status"] == "Pending Payment" and order["total_amount"] == round(2 * p["price"], 2)
    r = client.post(f"/api/orders/{order['id']}/pay", json={}, headers=customer)
    assert r.json["order"]["status"] == "Confirmed"
    assert product_by_sku(app, "HD-CAR-VENT")["stock_qty"] == p["stock_qty"] - 2
    assert client.get("/api/cart", headers=customer).json["cart"]["items"] == []


def test_retry_after_failed_payment(client, customer, app):
    p = product_by_sku(app, "CB-C2C-1M")
    order = _checkout(client, customer, p["id"]).json["order"]
    client.post(f"/api/orders/{order['id']}/pay", json={"simulate": "fail"}, headers=customer)
    r = client.post(f"/api/orders/{order['id']}/pay", json={"simulate": "success"}, headers=customer)
    assert r.json["order"]["status"] == "Confirmed"
    history = [h["new_status"] for h in r.json["order"]["status_history"]]
    assert history == ["Pending Payment", "Payment Failed", "Pending Payment", "Confirmed"]
    assert len(r.json["order"]["payments"]) == 2


def test_stock_rechecked_at_payment(app, client, customer):
    p = product_by_sku(app, "PB-20K-PD")          # stock 2
    order = _checkout(client, customer, p["id"], 2).json["order"]
    set_stock(app, "PB-20K-PD", 1)
    r = client.post(f"/api/orders/{order['id']}/pay", json={}, headers=customer)
    assert r.status_code == 409
    assert product_by_sku(app, "PB-20K-PD")["stock_qty"] == 1
    assert client.get(f"/api/orders/{order['id']}", headers=customer).json["order"]["status"] == "Cancelled"


def test_cannot_pay_twice(app, client, customer):
    order = paid_order(client, customer, product_by_sku(app, "CB-C2C-1M")["id"])
    assert client.post(f"/api/orders/{order['id']}/pay", json={}, headers=customer).status_code == 409


def test_order_snapshot_keeps_price(app, client, customer, admin):
    p = product_by_sku(app, "CB-C2C-1M")
    order = paid_order(client, customer, p["id"])
    client.patch(f"/api/admin/products/{p['id']}", json={"price": 999}, headers=admin)
    item = client.get(f"/api/orders/{order['id']}", headers=customer).json["order"]["items"][0]
    assert item["unit_price"] == p["price"]


def test_customer_sees_only_own_orders(app, client, customer):
    order = paid_order(client, customer, product_by_sku(app, "CB-C2C-1M")["id"])
    client.post("/api/auth/register", json={"full_name": "Other", "email": "other@example.com", "password": "Other12345"})
    other = {"Authorization": "Bearer " + client.post(
        "/api/auth/login", json={"email": "other@example.com", "password": "Other12345"}).json["token"]}
    assert client.get(f"/api/orders/{order['id']}", headers=other).status_code == 404
    assert client.get("/api/orders", headers=other).json["orders"] == []


def test_tracking(app, client, customer):
    order = paid_order(client, customer, product_by_sku(app, "CB-C2C-1M")["id"])
    r = client.get(f"/api/orders/{order['id']}/tracking", headers=customer).json
    assert r["current_status"] == "Confirmed" and r["timeline"][-1]["status"] == "Confirmed"


# ---------------------------------------------------------------- staff fulfilment (UC-12 .. UC-14)
def test_full_lifecycle(app, client, customer, staff):
    order = paid_order(client, customer, product_by_sku(app, "CB-C2C-1M")["id"])
    queue = client.get("/api/staff/orders", headers=staff).json["orders"]
    assert any(o["id"] == order["id"] for o in queue)
    assert client.post(f"/api/staff/orders/{order['id']}/start", headers=staff).json["order"]["status"] == "Preparing"
    for status in ("Ready for Dispatch", "Shipped", "Delivered"):
        r = client.patch(f"/api/staff/orders/{order['id']}/status", json={"status": status}, headers=staff)
        assert r.status_code == 200 and r.json["order"]["status"] == status
    assert client.get(f"/api/orders/{order['id']}/tracking", headers=customer).json["current_status"] == "Delivered"


def test_staff_cannot_skip_a_step(app, client, customer, staff):
    order = paid_order(client, customer, product_by_sku(app, "CB-C2C-1M")["id"])
    r = client.patch(f"/api/staff/orders/{order['id']}/status", json={"status": "Shipped"}, headers=staff)
    assert r.status_code == 409 and r.json["allowed_next"] == ["Preparing"]


def test_staff_cannot_touch_unpaid_order(app, client, customer, staff):
    order = _checkout(client, customer, product_by_sku(app, "CB-C2C-1M")["id"]).json["order"]
    assert client.post(f"/api/staff/orders/{order['id']}/start", headers=staff).status_code == 409


def test_admin_can_use_staff_endpoints(client, admin):
    assert client.get("/api/staff/orders", headers=admin).status_code == 200


def test_double_click_reuses_pending_order(app, client, customer):
    p = product_by_sku(app, "CB-C2C-1M")
    first = _checkout(client, customer, p["id"])
    second = client.post("/api/orders", json={}, headers=customer)
    assert first.status_code == 201 and second.status_code == 200
    assert second.json["order"]["id"] == first.json["order"]["id"] and second.json["reused_pending_order"] is True


def test_new_checkout_cancels_old_unpaid_order(app, client, customer):
    a = product_by_sku(app, "CB-C2C-1M")
    b = product_by_sku(app, "HD-CAR-VENT")
    old = _checkout(client, customer, a["id"]).json["order"]
    client.post(f"/api/orders/{old['id']}/pay", json={"simulate": "fail"}, headers=customer)
    client.post("/api/cart/items", json={"product_id": b["id"]}, headers=customer)
    new = client.post("/api/orders", json={}, headers=customer).json["order"]
    assert new["id"] != old["id"]
    assert client.get(f"/api/orders/{old['id']}", headers=customer).json["order"]["status"] == "Cancelled"


def test_payment_keeps_items_added_later(app, client, customer):
    a = product_by_sku(app, "CB-C2C-1M")
    b = product_by_sku(app, "HD-CAR-VENT")
    order = _checkout(client, customer, a["id"]).json["order"]
    client.post("/api/cart/items", json={"product_id": b["id"]}, headers=customer)   # added in another tab
    client.post(f"/api/orders/{order['id']}/pay", json={}, headers=customer)
    items = client.get("/api/cart", headers=customer).json["cart"]["items"]
    assert [i["product_id"] for i in items] == [b["id"]]


def test_checkout_needs_address(client):
    client.post("/api/auth/register", json={"full_name": "No Address", "email": "na@example.com", "password": "Secret123"})
    h = {"Authorization": "Bearer " + client.post(
        "/api/auth/login", json={"email": "na@example.com", "password": "Secret123"}).json["token"]}
    client.post("/api/cart/items", json={"product_id": 1}, headers=h)
    r = client.post("/api/orders", json={}, headers=h)
    assert r.status_code == 400 and r.json["field"] == "delivery_address"
    r = client.post("/api/orders", json={"delivery_address": "Sisli, Istanbul", "contact_phone": "0555 000 00 00"}, headers=h)
    assert r.status_code == 201


def test_two_customers_cannot_buy_the_last_item(app, client, customer):
    """Both customers pay for the last item at the same moment: exactly one succeeds."""
    import threading
    from .conftest import login
    client.post("/api/auth/register", json={"full_name": "Second", "email": "second@example.com",
                                            "password": "Second123", "address": "Kadikoy", "phone": "0555"})
    second = login(client, "second@example.com", "Second123")
    p = product_by_sku(app, "CB-C2C-1M")
    set_stock(app, "CB-C2C-1M", 1)
    orders = [_checkout(client, h, p["id"]).json["order"]["id"] for h in (customer, second)]
    results = []

    def pay(headers, order_id):
        c = app.test_client()                     # one client (and connection) per thread
        results.append(c.post(f"/api/orders/{order_id}/pay", json={}, headers=headers).status_code)

    threads = [threading.Thread(target=pay, args=(h, o)) for h, o in zip((customer, second), orders)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(results) == [200, 409]
    assert product_by_sku(app, "CB-C2C-1M")["stock_qty"] == 0
