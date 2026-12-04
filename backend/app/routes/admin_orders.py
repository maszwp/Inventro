"""UC-22 Manage Customer Orders, UC-23 View Reports, admin dashboard (DFD 4.0 and 7.0)."""
import csv
import io

from flask import Blueprint, Response, jsonify, request

from ..auth import current_user, roles_required
from ..db import get_db, query_all, query_one, transaction
from ..errors import ApiError
from ..rules import CANCELLABLE, CANCELLED, CONFIRMED, DELIVERED, OPEN_SUPPLIER_ORDER, ORDER_STATUSES, PREPARING, READY, SHIPPED
from ..services import change_stock, log_status, open_order_product_ids, stock_info
from ..validators import json_body, text
from .orders import order_detail

bp = Blueprint("admin_orders", __name__, url_prefix="/api/admin")

SOLD = (CONFIRMED, PREPARING, READY, SHIPPED, DELIVERED)       # payment succeeded and not cancelled


def _date_range(column="o.created_at"):
    """Optional ?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive)."""
    clauses, params = [], []
    for name, op in (("from", ">="), ("to", "<=")):
        value = request.args.get(name)
        if value:
            if len(value) != 10 or value[4] != "-" or value[7] != "-":
                raise ApiError(400, f"Query parameter '{name}' must be a date in YYYY-MM-DD format")
            clauses.append(f"date({column}) {op} date(?)")
            params.append(value)
    if request.args.get("from") and request.args.get("to") and request.args["from"] > request.args["to"]:
        raise ApiError(400, "'from' must be before 'to'")
    return clauses, params


def _csv(filename, header, rows):
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(header)
    writer.writerows(rows)
    return Response(out.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f"attachment; filename={filename}"})


# ------------------------------------------------------------------ orders
@bp.get("/orders")
@roles_required("admin")
def all_orders():
    where, params = _date_range()
    status = request.args.get("status")
    if status:
        if status not in ORDER_STATUSES:
            raise ApiError(400, "Unknown status", allowed=ORDER_STATUSES)
        where.append("o.status = ?")
        params.append(status)
    search = (request.args.get("q") or "").strip()
    if search:
        where.append("(o.order_number LIKE ? OR u.full_name LIKE ? OR u.email LIKE ?)")
        params += [f"%{search}%"] * 3
    clause = ("WHERE " + " AND ".join(where)) if where else ""
    rows = query_all(
        f"SELECT o.id, o.order_number, o.status, o.total_amount, o.created_at, o.updated_at, "
        f"       u.full_name AS customer_name, u.email AS customer_email "
        f"FROM orders o JOIN users u ON u.id = o.customer_id {clause} ORDER BY o.created_at DESC, o.id DESC",
        params,
    )
    return jsonify({"orders": rows})


@bp.get("/orders/<int:order_id>")
@roles_required("admin")
def one_order(order_id):
    order = order_detail(order_id)
    if order is None:
        raise ApiError(404, "Order not found")
    return jsonify({"order": order})


@bp.post("/orders/<int:order_id>/cancel")
@roles_required("admin")
def cancel_order(order_id):
    reason = text(json_body(), "reason", max_len=300)
    user = current_user()
    with transaction() as db:
        order = db.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if order is None:
            raise ApiError(404, "Order not found")
        if order["status"] not in CANCELLABLE:
            raise ApiError(409, f"An order that is '{order['status']}' cannot be cancelled")
        if order["stock_deducted"]:
            # put the items back on the shelf
            for it in db.execute("SELECT product_id, quantity FROM order_items WHERE order_id = ?", (order_id,)).fetchall():
                change_stock(db, it["product_id"], it["quantity"], "order_cancel", user["id"], order["order_number"])
            db.execute("UPDATE orders SET stock_deducted = 0 WHERE id = ?", (order_id,))
        log_status(db, order_id, order["status"], CANCELLED, user["id"], reason)
    return jsonify({"order": order_detail(order_id)})


# ------------------------------------------------------------------ dashboard
@bp.get("/dashboard")
@roles_required("admin")
def dashboard():
    db = get_db()
    by_status = {s: 0 for s in ORDER_STATUSES}
    for r in query_all("SELECT status, COUNT(*) AS n FROM orders GROUP BY status"):
        by_status[r["status"]] = r["n"]
    marks = ",".join("?" * len(SOLD))
    today = query_one(
        f"SELECT COUNT(*) AS orders, COALESCE(SUM(total_amount), 0) AS revenue FROM orders "
        f"WHERE status IN ({marks}) AND date(created_at) = date('now')", SOLD)
    low = query_one("SELECT COUNT(*) AS n FROM products WHERE is_active = 1 AND stock_qty <= low_stock_threshold")["n"]
    out = query_one("SELECT COUNT(*) AS n FROM products WHERE is_active = 1 AND stock_qty = 0")["n"]
    smarks = ",".join("?" * len(OPEN_SUPPLIER_ORDER))
    open_supplier = query_one(f"SELECT COUNT(*) AS n FROM supplier_orders WHERE status IN ({smarks})", OPEN_SUPPLIER_ORDER)["n"]
    return jsonify({
        "orders_by_status": by_status,
        "waiting_for_fulfilment": by_status[CONFIRMED] + by_status[PREPARING] + by_status[READY],
        "today": {"orders": today["orders"], "revenue": round(today["revenue"], 2)},
        "low_stock_products": low,
        "out_of_stock_products": out,
        "open_supplier_orders": open_supplier,
        "active_products": query_one("SELECT COUNT(*) AS n FROM products WHERE is_active = 1")["n"],
        "customers": query_one("SELECT COUNT(*) AS n FROM users WHERE role = 'customer'")["n"],
        "products_with_reorder_pending": len(open_order_product_ids(db)),
    })


