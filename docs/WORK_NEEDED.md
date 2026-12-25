# Work Needed — DP Fashion vs AppX Standard Template v2.3 Gap Audit

**Reference Specification:** `public/assets/aistudio/appx_feature_manual_a8895134_608c1606.pdf` (AppX Commerce Platform v2.3, 10 pages — supersedes v2.1 19-page PDF)
**Tracking Companion:** [`docs/WORK_DONE.md`](./WORK_DONE.md) · Root Living Backlog: [`WORK_NEEDED.md`](../WORK_NEEDED.md)
**Rule:** Every task implemented is moved to `WORK_DONE.md` / `docs/WORK_DONE.md` immediately upon completion, verified by code/tests, and tracked here until resolved.

---

## Baseline Parity (Implemented in DP Fashion)
- [x] React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Edge Worker BFF (`workers/`) + Supabase Postgres
- [x] Access-control redesign: `public.client_access_control`, `public.admins`, `public.v_admin_directory`, `is_app_admin()`, `is_app_super_admin()`, `prevent_last_super_admin_removal()`, `normalize_client_access_control()`, `sync_client_access_to_admins()`, `sync_all_client_access()`
- [x] Core schema tables (20/20 declared across 20 migrations): `admins`, `client_access_control`, `categories`, `products`, `product_stock`, `promo_pages`, `promo_codes`, `customers`, `customer_risk_flags`, `orders`, `order_tracking`, `support_tickets`, `site_settings`, `wishlists`, `site_analytics_events`, `payment_transactions`, `email_logs`, `sms_logs`, `media_assets`, `system_logs`
- [x] Atomic RPCs & triggers: `save_product_atomic`, `place_order_atomic`, `update_order_status_atomic`, `manage_admin_account`, `manage_admin_account_by_email`, `sync_order_tracking_from_orders`, `get_analytics_summary`, `get_admin_order_analytics`, `check_dp_foundation_health`, `touch_updated_at`
- [x] 13 Admin CMS tabs (`01 Orders & Inbox` through `13 System Logs & Traffic`) with `*Super Admin Only` badges on tabs `07–11` & `13`
- [x] Resilient Cloudflare Turnstile + honeypot + per-IP fallback rate limiting
- [x] Safe backdrop dismissal on modals/drawers (`useSafeBackdropClose`)
- [x] Rotating round crest seal respecting `prefers-reduced-motion`
- [x] PDF-1.4 Commercial Invoice + browser print invoice parity
- [x] Meta CAPI dedup + Resend/Postmark/Webhook email service + SSLCommerz + Manual MFS adapters
- [x] Flexible BD phone normalization (`০-৯` → ASCII, 11/13/`+88` formats)
- [x] `ErrorBoundary` + `/api/telemetry/client-error` endpoint
- [x] Centered brand-neutral Admin CMS login + lower-left Daily Summary box + 5 side-by-side payment tiles

---

## Active Task Queue (AppX v2.3 Gaps)

| ID | Priority | Area | Gap vs AppX v2.3 | Status |
|---|---|---|---|---|
| **T25** | P0 | Dual-Pipeline AI & Circuit Breakers | Split `aiConfig` → `aiConfigCustomerService` & `aiConfigStoreManager`, strict `workers_ai` exclusion on Store Manager, per-slot cooldowns (`5m` 429 / `60s` transient, reset on save), hard wall-clock budgets (`12s` CS / `22s` Store Manager), 2 slim auto-collapsing Failover Bars | DONE |
| **T26** | P0 | Customer Service Hardening | Text & numbers only (HTTP 400 on media/audio/file), 600-char cap, `12 req/min` IP limit, top-6 compact catalog, 90s normalized reply Edge cache, expanded Tier 1 (promos + contact/showroom) | DONE |
| **T27** | P1 | Store Manager Efficiency | Upgrade vision compression to `768px` WebP `0.76` (JPEG `0.76` fallback), deterministic zero-LLM fast paths (analytics, single-zone delivery, order status), `idempotencyKey` dedup | DONE |
| **T28** | P1 | SQL Migration #20 | Emit explicit `save_product_atomic` with deduplicated `text[]` casting (`jsonb_array_elements_text`) fixing missing body in v2.1 migration header | DONE |
| **T29** | P2 | Promo Reel Builder | Lightweight `15 fps / 450 kbps` `.webm` Canvas + `MediaRecorder` promo reel builder in Tab 11 | DONE |

---

## Previously Completed Tasks (T01–T24)
All tasks **T01–T24** are verified complete — full details in [`docs/WORK_DONE.md`](./WORK_DONE.md).

---

## External / Pending User-Side Items (Not Auto-Run)
- **Pending Live Supabase Migrations (Required):** Execute `supabase/migrations/20261223015000_appx_v2_parity.sql`, `supabase/migrations/20261223023000_appx_v2_1_parity.sql`, and `supabase/migrations/20261225010000_appx_v2_3_save_product_atomic.sql` in the Supabase SQL Editor (no live Supabase credentials exist in this container).
- **Cloudflare Worker Runtime Secrets & Payment Credentials:** Set `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `TURNSTILE_SECRET_KEY`, and any direct bKash/Nagad/Rocket merchant API credentials in Cloudflare Worker secrets before live deployment.
- **Dev Mock Scaffolding (`TODO: REMOVE BEFORE PRODUCTION`):** Local mock helpers remain gated behind `isMockFallbackAllowed` (`ENABLE_MOCK_FALLBACK: "false"` in `wrangler.jsonc`) until removed pre-launch.
- **Footwear Sizing Strip (`EU 36–45` US/UK/CM):** DP Fashion is an unstitched 3-piece apparel brand, so apparel color/size filtering is primary.
- **`esbuild` Peer Version:** `package.json` currently uses `esbuild ^0.25.0` with `vite ^8.3.0`; builds and tests pass cleanly in this workspace (AppX v2.3 mentions `^0.28.0`).
