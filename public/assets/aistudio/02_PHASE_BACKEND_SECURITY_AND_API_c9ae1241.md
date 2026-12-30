# Phase 2 — Backend Worker APIs, Instant Admin Login, Caching, Security & Privacy

> **DP Fashion Rule:** Keep DP Fashion's own domain, `APP_URL`, `ALLOWED_ORIGINS`, secrets, and brand name in `wrangler.toml` / headers. Implement **100%** of every backend optimization, security guard, cache rule, and bugfix below verbatim.

---

## 1. Admin Login Latency Fix (5–8s → Instant)
1. **Shared 30s Isolate + Edge Auth Cache (`resolveCachedAdminAuth`):**
   - Bounded **100-entry, 30s TTL** isolate `Map` + **30s Edge Cache** (gated on `hasCfEdgeCache` so Node unit tests remain isolated; never cache mock tokens).
   - Wire into **ALL** admin handlers (`requireAdmin`, `handleAdminVerify`, `handleAnalyticsSummary`, `handleStorefrontPurge`, and every route in `workers/adminApi.ts`).
2. **Exact `skipDbConfigResolve` List in `workers/index.ts`:**
   Skip the 2 extra DB `site_settings` queries on:
   - `request.method === 'OPTIONS'`
   - `/robots.txt`
   - `/api/storefront`
   - `/api/agent-b`
   - `/api/analytics/track`
   - `/api/telemetry/client-error`
   - `/api/admin/verify`
   - `GET` requests to: `/api/admin/orders`, `/api/admin/customers`, `/api/admin/tickets`, `/api/admin/analytics-report`, `/api/analytics/summary`, `/api/admin/email-logs`, `/api/admin/sms-logs`, `/api/admin/system-logs`
   - Non-`/api/` static asset extensions (`.js`, `.css`, `.map`, `.png`, `.jpe?g`, `.webp`, `.gif`, `.svg`, `.ico`, `.woff2?`, `.ttf`, `.eot`, `.json`, `.xml`, `.txt`, `.mp4`, `.webm`)
3. **Lock-Free Direct-REST Admin Check (`src/lib/supabaseService.ts`):**
   - `checkAdminAccess` MUST call **direct REST `/rest/v1/admins` with captured Bearer token FIRST** (`4.5s` timeout) — BEFORE touching `supabase.from('admins')` (avoids Supabase JS v2 Web Lock stalls!). Fall back to JS client and `/api/admin/verify`.
   - Memoize `ensureAdminRecordAndSeed` per session (`checkedAdminSeedUids`).
4. **Session Deduplication (`src/App.tsx` & `src/components/AdminPortal.tsx`):**
   - Deduplicate `syncSignedInUser` with `activeSyncKeyRef`.
   - Skip re-checking on `TOKEN_REFRESHED` (`lastVerifiedAdminUidRef`).
   - Defer customer/wishlist sync by `300ms` on `/admin`.
   - Show an `authChecking` verifying spinner (**zero `"Administrator Access Denied"` flash**).
   - Wire `onAdminSignedIn` directly in email sign-in.
   - Inside `AdminPortal.loadDashboard()`, reuse `capturedToken` and skip `fetchCurrentAdminRole()` whenever `verifiedRole` is already passed in.

---

## 2. Revision-Scoped Storefront Cache + Weak `ETag` / `304 Not Modified`
- `GET /api/storefront` scopes `caches.default` keys with `?rev=<epoch>-<ts>` (`buildStorefrontCacheUrl`, `resolveStorefrontCacheRevision`).
- `purgeStorefrontCaches(ctx)` MUST be **`await`ed** (never race inside unawaited `ctx.waitUntil`) and bumps the revision marker across all catalog, category, promo code, promo page, `site_settings`, and order-stock mutations.
- Compute deterministic RFC 9110 weak `ETag` (`W/"sf-..."`, hashing normalized payload **excluding `cachedAt`**).
- Support `If-None-Match` → **`HTTP 304 Not Modified`** with empty body.
- Headers:
  - Public `/api/storefront`: `Cache-Control: public, max-age=0, must-revalidate` (client fetch uses `{ cache: 'no-store' }`).
  - All `/api/admin/*`, PII, and mutating routes: `Cache-Control: private, no-store`.
  - Expose `ETag`, cache status header, and storefront revision header in CORS.

