# AppX Commerce Platform — Complete Feature Manual, Structural Blueprint & AI Replication Contract

- **Version:** 2.1 Codebase-Verified Complete Parity Standard (audited directly against all 20 SQL migrations, Worker APIs, Storefront, and 13-Tab Admin CMS)
- **Canonical Template Name:** `AppX` (`appx`)
- **Primary Goals:**
  1. **Design-Agnostic Structural & Functional Contract:** An exact, zero-guesswork specification for building reliable client e-commerce platforms. When supplied to **any AI** alongside a target **Brand Name**, **Logo/Palette Inputs**, **Design Direction**, and **Product Catalog**, the AI **MUST** keep **its own design philosophy and visual identity** while implementing 100% of this database schema, SQL RPCs/triggers/views, API contract, RBAC matrix, spacing/fluid-grid safeguards, Admin CMS sub-features, and production hardening fixes.
  2. **Production Operations & Hardening Manual:** Exact table/column/type/constraint specs, full 13-tab Admin CMS reference, UI spacing & responsive layout guidelines, and battle-tested bug-fix catalog.

> **Strict Brand-Neutrality Guarantee:** Only the neutral placeholder **`AppX` / `appx`** is used throughout this manual. No commercial store names, proprietary logos, private domains, personal emails, project refs, or production secrets exist in this file.

> **MANDATORY INSTRUCTION FOR ALL AI BUILDERS — DESIGN AUTONOMY + STRUCTURAL PARITY:**
> **Keep your own design philosophy, visual aesthetic, brand personality, typography pairing, motion style, and color palette tailored to the client's brand.** Do **NOT** blindly clone another brand's visual look or theme colors.
> **However, you MUST faithfully implement ALL structural, functional, backend, database, exact table/column names, SQL functions/triggers/views, security, RBAC, Admin CMS sub-features, checkout, risk-review, AI-proxy, responsive fluid-grid, spacing safety, and localization shaping properties specified in this document.**

### v2.0 → v2.1 Audit Changelog (Exact Gaps Corrected)
- **SQL Object Accuracy Fixed:** Removed 2 non-existent phantom functions (`check_appx_foundation_health`, `touch_updated_at`). Added missing view **`public.v_admin_directory`**. Separated exact counts: **20 tables · 1 view · 15 SQL functions · 4 DB triggers · 2 storage buckets · 20 migrations**.
- **Exact Table Column/Type Corrections:** Fixed wrong PKs/types/columns in v2.0 (`wishlists.customer_uid` + `text[]`, `product_stock.id text PK`, `customers.uid PK`, `email_logs.id text PK`, `sms_logs.id text PK` + `recipient_phone`, `media_assets.id text PK` + `folder` + `alt_text`, `site_analytics_events.id text PK` + `product_id`/`order_number`, `payment_transactions.id text PK` + `gateway_response_json` + refund fields + 9-state enum, `system_logs.id bigserial PK` + `direction` + 5 categories, `order_tracking` exact 13 columns without phantom `items`, `admins` & `client_access_control` adding `'manager'` + `display_name`, `customer_risk_flags` adding `'none'`, and `orders` full 30-column spec + 7-value `payment_verification_status` enum).
- **Missing Turn 9/10 Features Added:** Full redesigned **`/about` page blueprint** + 14 optional CMS fields + Admin Box 03 (`3A`–`3C`); **clean card rule** (no `01.`–`04.`/corner stamps/thumbnail numbers); **Bengali/Indic shaping rule** (`letter-spacing: 0`); **fluid `clamp()`/`minmax()` grid & mobile floating-button clearance (`pb-28 sm:pb-16`)**; **exact Spacing, Container & Layout Token Guide**; **obvious Subcategory/Product Delete buttons** (`AdminCatalogBoxFlow`); **AI `"The operation was aborted"` timeout/fallback/retry fixes** (`25s`/`45s`/`50s`); **browser `"Save password?"` popup fix** (`type="text"` + `WebkitTextSecurity: 'disc'`); **`save_product_atomic` `42804` + deduplicated array guard**; **exact sub-features for every Admin tab**; and a **route-allowlist warning for `POST /api/admin/promo-pages`**.

---

## Table of Contents

1. System Architecture & Technology Stack
2. Mandatory Architectural, Security & Design-Autonomy Directives (16 Strict Rules)
3. Structural Wireframes & Spacing / Responsive / Typography Guidelines
4. Storefront Features, Redesigned `/about` Page & Customer Workflows
5. Admin CMS Control Center — Complete 13-Tab Sub-Feature Manual
6. Order Fulfillment, Risk Review, Payment Verification & Daily Summary State Machine
7. Complete Database Schema (20 Tables, 1 View, 15 SQL Functions, 4 Triggers, 2 Buckets & 20 Migrations)
8. Edge Worker API Contract & Security Matrix
9. Production Hardening & Known Pitfalls Playbook
10. Solution Completeness Checklist
11. AI Execution Protocol — Generating a New Brand App from AppX

---

## 1. System Architecture & Technology Stack

### 1.1 Mandatory Runtime Layers

| Layer | Technology | Core Responsibilities |
| :--- | :--- | :--- |
| **Client SPA** | React 19 + TypeScript + Vite 8 + Tailwind CSS v4 | Brand-original Storefront UI, multi-facet catalog, minimized Smart Filter, redesigned fluid `/about` showcase, 3-zone/5-method checkout, customer portal, 13-tab Admin CMS |
| **Edge BFF & SSR Layer** | Edge Worker + Static Asset Hosting (`wrangler.toml` / `wrangler.jsonc`) | Security perimeter, rate limiting, Turnstile fail-closed verification, server order & promo math, `%PDF-1.4` commercial invoice generation, SSR SEO & HTTP 404 injection, AI proxies, Meta CAPI, client error telemetry |
| **Database, Auth & Storage** | PostgreSQL + JWT Auth + Object Storage + Realtime | **20 tables** with strict RLS, **1 view** (`v_admin_directory`), **15 SQL functions**, **4 DB triggers**, **20 idempotent migrations**, public media bucket (`appx-media`, 15 MB), private payment-proof bucket (`appx-payment-proofs`, 5 MB) |
| **AI Runtime** | Pluggable Server-Side LLM Proxy (`/api/agent-a`, `/api/agent-b`, `/api/admin/ai-config`) | Public 24/7 storefront concierge + natural-language Admin CMS console supporting **Google Gemini**, **OpenAI-Compatible APIs** (OpenAI, OpenRouter, Groq, DeepSeek, Together, etc.), or **Custom HTTPS JSON Endpoints** |
| **Payments & Alerts** | Manual MFS (`COD`, `bKash`, `Nagad`, `Rocket`) + Direct/Hosted Gateways + Multi-Channel Alerts | Multi-method checkout, private receipt evidence, refunds/verification, automated Email (Resend/Postmark/Webhook), SMS (SSLWireless/BulkSMSBD/Webhook), and instant Admin Order Alerts (Telegram Bot + WhatsApp) |

### 1.2 End-to-End System Architecture Figure

```text
+-----------------------------------------------------------------------------+
|                              CLIENT BROWSER                                 |
|  React 19 SPA (Original Brand Design / Customer Portal / 13-Tab Admin CMS)  |
|  Public Build Env ONLY:                                                     |
|    VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_TURNSTILE_SITE_KEY,      |
|    VITE_META_PIXEL_ID, VITE_GTM_CONTAINER_ID, VITE_ENVIRONMENT              |
|  * ZERO server secrets or service keys in browser code *                    |
+--------------------+----------------------------------+---------------------+
                     | HTTPS (JSON / Multipart / HTML)  | Bearer Auth JWT
                     v                                  v
+-----------------------------------------------------------------------------+
|                       EDGE WORKER RUNTIME (workers/)                        |
|                                                                             |
|  [A] Asset & Edge SSR SEO Layer                                             |
|      - Serves bundled SPA assets (dist/)                                    |
|      - Injects route <title>, <meta>, OpenGraph, JSON-LD, real HTTP 404     |
|      - Generates dynamic /robots.txt, /sitemap.xml, /api/sitemap.xml        |
|      - Sets Permissions-Policy: camera=(), microphone=(self), geolocation=()|
|                                                                             |
|  [B] Security Perimeter & Env Resolution                                    |
|      - Distributed Rate Limiter, CORS origin enforcement, Turnstile         |
|      - JWT verification + DB lookup against public.admins &                 |
|        public.client_access_control (super_admin / admin / manager)         |
|      - Dynamic DB config resolver (forwards admin Bearer token for RLS)     |
|                                                                             |
|  [C] Business & Integration Orchestration                                   |
|      - /api/orders/place -> server pricing -> place_order_atomic() RPC      |
|      - /api/orders/invoice -> %PDF-1.4 Commercial Invoice                   |
|      - /api/admin/* -> CMS, catalog RPC + 42804 fallback, cascade delete,   |
|        magic-byte media/font upload, payment verify/refund, logs, reports   |
|      - /api/agent-a & /api/agent-b -> Pluggable server LLM proxy            |
|        (45s-50s timeouts, JSON fallback retry, compact catalog context)     |
|      - /api/payments/* -> SSLCommerz, bKash, Nagad, Rocket callbacks        |
|      - /api/tracking/meta-capi -> Server Conversions API (event_id dedup)   |
|      - /api/telemetry/client-error -> Structured ErrorBoundary telemetry    |
+--------------------+----------------------------------+---------------------+
                     | Service Role Key (or RLS JWT)    | Server HTTPS
                     v                                  v
+----------------------------------------+   +--------------------------------+
|      POSTGRES + AUTH + STORAGE         |   |     EXTERNAL INTEGRATIONS      |
|                                        |   |                                |
|  - 20 Core Tables with Strict RLS      |   | - Payment Gateways (Hosted/MFS)|
|  - 1 View (v_admin_directory)          |   | - Email (Resend/Postmark/Hook) |
|  - 15 SQL Functions + 4 DB Triggers    |   | - SMS (SSLWireless/BulkSMSBD)  |
|  - Public Media (appx-media, 15 MB)    |   | - Telegram & WhatsApp Alerts   |
|  - Private Proofs (appx-payment-proofs)|   | - Meta Conversions API (CAPI)  |
|  - Auth (Email/Password + Google OAuth)|   | - Turnstile Bot Verification   |
|  - Realtime Stock Deltas               |   | - Pluggable Server LLM API     |
+----------------------------------------+   +--------------------------------+
```

