"""Business rules taken from the analysis models (Section 5.6 of the report).

DT-1  registration validation       -> check_registration()
DT-2  checkout and simulated payment -> routes/orders.py (checkout, pay)
DT-3  low-stock alert and reorder   -> stock_level(), low_stock_actions()
Order status lifecycle (Table 5.6-3) -> NEXT_STATUS, CANCELLABLE
"""
from .validators import strong_password, valid_email

# ---------------------------------------------------------------- order lifecycle
PENDING = "Pending Payment"
FAILED = "Payment Failed"
CONFIRMED = "Confirmed"
PREPARING = "Preparing"
READY = "Ready for Dispatch"
SHIPPED = "Shipped"
DELIVERED = "Delivered"
CANCELLED = "Cancelled"

ORDER_STATUSES = [PENDING, FAILED, CONFIRMED, PREPARING, READY, SHIPPED, DELIVERED, CANCELLED]

# transitions that Order Staff (and the Administrator) may perform
NEXT_STATUS = {
    CONFIRMED: PREPARING,
    PREPARING: READY,
    READY: SHIPPED,
    SHIPPED: DELIVERED,
}

FULFILMENT_QUEUE = [CONFIRMED, PREPARING, READY]
PAYABLE = [PENDING, FAILED]
CANCELLABLE = [PENDING, FAILED, CONFIRMED, PREPARING, READY]

OPEN_SUPPLIER_ORDER = ("Ordered", "Sent", "Partially Received")


def can_move(current, new):
    return NEXT_STATUS.get(current) == new


# ---------------------------------------------------------------- DT-1
def check_registration(data, email_exists):
    """Returns None when the data is valid, otherwise (http_status, message, field).

    Checks are done in the order of DT-1; the first failed check decides the message.
    """
    required = ["full_name", "email", "password"]
    missing = [f for f in required if not str(data.get(f) or "").strip()]
    if missing:                                                   # C1 = NO  -> A2
        return 400, "Please fill in all required fields", missing[0]
    email = str(data["email"]).strip()
    if not valid_email(email):                                    # C2 = NO  -> A3
        return 400, "The e-mail address format is not valid", "email"
    if email_exists(email):                                       # C3 = YES -> A4
        return 409, "This e-mail address is already registered", "email"
    if not strong_password(data["password"]):                     # C4 = NO  -> A5
        return 400, "Password must be at least 8 characters and contain letters and digits", "password"
    return None                                                   # A1


# ---------------------------------------------------------------- DT-3
NO_ALERT = "no_alert"                    # A1
LOW_STOCK_ALERT = "low_stock_alert"      # A2
OUT_OF_STOCK_ALERT = "out_of_stock_alert"  # A3 (product shown as unavailable)
SUGGEST_ORDER = "suggest_supplier_order"   # A4
REORDER_PENDING = "reorder_pending"        # A5


def stock_level(stock_qty, threshold):
    if stock_qty <= 0:
        return "OUT"
    if stock_qty <= threshold:
        return "LOW"
    return "OK"


def low_stock_actions(is_active, level, has_open_order):
    """Reduced decision table DT-3 (6 rules)."""
    if not is_active:                     # rule 6: inactive -> no alert
        return [NO_ALERT]
    if level == "OK":                     # rule 1: enough stock
        return [NO_ALERT]
    alert = LOW_STOCK_ALERT if level == "LOW" else OUT_OF_STOCK_ALERT
    follow_up = REORDER_PENDING if has_open_order else SUGGEST_ORDER
    return [alert, follow_up]             # rules 2-5
