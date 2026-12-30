# Phase 1 — Database Schema, 24 SQL Migrations, RPCs, Triggers & Storage Buckets

> **DP Fashion Rule:** Keep DP Fashion's own database project ref, bucket display prefix (if renamed cleanly across both SQL and code — e.g. `dpfashion-media` / `dpfashion-payment-proofs` — OR keep the existing bucket name consistently everywhere without mismatch), and **single-category (`Unstitched Three-Piece` / `আনস্টিচড থ্রি-পিস`) seed data with support for many subcategories**. All **table names, column names, types, constraints, RPC signatures, RLS policies, and grants** MUST match 100%.

---

## 1. Exact Database Object Counts (Verify 100%)
- **Tables (`public.*`):** **20**
- **Views (`public.*`):** **1** (`public.v_admin_directory`)
- **SQL Functions / RPCs (`public.*`):** **18**
- **DB Triggers:** **4**
- **Storage Buckets:** **2** (1 public media bucket `15 MB`, 1 private payment-proofs bucket `5 MB` image-only)
- **Idempotent Migrations (`supabase/migrations/`):** **24** (`001` through `024`)

> **Zero-Numbering Note (CRITICAL):** Database table names do **NOT** contain random numeric suffixes like `orders_1`, `products_1`, `categories1`. Use the exact clean canonical table names listed below.

---

## 2. Exact 20 Tables (`public.*`)

| Domain | Exact Table Names (NO extra numbers/suffixes!) |
| :--- | :--- |
| **Catalog & Inventory** | `categories`, `products`, `product_stock`, `media_assets` |
| **Promotions & Settings** | `promo_codes`, `promo_pages`, `site_settings` |
| **Orders & Payments** | `orders`, `order_tracking`, `payment_transactions` |
| **Customers & Support** | `customers`, `wishlists`, `support_tickets`, `customer_risk_flags` |
| **Admin & Security** | `admins`, `client_access_control` |
| **Logs & Analytics** | `site_analytics_events`, `email_logs`, `sms_logs`, `system_logs` |

### Critical Column & Type Pitfalls (Do NOT Get These Wrong!)
1. **`promo_codes`:** Active window columns are **`starts_at`** and **`expires_at`** — NEVER query a phantom `valid_until` column.
2. **`order_tracking`:** Has 13 tracking columns and does **NOT** contain `items` or full phone PII (public `/api/orders/track` reads `orders` and strips PII server-side).
3. **`orders` (Migration `022`):** Must include:
   - `delivered_at timestamptz`
   - `settled_at timestamptz`
   - `returned_at timestamptz`
   - `archived_at timestamptz`
   - `stock_restored_at timestamptz`
   - Expanded `orders_status_check` allowing all 7 statuses: `'pending'`, `'confirmed'`, `'shipped'`, `'delivered'`, `'settled'`, `'returned_to_sender'`, `'cancelled'`
   - Partial indexes: `idx_orders_settled_at`, `idx_orders_returned_at`, `idx_orders_active_queue`
   - Composite index (`021`): `idx_orders_status_created_at` on `(status, created_at desc)`
   - **`023` Offer & Discount Columns:**
     - `category_discount_bdt numeric(12, 2) not null default 0`
     - `promo_discount_bdt numeric(12, 2) not null default 0`
     - `discount_cap_applied boolean not null default false`
   - **`024` Loyalty Reward Voucher Columns:**
     - `loyalty_discount_bdt numeric(12, 2) not null default 0`
     - `loyalty_discount_percent integer not null default 0` (`0..90` check constraint)
   - **Historical orders are NEVER hard-deleted.**
4. **`customer_risk_flags` (Migrations `019` + `022`):** Must include:
   - Risk flag enum supporting `'none' | 'green' | 'yellow' | 'red'`
   - `return_count integer not null default 0`
   - `last_return_at timestamptz`
   - `account_id text` (nullable, reserved for future ERP/Accounts sync)
5. **`products` array vs JSONB columns (Migrations `020` + `023`):**
   - `tags`, `sizes`, `colors` → PostgreSQL **`text[]`**
   - `images`, `color_options`, `variants` → PostgreSQL **`jsonb`**
   - `in_offer_page boolean not null default false` + partial index **`idx_products_in_offer_page`** (`where in_offer_page = true and is_active = true`)
6. **`admins` & `client_access_control`:** Must support roles `'super_admin' | 'admin' | 'manager'` and `display_name`.
7. **`payment_transactions`:** Must include `gateway_response_json`, refund fields, and 9-state payment status enum.
8. **`system_logs`:** `id bigserial PK`, `direction`, 5 log categories (`orders`, `comms`, `traffic`, etc.).
9. **`wishlists`:** `customer_uid` PK + `text[]` product IDs.
10. **`customers` (Migration `024`):** `uid` PK + `loyalty_reset_at timestamptz`, `active_loyalty_discount_percent integer not null default 0` (`0..90`), `active_loyalty_tier_name text`, `loyalty_redeemed_at timestamptz`.
11. **`product_stock`, `email_logs`, `sms_logs`, `media_assets`, `site_analytics_events`, `payment_transactions`:** `id text PK` (check exact migration definitions).
12. **`sms_logs`:** Uses `recipient_phone`.
13. **`media_assets`:** Includes `folder` and `alt_text`.
14. **`site_analytics_events`:** Includes `product_id` and `order_number`.