### 1.3 Role & Trust Boundary Matrix

```text
[Anonymous Visitor]
   `--> Public READ (categories, active products, product_stock, published promo_pages,
        site_settings['public'] ONLY)
   `--> Public WRITE (Turnstile + Rate Limit): Orders, Support Tickets,
        Wholesale Inquiries, Order Tracking, Client Error Telemetry, Analytics Track

[Authenticated Customer] (Valid JWT -> auth.uid())
   `--> Read/Write OWN `customers`, `wishlists`, and READ OWN `orders` rows ONLY

[Admin / Manager] (Valid JWT + public.admins row where role in ('admin', 'manager'))
   `--> Note: Database supports 'super_admin' | 'admin' | 'manager'. Edge Worker verifies JWT + DB row.
   `--> Standard Admin Tabs (7): Orders & Inbox, Review & Action, Analytics,
        Site/Logo CMS, Categories & Products, Promo Codes & Funnels, Clients History

[Super Admin] (Valid JWT + public.admins row where role = 'super_admin')
   `--> Edge Worker verifies JWT + DB role
   `--> ALL 13 Tabs (adds Payment Config, Tracking/GA4/CAPI, SEO & Search Console,
        Admin Roles & RBAC, AI & Agents, System Logs & Traffic)
```

---

## 2. Mandatory Architectural, Security & Design-Autonomy Directives (16 Strict Rules)

1. **Preserve Your Own Design Philosophy (Visual Autonomy):** Invent an original, brand-appropriate visual identity (palette, typography pairing, motion feel, hero composition, card aesthetic) tailored to the client. Treat wireframes and spacing tokens in Section 3 as **structural & ergonomic blueprints**, not a mandate to clone another client's look.
2. **Zero Server Secrets in Client Code:** Never expose `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `TURNSTILE_SECRET_KEY`, `GEMINI_API_KEY`, `AI_API_KEY`, payment gateway secrets, email/SMS API keys, Telegram/WhatsApp tokens, or CAPI access tokens in `VITE_*` build vars or client code.
3. **Server-Authoritative Checkout Math:** Item prices, variant price deltas, promo discounts/caps, **3-zone delivery fees** (`dhaka`, `sub_dhaka`, `outside_dhaka` — rename labels for target region while preserving 3-zone DB structure), free-shipping thresholds, and stock deductions execute exclusively inside `place_order_atomic`. Ignore all client-sent totals.
4. **Database-Backed RBAC Only:** Never authorize admins via `localStorage`, hardcoded client emails, or JWT claims alone. Verify JWT + live row in `public.admins` (synced from `public.client_access_control`).
5. **Technology-Neutral UI Copy:** Never mention database vendor names, raw table names, migration filenames, or SQL snippets inside the Storefront or Admin CMS UI.
6. **Public Endpoint Protection (Fail-Closed):** Enforce Turnstile verification (fail-closed in production) and rate limiting on order placement, ticket/wholesale submission, promo validation, and tracking. Ignore forged `customerUid` in unauthenticated payloads.
7. **Private Payment Evidence Storage:** Customer payment screenshots upload strictly to private bucket `appx-payment-proofs` (`public = false`, max 5 MB) and open only via short-lived authenticated signed URLs.
8. **Unified Semantic Design Tokens & Theme Support:** Use CSS custom properties (`--appx-paper`, `--appx-paper-elevated`, `--appx-paper-muted`, `--appx-ink`, `--appx-ink-soft`, `--appx-accent`, `--appx-accent-deep`, `--appx-accent-dark`, `--appx-on-dark`, `--appx-accent-ink`) so primary buttons, borders, and contrast hold across switchable palettes and layouts.
9. **Instant Bilingual / Multi-Locale Switching:** Carry paired locale fields (`*Bn` / `*En` or target locales) across CMS, categories, products, FAQs, policies, and promo pages; switch instantly without reload.
10. **Invoice Print & Server PDF Parity:** Browser print layout and server `%PDF-1.4` download (`/api/orders/invoice`, `/api/admin/orders/:num/invoice`) must match line-for-line in itemized details, SKU/color/size, subtotal, promo discount, delivery fee, grand total, payment verification status, and brand contact footer.
11. **Magic-Byte Media & Font Validation:** Validate binary signatures for images (`PNG`, `JPEG`, `WebP`, `AVIF`, `GIF`), videos (`MP4`, `WebM` ≤ 15 MB), and fonts (`.woff2`, `.woff`, `.ttf`, `.otf` ≤ 2 MB) on client and server. Block `SVG`, HTML, and scripts to prevent stored XSS.
12. **No Silent Mock Fallback in Production:** When `ENVIRONMENT=production` and `ENABLE_MOCK_FALLBACK=false`, show an honest availability notice rather than fabricated data.
13. **Idempotent SQL Migrations & Explicit Grants:** Keep all schema changes in `supabase/migrations/` with RLS enabled, `SECURITY DEFINER` + pinned `search_path`, and explicit `REVOKE`/`GRANT` statements.
14. **Crash-Proof Error Rendering & Hook Discipline:** Parse all errors through a recursive `toReadableErrorMessage(input, fallback)` helper (prevents React `#31`), and run all React hooks unconditionally before every early `return` (prevents React `#310`).
15. **Pluggable, SSRF-Safe AI Providers:** Support `gemini`, `openai_compatible`, and `custom_http` server-side. Block `localhost`, `.local`, `.internal`, embedded credentials, and private/link-local IP ranges (`127.*`, `10.*`, `169.254.*`, `172.16–31.*`, `192.168.*`, `fc*`, `fd*`, `fe80:*`). Mask API keys without browser password-manager popups (`type="text"` + CSS `WebkitTextSecurity: 'disc'`).
16. **Mobile-First Symmetry, Fluid Grids & Clean Permissions:** Maintain clean symmetry across breakpoints using fluid `clamp()`/`minmax()` sizing, reserve bottom clearance above floating launchers (`pb-28 sm:pb-16`), and send `Permissions-Policy: camera=(), microphone=(self), geolocation=()` from both Worker and `_headers`.

---

## 3. Structural Wireframes & Spacing / Responsive / Typography Guidelines

*(Apply your own brand aesthetic — keep these structural ergonomics, spacing ratios, and readability safeguards.)*

### 3.1 Spacing, Container, Responsive Grid & Card Discipline (Verified Reference Defaults)

