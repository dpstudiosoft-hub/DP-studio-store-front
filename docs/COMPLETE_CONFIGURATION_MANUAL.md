# DP Fashion — Complete Production Configuration & Operations Manual

Authoritative deployment, infrastructure, secrets, database, Git/CI, and security guide for the **DP Fashion** storefront and Admin CMS.

> **Security Principle:** Internal infrastructure, database tools, and SQL bootstrap procedures are intentionally kept **out of the storefront and Admin CMS UI**. Use this repository manual for all infrastructure setup, secret management, and super-admin initialization.
>
> **Authoritative Docs Only:** Active repository documentation lives exclusively in `docs/` (`COMPLETE_CONFIGURATION_MANUAL.md`, `WORK_NEEDED.md`, `WORK_DONE.md`). Obsolete `setup-instructions/`, `_legacy_quarantine/`, and unlinked PDF manual copies have been removed (see **T24** in `docs/WORK_DONE.md`).

---

## 1. Architecture Overview

DP Fashion runs as a two-layer serverless application:

| Layer | Technology | Entry / Config | Responsibility |
| :--- | :--- | :--- | :--- |
| **Storefront & Admin SPA** | React 19 + Vite + TypeScript + Tailwind CSS v4 | `src/`, `vite.config.ts`, `index.html` | Public storefront, checkout, customer portal, Admin CMS |
| **Edge API & Asset Worker** | Cloudflare Workers + Assets (`wrangler`) | `workers/index.ts`, `wrangler.jsonc` | Authenticated admin APIs, checkout/order orchestration, PDF commercial invoice generation, Meta CAPI, Gemini AI (`Agent A` & `Agent B`), Turnstile validation, SSLCommerz callbacks |
| **Database, Auth & Storage** | Supabase (PostgreSQL + GoTrue Auth + Storage + Realtime) | `supabase/migrations/` (20 files), `scripts/apply-supabase-migrations.ts`, `scripts/check-db-health.ts` | Persistent catalog, stock, orders, RBAC (`public.admins` + `public.client_access_control`), RLS isolation, risk flags, SMS/email logs, payment proofs |
| **CI/CD & Offsite Backups** | GitHub Actions + Cloudflare R2 | `.github/workflows/ci.yml`, `.github/workflows/supabase-migrations.yml`, `.github/workflows/offsite-backup.yml` | Typecheck/unit tests/build, migration automation, AES-256 encrypted Postgres & Storage backups |

> **Note on Wrangler Config:** This repository uses **`wrangler.jsonc`** (not `wrangler.toml`). Worker name: **`dp-studio-store-front`**, entrypoint: **`workers/index.ts`**.

---

## 2. Environment Variables & Secrets Matrix

Never mix **Build/Client (`VITE_*`)** variables with **Server/Worker Runtime Secrets**. Anything prefixed with `VITE_` is compiled into the public browser bundle and readable by any visitor.

### 2.1 Public Client Build Variables (`VITE_*`)
Set these in Cloudflare Build / Environment Variables (and `.env` locally):

| Variable | Required in Prod | Description & Example |
| :--- | :---: | :--- |
| `VITE_ENVIRONMENT` | **Yes** | Set to `production` (disables preview mock flags). |
| `VITE_ENABLE_MOCK_FALLBACK` | **Yes** | Must be `false` in production so failed API calls never silently show mock data. |
| `VITE_SUPABASE_URL` | **Yes** | Public Supabase project URL, e.g. `https://tyeebvrgypbjcuivyezz.supabase.co`. |
| `VITE_SUPABASE_ANON_KEY` | **Yes** | Public Supabase anon/publishable key (`sb_publishable_...`). Safe for browser when RLS is enforced. |
| `VITE_TURNSTILE_SITE_KEY` | **Yes** | Cloudflare Turnstile public site key rendered in Checkout & wholesale inquiry widgets. |
| `VITE_META_PIXEL_ID` | Optional | Meta Pixel ID for client-side browser events (paired with server CAPI deduplication). |
| `VITE_GTM_CONTAINER_ID` | Optional | Google Tag Manager / Stape container ID (can also be overridden via CMS Tracking tab). |
| `VITE_APPROVED_PREVIEW_HOSTS` | Optional | Comma-separated preview hostnames allowed to run preview builds. |
| `VITE_STAGING_HOSTNAMES` | Optional | Comma-separated staging hostnames. |

