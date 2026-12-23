# Work Needed — DP Fashion vs AppX Standard Template v2.0 Gap Audit

**Reference Specification:** `public/assets/aistudio/appx_feature_manual_a8895134_d0e955f9.pdf` (AppX Commerce Platform v2.0, 11 pages)
**Tracking Companion:** [`docs/WORK_DONE.md`](./WORK_DONE.md)
**Rule:** Every task implemented is moved to `docs/WORK_DONE.md` immediately upon completion, verified by code/tests, and tracked here until resolved.

---

## Baseline Parity (Already Implemented in DP Fashion)
- [x] React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Edge Worker BFF (`workers/`) + Supabase Postgres
- [x] Access-control redesign: `public.client_access_control`, `public.admins`, `public.v_admin_directory`, `is_app_admin()`, `is_app_super_admin()`, `prevent_last_super_admin_removal()`, `normalize_client_access_control()`, `sync_client_access_to_admins()`, `sync_all_client_access()`
- [x] Core schema tables (18/20): `admins`, `client_access_control`, `categories`, `products`, `product_stock`, `promo_pages`, `promo_codes`, `customers`, `orders`, `order_tracking`, `support_tickets`, `site_settings`, `wishlists`, `site_analytics_events`, `payment_transactions`, `email_logs`, `media_assets`, `system_logs`
- [x] Atomic RPCs & triggers: `save_product_atomic`, `place_order_atomic`, `sync_order_tracking_from_orders`, `get_analytics_summary`, `get_admin_order_analytics`, `check_dp_foundation_health`, `touch_updated_at`
- [x] 12 Admin CMS tabs (Orders & Inbox, Clients & History, Analytics, Site/Logo/FAQ, Categories & Products, Promo Codes & Funnels, Payment Config, Tracking/GA4/CAPI, SEO & Search Console, Admin Roles & RBAC, AI & Agents, System Logs & Traffic)
- [x] Resilient Cloudflare Turnstile + honeypot + per-IP fallback rate limiting
- [x] Safe backdrop dismissal on modals/drawers (`useSafeBackdropClose`)
- [x] Rotating round crest seal respecting `prefers-reduced-motion`
- [x] PDF-1.4 Commercial Invoice + browser print invoice parity
- [x] Meta CAPI dedup + Resend/Postmark/Webhook email service + SSLCommerz + Manual MFS adapters
- [x] Flexible BD phone normalization (`০-৯` → ASCII, 11/13/`+88` formats)
- [x] `ErrorBoundary` + `/api/telemetry/client-error` endpoint
- [x] Centered brand-neutral Admin CMS login + lower-left Daily Summary box + 5 side-by-side payment tiles

---

## Active Task Queue (Gaps to Implement)

