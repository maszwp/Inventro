"""UC-19 Manage Suppliers, UC-20 Place Supplier Order, UC-21 Receive Supplier Order (DFD 6.3 - 6.5)."""
import sqlite3

from flask import Blueprint, jsonify, request

from ..auth import current_user, roles_required
from ..db import get_db, query_all, query_one, transaction
from ..errors import ApiError
from ..rules import OPEN_SUPPLIER_ORDER
from ..services import change_stock
from ..validators import integer, iso_date, json_body, text, valid_email

bp = Blueprint("admin_suppliers", __name__, url_prefix="/api/admin")


# ------------------------------------------------------------------ suppliers
def _supplier(supplier_id):
    row = query_one("SELECT * FROM suppliers WHERE id = ?", (supplier_id,))
    if row is None:
        raise ApiError(404, "Supplier not found")
    row["is_active"] = bool(row["is_active"])
    return row


def _supplier_fields(data):
    fields = {
        "company_name": text(data, "company_name", max_len=150),
        "contact_person": text(data, "contact_person", required=False, max_len=100),
        "email": text(data, "email", max_len=120),
        "phone": text(data, "phone", required=False, max_len=30),
        "address": text(data, "address", required=False, max_len=300),
    }
    if not valid_email(fields["email"]):
        raise ApiError(400, "The e-mail address format is not valid", field="email")
    return fields


@bp.get("/suppliers")
@roles_required("admin")
def suppliers():
    status = request.args.get("status")
    clause = {"active": "WHERE is_active = 1", "inactive": "WHERE is_active = 0"}.get(status, "")
    rows = query_all(f"SELECT * FROM suppliers {clause} ORDER BY company_name COLLATE NOCASE")
    for r in rows:
        r["is_active"] = bool(r["is_active"])
    return jsonify({"suppliers": rows})


@bp.get("/suppliers/<int:supplier_id>")
@roles_required("admin")
def supplier(supplier_id):
    return jsonify({"supplier": _supplier(supplier_id)})


@bp.post("/suppliers")
@roles_required("admin")
def create_supplier():
    fields = _supplier_fields(json_body())
    try:
        sid = get_db().execute(
            "INSERT INTO suppliers (company_name, contact_person, email, phone, address) VALUES (?, ?, ?, ?, ?)",
            list(fields.values()),
        ).lastrowid
    except sqlite3.IntegrityError:
        raise ApiError(409, "A supplier with this company name already exists", field="company_name")
    return jsonify({"supplier": _supplier(sid)}), 201


@bp.put("/suppliers/<int:supplier_id>")
@roles_required("admin")
def update_supplier(supplier_id):
    _supplier(supplier_id)
    fields = _supplier_fields(json_body())
    try:
        get_db().execute(
            "UPDATE suppliers SET company_name = ?, contact_person = ?, email = ?, phone = ?, address = ? WHERE id = ?",
            list(fields.values()) + [supplier_id],
        )
    except sqlite3.IntegrityError:
        raise ApiError(409, "A supplier with this company name already exists", field="company_name")
    return jsonify({"supplier": _supplier(supplier_id)})


@bp.post("/suppliers/<int:supplier_id>/deactivate")
@roles_required("admin")
def deactivate_supplier(supplier_id):
    _supplier(supplier_id)
    marks = ",".join("?" * len(OPEN_SUPPLIER_ORDER))
    if query_one(f"SELECT id FROM supplier_orders WHERE supplier_id = ? AND status IN ({marks})",
                 [supplier_id, *OPEN_SUPPLIER_ORDER]):
        raise ApiError(409, "This supplier has open supplier orders. Receive or cancel them first.")
    get_db().execute("UPDATE suppliers SET is_active = 0 WHERE id = ?", (supplier_id,))
    return jsonify({"supplier": _supplier(supplier_id)})


