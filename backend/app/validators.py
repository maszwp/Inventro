import math
import re
from datetime import date

from flask import request

from .errors import ApiError

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")


def json_body():
    data = request.get_json(silent=True)
    if data is None:
        if request.data:
            raise ApiError(400, "Request body must be valid JSON")
        data = {}
    if not isinstance(data, dict):
        raise ApiError(400, "Request body must be a JSON object")
    return data


def text(data, field, required=True, max_len=500):
    value = data.get(field)
    if value is None or (isinstance(value, str) and value.strip() == ""):
        if required:
            raise ApiError(400, f"'{field}' is required", field=field)
        return None
    if not isinstance(value, str):
        raise ApiError(400, f"'{field}' must be text", field=field)
    value = value.strip()
    if len(value) > max_len:
        raise ApiError(400, f"'{field}' is too long (max {max_len} characters)", field=field)
    return value


def integer(data, field, required=True, minimum=None, maximum=None):
    value = data.get(field)
    if value is None or value == "":
        if required:
            raise ApiError(400, f"'{field}' is required", field=field)
        return None
    if isinstance(value, bool) or not isinstance(value, (int, str)):
        raise ApiError(400, f"'{field}' must be a whole number", field=field)
    try:
        value = int(value)
    except ValueError:
        raise ApiError(400, f"'{field}' must be a whole number", field=field)
    if minimum is not None and value < minimum:
        raise ApiError(400, f"'{field}' must be at least {minimum}", field=field)
    if maximum is not None and value > maximum:
        raise ApiError(400, f"'{field}' must be at most {maximum}", field=field)
    return value


def price(data, field, required=True):
    value = data.get(field)
    if value is None or value == "":
        if required:
            raise ApiError(400, f"'{field}' is required", field=field)
        return None
    if isinstance(value, bool):
        raise ApiError(400, f"'{field}' must be a number", field=field)
    try:
        value = round(float(value), 2)
    except (TypeError, ValueError):
        raise ApiError(400, f"'{field}' must be a number", field=field)
    if not math.isfinite(value) or value > 1_000_000:
        raise ApiError(400, f"'{field}' must be a realistic amount", field=field)
    if value <= 0:
        raise ApiError(400, f"'{field}' must be greater than 0", field=field)
    return value


def iso_date(data, field, required=False):
    value = text(data, field, required=required, max_len=10)
    if value is None:
        return None
    try:
        date.fromisoformat(value)
    except ValueError:
        raise ApiError(400, f"'{field}' must be a date in YYYY-MM-DD format", field=field)
    return value


def valid_email(value):
    return bool(value) and bool(EMAIL_RE.match(value))


def strong_password(value):
    """Password policy: at least 8 characters with letters and digits."""
    return (
        isinstance(value, str)
        and len(value) >= 8
        and any(c.isalpha() for c in value)
        and any(c.isdigit() for c in value)
    )


def query_int(name, default, minimum=1, maximum=100):
    raw = request.args.get(name)
    if raw is None or raw == "":
        return default
    try:
        value = int(raw)
    except ValueError:
        raise ApiError(400, f"Query parameter '{name}' must be a whole number")
    return max(minimum, min(maximum, value))
