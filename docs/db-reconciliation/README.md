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
| `009_super_admin_bootstrap_hardening.sql` | Present | **Pending / Not yet applied** | Drops `initialize_first_super_admin(uuid)` and creates `initialize_first_super_admin(uuid, text)` |

---

## 2. Critical Drift Findings

1. **`initialize_first_super_admin` Signature Mismatch (CRITICAL):**
   - `workers/adminApi.ts` (`handleAdminBootstrapRoute`) calls RPC `initialize_first_super_admin` with `{ p_uid, p_expected_email }` (expects Migration `009`).
   - Production currently has Migration `003`'s 1-argument `initialize_first_super_admin(p_uid uuid)`. Calling it with `p_expected_email` fails with PostgREST `PGRST202` until `009_super_admin_bootstrap_hardening.sql` is applied.
2. **Remote-Only Migration `20261215074230_security_hardening_trigger_functions`:**
   - Exists in live `supabase_migrations.schema_migrations` (`AI_STUDIO_HANDOFF.md`), absent from `supabase/migrations/`. Note that `005_updated_at_triggers_and_integrity.sql` defines `touch_updated_at()` without an explicit `SET search_path = public`, which likely prompted this remote hardening migration (`ALTER FUNCTION public.touch_updated_at() SET search_path = public` or similar). Run `01_verify_live_drift.sql` to capture the exact live definition before any `supabase db push`.
3. **Optional Manual Payment Evidence (Screenshot / Receipt):**
   - `orders` currently stores `payment_reference` (TrxID text) and `payment_verification_status`, with no private `payment_proof_path` column or private storage bucket (`fuglu-media` is `public = true` for catalog assets).
   - `02_draft_manual_payment_evidence_forward.sql` provides a **draft** forward-only migration creating a non-public `order-payment-proofs` bucket and `orders.payment_proof_path` column should the owner approve receipt uploads.

---

## 3. Operational Rules

- **NEVER** modify or delete applied migrations `001`–`008`.
- Execute `01_verify_live_drift.sql` (read-only) first in Supabase SQL Editor.
- Take a snapshot / backup before applying `009_super_admin_bootstrap_hardening.sql` or any forward migration.