@bp.post("/suppliers/<int:supplier_id>/activate")
@roles_required("admin")
def activate_supplier(supplier_id):
    _supplier(supplier_id)
    get_db().execute("UPDATE suppliers SET is_active = 1 WHERE id = ?", (supplier_id,))
    return jsonify({"supplier": _supplier(supplier_id)})


# ------------------------------------------------------------------ supplier orders
def _supplier_order(order_id):
    order = query_one(
        "SELECT so.*, s.company_name AS supplier_name, s.email AS supplier_email, u.full_name AS created_by_name "
        "FROM supplier_orders so JOIN suppliers s ON s.id = so.supplier_id LEFT JOIN users u ON u.id = so.created_by "
        "WHERE so.id = ?",
        (order_id,),
    )
    if order is None:
        raise ApiError(404, "Supplier order not found")
    order["items"] = query_all(
        "SELECT soi.product_id, p.sku, p.name, soi.ordered_qty, soi.received_qty, "
        "       soi.ordered_qty - soi.received_qty AS remaining_qty "
        "FROM supplier_order_items soi JOIN products p ON p.id = soi.product_id "
        "WHERE soi.supplier_order_id = ? ORDER BY p.name",
        (order_id,),
    )
    return order


@bp.get("/supplier-orders")
@roles_required("admin")
def supplier_orders():
    where, params = [], []
    if request.args.get("status"):
        where.append("so.status = ?")
        params.append(request.args["status"])
    if request.args.get("supplier_id", "").isdigit():
        where.append("so.supplier_id = ?")
        params.append(int(request.args["supplier_id"]))
    clause = ("WHERE " + " AND ".join(where)) if where else ""
    rows = query_all(
        f"SELECT so.id, so.status, so.expected_date, so.created_at, s.company_name AS supplier_name, "
        f"       (SELECT COUNT(*) FROM supplier_order_items WHERE supplier_order_id = so.id) AS item_count "
        f"FROM supplier_orders so JOIN suppliers s ON s.id = so.supplier_id {clause} "
        f"ORDER BY so.created_at DESC, so.id DESC",
        params,
    )
    return jsonify({"supplier_orders": rows})


@bp.get("/supplier-orders/<int:order_id>")
@roles_required("admin")
def supplier_order(order_id):
    return jsonify({"supplier_order": _supplier_order(order_id)})


@bp.post("/supplier-orders")
@roles_required("admin")
def create_supplier_order():
    """Body: {"supplier_id": 1, "expected_date": "2026-12-10", "items": [{"product_id": 3, "quantity": 20}]}"""
    data = json_body()
    supplier_id = integer(data, "supplier_id", minimum=1)
    expected = iso_date(data, "expected_date")
    notes = text(data, "notes", required=False, max_len=500)
    items = data.get("items")
    if not isinstance(items, list) or not items:
        raise ApiError(400, "Add at least one item", field="items")

    quantities = {}
    for item in items:
        if not isinstance(item, dict):
            raise ApiError(400, "Each item must be an object with 'product_id' and 'quantity'")
        pid = integer(item, "product_id", minimum=1)
        quantities[pid] = quantities.get(pid, 0) + integer(item, "quantity", minimum=1, maximum=1_000_000)

    if not _supplier(supplier_id)["is_active"]:
        raise ApiError(409, "This supplier is inactive")

    with transaction() as db:
        marks = ",".join("?" * len(OPEN_SUPPLIER_ORDER))
        for pid in quantities:
            product = db.execute("SELECT name, is_active FROM products WHERE id = ?", (pid,)).fetchone()
            if product is None:
                raise ApiError(404, f"Product {pid} not found")
            open_order = db.execute(
                f"SELECT so.id FROM supplier_orders so JOIN supplier_order_items soi ON soi.supplier_order_id = so.id "
                f"WHERE soi.product_id = ? AND so.status IN ({marks}) AND soi.received_qty < soi.ordered_qty LIMIT 1",
                [pid, *OPEN_SUPPLIER_ORDER],
            ).fetchone()
            if open_order:
                # one open supplier order per product (prevents duplicate reorders)
                raise ApiError(409, f"'{product['name']}' already has an open supplier order",
                               product_id=pid, supplier_order_id=open_order["id"])
        oid = db.execute(
            "INSERT INTO supplier_orders (supplier_id, expected_date, notes, created_by) VALUES (?, ?, ?, ?)",
            (supplier_id, expected, notes, current_user()["id"]),
        ).lastrowid
        for pid, qty in quantities.items():
            db.execute("INSERT INTO supplier_order_items (supplier_order_id, product_id, ordered_qty) VALUES (?, ?, ?)",
                       (oid, pid, qty))
    return jsonify({"supplier_order": _supplier_order(oid)}), 201


