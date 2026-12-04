# Automated Tests

Run from the project folder:

```bash
python -m pytest -v
```

Each test creates a fresh temporary database with the sample data, so tests are independent and
never change `instance/store.db`.

**Latest result: 84 passed, 0 failed** (Python 3.13, Flask 3.1, 3 December 2026).

## 1. Decision tables (Section 5.6.6)

Every reduced rule has its own test, named after the rule number in the report.

| Table | Rule | Test | Expected result |
|---|---|---|---|
| DT-1 | complete table, 16 rules | `test_dt1_complete_table` (16 cases) | the first failed check decides the message |
| DT-1 | R1 e-mail already registered | `test_dt1_r1_email_already_registered` | 409 |
| DT-1 | R2 all checks pass | `test_dt1_r2_all_checks_pass` | 201, account created |
| DT-1 | R3 weak password | `test_dt1_r3_weak_password` | 400, field `password` |
| DT-1 | R4 invalid e-mail format | `test_dt1_r4_invalid_email_format` | 400, field `email` |
| DT-1 | R5 required field missing | `test_dt1_r5_missing_required_field` | 400, field `full_name` |
| DT-2 | R1 payment successful | `test_dt2_r1_payment_success` | `Confirmed`, stock deducted, cart cleared |
| DT-2 | R2 payment failed | `test_dt2_r2_payment_failed_no_stock_change` | `Payment Failed`, stock and cart unchanged |
| DT-2 | R3 item not in stock | `test_dt2_r3_not_enough_stock` | 409 with the unavailable items |
| DT-2 | R4 empty cart | `test_dt2_r4_empty_cart` | 400 |
| DT-2 | R5 not logged in | `test_dt2_r5_not_logged_in` | 401 |
| DT-3 | R1 active, stock OK | `test_dt3_r1_stock_ok_no_alert` | no alert |
| DT-3 | R2 LOW, open supplier order | `test_dt3_r2_low_stock_reorder_pending` | LOW + reorder pending |
| DT-3 | R3 LOW, no supplier order | `test_dt3_r3_low_stock_suggests_order` | LOW + suggest supplier order |
| DT-3 | R4 OUT, open supplier order | `test_dt3_r4_out_of_stock_reorder_pending` | OUT + reorder pending |
| DT-3 | R5 OUT, no supplier order | `test_dt3_r5_out_of_stock_suggests_order` | OUT + suggest supplier order |
| DT-3 | R6 inactive product | `test_dt3_r6_inactive_product_no_alert` | no alert |

## 2. Use cases and flows

| Area | Tests |
|---|---|
| Accounts (UC-01, UC-02) | password stored as hash · login + profile · same error for wrong e-mail and wrong password · logout ends the session · expired token rejected · profile update |
| Roles | anonymous → 401, customer/staff on admin endpoints → 403, staff cannot cancel orders, administrator can use staff endpoints |
| Catalogue (UC-03 – UC-05) | category and product lists · keyword and category filter · out-of-stock product marked · inactive product hidden |
| Cart (UC-06, UC-08) | add / update / remove · quantity limited to stock · out-of-stock product cannot be added · invalid input rejected |
| Checkout and payment (UC-07, UC-09) | retry after a failed payment · stock re-checked at payment · cannot pay twice · double click reuses the pending order · new checkout cancels an old unpaid order · items added to the cart later are kept · address required when the profile has none |
| Order history and tracking (UC-10, UC-11) | a customer sees only his/her own orders · tracking timeline |
| Fulfilment (UC-12 – UC-14) | full lifecycle Confirmed → Delivered · a step cannot be skipped · unpaid order cannot be prepared |
| Products and categories (UC-15, UC-16) | create / update · validation (price, stock, category, duplicate SKU, invalid numbers) · stock not editable through product update · category name unique, category with products cannot be deleted |
| Inventory (UC-17, UC-18) | adjust by change or new quantity, reason required, never below 0 · threshold boundary (stock = threshold is LOW) · alert disappears after a delivery |
| Suppliers (UC-19 – UC-21) | create / duplicate / invalid e-mail / deactivate · Ordered → Sent → Partially Received → Received with stock increase · over-delivery rejected · one open order per product · cancel rules · inactive supplier cannot get orders |
| Customer orders (UC-22) | cancel restores stock · shipped order cannot be cancelled · search and status filter |
| Reports (UC-23) | sales totals and best sellers · CSV export · cancelled orders not counted · stock report and dashboard |
| Data integrity | two customers paying for the last item at the same moment: only one succeeds · the database itself rejects negative stock · unknown URL returns a JSON 404 |

## 3. Manual check with Postman

`docs/postman_collection.json` contains every endpoint in the order of a demo:
log in as the three roles → browse → cart → checkout → failed and successful payment →
staff fulfilment → administrator alerts, supplier order, delivery, reports.
