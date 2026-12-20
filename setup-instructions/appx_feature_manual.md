# AppX Commerce Platform — Complete Feature Manual, System Architecture & AI Replication Blueprint

- **Version:** 1.0 Standard Template
- **Canonical Template Name:** `AppX` (`appx`)
- **Primary Goals:**
  1. **Production Feature & CMS Operations Manual:** Complete verification checklist and step-by-step usage guide covering every customer-facing storefront feature and Admin CMS control.
  2. **Authoritative AI Replication Contract:** A strict architectural specification. When this document is given to an AI alongside a target **Brand Name**, **Logo/Palette Inputs**, and **Product Catalog**, the AI **MUST** preserve this exact stack, database schema, security boundary, UI layout, and API contract without inventing alternative architectures or weakening access controls.

> **Strict Brand-Neutrality Guarantee:** Only the neutral placeholder **`AppX` / `appx`** is used throughout this manual. No commercial store names, proprietary logos, private domains, personal emails, or production secrets exist in this file.

---

## Table of Contents

1. System Architecture & Technology Stack
2. Mandatory Architectural & Security Directives (Strict AI Rules)
3. Explanatory System & Functional Layout Figures
4. Storefront Features & Customer Usage Guide
5. Admin CMS Control Center — Complete Tab-by-Tab Manual
6. Order Fulfillment, Payment Verification & Daily Summary State Machine
7. Complete Database Models (16 Relational Tables, JSONB Shapes & 12 RPCs)
8. Edge Worker API Contract & Security Matrix
9. Solution Completeness Checklist
10. AI Execution Protocol — Generating a New Brand App from AppX

---

## 1. System Architecture & Technology Stack

### 1.1 Mandatory Runtime Layers
Any implementation built from the **AppX** template must preserve these exact runtime boundaries:

| Layer | Technology | Core Responsibilities |
| :--- | :--- | :--- |
| **Client SPA** | React 19 + TypeScript + Vite + Tailwind CSS v4 | Storefront UI, multi-facet catalog, bag/checkout, customer portal, Admin CMS |
| **Edge BFF & SSR Layer** | Edge Worker + Static Asset Hosting (`wrangler.jsonc`) | Security perimeter, rate limiting, Turnstile verification, server order & promo math, PDF commercial invoice generation, SSR SEO & HTTP 404 injection, AI proxies, Conversions API |
| **Database, Auth & Storage** | PostgreSQL + JWT Auth + Object Storage + Realtime | 16 normalized tables with Row-Level Security (RLS), 12 atomic SQL RPCs, public catalog media bucket, private payment-proof bucket |
| **AI Runtime** | Server-Side LLM Proxy (`/api/agent-a`, `/api/agent-b`) | Public 24/7 storefront concierge + super-admin natural-language CMS console |
| **Payments & Email** | Manual MFS (`COD`, `bKash`, `Nagad`, `Rocket`) + Hosted Gateway + Server Email Adapter | Multi-method checkout, private receipt evidence, automated transactional alerts & audit logs |

### 1.2 End-to-End System Architecture Figure

```text
+-----------------------------------------------------------------------------+
|                              CLIENT BROWSER                                 |
|  React 19 SPA (Storefront / Customer Portal / Admin CMS)                    |
|  Public Build Env ONLY:                                                     |
|    VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_TURNSTILE_SITE_KEY,      |
|    VITE_META_PIXEL_ID, VITE_GTM_CONTAINER_ID                                |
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
|      - Generates dynamic /robots.txt and /sitemap.xml                       |
|                                                                             |
|  [B] Security Perimeter                                                     |
|      - Rate Limiter (120 req / 60s), CORS origin enforcement, Turnstile     |
|      - JWT verification + DB lookup against public.admins (admin/super_admin|
|                                                                             |
|  [C] Business & Integration Orchestration                                   |
|      - /api/orders/place -> server pricing -> place_order_atomic() RPC      |
|      - /api/orders/invoice -> %PDF-1.4 Luxury Commercial Invoice            |
|      - /api/admin/* -> CMS, catalog RPC, magic-byte media upload, reports   |
|      - /api/agent-a & /api/agent-b -> LLM calls using server API secret     |
|      - /api/tracking/meta-capi -> Server Conversions API (event_id dedup)   |
+--------------------+----------------------------------+---------------------+
                     | Service Role Key (Server Only)   | Server HTTPS
                     v                                  v
+----------------------------------------+   +--------------------------------+
|      POSTGRES + AUTH + STORAGE         |   |     EXTERNAL INTEGRATIONS      |
|                                        |   |                                |
|  - 16 Core Tables with Strict RLS      |   | - Hosted Payment Gateway       |
|  - 12 Atomic SQL Functions / RPCs      |   | - Email (Resend/Postmark/Hook) |
|  - Public Media Bucket (appx-media)    |   | - Meta Conversions API (CAPI)  |
|  - Private Proofs (appx-payment-proofs)|   | - Turnstile Bot Verification   |
|  - Auth (Email/Password + Google OAuth)|   | - Server LLM API               |
+----------------------------------------+   +--------------------------------+
```

### 1.3 Role & Trust Boundary Flow Figure

```text
[Anonymous Visitor]
   `--> Public READ (categories, active products, published CMS/promos)
   `--> Public WRITE (Turnstile + Rate Limit): Orders, Support Tickets, Tracking

[Authenticated Customer] (Valid JWT -> auth.uid())
   `--> Read/Write OWN `customers`, `wishlists`, and OWN `orders` rows ONLY