| Surface / Rule | Reference Value / Pattern | Why It Matters |
| :--- | :--- | :--- |
| **Storefront Containers** | Main sections: `max-w-7xl` / `max-w-6xl`; Policy/FAQ/Info pages: `max-w-4xl`; Editorial `/about` showcase: `max-w-[1440px]`; centered `mx-auto px-4 sm:px-6` | Prevents cramped mobile edges and runaway line widths on ultrawide monitors |
| **Admin CMS Workspace** | Shell: `max-w-[1680px] mx-auto px-4 sm:px-6 py-6 space-y-6`; Desktop split: `lg:grid-cols-[224px_1fr]`; Sticky CMS Box nav: `sticky top-[72px] z-20` | Eliminates dead side gutters on wide desktop screens while keeping the sidebar compact |
| **Fluid 3-Column Editorial Grid (`/about`)** | `grid-cols-1 md:grid-cols-2 lg:grid-cols-[minmax(240px,1fr)_minmax(0,2.15fr)_minmax(240px,1fr)]`; `gap-[clamp(1.25rem,2.4vw,2rem)]`; `space-y-[clamp(2.5rem,5vw,4.5rem)]`; Card padding: `p-[clamp(1.5rem,2.4vw,2.15rem)]`; Center photo height: `aspect-[4/5] sm:aspect-[4/3] lg:aspect-auto lg:min-h-[460px]` (Row 1), `aspect-[16/10] lg:aspect-auto lg:min-h-[380px]` (Row 2) | Smoothly resizes across mobile, tablet, laptop, and ultrawide viewports with zero awkward jumps |
| **Mobile Floating-Button Clearance** | Page bottom padding `pb-28 sm:pb-16` whenever `fixed bottom-5` launchers (e.g., concierge/wholesale FABs) exist | Prevents floating buttons from overlapping footer links, contact CTAs, or form buttons on phones |
| **Fluid Typography Scale** | Body: `15px` mobile / `16px` desktop (`line-height: 1.75`); Headings: `main h1` `32px/44px`, `h2` `26px/30px`, `h3` `20px/22px` (`text-wrap: balance`); Hero editorial display: `clamp(2.25rem,4.6vw,3.85rem)`; Prose cap: `max-w-[62ch]`; Prices/KPIs/SKUs: `font-variant-numeric: tabular-nums` | Crisp visual hierarchy and clean vertical column alignment across numeric tables and price cards |
| **Border Radii & Controls** | `--radius-card: 0.75rem` (`rounded-xl` / `rounded-2xl` on focal stages), `--radius-control: 0.5rem` (`rounded-lg`); Minimum touch target: `min-h-[42px]`–`min-h-[44px]` (`w-9 h-9` / `w-10 h-10` circular lightbox controls) | Comfortable tap targets and unified geometry |
| **Clean Card & Anti-Clutter Rule** | **STRICTLY NO `01.`–`04.` numeric corner prefixes, corner micro-labels, or thumbnail index stamps on public storytelling/editorial cards.** Keep cards serene, scannable, and free of wireframe markings. | Numbered corner badges look unfinished/unprofessional to retail customers |
| **Indic / Bengali Script Shaping Rule** | Force `letter-spacing: 0` (`tracking-normal`) on `html[lang="bn"]` headings, body, dividers, buttons, tabs, and labels. Reserve wide tracking (`0.12em`–`0.18em`) **only** for Latin brand wordmarks or uppercase English labels. | Positive letter-spacing tears apart Bengali conjunct glyphs (`যুক্তাক্ষর`) |
| **Semantic Color & Theme Slots** | Reference token set: `--appx-paper`, `--appx-paper-elevated`, `--appx-paper-muted`, `--appx-ink`, `--appx-ink-soft`, `--appx-accent`, `--appx-accent-deep`, `--appx-accent-dark`, `--appx-on-dark`, `--appx-accent-ink`. Reference includes **6 palette slots** (`nocturnal`, `ivory`, `emerald`, `porcelain-teal`, `midnight-plum`, `sage-terracotta`) & **4 isolated layout slots** (`v1-classic`, `v2-editorial`, `v3-minimal`, `v4-atmospheric`) — *replace palette aesthetics freely for your client brand*. | Guarantees contrast when switching layouts or themes |
| **Motion & Print Safety** | Honor `@media (prefers-reduced-motion: reduce)`. Print styles hide `.no-print`, reset modal backdrops/scroll caps, set `@page { margin: 8mm; }`, and apply `print-color-adjust: exact`. | Accessible UX and reliable paper/PDF invoices |

### 3.2 Storefront Functional Wireframe

```text
+-----------------------------------------------------------------------------+
| [Top Announcement Strip — Bilingual rotating shipping / campaign banner]    |
+-----------------------------------------------------------------------------+
| [Brand Logo]   Nav: Home  Shop  Collections  Wholesale  Track  [About]      |
|                Utils: [Search] [Lang] [Theme*] [Wishlist] [Account] [Bag]   |
+-----------------------------------------------------------------------------+
| HERO SHOWCASE (Static / Slideshow <= 10 images ~3s, pause hover / Video)    |
| - Prominent brand mark / wordmark; optional ambient effect (none/rain/glow) |
| - Headline, strapline, primary/secondary CTAs                               |
| - Optional CMS Offer Badge inside image margin (56-180px slider + BG-rm)    |
+-----------------------------------------------------------------------------+
| TRUST & SERVICE GUARANTEES BAR                                              |
+-----------------------------------------------------------------------------+
| FEATURED CATEGORIES GRID (icon-matched) -> Opens /shop pre-filtered         |
+-----------------------------------------------------------------------------+
| SPECIAL OFFERS (items where compareAtPrice > price, auto-calc -XX% badge)   |
+-----------------------------------------------------------------------------+
| FEATURED PRODUCTS GRID -> Swatch sync, stock badge, quick view, add to bag  |
+-----------------------------------------------------------------------------+
| BRAND STORY / EDITORIAL HIGHLIGHTS                                          |
+-----------------------------------------------------------------------------+
| FOOTER: Tagline, Quick Nav, Policies, Socials, Admin Link, Tracking Consent |
+-----------------------------------------------------------------------------+
                                                      [Floating Concierge AI]
```

### 3.3 Redesigned `/about` Page Structural Wireframe (Client Sketch Standard)

```text
             [Brand · Flagship]   (tracking-normal for Bengali!)
                          Our Story / আমাদের গল্প
                   [Centered editorial intro, max-w-[62ch]]
-------------------------------------------------------------------------------
ROW 1 — fluid lg:grid-cols-[minmax(240px,1fr)_minmax(0,2.15fr)_minmax(240px,1fr)]
+--------------------+  +------------------------------+  +--------------------+
|   Our Vision       |  |   Group Photo Collection     |  |  Passion & Mission |
|   (clean card,     |  |   (focal interactive stage,  |  |   (clean card,     |
|    zero corner     |  |    prev/next arrows,         |  |    signature lines |
|    numbers/labels) |  |    fullscreen lightbox,      |  |    + Explore CTA)  |
|                    |  |    clean thumbnail strip     |  |                    |
|   Guiding Promise  |  |    without numeric stamps)   |  |                    |
+--------------------+  +------------------------------+  +--------------------+

---------------------  Our Flagship Space / আমাদের ফ্ল্যাগশিপ শোরুম  ---------------------

ROW 2 — fluid lg:grid-cols-[minmax(240px,1fr)_minmax(0,2.15fr)_minmax(240px,1fr)]
+--------------------+  +------------------------------+  +--------------------+
|  The Showroom      |  |     Flagship Showroom        |  |   Visit & Connect  |
|  Experience        |  |     (highlighted landscape   |  |   (Address, Phone, |
|                    |  |      photo + click-to-zoom   |  |    Email synced    |
|  Delivery /        |  |      fullscreen lightbox)    |  |    from Box 04 +   |
|  Exchange facts    |  |                              |  |    Contact/WA/Msg) |
+--------------------+  +------------------------------+  +--------------------+
```
*(Mobile ordering: `order-1` puts the focal Group Photo / Showroom Photo first above its paired text cards `order-2` / `order-3`; tablet `md:col-span-2` spans the focal photo cleanly across both text cards; keyboard lightbox supports `Esc`, `ArrowLeft`, `ArrowRight`.)*

### 3.4 Checkout 3-Zone Delivery & 5-Method Payment Selector Wireframe

```text
01 · SHIPPING ZONE (Server-Authoritative Fees)
  [ Zone 1: dhaka ]    [ Zone 2: sub_dhaka ]    [ Zone 3: outside_dhaka ]
  + Automatic Free-Shipping Threshold progress bar

02 · PAYMENT METHOD (5 Equal Side-by-Side Columns — Balanced Mobile & Desktop)
+----------+  +----------+  +----------+  +----------+  +----------+
| [COD SVG]|  |[MFS1 SVG]|  |[MFS2 SVG]|  |[MFS3 SVG]|  |[CARD SVG]|
|   COD    |  |  bKash   |  |  Nagad   |  |  Rocket  |  |Bank/Card |
+----------+  +----------+  +----------+  +----------+  +----------+
  - Enabled tile: elevated active state; Disabled (CMS OFF): aligned grayscale
  - Manual MFS drawer: Merchant Number [Copy], Instructions, TrxID input,
    Payment Receipt Screenshot upload (-> private 'appx-payment-proofs' bucket)
```

### 3.5 Commercial Invoice Contract (Browser Print & `%PDF-1.4`)

Both browser print and `/api/orders/invoice` / `/api/admin/orders/:num/invoice` `%PDF-1.4` downloads MUST include:
- Brand emblem, brand name, `OFFICIAL COMMERCIAL INVOICE`, `INVOICE #`, `ORDER #`, `DATE`
- **Bill & Ship To:** Name, Phone, Email, Street Address, City, Shipping Zone
- **Payment & Fulfillment:** Order Status, Payment Method, Verification Status, TrxID/Reference
- **Itemized Table:** Item & Variation (color/size), SKU, Qty, Unit Price, Line Total
- **Financial Summary:** Subtotal, Promo Discount, Delivery Charge, **Grand Total**
- **Footer:** Thank-you message, support phone, support email, website

### 3.6 Admin CMS 13-Tab Shell & Lower-Left Daily Summary Wireframe

```text
+-----------------------------------------------------------------------------+
| APPX · DIGITAL COMMERCE CMS                                                 |
| Admin Control Center (Operator) [Role Badge]        [Live Preview] [Logout] |
+----------------------+------------------------------------------------------+
| SIDEBAR (224px lg)   |  FULL-WIDTH WORKSPACE (max-w-[1680px])               |
|                      |                                                      |
| [01] Orders & Inbox  |  Live 4-Card Order Pipeline (clickable filters):     |
| [02] Review & Action |  [Orders] [Confirmed] [Shipped] [Delivered]          |
|      (glows > 0)     |  (Pending > 0 triggers subtle attention motion)      |
| [03] Analytics       |                                                      |
| [04] Site & Logo CMS |  Active Tab Workspace                                |
|      (Boxes 01-07)   |  - Sticky sub-nav on CMS tab (top-[72px])            |
| [05] Cat & Products  |  - Responsive 1-col mobile -> multi-col desktop      |
|      (3-step boxes)  |  - In-app confirmation modals (zero window.alert)    |
| [06] Promo & Funnels |                                                      |
| [07] Payment Config* | *Super Admin Only                                    |
| [08] Tracking/CAPI*  | *Super Admin Only                                    |
| [09] SEO & Sitemap*  | *Super Admin Only                                    |
| [10] Admin Roles*    | *Super Admin Only                                    |
| [11] AI & Agents*    | *Super Admin Only                                    |
| [12] Clients Hist.   |                                                      |
| [13] System Logs*    | *Super Admin Only                                    |
|                      |                                                      |
| +------------------+ |                                                      |
| | DAILY SUMMARY    | | <- Lower-Left Box (subtle 4s nudge, live UTC day)    |
| | Orders:          | |    * Orders:           todayOrders                   |
| | Confirmed:       | |    * Total Confirmed:  confirmed + shipped + deliv   |
| | Deliv Pending:   | |    * Delivery Pending: confirmed (drops on ship)     |
| | Deliv Done:      | |    * Delivery Done:    shipped + delivered           |
| | Cancelled:       | |    * Cancelled:        todayCancelled                |
| | Total Sell:      | |    * Total Collection: todayRevenue (non-cancelled)  |
| +------------------+ |                                                      |
+----------------------+------------------------------------------------------+
```

