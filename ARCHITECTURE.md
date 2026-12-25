# Architecture — DP Fashion (AppX Commerce Platform v2.3 Alignment)

Last Updated: 2026-12-25
Authoritative Spec: `public/assets/aistudio/appx_feature_manual_a8895134_608c1606.pdf` (AppX v2.3, 10 pages)

## 1. Runtime Layers & Contracts

| Layer | Technology | Entry / Key Modules | Responsibility |
| :--- | :--- | :--- | :--- |
| **Client SPA** | React 19 + TypeScript + Vite 8 + Tailwind CSS v4 | `src/App.tsx`, `src/components/`, `src/lib/` | DP Fashion storefront, 3-zone/5-method checkout, `/about` 3-col showcase, customer portal, 13-tab Admin CMS |
| **Edge Worker BFF** | Cloudflare Workers + Static Assets (`wrangler.jsonc`) | `workers/index.ts`, `workers/adminApi.ts`, `workers/ordersApi.ts` | Turnstile fail-closed verification, rate limiting, server-authoritative order pricing, `%PDF-1.4` commercial invoices, SEO HTML injection, Meta CAPI, audit logging |
| **Database, Auth & Storage** | Supabase PostgreSQL + GoTrue Auth + Storage | `supabase/migrations/` (20 files) | 20 tables with strict RLS, `v_admin_directory` view, atomic RPCs (`place_order_atomic`, `save_product_atomic` hardened in Migration #20, `update_order_status_atomic`), `fuglu-media` (public, 15 MB) & `order-payment-proofs` (private, 5 MB) |
| **AI Runtime (Dual-Pipeline, T25–T29)** | Independent 3-Slot Failover Chains | `workers/aiProvider.ts`, `workers/agentA.ts`, `workers/agentB.ts` | **Customer Service (`aiConfigCustomerService`, `/api/agent-b`)**: strict text & numbers only (`<=600` chars, `12 req/min`), top-6 compact catalog, `90s` reply Edge cache, expanded Tier 1 (promos/contact), Workers AI primary + Gemini/custom failover, 12s budget. **Store Manager (`aiConfigStoreManager`, `/api/agent-a`)**: vision & large models only (`workers_ai` strictly excluded), `768px` WebP compression, zero-LLM fast paths, `idempotencyKey` dedup, `.webm` promo reel builder, 22s budget. |
| **Payments & Alerts** | Manual MFS + SSLCommerz + Multi-Channel | `workers/payments/`, `workers/emailService.ts`, `workers/notificationService.ts` | COD/bKash/Nagad/Rocket/Card, Resend/Postmark/Webhook email, SSLWireless/BulkSMSBD/Webhook SMS, Telegram & WhatsApp alerts |

## 2. Data Contracts

### 2.1 Dual-Pipeline AI Storage (`site_settings['admin_integrations']`)
- `aiConfigCustomerService`: 3-slot chain (`Primary` → `Failover 1` → `Failover 2`) for `/api/agent-b`. Allows `workers_ai`, `gemini`, `openai_compatible`, `custom_http`.
- `aiConfigStoreManager`: 3-slot chain (`Primary` → `Failover 1` → `Failover 2`) for `/api/agent-a`. Strictly allows `gemini`, `openai_compatible`, `custom_http` (`workers_ai` rejected with HTTP 400 on save/test and excluded at runtime).
- `aiConfig`: Retained read-fallback for zero-key-loss migration; never overwrites dual configs when saving `/api/admin/integrations`.
- **Circuit Breakers (in-memory per Worker isolate):** Keyed by `${target}:${slotIndex}:${provider}:${model}`. Cooldowns: `5m` (`300s`) on HTTP `429`/quota errors; `60s` on transient `5xx`/`404`/timeout. Cleared immediately on `POST /api/admin/ai-config` save or `POST /api/admin/integrations` save.
- **Hard Wall-Clock Budgets:** `12s` total for `customer_service` (`/api/agent-b`), `22s` total for `store_manager` (`/api/agent-a`), with trimmed per-slot retries (`<= 2` attempts per slot).

### 2.2 AI Admin API Contract (`/api/admin/ai-config`)
- `GET /api/admin/ai-config` (Super Admin): Returns `{ ok, config, customerService, storeManager }` with masked keys (`slots[0..2]`).
- `POST /api/admin/ai-config` (Super Admin): Accepts `target?: 'customer_service' | 'store_manager'` (defaults to `'customer_service'` when omitted for legacy callers). Actions: `save_slot`, `save_fastest_preset` (CS only; Store Manager preset uses Gemini primary), `save`, batch `slots[]`, `test_slot`, `test_connection`, `test_chain`. Rejects `workers_ai` when `target === 'store_manager'` with HTTP `400`.

### 2.3 Order & Catalog Integrity
- Shipping zones: `dhaka`, `sub_dhaka`, `outside_dhaka` priced strictly server-side inside `place_order_atomic`.
- RBAC: Verified Supabase JWT + live row in `public.admins` (synced from `public.client_access_control`).
- Product saves: Call `save_product_atomic` RPC (hardened with deduplicated `jsonb_array_elements_text` `text[]` casting in Migration #20 `20261225010000_appx_v2_3_save_product_atomic.sql`) with PostgreSQL `42804` PostgREST fallback.

### 2.4 Customer Service Hardening (`/api/agent-b`, T26)
- **Strict Text & Numbers Only:** Rejects `imageBase64`, `imageUrl`, `image`, `audio`, `audioBase64`, `video`, `videoUrl`, `file`, `files`, `attachments`, `media` and messages `> 600` chars with HTTP `400`.
- **Rate Limit & Edge Cache:** `12 req/min` per IP (`bucket: 'agent-b'`); `60s` catalog cache + `90s` normalized reply Edge cache (`buildAgentBReplyCacheUrl`, bypassed for order/track/refund/ticket/multi-turn requests).
- **Token & Neuron Efficiency:** Top-6 query-matched compact catalog (`{ id, tEn, tBn, p, c?, st }` via `selectTopRelevantProducts`); Tier 1 zero-token replies cover greetings, 3-zone delivery, returns, live payment methods, active `promo_codes`, and CMS contact/showroom details (ASCII word boundaries prevent `'address'`/`'dress'` collisions).

### 2.5 Store Manager Efficiency & Reel Builder (`/api/agent-a`, T27 & T29)
- **Vision Compression:** Client-side Canvas compresses uploaded product photos to **WebP ≤ 768px (`0.76`)** with **JPEG `0.76` fallback**.
- **Deterministic Zero-LLM Fast Paths:** `matchDeterministicAgentACommand` handles store analytics summaries (EN/BN), single-zone delivery fee / free-shipping threshold updates, and explicit order status transitions (strictly gated by `order_management` RBAC + `confirmHighRisk` approval) with zero LLM call.
- **Mutation Deduplication:** In-memory 5-minute TTL `idempotencyKey` cache prevents double execution of retried/double-clicked commands (`deduplicated: true`).
- **Lightweight Promo Reel Builder:** Client-side `540×960` Canvas + `MediaRecorder` `.webm` export (`15 fps / 450 kbps`) inside Tab 11 Section 05 (`AdminPromoReelBuilder.tsx`).

## 3. Locked Decisions (Rejected Approaches — Do Not Re-Propose)

| Decision / Rejected Approach | Reason |
| :--- | :--- |
| **Do NOT rebrand `fuglu-media` / `order-payment-proofs` bucket IDs or `dp-*` CSS tokens** | Live Supabase storage objects and DP Fashion brand styles depend on existing IDs/tokens; AppX explicitly allows brand substitution (`<brandx>`). |
| **Do NOT allow `workers_ai` in Store Manager (`/api/agent-a`)** | AppX v2.3 mandates vision/large models only for Store Manager; Workers AI text models lack reliable vision/tool accuracy and are strictly reserved for Customer Service. |
| **Do NOT share a single failover chain between Agent A and Agent B** | Legacy shared `aiConfig` caused CS 429 quota spikes and vision skips to interfere with Store Manager. Dual-pipeline separation with independent circuit breakers solves this permanently. |
| **Do NOT use `type="password"` for Admin API key fields** | Causes Chrome/Edge `"Save password?"` popups treating model names as usernames. Use `type="text"` + `WebkitTextSecurity: 'disc'` + password-manager ignore attributes. |
| **Do NOT use `window.alert` / `window.confirm` / `window.open`** | Blocked/poor UX in iframe environments; use in-app modals. |
| **Do NOT expose DB vendor names, SQL snippets, or table names in Storefront/CMS UI** | AppX Section 2.5 technology-neutral UI requirement. |
| **Do NOT unhide the Tab 04 multi-layout switcher** | Explicitly staged as a future billable add-on per `docs/HIDDEN_FEATURES.md`. |
| **Do NOT add mock data fallbacks in production** | `ENVIRONMENT="production"` and `ENABLE_MOCK_FALLBACK="false"` must return honest availability errors rather than fabricated data. |
| **Do NOT use `__` or `onConflict: 'product_id,variant_id'` on `public.product_stock`** | `public.product_stock` only has PK `id text` (`${productId}_${variantId}`, single underscore). Double underscores or non-existent conflict columns break checkout (`place_order_atomic`) and cancel stock restoration (`update_order_status_atomic`). |
