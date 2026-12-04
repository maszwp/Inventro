"""UC-15 Manage Products, UC-16 Manage Categories (DFD 5.0)."""
import sqlite3

from flask import Blueprint, jsonify, request

from ..auth import current_user, roles_required
from ..db import get_db, query_all, query_one, transaction
from ..errors import ApiError
from ..services import change_stock, open_order_product_ids, stock_info
from ..validators import integer, json_body, price, text

bp = Blueprint("admin_catalog", __name__, url_prefix="/api/admin")


# ------------------------------------------------------------------ categories
@bp.get("/categories")
@roles_required("admin")
def categories():
    rows = query_all(
        "SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count "
        "FROM categories c ORDER BY c.name COLLATE NOCASE"
    )
    return jsonify({"categories": rows})


@bp.post("/categories")
@roles_required("admin")
def create_category():
    data = json_body()
    name = text(data, "name", max_len=80)
    description = text(data, "description", required=False, max_len=300)
    try:
        cid = get_db().execute("INSERT INTO categories (name, description) VALUES (?, ?)", (name, description)).lastrowid
    except sqlite3.IntegrityError:
        raise ApiError(409, "A category with this name already exists", field="name")
    return jsonify({"category": query_one("SELECT * FROM categories WHERE id = ?", (cid,))}), 201


@bp.put("/categories/<int:category_id>")
@roles_required("admin")
def update_category(category_id):
    if query_one("SELECT id FROM categories WHERE id = ?", (category_id,)) is None:
        raise ApiError(404, "Category not found")
    data = json_body()
    name = text(data, "name", max_len=80)
    description = text(data, "description", required=False, max_len=300)
    try:
        get_db().execute("UPDATE categories SET name = ?, description = ? WHERE id = ?", (name, description, category_id))
    except sqlite3.IntegrityError:
        raise ApiError(409, "A category with this name already exists", field="name")
    return jsonify({"category": query_one("SELECT * FROM categories WHERE id = ?", (category_id,))})


@bp.delete("/categories/<int:category_id>")
@roles_required("admin")
def delete_category(category_id):
    if query_one("SELECT id FROM categories WHERE id = ?", (category_id,)) is None:
        raise ApiError(404, "Category not found")
    if query_one("SELECT id FROM products WHERE category_id = ? LIMIT 1", (category_id,)):
        raise ApiError(409, "This category still has products. Move them to another category first.")
    get_db().execute("DELETE FROM categories WHERE id = ?", (category_id,))
    return jsonify({"message": "Category deleted"})


# ------------------------------------------------------------------ products
def _product(product_id):
    row = query_one(
        "SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?",
        (product_id,),
    )
    if row is None:
        raise ApiError(404, "Product not found")
    row["is_active"] = bool(row["is_active"])
    return stock_info(row, open_order_product_ids(get_db()))


def _check_category(category_id):
    if query_one("SELECT id FROM categories WHERE id = ?", (category_id,)) is None:
        raise ApiError(400, "Category does not exist", field="category_id")


@bp.get("/products")
@roles_required("admin")
def products():
    where, params = [], []
    status = request.args.get("status")            # active | inactive | all (default)
    if status == "active":
        where.append("p.is_active = 1")
    elif status == "inactive":
        where.append("p.is_active = 0")
    keyword = (request.args.get("q") or "").strip()
    if keyword:
        where.append("(p.name LIKE ? OR p.sku LIKE ?)")
        params += [f"%{keyword}%", f"%{keyword}%"]
    if request.args.get("category_id", "").isdigit():
        where.append("p.category_id = ?")
        params.append(int(request.args["category_id"]))
    clause = ("WHERE " + " AND ".join(where)) if where else ""
    rows = query_all(
        f"SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id "
        f"{clause} ORDER BY p.name COLLATE NOCASE",
        params,
    )
    open_ids = open_order_product_ids(get_db())
    for r in rows:
        r["is_active"] = bool(r["is_active"])
        stock_info(r, open_ids)
    return jsonify({"products": rows})


@bp.get("/products/<int:product_id>")
@roles_required("admin")
def product(product_id):
    return jsonify({"product": _product(product_id)})


@bp.post("/products")
@roles_required("admin")
def create_product():
    data = json_body()
    fields = {
        "sku": text(data, "sku", max_len=40),
        "name": text(data, "name", max_len=150),
        "description": text(data, "description", required=False, max_len=2000),
        "category_id": integer(data, "category_id", minimum=1),
        "price": price(data, "price"),
        "compatible_models": text(data, "compatible_models", required=False, max_len=300),
        "image_url": text(data, "image_url", required=False, max_len=500),
        "low_stock_threshold": integer(data, "low_stock_threshold", required=False, minimum=0, maximum=100000),
    }
    if fields["low_stock_threshold"] is None:
        fields["low_stock_threshold"] = 5
    initial_stock = integer(data, "stock_qty", required=False, minimum=0, maximum=1_000_000) or 0
    _check_category(fields["category_id"])

    with transaction() as db:
        try:
            pid = db.execute(
                f"INSERT INTO products ({', '.join(fields)}) VALUES ({', '.join('?' * len(fields))})",
                list(fields.values()),
            ).lastrowid
        except sqlite3.IntegrityError:
            raise ApiError(409, "A product with this SKU already exists", field="sku")
        if initial_stock:
            change_stock(db, pid, initial_stock, "adjustment", current_user()["id"], "Initial stock")
    return jsonify({"product": _product(pid)}), 201


@bp.patch("/products/<int:product_id>")
@roles_required("admin")
def update_product(product_id):
    _product(product_id)
    data = json_body()
    readers = {
        "sku": lambda: text(data, "sku", max_len=40),
        "name": lambda: text(data, "name", max_len=150),
        "description": lambda: text(data, "description", required=False, max_len=2000),
        "category_id": lambda: integer(data, "category_id", minimum=1),
        "price": lambda: price(data, "price"),
        "compatible_models": lambda: text(data, "compatible_models", required=False, max_len=300),
        "image_url": lambda: text(data, "image_url", required=False, max_len=500),
        "low_stock_threshold": lambda: integer(data, "low_stock_threshold", minimum=0, maximum=100000),
    }
    if "stock_qty" in data:
        raise ApiError(400, "Change stock through the inventory endpoints so that the change is logged")
    changes = {k: read() for k, read in readers.items() if k in data}
    if not changes:
        raise ApiError(400, "Nothing to update")
    if "category_id" in changes:
        _check_category(changes["category_id"])
    sets = ", ".join(f"{k} = ?" for k in changes)
    try:
        get_db().execute(f"UPDATE products SET {sets}, updated_at = datetime('now') WHERE id = ?",
                         list(changes.values()) + [product_id])
    except sqlite3.IntegrityError:
        raise ApiError(409, "A product with this SKU already exists", field="sku")
    return jsonify({"product": _product(product_id)})


@bp.post("/products/<int:product_id>/deactivate")
@roles_required("admin")
def deactivate_product(product_id):
    _product(product_id)
    # products are never deleted, so old orders keep their references
    get_db().execute("UPDATE products SET is_active = 0, updated_at = datetime('now') WHERE id = ?", (product_id,))
    return jsonify({"product": _product(product_id)})


@bp.post("/products/<int:product_id>/activate")
@roles_required("admin")
def activate_product(product_id):
    _product(product_id)
    get_db().execute("UPDATE products SET is_active = 1, updated_at = datetime('now') WHERE id = ?", (product_id,))
    return jsonify({"product": _product(product_id)})