---

## 4. Storefront Features, Redesigned `/about` Page & Customer Workflows

### 4.1 Complete Route Inventory

| Route | Component / View | Auth | Functional Scope |
| :--- | :--- | :---: | :--- |
| `/` | Home Landing | Public | Hero (`static` / `slideshow` ≤ 10 images ~3s / `video`, optional `rain`/`glow_blur` ambient effect, Hero Offer Badge inside margin), announcement marquee, featured categories, special offers (`compareAtPrice > price`), featured products, brand story |
| `/shop` | Catalog Explorer | Public | Live search, **minimized-by-default Smart Filter** (icon-aware Category dropdown unlocks only relevant attributes: apparel colors/tags, footwear single-row EU 36–45 sizing, cosmetics shades), price/stock filters, 4 sort modes |
| `/category/:slug` | Category View | Public | Auto-filtered catalog view + dynamic category SEO & JSON-LD |
| `/product/:slug` | Product Detail Modal | Public | Multi-image gallery synced to selected color swatch, variant/size/price-delta picker (footwear EU 36–45 + US/UK/CM toggle), stock badge, wishlist, direct buy, optional promo reel video |
| `/collections` | Collections Gallery | Public | Curated collection groupings with category icons |
| `/wholesale` | Bulk / B2B Inquiry | Public | Wholesale intake creating `support_tickets` (`source = 'wholesale_inquiry'`) |
| `/promo`, `/promo/:slug` | Campaign Funnels | Public | Focused single-offer campaign page with offer price, benefits list, video toggle, instant checkout |
| `/track` | Order Tracker | Public | Order # + Phone verification showing status timeline & payment verification status |
| `/wishlist` | Saved Wishlist | Public/Auth | Guest `localStorage` merged into `wishlists` (`product_ids text[]`) on sign-in |
| `/account` | Customer Portal | Auth | Email/Password + Google OAuth, saved address, order history, commercial PDF download |
| `/about` | **Redesigned Story & Showroom** | Public | Fluid sketch-aligned showcase (Section 3.3): centered header, Row 1 (`Vision` / `Group Photo Collection` + lightbox / `Passion & Mission`), Row 2 (`Experience` / `Flagship Showroom` + lightbox / `Visit & Connect`), `ResilientPhoto` fallback (`referrerPolicy="no-referrer"`, zero broken `<source>` WebP 404s), zero corner numbers, `pb-28 sm:pb-16` clearance |
| `/faq`, `/contact`, `/shipping`, `/returns`, `/privacy`, `/terms` | Information Pages | Public | CMS-editable bilingual pages (`max-w-4xl`) + contact ticket form |
| `/admin`, `/admin/login` | Admin CMS | Admin/Super | Centered brand-neutral `"Admin CMS"` login + RBAC-enforced 13-tab Control Center |

### 4.2 End-to-End Customer Workflow & Compare Price Semantics
1. **Discovery & Pricing:** Discounted products (`compareAtPriceBDT > priceBDT`) automatically render crossed-out regular price, `-XX%` badge, and appear in **Special Offers**. Leave `compareAtPriceBDT` blank or `<= priceBDT` for regular items.
2. **Bag & Checkout:** `CartDrawer` tracks `(productId, variantId, color, size, quantity)` + free-shipping progress → selects from **3 shipping zones** (`dhaka`, `sub_dhaka`, `outside_dhaka`) → validates promo (`/api/promo/validate`) → selects from **5 payment tiles** → optional TrxID + private receipt screenshot → Turnstile → `/api/orders/place`.
3. **Risk-Aware Routing & Multi-Channel Alerts:** Orders from **Red**-flagged buyers are accepted safely but **isolated into glowing Tab 02 (`Review & Action`)** (`review_required = true`, excluded from active `Pending`). Server triggers Email, SMS, Telegram, and WhatsApp alerts when configured.
4. **Post-Purchase:** Order number (`APPX-YYYY-NNNNN`), browser print & `%PDF-1.4` commercial invoice, `/track` lookup, and `/account` history.
5. **24/7 Storefront Concierge (`Agent B`):** Answers product, sizing, stock, 3-zone delivery, and tracking questions from compacted live catalog context + active payment config; escalates unresolved requests to `support_tickets`.

---

## 5. Admin CMS Control Center — Complete 13-Tab Sub-Feature Manual

### 5.1 Login & First-Time Initialization
- Centered brand-neutral **"Admin CMS"** login at `/admin` or `/admin/login` (Google Sign-In, Email/Password, Forgot Password).
- `GET /api/admin/verify` confirms active `public.admins` membership before mounting dashboard UI.
- When `public.admins` is empty, an authenticated user matching `INITIAL_SUPER_ADMIN_EMAIL` can claim the founding owner role via `POST /api/admin/bootstrap-super-admin`.

### 5.2 Complete 13-Tab Role Matrix & Exact Sub-Features

| # | Tab ID | Title | `admin` / `manager` | `super_admin` | Exact Sub-Features & Action Controls |
| :---: | :--- | :--- | :---: | :---: | :--- |
| **01** | `orders` | **Orders & Inbox** | Yes | Yes | 4-card live order pipeline (`Orders`, `Confirmed`, `Shipped`, `Delivered`) with clickable filters; status & payment verification transitions; signed-URL proof receipt preview; browser print & `%PDF-1.4` download; CSV export; support tickets (`agent_b`, `contact_form`, `wholesale_inquiry`); email & SMS delivery logs |
| **02** | `review` | **Review & Action** | Yes | Yes | Glowing tab badge isolating Red-flagged orders (`review_required = true`, excluded from active `Pending`); Yellow/Red warnings; unverified manual payments; low/out-of-stock variant alerts (threshold `≤ 5`) with quick restock; open tickets; exact 5 operator actions: **`Approve → Move to Pending`**, **`Call Customer First`**, **`Hold for Deposit`**, **`Mark Safe (Green) & Approve`**, **`Reject / Cancel Order`** |
| **03** | `analytics` | **Analytics & Reports** | Yes | Yes | KPI cards (`Gross Revenue`, `Units Sold`, orders, visitors, sessions); date presets (**`Today`**, **`Last 7 Days`**, **`This Month`**, **`Previous Month`**, **`Custom`**); daily revenue chart; status breakdown; top products table; **`Page CSV`**, **`Top Products CSV`**, **`Print Report`** |
| **04** | `cms` | **Site, Logo & CMS** | Yes | Yes | Sticky sub-nav (`All (01–07)` + **`01 · Global`**, **`02 · Home`**, **`03 · About`**, **`04 · Contact & Policies`**, **`05 · FAQ`**, **`06 · Layout`**, **`07 · Fonts`**):<br>• **Box 03 (`About`) subsections:** **`3A · Vision & Passion / Mission Boxes`**, **`3B · Group Photo Gallery & Showroom Highlight`**, **`3C · Showroom Left & Right Side Copy`**<br>• **Home Controls:** `static`/`slideshow` (≤ 10 slides, interval sec)/`video`, ambient effect (`none`/`rain`/`glow_blur`), **Hero Offer Badge** (`56–180px` size slider, solid-BG remover, link, colors)<br>• **Fonts (`AdminTypographyCard`):** per-role/locale font mapping + `.woff2`/`.woff`/`.ttf`/`.otf` upload with confirm/cancel preview<br>• **Live Draft Preview**, WebP compression savings toast, **Version History** snapshots |
| **05** | `catalog` | **Categories & Products** | Yes | Yes | **3-step progressive click-to-narrow box flow (`AdminCatalogBoxFlow`):** Step 1 `Main Category` → Step 2 `Subcategory` → Step 3 `Scoped Product Editor`; **direct trash delete button on Step 2 subcategory cards**; explicit **`Delete Subcategory` / `সাব মুছুন`** button in locked Step 2 bar; explicit **`Delete Subcategory & All N Products`** button in Step 3 (`?cascade=true` inside in-app confirmation modal; protects `is_core` & `promo_pages`-linked items); multi-color galleries; SKU/variant stock matrix via `save_product_atomic` (+ `42804` PostgREST fallback) |
| **06** | `promo` | **Promo Codes & Funnels** | Yes | Yes | Coupon CRUD (1–90% discount, min order, max cap, start/expiry dates, usage limit, used count) + `/promo/:slug` campaign landing page CRUD (offer price, benefits arrays, video caption, publish toggle) |
| **07** | `payments` | **Payment Config** | No | **Yes** | Toggle 5 methods (`COD`, `bKash`, `Nagad`, `Rocket`, `Card/Bank`); merchant numbers & bilingual instructions; gateway health probe; transaction ledger (`payment_transactions`), manual verify & refund execution |
| **08** | `tracking` | **Tracking, GA4 & CAPI** | No | **Yes** | Meta Pixel + CAPI server dedup (`event_id`), GTM, Stape sGTM, TikTok Pixel, GA4 Measurement ID, Google Site Verification token |
| **09** | `seo` | **SEO & Search Console** | No | **Yes** | Live audit (`AdminSeoSection`): **`Catalog SEO Score`**, **`Missing Meta Titles / Desc`**, **`Short Copy / Missing Tags`**, **`Active Indexable Categories`**, **`Technical SEO & Verification`**, **`Save Verification Token`**, `/sitemap.xml` & `/robots.txt` check |
| **10** | `admins` | **Admin Roles & RBAC** | No | **Yes** | Email-based provisioning (`AdminRolesSection`): **`Registered Auth Email`**, role selector (`super_admin`, `admin`, `manager`), in-app **`Confirm Admin Access Change`** modal, **`Refresh List`**; calls `manage_admin_account` / `manage_admin_account_by_email` + syncs `client_access_control` (trigger blocks removing last `super_admin`) |
| **11** | `ai` | **AI & Agents** | No | **Yes** | `AdminAgentSection`: glowing **`Agent A`** / **`Agent B`** switcher; voice dictation (Chrome/Edge `getUserMedia` + permission helper); **Server-Side AI Provider Config** (`gemini`, `openai_compatible`, `custom_http`, `authHeaderMode`, masked API key using `type="text"` + `WebkitTextSecurity: 'disc'` + `autoComplete="new-password"` + `data-bwignore="true"` + `data-lpignore="true"` + `data-1p-ignore="true"` + Eye toggle + Clear Key + live inline **`Test Connection`** passing unsaved `testConfig`); unified photo/topic product creator; browser Canvas `.webm` promo reel builder |
| **12** | `clients` | **Clients & Purchase History** | Yes | Yes | `AdminClientsSection`: searchable profiles, expandable **`Invoices & Purchased Products`**, `Returned/Failed Orders` counter, **automatic `Yellow Warning` (`>= 2` returns/failed)**, manual **`Red Flagged` (`Red → Review`)** and **`Green Trusted`** checkboxes |
| **13** | `logs` | **System Logs & Traffic** | No | **Yes** | `AdminSystemLogsSection`: filterable by level (**`Info`**, **`Warn`**, **`Error`**) and category (`traffic`, `orders`, `comms`, `security`, `system`), direction (`in`/`out`/`internal`), HTTP status, actor/IP, meta JSON, notification test dispatcher |

