# Work Done — DP Fashion Implementation Log

Last Updated: 2026-12-25
Companion Backlog: [`WORK_NEEDED.md`](./WORK_NEEDED.md) · Detailed Historical Archive: [`docs/WORK_DONE.md`](./docs/WORK_DONE.md)

---

## Prior Verified Cycles (Summary)
- **T01–T11:** 20-table DB parity migration, `toReadableErrorMessage`, `Permissions-Policy`, SSRF-safe AI proxy, 3-zone shipping (`sub_dhaka`), risk flags & Review tab, multi-channel alerts, Canvas→WebP + font magic-byte uploads, hero slideshow/badge, cascade category delete, and parity tests.
- **T12–T14:** Exact AppX 13-tab CMS shell + Live 4-Card Order Pipeline + Daily Summary labels, Hero 3–5s crossfade + Offer Badge CMS + `01–07` sub-nav, Tab 05 progressive 3-step boxes + cascade modal, Tab 12 risk controls, Tab 13 alert dispatcher.
- **T15–T18:** AI `45s`/`25s` timeout & JSON retry hardening, `WebkitTextSecurity: 'disc'` non-password inputs, `42804` fallback, Bengali `letter-spacing: 0`, fluid 3-col `/about` showcase, hero modes (`static`/`slideshow`/`video`) & ambient effects, 5 Review operator actions, `All (01–07)` sub-nav + `3A–3C` About editor + direct subcategory delete.
- **T19–T24:** Cloudflare Workers AI binding (`env.AI`), 3-slot failover chain, Agent A 12 commands + chat memory + fuzzy/Bangla resolver, Agent B 3-zone prompt & failover, `order_management` toggle, post-audit fixes, and legacy docs/dead-code cleanup (59+ obsolete files removed).

*(Full entry-by-entry archive for T01–T24 lives in [`docs/WORK_DONE.md`](./docs/WORK_DONE.md).)*

---

## AppX v2.3 Cycles

### T25 — Dual-Pipeline AI Separation, Circuit Breakers & Wall-Clock Budgets (2026-12-25)
- **Files:** `workers/aiProvider.ts`, `workers/adminApi.ts`, `workers/agentA.ts`, `workers/agentB.ts`, `src/components/admin/AdminAiProviderCard.tsx`, `workers/appxParity.test.ts`
- **Summary:** Split legacy single `aiConfig` into independent `aiConfigCustomerService` (`/api/agent-b`, `12s` wall-clock budget) and `aiConfigStoreManager` (`/api/agent-a`, `22s` wall-clock budget) with zero-key-loss migration fallback. Strictly excluded `workers_ai` from Store Manager at validation (HTTP 400), normalization, preset, runtime execution, and UI levels. Added independent per-slot cooldown circuit breakers (`5m` on `429`/quota, `60s` transient on `5xx`/`404`/timeout) that automatically clear on `POST /api/admin/ai-config` and `POST /api/admin/integrations` saves. Trimmed nested Gemini retries (`<= 2` attempts per slot) and capped per-slot timeouts to remaining wall-clock budget. Rebuilt `AdminAiProviderCard` as two slim 1-line auto-collapsing Failover Bars (`Customer Service Agent Failover System` and `Store Manager Failover System`) with voice dictation scoped strictly to Store Manager.
- **Verification:** `vite build` succeeded, `tsc --noEmit` 0 errors, `npm test` **122/122** passed (including new T25 tests).
- **Status:** Verified & Complete.

### T26 — Customer Service (`/api/agent-b`) Strict Text-Only, 600-Char Cap, 12 req/min, Top-6 Catalog & 90s Reply Cache (2026-12-25)
- **Files:** `workers/agentB.ts`, `workers/cacheHelper.ts`, `workers/index.ts`, `src/components/AIConciergeWidget.tsx`, `workers/appxParity.test.ts`
- **Summary:** Hardened `/api/agent-b` to strictly accept text & numbers only (HTTP `400` on any media/audio/file attachment payload or messages `> 600` chars). Tightened `/api/agent-b` IP rate limit from `25/min` → `12/min`. Added `selectTopRelevantProducts` injecting only the top-6 query-matched compact products (`{ id, tEn, tBn, p, c?, st }`) instead of the full catalog. Added `90s` normalized reply Edge caching via `buildAgentBReplyCacheUrl` (skipped for order/tracking/refund/ticket/multi-turn payloads). Expanded Tier 1 zero-token replies to cover active promo codes (fetched from `promo_codes`) and contact/showroom details from live CMS, and added ASCII word boundaries so `'address'` never collides with `'dress'`. Enforced `maxLength={600}` with character counter (`> 450` chars) and zero file/mic inputs in `AIConciergeWidget.tsx`.
- **Verification:** `vite build` succeeded, `tsc --noEmit` 0 errors, `npm test` **123/123** passed (including new T26 tests), `npm run cf:dry-run` succeeded (`Total Upload: 1614.26 KiB / gzip: 250.62 KiB`).
- **Status:** Verified & Complete.

