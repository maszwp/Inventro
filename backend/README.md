# Online Mobile Accessories Store – Backend API

Server-side application and database for the **Online Mobile Accessories Store** term project
(SWE307 Software Systems Analysis and Design, Istinye University, Fall 2026).

The API covers every function in the analysis models (Section 5.6 of the report):
customer accounts, catalogue and search, shopping cart, checkout with **simulated** payment,
order fulfilment by Order Staff, product / category / inventory management, low-stock alerts,
suppliers and supplier orders, customer order management and reports.

| | |
|---|---|
| Language | Python 3.9 or newer |
| Framework | Flask 3 (REST API, JSON) |
| Database | SQLite (file database, no server to install) |
| Tests | pytest – 84 automated tests |
| Role in the team | Part 5 – Backend & Database Developer |

---

## 1. Quick start

```bash
# 1) get the code
git clone https://github.com/maszwp/Inventro.git
cd Inventro/backend

# 2) create a virtual environment and install the two dependencies
python -m venv .venv
# Windows:      .venv\Scripts\activate
# macOS/Linux:  source .venv/bin/activate
pip install -r requirements.txt

# 3) run
python run.py
```

The first run creates `instance/store.db` and fills it with sample data
(6 categories, 20 products, 3 suppliers, 3 user accounts).
Open <http://localhost:5000/api/health> – it should answer `{"status": "ok"}`.

To start again with a clean database, stop the server and delete `instance/store.db`.

### Demo accounts

| Role | E-mail | Password |
|---|---|---|
| Administrator | `admin@store.test` | `Admin12345` |
| Order Staff | `staff@store.test` | `Staff12345` |
| Customer | `customer@store.test` | `Customer123` |

New customers can register through `POST /api/auth/register`.

