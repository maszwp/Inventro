"""UC-17 Manage Inventory, UC-18 View Low-Stock Alerts (DFD 6.1, 6.2, decision table DT-3)."""
from flask import Blueprint, jsonify, request

from ..auth import current_user, roles_required
from ..db import get_db, query_all, query_one, transaction
from ..errors import ApiError
from ..rules import OPEN_SUPPLIER_ORDER, OUT_OF_STOCK_ALERT, REORDER_PENDING, SUGGEST_ORDER
from ..services import change_stock, open_order_product_ids, stock_info
from ..validators import integer, json_body, text

bp = Blueprint("admin_inventory", __name__, url_prefix="/api/admin")

INVENTORY_SQL = (
    "SELECT p.id, p.sku, p.name, p.category_id, c.name AS category_name, p.price, p.stock_qty, "
    "       p.low_stock_threshold, p.is_active "
    "FROM products p JOIN categories c ON c.id = p.category_id"
)


def _inventory_row(product_id):
    row = query_one(INVENTORY_SQL + " WHERE p.id = ?", (product_id,))
    if row is None:
        raise ApiError(404, "Product not found")
    row["is_active"] = bool(row["is_active"])
    return stock_info(row, open_order_product_ids(get_db()))


@bp.get("/inventory")
@roles_required("admin")
def inventory():
    rows = query_all(INVENTORY_SQL + " ORDER BY p.name COLLATE NOCASE")
    open_ids = open_order_product_ids(get_db())
    level = request.args.get("level")              # OK | LOW | OUT
    result = []
    for r in rows:
        r["is_active"] = bool(r["is_active"])
        stock_info(r, open_ids)
        if not level or r["stock_level"] == level.upper():
            result.append(r)
    return jsonify({"inventory": result})


@bp.post("/inventory/<int:product_id>/adjust")
@roles_required("admin")
def adjust(product_id):
    """Body: {"new_quantity": 40, "reason": "Stock count"}  or  {"change": -2, "reason": "Damaged"}"""
    data = json_body()
    reason = text(data, "reason", max_len=200)
    if ("new_quantity" in data) == ("change" in data):
        raise ApiError(400, "Send either 'new_quantity' or 'change'")
    with transaction() as db:
        row = db.execute("SELECT stock_qty FROM products WHERE id = ?", (product_id,)).fetchone()
        if row is None:
            raise ApiError(404, "Product not found")
        if "new_quantity" in data:
            delta = integer(data, "new_quantity", minimum=0, maximum=1_000_000) - row["stock_qty"]
        else:
            delta = integer(data, "change", minimum=-1_000_000, maximum=1_000_000)
            if row["stock_qty"] + delta < 0:
                raise ApiError(400, "Stock cannot be negative", current_stock=row["stock_qty"])
        if delta != 0:
            change_stock(db, product_id, delta, "adjustment", current_user()["id"], reason)
    return jsonify({"product": _inventory_row(product_id)})


@bp.patch("/inventory/<int:product_id>/threshold")
@roles_required("admin")
def set_threshold(product_id):
    data = json_body()
    threshold = integer(data, "low_stock_threshold", minimum=0, maximum=100000)
    _inventory_row(product_id)
    get_db().execute("UPDATE products SET low_stock_threshold = ?, updated_at = datetime('now') WHERE id = ?",
                     (threshold, product_id))
    return jsonify({"product": _inventory_row(product_id)})


@bp.get("/inventory/<int:product_id>/movements")
@roles_required("admin")
def movements(product_id):
    _inventory_row(product_id)
    rows = query_all(
        "SELECT m.change_qty, m.old_qty, m.new_qty, m.reason, m.note, m.created_at, u.full_name AS changed_by "
        "FROM stock_movements m LEFT JOIN users u ON u.id = m.user_id WHERE m.product_id = ? ORDER BY m.id DESC",
        (product_id,),
    )
    return jsonify({"movements": rows})


@bp.get("/alerts")
@roles_required("admin")
def low_stock_alerts():
    """Active products at or below their threshold, evaluated with DT-3."""
    db = get_db()
    open_ids = open_order_product_ids(db)
    rows = query_all(INVENTORY_SQL + " WHERE p.is_active = 1 AND p.stock_qty <= p.low_stock_threshold "
                                     "ORDER BY p.stock_qty ASC, p.name")
    marks = ",".join("?" * len(OPEN_SUPPLIER_ORDER))
    alerts = []
    for r in rows:
        r["is_active"] = True
        stock_info(r, open_ids)
        out = OUT_OF_STOCK_ALERT in r["alert_actions"]
        pending = REORDER_PENDING in r["alert_actions"]
        alerts.append({
            "product_id": r["id"],
            "sku": r["sku"],
            "name": r["name"],
            "category_name": r["category_name"],
            "stock_qty": r["stock_qty"],
            "low_stock_threshold": r["low_stock_threshold"],
            "alert": "OUT" if out else "LOW",
            "message": "Out of stock" if out else "Low stock",
            "reorder_pending": pending,
            "open_supplier_orders": [x["id"] for x in query_all(
                f"SELECT DISTINCT so.id FROM supplier_orders so JOIN supplier_order_items soi ON soi.supplier_order_id = so.id "
                f"WHERE soi.product_id = ? AND so.status IN ({marks}) AND soi.received_qty < soi.ordered_qty",
                [r["id"], *OPEN_SUPPLIER_ORDER])],
            "suggested_action": REORDER_PENDING if pending else SUGGEST_ORDER,
        })
    return jsonify({"alerts": alerts, "count": len(alerts)})
