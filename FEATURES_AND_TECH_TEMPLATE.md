# Features & Tech Template — Brandless Commerce Blueprint (AppX v2.3)

Last Updated: 2026-12-27
Purpose: Brand-neutral capability and stack reference for cloning or client deployments.

## 1. Tech Stack
- **Frontend SPA:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons
- **Edge Backend:** Cloudflare Workers + Static Assets (`wrangler.jsonc`), `RATE_LIMITER` binding, native `AI` binding
- **Database / Auth / Storage:** Supabase PostgreSQL (20 canonical tables, 1 view, 18 SQL functions/RPCs, 4 core triggers, 22 idempotent migrations, 7-state order settlement/return lifecycle), GoTrue Email/Google Auth, Public Media Bucket (15 MB) + Private Payment Proofs Bucket (5 MB; auto-creation defaults to `public: false`)
- **Payments:** Manual MFS (COD / bKash / Nagad / Rocket) + SSLCommerz Bank/Card adapter
- **Alerts & Tracking:** Resend/Postmark/Webhook Email, SSLWireless/BulkSMSBD/Webhook SMS, Telegram & WhatsApp alerts, Meta Pixel + CAPI dedup, GA4, GTM/Stape, TikTok Pixel

## 2. Core Storefront Capabilities
- Brand-original storefront landing with static / crossfade slideshow (3–5s, ≤10 slides) / video hero, ambient effect (`none`/`rain`/`glow_blur`), offer badge (56–180px)
- Multi-facet catalog explorer with minimized Smart Filter, live search, 4 sort modes, variant/color/size selection, wishlist sync
- Redesigned fluid 3-column `/about` showcase (mobile focal-photo-first, keyboard lightbox, zero corner stamps, bottom FAB clearance)
- 3-zone delivery checkout (`dhaka`, `sub_dhaka`, `outside_dhaka`), 5 payment methods, private payment proof upload, Turnstile fail-closed, idempotency protection
- Instant bilingual locale switching (`bn`/`en`) with `letter-spacing: 0` Bengali conjunct shaping rule
- Commercial invoice parity: browser print and server `%PDF-1.4` download
- Order tracker (`/track`), customer portal (`/account`), campaign funnels (`/promo/:slug`), wholesale intake (`/wholesale`), CMS info pages

## 3. Admin CMS Control Center (13 RBAC-Gated Tabs)
1. **Orders & Inbox** — Live 4-card pipeline, status/payment transitions, proof viewer, PDF invoice, CSV export, tickets, email/SMS logs
2. **Review & Action** — Isolated red-flagged orders, yellow/red warnings, 5 exact operator actions, low-stock restock, open tickets
3. **Analytics & Reports** — Revenue/orders/visitors KPIs, date presets, daily chart, top products, CSV/print reports
4. **Site, Logo & CMS** — Sticky `All (01–07)` sub-nav, Box 03 (`3A–3C`) About editor, Hero modes, Canvas WebP compression, magic-byte Font Importer, version history
5. **Categories & Products** — 3-step click-to-narrow flow, direct subcategory delete + in-app seasonal cascade delete modal, atomic product+stock save
6. **Promo Codes & Funnels** — Promo code CRUD + `/promo/:slug` landing builder
7. **Payment Config** *(Super Admin)* — 5 method toggles, merchant numbers, gateway probe, transaction ledger
8. **Tracking, GA4 & CAPI** *(Super Admin)* — Meta Pixel/CAPI dedup, GTM/Stape, TikTok, GA4, Search Console
9. **SEO & Search Console** *(Super Admin)* — Live metadata audit, dynamic `/sitemap.xml` & `/robots.txt`
10. **Admin Roles & RBAC** *(Super Admin)* — Email-based provisioning synced with `public.admins` + last-super-admin trigger lock
11. **AI & Agents** *(Super Admin)* — Dual-pipeline 3-slot Failover Bars (Customer Service vs Store Manager), circuit breakers, wall-clock budgets, Agent A 12-command memory console, Agent B governance, vision drafter, SEO studio
12. **Clients & Purchase History** — Searchable profiles, expandable orders, automatic yellow warning (`>=2` returns/failed), red/green risk flags
13. **System Logs & Traffic** *(Super Admin)* — Filterable audit/traffic/comms/security logs, notification test dispatcher, SMS logs

## 4. Dual-Pipeline AI Architecture (v2.3)
- **Customer Service (`/api/agent-b`)**: Strict text & numbers only (`<= 600` chars, HTTP 400 on media/audio/file, `12 req/min` IP limit), top-6 query-matched compact catalog, `90s` normalized reply Edge cache, expanded Tier 1 zero-token replies (greetings, 3-zone delivery, returns, live payments, active promos, contact/showroom), Workers AI primary + Gemini/custom failover, `12s` wall-clock budget, independent per-slot cooldowns (`5m` 429 / `60s` transient), bounded chat history
- **Store Manager (`/api/agent-a`)**: Vision & large models only (`workers_ai` strictly excluded), `768px` WebP (`0.76`) vision compression with JPEG fallback, deterministic zero-LLM fast paths (analytics, single-zone delivery, order status), 5-min `idempotencyKey` mutation deduplication, `22s` wall-clock budget, independent per-slot cooldowns, 12 executable commands, high-risk approval gate, persisted chat memory, fuzzy/Bengla target resolver, voice dictation, and lightweight `15 fps / 450 kbps` `.webm` Canvas promo reel builder