### 5.3 Media Compression, Video & Font Upload Standard
- **Image Uploads:** Zero-dependency Canvas → WebP compression (`0.84–0.90` quality); max dimensions: `hero` 1800px, `site` 1600px, `product`/`promo` 1400px, `category` 1000px, `logo` 512px; strips EXIF, never inflates smaller files, displays exact byte savings toast.
- **Video Uploads:** ≤ 15 MB (`15728640` bytes), preserves original quality; advisory above 8 MB.
- **Custom Fonts:** `.woff2`, `.woff`, `.ttf`, `.otf` (≤ 2 MB) in `'fonts'` folder with magic-byte checks + mandatory Confirm/Cancel preview before saving.
- **Bucket Auto-Heal:** Retries upload after attempting idempotent bucket creation on HTTP 404 / `"Bucket not found"`.

---

## 6. Order Fulfillment, Risk Review, Payment Verification & Daily Summary State Machine

```text
                       [Order Placed]
                             |
         +-------------------+-------------------+
         | Normal / Green / Yellow               | Customer Flagged RED
         v                                       v
     [pending]                        [review_required = true]
         |                            (Isolated in Tab 02: Review & Action;
         |                             EXCLUDED from Active Pending count)
         |                              5 Actions: Approve -> Pending |
         |                              Call First | Hold Deposit |
         |                              Mark Safe (Green) & Approve | Reject
         |<--------- Approve --------------------+
         |
         +-----------------------+-----------------------+
         | Confirm                                       | Cancel
         v                                               v
  +-------------+                                 +-------------+
  |  confirmed  |                                 |  cancelled  |
  +------+------+                                 +-------------+
         | (Total Confirmed +1,                   (Cancelled +1; excluded
         |  Delivery Pending +1)                   from Revenue; triggers
         |                                         atomic stock restore!)
         | Ship / Out for Delivery
         v
  +-------------+
  |   shipped   |  (Delivery Pending -1, Delivery Done +1)
  +------+------+
         |
         | Delivered to Customer
         v
  +-------------+
  |  delivered  |  (Stays in Total Confirmed & Delivery Done)
  +-------------+

DAILY SUMMARY CARD FORMULAS (Lower-Left Sidebar, UTC Day):
  * Orders           = todayOrders
  * Total Confirmed  = todayConfirmed + todayShipped + todayDelivered
  * Delivery Pending = todayConfirmed
  * Delivery Done    = todayShipped + todayDelivered
  * Cancelled        = todayCancelled
  * Today Total Sell = todayRevenue (all non-cancelled orders today)
```

---

## 7. Complete Database Schema (20 Tables, 1 View, 15 SQL Functions, 4 Triggers, 2 Buckets & 20 Migrations)

### 7.1 Exact 20 Relational Tables (Codebase-Verified Columns, PKs & Constraints)

