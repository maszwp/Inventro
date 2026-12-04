# API Reference

Base URL: `http://localhost:5000/api` · all bodies are JSON · 57 endpoints

## Conventions

| Topic | Rule |
|---|---|
| Authentication | `Authorization: Bearer <token>` (token from `POST /auth/login`, valid for 8 hours) |
| Roles | 🌐 public · 👤 customer · 📦 staff (the administrator may also use these) · 🔑 administrator |
| Money | Turkish lira (TRY), numbers with up to 2 decimals |
| Time | Stored and returned in **UTC** (`YYYY-MM-DD HH:MM:SS`); convert to local time in the frontend |
| Errors | `{"error": "message", "field": "name"}` – `field` only when a specific input is wrong; some errors add details (e.g. `unavailable_items`, `allowed_next`) |

| Status code | Meaning |
|---|---|
| 200 / 201 | OK / created |
| 400 | Invalid input (message says which field) |
| 401 | Not logged in, wrong login, or session expired |
| 403 | Logged in, but this role may not do it |
| 404 | Not found (also used for another customer's order, so its existence is not revealed) |
| 409 | Not allowed in the current state (out of stock, duplicate, wrong order status, …) |

---

## 1. Accounts – UC-01, UC-02

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/auth/register` | 🌐 | Create a customer account (DT-1) |
| POST | `/auth/login` | 🌐 | Log in, returns a token |
| POST | `/auth/logout` | logged in | End the session |
| GET | `/auth/me` | logged in | Current user |
| PUT | `/auth/me` | logged in | Update `full_name`, `phone`, `address` |

**Register** – body: `full_name`*, `email`*, `password`*, `phone`, `address` (* required)

```json
{ "full_name": "Ayse Yilmaz", "email": "ayse@example.com", "password": "Secret123", "phone": "0555 111 22 33" }
```

DT-1 order of checks and answers:

| Reduced rule | Situation | Answer |
|---|---|---|
| R5 | a required field is empty | 400, `field` = that field |
| R4 | e-mail format invalid | 400, `field` = `email` |
| R1 | e-mail already registered | 409, `field` = `email` |
| R3 | password < 8 characters or not letters + digits | 400, `field` = `password` |
| R2 | all checks pass | 201 `{"message": …, "user": {…}}` |

**Login** – body `{"email": "...", "password": "..."}` → 200

```json
{
  "token": "JyHuBsQErRiU2Q7OxWqRCqYTK48n9o5jWgOByLGFDuM",
  "expires_at": "2026-12-03T05:21:59Z",
  "user": { "id": 3, "full_name": "Demo Customer", "email": "customer@store.test",
            "phone": "0532 000 00 03", "address": "Sisli, Istanbul", "role": "customer" }
}
```

Wrong e-mail and wrong password give the same `401 "Invalid e-mail or password"`.

---

## 2. Catalogue – UC-03, UC-04, UC-05 (public)

| Method | Path | Purpose |
|---|---|---|
| GET | `/categories` | Categories with the number of active products |
| GET | `/products` | Active products – filters below |
| GET | `/products/{id}` | One active product (404 if inactive) |

`GET /products` query parameters

| Parameter | Example | Meaning |
|---|---|---|
| `q` | `iphone 15` | Text found in the name, description, compatible models or category name |
| `category_id` | `1` | Only one category |
| `in_stock` | `true` | Hide out-of-stock products |
| `sort` | `name` (default), `price_asc`, `price_desc`, `newest` | Order |
| `page`, `page_size` | `1`, `20` (max 100) | Paging; the answer contains `total` |

```json
{
  "products": [
    { "id": 1, "sku": "CASE-IP15-CLR", "name": "Clear Silicone Case",
      "description": "Slim transparent case with raised edges.", "category_id": 1,
      "category": "Phone Cases", "price": 249.9, "compatible_models": "iPhone 15",
      "image_url": null, "stock_qty": 42, "availability": "in_stock" }
  ],
  "page": 1, "page_size": 20, "total": 20
}
```

`availability` is `in_stock` or `out_of_stock`. Internal fields (threshold, alerts) are never sent to customers.

---

## 3. Cart – UC-06, UC-08 (👤)

| Method | Path | Body | Purpose |
|---|---|---|---|
| GET | `/cart` | – | Cart with items, `item_count`, `total` |
| POST | `/cart/items` | `{"product_id": 14, "quantity": 2}` | Add (quantity default 1) |
| PATCH | `/cart/items/{product_id}` | `{"quantity": 3}` | Change quantity (`0` removes) |
| DELETE | `/cart/items/{product_id}` | – | Remove one item |
| DELETE | `/cart` | – | Empty the cart |

Every change checks stock (UC-08). Asking for more than is in stock limits the quantity and adds a `warning`;
an out-of-stock product gives 409.

```json
{
  "cart": {
    "items": [ { "product_id": 14, "name": "20,000 mAh PD Power Bank", "sku": "PB-20K-PD",
                 "image_url": null, "unit_price": 999.9, "quantity": 2, "subtotal": 1999.8,
                 "stock_qty": 2, "available": true } ],
    "item_count": 2,
    "total": 1999.8
  },
  "warning": "Only 2 in stock; quantity was limited to 2"
}
```

---

## 4. Orders and simulated payment – UC-07, UC-09, UC-10, UC-11 (👤)

| Method | Path | Purpose |
|---|---|---|
| POST | `/orders` | Checkout: create the order from the cart (`Pending Payment`) |
| POST | `/orders/{id}/pay` | Simulated payment |
| GET | `/orders` | My orders (newest first) |
| GET | `/orders/{id}` | Order with items, status history and payments |
| GET | `/orders/{id}/tracking` | Current status and timeline |

**Checkout** – body (optional): `{"delivery_address": "...", "contact_phone": "..."}`.
If omitted, the address and phone of the profile are used; if the profile has none → 400.

DT-2 behaviour:

| Reduced rule | Situation | Answer |
|---|---|---|
| R5 | not logged in | 401 |
| R4 | cart empty | 400 `"Your cart is empty"` |
| R3 | some items not in stock | 409 with `unavailable_items: [{product_id, name, requested, available}]` |
| R2 | payment `fail` | 200, `payment.result = "failed"`, status `Payment Failed`, cart kept, retry allowed |
| R1 | payment `success` | 200, status `Confirmed`, stock deducted, bought items removed from the cart |

Sending the same checkout twice (double click) returns the same pending order with
`"reused_pending_order": true` (NFR-06).

**Pay** – body `{"simulate": "success"}` or `{"simulate": "fail"}` (default `success`).
No card data is accepted. Stock is checked again at payment time; if an item sold out meanwhile,
the order is cancelled and 409 is returned (nothing is charged).

```json
{
  "payment": { "result": "success", "reference": "SIM-525D79B3C291", "amount": 1999.8 },
  "message": "Payment successful. Your order number is ORD-20261202-D57E65.",
  "order": { "id": 1, "order_number": "ORD-20261202-D57E65", "status": "Confirmed",
             "total_amount": 1999.8, "items": [ … ], "status_history": [ … ], "payments": [ … ] }
}
```

**Tracking**

```json
{
  "order_number": "ORD-20261202-D57E65",
  "current_status": "Confirmed",
  "timeline": [
    { "status": "Pending Payment", "changed_at": "2026-12-02 21:21:59" },
    { "status": "Confirmed", "changed_at": "2026-12-02 21:21:59" }
  ]
}
```

---

## 5. Order Staff – UC-12, UC-13, UC-14 (📦)

| Method | Path | Body | Purpose |
|---|---|---|---|
| GET | `/staff/orders` | – | Queue: `Confirmed`, `Preparing`, `Ready for Dispatch`, oldest first. `?status=Shipped` shows another status |
| GET | `/staff/orders/{id}` | – | Order details |
| POST | `/staff/orders/{id}/start` | – | `Confirmed` → `Preparing` (409 if someone already started it) |
| PATCH | `/staff/orders/{id}/status` | `{"status": "Shipped", "note": "Courier: …"}` | Next step only |

Every queue row has `next_status`. A skipped step gives
`409 {"error": "...", "current_status": "Confirmed", "allowed_next": ["Preparing"]}`.

---

## 6. Administrator – catalogue, UC-15, UC-16 (🔑)

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/categories` | All categories with product counts |
| POST | `/admin/categories` | `{"name": "...", "description": "..."}` (409 if the name exists) |
| PUT | `/admin/categories/{id}` | Rename / change description |
| DELETE | `/admin/categories/{id}` | Only when no product uses it (else 409) |
| GET | `/admin/products` | All products, `?status=active\|inactive`, `?q=`, `?category_id=`; includes stock level |
| GET | `/admin/products/{id}` | One product |
| POST | `/admin/products` | Create – see body below |
| PATCH | `/admin/products/{id}` | Change any field except `stock_qty` (use inventory endpoints) |
| POST | `/admin/products/{id}/deactivate` | Hide from customers (kept for old orders) |
| POST | `/admin/products/{id}/activate` | Show again |

```json
{ "sku": "CASE-P8-GRN", "name": "Green Silicone Case", "category_id": 1, "price": 199.9,
  "compatible_models": "Google Pixel 8", "description": "...", "image_url": "...",
  "stock_qty": 10, "low_stock_threshold": 5 }
```

Required: `sku` (unique), `name`, `category_id`, `price` (> 0). `stock_qty` default 0, `low_stock_threshold` default 5.

---

## 7. Administrator – inventory and alerts, UC-17, UC-18 (🔑)

| Method | Path | Body | Purpose |
|---|---|---|---|
| GET | `/admin/inventory` | – | Stock list, `?level=OK\|LOW\|OUT` |
| POST | `/admin/inventory/{id}/adjust` | `{"new_quantity": 40, "reason": "Stock count"}` or `{"change": -2, "reason": "Damaged"}` | Change stock (reason required, cannot go below 0) |
| PATCH | `/admin/inventory/{id}/threshold` | `{"low_stock_threshold": 8}` | Change the alert level |
| GET | `/admin/inventory/{id}/movements` | – | Every stock change: who, when, old → new, reason |
| GET | `/admin/alerts` | – | Low-stock alerts (DT-3) |

```json
{
  "alerts": [
    { "product_id": 14, "sku": "PB-20K-PD", "name": "20,000 mAh PD Power Bank",
      "category_name": "Power Banks", "stock_qty": 0, "low_stock_threshold": 4,
      "alert": "OUT", "message": "Out of stock", "reorder_pending": false,
      "open_supplier_orders": [], "suggested_action": "suggest_supplier_order" }
  ],
  "count": 5
}
```

`alert` is `LOW` or `OUT`; `suggested_action` is `suggest_supplier_order` or `reorder_pending`.
Alerts are computed from the current data on every request, so they disappear as soon as stock is above the threshold.

---

## 8. Administrator – suppliers, UC-19, UC-20, UC-21 (🔑)

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/suppliers` | List, `?status=active\|inactive` |
| GET | `/admin/suppliers/{id}` | One supplier |
| POST | `/admin/suppliers` | `{"company_name"*, "email"*, "contact_person", "phone", "address"}` |
| PUT | `/admin/suppliers/{id}` | Update (same body) |
| POST | `/admin/suppliers/{id}/deactivate` | Not allowed while it has open supplier orders (409) |
| POST | `/admin/suppliers/{id}/activate` | |
| GET | `/admin/supplier-orders` | List, `?status=`, `?supplier_id=` |
| GET | `/admin/supplier-orders/{id}` | Details with ordered / received / remaining quantities |
| POST | `/admin/supplier-orders` | Create (status `Ordered`) |
| POST | `/admin/supplier-orders/{id}/send` | `Ordered` → `Sent` |
| POST | `/admin/supplier-orders/{id}/receive` | Record a delivery, stock increases |
| POST | `/admin/supplier-orders/{id}/cancel` | Only `Ordered` or `Sent` |

Create:

```json
{ "supplier_id": 1, "expected_date": "2026-12-20", "notes": "Urgent",
  "items": [ { "product_id": 14, "quantity": 10 } ] }
```

Rules: supplier must be active · at least one item · one open supplier order per product (409 otherwise).

Receive (partial deliveries allowed):

```json
{ "items": [ { "product_id": 14, "received_qty": 4 } ] }
```

The status becomes `Partially Received` or `Received`; receiving more than the remaining quantity gives 400.

---

## 9. Administrator – customer orders and reports, UC-22, UC-23 (🔑)

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/orders` | All orders, `?status=`, `?q=` (order number, customer name or e-mail), `?from=YYYY-MM-DD&to=YYYY-MM-DD` |
| GET | `/admin/orders/{id}` | Full details |
| POST | `/admin/orders/{id}/cancel` | `{"reason": "..."}` – before `Shipped` only; stock is put back if it was deducted |
| GET | `/admin/dashboard` | Orders per status, today's sales, low / out-of-stock counts, open supplier orders |
| GET | `/admin/reports/sales` | Orders, revenue, items sold, average order, per day, best sellers. `?from=&to=` |
| GET | `/admin/reports/stock` | Every product with level and stock value |
| GET | `/admin/reports/supplier-orders` | Supplier orders with ordered / received totals |

Add `?format=csv` to any report to download it as a CSV file (opens in Excel).
Sales count only paid orders that were not cancelled.

```json
{
  "from": null, "to": null, "orders": 1, "revenue": 1999.8, "items_sold": 2, "average_order_value": 1999.8,
  "per_day": [ { "day": "2026-12-02", "orders": 1, "revenue": 1999.8 } ],
  "best_sellers": [ { "product_id": 14, "product_name": "20,000 mAh PD Power Bank", "quantity": 2, "revenue": 1999.8 } ]
}
```

---

## 10. Other

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | `{"status": "ok"}` – check that the server runs |
