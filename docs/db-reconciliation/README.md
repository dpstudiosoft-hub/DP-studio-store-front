# DP Fashion — Database & Drift Reconciliation Guide (Phase 2)

**Supabase Project ID:** `tyeebvrgypbjcuivyezz`  
**Status:** Non-Destructive Audit & Forward-Only Readiness Notes (No production SQL executed from this sandbox).

---

## 1. Migration Inventory & Drift Analysis

| Migration File | Repo Status | Reported Live DB Status (`AI_STUDIO_HANDOFF.md`) | Key Objects |
|---|---|---|---|
| `001_initial_schema.sql` | Present | Applied | Core tables, `is_dp_admin()`, `is_dp_super_admin()`, `is_fuglu_admin()`, `fuglu-media` bucket |
| `002_fuglu_master_enhancements.sql` | Present | Applied | Hierarchical `categories`, `promo_codes`, `wishlists`, `site_analytics_events`, `orders` discount/invoice/idempotency |
| `003_security_and_scalability_hardening.sql` | Present | Applied | `initialize_first_super_admin(uuid)`, `manage_admin_account(...)`, `place_order_atomic(...)`, analytics RPCs |
| `004_fk_constraints_and_indexes.sql` | Present | Applied | FK constraints + query indexes |
| `005_updated_at_triggers_and_integrity.sql` | Present | Applied | `touch_updated_at()`, `trg_touch_updated_at_*`, numeric/date constraints |
| `006_rls_customer_admin_isolation.sql` | Present | Applied | Strict public vs owner vs `is_dp_admin()` RLS + `fuglu-media` storage policies |
| `007_atomic_product_inventory_rpc.sql` | Present | Applied | `save_product_atomic(jsonb, jsonb)` |
| `008_production_readiness.sql` | Present | Applied | `payment_transactions`, `email_logs`, `media_assets`, `sync_order_tracking_from_orders()` trigger |
| *(Remote only)* `20261215074230_security_hardening_trigger_functions` | **Not in repo** | Applied in production | Remote trigger/function `search_path` hardening applied outside repo |
| `009_super_admin_bootstrap_hardening.sql` | Present (Staged) | **Staged — Not applied yet** | Live DB verified with 2 active `super_admin` rows and 1-arg `initialize_first_super_admin(uuid)`; keep `009` staged in repo until scheduled cutover |
| `010_manual_payment_evidence.sql` | Present (Staged) | **Staged — Not applied yet** | Adds `orders.payment_proof_path`, `payment_verified_by`, `payment_verified_at`, `payment_rejection_reason`, partial verification queue indexes, and private `order-payment-proofs` bucket + admin RLS |

---

## 2. Critical Drift Findings

1. **`initialize_first_super_admin` Signature Mismatch (Staged — `DEF-01`):**
   - `workers/adminApi.ts` (`handleAdminBootstrapRoute`) calls RPC `initialize_first_super_admin` with `{ p_uid, p_expected_email }` (expects Migration `009`).
   - Production currently has **2 active `super_admin` accounts** and Migration `003`'s 1-argument `initialize_first_super_admin(p_uid uuid)`. Because `admins` is already populated, first-admin bootstrap is closed in live production; keep `009_super_admin_bootstrap_hardening.sql` staged in the repo without executing against live DB yet.
2. **Remote-Only Migration `20261215074230_security_hardening_trigger_functions` (`DEF-02`):**
   - Exists in live `supabase_migrations.schema_migrations` (`AI_STUDIO_HANDOFF.md`), absent from `supabase/migrations/`. Run `01_verify_live_drift.sql` in Supabase SQL Editor and share the read-only output to commit an exact non-destructive tracking file.
3. **Manual MFS Evidence & Storage Hardening (`DEF-06`):**
   - Staged forward-only migration `supabase/migrations/010_manual_payment_evidence.sql` provisions `orders.payment_proof_path`, audit columns (`payment_verified_by`, `payment_verified_at`, `payment_rejection_reason`), and the private `order-payment-proofs` bucket (`public = false`, 5MB JPEG/PNG/WebP limit, admin-only RLS).
   - Companion script `docs/db-reconciliation/03_storage_bucket_hardening.sql` aligns `fuglu-media` (`public = true`, 5MB, JPEG/PNG/WebP) and `order-payment-proofs` MIME/size constraints safely.

---

## 3. Operational Rules

- **NEVER** modify or delete applied migrations `001`–`008`.
- Execute `01_verify_live_drift.sql` (read-only) first in Supabase SQL Editor.
- Take a snapshot / backup before applying `010_manual_payment_evidence.sql`, `03_storage_bucket_hardening.sql`, or `009_super_admin_bootstrap_hardening.sql`.