| ID | Priority | Area | Gap vs AppX v2.0 | Status |
|---|---|---|---|---|
| **T01** | P0 | Database / SQL | Add missing 2 tables (`customer_risk_flags`, `sms_logs`), `orders` risk-review columns (`review_required`, `review_reason`, `review_action`), 3-zone `shipping_zone` (`sub_dhaka`), `manage_admin_account_by_email`, `update_order_status_atomic`, `text[]`-safe `save_product_atomic`, and idempotent storage buckets | DONE |
| **T02** | P0 | Crash Safety (Pitfall #1) | Recursive `toReadableErrorMessage` helper (`src/lib/readableError.ts`) used by `ErrorBoundary` and Admin/Worker error handling to prevent React #31 crashes | DONE |
| **T03** | P0 | Browser Permissions (Pitfall #3) | Update `Permissions-Policy` header in `workers/index.ts` and `public/_headers` to `camera=(), microphone=(self), geolocation=()` for voice dictation | DONE |
| **T04** | P0 | Pluggable AI & SSRF (Section 2.15, Pitfall #6) | Create `workers/aiProvider.ts` (HTTPS-only SSRF guard blocking private/loopback IPs, `gemini` / `openai_compatible` / `custom_http` support, masked keys, `testConfig` live check) + `GET/POST /api/admin/ai-config` | DONE |
| **T05** | P1 | 3-Zone Delivery Pricing | Support `sub_dhaka` (`subDhakaDeliveryFee`) in `ShippingZone` type, `SiteCMSConfig`, `defaultSeed`, `workers/ordersApi.ts`, and `CheckoutModal.tsx` | DONE |
| **T06** | P1 | Risk Flags & CMS Tab #13 (`review`) | Add `AdminReviewSection.tsx` (Tab 02: Review & Action), `/api/admin/customers/risk-flag` endpoint, automatic Yellow warning (`>= 2` cancelled/failed orders), glowing sidebar indicator | DONE |
| **T07** | P1 | Multi-Channel Alerts | Add `workers/notificationService.ts` (SMS adapter for SSLWireless/BulkSMSBD/Webhook logging to `sms_logs`, Telegram Bot & WhatsApp alerts), `/api/admin/sms-logs`, and `/api/admin/notifications/test` | DONE |
| **T08** | P1 | Media & Font Pipeline | Add zero-dependency Canvas → WebP client compression (role-aware dimension caps + byte savings) in `src/lib/supabaseStorage.ts`, plus `fonts` folder (`.woff2`, `.woff`, `.ttf`, `.otf` ≤ 2 MB) magic-byte validation and bucket auto-create retry in `workers/mediaPipeline.ts` | DONE |
| **T09** | P1 | Hero Slideshow & Offer Badge | Extend `SiteCMSConfig` with optional `heroSlides` (≤ 10, ~3s rotate, pause on hover) and `heroOfferBadge` (size 56–180px, text, colors, link) | DONE |
| **T10** | P2 | Cascade Category Delete & Pluggable AI UI | Support `DELETE /api/admin/categories/:id?cascade=true` (preserving `is_core` & `promo_pages`-linked products) + add Pluggable AI Provider Settings & Eye/EyeOff toggle + mic dictation helper inside `AdminAgentSection.tsx` | DONE |
| **T11** | P1 | Automated Verification | Create `workers/appxParity.test.ts`, update migration count/symbols in `workers/productionReadiness.test.ts`, run `compile_applet`, `lint_applet`, `npm test`, and `npm run db:health` | DONE |
| **T12** | P0 | Admin CMS Shell Parity | Exact AppX v2.0 13-tab order & headings, `*Super Admin Only` remarks on tabs 07–11 & 13, clickable top Live 4-Card Order Pipeline bar, exact lower-left `DAILY SUMMARY` headings | DONE |
| **T13** | P0 | Hero Motion, Badge & CMS Boxes 01–07 | True stacked crossfade hero slideshow (≤ 10 slides, configurable **3.0s–5.0s** timer, pause on hover), Hero Offer Badge editor (56–180px slider + solid-BG remover + live preview), fixed hero crest margin clipping/overlap, Tab 04 compact sticky sub-nav (`01 Global`–`07 Typography & Fonts`), `subDhakaDeliveryFee` input, WebP compression savings toast, Font Importer with Confirm/Cancel preview | DONE |
| **T14** | P1 | Catalog Cascade, Client Risk & Alert Tester | Tab 05 3-step progressive box flow (`01 Main Category` → `02 Subcategory` → `03 Scoped Product Editor`), explicit `Compare Price / Regular (Optional)`, in-app seasonal cascade delete confirmation modal (`?cascade=true`), Tab 12 Success/Returned counts + Yellow warning + Red/Green checkboxes, Tab 13 Notification Test Dispatcher + SMS Logs panel | DONE |
| **T15** | P0 | AppX v2.1 AI & Migration Hardening | `45s`/`25s` timeouts, `extractJsonObject`, `response_format` 400/422 retry, `AbortError` formatting, `type="text"` + `WebkitTextSecurity: 'disc'` masked key field, `42804` PostgREST fallback, `'none'` risk flag, and `20261223023000_appx_v2_1_parity.sql` (`sms_logs.recipient_phone`, `'not_configured'`, bucket limits) | DONE |
| **T16** | P0 | AppX v2.1 Bengali Shaping & `/about` Showcase | Force `letter-spacing: 0` on `html[lang="bn"]`, build fluid 3-col `AboutShowcasePage` (`max-w-[1440px]`, mobile focal-photo-first, keyboard lightbox, `ResilientPhoto`, `pb-28 sm:pb-16`, zero corner stamps) backed by 14+ optional CMS fields | DONE |
| **T17** | P0 | AppX v2.1 Hero Modes & Review Actions | Add `heroMode` (`static`/`slideshow`/`video`), `heroAmbientEffect` (`none`/`rain`/`glow_blur`), `heroVideoUrl`, `heroShowLogoBadge` toggle, and Tab 02 Flagged Orders queue with all 5 exact operator actions wired to `review_required`/`review_action` | DONE |
| **T18** | P1 | AppX v2.1 CMS Sub-Nav, Box 03 & Delete Controls | Add `All (01–07)` sticky sub-nav (`top-[72px]`), Box 03 (`3A`/`3B`/`3C`) About editor with uploads, and direct Tab 05 Step 2 & Step 3 Subcategory delete buttons | DONE |
| **T19** | P0 | Workers AI Binding & 3-Slot Failover Chain | Add native `"ai": { "binding": "AI" }` to `wrangler.jsonc`, expose `workersAiBinding` on `GET /api/health`, upgrade `workers/aiProvider.ts` to 3-slot `Primary → Failover 1 → Failover 2` chain (`workers_ai` free Edge Neurons + `<1ms` vision skip + Gemini cascade + `buildFastestPresetConfig`), upgrade `/api/admin/ai-config` for per-slot save/clear/test & chain test, and build 3-slot `AdminAiProviderCard` UI with Fastest Preset | DONE |
| **T20** | P0 | Agent A Chat Memory, 12 Commands & Fuzzy/Bangla Resolver | Upgrade `workers/agentA.ts` with 3-slot failover, persisted chat memory (`messages[]`, `lastAffectedProductId`), `resolveFuzzyProductTarget` (exact ID → title/slug → substring → token overlap → pronoun fallback + Bengali digits), 12 executable commands (`update_order_status` routed through `update_order_status_atomic` RPC with fallback), `HIGH_RISK_AGENT_TOOLS`, and `latencyMs`/`slotLabel`/`failoverUsed` metadata | DONE |
| **T21** | P1 | Agent B 3-Zone Grounding & Failover | Add `subDhakaDeliveryFee` to Agent B 3-zone Delivery Rules prompt and route `workers/agentB.ts` through `executeWithAiFailover` with plain-text fallback and slot/latency telemetry | DONE |
| **T22** | P1 | AdminAgentSection Memory UI, `order_management` & 1024px Vision | Add 6th RBAC toggle (`order_management`), `localStorage` Agent A chat memory (last 10 turns + active product chip + New Chat/Reset Memory + typing indicator + auto-scroll + slot/latency badges), `workersAiBinding` badge, and client-side `≤ 1024px` JPEG (`0.82`) vision compression | DONE |

---

## External / Optional Notes (Not Auto-Run)
- **Live Merchant Gateway Credentials:** Direct bKash/Nagad/Rocket live merchant API execution requires merchant credentials configured as Cloudflare Worker Runtime Secrets (adapters and health checks are already present).
- **Footwear Sizing Strip (`EU 36–45` US/UK/CM):** DP Fashion is an unstitched 3-piece apparel brand, so apparel color/size filtering is primary. The reusable sizing guide stays documented as optional for future footwear catalogs.
- **`esbuild` Peer Version:** `package.json` currently uses `esbuild ^0.25.0` with `vite ^8.3.0`; builds and tests pass cleanly in this workspace.