| # | Table Name | Exact Columns, Types, PKs & Key Constraints | RLS / Access |
| :---: | :--- | :--- | :--- |
| 1 | `admins` | `uid uuid PK -> auth.users`, `email text UNIQUE NOT NULL`, `role text CHECK ('super_admin','admin','manager') DEFAULT 'super_admin'`, `created_at`, `updated_at` | Read self/admin; mutate via `super_admin` RPC / trigger only |
| 2 | `client_access_control` | `email text PK`, `role text CHECK ('super_admin','admin','manager') NOT NULL`, `is_active boolean DEFAULT true`, `display_name text`, `notes text`, `updated_at` | `super_admin` only; trigger-normalizes & syncs to `admins` |
| 3 | `categories` | `id text PK`, `slug text UNIQUE NOT NULL`, `parent_id text -> categories(id) ON DELETE SET NULL`, `level int DEFAULT 0`, `name_bn`, `name_en`, `description_bn`, `description_en`, `image_url`, `sort_order int DEFAULT 10`, `is_active bool DEFAULT true`, `is_core bool DEFAULT false`, `created_at`, `updated_at` | Public read active; admin write (`is_core` guarded) |
| 4 | `products` | `id text PK`, `category_id text -> categories(id)`, `subcategory_id text -> categories(id) ON DELETE SET NULL`, `slug text UNIQUE NOT NULL`, `title_bn`, `title_en`, `subtitle_bn`, `subtitle_en`, `description_bn`, `description_en`, `seo_title`, `seo_description`, **`tags text[]`**, **`sizes text[]`**, **`colors text[]`**, `sku text`, `price_bdt numeric(12,2) > 0`, `compare_at_price_bdt numeric(12,2)`, `images jsonb`, `promo_video_url text`, `variants jsonb`, `color_options jsonb`, `featured bool`, `is_active bool`, `created_at`, `updated_at` | Public read active; admin write via `save_product_atomic` (+ `42804` fallback) |
| 5 | `product_stock` | **`id text PK`**, `product_id text -> products(id) ON DELETE CASCADE`, `variant_id text NOT NULL`, `stock int CHECK (>= 0)`, `updated_at` | Public read; atomic RPC updates; Realtime enabled |
| 6 | `promo_pages` | `id text PK`, `slug text UNIQUE NOT NULL`, `title_bn`, `title_en`, `eyebrow_bn`, `eyebrow_en`, `subtitle_bn`, `subtitle_en`, `product_id text NOT NULL`, `offer_price_bdt numeric(12,2) > 0`, `benefits_bn jsonb`, `benefits_en jsonb`, `hero_image_url text`, `promo_video_caption_bn`, `promo_video_caption_en`, `is_published bool DEFAULT true`, `created_at`, `updated_at` | Public read published; admin write |
| 7 | `promo_codes` | `id text PK`, `code text UNIQUE NOT NULL`, `description_bn`, `description_en`, `discount_percent int CHECK (1..90)`, `min_order_bdt numeric(12,2) >= 0`, `max_discount_bdt numeric(12,2)`, `starts_at timestamptz`, `expires_at timestamptz`, `usage_limit int`, `used_count int >= 0`, `is_active bool`, `created_at`, `updated_at` | Admin read/write; validated server-side |
| 8 | `customers` | **`uid uuid PK -> auth.users ON DELETE CASCADE`**, `name text NOT NULL`, `email text NOT NULL`, `phone text`, `default_address text`, `default_city text DEFAULT 'Dhaka'`, `created_at`, `updated_at` | Owner (`auth.uid() = uid`) or Admin |
| 9 | `customer_risk_flags` | `customer_key text PK`, `flag text CHECK ('none','yellow','red','green') DEFAULT 'none'`, `note text`, `updated_by uuid -> auth.users`, `updated_at` | Admin-only RLS (`is_appx_admin()`) |
| 10 | `orders` | `id text PK`, `order_number text UNIQUE NOT NULL`, `customer_uid uuid -> auth.users`, `customer_name`, `customer_phone`, `customer_email`, `address`, `city`, **`shipping_zone CHECK ('dhaka','sub_dhaka','outside_dhaka')`**, `items jsonb`, `subtotal_bdt`, `delivery_fee_bdt`, `total_bdt`, `promo_code`, `discount_bdt`, `payment_method CHECK ('cod','bkash','nagad','rocket','card')`, `payment_reference`, **`payment_verification_status CHECK ('pending_cod','manual_unverified','gateway_not_integrated','awaiting_gateway','verified','failed','refunded')`**, `status CHECK ('pending','confirmed','shipped','delivered','cancelled')`, `notes`, `idempotency_key`, `invoice_number`, `payment_gateway`, `payment_tx_id`, `paid_at`, `capi_purchase_sent_at`, `stock_restored_at`, `payment_proof_path`, `review_required bool DEFAULT false`, `review_reason text`, `review_action text`, `created_at`, `updated_at` | Owner read; Service Role / Admin mutate |
| 11 | `order_tracking` | `order_number text PK`, `status`, `payment_method`, `payment_verification_status`, `city`, `item_count int`, `subtotal_bdt`, `delivery_fee_bdt`, `total_bdt`, `promo_code`, `discount_bdt`, `created_at`, `updated_at` *(13 cols — NO `items` column)* | Trigger-synced from `orders`; phone-verified server lookup |
| 12 | `support_tickets` | `id text PK`, `source CHECK ('agent_b','contact_form','wholesale_inquiry')`, `customer_uid uuid -> auth.users`, `customer_name`, `customer_contact`, `order_number`, `question`, `agent_reply_summary`, `status CHECK ('open','in_progress','resolved')`, `created_at`, `updated_at` | Server-validated insert; Admin read/update |
| 13 | `site_settings` | `key text PK` (`'public'`, `'admin_integrations'`, `'payment_config'`, `'cms_history'`), `value jsonb DEFAULT '{}'`, `updated_at` | Public read `key = 'public'` ONLY; Admin/Super Admin RLS for private keys |
| 14 | `wishlists` | **`customer_uid uuid PK -> auth.users ON DELETE CASCADE`**, **`product_ids text[] NOT NULL DEFAULT '{}'`** *(NOT `jsonb`!)*, `updated_at` | Owner (`auth.uid() = customer_uid`) only |
| 15 | `site_analytics_events` | **`id text PK`**, `visitor_id text NOT NULL`, `session_id text NOT NULL`, `event_type CHECK ('page_view','session_start')`, `path text DEFAULT '/'`, `product_id text`, `order_number text`, `created_at` | Server insert; Admin read |
| 16 | `payment_transactions` | **`id text PK`**, `order_id text -> orders(id) ON DELETE CASCADE`, `order_number`, `gateway DEFAULT 'sslcommerz'`, `tran_id text UNIQUE`, `val_id`, `bank_tran_id`, `amount_bdt`, `currency DEFAULT 'BDT'`, **`status CHECK ('initiated','validated','failed','cancelled','expired','refund_pending','refunded','amount_mismatch','currency_mismatch')`**, `session_key`, **`gateway_response_json jsonb`**, `verified_at`, `gateway_tx_id`, `refund_ref_id`, `refund_amount_bdt`, `refund_status`, `refund_reason`, `refunded_at`, `refund_response_json jsonb`, `expires_at`, `created_at`, `updated_at` | Service Role & Admin read |
| 17 | `email_logs` | **`id text PK`**, `order_number`, `template`, `recipient`, `provider DEFAULT 'unconfigured'`, `status CHECK ('sent','failed','not_configured')`, `provider_message_id`, `attempts int >= 1`, `last_error`, `created_at` | Service Role & Admin read |
| 18 | `sms_logs` | **`id text PK`**, `order_number`, `template`, **`recipient_phone text NOT NULL`**, `provider DEFAULT 'unconfigured'`, `status CHECK ('sent','failed','not_configured')`, `provider_message_id`, `attempts int >= 1`, `last_error`, `created_at` | Service Role & Admin read |
| 19 | `media_assets` | **`id text PK`**, **`folder text NOT NULL`**, `object_path text UNIQUE NOT NULL`, `public_url text NOT NULL`, `mime_type`, `byte_size int > 0`, `width int`, `height int`, **`alt_text text DEFAULT ''`**, `uploaded_by uuid -> auth.users`, `created_at` | Admin & Service Role |
| 20 | `system_logs` | **`id bigserial PK`**, `category CHECK ('traffic','orders','comms','security','system')`, `level CHECK ('info','warn','error')`, **`direction CHECK ('in','out','internal')`**, `event text NOT NULL`, `method`, `path`, `status_code int`, `actor`, `ip`, `message`, `meta jsonb DEFAULT '{}'`, `created_at` | Server insert; `super_admin` read |

### 7.2 Exact Database View (1 Total)

- **`public.v_admin_directory`** (`WITH (security_invoker = true)`, `GRANT SELECT` to `authenticated, service_role`):
  Joins `public.client_access_control c` with `LEFT JOIN public.admins a ON lower(a.email) = c.email` exposing: `email`, `configured_role`, `is_active`, `admin_uid`, `active_role`, `is_linked_to_auth`, `display_name`, `notes`, `updated_at`.

### 7.3 Exact Database Triggers (4 Total)

| # | Trigger Name | Table | Function Invoked |
| :---: | :--- | :--- | :--- |
| 1 | `trg_prevent_last_super_admin_removal` | `public.admins` | `prevent_last_super_admin_removal()` |
| 2 | `trg_normalize_client_access_control` | `public.client_access_control` | `normalize_client_access_control()` |
| 3 | `trg_sync_client_access_to_admins` | `public.client_access_control` | `sync_client_access_to_admins()` |
| 4 | `trg_sync_order_tracking_on_orders_update` | `public.orders` | `sync_order_tracking_from_orders()` |

### 7.4 Exact SQL Functions & RPCs (15 Total — Latest Signatures)

*(Rename `is_appx_*` to your target brand slug `is_<brand>_*`, e.g., `is_brandx_admin()` / `is_brandx_super_admin()`.)*

| # | Function Signature | Latest Migration | Purpose |
| :---: | :--- | :---: | :--- |
| 1 | `public.is_appx_admin()` | `003` | `SECURITY DEFINER` RLS helper verifying current `auth.uid()` is in `public.admins` |
| 2 | `public.is_appx_super_admin()` | `007` | `SECURITY DEFINER` RLS helper verifying `role = 'super_admin'` |
| 3 | `public.initialize_first_super_admin(p_user_uid uuid)` | `007` | Advisory-locked founding `super_admin` creation when `admins` is empty |
| 4 | `public.manage_admin_account(p_target_uid uuid, p_target_email text, p_role text, p_action text)` | `010` | UID-based `'upsert'` / `'delete'` supporting `'super_admin'`, `'admin'`, `'manager'` |
| 5 | `public.manage_admin_account_by_email(p_target_email text, p_role text, p_action text default 'upsert')` | `014` | Email-based admin provisioning & role updates |
| 6 | `public.normalize_client_access_control()` | `015` | Trigger fn: lowercases & trims email access records |
| 7 | `public.sync_client_access_to_admins()` | `015` | Trigger fn: mirrors `client_access_control` rows into `public.admins` |
| 8 | `public.sync_all_client_access()` | `015` | Bulk-reconciles `client_access_control` ↔ `public.admins` |
| 9 | `public.prevent_last_super_admin_removal()` | `007` | Trigger fn: blocks deleting/demoting final `super_admin` |
| 10 | `public.save_product_atomic(p_product jsonb, p_variants jsonb)` | `020` | Atomic product upsert + `product_stock` sync; **MUST cast `tags`, `sizes`, `colors` JSONB arrays → `text[]` via `jsonb_array_elements_text`** |
| 11 | `public.place_order_atomic(p_order_id text, p_order_number text, p_customer_uid uuid, p_customer_name text, p_customer_phone text, p_customer_email text, p_address text, p_city text, p_shipping_zone text, p_items jsonb, p_payment_method text, p_payment_reference text, p_payment_verification_status text, p_notes text, p_promo_code text default null, p_idempotency_key text default null)` | `017` | Deterministic row locks, promo `FOR UPDATE`, **3-zone fee** (`dhaka`/`sub_dhaka`/`outside_dhaka`), stock deduction, idempotent insert |
| 12 | `public.update_order_status_atomic(p_order_id text default null, p_order_number text default null, p_status text default null, p_payment_verification_status text default null)` | `011` | Enforces fulfillment lifecycle + atomic stock restoration on cancel (`stock_restored_at`) |
| 13 | `public.sync_order_tracking_from_orders()` | `008` | Trigger fn: syncs sanitized `order_tracking` summary row |
| 14 | `public.get_analytics_summary(p_from timestamptz default null, p_to timestamptz default null)` | `003` | Aggregates visitors, sessions, and page views |
| 15 | `public.get_admin_order_analytics(p_from timestamptz default null, p_to timestamptz default null)` | `013` | Aggregates KPIs, daily series, top products, plus `todayShipped`, `todayDelivered`, `todayCancelled` for **Daily Summary** |

### 7.5 Storage Buckets (2 Exact Buckets)