---

## 3. Route-Aware Slow-Latency Calibration (`resolveSlowLatencyThresholdMs`)
Replace any flat `1200ms` threshold with exact route/method-aware `api.slow_latency` WARN gates (keep `status >= 500` always logging `level: 'error'`, `event: 'api.error'` with exact `latencyMs` and `statusCode`):
- `POST /api/agent-b` with `status === 200` → **`6000ms`**
- `/api/agent-a` with `status < 500` → **`8500ms`**
- `/api/tracking/meta-capi` with `status < 500` → **`5000ms`**
- `/api/admin/media/upload`, `/api/admin/products`, `/api/admin/products/*`, `/api/orders/place` with `status < 500` → **`4000ms`**
- `/api/storefront`, `GET` reads, default → **`2500ms`**

---

## 4. Checkout, Optional Promo Resilience & Server Authority
- `POST /api/orders/place`:
  - Recompute item unit prices server-side from live `products.price_bdt` (or active published `promo_pages.offer_price_bdt`) + `variant.priceDeltaBDT`.
  - Validate 3-zone shipping (`dhaka`, `sub_dhaka`, `outside_dhaka`) & free-shipping threshold server-side.
  - **Stale/deleted `promoPageId` MUST NOT block checkout!** Fall back to regular catalog price, strip `promoPageId`, log `checkout_stale_promo_page_ignored`, and surface an updated-total notice only if totals changed.
  - Empty `promoCode` MUST succeed cleanly (`HTTP 201`).
  - Generate order numbers with **`crypto.getRandomValues`** (never `Math.random`).
  - Ignore forged `customerUid` in unauthenticated `/api/orders/place` & `/api/support/ticket`.
  - Client `subscribePublicStorefront` MUST always replace `promoPages` even when `[]`.
  - Client cart reconciliation strips expired `promoPageId` and syncs `unitPriceBDT` on load.
- **Turnstile Policy (KEEP ON — Fast 1st-Click Checkout):** Fail-closed in production **with bounded fallback** (`widget_error`/`script_blocked`/`timeout`/`missing_site_key`, empty honeypot, `elapsedMs >= 1500`, `3/10min` per IP limit). On the client: preload script via `preloadTurnstileScript()` on Cart/Checkout open, `SCRIPT_TIMEOUT_MS = 4500`, `VERIFY_TIMEOUT_MS = 5000`, `MAX_AUTO_RETRIES = 0` (`retry: 'never'`, `refresh-timeout: 'manual'`), keep `formOpenedAtRef` tied strictly to modal `[open]` (NEVER reset on zone/payment/promo changes!), and allow `stalledWhileLoading` at `elapsedMs >= 1500` so real shoppers succeed on the **first click**.

---

## 5. Privacy Boundary, Security Headers & Env Hygiene
1. **`public/.assetsignore`:** Must contain:
   ```
   assets/aistudio/
   docs/
   ```
2. **Explicit Worker `404` Privacy Guard:** Before `env.ASSETS.fetch`, intercept `/docs`, `/docs/*`, `/assets/aistudio`, and `/assets/aistudio/*` and return **`HTTP 404`** with `Cache-Control: private, no-store`.
3. **Microphone Permission Fix:** Set `Permissions-Policy: camera=(), microphone=(self), geolocation=()` in **BOTH** `workers/index.ts` AND `public/_headers`.
4. **`.env.example` Hygiene:** Placeholder URLs (`https://your-project-ref.supabase.co`) and empty secret fields only — **ZERO real keys or concrete project refs**.
5. **No Mock Fallback in Production:** `seoHtml.ts` and storefront APIs must NEVER return seed/mock products/categories/promo pages when `ENVIRONMENT === 'production'` and `ENABLE_MOCK_FALLBACK === 'false'`.
6. **Allowlist `POST /api/admin/promo-pages`:** Ensure `isNewAdminRoute` matches **both** `pathname === '/api/admin/promo-pages'` **AND** `pathname.startsWith('/api/admin/promo-pages/')`.
7. **Media Upload Pipeline (`workers/mediaPipeline.ts`):**
   - Include `'site'` and `'fonts'` in `ALLOWED_FOLDERS`.
   - Validate **magic bytes** for images (`PNG`, `JPEG`, `WebP`, `AVIF`, `GIF`), videos (`MP4`, `WebM` ≤ 15 MB), and fonts (`.woff2`, `.woff`, `.ttf`, `.otf` ≤ 2 MB).
   - Strictly block `SVG`, HTML, and JS uploads.
   - Default missing storage bucket auto-create to `public: false`.