### 2.2 Worker Non-Secret Runtime Vars (`wrangler.jsonc` -> `"vars"`)
Safe non-secret runtime defaults already configured in `wrangler.jsonc`:

- `ENVIRONMENT`: `"production"`
- `ENABLE_MOCK_FALLBACK`: `"false"`
- `GEMINI_MODEL`: `"gemini-helium"`
- `APP_URL`: `"https://dp-studio-store-front.dpstudio-soft.workers.dev"` (update when binding a custom domain)
- `ALLOWED_ORIGINS`: `"https://dp-studio-store-front.dpstudio-soft.workers.dev"` (comma-separated origins allowed for CORS/API requests; include custom domain + `www.` if used)
- `STAGING_HOSTNAMES`: `""`
- `EMAIL_FROM`: `"no-reply@mail.trisutro.bond"`
- `EMAIL_SENDER_NAME`: `"DP Fashion"`
- `SUPABASE_URL`: `"https://tyeebvrgypbjcuivyezz.supabase.co"`
- `SUPABASE_ANON_KEY`: `"sb_publishable_fXeib1YdArzr5DjEOXwtmw_jFrdJJzq"`
- **Bindings:** `AI` (`"ai": { "binding": "AI" }` for free native Cloudflare Workers AI Edge Neurons), `RATE_LIMITER` (`120` requests / `60s`), `ASSETS` (`./dist`)

### 2.3 Worker Runtime Secrets (Cloudflare Worker Secrets ONLY)
Set **only** via Cloudflare Dashboard (**Workers & Pages -> dp-studio-store-front -> Settings -> Variables and Secrets -> Encrypt/Secret**) or via CLI (`npx wrangler secret put <NAME>`). **NEVER prefix any of these with `VITE_` or put them in `wrangler.jsonc`:**

| Secret Name | Required | Purpose |
| :--- | :---: | :--- |
| `SUPABASE_SERVICE_ROLE_KEY` | **Yes** | Privileged server key for admin APIs, signed invoice/proof URLs, order creation, and CAPI lookups. |
| `TURNSTILE_SECRET_KEY` | **Yes** | Server-side Cloudflare Turnstile verification secret for checkout & contact/wholesale endpoints. |
| `GEMINI_API_KEY` | Recommended | Enables Gemini vision/backup slot in `Agent A` (CMS assistant) & `Agent B` (Storefront concierge). |
| `GEMINI_MODEL` | Optional | Set to `gemini-helium` in `wrangler.jsonc` vars (overrideable via Worker vars). |
| `INITIAL_SUPER_ADMIN_EMAIL` | Recommended | Verified email address authorized for one-time `super_admin` bootstrap when `public.admins` is empty. |
| `META_PIXEL_ID` | Optional | Server-side Meta Conversions API Pixel ID. |
| `META_CAPI_ACCESS_TOKEN` | Optional | Server-side Meta Conversions API access token. |
| `META_TEST_EVENT_CODE` | Optional | Meta Events Manager test code (leave unset in live production traffic). |
| `SSLCZ_STORE_ID` | When Live Card Enabled | SSLCommerz merchant store ID. |
| `SSLCZ_STORE_PASSWD` | When Live Card Enabled | SSLCommerz merchant store password. |
| `SSLCZ_SANDBOX` | When Testing | `"true"` for SSLCommerz sandbox, `"false"` for production. |
| `RESEND_API_KEY` / `POSTMARK_SERVER_TOKEN` / `EMAIL_WEBHOOK_URL` | Recommended | At least one server email provider credential for order confirmations & alerts. |

> **CRITICAL SECURITY CHECK (Key Exposure Prevention):**
> Verify in Cloudflare Build Variables that **`VITE_SUPABASE_SERVICE_ROLE_KEY`** and **`VITE_TURNSTILE_SECRET_KEY`** do **NOT** exist. If either was ever added as a build variable:
> 1. Delete both `VITE_*` build variables immediately.
> 2. Rotate the Supabase `service_role` key in Supabase Dashboard and the Turnstile Secret in Cloudflare Turnstile.
> 3. Save the newly rotated values strictly as Worker Runtime Secrets (`SUPABASE_SERVICE_ROLE_KEY` and `TURNSTILE_SECRET_KEY`), then redeploy.