[Admin] (Valid JWT + public.admins row where role = 'admin')
   `--> Edge Worker verifies JWT + DB role
   `--> Unlocks CMS Tabs 01..05 ONLY (Orders, Analytics, Site CMS, Catalog, Promo)

[Super Admin] (Valid JWT + public.admins row where role = 'super_admin')
   `--> Edge Worker verifies JWT + DB role
   `--> Unlocks ALL CMS Tabs 01..10 (adds Payments, Tracking, SEO, RBAC, AI)
```

---

## 2. Mandatory Architectural & Security Directives (Strict AI Rules)

Every AI using this manual to scaffold or modify an application **MUST** enforce all 12 invariants below:

1. **Zero Server Secrets in Client Code:** Never expose `SUPABASE_SERVICE_ROLE_KEY`, `TURNSTILE_SECRET_KEY`, `GEMINI_API_KEY`, payment gateway secrets, email API keys, or CAPI access tokens in `VITE_*` build vars or client TypeScript files.
2. **Server-Authoritative Checkout Math:** Item unit prices, variant price deltas, promo percentages, delivery fees, free-shipping thresholds, and stock deductions **MUST** execute server-side inside `place_order_atomic`. Client-sent totals are always ignored.
3. **Database-Backed RBAC Only:** Never authorize admins via localStorage flags, hardcoded emails in client code, or JWT claims alone. Every `/api/admin/*` route must verify both JWT validity and the live row in `public.admins`.
4. **Technology-Neutral UI Copy:** Never mention database vendor names, internal table names, migration filenames, or raw SQL setup snippets anywhere inside the Storefront or Admin CMS UI. Keep infrastructure documentation strictly inside repository docs.
5. **Public Endpoint Protection:** Apply Turnstile verification and rate limiting on order creation, ticket/wholesale intake, promo validation, and tracking endpoints.
6. **Private Payment Evidence Storage:** Customer payment screenshots must upload to a **private** bucket (`appx-payment-proofs`) and open only through authenticated short-lived signed URLs or Worker proxy checks.
7. **Unified Design Token System:** Both Storefront and Admin CMS **MUST** share semantic CSS custom properties (`--appx-paper`, `--appx-paper-elevated`, `--appx-paper-muted`, `--appx-ink`, `--appx-ink-soft`, `--appx-accent`, `--appx-accent-deep`, `--appx-accent-dark`, `--appx-on-dark`) supporting 3 switchable themes.
8. **Instant Bilingual Switching (`bn` / `en`):** Storefront labels, CMS fields, categories, products, FAQs, and promo funnels carry paired `*Bn` and `*En` fields and switch cleanly at runtime.
9. **Permanent Luxury Commercial Invoice Parity:** Browser print layouts and server-generated `%PDF-1.4` downloads **MUST** share the exact cream-parchment (`#FAF6EC`), antique-gold double border, corner scrollwork, centered emblem, bordered itemized grid, and gold `GRAND TOTAL` format.
10. **Magic-Byte Media Validation:** Validate uploaded media bytes (`PNG`, `JPEG`, `WebP`, `GIF`) on both client and server; block `SVG` and disguised scripts to eliminate stored XSS.
11. **No Silent Mock Fallback in Production:** When `ENVIRONMENT=production` and `ENABLE_MOCK_FALLBACK=false`, API or database errors must show a clean availability message—never fabricated sample data.
12. **Idempotent SQL Migrations:** All schema updates live under `supabase/migrations/` with explicit RLS policies and `REVOKE` / `GRANT` privilege bounds.

---

## 3. Explanatory System & Functional Layout Figures

### 3.1 Storefront Home & Navigation Layout Figure

```text
+-----------------------------------------------------------------------------+
| [Top Announcement Strip — Bilingual rotating shipping / campaign banner]    |
+-----------------------------------------------------------------------------+
| [Logo] APPX          Home  Shop  Collections  Wholesale  Track  [About]     |
|        TAGLINE             [Search] [EN/BN] [Theme] [Wishlist] [Acct] [Bag] |
+-----------------------------------------------------------------------------+
| HERO EDITORIAL BANNER (2-Column Responsive Split)                           |
| +------------------------------------+  +---------------------------------+ |
| | Collection Eyebrow                 |  |                                 | |
| | Display Headline (accented 1st word|  |     Hero Showcase Media         | |
| | Bilingual Value Proposition        |  |     (CMS-editable high-res)     | |
| | [Primary CTA -> /shop] [Secondary] |  |                                 | |
| +------------------------------------+  +---------------------------------+ |
+-----------------------------------------------------------------------------+
| TRUST BAR: [Verified Quality] [Nationwide Delivery] [Easy Return] [COD]     |
+-----------------------------------------------------------------------------+
| FEATURED CATEGORIES GRID -> Opens /shop pre-filtered to selected category   |
+-----------------------------------------------------------------------------+
| FEATURED PRODUCTS GRID -> Swatch selector, stock badge, quick view, add bag |
+-----------------------------------------------------------------------------+
| MATERIAL / FABRIC CARDS   |   CRAFT / WORK TYPES   |   BRAND STORY SECTION  |
+-----------------------------------------------------------------------------+
| FOOTER: Tagline, Quick Nav, Policies, Socials, Admin Link, Tracking Consent |
+-----------------------------------------------------------------------------+
                                                      [Floating Concierge AI]
```

### 3.2 Checkout 5-Method Symmetrical 2.5D Payment Selector Figure

```text
03 · PAYMENT METHOD (5 Equal Side-by-Side Columns: grid-cols-5)
+------------+  +------------+  +------------+  +------------+  +------------+
|  [COD SVG] |  | [bKash SVG]|  | [Nagad SVG]|  |[Rocket SVG]|  | [BANK SVG] |
|    COD     |  |   bKash    |  |   Nagad    |  |   Rocket   |  | Bank/Card  |
+------------+  +------------+  +------------+  +------------+  +------------+
  - Custom SVG     - Local Vector  - Local Vector - Local Vector  - Custom SVG
  - Enabled tile: 2.5D beveled elevation; moves forward slightly on hover/touch
  - Disabled tile (toggled OFF in CMS): remains aligned in grayscale & locked

[Dynamic Drawer Expanded When Manual MFS (bKash / Nagad / Rocket) Selected]
+-----------------------------------------------------------------------------+
| Merchant Account Number: [01XXXXXXXXX]  [Copy Number]                       |
| Instructions: Send total amount via Send Money / Payment & enter TrxID      |
| Transaction ID (TrxID): [____________________]                              |
| Payment Receipt Screenshot: [Upload PNG/JPG/WebP Proof]                     |
+-----------------------------------------------------------------------------+
```

### 3.3 Permanent Luxury Commercial Invoice Layout Figure (Print & PDF)

```text
+-----------------------------------------------------------------------------+
|  ~corner scrollwork~    Cream Parchment (#FAF6EC)      ~corner scrollwork~  |
|  +-----------------------------------------------------------------------+  |
|  |                     [ Centered Brand Emblem ]                         |  |
|  |                            A P P X                                    |  |
|  |                   OFFICIAL COMMERCIAL INVOICE                         |  |
|  |                                                                       |  |
|  |   INVOICE #: INV-APPX-2026-00001 | ORDER #: APPX-2026-00001 | DATE    |  |
|  |                                                                       |  |
|  |   BILL & SHIP TO                    PAYMENT & FULFILLMENT             |  |
|  |   --------------------------------  --------------------------------  |  |
|  |   Customer Name                     Order Status: CONFIRMED           |  |
|  |   Phone: ...                        Method: bKash                     |  |
|  |   Email: ...                        Verification: VERIFIED            |  |
|  |   Street Address, City (Zone)       Reference / TrxID: ...            |  |
|  |                                                                       |  |
|  |   +-----------------------------+----------+-----+--------+--------+  |  |
|  |   | ITEM & VARIATION            | SKU      | QTY | UNIT   | TOTAL  |  |  |
|  |   +-----------------------------+----------+-----+--------+--------+  |  |
|  |   | Product Title (Variant)     | APPX-101 |  2  | 4,650  | 9,300  |  |  |
|  |   | Color: ...                  |          |     |        |        |  |  |
|  |   +-----------------------------+----------+-----+--------+--------+  |  |
|  |                                                                       |  |
|  |                                          Subtotal:         BDT 9,300  |  |
|  |                                          Promo Discount:  -BDT   500  |  |
|  |                                          Delivery Charge:    BDT  70  |  |
|  |                                          ---------------------------  |  |
|  |                                          GRAND TOTAL:      BDT 8,870  |  |
|  |                                                                       |  |
|  |                         ---~* Flourish *~---                          |  |
|  |                  Thank you for choosing AppX.                         |  |
|  |            AppX  |  +880 1XXX-XXXXXX  |  hello@appx.example           |  |
|  +-----------------------------------------------------------------------+  |
|  ~corner scrollwork~                                   ~corner scrollwork~  |
+-----------------------------------------------------------------------------+
```

### 3.4 Admin CMS Full-Width Shell & Lower-Left Daily Summary Figure

```text
+-----------------------------------------------------------------------------+
| APPX · DIGITAL COMMERCE CMS                                                 |
| Admin Control Center (Operator) [Super Admin]       [Live Preview] [Logout] |
+--------------------+--------------------------------------------------------+
| SIDEBAR (224px)    |  FULL-WIDTH WORKSPACE (max-w-[1680px], zero dead gaps) |
|                    |                                                        |
| [01] Orders/Inbox  |  +------------+ +------------+ +------------+ +------+ |
| [02] Analytics     |  | Total Sales| |Total Orders| |Active/Low  | |Cust/ | |
| [03] Site/Logo CMS |  +------------+ +------------+ +------------+ +------+ |
| [04] Cat & Products|                                                        |
| [05] Promo/Funnels |  Active Tab Workspace                                  |
| ------------------ |  - Shares exact storefront --appx-* color tokens       |
| (Super Admin Only) |  - Compact headings, tables, and form panels           |
| [06] Payment Config|  - Responsive 1-column mobile -> multi-column desktop  |
| [07] Tracking/CAPI |                                                        |
| [08] SEO & Sitemap |                                                        |
| [09] Admin Roles   |                                                        |
| [10] AI & Agents   |                                                        |
|                    |                                                        |
| +----------------+ |                                                        |
| | DAILY SUMMARY  | | <- Lower-Left Box (subtle 4s focus shake animation)    |
| | Today's Orders | |    * Orders:           todayOrders                     |
| | Confirmed:     | |    * Total Confirmed:  confirmed + shipped + delivered |
| | Deliv Pending: | |    * Delivery Pending: confirmed (drops when shipped)  |
| | Deliv Done:    | |    * Delivery Done:    shipped + delivered             |
| | Cancelled:     | |    * Cancelled:        todayCancelled                  |
| | Today's Sell:  | |    * Today Total Sell: todayRevenue (non-cancelled)    |
| +----------------+ |                                                        |
+--------------------+--------------------------------------------------------+
```

---

## 4. Storefront Features & Customer Usage Guide

### 4.1 Complete Route Inventory

| Route | Component / View | Auth | Functional Scope |
| :--- | :--- | :---: | :--- |
| `/` | Home Landing | Public | Hero showcase, announcement marquee, featured categories, featured items, material/craft highlights, brand story |
| `/shop` | Catalog Explorer | Public | Live keyword search, category/subcategory tree, material/craft/color/price/stock filters, 4 sort modes |
| `/category/:slug` | Category View | Public | Auto-filtered catalog view + dynamic category SEO & JSON-LD structured data |
| `/product/:slug` | Product Detail Modal | Public | Multi-image gallery synced to selected color swatch, variant/size/price-delta picker, stock badge, wishlist, direct buy |
| `/collections` | Collections Gallery | Public | Curated collection groupings across catalog lines |
| `/wholesale` | Bulk / B2B Inquiry | Public | Wholesale intake form creating `support_tickets` (`source = 'wholesale_inquiry'`) |
| `/promo`, `/promo/:slug` | Campaign Funnels | Public | Focused single-offer campaign landing page with custom offer price, benefits list & instant checkout |
| `/track` | Order Tracker | Public | Order # + Phone verification displaying 5-stage visual timeline & payment verification status |
| `/wishlist` | Saved Wishlist | Public/Auth | Guest LocalStorage persistence; merges seamlessly into Postgres `wishlists` upon customer sign-in |
| `/account` | Customer Portal | Auth | Email/Password + Google sign-in, saved address editor, order history list, commercial PDF invoice download |
| `/about`, `/faq`, `/contact`, `/shipping`, `/returns`, `/privacy`, `/terms` | Information Pages | Public | CMS-editable bilingual brand, policy, FAQ, and contact inquiry pages |
| `/admin`, `/admin/login` | Admin CMS | Admin/Super | Centered brand-neutral login gate + RBAC-enforced Control Center |

### 4.2 End-to-End Customer Workflow
1. **Discovery:** Customers switch language (`EN`/`BN`) or color palette in the header, filter `/shop`, and inspect variant pricing/stock inside `/product/:slug`.
2. **Bag Management:** `CartDrawer` tracks `(productId, variantId, color, size, quantity)`, shows real-time free-shipping threshold progress, and proceeds to checkout.
3. **Checkout & Submission:** Customer selects shipping zone, optionally validates a promo code (`/api/promo/validate`), picks from the 5-card 2.5D payment selector, optionally enters TrxID + uploads receipt screenshot for manual MFS, passes Turnstile, and submits `/api/orders/place`.
4. **Post-Purchase:** Customer receives immediate order confirmation (`APPX-YYYY-NNNNN`), views/prints the cream-parchment **Luxury Commercial Invoice**, downloads the `%PDF-1.4` file, and tracks status on `/track` or `/account`.
5. **24/7 Storefront Concierge (`Agent B`):** Answers product, material, stock, and order-tracking queries grounded in live database state and active CMS payment settings, escalating unresolved tickets to `support_tickets`.

---

## 5. Admin CMS Control Center — Complete Tab-by-Tab Manual

### 5.1 Login & First-Time Initialization
- Navigate to `/admin` or `/admin/login`.
- The gate displays a centered **"Admin CMS"** card with Google Sign-In, Email/Password login, and Forgot Password recovery.
- Server verification (`GET /api/admin/verify`) confirms active `public.admins` membership before mounting any dashboard views.
- **Initial Owner Bootstrap:** When `public.admins` is empty, an authenticated user whose verified email matches the server secret `INITIAL_SUPER_ADMIN_EMAIL` receives a one-time initialization prompt to register as the sole founding `super_admin`.

### 5.2 Role Access Matrix

| Tab | Title | `admin` | `super_admin` | Scope |
| :---: | :--- | :---: | :---: | :--- |
| **01** | **Orders & Inbox** | Yes | Yes | Orders, fulfillment, payment proof review, invoices, customers, tickets, email logs |
| **02** | **Analytics & Reports** | Yes | Yes | Traffic & commerce KPIs, date range filter, daily revenue chart, top products |
| **03** | **Site, Logo & CMS** | Yes | Yes | Brand/logo, announcement, hero, shipping rules, story, socials, policies, FAQs, snapshots |
| **04** | **Categories & Products** | Yes | Yes | Parent/subcategory tree, product CRUD, color galleries, SKU/stock variant matrix |
| **05** | **Promo Codes & Funnels** | Yes | Yes | Coupon percentage/caps/dates + `/promo/:slug` funnel pages |
| **06** | **Payment Config** | No | **Yes** | Enable/disable COD, bKash, Nagad, Rocket, Bank/Card + merchant numbers + gateway health |
| **07** | **Tracking, GA4 & CAPI** | No | **Yes** | Meta Pixel + CAPI, GTM, Stape sGTM, TikTok, GA4, Site Verification |
| **08** | **SEO & Search Console** | No | **Yes** | Automated live SEO audit, sitemap/robots integrity, verification metadata |
| **09** | **Admin Roles & RBAC** | No | **Yes** | Provision, promote, demote, and remove `admin` / `super_admin` accounts |
| **10** | **AI & Agents** | No | **Yes** | Agent B storefront toggle + Agent A natural-language CMS command console |

### 5.3 Detailed Operator Instructions by Tab

1. **Tab 01 — Orders & Inbox:**
   - Filter orders by search term (Order #, Name, Phone) or status; export page or full result set as CSV.
   - Change **Order Status** (`pending` -> `confirmed` -> `shipped` -> `delivered` or `cancelled`). Each update recalculates the sidebar **Daily Summary**, updates `order_tracking`, and dispatches status email notifications.
   - Review manual payment **TrxID** and view private **Payment Proof** images via signed URLs; mark payment `verified`, `failed` (with reason), or `refunded`.
   - Open **Inspect / Invoice** to preview, browser-print, or download the `%PDF-1.4` commercial invoice.
   - Toggle sub-tabs to browse **Customers**, triage **Support Tickets** (`open` / `in_progress` / `resolved`), and inspect **Email Delivery Logs**.
2. **Tab 02 — Analytics & Reports:**
   - Choose `From` and `To` dates (`GET /api/admin/analytics-report`).
   - Review Traffic KPIs (Visitors, Sessions, Page Views), Revenue/Orders/Discounts/In-Transit KPIs, Daily Revenue bar visualization, Status Breakdown counts, and Top Products table.
3. **Tab 03 — Site, Logo & CMS:**
   - Configure Brand Names (`EN`/`BN`), Tagline, Logo Text, and upload raster Logo Image (`PNG/JPEG/WebP`).
   - Edit Announcement Bar, Hero headlines/CTAs/image, Featured Section titles, Shipping Zone fees + Free-Shipping Threshold, Brand Story, Footer tagline, Social links, Contact details, Policy pages, and FAQ list.
   - Click **Live Draft Preview** to inspect edits on the storefront before saving, click **Save CMS**, or restore earlier revisions from **CMS Version History**.
4. **Tab 04 — Categories & Products:**
   - Manage 2-level Categories (`parentId`, slug, thumbnail, sort order, active toggle).
   - Create/edit Products with bilingual copy, SKU, price/compare-at price, material/craft tags, promo video URL, SEO overrides, multi-color swatches + per-color photo lists, and SKU variant rows (label, size, color, price delta, stock). Every save executes `save_product_atomic` RPC.
5. **Tab 05 — Promo Codes & Funnels:**
   - Manage coupon codes (`discountPercent`, `minOrderBDT`, `maxDiscountBDT`, validity dates, `usageLimit`, active toggle) and `/promo/:slug` funnel landing pages.
6. **Tab 06 — Payment Config (`super_admin`):**
   - Independently toggle **COD**, **bKash**, **Nagad**, **Rocket**, and **Bank/Card**, update merchant numbers and bilingual instructions, and verify hosted gateway server secret status.
7. **Tab 07 — Tracking, GA4 & CAPI (`super_admin`):**
   - Set Meta Pixel & Business IDs, toggle server CAPI deduplication, GTM ID, Stape HTTPS transport URL, TikTok Pixel, GA4 Measurement ID, and Google Site Verification token.
8. **Tab 08 — SEO & Search Console (`super_admin`):**
   - Run automated storefront SEO audit checking missing titles/descriptions, product SEO metadata, canonical tags, JSON-LD coverage, `/sitemap.xml`, and `/robots.txt`.
9. **Tab 09 — Admin Roles & RBAC (`super_admin`):**
   - Add, promote, demote, or revoke `admin` and `super_admin` accounts via `manage_admin_account` RPC (safely blocks deleting the last remaining `super_admin`).
10. **Tab 10 — AI & Agents (`super_admin`):**
    - Test Edge AI connectivity, enable/disable **Agent B**, set **Agent A** granular permissions (read-only, catalog write, stock update, SEO generation, CMS write, high-risk confirmation toggle), and run natural-language commands.

---

## 6. Order Fulfillment, Payment Verification & Daily Summary State Machine

```text
                         [Order Placed -> pending]
                                     |
             +-----------------------+-----------------------+
             | Confirm                                       | Cancel
             v                                               v
      +-------------+                                 +-------------+
      |  confirmed  |                                 |  cancelled  |
      +------+------+                                 +-------------+
             |  (Total Confirmed +1,                   (Cancelled +1;
             |   Delivery Pending +1)                   excluded from Revenue)
             |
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

## 7. Complete Database Models (16 Relational Tables, JSONB Shapes & 12 RPCs)

### 7.1 Entity-Relationship Figure

```text
categories (id, parent_id, slug, ...)
   `-- 1:N --> products (id, category_id, subcategory_id, variants JSONB, color_options JSONB)
                  `-- 1:N --> product_stock (product_id, variant_id, stock)

customers (id, uid, email, phone, ...)
   |-- 1:1 --> wishlists (uid, product_ids JSONB)
   |-- 1:N --> orders (id, order_number, status, payment_verification_status, items JSONB)
   |              |-- 1:1 --> order_tracking (order_number, status, summary) [trigger-synced]
   |              |-- 1:N --> payment_transactions (order_id, gateway, tran_id, status)
   |              `-- 1:N --> email_logs (order_number, template, recipient, status)
   `-- 1:N --> support_tickets (id, source, customer_uid, status)

Standalone Config / Ledger Tables:
  * admins (uid PK -> auth.users, email, role)
  * promo_codes (id, code, discount_percent, min_order_bdt, starts_at, expires_at, used_count)
  * promo_pages (id, slug, product_id, offer_price_bdt, benefits_bn, benefits_en, is_published)
  * site_settings (key PK: 'cms' | 'tracking' | 'agent_config' | 'cms_history', value JSONB)
  * site_analytics_events (id, visitor_id, session_id, event_type, path, created_at)
  * media_assets (id, bucket, object_path, mime_type, byte_size, width, height, uploaded_by)
```

### 7.2 Detailed Table Specifications

| # | Table Name | Key Columns & Types | Access / RLS Rule |
| :---: | :--- | :--- | :--- |
| 1 | `admins` | `uid` UUID PK, `email` TEXT UNIQUE, `role` (`admin` / `super_admin`), `created_at`, `updated_at` | Read self/admin; write via `super_admin` RPC only |
| 2 | `categories` | `id` TEXT PK, `slug` TEXT UNIQUE, `parent_id` TEXT NULL, `level` INT, `name_bn`/`name_en`, `description_bn`/`en`, `image_url`, `sort_order`, `is_active` | Public read active; admin write |
| 3 | `products` | `id` TEXT PK, `category_id`, `subcategory_id`, `slug` UNIQUE, `title_bn`/`en`, `subtitle_bn`/`en`, `description_bn`/`en`, `fabric`/`work_type`/`collection`, `sku`, `price_bdt` INT, `compare_at_price_bdt` INT, `images` JSONB, `variants` JSONB, `color_options` JSONB, `featured`, `is_active` | Public read active; admin write via `save_product_atomic` |
| 4 | `product_stock` | `(product_id, variant_id)` PK, `stock` INT >= 0, `updated_at` | Public read; atomic update via RPC |
| 5 | `promo_pages` | `id` TEXT PK, `slug` UNIQUE, `title_bn`/`en`, `eyebrow_bn`/`en`, `subtitle_bn`/`en`, `product_id`, `offer_price_bdt`, `benefits_bn`/`en` JSONB, `hero_image_url`, `is_published` | Public read published; admin write |
| 6 | `promo_codes` | `id` TEXT PK, `code` TEXT UNIQUE, `discount_percent` INT, `min_order_bdt`, `max_discount_bdt`, `starts_at`, `expires_at`, `usage_limit`, `used_count`, `is_active` | Admin read/write; server validation RPC |
| 7 | `customers` | `id` TEXT PK, `uid` UUID UNIQUE, `name`, `email`, `phone`, `default_address`, `default_city`, `created_at` | Owner (`auth.uid() = uid`) or Admin |
| 8 | `orders` | `id` TEXT PK, `order_number` TEXT UNIQUE, `invoice_number`, `customer_id`, `customer_uid` UUID, `customer_name`, `customer_phone`, `customer_email`, `address`, `city`, `shipping_zone`, `items` JSONB, `subtotal_bdt`, `discount_bdt`, `promo_code`, `delivery_fee_bdt`, `total_bdt`, `payment_method`, `payment_reference`, `payment_proof_path`, `payment_verification_status`, `status`, `notes`, `created_at` | Owner read; Server Service Role / Admin mutate |
| 9 | `order_tracking` | `order_number` PK, `status`, `payment_method`, `payment_verification_status`, `city`, `item_count`, `items` JSONB, `subtotal_bdt`, `discount_bdt`, `delivery_fee_bdt`, `total_bdt`, `created_at` | Auto-synced by DB trigger; server-scoped lookup |
| 10 | `support_tickets` | `id` TEXT PK, `source` (`agent_b` / `contact_form` / `wholesale_inquiry`), `customer_uid`, `customer_name`, `customer_contact`, `order_number`, `question`, `agent_reply_summary`, `status` (`open` / `in_progress` / `resolved`), `created_at` | Server-validated insert; Admin read/update |
| 11 | `site_settings` | `key` TEXT PK (`cms`, `tracking`, `agent_config`, `cms_history`), `value` JSONB, `updated_at` | Public read sanitized CMS/tracking; Admin/Super Admin write |
| 12 | `wishlists` | `uid` UUID PK, `product_ids` JSONB, `updated_at` | Owner (`auth.uid() = uid`) only |
| 13 | `site_analytics_events` | `id` BIGSERIAL PK, `visitor_id`, `session_id`, `event_type` (`page_view` / `session_start`), `path`, `created_at` | Server insert; Admin read |
| 14 | `payment_transactions` | `id` UUID PK, `order_id`, `order_number`, `gateway`, `tran_id`, `val_id`, `amount_bdt`, `currency`, `status`, `raw_payload` JSONB, `created_at` | Server Service Role & Admin read |
| 15 | `email_logs` | `id` UUID PK, `order_number`, `template`, `recipient`, `provider`, `status`, `provider_message_id`, `attempts`, `last_error`, `created_at` | Server Service Role & Admin read |
| 16 | `media_assets` | `id` UUID PK, `bucket`, `object_path`, `public_url`, `mime_type`, `byte_size`, `width`, `height`, `uploaded_by`, `created_at` | Admin & Service Role |

### 7.3 JSONB Model Contracts
- **`ProductVariant` (`products.variants[]`):** `{ id, labelBn, labelEn, sku, stock, priceDeltaBDT?, size?, color?, colorBn?, colorHex? }`
- **`ProductColorOption` (`products.color_options[]`):** `{ name, nameBn?, hex?, images?: string[] }`
- **`OrderItem` (`orders.items[]`):** `{ productId, variantId, titleBn, titleEn, variantLabel, color?, colorBn?, colorHex?, size?, sku, unitPriceBDT, quantity }`
- **`SiteCMSConfig` (`site_settings['cms']`):** Brand identity (`brandNameEn/Bn`, `logoText`, `logoImageUrl`, `taglineEn/Bn`), `announcementBn/En`, Hero & Featured copy, `dhakaDeliveryFee`, `outsideDhakaDeliveryFee`, `freeShippingThreshold`, `socialLinks`, `paymentConfig` (5 methods: `cod`, `bkash`, `nagad`, `rocket`, `card` with per-method flags, numbers, bilingual instructions), and `pages` (`about`, `shippingPolicy`, `returnsPolicy`, `contact*`, `privacy`, `terms`, `faqItems[]`).

### 7.4 Authoritative SQL Functions & RPCs (12 Functions)

| # | Function Name | Role / Caller | Responsibility |
| :---: | :--- | :--- | :--- |
| 1 | `is_appx_admin()` | RLS Helper (`SECURITY DEFINER`) | Verifies current `auth.uid()` exists in `public.admins` |
| 2 | `is_appx_super_admin()` | RLS Helper (`SECURITY DEFINER`) | Verifies current `auth.uid()` has `role = 'super_admin'` |
| 3 | `check_appx_foundation_health()` | `service_role` | Read-only schema, table, and RPC integrity check |
| 4 | `initialize_first_super_admin(p_uid, p_expected_email)` | `service_role` | Exclusively locks `admins`, verifies confirmed email, inserts founding `super_admin` |
| 5 | `manage_admin_account(p_action, ...)` | `super_admin` | Adds, promotes, demotes, or deletes admin rows; blocks removing final `super_admin` |
| 6 | `save_product_atomic(...)` | `service_role` / `admin` | Atomic product upsert + variant row sync into `product_stock` |
| 7 | `place_order_atomic(...)` | `service_role` | Validates live stock, computes discounts/delivery/totals server-side, decrements inventory, inserts order |
| 8 | `get_analytics_summary(p_from, p_to)` | `service_role` | Aggregates visitors, sessions, and page views (lifetime + today) |
| 9 | `get_admin_order_analytics(p_from, p_to)` | `service_role` | Aggregates revenue, discounts, daily revenue series, top products, status counts |
| 10 | `sync_order_tracking_from_orders()` | DB Trigger | Propagates safe order status/summary updates to `order_tracking` |
| 11 | `touch_updated_at()` | DB Trigger | Updates `updated_at = now()` cleanly with pinned `search_path` |
| 12 | `reconcile_inventory` / Health Helpers | `service_role` | Reconciles `products.variants` stock fields with `product_stock` |

---

## 8. Edge Worker API Contract & Security Matrix

| Endpoint | Method | Gate / Auth | Function |
| :--- | :---: | :--- | :--- |
| `/api/health` | `GET` | Public | Worker & DB readiness probe |
| `/api/storefront` | `GET` | Public (Edge Cached) | Returns active catalog, stock, published promos, sanitized CMS & tracking |
| `/api/storefront/purge` | `POST` | `admin` / `super_admin` | Invalidates cached storefront snapshot |
| `/api/promo/validate` | `POST` | Public (Rate Limited) | Checks promo validity, dates, min order, usage cap, discount BDT |
| `/api/orders/place` | `POST` | Turnstile + Optional JWT | Computes totals server-side -> `place_order_atomic` -> emails -> Meta CAPI |
| `/api/orders/track` | `POST` | Order # + Phone Match | Returns sanitized `OrderTrackingSummary` |
| `/api/orders/invoice` | `POST` | Order # + Phone Match | Generates & streams `%PDF-1.4` commercial invoice |
| `/api/orders/payment-proof` | `POST` | Order Owner / Phone | Magic-byte checks & stores receipt in private bucket |
| `/api/orders/:num/payment-proof` | `GET` | Owner / Phone / Admin | Returns short-lived signed proof image URL |
| `/api/support/ticket` | `POST` | Turnstile | Inserts contact/wholesale ticket into `support_tickets` |
| `/api/analytics/track` & `summary` | `POST` / `GET` | Public / Admin | First-party page view & session counters |
| `/api/tracking/meta-capi` | `POST` | Public (Rate Limited) | Dispatches server Conversions API events with `event_id` deduplication |
| `/api/payments/sslcommerz/*` | `POST` / `GET` | Gateway Callback | Initiates & verifies gateway payment success/fail/cancel/IPN |
| `/api/agent-b` | `POST` | Public (Rate Limited) | Storefront concierge grounded in catalog, active payment methods & tracking |
| `/api/agent-a` | `POST` | `super_admin` JWT | Natural-language CMS/catalog/stock/SEO command assistant |
| `/api/admin/verify` | `GET` | Valid JWT | Confirms `admin` or `super_admin` role in DB |
| `/api/admin/bootstrap-super-admin` | `POST` | JWT + Env Match | One-time initialization of first `super_admin` when `admins` is empty |
| `/api/admin/orders`, `customers`, `tickets` | `GET` | `admin` / `super_admin` | Paged operational inbox & CRM datasets |
| `/api/admin/analytics-report` | `GET` | `admin` / `super_admin` | Order KPIs + today status metrics for Daily Summary card |
| `/api/admin/orders/status`, `tickets/status` | `POST` | `admin` / `super_admin` | Updates fulfillment/payment/ticket status & fires emails |
| `/api/admin/orders/:num/invoice` | `GET` | `admin` / `super_admin` | Admin `%PDF-1.4` commercial invoice download |
| `/api/admin/cms`, `categories*`, `products*`, `promo-*` | `POST` / `DELETE` | `admin` / `super_admin` | Mutates CMS, catalog (`save_product_atomic`), and promos |
| `/api/admin/media/upload` | `POST` | `admin` / `super_admin` | Magic-byte verified upload (`PNG`/`JPEG`/`WebP`/`GIF` only) |
| `/api/admin/integrations`, `email-logs` | `POST` / `GET` | `super_admin` / `admin` | Payment/tracking setup & transactional email delivery logs |
| `/sitemap.xml`, `/robots.txt` | `GET` | Public | Dynamic SEO sitemap & staging `Disallow` handling |

---

## 9. Solution Completeness Checklist

- [ ] **Storefront & Bilingual UX:** Home, Shop multi-filter, Collections, Wishlist sync, Product modal, `EN`/`BN` toggle, 3 switchable palettes.
- [ ] **Checkout & 2.5D Payments:** 5 equal side-by-side 2.5D tiles (`COD`, `bKash`, `Nagad`, `Rocket`, `Bank/Card`), active forward lift, disabled grayscale state, promo validation, Turnstile, private proof upload.
- [ ] **Permanent Luxury Commercial Invoice:** `#FAF6EC` cream parchment, double gold border, corner scrollwork, centered crest, identical in browser print and `/api/orders/invoice` PDF.
- [ ] **Tracking & Customer Portal:** `/track` order + phone lookup timeline + `/account` profile, order history, wishlist sync, invoice download.
- [ ] **Admin CMS Gate & RBAC:** Centered `"Admin CMS"` login with zero DB vendor/SQL text; `admin` limited to Tabs 01–05; `super_admin` accesses Tabs 01–10.
- [ ] **Lower-Left Daily Summary Card:** Displays `Orders`, `Total Confirmed`, `Delivery Pending`, `Delivery Done`, `Cancelled`, `Today's Total Sell`, with 4s subtle nudge animation and auto-sync on order status updates.
- [ ] **All 10 CMS Tabs Operational:** Orders/Inbox, Analytics, Site/Logo/FAQ CMS, Categories/Products (atomic stock), Promo Codes & Funnels, Payment Config, Tracking/GA4/CAPI, SEO Audit, Admin Roles RBAC, AI Studio (`Agent A` + `Agent B`).
- [ ] **Production Readiness:** Zero `VITE_*` secret leaks, migrations green, TypeScript lint/tests/build/Worker dry-run passing.

---

## 10. AI Execution Protocol — Generating a New Brand App from AppX

When supplied with this manual plus a user's **Brand Name**, **Logo/Theme Palette**, **Currency/Delivery Zones**, and **Product List**, execute strictly in this order:

1. **Brand Parameter Substitution:**
   - Replace `AppX` / `appx` with the target brand slug (`brandx`), updating titles, semantic CSS tokens (`--brandx-*`), order number prefix (`BRANDX-YYYY-NNNNN`), invoice branding, and storage bucket names (`brandx-media`, `brandx-payment-proofs`).
   - Do **NOT** alter the 16-table schema structure, RLS boundaries, RBAC tab split, or server-authoritative API architecture.
2. **Database Schema & Migrations:**
   - Emit idempotent SQL migrations creating all 16 tables, 12 functions/RPCs, triggers, and `REVOKE`/`GRANT` rules.
3. **Catalog & CMS Seed Mapping:**
   - Populate `DEFAULT_CATEGORIES`, `DEFAULT_PRODUCTS`, and `DEFAULT_CMS` cleanly from the supplied product list with bilingual fields and per-variant stock entries.
4. **Edge Worker Backend:**
   - Build all routes in **Section 8**, enforcing Turnstile, rate limiting, `place_order_atomic`, magic-byte uploads, `%PDF-1.4` commercial invoice generation matching **Section 3.3**, and server LLM proxies.
5. **Frontend Storefront & Admin CMS:**
   - Build all routes in **Section 4.1**, the 5-card 2.5D payment grid (**Section 3.2**), permanent commercial invoice (**Section 3.3**), centered brand-neutral Admin login, compact full-width 10-tab CMS workspace, and animated lower-left **Daily Summary** card (**Section 3.4 & 6**).
6. **Pre-Delivery Verification Gate:**
   - Run TypeScript typechecking, unit tests (RBAC, atomic inventory, PDF validity, SQL balance, zero secret leaks), production build, and Worker deployment dry-run before returning the finished app.
