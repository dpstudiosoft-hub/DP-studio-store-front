# Work Done — AppX v2.0 Implementation Log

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
- **Status:** Implemented (pending final verification run).