---

## 3. Supabase Configuration

### 3.1 Migrations & Schema Health
All 20 SQL migrations reside in `supabase/migrations/`:

1. `001_initial_schema.sql` — Core tables (`categories`, `products`, `product_stock`, `customers`, `orders`, `promo_codes`, `promo_pages`, `site_settings`, `admins`, `support_tickets`, `wishlists`, etc.)
2. `002_fuglu_master_enhancements.sql` — Variations, CMS schema fields, enhancements
3. `003_security_and_scalability_hardening.sql` — `manage_admin_account`, RBAC helpers (`is_dp_admin`, `is_dp_super_admin`)
4. `004_fk_constraints_and_indexes.sql` — Foreign keys & performance indexes
5. `005_updated_at_triggers_and_integrity.sql` — Automatic timestamp triggers & constraints
6. `006_rls_customer_admin_isolation.sql` — Strict Row Level Security isolation
7. `007_atomic_product_inventory_rpc.sql` — `save_product_atomic` & stock decrement RPCs
8. `008_production_readiness.sql` — `check_dp_foundation_health` & readiness checks
9. `009_super_admin_bootstrap_hardening.sql` — Exclusive locking & verified-email bootstrap RPC
10. `010_manual_payment_evidence.sql` — Manual payment verification fields & proof storage
11. `011_foundation_recovery_hardening.sql` — Schema recovery & RPC grants
12. `012_admin_access_verification_hardening.sql` — Admin access verification hardening
13. `20261215074230_security_hardening_trigger_functions.sql` — Search-path security on trigger functions
14. `20261219123000_fix_anon_rls_helper_execute.sql` — Anon/authenticated `EXECUTE` permissions on RLS helper functions
15. `20261219143000_grant_service_role_and_authenticated_table_privileges.sql` — Table privileges for `service_role` & `authenticated`
16. `20261220013000_create_system_logs.sql` — `public.system_logs` audit & telemetry table
17. `20261220100000_client_access_control_redesign.sql` — Email-keyed `public.client_access_control`, `public.v_admin_directory`, sync triggers & RPC updates
18. `20261223015000_appx_v2_parity.sql` — *(Pending live SQL run)* `customer_risk_flags`, `sms_logs`, `orders.review_*`, 3-zone `sub_dhaka`, `manage_admin_account_by_email`, `update_order_status_atomic`, storage buckets
19. `20261223023000_appx_v2_1_parity.sql` — *(Pending live SQL run)* `'none'` risk flag, `sms_logs.recipient_phone` + `'not_configured'` status, storage MIME/size caps, schema cache reload
20. `20261225010000_appx_v2_3_save_product_atomic.sql` — *(Pending live SQL run)* Explicit `save_product_atomic(jsonb, jsonb)` hardening with deduplicated `text[]` casting via `jsonb_array_elements_text`

**CLI Commands (Local or CI):**
```bash
# Preview pending migrations without modifying the database
npm run db:migrate:dry-run

# Apply pending migrations via SUPABASE_DB_URL
npm run db:migrate

# Validate migration syntax, RPC cross-references, and live REST health probe
npm run db:health
```

**Fixing Migration History Drift (if SQL was ever pasted directly into SQL Editor):**
- Inspect applied vs. pending state via `npm run db:migrate:dry-run`.
- If migrations `001`–`008` were already executed manually without tracking rows, run the GitHub Actions workflow **Supabase Database Migrations** (`workflow_dispatch`) with `mode: baseline` and `baseline_through: 008_production_readiness.sql` (or locally: `npx tsx scripts/apply-supabase-migrations.ts --baseline 008_production_readiness.sql`), then run `npm run db:migrate` to apply `009` onward cleanly.
- **Recommendation:** Never edit production schema directly in the SQL Editor; always commit a numbered or timestamped migration file under `supabase/migrations/`.

### 3.2 Authentication Providers & Redirect URLs
In **Supabase Dashboard -> Authentication**:
1. **URL Configuration -> Site URL:** Set to your production URL (`https://dp-studio-store-front.dpstudio-soft.workers.dev` or your custom domain).
2. **Redirect URLs:** Add:
   - `https://dp-studio-store-front.dpstudio-soft.workers.dev/**`
   - Custom production domain (`https://yourdomain.com/**`, `https://www.yourdomain.com/**`)
   - `http://localhost:3000/**` (only while developing locally)
