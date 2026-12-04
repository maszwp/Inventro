"""UC-06 Manage Shopping Cart, includes UC-08 Check Stock Availability (DFD 3.1, 3.2)."""
from flask import Blueprint, jsonify

from ..auth import current_user, roles_required
from ..db import get_db, query_all, query_one
from ..errors import ApiError
from ..validators import integer, json_body

bp = Blueprint("cart", __name__, url_prefix="/api/cart")


def cart_id_for(customer_id):
    db = get_db()
    row = db.execute("SELECT id FROM carts WHERE customer_id = ?", (customer_id,)).fetchone()
    if row:
        return row["id"]
    return db.execute("INSERT INTO carts (customer_id) VALUES (?)", (customer_id,)).lastrowid


def cart_summary(customer_id):
    cid = cart_id_for(customer_id)
    rows = query_all(
        "SELECT ci.product_id, ci.quantity, p.name, p.sku, p.price, p.stock_qty, p.is_active, p.image_url "
        "FROM cart_items ci JOIN products p ON p.id = ci.product_id WHERE ci.cart_id = ? ORDER BY p.name",
        (cid,),
    )
    items, total = [], 0.0
    for r in rows:
        subtotal = round(r["price"] * r["quantity"], 2)
        available = bool(r["is_active"]) and r["stock_qty"] >= r["quantity"]
        items.append({
            "product_id": r["product_id"],
            "name": r["name"],
            "sku": r["sku"],
            "image_url": r["image_url"],
            "unit_price": r["price"],
            "quantity": r["quantity"],
            "subtotal": subtotal,
            "stock_qty": r["stock_qty"] if r["is_active"] else 0,
            "available": available,
        })
        total += subtotal
    return {"items": items, "item_count": sum(i["quantity"] for i in items), "total": round(total, 2)}


def check_stock(items):
    """UC-08: returns the cart items that cannot be bought right now."""
    return [
        {"product_id": i["product_id"], "name": i["name"], "requested": i["quantity"], "available": i["stock_qty"]}
        for i in items if not i["available"]
    ]


def _product_for_cart(product_id):
    product = query_one("SELECT id, name, stock_qty, is_active FROM products WHERE id = ?", (product_id,))
    if product is None or not product["is_active"]:
        raise ApiError(404, "Product not available")
    if product["stock_qty"] <= 0:
        raise ApiError(409, f"'{product['name']}' is out of stock")
    return product


def _touch(cid):
    get_db().execute("UPDATE carts SET updated_at = datetime('now') WHERE id = ?", (cid,))


@bp.get("")
@roles_required("customer")
def view_cart():
    return jsonify({"cart": cart_summary(current_user()["id"])})


@bp.post("/items")
@roles_required("customer")
def add_item():
    data = json_body()
    product_id = integer(data, "product_id", minimum=1)
    quantity = integer(data, "quantity", required=False, minimum=1, maximum=1000) or 1
    product = _product_for_cart(product_id)

    db = get_db()
    cid = cart_id_for(current_user()["id"])
    row = db.execute("SELECT quantity FROM cart_items WHERE cart_id = ? AND product_id = ?", (cid, product_id)).fetchone()
    wanted = quantity + (row["quantity"] if row else 0)
    final = min(wanted, product["stock_qty"])
    db.execute(
        "INSERT INTO cart_items (cart_id, product_id, quantity) VALUES (?, ?, ?) "
        "ON CONFLICT(cart_id, product_id) DO UPDATE SET quantity = excluded.quantity",
        (cid, product_id, final),
    )
    _touch(cid)
    body = {"cart": cart_summary(current_user()["id"])}
    if final < wanted:
        body["warning"] = f"Only {product['stock_qty']} in stock; quantity was limited to {final}"
    return jsonify(body), 201


@bp.patch("/items/<int:product_id>")
@roles_required("customer")
def update_item(product_id):
    data = json_body()
    quantity = integer(data, "quantity", minimum=0, maximum=1000)
    db = get_db()
    cid = cart_id_for(current_user()["id"])
    if db.execute("SELECT 1 FROM cart_items WHERE cart_id = ? AND product_id = ?", (cid, product_id)).fetchone() is None:
        raise ApiError(404, "This product is not in your cart")

    body = {}
    if quantity == 0:
        db.execute("DELETE FROM cart_items WHERE cart_id = ? AND product_id = ?", (cid, product_id))
    else:
        product = _product_for_cart(product_id)
        final = min(quantity, product["stock_qty"])
        if final < quantity:
            body["warning"] = f"Only {product['stock_qty']} in stock; quantity was limited to {final}"
        db.execute("UPDATE cart_items SET quantity = ? WHERE cart_id = ? AND product_id = ?", (final, cid, product_id))
    _touch(cid)
    body["cart"] = cart_summary(current_user()["id"])
    return jsonify(body)


@bp.delete("/items/<int:product_id>")
@roles_required("customer")
def remove_item(product_id):
    cid = cart_id_for(current_user()["id"])
    get_db().execute("DELETE FROM cart_items WHERE cart_id = ? AND product_id = ?", (cid, product_id))
    _touch(cid)
    return jsonify({"cart": cart_summary(current_user()["id"])})


@bp.delete("")
@roles_required("customer")
def clear_cart():
    cid = cart_id_for(current_user()["id"])
    get_db().execute("DELETE FROM cart_items WHERE cart_id = ?", (cid,))
    _touch(cid)
    return jsonify({"cart": cart_summary(current_user()["id"])})