| Bucket ID | Public | Size Limit | Allowed MIME Types |
| :--- | :---: | :---: | :--- |
| `appx-media` | `true` | **15 MB** (`15728640`) | `image/png`, `image/jpeg`, `image/webp`, `image/avif`, `image/gif`, `video/mp4`, `video/webm`, `font/woff2`, `font/woff`, `font/ttf`, `font/otf`, `application/font-woff`, `application/font-woff2`, `application/x-font-ttf`, `application/x-font-opentype` |
| `appx-payment-proofs` | **`false`** | **5 MB** (`5242880`) | `image/png`, `image/jpeg`, `image/webp`, `image/gif` |

### 7.6 Complete 20-Migration Sequence Map

`001` Initial schema · `002` Subcategories, promo codes, wishlists, analytics, color/size arrays · `003` Security/idempotency/RLS helpers · `004` `color_options` JSONB · `005` DB integrity hardening · `006` Secure admin bootstrap · `007` Concurrent admin hardening + last-super-admin trigger · `008` Production readiness (`payment_transactions`, `email_logs`, `media_assets`, invoice/gateway cols, tracking trigger) · `009` `save_product_atomic` · `010` `manager` role support · `011` Order lifecycle & `stock_restored_at` · `012` Refunds, `sms_logs`, 9-state transaction enum · `013` Private payment-proof bucket, `wholesale_inquiry`, Daily Summary analytics · `014` `manage_admin_account_by_email` · `015` `client_access_control`, `v_admin_directory`, sync triggers & explicit grants · `016` `system_logs` · `017` `sub_dhaka` 3-zone shipping & 16-param `place_order_atomic` · `018` Public media bucket & RLS policies · `019` `customer_risk_flags` & order `review_*` columns · `020` `save_product_atomic` `text[]` array cast fix.

### 7.7 Key TypeScript / JSONB Contracts

- **`SiteCMSConfig` (`site_settings['public'].cms`):** `brandNameEn`, `brandNameBn`, `logoText`, `logoImageUrl`, `taglineEn`, `taglineBn`, `announcementBn`, `announcementEn`, `heroTitleBn`, `heroTitleEn`, `heroSubtitleBn`, `heroSubtitleEn`, `heroCtaBn`, `heroCtaEn`, `heroSecondaryCtaBn`, `heroSecondaryCtaEn`, `heroImageUrl`, `heroMode` (`'static'|'slideshow'|'video'`), `heroAmbientEffect` (`'none'|'rain'|'glow_blur'`), `heroSlideIntervalSec`, `heroSlides[]`, `heroVideoUrl`, `heroShowLogoBadge`, **`heroOfferBadge`**: `{ enabled, imageUrl?, textBn?, textEn?, bgColor?, linkUrl?, sizePx?, removeBg? }`, **`typographyConfig`**: `{ languageScope?, roles, customFonts[] }`, `activeLayoutVersion` (`'v1-classic'|'v2-editorial'|'v3-minimal'|'v4-atmospheric'`), `defaultColorPalette`, `layoutVersionsMeta[]`, `discountBadgeEnabled/Bn/En`, `specialOffersTitle/Subtitle*`, `featuredCategoriesTitle/Subtitle*`, `featuredProductsTitle/Subtitle*`, `storyEyebrow/Title/Body*`, `footerTagline*`, `dhakaDeliveryFee`, `subDhakaDeliveryFee`, `outsideDhakaDeliveryFee`, `freeShippingThreshold`, `orderAlerts: { enabled, whatsappNumbers[], telegramChatIds[] }`, `socialLinks: { facebookUrl, instagramUrl, whatsappNumber, messengerUsername }`, `paymentConfig: { codEnabled, bkashEnabled, bkashNumber, nagadEnabled, nagadNumber, rocketEnabled, rocketNumber, cardEnabled, methods: { cod, bkash, nagad, rocket, card } }`, **`pages`**: `{ aboutBn, aboutEn, aboutVisionTitleBn?, aboutVisionTitleEn?, aboutVisionBn?, aboutVisionEn?, aboutPassionTitleBn?, aboutPassionTitleEn?, aboutPassionBn?, aboutPassionEn?, aboutGroupGalleryUrls?, aboutShowroomImageUrl?, aboutShowroomLeftTitleBn?, aboutShowroomLeftTitleEn?, aboutShowroomLeftBodyBn?, aboutShowroomLeftBodyEn?, aboutShowroomRightTitleBn?, aboutShowroomRightTitleEn?, aboutShowroomRightBodyBn?, aboutShowroomRightBodyEn?, shippingPolicyBn/En, returnsPolicyBn/En, contactEmail, contactPhone, contactAddressBn/En, privacyBn/En, termsBn/En, faqItems[] }`.
- **`aiConfig` (`site_settings['admin_integrations'].aiConfig`):** `{ provider: 'gemini'|'openai_compatible'|'custom_http', baseUrl, model, authHeaderMode: 'bearer'|'x_api_key'|'custom_header', customHeaderName, apiKey }` *(write-only secret)*.
- **`ProductVariant`:** `{ id, labelBn, labelEn, sku, stock, priceDeltaBDT?, size?, color?, colorBn?, colorHex? }` · **`ProductColorOption`:** `{ name, nameBn?, hex?, images?: string[] }`.
- **`OrderItem`:** `{ productId, variantId, titleBn, titleEn, variantLabel, color?, colorBn?, colorHex?, size?, sku, unitPriceBDT, quantity }`.

---

## 8. Edge Worker API Contract & Security Matrix

| Endpoint | Method | Gate / Auth | Function |
| :--- | :---: | :--- | :--- |
| `/sitemap.xml`, `/api/sitemap.xml` | `GET` | Public | Dynamic SEO sitemap (+ `/robots.txt` staging `Disallow`) |
| `/api/health` | `GET` | Public | Worker, DB & active AI provider/model readiness probe |
| `/api/storefront` | `GET` | Public (Edge Cached) | Active catalog, stock, published promos, sanitized CMS & tracking |
| `/api/storefront/purge` | `POST` | `admin` / `super_admin` | Invalidates cached storefront snapshot |
| `/api/promo/validate` | `POST` | Public (Rate Limited) | Checks promo validity, dates, min order, usage cap, discount |
| `/api/orders/place` | `POST` | Turnstile + Optional JWT | 3-zone server pricing → `place_order_atomic` → Email/SMS/Telegram/WA alerts → Meta CAPI |
| `/api/orders/track` | `POST` | Order # + Phone Match | Returns sanitized `OrderTrackingSummary` |
| `/api/orders/invoice` | `POST` | Order # + Phone Match | Streams `%PDF-1.4` commercial invoice |
| `/api/orders/payment-proof` | `POST` | Order Owner / Phone | Magic-byte check → private bucket `appx-payment-proofs` |
| `/api/support/ticket` | `POST` | Turnstile | Inserts contact/wholesale ticket (ignores forged `customerUid`) |
| `/api/analytics/track`, `/api/analytics/summary` | `POST` / `GET` | Public / Admin | First-party page view & session counters |
| `/api/tracking/meta-capi` | `POST` | Public (Rate Limited) | Server Conversions API with `event_id` dedup |
| `/api/telemetry/client-error` | `POST` | Public (Rate Limited) | Logs ErrorBoundary crashes into `system_logs` |
| `/api/payments/sslcommerz/*` | `POST` / `GET` | Gateway Callback | Hosted gateway init/success/fail/cancel/IPN |
| `/api/payments/bkash/callback`, `/nagad/callback`, `/rocket/callback` | `GET` / `POST` | Gateway Callback | Direct MFS callbacks & verification |
| `/api/agent-b` | `POST` | Public (Rate Limited) | Concierge AI (compact catalog context, 45s timeout, plain-text fallback) |
| `/api/agent-a` | `POST` | `admin` / `super_admin` JWT | CMS/catalog/SEO AI (`testConfig` 25s, `vision_draft` 50s, `seo_pack`/`chat_command` 45s, plain-text fallback) |
| `/api/admin/verify` | `GET` | Valid JWT | Confirms active `public.admins` membership |
| `/api/admin/bootstrap-super-admin` | `POST` | JWT + Env Match | One-time founding `super_admin` init when `admins` is empty |
| `/api/admin/orders`, `customers`, `tickets`, `analytics-report` | `GET` | `admin` / `super_admin` | Paged operational inbox, CRM & Daily Summary KPIs |
| `/api/admin/clients-history` | `GET` | `admin` / `super_admin` | Purchase history, return/success counts & risk status |
| `/api/admin/customers/*` | `POST` / `GET` | `admin` / `super_admin` | Risk-flag (`none`/`yellow`/`red`/`green`) & note operations |
| `/api/admin/orders/status`, `/api/admin/tickets/status` | `POST` | `admin` / `super_admin` | Atomic fulfillment transition (+ stock restore on cancel) & alerts |
| `/api/admin/orders/:num/invoice` | `GET` | `admin` / `super_admin` | Admin `%PDF-1.4` commercial invoice download |
| `/api/admin/cms` | `POST` | `admin` / `super_admin` | Saves public CMS & snapshots `cms_history` |
| `/api/admin/integrations` | `POST` | `super_admin` | Saves tracking/agent settings (preserves existing `aiConfig`) |
| `/api/admin/ai-config` | `GET` / `POST` | `admin` GET / `super_admin` POST | Masked AI config read or save/clear (`AI_API_KEY` synced) |
| `/api/admin/categories`, `/api/admin/categories/:id` | `POST` / `DELETE` | `admin` / `super_admin` | Category CRUD + `?cascade=true` seasonal delete |
| `/api/admin/products`, `/api/admin/products/:id` | `POST` / `DELETE` | `admin` / `super_admin` | `save_product_atomic` (+ `42804` PostgREST fallback) |
| `/api/admin/promo-codes`, `/api/admin/promo-codes/:id` | `POST` / `DELETE` | `admin` / `super_admin` | Coupon CRUD |
| `/api/admin/promo-pages`, `/api/admin/promo-pages/:id` | `POST` / `DELETE` | `admin` / `super_admin` | Campaign funnel CRUD *(**Audit Warning:** verify BOTH `pathname === '/api/admin/promo-pages'` AND `pathname.startsWith('/api/admin/promo-pages/')` are included in the router allowlist!)* |
| `/api/admin/media/upload` | `POST` | `admin` / `super_admin` | Magic-byte verified media/font upload + auto-bucket retry |
| `/api/admin/payments/transactions`, `/verify`, `/refund` | `GET` / `POST` | `super_admin` | Gateway & manual payment ledger, verification & refund |
| `/api/admin/email-logs`, `/api/admin/sms-logs` | `GET` | `admin` / `super_admin` | Notification delivery logs |
| `/api/admin/notifications/test` | `POST` | `super_admin` | Tests Email/SMS/Telegram/WhatsApp alert setup |
| `/api/admin/system-logs` | `GET` | `super_admin` | System audit & telemetry log explorer |