3. **Providers -> Email:** Enabled with **Confirm email** turned ON.
4. **Providers -> Google:** Enable and enter Google Cloud OAuth Client ID + Client Secret. Set Google Cloud Console Authorized Redirect URI to:
   `https://tyeebvrgypbjcuivyezz.supabase.co/auth/v1/callback`

### 3.3 Storage Buckets & Realtime
- **Public Media Bucket (`fuglu-media`):** Stores CMS hero banners, lookbook photos, and product images uploaded by admins. Ensure public read access is enabled and write/delete is restricted by RLS to admins.
- **Private Payment Proofs Bucket (`order-payment-proofs`):** Must remain **PRIVATE**. Screenshots uploaded during bKash/Nagad/Rocket checkout are fetched only via Worker-generated short-lived signed URLs after verifying admin/customer ownership.
- **Realtime:** Enable Realtime on `public.product_stock` if instant multi-tab stock sync is desired.

### 3.4 Owner First Super Admin Bootstrap Procedure
Because SQL procedures are intentionally excluded from the Admin CMS UI, use one of these two methods when provisioning a fresh database where `public.admins` is empty:

#### Method A — One-Click Worker Bootstrap (Recommended)
1. Ensure the owner account signs up once via Storefront Auth or Supabase Auth and confirms their email address (`email_confirmed_at` must not be null).
2. Set the Worker Runtime Secret `INITIAL_SUPER_ADMIN_EMAIL` to that exact lowercase email address.
3. Visit `/admin` (or click Admin Portal), sign in with that email/Google account, and complete the one-time **Initialize First Super Admin** action. Once `public.admins` has 1 row, this endpoint permanently locks itself.

#### Method B — Manual Supabase SQL Editor Bootstrap
Run in **Supabase Dashboard -> SQL Editor** (`postgres` role):
```sql
-- Step 1: Locate the verified Auth user UUID & email
SELECT id, email, email_confirmed_at
FROM auth.users
ORDER BY created_at DESC
LIMIT 10;

-- Step 2: Initialize the first super_admin (replace with exact UUID & email from Step 1)
SELECT public.initialize_first_super_admin(
  '00000000-0000-0000-0000-000000000000'::uuid,
  'owner@example.com'
);
```
> **After initial setup:** Create additional `admin` or `super_admin` operators exclusively inside the CMS **Admin Roles & RBAC** tab (which calls `public.manage_admin_account`). Never add passwords or hardcode admin UIDs in client code.

---

## 4. Cloudflare Workers, Assets & R2 Configuration

### 4.1 Worker Deployment (`wrangler.jsonc`)
Key settings in `wrangler.jsonc`:
- **Build Command:** `npm run build` (outputs static assets to `./dist`)
- **Deploy Command:** `npx wrangler deploy` (uploads `./dist` as `ASSETS` and deploys `workers/index.ts`)
- **Dry-Run Validation:** `npm run cf:dry-run`
- **SPA & API Routing:** `assets.not_found_handling: "single-page-application"` with `run_worker_first` excluding static asset extensions (`*.js`, `*.css`, `*.svg`, `/assets/*`, etc.) so `/api/*`, `/sitemap.xml`, `/robots.txt`, and server-injected tracking/headers always pass through the Worker first.
- **Rate Limiting:** `RATE_LIMITER` binding (`limit: 120`, `period: 60` seconds) protects auth, checkout, AI agent, and tracking endpoints.

### 4.2 Custom Domain Checklist
When attaching a custom domain (e.g. `https://dpfashion.com`):
1. Add the custom domain under **Cloudflare Workers -> dp-studio-store-front -> Settings -> Domains & Routes**.
2. Update `APP_URL` and `ALLOWED_ORIGINS` in `wrangler.jsonc` (or Worker Variables) to include the custom domain (`https://dpfashion.com,https://www.dpfashion.com`).
3. Update **Supabase -> Authentication -> Site URL & Redirect URLs** to match.
4. Add the custom domain to **Cloudflare Turnstile -> Widget Hostname Management**.

### 4.3 Cloudflare R2 Offsite Backups
To enable automated encrypted backups (`/.github/workflows/offsite-backup.yml`):
1. Create a **private** Cloudflare R2 bucket named `dp-fashion-backups` (or set GitHub repository variable `R2_BUCKET_NAME`).
2. Generate an R2 API Token with **Object Read & Write** permissions scoped strictly to that bucket.
3. Configure R2 Object Lifecycle Rules (recommended: expire daily backups after 30 days).

