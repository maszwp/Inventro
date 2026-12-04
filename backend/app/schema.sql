-- Online Mobile Accessories Store - database schema (SQLite)
-- Tables follow the data stores of the analysis models:
-- D1 Users, D2 Products, D3 Shopping Carts, D4 Orders, D5 Suppliers, D6 Supplier Orders

PRAGMA foreign_keys = ON;

-- D1 Users ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name       TEXT    NOT NULL,
    email           TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    phone           TEXT,
    address         TEXT,
    password_hash   TEXT    NOT NULL,
    role            TEXT    NOT NULL DEFAULT 'customer'
                    CHECK (role IN ('customer', 'staff', 'admin')),
    is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  TEXT    NOT NULL UNIQUE,
    expires_at  TEXT    NOT NULL,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- D2 Products -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS categories (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT
);

CREATE TABLE IF NOT EXISTS products (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    sku                 TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    name                TEXT    NOT NULL,
    description         TEXT,
    category_id         INTEGER NOT NULL REFERENCES categories(id),
    price               REAL    NOT NULL CHECK (price > 0),
    compatible_models   TEXT,
    image_url           TEXT,
    stock_qty           INTEGER NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
    low_stock_threshold INTEGER NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
    is_active           INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at          TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at          TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- every stock change is logged (who, when, old value, new value, reason)
CREATE TABLE IF NOT EXISTS stock_movements (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id  INTEGER NOT NULL REFERENCES products(id),
    change_qty  INTEGER NOT NULL,
    old_qty     INTEGER NOT NULL,
    new_qty     INTEGER NOT NULL CHECK (new_qty >= 0),
    reason      TEXT    NOT NULL
                CHECK (reason IN ('order', 'adjustment', 'supplier_delivery', 'order_cancel')),
    note        TEXT,
    user_id     INTEGER REFERENCES users(id),
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- D3 Shopping Carts -------------------------------------------------------
CREATE TABLE IF NOT EXISTS carts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cart_items (
    cart_id     INTEGER NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    product_id  INTEGER NOT NULL REFERENCES products(id),
    quantity    INTEGER NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (cart_id, product_id)
);

-- D4 Orders ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS orders (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    order_number     TEXT    NOT NULL UNIQUE,
    customer_id      INTEGER NOT NULL REFERENCES users(id),
    status           TEXT    NOT NULL DEFAULT 'Pending Payment'
                     CHECK (status IN ('Pending Payment', 'Payment Failed', 'Confirmed', 'Preparing',
                                       'Ready for Dispatch', 'Shipped', 'Delivered', 'Cancelled')),
    delivery_address TEXT    NOT NULL,
    contact_phone    TEXT    NOT NULL,
    total_amount     REAL    NOT NULL CHECK (total_amount >= 0),
    stock_deducted   INTEGER NOT NULL DEFAULT 0 CHECK (stock_deducted IN (0, 1)),
    created_at       TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- purchase-time name and price are copied so old orders never change
CREATE TABLE IF NOT EXISTS order_items (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id   INTEGER NOT NULL REFERENCES products(id),
    product_name TEXT    NOT NULL,
    unit_price   REAL    NOT NULL CHECK (unit_price > 0),
    quantity     INTEGER NOT NULL CHECK (quantity > 0),
    line_total   REAL    NOT NULL
);

CREATE TABLE IF NOT EXISTS order_status_history (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    old_status  TEXT,
    new_status  TEXT    NOT NULL,
    changed_by  INTEGER REFERENCES users(id),
    note        TEXT,
    changed_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- simulated payments only: no card number, CVV or bank data is ever stored
CREATE TABLE IF NOT EXISTS payments (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    amount      REAL    NOT NULL,
    result      TEXT    NOT NULL CHECK (result IN ('success', 'failed')),
    reference   TEXT    NOT NULL UNIQUE,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- D5 Suppliers ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS suppliers (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    company_name   TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    contact_person TEXT,
    email          TEXT    NOT NULL,
    phone          TEXT,
    address        TEXT,
    is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- D6 Supplier Orders ------------------------------------------------------
CREATE TABLE IF NOT EXISTS supplier_orders (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_id   INTEGER NOT NULL REFERENCES suppliers(id),
    status        TEXT    NOT NULL DEFAULT 'Ordered'
                  CHECK (status IN ('Ordered', 'Sent', 'Partially Received', 'Received', 'Cancelled')),
    expected_date TEXT,
    notes         TEXT,
    created_by    INTEGER REFERENCES users(id),
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS supplier_order_items (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_order_id INTEGER NOT NULL REFERENCES supplier_orders(id) ON DELETE CASCADE,
    product_id        INTEGER NOT NULL REFERENCES products(id),
    ordered_qty       INTEGER NOT NULL CHECK (ordered_qty > 0),
    received_qty      INTEGER NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
    CHECK (received_qty <= ordered_qty)
);

-- indexes for the most common look-ups
CREATE INDEX IF NOT EXISTS idx_products_category   ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer     ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_status       ON orders(status);
CREATE INDEX IF NOT EXISTS idx_order_items_order   ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_history_order       ON order_status_history(order_id);
CREATE INDEX IF NOT EXISTS idx_movements_product   ON stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_sup_items_order     ON supplier_order_items(supplier_order_id);
CREATE INDEX IF NOT EXISTS idx_sup_items_product   ON supplier_order_items(product_id);