8. **Product Save `42804` Fallback (`POST /api/admin/products`):**
   - Normalize `tags`, `sizes`, `colors` to clean deduplicated string arrays before upsert.
   - Automatically fall back to direct PostgREST `products` upsert + `product_stock` sync if `save_product_atomic` returns SQLSTATE `42804` or `(tags|sizes|colors).*(text[]|jsonb)`.
   - Validate `parent_id` existence, block self-parenting/circular category nesting, preserve `is_core` server-side, compute `level` authoritatively, and verify `subcategory_id` belongs under `category_id`.
   - Support `DELETE /api/admin/categories/:id?cascade=true` (blocks `is_core` & `promo_pages`-linked products; deletes `product_stock` → `products` → nested subcategories → target category; purges cache; logs audit).
9. **SSRF, URL & Hygiene Fixes:**
   - Block `localhost`, `.local`, `.internal`, embedded credentials, private/link-local IPv4, **IPv4-mapped IPv6 `::ffff:`**, unspecified `::`, and **CGNAT `100.64.0.0/10`** in `validateCustomAiBaseUrl`.
   - Validate Workers AI REST `model` identifiers against `/^[@a-zA-Z0-9._\-\/:]+$/` (reject `..`).
   - Sanitize `cms.socialLinks` (incl. `tiktokUrl`) via `sanitizeCmsSocialLinks` in `POST /api/admin/cms`.
   - Replace `window.open(..., '_self')` with `window.location.assign(...)`.
   - Allowlist `/api/analytics/track` `event_type` (`'page_view' | 'session_start'`).
   - Dispatch non-`Purchase` Meta CAPI events via `ctx.waitUntil`; verify & deduplicate `Purchase` (single `orders` lookup).
   - Forward admin Bearer token in `resolveWorkerEnvWithSupabase` & `site_settings` REST calls for RLS fallback.

---

## 6. Bounded Notification Outbox Retries
- Non-blocking `ctx.waitUntil` dispatch for Telegram, WhatsApp, Email (Resend/Postmark/Webhook), and SMS.
- Bounded exponential retry helper (`maxRetries = 2` on HTTP `429`, `>= 500`, and network errors).
- On retry exhaustion, write durable **`order_alert.outbox_failed`** telemetry to `public.system_logs` without blocking checkout.
- Downgrade unconfigured SMS/email gateway records from `warn` to `info`.

---

## 7. Server-Authoritative Risk Flags API
- `GET /api/admin/risk-flags` and `POST /api/admin/risk-flags` (RBAC-protected, backed by `public.customer_risk_flags`).
- Updating manual override (`'green' | 'yellow' | 'red' | 'none'`) MUST preserve existing `return_count`, `last_return_at`, and `account_id`.
- Treat `localStorage` strictly as a non-authoritative UI cache.

---

