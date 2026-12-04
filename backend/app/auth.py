import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps

from flask import current_app, g, request

from .db import get_db, query_one
from .errors import ApiError


def _hash(token):
    # only the hash is stored, so a leaked database does not leak valid tokens
    return hashlib.sha256(token.encode()).hexdigest()


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def create_session(user_id):
    token = secrets.token_urlsafe(32)
    expires = _now() + timedelta(hours=current_app.config["TOKEN_HOURS"])
    get_db().execute(
        "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)",
        (user_id, _hash(token), expires.strftime("%Y-%m-%d %H:%M:%S")),
    )
    return token, expires


def end_session(token):
    get_db().execute("DELETE FROM sessions WHERE token_hash = ?", (_hash(token),))


def _token_from_header():
    header = request.headers.get("Authorization", "")
    if header.startswith("Bearer "):
        return header[7:].strip() or None
    return None


def current_user():
    """The logged-in user (dict) or None."""
    if "user" in g:
        return g.user
    g.user = None
    token = _token_from_header()
    if token:
        user = query_one(
            "SELECT u.id, u.full_name, u.email, u.phone, u.address, u.role, u.is_active "
            "FROM sessions s JOIN users u ON u.id = s.user_id "
            "WHERE s.token_hash = ? AND s.expires_at > datetime('now')",
            (_hash(token),),
        )
        if user and user["is_active"]:
            g.user = user
            g.token = token
    return g.user


def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        if current_user() is None:
            raise ApiError(401, "Please log in first")
        return view(*args, **kwargs)
    return wrapper


def roles_required(*roles):
    """Allows only the given roles. The administrator inherits every Order Staff function."""
    allowed = set(roles)
    if "staff" in allowed:
        allowed.add("admin")

    def decorator(view):
        @wraps(view)
        def wrapper(*args, **kwargs):
            user = current_user()
            if user is None:
                raise ApiError(401, "Please log in first")
            if user["role"] not in allowed:
                raise ApiError(403, "You do not have permission for this action")
            return view(*args, **kwargs)
        return wrapper
    return decorator
