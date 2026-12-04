# Database Design

SQLite, one file (`instance/store.db`). The full script is [`app/schema.sql`](../app/schema.sql).
Foreign keys are switched on for every connection (`PRAGMA foreign_keys = ON`).

![ERD](ERD.png)

The editable diagram is `ERD.drawio` (open it at <https://app.diagrams.net>).

## 1. From the analysis models to tables

The data stores of the Data Flow Diagrams (Section 5.6.5) became the tables below.

| Data store (DFD) | Tables |
|---|---|
| D1 Users | `users`, `sessions` |
| D2 Products | `categories`, `products`, `stock_movements` |
| D3 Shopping Carts | `carts`, `cart_items` |
| D4 Orders | `orders`, `order_items`, `order_status_history`, `payments` |
| D5 Suppliers | `suppliers` |
| D6 Supplier Orders | `supplier_orders`, `supplier_order_items` |

The actors map to `users.role`: Customer = `customer`, Order Staff = `staff`, Administrator = `admin`.
Suppliers do not log in (assumption A7), so they are records, not users.

## 2. Tables

| Table | Purpose | Key columns and rules |
|---|---|---|
| `users` | Customers, staff and administrators | `email` UNIQUE (case-insensitive); `role` ∈ customer / staff / admin; only the password **hash** is stored |
| `sessions` | Login tokens | `token_hash` UNIQUE (SHA-256 of the token, the token itself is never stored); `expires_at` |
| `categories` | Product categories | `name` UNIQUE (case-insensitive) |
| `products` | Catalogue and current stock | `sku` UNIQUE; `price > 0`; `stock_qty ≥ 0`; `low_stock_threshold` default 5 (A5); `is_active` |
| `stock_movements` | Audit log of every stock change | `old_qty`, `change_qty`, `new_qty ≥ 0`; `reason` ∈ order / adjustment / supplier_delivery / order_cancel; who and when |
| `carts` | One cart per customer | `customer_id` UNIQUE |
| `cart_items` | Products in a cart | PK (`cart_id`, `product_id`) – a product appears once per cart; `quantity > 0` |
| `orders` | Customer orders | `order_number` UNIQUE (`ORD-YYYYMMDD-XXXXXX`); `status` ∈ the 8 lifecycle statuses; delivery address and phone; `stock_deducted` flag |
| `order_items` | Order lines | `product_name` and `unit_price` copied at purchase time (NFR-07) |
| `order_status_history` | Every status change | old → new status, who, when, note – used for tracking (UC-11) |
| `payments` | Simulated payment attempts | `result` ∈ success / failed; `reference` UNIQUE; **no card data columns** (NFR-05) |
| `suppliers` | Supplier records | `company_name` UNIQUE; `email` required; `is_active` |
| `supplier_orders` | Replenishment orders | `status` ∈ Ordered / Sent / Partially Received / Received / Cancelled; `expected_date` |
| `supplier_order_items` | Lines of a supplier order | `ordered_qty > 0`; `0 ≤ received_qty ≤ ordered_qty` |

## 3. Relationships

| Parent | Child | Cardinality | Meaning |
|---|---|---|---|
| users | sessions | 1 : 0..* | a user can be logged in on several devices |
| users | carts | 1 : 0..1 | a customer has at most one cart |
| carts | cart_items | 1 : 0..* | |
| products | cart_items | 1 : 0..* | |
| users | orders | 1 : 0..* | a customer places orders |
| orders | order_items | 1 : 1..* | an order has at least one line |
| products | order_items | 1 : 0..* | |
| orders | order_status_history | 1 : 1..* | the first row is written when the order is created |
| orders | payments | 1 : 0..* | failed attempts and the successful one |
| categories | products | 1 : 0..* | |
| products | stock_movements | 1 : 0..* | |
| suppliers | supplier_orders | 1 : 0..* | |
| supplier_orders | supplier_order_items | 1 : 1..* | |
| products | supplier_order_items | 1 : 0..* | |

Audit columns (`stock_movements.user_id`, `order_status_history.changed_by`,
`supplier_orders.created_by`) also reference `users.id`.

`ON DELETE CASCADE` is used only for parts that cannot exist alone (cart items, order lines, status
history, payments, supplier order lines, sessions). Products, categories, suppliers and users are
never deleted while they are referenced: products and suppliers are **deactivated** instead, so old
orders stay complete; a category can be deleted only when it has no products.

## 4. Normalisation

The schema is in third normal form. Two values are stored on purpose although they could be
calculated, because they record a fact at a point in time:

* `order_items.product_name` / `unit_price` / `line_total` and `orders.total_amount` – the price the
  customer actually paid must not change when the catalogue price changes later (NFR-07).
* `products.stock_qty` – the current stock, kept consistent with `stock_movements` because both are
  written in the same transaction by one function (`services.change_stock`).

## 5. Keeping the data correct

* **Constraints in the database:** `CHECK` (prices, quantities, statuses, roles), `UNIQUE`
  (e-mail, SKU, order number, category and supplier names), `NOT NULL`, foreign keys.
  Even a wrong query cannot make stock negative.
* **Transactions:** checkout, payment, stock adjustment, supplier delivery and cancellation run in
  `BEGIN IMMEDIATE` transactions, so two customers cannot buy the last item at the same time.
  If anything fails, everything in the step is rolled back.
* **One function for stock:** every stock change goes through `change_stock()`, which writes the
  new quantity and the audit row together.
* **Stock is deducted only after a successful payment** (A2) and re-checked inside the payment
  transaction. A cancelled order gives its stock back only if it had been deducted (`stock_deducted`).
* **SQL injection:** all queries use parameters (`?`); user input is never put into SQL text.

## 6. Low-stock alerts (DT-3)

Alerts are not stored in a table. They are calculated on every request from `products`
(`stock_qty`, `low_stock_threshold`, `is_active`) and the open supplier orders. This way an alert
can never be "forgotten" or out of date: it appears as soon as stock reaches the threshold and
disappears as soon as stock is above it again (for example after a supplier delivery).
An open supplier order means status `Ordered`, `Sent` or `Partially Received` with quantity still
to be delivered for that product.

## 7. Sample data

`app/seed.py` inserts 6 categories, 20 products (prices in TRY, some deliberately low or out of
stock so the alerts can be demonstrated), 3 invented suppliers and the three demo accounts listed
in the README.
