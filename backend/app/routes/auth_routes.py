"""UC-01 Register Account, UC-02 Log In (DFD process 1.0)."""
from flask import Blueprint, g, jsonify
from werkzeug.security import check_password_hash, generate_password_hash

from ..auth import create_session, current_user, end_session, login_required
from ..db import get_db, query_one
from ..errors import ApiError
from ..rules import check_registration
from ..validators import json_body, text

bp = Blueprint("auth", __name__, url_prefix="/api/auth")


def _user_out(u):
    return {k: u[k] for k in ("id", "full_name", "email", "phone", "address", "role")}


@bp.post("/register")
def register():
    data = json_body()
    problem = check_registration(
        data, lambda email: query_one("SELECT id FROM users WHERE email = ?", (email,)) is not None
    )
    if problem:
        status, message, field = problem
        raise ApiError(status, message, field=field)

    full_name = text(data, "full_name", max_len=100)
    email = text(data, "email", max_len=120).lower()
    phone = text(data, "phone", required=False, max_len=30)
    address = text(data, "address", required=False, max_len=300)
    cur = get_db().execute(
        "INSERT INTO users (full_name, email, phone, address, password_hash, role) VALUES (?, ?, ?, ?, ?, 'customer')",
        (full_name, email, phone, address, generate_password_hash(data["password"])),
    )
    user = query_one("SELECT * FROM users WHERE id = ?", (cur.lastrowid,))
    return jsonify({"message": "Account created. You can now log in.", "user": _user_out(user)}), 201


@bp.post("/login")
def login():
    data = json_body()
    email = str(data.get("email") or "").strip().lower()
    password = str(data.get("password") or "")
    user = query_one("SELECT * FROM users WHERE email = ?", (email,))
    # same message for a wrong e-mail and a wrong password
    if not user or not user["is_active"] or not check_password_hash(user["password_hash"], password):
        raise ApiError(401, "Invalid e-mail or password")
    token, expires = create_session(user["id"])
    return jsonify({"token": token, "expires_at": expires.isoformat(timespec="seconds") + "Z", "user": _user_out(user)})


@bp.post("/logout")
@login_required
def logout():
    end_session(g.token)
    return jsonify({"message": "Logged out"})


@bp.get("/me")
@login_required
def me():
    return jsonify({"user": _user_out(current_user())})


@bp.put("/me")
@login_required
def update_profile():
    data = json_body()
    user = current_user()
    full_name = text(data, "full_name", required=False, max_len=100) or user["full_name"]
    phone = text(data, "phone", required=False, max_len=30) or user["phone"]
    address = text(data, "address", required=False, max_len=300) or user["address"]
    get_db().execute("UPDATE users SET full_name = ?, phone = ?, address = ? WHERE id = ?",
                     (full_name, phone, address, user["id"]))
    return jsonify({"user": _user_out(query_one("SELECT * FROM users WHERE id = ?", (user["id"],)))})