## 8. Discount Stacking, Loyalty Redeem (`024`), System Logs `'errors'`, Duplicate Product Guard & Strict Accounting
1. **Server-Authoritative Category / Subcategory Discounts + Loyalty Voucher (`computeOrderDiscounts`):**
   - Exact parity across `src/lib/commerce.ts`, `CartDrawer.tsx`, `CheckoutModal.tsx`, `mockStore.ts`, `workers/index.ts`, and SQL `place_order_atomic`.
   - Reads `site_settings.public.cms.discountSettings` (`rules[]`, `stackingMode`, `maxTotalDiscountBDT`, `applyCategoryToOfferItems`, `allowPromoOnOfferItems`) and `site_settings.public.cms.loyaltySettings` (`LoyaltyProgramSettings`).
   - *(For DP Fashion's single category: rules support targeting the main category OR individual subcategories/collections!)*
   - All **4 `stackingMode` options:**
     - `'stack'` — **sequential compounding** (category discount applied first, promo discount applied on remaining net subtotal — e.g. `200 + 270 = 470`, NOT unbounded flat addition!).
     - `'best_only'` — apply whichever single discount saves more.
     - `'category_only'` — ignore promo code when category discount applies.
     - `'promo_only'` — override category discount when promo code is valid.
   - Enforce **`maxTotalDiscountBDT`** (`0` = uncapped) with proportional split across `categoryDiscountBDT` / `promoDiscountBDT` and `discountCapApplied: true`.
   - **Customer Loyalty Redeem (`POST /api/customer/loyalty/redeem`):** JWT-verified endpoint computing unlocked percentage strictly from admin-configured `cms.loyaltySettings` tiers and realized spend since `loyalty_reset_at`, stamping an atomic single-use `active_loyalty_discount_percent` (`active_loyalty_discount_percent=eq.0` guard) and resetting `loyalty_reset_at = now()` for a fresh cycle. At checkout (`place_order_atomic`), `loyaltyDiscountPercent` applies to net remaining `subtotal - baseTotalDiscountBDT` and resets atomically to `0`.
2. **System Logs `'errors'` Multi-Source Filter & Product Duplicate Guard (`workers/adminApi.ts`):**
   - `GET /api/admin/system-logs`: push down category filters (`errors`, `security`, `ai`, `orders`, `comms`, `system`, `traffic`) into PostgREST queries, merging failed rows from `payment_transactions`, `email_logs`, and `sms_logs` when filtering `'errors'`.
   - `POST /api/admin/products`: check existing `(category_id, slug|title_en|title_bn)` when `!id` to block accidental duplicate SKU/product creation.
3. **Valid Product Color / Shade Validation (`isColorNotApplicable`):**
   - Preserve valid colors/shades across ALL categories (including shade-bearing items like lipsticks in multi-category stores or color variants in DP Fashion's single category) — **remove any legacy blanket category-based color stripping**.
   - Filter out only explicit sentinel values: `''`, `'n/a'`, `'na'`, `'none'`, `'প্রযোজ্য নয়'`, `'প্রযোজ্য নয়'`.
4. **A4 Luxury Backend PDF Invoice (`workers/pdfInvoice.ts`) + Dual Calendar (`src/lib/banglaDate.ts`):**
   - Embed **DP Fashion's exact original brand crest logo** unmodified at native `1:1` ratio (`doc.embedJpg` / original asset — never reshaped or replaced with a vector SVG monogram!).
   - Render dual-calendar metadata strip: **Gregorian date** + **Revised 2019 Bangladesh Bangla Calendar (Bangla Academy revision)** + exact purchase timestamp in **`Asia/Dhaka` (`BST`)**.
   - Render split discount rows: `Category Discount`, `Promo Discount`, `Loyalty Reward (X%)` *(when > 0)*, `Total Discount` (+ `(Max Cap Applied)` notice whenever `discountCapApplied === true`).
5. **Strict Realized Paid-and-Delivered Accounting Rule (`isOrderRealizedPaidAndDelivered`):**
   - Revenue counts **ONLY** when `status === 'settled' || (status === 'delivered' && paymentVerificationStatus === 'verified')`.
   - Pending, confirmed, shipped, unsettled COD `delivered`, cancelled, and returned orders MUST **never** be added to realized revenue or loyalty spend totals.

---

## 9. Copy-Paste Prompt for Phase 2
```text
Execute Phase 2 using 02_PHASE_BACKEND_SECURITY_AND_API.md.
Implement/verify EVERY backend security, caching, auth-speed, privacy, retry, loyalty redeem, log filter, duplicate-product guard, and API rule in workers/ and src/lib/supabaseService.ts.
- Keep DP Fashion's own domain, origins, and secrets.
- Verify exact `skipDbConfigResolve` list, `resolveSlowLatencyThresholdMs` thresholds, `resolveCachedAdminAuth` everywhere, revision-scoped `/api/storefront` ETag/304 cache, awaited `purgeStorefrontCaches`, stale `promoPageId` fallback, `POST /api/admin/promo-pages` allowlist, Worker `404` on `/docs/*` & `/assets/aistudio/*`, `public/.assetsignore`, `microphone=(self)`, default-private bucket creation, `42804` product fallback, `POST /api/admin/products` duplicate guard (`!id`), `GET /api/admin/system-logs` `'errors'` multi-table aggregation, `?cascade=true` category delete, `GET`/`POST /api/admin/risk-flags`, bounded alert retries, `computeOrderDiscounts` 4-mode stacking + max cap + single-use Loyalty Redeem (`POST /api/customer/loyalty/redeem`), `isColorNotApplicable` filtering, `workers/pdfInvoice.ts` A4 DP Fashion crest logo + 2019 Bangla calendar + `Asia/Dhaka` BST time + split/loyalty discounts, and strict `isOrderRealizedPaidAndDelivered` accounting.
- Run build, `tsc --noEmit`, and unit/worker tests.
Return a PASS/FAIL table for every checklist item below.
```

---

## 10. Phase 2 Verification Checklist
- [ ] `resolveCachedAdminAuth` wired across all admin/analytics/purge handlers
- [ ] Exact `skipDbConfigResolve` list matches Section 1
- [ ] `checkAdminAccess` runs direct REST `/rest/v1/admins` **first**
- [ ] `TOKEN_REFRESHED` skip + `authChecking` spinner + `verifiedRole` reuse
- [ ] Revision-scoped `/api/storefront` cache + weak `ETag` / `If-None-Match` → `304` + `must-revalidate` + awaited purge
- [ ] `resolveSlowLatencyThresholdMs` exact values (`6000`/`8500`/`5000`/`4000`/`2500`)
- [ ] Stale `promoPageId` falls back gracefully (`HTTP 201`) + empty `promoPages` replaces client state
- [ ] `public/.assetsignore` + Worker `404` on `/docs/*` & `/assets/aistudio/*` + `Permissions-Policy: microphone=(self)` in BOTH Worker and `public/_headers`
- [ ] `.env.example` contains placeholders only (zero real keys/refs)
- [ ] `POST /api/admin/promo-pages` exact match in `isNewAdminRoute`
- [ ] `mediaPipeline.ts` includes `'site'` & `'fonts'`, magic-byte validation, default-private bucket auto-create
- [ ] `42804` PostgREST fallback + `POST /api/admin/products` `!id` duplicate guard + `?cascade=true` category delete + `GET`/`POST /api/admin/risk-flags`
- [ ] `GET /api/admin/system-logs` pushes down category filters and aggregates `'errors'` across `system_logs`, `payment_transactions`, `email_logs`, and `sms_logs`
- [ ] Bounded alert retries (`maxRetries = 2`) + `order_alert.outbox_failed` telemetry
- [ ] Production mock fallback disabled + SSRF IPv4-mapped IPv6/CGNAT block + `crypto.getRandomValues` order numbers
- [ ] `computeOrderDiscounts` server parity across all 4 `stackingMode` values, `maxTotalDiscountBDT` cap, offer exemptions, and single-use `loyaltyDiscountPercent` via `POST /api/customer/loyalty/redeem`
- [ ] `isColorNotApplicable` filters only `''` / `'n/a'` / `'na'` / `'none'` / `'প্রযোজ্য নয়'` (valid colors/shades preserved on all categories)
- [ ] `workers/pdfInvoice.ts` embeds **DP Fashion's own logo**, Gregorian + revised 2019 Bangladesh Bangla calendar + exact `Asia/Dhaka` (`BST`) purchase time + split discount rows (`Category`/`Promo`/`Loyalty`/`Total` + cap notice)
- [ ] `isOrderRealizedPaidAndDelivered` enforced in API revenue/analytics (`settled` OR `delivered && verified` only)