def _set_status(order_id, allowed_from, new_status):
    with transaction() as db:
        row = db.execute("SELECT status FROM supplier_orders WHERE id = ?", (order_id,)).fetchone()
        if row is None:
            raise ApiError(404, "Supplier order not found")
        if row["status"] not in allowed_from:
            raise ApiError(409, f"Cannot change status from '{row['status']}' to '{new_status}'")
        db.execute("UPDATE supplier_orders SET status = ?, updated_at = datetime('now') WHERE id = ?",
                   (new_status, order_id))
    return _supplier_order(order_id)


@bp.post("/supplier-orders/<int:order_id>/send")
@roles_required("admin")
def mark_sent(order_id):
    return jsonify({"supplier_order": _set_status(order_id, ("Ordered",), "Sent")})


@bp.post("/supplier-orders/<int:order_id>/cancel")
@roles_required("admin")
def cancel_supplier_order(order_id):
    return jsonify({"supplier_order": _set_status(order_id, ("Ordered", "Sent"), "Cancelled")})


@bp.post("/supplier-orders/<int:order_id>/receive")
@roles_required("admin")
def receive(order_id):
    """Body: {"items": [{"product_id": 3, "received_qty": 20}]}  - stock increases automatically."""
    data = json_body()
    items = data.get("items")
    if not isinstance(items, list) or not items:
        raise ApiError(400, "Enter the received quantity of at least one item", field="items")
    user = current_user()
    with transaction() as db:
        order = db.execute("SELECT status FROM supplier_orders WHERE id = ?", (order_id,)).fetchone()
        if order is None:
            raise ApiError(404, "Supplier order not found")
        if order["status"] not in OPEN_SUPPLIER_ORDER:
            raise ApiError(409, f"This supplier order is '{order['status']}' and cannot be received")
        total = 0
        for item in items:
            if not isinstance(item, dict):
                raise ApiError(400, "Each item must be an object with 'product_id' and 'received_qty'")
            pid = integer(item, "product_id", minimum=1)
            qty = integer(item, "received_qty", minimum=0, maximum=1_000_000)
            line = db.execute(
                "SELECT id, ordered_qty, received_qty FROM supplier_order_items WHERE supplier_order_id = ? AND product_id = ?",
                (order_id, pid),
            ).fetchone()
            if line is None:
                raise ApiError(400, f"Product {pid} is not part of this supplier order")
            remaining = line["ordered_qty"] - line["received_qty"]
            if qty > remaining:
                raise ApiError(400, f"Received quantity for product {pid} is higher than the remaining {remaining}")
            if qty:
                db.execute("UPDATE supplier_order_items SET received_qty = received_qty + ? WHERE id = ?", (qty, line["id"]))
                change_stock(db, pid, qty, "supplier_delivery", user["id"], f"Supplier order #{order_id}")
                total += qty
        if total == 0:
            raise ApiError(400, "Enter a received quantity greater than 0")
        left = db.execute(
            "SELECT SUM(ordered_qty - received_qty) AS n FROM supplier_order_items WHERE supplier_order_id = ?", (order_id,)
        ).fetchone()["n"]
        db.execute("UPDATE supplier_orders SET status = ?, updated_at = datetime('now') WHERE id = ?",
                   ("Received" if left == 0 else "Partially Received", order_id))
    return jsonify({"supplier_order": _supplier_order(order_id)})