---

## 5. Git & GitHub Actions Configuration

### 5.1 Repository & Branch Discipline
- **Default Production Branch:** `main`
- **Ignore Rules (`.gitignore`):** Never commit `.env`, `.env.local`, `.env.production`, `.wrangler/`, or `dist/`.
- **Recommended Git Config (Local Contributors):**
  ```bash
  git config pull.rebase true
  git config fetch.prune true
  ```
- **Branch Protection Recommendation (GitHub Settings -> Branches):** Require pull requests to pass the `CI Verification` (`npm run lint`, `npm test`, `npm run build`) check before merging into `main`.

### 5.2 Required GitHub Actions Secrets
Configure under **GitHub Repository -> Settings -> Secrets and variables -> Actions -> Repository secrets**:

| Secret Name | Used By Workflow | Notes |
| :--- | :--- | :--- |
| `SUPABASE_DB_URL` | `supabase-migrations.yml`, `offsite-backup.yml` | Postgres **Session pooler** or direct connection URI (`postgresql://postgres:[PASSWORD]@...`). Required for `psql` migrations & `pg_dump`. |
| `SUPABASE_URL` | `supabase-migrations.yml`, `offsite-backup.yml` | e.g. `https://tyeebvrgypbjcuivyezz.supabase.co`. Required for post-migration `db:health` live probe & Storage sync. |
| `SUPABASE_SERVICE_ROLE_KEY` | `supabase-migrations.yml`, `offsite-backup.yml` | Used by `db:health` REST check and Storage bucket sync (`fuglu-media`, `order-payment-proofs`). |
| `R2_ACCOUNT_ID` | `offsite-backup.yml` | Cloudflare Account ID for the R2 S3 endpoint. |
| `R2_ACCESS_KEY_ID` | `offsite-backup.yml` | Scoped R2 access key ID. |
| `R2_SECRET_ACCESS_KEY` | `offsite-backup.yml` | Scoped R2 secret access key. |
| `BACKUP_ENCRYPTION_PASSPHRASE` | `offsite-backup.yml` | Strong random passphrase (store a copy in a hardware/team password manager — backups cannot be decrypted without it). |

> **Optional Repository Variable (`Settings -> Secrets and variables -> Actions -> Variables`):**
> `R2_BUCKET_NAME` (defaults to `dp-fashion-backups`).

### 5.3 GitHub Workflows Summary
- **`.github/workflows/ci.yml`:** Triggers on push/PR to `main`; runs `npm run lint`, `npm test`, and `npm run build`.
- **`.github/workflows/supabase-migrations.yml`:** Triggers on `main` changes to `supabase/migrations/*.sql`; supports manual `workflow_dispatch` with `apply`, `dry_run`, or `baseline`.
- **`.github/workflows/offsite-backup.yml`:** Manual `workflow_dispatch` (`dry_run: true/false`) producing AES-256-CBC encrypted Postgres dumps, Storage mirrors, `manifest.json`, and `SHA256SUMS`.

---

## 6. Integrations Setup (Payments, Email, Tracking & AI)

### 6.1 Payment Gateways
- **Manual Payment Methods (COD, bKash, Nagad, Rocket):** Configured directly inside CMS **Payment Gateway** tab (merchant numbers, account types, instructions, enable/disable toggles). Disabled methods automatically render grayed-out and unclickable in checkout.
- **SSLCommerz (Bank / Cards / Online Gateway):**
  1. Add `SSLCZ_STORE_ID`, `SSLCZ_STORE_PASSWD`, and `SSLCZ_SANDBOX` (`"false"` for production) as Cloudflare Worker Runtime Secrets.
  2. Enable Bank/Card in CMS Payment Gateway settings and register IPN/callback URLs pointing to your Worker domain (`/api/payments/sslcommerz/ipn`, `/api/payments/sslcommerz/success`, `/api/payments/sslcommerz/fail`, `/api/payments/sslcommerz/cancel`).

