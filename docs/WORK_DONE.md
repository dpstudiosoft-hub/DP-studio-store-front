# Work Done — AppX v2.0 / v2.1 Implementation Log

**Companion Gap Tracker:** [`docs/WORK_NEEDED.md`](./WORK_NEEDED.md)
**Rule:** Updated immediately after each implemented function/module with files touched and verification status.

---

### T01 — Database Parity Migration (20 Tables + Risk/3-Zone/Atomic RPCs)
- **Files:** `supabase/migrations/20261223015000_appx_v2_parity.sql`
- **Summary:** Created `public.customer_risk_flags` (`green`/`yellow`/`red`, admin-only RLS) and `public.sms_logs` (admin read, `service_role` write) to achieve 20-table parity. Added `orders.review_required`, `orders.review_reason`, `orders.review_action` columns + index, expanded `orders_shipping_zone_check` to `('dhaka', 'sub_dhaka', 'outside_dhaka')`, added `manage_admin_account_by_email` and `update_order_status_atomic` (with first-time cancel stock restore), added idempotent storage bucket creation (`fuglu-media`, `order-payment-proofs`), least-privilege grants, and `NOTIFY pgrst, 'reload schema'`. Verified `save_product_atomic` already converts `tags`, `sizes`, `colors` via `jsonb_array_elements_text` in Migration 007.
- **Status:** Implemented (live Supabase run required by user).

