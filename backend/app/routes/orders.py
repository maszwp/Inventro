"""UC-07 Place Order, UC-09 Make Simulated Payment, UC-10 View Order History,
UC-11 Track Order Status (DFD 3.3 - 3.5 and 4.0, decision table DT-2)."""
import secrets
from datetime import datetime, timezone

from flask import Blueprint, jsonify

from ..auth import current_user, roles_required
from ..db import query_all, query_one, transaction
from ..errors import ApiError
from ..rules import CANCELLED, CONFIRMED, FAILED, PAYABLE, PENDING
from ..services import change_stock, log_status
from ..validators import json_body, text
from .cart import cart_id_for, cart_summary, check_stock

bp = Blueprint("orders", __name__, url_prefix="/api/orders")


def order_detail(order_id):
    order = query_one(
        "SELECT o.*, u.full_name AS customer_name, u.email AS customer_email "
        "FROM orders o JOIN users u ON u.id = o.customer_id WHERE o.id = ?",
        (order_id,),
    )
    if order is None:
        return None
    order["stock_deducted"] = bool(order["stock_deducted"])
    order["items"] = query_all(
        "SELECT product_id, product_name, unit_price, quantity, line_total FROM order_items WHERE order_id = ? ORDER BY id",
        (order_id,),
    )
    order["status_history"] = query_all(
        "SELECT h.old_status, h.new_status, h.note, h.changed_at, u.full_name AS changed_by "
        "FROM order_status_history h LEFT JOIN users u ON u.id = h.changed_by "
        "WHERE h.order_id = ? ORDER BY h.id",
        (order_id,),
    )
    order["payments"] = query_all(
        "SELECT amount, result, reference, created_at FROM payments WHERE order_id = ? ORDER BY id", (order_id,)
    )
    return order


def _own_order(order_id):
    order = query_one("SELECT * FROM orders WHERE id = ? AND customer_id = ?", (order_id, current_user()["id"]))
    if order is None:
        # same answer whether the order does not exist or belongs to someone else
        raise ApiError(404, "Order not found")
    return order


def _new_order_number():
    return f"ORD-{datetime.now(timezone.utc):%Y%m%d}-{secrets.token_hex(3).upper()}"


@bp.post("")
@roles_required("customer")                                    # DT-2 C1: not logged in -> 401
def checkout():
    user = current_user()
    data = json_body()
    address = text(data, "delivery_address", required=False, max_len=300) or user["address"]
    phone = text(data, "contact_phone", required=False, max_len=30) or user["phone"]
    if not address:
        raise ApiError(400, "'delivery_address' is required", field="delivery_address")
    if not phone:
        raise ApiError(400, "'contact_phone' is required", field="contact_phone")

    with transaction() as db:
        cart = cart_summary(user["id"])
        if not cart["items"]:                                   # DT-2 C2 = NO -> A2
            raise ApiError(400, "Your cart is empty")
        unavailable = check_stock(cart["items"])                # UC-08
        if unavailable:                                         # DT-2 C3 = NO -> A3
            raise ApiError(409, "Some items are not available", unavailable_items=unavailable)

        # A double click must not create two orders, so an identical pending order is reused.
        # Older unpaid orders with different content are cancelled (nothing was charged for them).
        wanted = sorted((i["product_id"], i["quantity"]) for i in cart["items"])
        existing = None
        for unpaid in db.execute(
            "SELECT id, status FROM orders WHERE customer_id = ? AND status IN (?, ?) ORDER BY id DESC",
            (user["id"], *PAYABLE),
        ).fetchall():
            items = db.execute(
                "SELECT product_id, quantity FROM order_items WHERE order_id = ?", (unpaid["id"],)
            ).fetchall()
            same = sorted((r["product_id"], r["quantity"]) for r in items) == wanted
            if existing is None and same and unpaid["status"] == PENDING:
                existing = unpaid["id"]
            else:
                log_status(db, unpaid["id"], unpaid["status"], CANCELLED, user["id"], "Replaced by a new checkout")

        if existing is None:
            cur = db.execute(
                "INSERT INTO orders (order_number, customer_id, status, delivery_address, contact_phone, total_amount) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (_new_order_number(), user["id"], PENDING, address, phone, cart["total"]),
            )
            order_id = cur.lastrowid
            for i in cart["items"]:
                db.execute(
                    "INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, line_total) "
                    "VALUES (?, ?, ?, ?, ?, ?)",
                    (order_id, i["product_id"], i["name"], i["unit_price"], i["quantity"], i["subtotal"]),
                )
            db.execute(
                "INSERT INTO order_status_history (order_id, old_status, new_status, changed_by, note) "
                "VALUES (?, NULL, ?, ?, 'Order created')",
                (order_id, PENDING, user["id"]),
            )
        else:
            order_id = existing
            db.execute(
                "UPDATE orders SET delivery_address = ?, contact_phone = ?, updated_at = datetime('now') WHERE id = ?",
                (address, phone, order_id),
            )

    return jsonify({
        "message": "Order created. Please complete the simulated payment.",
        "order": order_detail(order_id),
        "reused_pending_order": existing is not None,
    }), (200 if existing else 201)