### T27 — Store Manager (`/api/agent-a`) 768px WebP Vision Compression, Zero-LLM Fast Paths & `idempotencyKey` Dedup (2026-12-25)
- **Files:** `workers/agentA.ts`, `src/components/admin/AdminAgentSection.tsx`, `src/components/AdminPortal.tsx`, `workers/appxParity.test.ts`
- **Summary:** Upgraded client-side vision compression from `1024px` JPEG `0.82` → `768px` WebP `0.76` (with JPEG `0.76` fallback via `compressVisionImageToWebp768`). Added `matchDeterministicAgentACommand` zero-LLM fast paths for store analytics summaries (EN/BN), single-zone delivery fee / free-shipping threshold updates, and explicit order status transitions (strictly gated by `order_management` RBAC + `confirmHighRisk` approval; executable even without an active LLM key). Added bounded 5-minute TTL `idempotencyKey` mutation deduplication (`resetAgentAIdempotencyCache` for tests) and forwarded client-generated keys from `AdminAgentSection` through `AdminPortal`.
- **Verification:** `vite build` succeeded, `tsc --noEmit` 0 errors, `npm test` **126/126** passed (including updated T22 & new T27 tests).
- **Status:** Verified & Complete.

### T28 — SQL Migration #20: Explicit `save_product_atomic` `text[]` Cast Hardening (2026-12-25)
- **Files:** `supabase/migrations/20261225010000_appx_v2_3_save_product_atomic.sql`, `workers/productionReadiness.test.ts`, `workers/appxParity.test.ts`
- **Summary:** Added idempotent forward Migration #20 emitting `create or replace function public.save_product_atomic(p_product jsonb, p_variants jsonb)` with deduplicated, trimmed `text[]` casting via `jsonb_array_elements_text` for `tags`, `sizes`, and `colors` (resolving the omitted SQL body noted in Migration #19), keeping `security definer`, `set search_path = public`, `revoke`/`grant`, and `notify pgrst, 'reload schema'`. Updated migration count invariant from `19` → `20`.
- **Verification:** Balanced `$$` check, `20` ordered migrations check, and T28 contract tests passed (**126/126**). Live Supabase SQL execution remains listed under external user-side items.
- **Status:** Verified & Complete.

### T29 — Lightweight Browser Canvas `.webm` Promo Reel Builder (`15 fps / 450 kbps`) (2026-12-25)
- **Files:** `src/components/admin/AdminPromoReelBuilder.tsx`, `src/components/admin/AdminAgentSection.tsx`, `workers/appxParity.test.ts`
- **Summary:** Added self-contained client-side 540×960 vertical `.webm` promo reel builder (`15 fps / 450 kbps` via Canvas `captureStream` + `MediaRecorder` with VP9/VP8/WebM fallback) inside Admin Tab 11 Section 05. Supports 2–4 validated local images, smooth crossfade/zoom transitions, optional headline & price overlays, inline preview, exact KB download button, and clean `URL.revokeObjectURL` lifecycle management with zero server GPU or API usage.
- **Verification:** `vite build` succeeded, `tsc --noEmit` 0 errors, `npm test` **126/126** passed (including new T29 contract test), `npm run cf:dry-run` succeeded (`Total Upload: 1619.68 KiB / gzip: 251.82 KiB`).
- **Status:** Verified & Complete.

### Post-Audit Hardening & Full Verification Pass (2026-12-25)
- **Files:** `workers/agentA.ts`, `workers/adminApi.ts`, `workers/agentB.ts`, `workers/appxParity.test.ts`
- **Bugs Found & Fixed:**
  1. **Critical (`workers/agentA.ts` `update_stock` & `create_product`):** Fixed invalid `onConflict: 'product_id,variant_id'` (since `public.product_stock` only has PK `id text`), added missing `id` on `update_stock`, and fixed double-underscore `${newId}__${variantId}` → single-underscore `${newId}_${variantId}` to match `place_order_atomic`, `save_product_atomic`, and `update_order_status_atomic`.
  2. **Critical (`workers/adminApi.ts` `42804` fallback):** Fixed double-underscore `${id}__${v.id}` → single-underscore `${id}_${v.id}` so products saved via fallback remain purchasable at checkout.
  3. **Logic (`workers/agentB.ts` Tier 1 promos):** Selected `starts_at`, `expires_at`, `usage_limit`, `used_count` on `promo_codes` and filtered out future, expired, and usage-exhausted codes before caching or advertising.
- **Additional Checks Passed:** Verified zero `VITE_*` secret leaks, exact `isNewAdminRoute` allowlist coverage (incl. `/api/admin/promo-pages`), `Permissions-Policy: microphone=(self)` parity in `_headers` and `workers/index.ts`, `workers_ai` exclusion on Store Manager, and `contactInfo` path alignment (`cmsData.pages` + `cmsData.socialLinks`).
- **Verification:** `vite build` succeeded, `tsc --noEmit` 0 errors, `npm test` **127/127** passed, `npm run cf:dry-run` succeeded (`Total Upload: 1620.62 KiB / gzip: 252.05 KiB`).
- **Note:** `/api/admin/orders/status` updates verification/review audit columns directly; atomic stock restoration on cancel is handled by `update_order_status_atomic` (Agent A) and can be unified in Tab 01 cancellation as an optional future enhancement.
- **Status:** Verified & Complete.
