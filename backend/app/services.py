"""Small helpers shared by several route modules."""
from .errors import ApiError
from .rules import OPEN_SUPPLIER_ORDER, low_stock_actions, stock_level


def change_stock(db, product_id, delta, reason, user_id=None, note=None):
    """Adds delta (can be negative) to a product's stock and logs the movement.

    Must be called inside a transaction. Stock can never go below zero.
    """
    row = db.execute("SELECT stock_qty FROM products WHERE id = ?", (product_id,)).fetchone()
    if row is None:
        raise ApiError(404, f"Product {product_id} not found")
    old = row["stock_qty"]
    new = old + delta
    if new < 0:
        raise ApiError(409, f"Not enough stock for product {product_id}", product_id=product_id)
    db.execute("UPDATE products SET stock_qty = ?, updated_at = datetime('now') WHERE id = ?", (new, product_id))
    db.execute(
        "INSERT INTO stock_movements (product_id, change_qty, old_qty, new_qty, reason, note, user_id) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        (product_id, delta, old, new, reason, note, user_id),
    )
    return new


def log_status(db, order_id, old, new, user_id=None, note=None):
    db.execute("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?", (new, order_id))
    db.execute(
        "INSERT INTO order_status_history (order_id, old_status, new_status, changed_by, note) VALUES (?, ?, ?, ?, ?)",
        (order_id, old, new, user_id, note),
    )


def open_order_product_ids(db):
    placeholders = ",".join("?" * len(OPEN_SUPPLIER_ORDER))
    rows = db.execute(
        f"SELECT DISTINCT soi.product_id FROM supplier_order_items soi "
        f"JOIN supplier_orders so ON so.id = soi.supplier_order_id "
        f"WHERE so.status IN ({placeholders}) AND soi.received_qty < soi.ordered_qty",
        OPEN_SUPPLIER_ORDER,
    ).fetchall()
    return {r["product_id"] for r in rows}


def stock_info(product, open_ids):
    """Adds stock level and DT-3 actions to a product row (dict)."""
    level = stock_level(product["stock_qty"], product["low_stock_threshold"])
    product["stock_level"] = level
    product["alert_actions"] = low_stock_actions(bool(product["is_active"]), level, product["id"] in open_ids)
    return product


def public_product(p):
    """What a customer may see (no thresholds or internal flags)."""
    return {
        "id": p["id"],
        "sku": p["sku"],
        "name": p["name"],
        "description": p["description"],
        "category_id": p["category_id"],
        "category": p.get("category_name"),
        "price": p["price"],
        "compatible_models": p["compatible_models"],
        "image_url": p["image_url"],
        "stock_qty": p["stock_qty"],
        "availability": "in_stock" if p["stock_qty"] > 0 else "out_of_stock",
    }