@bp.post("/<int:order_id>/pay")
@roles_required("customer")
def pay(order_id):
    """Simulated payment. Body: {"simulate": "success" | "fail"} (default success).

    No card number, CVV or bank data is accepted or stored.
    """
    data = json_body()
    simulate = str(data.get("simulate") or "success").lower()
    if simulate not in ("success", "fail"):
        raise ApiError(400, "'simulate' must be 'success' or 'fail'")
    user = current_user()
    order = _own_order(order_id)
    if order["status"] not in PAYABLE:
        raise ApiError(409, f"This order cannot be paid (status: {order['status']})")

    with transaction() as db:
        status = db.execute("SELECT status FROM orders WHERE id = ?", (order_id,)).fetchone()["status"]
        if status not in PAYABLE:
            raise ApiError(409, f"This order cannot be paid (status: {status})")
        if status == FAILED:
            log_status(db, order_id, FAILED, PENDING, user["id"], "Payment retry")
        reference = "SIM-" + secrets.token_hex(6).upper()

        if simulate == "fail":                                  # DT-2 C4 = NO -> A4
            db.execute("INSERT INTO payments (order_id, amount, result, reference) VALUES (?, ?, 'failed', ?)",
                       (order_id, order["total_amount"], reference))
            log_status(db, order_id, PENDING, FAILED, user["id"], "Simulated payment failed")
            result = "failed"
        else:
            items = db.execute("SELECT product_id, quantity FROM order_items WHERE order_id = ?", (order_id,)).fetchall()
            short = []
            for it in items:
                p = db.execute("SELECT name, stock_qty, is_active FROM products WHERE id = ?", (it["product_id"],)).fetchone()
                if not p["is_active"] or p["stock_qty"] < it["quantity"]:
                    short.append({"product_id": it["product_id"], "name": p["name"],
                                  "requested": it["quantity"], "available": p["stock_qty"] if p["is_active"] else 0})
            if short:
                # UC-07 Alt-Step 8: stock changed after the stock check
                log_status(db, order_id, PENDING, CANCELLED, user["id"], "Items sold out before payment")
                result = "cancelled"
            else:                                               # DT-2 all YES -> A5
                db.execute("INSERT INTO payments (order_id, amount, result, reference) VALUES (?, ?, 'success', ?)",
                           (order_id, order["total_amount"], reference))
                for it in items:
                    change_stock(db, it["product_id"], -it["quantity"], "order", user["id"], order["order_number"])
                db.execute("UPDATE orders SET stock_deducted = 1 WHERE id = ?", (order_id,))
                log_status(db, order_id, PENDING, CONFIRMED, user["id"], "Simulated payment successful")
                # remove the bought quantities from the cart (anything added later stays)
                cid = cart_id_for(user["id"])
                for it in items:
                    db.execute("DELETE FROM cart_items WHERE cart_id = ? AND product_id = ? AND quantity <= ?",
                               (cid, it["product_id"], it["quantity"]))
                    db.execute("UPDATE cart_items SET quantity = quantity - ? WHERE cart_id = ? AND product_id = ?",
                               (it["quantity"], cid, it["product_id"]))
                result = "success"

    detail = order_detail(order_id)
    if result == "cancelled":
        raise ApiError(409, "Some items sold out before the payment. The order was cancelled and nothing was charged.",
                       unavailable_items=short, order=detail)
    messages = {
        "success": f"Payment successful. Your order number is {detail['order_number']}.",
        "failed": "Payment failed. You can try again.",
    }
    return jsonify({"payment": {"result": result, "reference": reference, "amount": order["total_amount"]},
                    "message": messages[result], "order": detail})


@bp.get("")
@roles_required("customer")
def my_orders():
    rows = query_all(
        "SELECT o.id, o.order_number, o.status, o.total_amount, o.created_at, "
        "       (SELECT SUM(quantity) FROM order_items WHERE order_id = o.id) AS item_count "
        "FROM orders o WHERE o.customer_id = ? ORDER BY o.created_at DESC, o.id DESC",
        (current_user()["id"],),
    )
    return jsonify({"orders": rows})


@bp.get("/<int:order_id>")
@roles_required("customer")
def my_order(order_id):
    _own_order(order_id)
    return jsonify({"order": order_detail(order_id)})


@bp.get("/<int:order_id>/tracking")
@roles_required("customer")
def track(order_id):
    order = _own_order(order_id)
    timeline = query_all(
        "SELECT new_status AS status, changed_at FROM order_status_history WHERE order_id = ? ORDER BY id", (order_id,)
    )
    return jsonify({"order_number": order["order_number"], "current_status": order["status"], "timeline": timeline})
