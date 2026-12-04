"""UC-03 Browse Products, UC-04 Search Products, UC-05 View Product Details (DFD 2.0)."""
from flask import Blueprint, jsonify, request

from ..db import query_all, query_one
from ..errors import ApiError
from ..services import public_product
from ..validators import query_int

bp = Blueprint("catalog", __name__, url_prefix="/api")

SORTS = {
    "name": "p.name COLLATE NOCASE ASC",
    "price_asc": "p.price ASC",
    "price_desc": "p.price DESC",
    "newest": "p.created_at DESC, p.id DESC",
}


@bp.get("/categories")
def list_categories():
    rows = query_all(
        "SELECT c.id, c.name, c.description, "
        "       (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) AS product_count "
        "FROM categories c ORDER BY c.name COLLATE NOCASE"
    )
    return jsonify({"categories": rows})


@bp.get("/products")
def list_products():
    where, params = ["p.is_active = 1"], []
    category_id = request.args.get("category_id")
    if category_id:
        if not category_id.isdigit():
            raise ApiError(400, "Query parameter 'category_id' must be a whole number")
        where.append("p.category_id = ?")
        params.append(int(category_id))
    keyword = (request.args.get("q") or "").strip()
    if keyword:
        where.append("(p.name LIKE ? OR p.description LIKE ? OR p.compatible_models LIKE ? OR c.name LIKE ?)")
        like = f"%{keyword}%"
        params += [like, like, like, like]
    if request.args.get("in_stock") == "true":
        where.append("p.stock_qty > 0")

    order_by = SORTS.get(request.args.get("sort", "name"), SORTS["name"])
    page = query_int("page", 1, maximum=10_000)
    size = query_int("page_size", 20, maximum=100)

    base = f"FROM products p JOIN categories c ON c.id = p.category_id WHERE {' AND '.join(where)}"
    total = query_one(f"SELECT COUNT(*) AS n {base}", params)["n"]
    rows = query_all(
        f"SELECT p.*, c.name AS category_name {base} ORDER BY {order_by} LIMIT ? OFFSET ?",
        params + [size, (page - 1) * size],
    )
    return jsonify({
        "products": [public_product(r) for r in rows],
        "page": page,
        "page_size": size,
        "total": total,
    })


@bp.get("/products/<int:product_id>")
def product_detail(product_id):
    row = query_one(
        "SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id "
        "WHERE p.id = ? AND p.is_active = 1",
        (product_id,),
    )
    if row is None:
        raise ApiError(404, "Product not available")
    return jsonify({"product": public_product(row)})