---

## 3. Exact 18 SQL Functions / RPCs (`public.*`)
1. **Transactional Commerce & Counts:**
   - `place_order_atomic` (deterministic `(product_id, variant_id)` locks, promo `FOR UPDATE`, 3-zone shipping `dhaka`/`sub_dhaka`/`outside_dhaka`, graceful fallback when optional `promoPageId` is stale/inactive, **Migration `023`:** authoritative category/subcategory discounts from `site_settings.public.cms.discountSettings`, 4-mode `stackingMode` with sequential compounding, `maxTotalDiscountBDT`, offer-item exemptions, and valid color/shade support across all categories while ignoring `'n/a' | 'na' | 'none'`)
   - `update_order_status_atomic` (validates 7-state transitions; `delivered -> settled` promotes `pending_cod -> verified` while preserving `delivered_at`; `confirmed/shipped/delivered -> returned_to_sender` uses idempotent `stock_restored_at IS NULL` stock restore)
   - `save_product_atomic` (Migration `020`: converts `jsonb` arrays → `text[]` for `tags`, `sizes`, `colors`; keeps `images`, `color_options`, `variants` as `jsonb`; **Migration `023`:** persists `in_offer_page`)
   - `get_order_status_counts()` (`service_role`-only, single `GROUP BY status` query)
   - `get_daily_settlement_summary(p_day)` (`service_role`-only, returns settled count, settled BDT amount, returned today count)
2. **Customer Risk & Analytics:**
   - `record_customer_return_risk(p_customer_key, p_returned_at)` (`service_role`-only; atomically increments `return_count`, sets `last_return_at`, auto-marks `'yellow'` at `return_count >= 2` **only** if no manual `'red'`/`'green'` lock is set)
   - `get_admin_order_analytics` (7-status breakdown aware; **Migration `023`:** strict realized paid-and-delivered revenue rule — counts money **ONLY** when `status = 'settled' or (status = 'delivered' and payment_verification_status = 'verified')`)
   - `get_analytics_summary`
3. **Auth / RBAC / Admin Safety:**
   - `is_admin` / brand-scoped admin check function (keep exact signature matching codebase!)
   - `is_super_admin` / brand-scoped super-admin check function
   - `initialize_first_super_admin` (locked down / privileged only)
   - `manage_admin_account`
   - `manage_admin_account_by_email`
   - `prevent_last_super_admin_removal` (trigger function)
4. **Sync / Normalization Triggers:**
   - `normalize_client_access_control`
   - `sync_all_client_access`
   - `sync_client_access_to_admins`
   - `sync_order_tracking_from_orders`

> Every `SECURITY DEFINER` function MUST pin `search_path`, enable RLS on tables, and include explicit `REVOKE`/`GRANT` statements.

---

## 4. Exact 24 Migrations Sequence (`supabase/migrations/`)
1. `001` — Initial schema (catalog, orders, promos, settings, admins, RLS)
2. `002` — Master storefront CMS, wishlists, tickets, analytics
3. `003` — Deterministic `(product_id, variant_id)` locks, promo `FOR UPDATE`
4. `004` — Color variants & swatch mapping
5. `005` — Database integrity hardening
6. `006` — Secure admin bootstrap (remove public bootstrap RPC)
7. `007` — Concurrent admin hardening (close RLS bypass, advisory lock, last Super Admin guard)
8. `008` — Production readiness columns & indexes
9. `009` — `save_product_atomic` RPC
10. `010` — `manager` role support
11. `011` — Order lifecycle & atomic stock restoration on cancel
12. `012` — `payment_transactions`, `email_logs`, `sms_logs`
13. `013` — `get_admin_order_analytics` & template alignment
14. `014` — Email-based admin management (`manage_admin_account_by_email`)
15. `015` — Complete grants & `client_access_control` RBAC sync
16. `016` — `system_logs` table
17. `017` — `sub_dhaka` shipping zone & `place_order_atomic` update
18. `018` — Public media bucket (15 MB, image/video/font MIME allowlist, public read + admin write RLS)
19. `019` — `customer_risk_flags` table
20. `020` — Fix `save_product_atomic` `jsonb -> text[]` for `tags`, `sizes`, `colors`
21. `021` — `idx_orders_status_created_at` + `service_role`-only `get_order_status_counts()`
22. `022` — Post-delivery COD settlement & returns (`delivered_at`, `settled_at`, `returned_at`, `archived_at`, 7-status `orders_status_check`, partial indexes, `customer_risk_flags` return columns, `record_customer_return_risk()`, `get_daily_settlement_summary()`, updated `update_order_status_atomic`, `get_order_status_counts`, `get_admin_order_analytics`)
23. `023` — Offers page flag, split discounts & strict accounting (`products.in_offer_page` + `idx_products_in_offer_page`, `orders.category_discount_bdt` / `promo_discount_bdt` / `discount_cap_applied`, updated `save_product_atomic` persisting `in_offer_page`, updated `place_order_atomic` with `cms.discountSettings` + 4-mode `stackingMode` + `maxTotalDiscountBDT` + offer exemptions + valid color/shade support ignoring `N/A`, and updated `get_admin_order_analytics` counting only realized paid-and-delivered revenue)
24. `024` — Editable loyalty redeem & cycle reset (`customers.loyalty_reset_at`, `active_loyalty_discount_percent`, `active_loyalty_tier_name`, `loyalty_redeemed_at`; `orders.loyalty_discount_bdt`, `loyalty_discount_percent`; updated 16-arg `place_order_atomic` locking `customers` to apply & consume single-use loyalty vouchers)