### 6.2 Transactional Email
- Set `EMAIL_FROM` (e.g. `no-reply@mail.trisutro.bond`) and `EMAIL_SENDER_NAME` (`DP Fashion`) in `wrangler.jsonc` / Worker vars.
- Add **one** provider secret in Cloudflare Worker Secrets: `RESEND_API_KEY`, `POSTMARK_SERVER_TOKEN`, or `EMAIL_WEBHOOK_URL`.
- Verify **SPF, DKIM, and DMARC** DNS records on the sending domain (`mail.trisutro.bond`) so order confirmation & invoice emails do not land in spam.

### 6.3 Tracking, Meta CAPI & SEO
- **Meta Pixel + Conversions API:** Set `VITE_META_PIXEL_ID` (browser) + `META_PIXEL_ID` & `META_CAPI_ACCESS_TOKEN` (Worker secrets) so browser Pixel and server CAPI share `event_id` deduplication. Remove `META_TEST_EVENT_CODE` before live launch.
- **GA4 / GTM / Stape sGTM / Search Console:** Configure measurement IDs, custom Stape sGTM transport URL, and verification meta tag inside CMS **Tracking & CAPI** / **SEO & Sitemap** tabs. `/sitemap.xml` and `/robots.txt` are dynamically served by the Worker.

### 6.4 Dual-Pipeline 3-Slot AI Failover System (`Agent A` & `Agent B`)
- Uses **two independent 3-slot chains** stored in `site_settings['admin_integrations']` (with zero-key-loss fallback from legacy `aiConfig`):
  - **Customer Service (`aiConfigCustomerService`, `/api/agent-b`, `12s` wall-clock budget):** Strict text & numbers only (HTTP `400` on media/audio/file payloads or `> 600` chars), `12 req/min` IP rate limit, top-6 compact catalog injection, `90s` normalized reply Edge cache, expanded Tier 1 zero-token replies (promos + contact/showroom), and `workers_ai` primary (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` → `@cf/meta/llama-3.1-8b-instruct-fast`) + Gemini / OpenAI-compatible / Custom HTTPS failovers.
  - **Store Manager (`aiConfigStoreManager`, `/api/agent-a`, `22s` wall-clock budget):** Vision and large models only — `workers_ai` is strictly excluded (HTTP `400` on save/test, omitted in UI). Uses `768px` WebP (`0.76`) vision compression (JPEG fallback), zero-LLM fast paths (analytics, single-zone delivery, order status under RBAC + approval), 5-minute `idempotencyKey` deduplication, and an in-browser `15 fps / 450 kbps` `.webm` promo reel builder.
- **Independent Circuit Breakers:** Per-slot cooldowns (`5m` on HTTP `429`/quota, `60s` on transient `5xx`/`404`/timeout) reset automatically whenever AI config or integrations are saved.
- Store `GEMINI_API_KEY` solely as a **Worker Runtime Secret** (never in `VITE_*`). Optional DB-stored non-Gemini provider keys are write-only and masked in all API responses (`type="text"` + `WebkitTextSecurity: 'disc'`).
- Configure both slim auto-collapsing Failover Bars, Agent A's 6 RBAC permissions (including `order_management`), high-risk confirmation gate, persisted chat memory (`dp_agent_a_chat_v1`), and Agent B's 3-zone concierge settings inside CMS Tab **11 · AI & Agents**.

---

## 7. Operational & Security Recommendations

1. **Zero Mock Data in Production:** Confirm `ENVIRONMENT=production`, `ENABLE_MOCK_FALLBACK=false`, `VITE_ENVIRONMENT=production`, and `VITE_ENABLE_MOCK_FALLBACK=false`.
2. **Least-Privilege RBAC:** Restrict `super_admin` to business owners; assign store managers the standard `admin` role (`Admin Roles & RBAC` tab enforces tab-level permissions).
3. **Key Rotation Cadence:** Rotate `SUPABASE_SERVICE_ROLE_KEY`, `TURNSTILE_SECRET_KEY`, `GEMINI_API_KEY`, and `META_CAPI_ACCESS_TOKEN` every 90–180 days or immediately on team offboarding.
4. **Restore Verification Drill:** Run `offsite-backup.yml` periodically and verify AES decryption + `pg_restore --list` on a disposable local/staging Postgres instance.
5. **Pre-Deploy Verification Checklist:** Always pass all four local checks before pushing to `main`:
   ```bash
   npm run lint
   npm test
   npm run build
   npm run cf:dry-run
   ```