### T02 — Recursive Crash-Safe Error Unwrapping (Pitfall #1)
- **Files:** `src/lib/readableError.ts`, `src/components/ErrorBoundary.tsx`, `src/components/AdminPortal.tsx`, `src/components/CheckoutModal.tsx`
- **Summary:** Added `toReadableErrorMessage(input, fallback)` to recursively unwrap nested JSON strings and API error objects (preventing React #31 crashes). Wired into `ErrorBoundary`, `AdminPortal.parseError`, and `CheckoutModal.parseErrorMessage`.
- **Status:** Implemented.

### T03 — Browser Permissions Policy for Voice Dictation (Pitfall #3)
- **Files:** `workers/index.ts`, `public/_headers`
- **Summary:** Updated `Permissions-Policy` to `camera=(), microphone=(self), geolocation=()` so Chrome/Edge voice dictation works when enabled by the user while keeping camera and geolocation disabled.
- **Status:** Implemented.

### T04 — Pluggable SSRF-Safe AI Provider Proxy & `/api/admin/ai-config`
- **Files:** `workers/aiProvider.ts`, `workers/adminApi.ts`
- **Summary:** Built SSRF-safe HTTPS-only URL validation blocking `localhost`, `.local`, `.internal`, embedded credentials, and private/link-local IPv4/IPv6 ranges. Supports `gemini`, `openai_compatible` (with `/v1` → `/v1/chat/completions` normalization), and `custom_http` endpoints. Implemented `GET/POST /api/admin/ai-config` (Super Admin only) with masked API key summaries, `clearApiKey` handling, live `test_connection` check with HTTP 405 guidance, and preserved existing `aiConfig` when saving `/api/admin/integrations`.
- **Status:** Implemented.

### T07 — Multi-Channel Notification Service & Logs API
- **Files:** `workers/notificationService.ts`, `workers/adminApi.ts`
- **Summary:** Added SMS adapters (`sslwireless`, `bulksmsbd`, `webhook`) writing audit records to `public.sms_logs`, plus Telegram Bot and WhatsApp webhook alert dispatchers with honest `skipped` reporting when unconfigured. Added `GET /api/admin/sms-logs` and Super Admin `POST /api/admin/notifications/test`.
- **Status:** Implemented.

### T05 — 3-Zone Delivery Pricing (`dhaka` / `sub_dhaka` / `outside_dhaka`)
- **Files:** `src/lib/commerce.ts`, `src/lib/defaultSeed.ts`, `workers/ordersApi.ts`, `workers/adminApi.ts`, `workers/sslcommerz.ts`, `src/components/CheckoutModal.tsx`, `supabase/migrations/20261223015000_appx_v2_parity.sql`
- **Summary:** Extended `ShippingZone` to include `'sub_dhaka'` with backward-compatible `subDhakaDeliveryFee` default (`100` BDT) in `calculateShippingFee`, `calculateCartTotals`, `DEFAULT_CMS`, checkout selector grid, server-authoritative order placement, `place_order_atomic` RPC, and all order row mappers.
- **Status:** Implemented.

### T08 — Client WebP Compression, Font Magic-Byte Upload & Bucket Auto-Create
- **Files:** `src/lib/supabaseStorage.ts`, `workers/mediaPipeline.ts`
- **Summary:** Added zero-dependency Canvas → WebP client compression with role-aware dimension caps (`hero` 1800px, `site` 1600px, `products`/`promos` 1400px, `categories` 1000px, `logo` 512px) that never inflates smaller files and reports byte savings (`uploadMediaWithStats`). Added `fonts` upload folder with `.woff2`/`.woff`/`.ttf`/`.otf` (≤ 2 MB) magic-byte validation and automatic Supabase Storage bucket creation + retry on HTTP 404 / "Bucket not found" for both `fuglu-media` and `order-payment-proofs`.
- **Status:** Implemented.

### T06 — Customer Risk Flags & CMS Tab #13 (`Review & Action`)
- **Files:** `src/components/admin/AdminReviewSection.tsx`, `src/components/AdminPortal.tsx`, `src/lib/clientsHistory.ts`, `src/lib/commerce.ts`, `workers/adminApi.ts`
- **Summary:** Added automatic Yellow fraud warning (`>= 2` cancelled/failed orders) inside `buildClientsHistoryFromRecords`, `GET/POST /api/admin/customers/risk-flag`, and the full 13th Admin CMS tab (`review`: Review & Action Queue) with glowing sidebar alert dot, unverified manual MFS payment actions, risk-flag manager (`green`/`yellow`/`red`), low-stock list, and open tickets queue. No React hooks placed after early returns.
- **Status:** Implemented.

### T09 — Hero Slideshow & Offer Badge Support
- **Files:** `src/lib/commerce.ts`, `src/components/HeroMediaFrame.tsx`, `src/App.tsx`
- **Summary:** Extended `SiteCMSConfig` with optional `heroSlides` (up to 10 images, ~3s crossfade, pause on hover, dot indicators) and `heroOfferBadge` (enabled, imageUrl, sizePx clamped 56–180px, text, colors, link). Wrapped the hero frame in `HeroMediaFrame` while preserving DP Fashion's existing visual aesthetic and rotating crest seal.
- **Status:** Implemented.

### T10 — Seasonal Cascade Category Delete & Pluggable AI Settings UI
- **Files:** `workers/adminApi.ts`, `src/components/admin/AdminAiProviderCard.tsx`, `src/components/admin/AdminAgentSection.tsx`
- **Summary:** Added FK-safe `DELETE /api/admin/categories/:id?cascade=true` protecting `is_core` categories and `promo_pages`-linked products (deleting `product_stock` → `products` → deepest child categories → target category). Added `AdminAiProviderCard` with Eye/EyeOff key toggle, autofill block (`autoComplete="off"`, `data-lpignore="true"`, `data-1p-ignore="true"`), `clearApiKey`, live inline Test Connection, and Chrome/Edge microphone dictation helper.
- **Status:** Implemented.

### T11 — Automated Verification & Parity Gate
- **Files:** `workers/appxParity.test.ts`, `workers/productionReadiness.test.ts`, `src/lib/supabaseService.ts`, `src/components/admin/AdminReviewSection.tsx`
- **Summary:** Added unit/contract tests for T01–T10 (`toReadableErrorMessage`, SSRF guard, key masking, 3-zone shipping, font magic-byte validation, automatic Yellow risk flags, honest skipped alerts, SQL parity migration DDL, and `Permissions-Policy`). Exported `getActiveBearerToken`, aligned `AdminReviewSection.onOrderUpdate` signature, and updated migration count assertion (`17` → `18`).
- **Verification:** `vite build` succeeded, `tsc --noEmit` passed, `npm test` passed (`110/110`), and `npm run db:health` passed (`18` migrations, `20` core tables, `21` SQL functions, zero issues).
- **Status:** Verified & Complete.

### T12 — Exact AppX v2.0 Admin 13-Tab Shell, Live Pipeline & Daily Summary Labels
- **Files:** `src/components/AdminPortal.tsx`
- **Summary:** Reordered sidebar navigation to the exact AppX v2.0 sequence (`01 Orders & Inbox` through `13 System Logs & Traffic`) with numbered prefixes, exact headings, and `*Super Admin Only` remarks on tabs `07–11` and `13`. Added clickable top full-width **Live 4-Card Order Pipeline** (`Orders` | `Confirmed` | `Shipped` | `Delivered`) jumping directly to the filtered order queue, and aligned lower-left `DAILY SUMMARY` labels (`Orders`, `Confirmed`, `Deliv Pending`, `Deliv Done`, `Cancelled`, `Total Sell`).
- **Status:** Implemented.

### T13 — Hero 3–5s Crossfade Slideshow, Offer Badge CMS, Margin Fix & CMS Sub-Nav `01–07`
- **Files:** `src/components/HeroMediaFrame.tsx`, `src/components/admin/AdminHeroCmsPanel.tsx`, `src/components/admin/AdminFontImporterCard.tsx`, `src/lib/commerce.ts`, `src/App.tsx`, `src/components/AdminPortal.tsx`
- **Summary:** Upgraded `HeroMediaFrame` to true stacked-image opacity crossfade clamped strictly to **3.0s–5.0s (`3000–5000ms`)** with pause-on-hover and inside-margin offer badge. Fixed the rotating circular crest logo in `src/App.tsx` so it sits cleanly inside the hero margin (never clipping outside or covering the Bangla headline) and yields when a CMS offer badge is enabled. Added Tab 04 compact sticky sub-nav (`01 Global`, `02 Home`, `03 About`, `04 Contact & Policies`, `05 FAQ`, `06 Layout & Colors`, `07 Typography & Fonts`), `subDhakaDeliveryFee` input, WebP compression savings toast (`uploadMediaWithStats`), `AdminHeroCmsPanel` (≤ 10 slides, reorder/delete, 3–5s slider, 56–180px badge slider, solid-BG Canvas remover, live preview), and `AdminFontImporterCard` (`.woff2/.woff/.ttf/.otf` ≤ 2 MB with mandatory Confirm/Cancel preview + dynamic `@font-face` injection).
- **Status:** Implemented.

### T14 — Tab 05 Progressive Boxes & Cascade Modal, Tab 12 Risk Controls & Tab 13 Alert Tester
- **Files:** `src/lib/supabaseService.ts`, `src/components/AdminPortal.tsx`, `src/components/admin/AdminClientsSection.tsx`, `src/components/admin/AdminSystemLogsSection.tsx`, `workers/appxParity.test.ts`
- **Summary:** Added 3-step progressive click-to-narrow boxes (`01 Main Category Box` → `02 Subcategory Box` → `03 Scoped Product Editor`), explicit `Compare Price / Regular (Optional)` label, and an in-app confirmation modal (zero `window.confirm`) for seasonal cascade permanent delete (`?cascade=true`). Updated `AdminClientsSection` with Success/Returned counts, automatic Yellow warning badge (`>= 2` cancelled/failed), and manual Red/Green checkboxes wired to `/api/admin/customers/risk-flag`. Added Notification Test Dispatcher (`POST /api/admin/notifications/test`) and SMS Delivery Logs feed (`GET /api/admin/sms-logs`) in `AdminSystemLogsSection`.
- **Status:** Implemented.

### T15 — AppX v2.1 AI Hardening, `42804` Fallback & Forward SQL Migration
- **Files:** `workers/aiProvider.ts`, `src/components/admin/AdminAiProviderCard.tsx`, `workers/adminApi.ts`, `supabase/migrations/20261223023000_appx_v2_1_parity.sql`
- **Summary:** Upgraded AI timeouts (`45000ms` chat / `25000ms` test), added `extractJsonObject()`, `readOpenAiChoiceText()`, `isAbortTimeoutError()`, and 1x retry without `response_format` on HTTP `400`/`422`. Replaced password input with `type="text"` + CSS `WebkitTextSecurity: 'disc'` + `data-bwignore`/`data-lpignore`/`data-1p-ignore` to eliminate browser `"Save password?"` popups. Added PostgreSQL `42804` PostgREST upsert + `product_stock` sync fallback after `save_product_atomic`, accepted `'none'` risk flag, and created idempotent migration `20261223023000_appx_v2_1_parity.sql` expanding `customer_risk_flags.flag`, adding `sms_logs.recipient_phone` + `'not_configured'` status, updating storage bucket limits/MIMEs, and reloading schema cache.
- **Status:** Implemented (live Supabase run required by user).

### T16 — AppX v2.1 Bengali Shaping Safeguard & Redesigned `/about` Showcase
- **Files:** `src/index.css`, `src/lib/commerce.ts`, `src/components/AboutShowcasePage.tsx`, `src/components/InfoPages.tsx`
- **Summary:** Added `letter-spacing: 0 !important` rule under `html[lang="bn"]` for headings, body, links, buttons, labels, spans, and display/UI fonts to prevent tearing Bengali conjunct glyphs. Extended `SiteCMSConfig.pages` with optional bilingual `/about` showcase fields. Built `AboutShowcasePage` with fluid 3-column grid (`lg:grid-cols-[minmax(240px,1fr)_minmax(0,2.15fr)_minmax(240px,1fr)]`, `max-w-[1440px]`), mobile focal-photo-first ordering, `ResilientPhoto` (`referrerPolicy="no-referrer"`), interactive group gallery with fullscreen keyboard lightbox (`Esc`/`ArrowLeft`/`ArrowRight`), flagship showroom zoom, Visit & Connect synced from Box 04, zero corner number stamps, and `pb-28 sm:pb-16` bottom FAB clearance.
- **Status:** Implemented.

### T17 — AppX v2.1 Hero Modes, Ambient Effects, Logo Toggle & 5 Review Operator Actions
- **Files:** `src/components/HeroMediaFrame.tsx`, `src/components/admin/AdminHeroCmsPanel.tsx`, `src/App.tsx`, `src/components/admin/AdminReviewSection.tsx`, `src/lib/supabaseService.ts`, `workers/adminApi.ts`
- **Summary:** Added `heroMode` (`static`/`slideshow`/`video` with `heroVideoUrl`), `heroAmbientEffect` (`none`/`rain`/`glow_blur`), and `heroShowLogoBadge` toggle across Hero frame, CMS panel, and rotating crest seal. Added dedicated Flagged Orders action list in `AdminReviewSection` with all 5 exact operator actions (`Approve → Move to Pending`, `Call Customer First`, `Hold for Deposit`, `Mark Safe (Green) & Approve`, `Reject / Cancel Order`) forwarding `reviewRequired`/`reviewAction` through `updateOrderStatusInSupabase` and `POST /api/admin/orders/status`.
- **Status:** Implemented.

### T18 — AppX v2.1 CMS `All (01–07)` Sub-Nav, Box 03 (`3A–3C`) & Direct Subcategory Delete
- **Files:** `src/components/AdminPortal.tsx`, `workers/appxParity.test.ts`, `workers/productionReadiness.test.ts`
- **Summary:** Added `All (01–07)` button to Tab 04 sticky sub-nav (`sticky top-[72px] z-20`), expanded Box 03 (`About`) into subsections `3A` (Vision & Passion/Mission), `3B` (Group Photo Gallery & Showroom Highlight with uploads), and `3C` (Showroom Left & Right Copy). Added direct delete trash button in Tab 05 Step 2 and explicit `Delete Subcategory & All N Products` button in Step 3 wired to the in-app cascade delete modal. Updated migration count assertion (`18` → `19`) and added `T15`–`T18` automated parity tests.
- **Status:** Verified & Complete.

### T19 — Cloudflare Workers AI Binding & 3-Slot AI Failover Chain
- **Files:** `wrangler.jsonc`, `workers/supabaseAuth.ts`, `workers/index.ts`, `workers/aiProvider.ts`, `workers/adminApi.ts`, `src/components/admin/AdminAiProviderCard.tsx`
- **Summary:** Added native `"ai": { "binding": "AI" }` binding in `wrangler.jsonc` and exposed `workersAiBinding` on `GET /api/health`. Rewrote `workers/aiProvider.ts` with 3-slot sequential failover (`Slot 0 Primary → Slot 1 Failover 1 → Slot 2 Failover 2`), `'workers_ai'` provider (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` primary, `@cf/meta/llama-3.1-8b-instruct-fast` fallback, `<1ms` instant skip on vision/image requests), Gemini model cascade (`gemini-3.5-flash-lite`, `gemini-helium`), `buildFastestPresetConfig()`, `normalizeAiConfigSlots()`, and backward-compatible flat Slot 0 legacy fields. Upgraded `GET/POST /api/admin/ai-config` for per-slot save/clear/test, batch `slots[]`, `save_fastest_preset`, and `test_chain`. Rebuilt `AdminAiProviderCard` with 3-slot cards, **Fastest Preset** 1-click button, **Test Failover Chain**, per-slot Save/Test/Clear Key, and non-password masked inputs (`WebkitTextSecurity: 'disc'`).
- **Status:** Implemented.

### T20 — Agent A Chat Memory, 12 Commands, Fuzzy/Bangla Resolver & Atomic Order Updates
- **Files:** `workers/agentA.ts`
- **Summary:** Upgraded Agent A to execute via 3-slot `executeWithAiFailover`, accept persisted chat history (`messages[]`, `lastAffectedProductId`), and resolve targets through `resolveFuzzyProductTarget` (exact ID → exact title/slug → substring → token overlap → pronoun fallback to `lastAffectedProductId`, normalized for Bengali digits via `toAsciiDigits`). Supports all 12 commands (`answer_only`, `create_product`, `update_price`, `update_stock`, `toggle_featured`, `update_seo`, `delete_product`, `create_category`, `update_cms_delivery`, `update_cms_announcement`, `store_analytics_summary`, `update_order_status`), guards `HIGH_RISK_AGENT_TOOLS` (`delete_product`, `update_order_status`) behind confirmation + `order_management` permission, clears `lastAffectedProductId` after `delete_product`, routes `update_order_status` through `update_order_status_atomic` RPC (with REST fallback), and returns `provider`/`model`/`slotLabel`/`failoverUsed`/`latencyMs`/`lastAffectedProductId`.
- **Status:** Implemented.

### T21 — Agent B 3-Zone Delivery Prompt & 3-Slot Failover
- **Files:** `workers/agentB.ts`
- **Summary:** Added `subDhakaDeliveryFee` to Agent B's 3-zone Delivery Rules context prompt and routed Agent B responses through `executeWithAiFailover` whenever `storedAiConfig` or `hasWorkersAiBinding(env)` is available, with plain-text fallback and `slotLabel`/`failoverUsed`/`latencyMs` metadata.
- **Status:** Implemented.

### T22 — AdminAgentSection Chat Memory UI, `order_management` Toggle & 1024px Vision Compression
- **Files:** `src/components/admin/AdminAgentSection.tsx`, `src/components/AdminPortal.tsx`, `workers/appxParity.test.ts`
- **Summary:** Added 6th RBAC toggle (`order_management` — `Order Management` / `অর্ডার ম্যানেজমেন্ট`), `workersAiBinding` status badge in Section 01, client-side HTML Canvas JPEG compression (`<= 1024px`, quality `0.82`) for vision product drafts, and persisted Agent A chat memory (`localStorage` key `dp_agent_a_chat_v1`, last 10 turns + active `lastAffectedProductId` chip + **New Chat / Reset Memory** button + typing indicator + auto-scroll + `slotLabel`/`latencyMs`/`failoverUsed` badges). Wired `AdminPortal.handleRunAgentCommand` and `handleTestWorkerAi` to forward memory/permissions and display execution telemetry. Added `T19`–`T22` automated parity tests.
- **Status:** Verified & Complete.

### T23 — Post-Audit Bug Fixes (Agent B AI Gate, 3-Zone Tier 1, Legacy Model Default & Vision URL Guard)
- **Files:** `workers/aiProvider.ts`, `wrangler.jsonc`, `workers/index.ts`, `workers/agentB.ts`, `workers/agentA.ts`, `workers/productionReadiness.test.ts`, `workers/appxParity.test.ts`
- **Summary:** Replaced remaining `gemini-2.5-flash` default in `workers/aiProvider.ts` and `gemini-4-hydrogen` fallbacks in `workers/agentB.ts` / `workers/index.ts` with `gemini-helium` (also set in `wrangler.jsonc`). Fixed `workers/agentB.ts` early HTTP `503` check that bypassed Workers AI (`env.AI`) and DB-configured 3-slot providers when `GEMINI_API_KEY` was unset, moved `new GoogleGenAI(...)` instantiation to the fallback branch only, and added `subDhakaDeliveryFee` to Agent B's Tier 1 delivery-charge pre-check reply. Hardened `workers/agentA.ts` `analyze_product_image` to reject non-HTTPS/SVG URLs and set `hasImage: true` on `imageUrl` inputs so text-only Workers AI skips to a vision-capable slot, and moved the `order_management === false` permission check ahead of the high-risk approval prompt.
- **Status:** Verified & Complete (build succeeded, `tsc --noEmit` 0 errors, **121/121** tests passing, `db:health` clean, `wrangler deploy --dry-run` succeeded).

### T24 — Legacy Documents & Dead Code Cleanup Log
- **Scope:** Removed all unaligned/superseded documents, quarantined legacy artifacts, and verified-unused exports/helpers with zero active runtime or test references.

#### Deleted Files & Directories
| Deleted Path | What Was Inside | Why Deleted |
| :--- | :--- | :--- |
| `_legacy_quarantine/` (52 files) | Legacy `FUGLU_BLUEPRINT.md`, `blueprint.md`, `security_spec.md`, `walkthrough.md`, 16 old checklists/snapshots/reconciliation SQL drafts, 6 dead Express `server/*.ts` files, `data/fuglu-store.json`, and 26 unused Fuglu cosmetics/shoes images | Quarantined legacy artifacts excluded from `tsconfig.json` and unreferenced anywhere in the active DP Fashion codebase. |
| `setup-instructions/` (7 files) | `01-supabase-configuration.txt`–`05-backup-recovery-and-r2-guide.txt`, `appx_feature_manual.md`, `appx_feature_manual.pdf` | Superseded legacy Fuglu setup notes (2-role schema) and older AppX manual copies; replaced by `docs/COMPLETE_CONFIGURATION_MANUAL.md` and the 19-page AppX v2.1 PDF. |
| `public/docs/DP_Fashion_System_Manual.pdf` | Unlinked static system manual PDF | Contained stale architecture/migration counts and had zero references in UI, Worker, or docs. |
| `scripts/generate-system-manual-pdf.mjs` | Script that generated the deleted PDF above | Unreferenced anywhere in `package.json`, CI, or docs; hardcoded outdated schema/doc content. |
| `public/assets/aistudio/` (7 obsolete docs only) | `DP-FASHION-ARCHITECTURE-FREEZE-v1.4_17f9c317.md`, `DP-FASHION-EXECUTION-MASTER-v1.4_0d6e00dc.md`, `DPFASHION_PROJECT_CONSTITUTION_6adc98fb.md`, `DTech_Creative_Quotation_Fuglu_Collection__1__96ba225a.pdf`, `appx_feature_manual_6f1fb760_7cafb6f1.md`, `appx_feature_manual_a8895134_d0e955f9.pdf`, `appbin_f74b841f.txt` | Superseded v1.4/v2.0 docs and old Fuglu quotation with zero active references. **Retained** `appx_feature_manual_a8895134_2dd64475.pdf` (current AppX v2.1 spec) and uploaded image assets. |

#### Deleted Code, Functions, Types & Config Entries
| File | Removed Symbol / Logic | Why Deleted |
| :--- | :--- | :--- |
| `tsconfig.json` | `"_legacy_quarantine"` in `exclude` | Directory no longer exists. |
| `src/components/MotionPrimitives.tsx` | `ATELIER_EASE`, `StaggerGroup`, `StaggerItem`, `ParallaxAtelierFrame`, `TiltShowcaseCard` | Leftover no-op wrappers/constant from removed JS animation library with zero callers anywhere (`BrandLogoMark` and `SectionReveal` kept). |
| `src/lib/supabaseStorage.ts` | `uploadMediaToStorage()` | Superseded thin wrapper around `uploadMediaWithStats()` with zero callers anywhere. |
| `src/lib/supabaseService.ts` | `purgeStorefrontEdgeCache()`, `fetchAnalyticsTrafficSummary()`, `fetchAdminDashboardData()`, `runAdminDbHealthCheck()`, `DbReconcileAuditResponse` | Unreferenced legacy client helpers superseded by `fetchAdminAnalyticsReport`, paginated admin loaders, and `scripts/check-db-health.ts` (`POST /api/db/reconcile` Worker route retained as it is covered by `workers/databaseAuth.test.ts`). |
| `workers/supabaseAuth.ts` | `verifyAdminAccess()` | Unreferenced wrapper around `verifyAdminRole()` with zero callers anywhere. |
| `workers/payments/directMerchantAdapter.ts` | `getDirectMerchantProviderStatus()`, `resolveDirectMerchantProviderForMethod()`, `DirectMerchantProvider`, `DirectMerchantGatewayConfig`, unused `PaymentMethod` import | Unused helper functions/types inside the disabled-by-default adapter skeleton (`directMerchantAdapter` contract kept registered in `workers/payments/index.ts`). |

- **Status:** Verified & Complete.

### T25 — Dual-Pipeline AI Separation, Circuit Breakers & Wall-Clock Budgets (AppX v2.3)
- **Files:** `workers/aiProvider.ts`, `workers/adminApi.ts`, `workers/agentA.ts`, `workers/agentB.ts`, `src/components/admin/AdminAiProviderCard.tsx`, `workers/appxParity.test.ts`
- **Summary:** Split legacy `aiConfig` into independent `aiConfigCustomerService` (`/api/agent-b`, `12s` budget) and `aiConfigStoreManager` (`/api/agent-a`, `22s` budget) with zero-key-loss migration fallback. Strictly excluded `workers_ai` from Store Manager (HTTP 400 on save/test, excluded at runtime and UI). Added independent per-slot cooldown circuit breakers (`5m` on `429`, `60s` on transient `5xx`/`404`/timeout) reset automatically on AI/integrations save, trimmed nested Gemini retries (`<= 2` attempts), and rebuilt `AdminAiProviderCard` as two slim 1-line auto-collapsing Failover Bars.
- **Verification:** `vite build` succeeded, `tsc --noEmit` 0 errors, `npm test` **122/122** passed.
- **Status:** Verified & Complete.

### T26 — Customer Service (`/api/agent-b`) Strict Text-Only, 600-Char Cap, 12 req/min, Top-6 Catalog & 90s Reply Cache (AppX v2.3)
- **Files:** `workers/agentB.ts`, `workers/cacheHelper.ts`, `workers/index.ts`, `src/components/AIConciergeWidget.tsx`, `workers/appxParity.test.ts`
- **Summary:** Hardened `/api/agent-b` to strictly accept text & numbers only (HTTP `400` on any media/audio/file attachment payload or messages `> 600` chars). Tightened `/api/agent-b` IP rate limit from `25/min` → `12/min`. Added top-6 query-matched compact catalog injection (`selectTopRelevantProducts`), `90s` normalized reply Edge caching (`buildAgentBReplyCacheUrl`), and expanded Tier 1 zero-token replies for active promos and contact/showroom details (with word-boundary regex fix so `'address'` no longer collides with `'dress'`). Enforced `maxLength={600}` and counter in `AIConciergeWidget.tsx`.
- **Verification:** `vite build` succeeded, `tsc --noEmit` 0 errors, `npm test` **123/123** passed, `npm run cf:dry-run` succeeded (`Total Upload: 1614.26 KiB / gzip: 250.62 KiB`).
- **Status:** Verified & Complete.

### T27 — Store Manager (`/api/agent-a`) 768px WebP Vision Compression, Zero-LLM Fast Paths & `idempotencyKey` Dedup (AppX v2.3)
- **Files:** `workers/agentA.ts`, `src/components/admin/AdminAgentSection.tsx`, `src/components/AdminPortal.tsx`, `workers/appxParity.test.ts`
- **Summary:** Upgraded vision compression to `768px` WebP `0.76` (with JPEG `0.76` fallback), added deterministic zero-LLM fast paths (analytics summary EN/BN, single-zone delivery fees / free-shipping threshold, explicit order transitions strictly gated by `order_management` + `confirmHighRisk`), and added 5-minute TTL `idempotencyKey` mutation deduplication wired end-to-end from Admin Tab 11.
- **Verification:** `vite build` succeeded, `tsc --noEmit` 0 errors, `npm test` **126/126** passed.
- **Status:** Verified & Complete.

### T28 — SQL Migration #20: Explicit `save_product_atomic` `text[]` Cast Hardening (AppX v2.3)
- **Files:** `supabase/migrations/20261225010000_appx_v2_3_save_product_atomic.sql`, `workers/productionReadiness.test.ts`, `workers/appxParity.test.ts`
- **Summary:** Added forward Migration #20 emitting `public.save_product_atomic(jsonb, jsonb)` with deduplicated trimmed `text[]` casting via `jsonb_array_elements_text` for `tags`, `sizes`, and `colors`, balanced `$$`, `security definer`, `set search_path = public`, `revoke`/`grant`, and `notify pgrst, 'reload schema'`. Updated migration count check `19` → `20`.
- **Verification:** Balanced `$$`, `20` ordered migrations, and T28 contract tests passed (**126/126**).
- **Status:** Verified & Complete.

### T29 — Lightweight Browser Canvas `.webm` Promo Reel Builder (`15 fps / 450 kbps`) (AppX v2.3)
- **Files:** `src/components/admin/AdminPromoReelBuilder.tsx`, `src/components/admin/AdminAgentSection.tsx`, `workers/appxParity.test.ts`
- **Summary:** Added client-side 540×960 vertical `.webm` promo reel builder (`15 fps / 450 kbps`, Canvas + `MediaRecorder` VP9/VP8/WebM fallback) inside Admin Tab 11 Section 05 with 2–4 validated slide images, crossfade/zoom, optional headline/price overlays, inline preview, and download.
- **Verification:** `vite build` succeeded, `tsc --noEmit` 0 errors, `npm test` **126/126** passed, `npm run cf:dry-run` succeeded (`Total Upload: 1619.68 KiB / gzip: 251.82 KiB`).
- **Status:** Verified & Complete.

### Post-Audit Hardening & Full Verification Pass (2026-12-25)
- **Files:** `workers/agentA.ts`, `workers/adminApi.ts`, `workers/agentB.ts`, `workers/appxParity.test.ts`
- **Summary:** Full backend/logic/security audit caught and fixed 3 live-flow bugs: (1) `product_stock` single-underscore PK format (`${prodId}_${varId}`) + missing `id` + invalid `onConflict: 'product_id,variant_id'` in `workers/agentA.ts`; (2) double-underscore `${id}__${v.id}` in `workers/adminApi.ts` `42804` fallback; and (3) `starts_at`/`expires_at`/`usage_limit` filtering for Agent B Tier 1 promo replies. Confirmed zero `VITE_*` secret leaks, route allowlist coverage, `Permissions-Policy` parity, and `workers_ai` exclusion on Store Manager.
- **Verification:** `vite build` succeeded, `tsc --noEmit` 0 errors, `npm test` **127/127** passed, `npm run cf:dry-run` succeeded (`Total Upload: 1620.62 KiB / gzip: 252.05 KiB`).
- **Status:** Verified & Complete.