# ------------------------------------------------------------------ reports
@bp.get("/reports/sales")
@roles_required("admin")
def sales_report():
    where, params = _date_range()
    where.append(f"o.status IN ({','.join('?' * len(SOLD))})")
    params += list(SOLD)
    clause = "WHERE " + " AND ".join(where)
    summary = query_one(
        f"SELECT COUNT(*) AS orders, COALESCE(SUM(o.total_amount), 0) AS revenue FROM orders o {clause}", params)
    items = query_one(
        f"SELECT COALESCE(SUM(oi.quantity), 0) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id {clause}", params)
    per_day = query_all(
        f"SELECT date(o.created_at) AS day, COUNT(*) AS orders, ROUND(SUM(o.total_amount), 2) AS revenue "
        f"FROM orders o {clause} GROUP BY day ORDER BY day", params)
    best = query_all(
        f"SELECT oi.product_id, oi.product_name, SUM(oi.quantity) AS quantity, ROUND(SUM(oi.line_total), 2) AS revenue "
        f"FROM order_items oi JOIN orders o ON o.id = oi.order_id {clause} "
        f"GROUP BY oi.product_id ORDER BY quantity DESC, revenue DESC LIMIT 10", params)
    if request.args.get("format") == "csv":
        return _csv("sales_report.csv", ["day", "orders", "revenue"], [(d["day"], d["orders"], d["revenue"]) for d in per_day])
    revenue = round(summary["revenue"], 2)
    return jsonify({
        "from": request.args.get("from"), "to": request.args.get("to"),
        "orders": summary["orders"],
        "revenue": revenue,
        "items_sold": items["n"],
        "average_order_value": round(revenue / summary["orders"], 2) if summary["orders"] else 0,
        "per_day": per_day,
        "best_sellers": best,
    })


@bp.get("/reports/stock")
@roles_required("admin")
def stock_report():
    rows = query_all(
        "SELECT p.id, p.sku, p.name, c.name AS category_name, p.price, p.stock_qty, p.low_stock_threshold, p.is_active "
        "FROM products p JOIN categories c ON c.id = p.category_id ORDER BY c.name, p.name"
    )
    open_ids = open_order_product_ids(get_db())
    for r in rows:
        r["is_active"] = bool(r["is_active"])
        stock_info(r, open_ids)
        r["stock_value"] = round(r["price"] * r["stock_qty"], 2)
    if request.args.get("format") == "csv":
        return _csv("stock_report.csv",
                    ["sku", "name", "category", "price", "stock_qty", "low_stock_threshold", "stock_level", "active", "stock_value"],
                    [(r["sku"], r["name"], r["category_name"], r["price"], r["stock_qty"], r["low_stock_threshold"],
                      r["stock_level"], "yes" if r["is_active"] else "no", r["stock_value"]) for r in rows])
    return jsonify({
        "products": rows,
        "total_stock_value": round(sum(r["stock_value"] for r in rows if r["is_active"]), 2),
        "low_or_out": sum(1 for r in rows if r["is_active"] and r["stock_level"] != "OK"),
    })


@bp.get("/reports/supplier-orders")
@roles_required("admin")
def supplier_orders_report():
    where, params = _date_range("so.created_at")
    clause = ("WHERE " + " AND ".join(where)) if where else ""
    rows = query_all(
        f"SELECT so.id, s.company_name AS supplier, so.status, so.expected_date, so.created_at, "
        f"       SUM(soi.ordered_qty) AS ordered_qty, SUM(soi.received_qty) AS received_qty "
        f"FROM supplier_orders so JOIN suppliers s ON s.id = so.supplier_id "
        f"JOIN supplier_order_items soi ON soi.supplier_order_id = so.id {clause} "
        f"GROUP BY so.id ORDER BY so.created_at DESC", params)
    if request.args.get("format") == "csv":
        return _csv("supplier_orders_report.csv",
                    ["id", "supplier", "status", "expected_date", "created_at", "ordered_qty", "received_qty"],
                    [(r["id"], r["supplier"], r["status"], r["expected_date"], r["created_at"],
                      r["ordered_qty"], r["received_qty"]) for r in rows])
    return jsonify({"supplier_orders": rows})
