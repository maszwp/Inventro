"""UC-12 View Order Queue, UC-13 Prepare Order, UC-14 Update Order Status (DFD 4.0).

The administrator can use every endpoint here (Administrator specialises Order Staff).
"""
from flask import Blueprint, jsonify, request

from ..auth import current_user, roles_required
from ..db import query_all, query_one, transaction
from ..errors import ApiError
from ..rules import CONFIRMED, FULFILMENT_QUEUE, NEXT_STATUS, ORDER_STATUSES, PREPARING, can_move
from ..services import log_status
from ..validators import json_body, text
from .orders import order_detail

bp = Blueprint("staff", __name__, url_prefix="/api/staff/orders")


@bp.get("")
@roles_required("staff")
def queue():
    status = request.args.get("status")
    statuses = FULFILMENT_QUEUE
    if status:
        if status not in ORDER_STATUSES:
            raise ApiError(400, "Unknown status", allowed=ORDER_STATUSES)
        statuses = [status]
    marks = ",".join("?" * len(statuses))
    rows = query_all(
        f"SELECT o.id, o.order_number, o.status, o.total_amount, o.created_at, o.updated_at, "
        f"       u.full_name AS customer_name, "
        f"       (SELECT SUM(quantity) FROM order_items WHERE order_id = o.id) AS item_count "
        f"FROM orders o JOIN users u ON u.id = o.customer_id "
        f"WHERE o.status IN ({marks}) ORDER BY o.created_at ASC, o.id ASC",   # oldest first
        statuses,
    )
    for r in rows:
        r["next_status"] = NEXT_STATUS.get(r["status"])
    return jsonify({"orders": rows})


@bp.get("/<int:order_id>")
@roles_required("staff")
def detail(order_id):
    order = order_detail(order_id)
    if order is None:
        raise ApiError(404, "Order not found")
    order["next_status"] = NEXT_STATUS.get(order["status"])
    return jsonify({"order": order})


def _move(order_id, new_status, note=None):
    user = current_user()
    with transaction() as db:
        row = db.execute("SELECT status FROM orders WHERE id = ?", (order_id,)).fetchone()
        if row is None:
            raise ApiError(404, "Order not found")
        if not can_move(row["status"], new_status):
            raise ApiError(409, f"Cannot change status from '{row['status']}' to '{new_status}'",
                           current_status=row["status"], allowed_next=[NEXT_STATUS[row["status"]]] if row["status"] in NEXT_STATUS else [])
        log_status(db, order_id, row["status"], new_status, user["id"], note)
    order = order_detail(order_id)
    order["next_status"] = NEXT_STATUS.get(order["status"])
    return order


@bp.post("/<int:order_id>/start")
@roles_required("staff")
def start_preparing(order_id):
    order = query_one("SELECT status FROM orders WHERE id = ?", (order_id,))
    if order is None:
        raise ApiError(404, "Order not found")
    if order["status"] != CONFIRMED:
        # UC-13 Alt-Step 3: someone else already started this order
        raise ApiError(409, "This order is no longer waiting to be prepared", current_status=order["status"])
    return jsonify({"order": _move(order_id, PREPARING, "Preparation started")})


@bp.patch("/<int:order_id>/status")
@roles_required("staff")
def update_status(order_id):
    data = json_body()
    new_status = text(data, "status", max_len=40)
    if new_status not in ORDER_STATUSES:
        raise ApiError(400, "Unknown status", allowed=ORDER_STATUSES)
    note = text(data, "note", required=False, max_len=300)
    return jsonify({"order": _move(order_id, new_status, note)})
