# DP Fashion — Read-Only Contracts Snapshot (Phase 1)

**Baseline Spec:** `DP-FASHION-EXECUTION-MASTER-v1.4.md` / Architecture Freeze v1.4 (`118025cfaa71aa9cebe29d525677420e0f5f9eb5`)  
**Runtime Topology:** React 19 + TypeScript + Vite SPA + Cloudflare Worker (`dp-studio-store-front`, `wrangler.jsonc` Static Assets + `run_worker_first`) + Supabase PostgreSQL (`tyeebvrgypbjcuivyezz`) + Supabase Auth + Supabase Storage (`fuglu-media`).

---

## 1. Frontend SPA Routes (`src/App.tsx` `parsePathname`)

| Path Pattern | ActiveRoute | Access / Visibility | Notes |
|---|---|---|---|
| `/` | `home` | Public | Hero, featured categories/products, story, trust strip |
| `/shop` | `shop` | Public | Full catalog with category/subcategory/fabric/workType/search filters |
| `/category/:slug` | `shop` | Public | Category & subcategory filter preselected |
| `/product/:slug` | `shop` + modal | Public | Opens `ProductDetailModal` with JSON-LD `Product` schema |
| `/promo`, `/promo/*` | `promo` | Public | Published promotional landing funnels (`promo_pages`) |
| `/wholesale` | `wholesale` | Public | Wholesale & showroom bulk inquiry desk (`support_tickets` source `wholesale_inquiry`) |
| `/about`, `/faq`, `/contact`, `/privacy`, `/terms`, `/shipping`, `/returns` | respective | Public | CMS-backed brand & policy pages; Contact creates `support_tickets` |
| `/track` | `track` | Public | Order tracking via `/api/orders/track` (Order # + Checkout Phone) + SSLCommerz callback status banner (`?order=...&payment=...`) |
| `/wishlist` | `wishlist` | Public / Customer | Synced with `wishlists` table when authenticated, `localStorage` guest fallback |
| `/account` | `account` | Customer | Supabase Google OAuth / Email auth, password reset, saved delivery profile, CRM order history + PDF invoice |
| `/admin`, `/admin/login` | `admin` | Admin / Super Admin | Supabase Auth + `admins` table RBAC; non-indexed (`noindex, nofollow`) |

---

## 2. Cloudflare Worker Endpoints (`workers/index.ts` & `workers/adminApi.ts`)

### Public & SEO Endpoints
| Method & Path | Auth / Protection | Downstream DB / Integration |
|---|---|---|
| `GET /robots.txt` | Public | Dynamic robots.txt (`buildRobotsTxt`); disallows `/admin`, `/account`, `/wishlist`, `/api/` |
| `GET /sitemap.xml`, `GET /api/sitemap.xml` | Public | Reads active `categories`, `products`, `promo_pages` |
| `GET /api/health` | Public | Runtime health + `sslcommerz` config status + `emailConfigured` flag |
| `GET /api/storefront` | Public (Edge Cache 45s, `X-Fuglu-Cache`) | Reads `categories`, `products`, `product_stock`, `promo_pages`, `site_settings('public')` |
| `POST /api/promo/validate` | Rate limit (40/60s) | Reads `promo_codes`, evaluates discount rules server-side |
| `POST /api/orders/place` | Turnstile + Rate limit (15/60s) + Optional Customer Bearer JWT | Authoritative price/stock/promo/shipping check -> RPC `place_order_atomic` -> Transactional Email (`order_placed`) -> Optional `initiateSslCommerzSession` (card) |
| `POST /api/orders/track` | Rate limit (30/60s) + Phone match | Reads `orders` non-PII tracking projection only when `phonesMatchForTracking` succeeds |
| `POST /api/orders/invoice` | Rate limit (25/60s) + Customer UID or Phone match | Generates server PDF (`buildOrderInvoicePdfBytes`) |
| `POST /api/support/ticket` | Turnstile + Rate limit (10/60s) + Optional Customer Bearer JWT | Inserts `support_tickets` (`contact_form` / `wholesale_inquiry`) |
| `POST /api/agent-b` | Turnstile + Rate limit (25/60s) | Agent B (Customer & Textile Advisor) via Gemini; optional order status lookup + ticket escalation |
| `POST /api/tracking/meta-capi` | Rate limit (60/60s) + Verified Purchase gate | Sends `Purchase` (only if payment verified/COD/confirmed) or funnel events to Meta Conversions API |
| `POST /api/analytics/track` | Rate limit (120/60s) | Inserts `site_analytics_events` |
| `POST /api/telemetry/client-error` | Rate limit (20/60s) | Logs sanitized client error telemetry (`logWorkerEvent`) |
| `GET/POST /api/payments/sslcommerz/:action` (`success`, `fail`, `cancel`, `ipn`) | SSLCommerz ValID server validation | Updates `payment_transactions` + `orders` (`payment_verification_status`, `paid_at`, `payment_tx_id`), triggers `payment_confirmed` email & Meta CAPI `Purchase` |
| SSR HTML (`GET /*` non-asset) | Public | Injects canonical tags, OG tags, JSON-LD via `renderDynamicSeoHtml`, `no-store` on `/admin`, `/account`, `/wishlist`, `404` |

### Admin & Super-Admin Endpoints (Bearer Supabase JWT + Verified `admins` Row)
| Method & Path | Role Required | Action / Downstream |
|---|---|---|
| `GET /api/admin/bootstrap-super-admin` | Authenticated (no `admins` rows check) | Returns bootstrap availability & authorized email match |
| `POST /api/admin/bootstrap-super-admin` | Authenticated verified email (`BOOTSTRAP_SUPER_ADMIN_EMAIL` if set) | Calls `initialize_first_super_admin(p_uid, p_expected_email)` |
| `POST /api/storefront/purge` | `admin` / `super_admin` | Purges Worker edge cache (`STOREFRONT_CACHE_URL`) |
| `GET /api/analytics/summary` | `admin` / `super_admin` | Calls RPC `get_analytics_summary` |
| `GET /api/admin/analytics-report` | `admin` / `super_admin` | Calls RPCs `get_admin_order_analytics` + `get_analytics_summary` |
| `GET /api/admin/orders`, `/customers`, `/tickets` | `admin` / `super_admin` | Paginated search/filter queries (max `limit=100`) |
| `GET /api/admin/orders/:orderNumber/invoice` | `admin` / `super_admin` | Generates admin PDF invoice |
| `POST /api/admin/orders/status` | `admin` / `super_admin` | Updates `orders.status` and/or `payment_verification_status`, syncs `order_tracking`, sends transactional email |
| `POST /api/admin/tickets/status` | `admin` / `super_admin` | Updates `support_tickets.status` |
| `POST /api/admin/cms` | `admin` / `super_admin` | Saves `site_settings('public')` + version history (`cms_versions`), purges cache |
| `POST /api/admin/integrations` | `admin` / `super_admin` | Saves `site_settings('public')` tracking + `site_settings('admin_integrations')` secrets/agent config |
| `POST /api/admin/categories`, `DELETE /api/admin/categories/:id` | `admin` / `super_admin` | Upsert category / delete non-core category |
| `POST /api/admin/products`, `DELETE /api/admin/products/:id` | `admin` / `super_admin` | Calls RPC `save_product_atomic` / deletes product |
| `POST /api/admin/promo-codes`, `DELETE /api/admin/promo-codes/:id` | `admin` / `super_admin` | Upsert / delete `promo_codes` |
| `POST /api/admin/promo-pages`, `DELETE /api/admin/promo-pages/:id` | `admin` / `super_admin` | Upsert / delete `promo_pages` |
| `POST /api/admin/media/upload` | `admin` / `super_admin` | Magic-byte verified upload to Storage `fuglu-media` + inserts `media_assets` |
| `GET /api/admin/email-logs` | `admin` / `super_admin` | Reads recent `email_logs` |
| `POST /api/agent-a` | `admin` / `super_admin` | Agent A (CMS & Operations Copilot: SEO pack, image draft `analyze_product_image`, stock/price/order actions with explicit confirmation) |

---

## 3. Supabase Database Tables, RLS & RPC Contracts

- **Core Tables:** `admins`, `categories`, `products`, `product_stock`, `promo_pages`, `promo_codes`, `customers`, `wishlists`, `orders`, `order_tracking`, `support_tickets`, `site_settings`, `site_analytics_events`, `payment_transactions`, `email_logs`, `media_assets`.
- **SQL Helper Functions:** `public.is_dp_admin()`, `public.is_dp_super_admin()`, `public.is_fuglu_admin()` (legacy alias).
- **SQL RPCs:**
  - `public.initialize_first_super_admin(p_uid uuid, p_expected_email text)` — Migration `009` (replaces Migration `003` 1-arg signature `initialize_first_super_admin(uuid)`).
  - `public.manage_admin_account(p_target_uid uuid, p_target_email text, p_role text, p_action text)` — `authenticated` super_admin or `service_role`.
  - `public.save_product_atomic(p_product jsonb, p_variants jsonb)` — `service_role` only.
  - `public.place_order_atomic(...)` — `service_role` only (locks `products` -> `product_stock` -> `promo_codes`, enforces idempotency & server pricing).
  - `public.get_analytics_summary(p_from timestamptz, p_to timestamptz)` — `service_role` only.
  - `public.get_admin_order_analytics(p_from timestamptz, p_to timestamptz)` — `service_role` only.
- **Trigger Functions:** `public.touch_updated_at()`, `public.sync_order_tracking_from_orders()`.

---

## 4. Payment & Verification Contract Summary

- **Enabled Checkout Payment Methods (`PaymentMethod`):** `'cod' | 'bkash' | 'nagad' | 'rocket' | 'card'`. Bank Transfer (`bank_transfer`) is NOT part of the initial checkout schema or UI.
- **Distinct Status Fields:**
  - Fulfillment: `orders.status` (`pending | confirmed | shipped | delivered | cancelled`)
  - Payment Verification: `orders.payment_verification_status` (`pending_cod | manual_unverified | gateway_not_integrated | awaiting_gateway | verified | failed | refunded`)
- **Manual Payment Rule (`bkash`, `nagad`, `rocket`):** TrxID (`paymentReference`, min 4 chars) is mandatory at checkout (`validatePaymentSubmission` + `CheckoutModal.tsx`). Optional screenshot/evidence upload is currently not implemented in storage/DB schema (tracked in `DEFERRED_ISSUES.md`).
- **Gateway Rule (`card`):** Isolated in `workers/sslcommerz.ts`; blocked at checkout unless `SSLCZ_STORE_ID` + `SSLCZ_STORE_PASSWD` are configured or `apiConnectionStatus === 'configured'`.

---

## 5. Fuglu Legacy References Inventory

| Location | Identifier / Copy | Classification | Phase 3 Action |
|---|---|---|---|
| `supabase/migrations/001_initial_schema.sql`, `006_...sql`, `008_...sql`, `workers/mediaPipeline.ts`, `src/lib/supabaseStorage.ts` | `fuglu-media` Storage bucket & RLS policy names | Internal DB/Storage alias | **KEEP PERMANENTLY** (`DEF-03`) |
| `supabase/migrations/001_initial_schema.sql` | `public.is_fuglu_admin()` | Internal SQL function alias | **KEEP PERMANENTLY** (`DEF-03`) |
| `supabase/migrations/002_fuglu_master_enhancements.sql` | Applied migration filename | Applied migration (immutable) | **KEEP PERMANENTLY / NEVER RENAME** |
| `workers/index.ts` | `X-Fuglu-Cache` response header | Edge cache diagnostic header | **KEEP PERMANENTLY** (`DEF-03`) |
| `src/lib/supabaseService.ts` | `.channel('fuglu-live-stock')` | Realtime subscription topic | **KEEP PERMANENTLY** (`DEF-03`) |
| `workers/ordersApi.ts`, `InfoPages.tsx` | `FC-YYYY-NNNNN` regex/placeholder support | Historical order prefix parity | **KEEP PERMANENTLY** (`DEF-03`) |
| `src/lib/mockAccess.ts`, `workers/mockFallback.ts`, `*.test.ts` | `'fuglucollection.com'` domain blocklist & test fixtures | Security guardrail & tests | **KEEP PERMANENTLY** |
| `src/components/LogoSlot.tsx` | `!logoImageUrl.includes('fuglu_crest_logo')` | Legacy crest asset guard | **KEEP PERMANENTLY** |
| `server/*`, `data/fuglu-store.json`, `FUGLU_BLUEPRINT.md`, `blueprint.md`, `security_spec.md`, `walkthrough.md` | Legacy Express JSON store & superseded AI Studio draft docs | Dead / superseded files | **QUARANTINED** (`_legacy_quarantine/`) |