The backend originated in the [Mobile Accessories Retail course project](https://github.com/emircanalcan/Mobile-Accessories-Retail). See the [Inventro project guide](../README.md) for the storefront and the current Windows edition.
Staff and administrator accounts are created only in the seed data (no public sign-up for them).

### Settings (environment variables, all optional)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `5000` | Port of the server |
| `STORE_DB` | `instance/store.db` | Path of the SQLite file |
| `TOKEN_HOURS` | `8` | How long a login stays valid |
| `CORS_ORIGINS` | `*` | Allowed frontend origins, comma separated, e.g. `http://localhost:5173` |
| `FLASK_DEBUG` | – | Set to `1` for auto-reload while developing |

---

## 2. Project structure

```
backend/
├── run.py                  start the server (creates and seeds the database on first run)
├── requirements.txt
├── app/
│   ├── __init__.py         application factory, CORS, blueprint registration
│   ├── schema.sql          all tables, keys and constraints
│   ├── db.py               connection, transactions, query helpers
│   ├── auth.py             login sessions (token), role checks
│   ├── rules.py            business rules from Section 5.6 (DT-1, DT-3, order lifecycle)
│   ├── services.py         shared logic: stock changes + audit log, order status log
│   ├── validators.py       input validation helpers
│   ├── errors.py           JSON error responses
│   ├── seed.py             sample data
│   └── routes/
│       ├── auth_routes.py      UC-01, UC-02
│       ├── catalog.py          UC-03, UC-04, UC-05
│       ├── cart.py             UC-06, UC-08
│       ├── orders.py           UC-07, UC-09, UC-10, UC-11  (DT-2)
│       ├── staff.py            UC-12, UC-13, UC-14
│       ├── admin_catalog.py    UC-15, UC-16
│       ├── admin_inventory.py  UC-17, UC-18  (DT-3)
│       ├── admin_suppliers.py  UC-19, UC-20, UC-21
│       └── admin_orders.py     UC-22, UC-23, dashboard
├── tests/                  pytest suite (one test per reduced decision-table rule + flows)
└── docs/
    ├── API.md              every endpoint with request / response examples
    ├── DATABASE.md         tables, relationships, constraints, design decisions
    ├── TESTING.md          what is tested and the latest result
    ├── ERD.png / ERD.drawio  entity relationship diagram (editable in diagrams.net)
    └── postman_collection.json
```

---

## 3. Connecting the frontend

* Base URL: `http://localhost:5000/api`
* All requests and responses are JSON.
* Log in with `POST /api/auth/login`, keep the returned `token`, and send it on every
  protected request:

```js
const API = "http://localhost:5000/api";

async function api(path, { method = "GET", body, token } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw { status: res.status, ...data };   // data.error = message to show
  return data;
}

// example
const { token, user } = await api("/auth/login", {
  method: "POST",
  body: { email: "customer@store.test", password: "Customer123" },
});
const { products } = await api("/products?q=iphone&sort=price_asc");
```

* Errors always look like `{"error": "message for the user", "field": "email"}`
  (`field` only when one input is wrong). Show `error` to the user.
* `401` → not logged in or the session expired (go to the login page);
  `403` → logged in but the role is not allowed.
* Use `user.role` (`customer`, `staff`, `admin`) to decide which pages to show.

The full list of endpoints is in [docs/API.md](docs/API.md).
A ready-made Postman collection is in `docs/postman_collection.json`
(run *Login – Customer / Staff / Admin* first; the tokens are saved automatically).

---

## 4. Business rules (from Section 5.6)

| Rule | Where | Behaviour |
|---|---|---|
| DT-1 Registration | `rules.check_registration` | Checked in order: required fields → e-mail format → e-mail already registered → password (≥ 8 characters, letters and digits). The first failed check is returned. |
| DT-2 Checkout | `routes/orders.py` | Must be a logged-in customer → cart not empty → all items in stock → simulated payment. Success: stock deducted, cart cleared, status `Confirmed`. Failure: `Payment Failed`, retry allowed. |
| DT-3 Low stock | `rules.low_stock_actions` | Inactive product → no alert. Stock above threshold → no alert. 1..threshold → **LOW**, 0 → **OUT**. With an open supplier order the alert shows *reorder pending*, otherwise *suggest supplier order*. |
| Order lifecycle | `rules.NEXT_STATUS` | `Pending Payment` → (`Payment Failed` ↔ retry) → `Confirmed` → `Preparing` → `Ready for Dispatch` → `Shipped` → `Delivered`. Staff can only move one step forward. |
| Cancellation (A6) | `admin_orders.cancel_order` | Administrator only, any time before `Shipped`. If stock was deducted it is put back. |
| Supplier orders | `admin_suppliers.py` | `Ordered` → `Sent` → `Partially Received` → `Received` (or `Cancelled` before delivery). Received quantities increase stock automatically. One open supplier order per product. |

Assumptions A1–A8 of the analysis (browsing without login, stock deducted only after a successful
payment, default threshold 5, suppliers do not log in, Administrator specialises Order Staff, …)
are all implemented.

---

## 5. Requirements coverage

| Requirement | Implemented by |
|---|---|
| FR-01 Register | `POST /auth/register` |
| FR-02 Log in / log out | `POST /auth/login`, `POST /auth/logout` |
| FR-03 Active products and categories | `GET /categories`, `GET /products` |
| FR-04 Search by keyword / category | `GET /products?q=…&category_id=…` |
| FR-05 Product details and availability | `GET /products/{id}` |
| FR-06, FR-07 Cart | `/cart`, `/cart/items` |
| FR-08 Stock check before order | cart endpoints, `POST /orders`, re-check in `POST /orders/{id}/pay` |
| FR-09 Order with delivery / contact details | `POST /orders` |
| FR-10 Simulated payment | `POST /orders/{id}/pay` |
| FR-11 Order record and status | `orders`, `order_items`, `order_status_history` tables |
| FR-12, FR-13 Order history and status | `GET /orders`, `GET /orders/{id}`, `GET /orders/{id}/tracking` |
| FR-14 Products | `/admin/products` |
| FR-15 Categories | `/admin/categories` |
| FR-16 Inventory | `/admin/inventory` |
| FR-17 Low-stock detection | `GET /admin/alerts` |
| FR-18 Suppliers and supplier orders | `/admin/suppliers`, `/admin/supplier-orders` |
| FR-19 Manage customer orders | `/admin/orders` |
| FR-20, FR-21, FR-22 Order Staff | `/staff/orders` |
| FR-23 Reports | `/admin/reports/sales`, `/stock`, `/supplier-orders` (JSON or CSV), `/admin/dashboard` |

| Non-functional requirement | How |
|---|---|
| NFR-03 Security | Salted password hashing (Werkzeug, scrypt), random session tokens stored only as SHA-256 hashes, expiry, role checks on every protected endpoint, parameterised SQL everywhere. |
| NFR-04 Privacy | Only the data needed for an order is stored; login errors do not reveal whether an e-mail exists; customers can only see their own orders. |
| NFR-05 Payment safety | The payment endpoint accepts only `{"simulate": "success" \| "fail"}`; no card, CVV or bank field exists in the database. |
| NFR-06 Reliability | A repeated checkout reuses the same pending order (no duplicates); stock changes run in `BEGIN IMMEDIATE` transactions; stock is re-checked at payment. |
| NFR-07 Data integrity | `order_items` keep the purchase-time name and price; `CHECK`, `UNIQUE` and foreign-key constraints in the schema; every stock change is logged in `stock_movements`. |
| NFR-08 Maintainability | Rules and statuses in one module (`rules.py`), one blueprint per functional area, documented API and schema, automated tests. |

---

## 6. Tests

```bash
python -m pytest            # all tests
python -m pytest -v         # one line per test
```

Each test uses its own temporary database, so the tests never touch `instance/store.db`.
See [docs/TESTING.md](docs/TESTING.md) for the list of cases.