---

## 5. Storage Buckets (Strict Security)
1. **Public Media Bucket** (e.g., `dpfashion-media`): `public = true`, max **15 MB**, image/video/font MIME allowlist (NO SVG/HTML/JS), public read + admin-only write RLS.
2. **Private Payment Proofs Bucket** (e.g., `dpfashion-payment-proofs`): `public = false`, max **5 MB**, **image-only** MIME types, accessible only via short-lived authenticated signed URLs.
3. **Rule:** Whenever code auto-creates a missing bucket on `404 / Bucket not found`, the default MUST be **`public: false`** (private). Only the public media bucket explicitly opts in with `isPublic: true`.

---

## 6. Copy-Paste Prompt for Phase 1
```text
Execute Phase 1 using 01_PHASE_DATABASE_AND_MIGRATIONS.md.
Audit DP Fashion's supabase/migrations/ folder and align all 20 tables, 1 view (v_admin_directory), 18 SQL functions/RPCs, 4 triggers, and 2 storage buckets.
- Keep DP Fashion's own project refs and single-category (`Unstitched Three-Piece` / `আনস্টিচড থ্রি-পিস`) seed data with support for many subcategories.
- Fix any table names with stray numeric suffixes or missing/wrong columns (especially promo_codes starts_at/expires_at, orders 022/023/024 columns & 7-state check, customers loyalty columns, customer_risk_flags return tracking, products text[] vs jsonb in Migration 020).
- Ensure Migrations 020, 021, 022, 023, and 024 are present and idempotent (including `in_offer_page`, split discount columns, `stackingMode`/`maxTotalDiscountBDT`, loyalty redeem voucher & cycle reset in `place_order_atomic`, valid color/shade support ignoring `N/A`, and strict paid-and-delivered revenue analytics).
- **CRITICAL (NO RISK RULE):** DO **NOT** rename any existing `fuglu`-named DB functions/RPCs! Renaming them can break the live database before launch. Instead, **ONLY LIST** every `fuglu`-named SQL function/RPC/identifier found in your final output so the owner can review them later.
- Verify no syntax/SQL reference mismatches against workers/ and src/.
Return a PASS/FAIL table for every checklist item below.
```

---

## 7. Phase 1 Verification Checklist
- [ ] Exactly **20 tables** with clean canonical names (no stray `1`/`_1` suffixes)
- [ ] **`public.v_admin_directory`** view exists
- [ ] Exactly **24 migrations (`001`–`024`)** present and idempotent
- [ ] **`020`** converts `tags`/`sizes`/`colors` `jsonb -> text[]` cleanly
- [ ] **`021`** creates `idx_orders_status_created_at` + `service_role`-only `get_order_status_counts()`
- [ ] **`022`** adds `delivered_at`, `settled_at`, `returned_at`, `archived_at`, 7-state `orders_status_check`, partial indexes, `customer_risk_flags` return columns, `record_customer_return_risk()`, `get_daily_settlement_summary()`, and upgraded `update_order_status_atomic`
- [ ] **`023`** adds `products.in_offer_page` + `idx_products_in_offer_page`, `orders` split discount columns (`category_discount_bdt`, `promo_discount_bdt`, `discount_cap_applied`), updated `save_product_atomic`, updated `place_order_atomic` (category/subcategory discounts, 4-mode `stackingMode`, `maxTotalDiscountBDT`, offer exemptions, valid color/shade handling ignoring `N/A`), and strict paid-and-delivered `get_admin_order_analytics`
- [ ] **`024`** adds `customers.loyalty_reset_at`, `active_loyalty_discount_percent`, `active_loyalty_tier_name`, `loyalty_redeemed_at`, `orders.loyalty_discount_bdt`/`loyalty_discount_percent`, and updates `place_order_atomic` to apply & consume single-use loyalty discount vouchers atomically
- [ ] **`promo_codes`** uses `starts_at` & `expires_at` (no `valid_until`)
- [ ] Storage bucket defaults to **private (`public: false`)**; payment proofs bucket is private `5 MB` image-only; media bucket is public `15 MB`
- [ ] Existing `fuglu`-named DB functions/RPCs are **NOT renamed** (preserved verbatim) — all occurrences are **explicitly listed** in the final output for later review
