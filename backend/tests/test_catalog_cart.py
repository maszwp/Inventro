from .conftest import product_by_sku


def test_categories_and_products(client):
    cats = client.get("/api/categories").json["categories"]
    assert len(cats) == 6
    r = client.get("/api/products?page_size=100").json
    assert r["total"] == 20 and len(r["products"]) == 20
    assert all("low_stock_threshold" not in p for p in r["products"])


def test_search_and_filter(client):
    r = client.get("/api/products?q=iphone 15").json
    assert r["total"] >= 3
    cases = [c for c in client.get("/api/categories").json["categories"] if c["name"] == "Phone Cases"][0]
    r = client.get(f"/api/products?category_id={cases['id']}").json
    assert r["total"] == 4 and all(p["category"] == "Phone Cases" for p in r["products"])
    assert client.get("/api/products?category_id=abc").status_code == 400


def test_out_of_stock_product_is_marked(app, client):
    p = product_by_sku(app, "SP-UNI-CAM")
    assert client.get(f"/api/products/{p['id']}").json["product"]["availability"] == "out_of_stock"


def test_inactive_product_hidden(app, client, admin):
    p = product_by_sku(app, "CASE-IP15-CLR")
    client.post(f"/api/admin/products/{p['id']}/deactivate", headers=admin)
    assert client.get(f"/api/products/{p['id']}").status_code == 404
    assert client.get("/api/products?page_size=100").json["total"] == 19


def test_cart_add_update_remove(app, client, customer):
    p = product_by_sku(app, "CB-C2C-1M")
    r = client.post("/api/cart/items", json={"product_id": p["id"], "quantity": 2}, headers=customer)
    assert r.status_code == 201 and r.json["cart"]["total"] == round(2 * p["price"], 2)
    r = client.patch(f"/api/cart/items/{p['id']}", json={"quantity": 3}, headers=customer)
    assert r.json["cart"]["item_count"] == 3
    r = client.patch(f"/api/cart/items/{p['id']}", json={"quantity": 0}, headers=customer)
    assert r.json["cart"]["items"] == []


def test_cart_quantity_limited_to_stock(app, client, customer):
    p = product_by_sku(app, "PB-20K-PD")          # stock 2
    r = client.post("/api/cart/items", json={"product_id": p["id"], "quantity": 5}, headers=customer)
    assert r.status_code == 201
    assert r.json["cart"]["items"][0]["quantity"] == 2 and "warning" in r.json


def test_cannot_add_out_of_stock(app, client, customer):
    p = product_by_sku(app, "SP-UNI-CAM")         # stock 0
    assert client.post("/api/cart/items", json={"product_id": p["id"]}, headers=customer).status_code == 409


def test_cart_needs_customer(client, staff):
    assert client.get("/api/cart").status_code == 401
    assert client.get("/api/cart", headers=staff).status_code == 403


def test_bad_input_is_rejected(client, customer):
    assert client.post("/api/cart/items", json={"product_id": "x"}, headers=customer).status_code == 400
    assert client.post("/api/cart/items", data="not json", headers={**customer, "Content-Type": "application/json"}).status_code == 400