---

## 9. Production Hardening & Known Pitfalls Playbook

1. **React `#31` & `#310` Prevention:** Recursively unwrap object/JSON errors through `toReadableErrorMessage` before returning JSON or rendering JSX. Keep every React hook unconditionally above every early `return`.
2. **AI Timeouts (`"The operation was aborted"`):** Slow free/reasoning models frequently exceed 25s. Set defaults: `aiProvider.ts` `45000ms`, `test_connection` `25000ms`, `vision_draft` `50000ms`, `seo_pack`/`chat_command`/Agent B `45000ms`. Retry once without `response_format: { type: 'json_object' }` on HTTP 400/422. Parse array `message.content` and `reasoning_content`. Run `extractJsonObject()` and fall back cleanly to plain-text replies (`commandType: 'answer_only'`) so chat never deadlocks. Compact Agent B's catalog context projection before prompting. Convert `AbortError` into a readable timeout message.
3. **Browser `"Save password?"` Popup on API Key Inputs:** Do NOT use `type="password"` on admin API token fields (browsers treat the Model field as a username!). Use `type="text"` + CSS `WebkitTextSecurity: 'disc'` when hidden, plus `autoComplete="new-password"`, `data-lpignore="true"`, `data-1p-ignore="true"`, `data-bwignore="true"`, and an Eye/EyeOff toggle.
4. **PostgreSQL `42804` (`tags` is `text[]` but expression is `jsonb`):** Convert `tags`, `sizes`, `colors` via `jsonb_array_elements_text` in `save_product_atomic` (Migration `020`), normalize deduplicated string arrays in the Worker, AND keep an automatic PostgREST upsert + `product_stock` sync fallback matching `/is of type text\[\]|expression is of type jsonb|\b42804\b|(tags|sizes|colors).*(text\[\]|jsonb)/i`.
5. **Custom AI Provider Config Pitfalls:** Register `/api/admin/ai-config` in `isNewAdminRoute`; let DB `aiConfig` unconditionally override Gemini env defaults; forward admin Bearer `accessToken` when resolving RLS-protected `admin_integrations`; set `AI_API_KEY: ''` explicitly on `clearApiKey: true`; normalize OpenAI-compatible `/v1` → `/v1/chat/completions` and give clear guidance on HTTP `405`.
6. **Obvious Subcategory/Product Delete UX:** Put a direct trash icon on Step 2 subcategory cards, a clearly labeled `Delete Subcategory` button in the locked Step 2 header, and `Delete Subcategory & All N Products` in Step 3 (`?cascade=true`, in-app confirmation modal, protecting `is_core` & `promo_pages`).
7. **Storytelling Page Cleanliness & Bengali Shaping:** Zero `01.`–`04.`/corner labels or thumbnail numbers on public cards; zero positive `letter-spacing` on Bengali/Indic scripts; fluid `clamp()`/`minmax()` responsive grids; `pb-28 sm:pb-16` above floating buttons; `ResilientPhoto` fallback (`referrerPolicy="no-referrer"`, no broken WebP `<source>` 404s).
8. **Microphone Permission Policy:** Set `Permissions-Policy: camera=(), microphone=(self), geolocation=()` in **both** Edge Worker headers and static `_headers`; prime `SpeechRecognition` with `getUserMedia({ audio: true })` and re-check on window `focus`/`visibilitychange`.
9. **Route Allowlist Drift Audit:** Any handler added in a split module (like `workers/adminApi.ts`) MUST match the top-level allowlist (`isNewAdminRoute`). Watch for missing exact matches such as `pathname === '/api/admin/promo-pages'` alongside `startsWith('/api/admin/promo-pages/')`.
10. **Storage Bucket 404 & Vite 8 `esbuild`:** Ship idempotent bucket/policy migration (`018`), auto-create + retry on storage 404, allow `'site'` and `'fonts'` upload folders, and pin `esbuild` `^0.28.0` with Vite 8.

---

## 10. Solution Completeness Checklist

- [ ] **Original Brand Design Philosophy:** Distinct visual aesthetic crafted for the client (zero copied branding).
- [ ] **Exact Database Parity:** **20 tables** (exact column names, PKs & CHECK enums), **1 view** (`v_admin_directory`), **15 SQL functions**, **4 triggers**, **2 buckets** (`appx-media` 15 MB public, `appx-payment-proofs` 5 MB private).
- [ ] **Storefront & `/about` Blueprint:** Hero slideshow/video + Offer Badge, minimized Smart Filter, EU 36–45 single-row shoe sizing, Compare Price auto-discount, redesigned fluid `/about` showcase + 14 optional CMS fields + lightbox, zero corner stamps, Bengali `tracking-normal`, `pb-28 sm:pb-16` clearance.
- [ ] **Checkout, 3-Zone Fees & 5-Method Payments:** `dhaka` / `sub_dhaka` / `outside_dhaka`, 5 equal side-by-side payment tiles, private proof upload, Turnstile fail-closed, commercial invoice print & `%PDF-1.4` parity.
- [ ] **Risk Isolation & Customer Portal:** `/track`, `/account`, Yellow auto-warning, Red isolation into glowing `Review & Action` with all 5 actions.
- [ ] **13-Tab Admin CMS & RBAC:** Exact tabs, `Box 01–07` (with `3A`–`3C`), 3-step Catalog box flow with Step 2/3 Delete Subcategory & Products buttons, lower-left **Daily Summary**, zero DB vendor/SQL copy.
- [ ] **Pluggable AI & Hardening:** `gemini`/`openai_compatible`/`custom_http`, `25s`/`45s`/`50s` timeouts, `response_format` retry, plain-text fallback, `WebkitTextSecurity: 'disc'` masked key field, `Permissions-Policy: microphone=(self)`.
- [ ] **API Completeness & Allowlists:** Every route in Section 8 wired and verified (including exact `POST /api/admin/promo-pages`!), zero `VITE_*` secrets, `tsc --noEmit`, tests, build & dry-run green.

---

## 11. AI Execution Protocol — Generating a New Brand App from AppX

When supplied with this manual plus a client's **Brand Name**, **Logo/Design Direction**, **Color Palette**, **Currency/Shipping Zones**, and **Product List**:

1. **Design Philosophy & Brand Substitution:** Establish an original visual identity; substitute `AppX`/`appx` with `<brandx>`, CSS tokens `--<brandx>-*`, order prefix `<BRANDX>-YYYY-NNNNN`, and buckets `<brandx>-media` / `<brandx>-payment-proofs`. Do NOT weaken any table, column, RPC, trigger, view, RBAC gate, API route, or Section 9 safeguard.
2. **Database Schema & Migrations:** Emit idempotent SQL migrations creating all **20 tables** (matching Section 7.1 column-for-column), **1 view** (`v_admin_directory`), **15 SQL functions** (with `text[]` conversion in `save_product_atomic`), **4 triggers**, **2 storage buckets**, RLS policies, and `REVOKE`/`GRANT` rules.
3. **Catalog & CMS Seed Mapping:** Populate `DEFAULT_CATEGORIES`, `DEFAULT_PRODUCTS`, and `DEFAULT_CMS` (including optional `/about` bilingual copy & image fields).
4. **Edge Worker Backend:** Implement every route in Section 8 (double-checking exact allowlist matches including `POST /api/admin/promo-pages`), Turnstile fail-closed, rate limiting, atomic RPCs, `42804` fallback, cascade deletes, magic-byte uploads, `%PDF-1.4` invoices, multi-channel alerts, and SSRF-safe pluggable AI proxies with Section 9 timeouts/fallbacks.
5. **Frontend Storefront & 13-Tab Admin CMS:** Apply your original design philosophy with Section 3.1 spacing/fluid-grid/shaping/clean-card safeguards, redesigned `/about`, minimized Smart Filter, 3-zone/5-method checkout, commercial invoice parity, all 13 RBAC-gated Admin tabs with Section 5.2 sub-features, and lower-left Daily Summary.
6. **Pre-Delivery Verification Gate:** Run `tsc --noEmit`, full unit/Worker test suite (RBAC, atomic inventory, `42804` safety, React `#31`/`#310`, AI key clear/test/timeout, PDF validity, zero secret leaks), production build, and Worker dry-run.
