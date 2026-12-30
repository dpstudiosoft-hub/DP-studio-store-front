# Missing CMS Features & Parity Implementation Guide — DP Fashion

**Target Repo:** `https://github.com/dpstudiosoft-hub/DP-studio-store-front`  
**Purpose:** Bring DP Fashion's **Admin CMS panel, supporting storefront helpers, and backend payment/notification workflows** to full functional and layout parity with the reference standard — **while strictly keeping DP Fashion's own branding, colors, themes, single-category catalog, and hidden multi-layout add-on unchanged.**

> **Pre-flight note:** Supabase migrations and Cloudflare Worker secrets are already confirmed live/configured in the DP Fashion environment. Do **not** alter existing DB schema migrations unless an endpoint strictly requires a column check.

---

## 1. Strict Guardrails (Do NOT Break These)

1. **Keep DP Fashion's Original Colors, Themes & Brand Identity:**
   - Preserve DP Fashion's own palette (`jade-mist` / `cerulean-amber` / `classic-gold`), typography feel, logo, domain, copy, and single-category catalog structure.
   - Never introduce another brand's name, colors, logo, assets, `localStorage` key prefix, or hardcoded 3-category logic.
2. **Keep the Multi-Layout Engine HIDDEN:**
   - The multi-layout storefront switcher (`editorial`, `minimal`, `atelier` / `v1–v4`) is a **paid add-on product**.
   - Keep it wrapped in `className="hidden"` under **Tab 04 → Layout** (matching `docs/HIDDEN_FEATURES.md`). Do **not** expose or port visible multi-layout preset cards.
3. **Preserve DP Fashion's Modular Split:**
   - Keep DP Fashion's clean extracted modules (`AdminOrdersSection`, `AdminPromoSection`, `AdminTrackingSection`, `AdminHeroCmsPanel`, `AdminAiProviderCard`, `AdminPromoReelBuilder`) — add/upgrade the missing features into them instead of collapsing everything back into one giant file.
4. **Zero Extra Numbering / Zero Unrequested Changes:**
   - Do not add artificial numbering prefixes (`01`, `1A`, `Step 1`, etc.) to visible UI labels.
5. **Safe Integration Rule:**
   - Never copy a component file without also porting its matching TypeScript interfaces, helper utilities, API routes, and CSS semantic tokens (`dp-*`).

---

## 2. Admin CMS Panel Parity (All 13 Tabs)

### A. Exact 13-Tab Order & Visibility
Reorder tabs in `src/components/AdminPortal.tsx` so the navigation sequence matches the reference standard (`clients` moved right before `logs`):

| # | Tab ID | EN Label | BN Label | Access |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `orders` | Orders & Inbox | অর্ডার ও ইনবক্স | All Admins (count excludes `red` review orders) |
| 2 | `review` | Review & Action | রিভিউ ও অ্যাকশন | All Admins (glow alert badge when `reviewAlertCount > 0`) |
| 3 | `analytics` | Analytics & Reports | অ্যানালিটিক্স | All Admins |
| 4 | `cms` | Site, Logo & CMS | সাইট ও লোগো CMS | All Admins |
| 5 | `catalog` | Categories & Products | ক্যাটাগরি ও প্রোডাক্ট | All Admins (`products.length` count) |
| 6 | `promo` | Promo Codes & Funnels | প্রমো ও ফানেল | All Admins (`promoCodes.length + promoPages.length`) |
| 7 | `payments` | Payment Config | পেমেন্ট কনফিগ | Super Admin only |
| 8 | `tracking` | Tracking, GA4 & CAPI | ট্র্যাকিং, GA4 ও CAPI | Super Admin only |
| 9 | `seo` | SEO & Search Console | SEO ও সাইটম্যাপ | Super Admin only |
| 10 | `admins` | Admin Roles & RBAC | অ্যাডমিন ভূমিকা | Super Admin only (`adminAccounts.length`) |
| 11 | `ai` | AI & Agents | AI ও এজেন্ট | Super Admin only |
| 12 | `clients` | Clients & Purchase History | ক্লায়েন্ট ও ক্রয় ইতিহাস | All Admins |
| 13 | `logs` | System Logs & Traffic | সিস্টেম লগ ও ট্রাফিক | Super Admin only |

*(DP Fashion currently places `clients` at position #3 instead of #12.)*

---

### B. Add `AdminCatalogBoxFlow` (Guided Progressive Catalog Flow)
**Missing File:** `src/components/admin/AdminCatalogBoxFlow.tsx`

Currently, DP Fashion edits categories, subcategories, and products inline inside `AdminPortal.tsx`. Add the progressive 3-stage boxed workflow inside the **Categories & Products (`catalog`)** tab:

- **Stage 1 — Category Choice Grid:**
  - Box 1: `+ Add New Category` (opens inline New Category form when selected).
  - Boxes 2..N: Existing categories showing name, product count, and inline Edit/Select actions.
  - Core signature categories allow editing name/description/image, but **cannot be deleted** (display clear protected-rule notice).
- **Stage 2 — Subcategory Row (unlocked only after selecting an existing category):**
  - `+ Add New Subcategory` box (`'__new__'`).
  - `General / Direct Products` bucket (`'__none__'`) listing count of products with no `subcategoryId`.
  - Existing subcategory boxes scoped strictly to the locked category, each with **Delete subcategory & products inside** confirmation action (cascade delete).
  - Inline edit form for the active category or subcategory (supporting `CategoryDraftFields`).
- **Stage 3 — Scoped Product Choice Boxes:**
  - `+ Add New Product` box scoped to the selected category/subcategory.
  - Grid of existing products in that exact scope; clicking loads the product editor form.
  - Empty-state hint when a subcategory has no products yet.

---

### C. Upgrade `AdminFontImporterCard` → Multi-Role `AdminTypographyCard`
**Missing Files:** `src/components/admin/AdminTypographyCard.tsx` + `src/lib/typography.ts`

DP Fashion currently only supports basic `heading` and `body` font uploads with preview/confirm. Upgrade to the full multi-role typography manager:

- **5 Configurable Typography Roles (`TypographyRole`):**
  - `logo` — Logo Wordmark
  - `heading` — Headings (H1 / H2 / H3)
  - `body` — Body & General UI
  - `nav` — Navigation Menu
  - `product` — Product Titles & Cards
- **Language Scope (`FontLanguageScope`):** `both` (বাংলা + English), `bn` (Bengali only), `en` (English only).
- **Built-In Presets + Custom Uploads:**
  - Search/pick from `BUILTIN_FONT_PRESETS` filtered by language scope.
  - Upload custom font files (`.woff2`, `.woff`, `.ttf`, `.otf`) via `uploadFontToStorage` + `validateFontUploadFile`.
  - Derive safe font family name via `sanitizeFontFamilyName` and validate URL via `isSafeFontUrl`.
- **Explicit Staging & Confirmation Gate:**
  - Any preset change or uploaded font enters `pendingConfirm` state showing a plain summary (`Apply "<font>" to <role> (<lang>)?`).
  - User must click **Confirm** to stage into `cms.typographyConfig` (or **Cancel** to discard), then click **Save & Publish CMS** to go live.
  - Display an overview of the currently active font per role with delete option for custom fonts.
- **Runtime Helper (`src/lib/typography.ts`):**
  - Exports `FontPresetOption`, `BUILTIN_FONT_PRESETS`, `DEFAULT_TYPOGRAPHY_ROLES`, `sanitizeFontFamilyName`, `isSafeFontUrl`, and `buildTypographyRuntimeCss(config)`.
  - Preserve DP Fashion's existing `cms.typography` fallback so already-saved fonts never break.

---

### D. Add Product Showcase Video Upload in Catalog Editor
**Missing Feature in:** `src/components/AdminPortal.tsx` (`catalog` tab product form)

Add per-product promotional video support:
- State: `prodPromoVideoUrl` + `uploadingVideo`.
- Upload handler calling `uploadVideoToStorage(file, 'products')` (MP4 / WebM, **Max 15 MB**).
- Also allow pasting a direct URL validated with `isSafeMediaUrl(trimmedVideoUrl)`.
- Inline `<video>` preview when a valid URL is set, plus a **Clear Video** button.
- Show optional compression/size advice using `assessVideoCompressionAdvice(file)` from `src/lib/mediaCompression.ts`.
- Persist as `promoVideoUrl` on the product payload (and reset on form clear/edit).
- Support `promoVideoCaptionBn` / `promoVideoCaptionEn` on promo pages.

---

### E. Tab 04 (`cms`) Sticky Sub-Nav, 7 Boxes & Hero Badge Parity
**Update in:** `src/components/AdminPortal.tsx` + `src/components/admin/AdminHeroCmsPanel.tsx`

- **Sticky Compact Per-Page Navigator** at the top of Tab 04 with:
  - Filters: `All`, `Global`, `Home`, `About`, `Contact & Policies`, `FAQ`, `Layout` (**keep layout preset switcher hidden!**), `Fonts`.
  - Right-side actions: **Preview** (draft preview if wired) and **Save & Publish**.
- **7 Structured CMS Boxes:**
  1. **Global (Site-Wide):** Brand identity, tagline, crest logo override + upload preview, header/footer contact details, announcement/marquee strip.
  2. **Home:** Hero mode (`static` / `slideshow` / `video`), hero video URL, up to **10 slideshow images** with **3–5s** rotation interval + up/down reordering (keep DP Fashion's reorder buttons!), rotating logo badge toggle (`heroShowLogoBadge`), and **Hero Offer Badge** controls (`56–180px`, default `96px`, `enabled`, `imageUrl`, `removeBg` auto solid-background removal via `removeBadgeBackground`, `textBn`, `textEn`, `bgColor`, `linkUrl`).
  3. **About:** Structured brand story sections and showcase cards matching DP Fashion's `/about` page.
  4. **Contact & Policies:** Shipping, returns, privacy, terms, and contact details.
  5. **FAQ:** Add/edit/remove bilingual FAQ items (`faq-<timestamp>`).
  6. **Layout & Palette:** Keep DP Fashion's own color palette selector (`jade-mist`, `cerulean-amber`, `classic-gold`); keep the **multi-layout engine switcher hidden (`className="hidden"`)**.
  7. **Typography & Fonts:** Render the new `AdminTypographyCard` here.

---

### F. Tab 06 (`promo`), Tab 11 (`ai`) & Cross-Tab UX Parity
Verify and align these exact behaviors across the remaining tabs:

- **Tab 06 (`promo`):** Keep `AdminCategoryDiscountsCard` (`stack`, `best_only`, `category_only`, `promo_only` + max cap BDT) and `AdminLoyaltySettingsCard` (editable loyalty tiers/rules/cycle reset) wired to `handleSaveCms` with revision snapshot labels.
- **Tab 11 (`ai`) — Full `AdminAgentSection` + `DraftReviewModal` Parity:**
  - Clean **AI & Agents Landing Hub** with live daily **Customer Service chat count & limit** badge (`CustomerServiceDailyStatsView` / `cs_daily_stats`) — **NO Developer button**.
  - Dual-pipeline 3-slot Failover Bars via DP Fashion's `AdminAiProviderCard` (`workers_ai` strictly excluded from Store Manager; independent cooldowns & wall-clock budgets).
  - **Full-Width Store Manager Studio** (no cramped 60/40 split), in-chat photo upload, deterministic fast paths, and `prepare_product_draft` (anti-hallucination + duplicate-slug guard + DB readback `verifiedSaved`).
  - **Locked `DraftReviewModal`:** Outside-click does **not** close it; `×` / `Esc` keeps the Active Draft Bar intact; clears active draft post-save; populates `sku` on variants; missing-fields checklist; two-tier Undo/Redo; real storefront preview.
  - Keep DP Fashion's standalone **`AdminPromoReelBuilder`** (540×960, 15 fps / 450 kbps `.webm` slide reel maker).
- **Tab 01 (`orders`) & KPI Polish:**
  - Continuous gentle left-right hop animation on the **Pending Orders KPI card** whenever pending count `> 0`.
  - Keep 7-state lifecycle, `Payment Received` COD settlement, `Return to Sender` stock restoration, daily settlement strip, `History / Settled & Returned` filter, and DOM-reliable CSV exports (`Export Page CSV` + `Export All CSV`).
- **Tab 02 (`review`), Tab 12 (`clients`), Tab 13 (`logs`):**
  - Auto-yellow risk flag at `>= 2` returns/failed deliveries, manual red/green overrides, and `errors` multi-table filter + diagnostic JSON/CSV export in System Logs.

---

## 3. Missing Storefront Components & Client Helpers

Port these utilities and components adapted strictly to **DP Fashion's colors/classes (`dp-*`) and `dp_*` localStorage keys**:

| Missing File in DP Fashion | Purpose / Key Exports |
| :--- | :--- |
| `src/lib/typography.ts` | `FontPresetOption`, `BUILTIN_FONT_PRESETS`, `DEFAULT_TYPOGRAPHY_ROLES`, `sanitizeFontFamilyName`, `isSafeFontUrl`, `buildTypographyRuntimeCss` |
| `src/lib/riskEngine.ts` | `CustomerRiskFlag` (`none`/`yellow`/`red`/`green`), `CustomerRiskOverride`, `ReviewDecisionAction`, `ComputedCustomerRisk`, `normalizeCustomerRiskKey`, `isOrderSuccessful`, `isOrderReturnOrFailed`, `isOrderSpecificallyReturned`, `computeCustomerRisk`, `shouldRouteOrderToReview`, local flag/decision storage helpers *(rename storage keys to `dp_customer_risk_flags_v1` & `dp_order_review_decisions_v1`)* |
| `src/lib/mediaCompression.ts` | `CompressionProfile` (`product`/`hero`/`category`/`logo`/`promo`/`site`), `CompressionResult`, `formatBytesCompact`, `computeScaledDimensions`, `assessVideoCompressionAdvice`, `computeColorDistance`, `removeBadgeBackground` |
| `src/lib/errorReporter.ts` | `AppErrorNotice`, `publishAppError(rawMessage, source)`, `subscribeAppErrors(listener)` (for centralized non-blocking top banner errors) |
| `src/components/BrowserPermissionsPrompt.tsx` | Clean permission prompt component (microphone / notifications) for Store Manager dictation and order alerts |
| `src/components/CategoryIcon.tsx` | `getCategoryIconKind` + `CategoryIcon` for consistent category chip/menu iconography |
| `src/components/VariableFontLogo.tsx` | `VariableFontLogo` supporting custom uploaded/selected `logo` typography role |

**Do NOT port:**
- Any multi-layout theme folders (`src/layouts/*`) or showcase layout files (multi-layout engine stays hidden add-on).
- Any foreign brand images, logo files, or color hexes.

---

## 4. Missing Backend Worker Modules & API Routes

If DP Fashion relies on direct MFS callbacks, admin payment verification/refunds, or standalone transactional SMS/order alerts beyond what its current adapters provide, port these Worker modules & routes into `workers/` (adapting brand strings & env bindings to DP Fashion):

### A. Direct Payment Gateway Modules & Callbacks
- **`workers/payments/bkash.ts`:** `getBkashConfigStatus`, `initiateBkashSession`, `handleBkashCallback`, `refundBkashPayment`
- **`workers/payments/nagad.ts`:** `getNagadConfigStatus`, `encryptNagadPayload`, `signNagadPayload`, `decryptNagadSensitiveData`, `initiateNagadSession`, `handleNagadCallback`
- **`workers/payments/rocket.ts`:** `getRocketConfigStatus`, `initiateRocketSession`, `handleRocketCallback`
- **Register callback routes in `workers/index.ts`:**
  - `GET | POST /api/payments/bkash/callback`
  - `GET | POST /api/payments/nagad/callback`
  - `GET | POST /api/payments/rocket/callback`

*(Keep DP Fashion's existing `sslcommerzAdapter`, `directMerchantAdapter`, and `manualMfsAdapter` intact so nothing currently working regresses.)*

### B. Admin Payment Operations Routes
Add in `workers/adminApi.ts` (Super Admin RBAC protected):
- `GET /api/admin/payments/transactions` — list gateway transaction ledger
- `POST /api/admin/payments/verify` — verify a pending payment transaction against the gateway
- `POST /api/admin/payments/refund` — execute and log a gateway refund

### C. SMS, Order Alerts & Config Resolution Services
- **`workers/smsService.ts`:** `SmsTemplateKey`, `SmsDispatchResult`, `SmsConfigStatus`, `normalizeBangladeshPhone`, `getSmsConfigStatus`, `renderOrderSmsText`, `dispatchTransactionalSms`
- **`workers/orderNotifications.ts`:** `OrderAlertChannelResult`, `OrderAlertDispatchSummary`, `cleanAlertRecipients`, `formatOrderAlertMessage`, `dispatchNewOrderAlerts`
- **`workers/configResolver.ts`:** `resolveWorkerEnvWithSupabase` (merges runtime env bindings with DB-stored config safely)

*(Wire into DP Fashion's existing `notificationService.ts` / `emailService.ts` without duplicating notifications on order creation.)*

### D. Admin Auth Cache & Customer Route Alignment
- Ensure admin auth cache keys use **DP Fashion's own internal hostname** (never another brand's domain).
- Keep DP Fashion's `/api/admin/customers/risk-flag` route working while supporting any `/api/admin/customers/*` sub-routes needed by the upgraded `riskEngine.ts` and `AdminClientsSection`.

---

## 5. Ready-to-Paste Prompt for DP Fashion Repo

Copy and paste this into your **DP-studio-store-front** session alongside this file:

```text
Implement every missing CMS feature, helper utility, and backend route listed in
`Missing CMS feature.md`.

STRICT RULES:
1. Keep DP Fashion's own colors, themes, logo, copy, and single-category catalog untouched.
2. Keep the multi-layout engine HIDDEN (`className="hidden"` in Tab 04 per `docs/HIDDEN_FEATURES.md`).
3. Do NOT touch existing Supabase migrations or remove DP Fashion's working adapters (`AdminOrdersSection`, `AdminPromoSection`, `AdminTrackingSection`, `AdminHeroCmsPanel`, `AdminAiProviderCard`, `AdminPromoReelBuilder`, `sslcommerzAdapter`, `directMerchantAdapter`, `manualMfsAdapter`).
4. Do NOT use any foreign brand names, colors, domains, or `localStorage` prefixes — use `dp_*` keys and DP Fashion semantic tokens (`dp-*`).
5. Port matching types/props/helpers alongside every component so no broken imports occur.
6. Run `npm run lint`, `npm test`, and `npm run build` before finishing.
7. Return a PASS / FAIL checklist covering every item in Section 6 with exact file paths.
```

---

## 6. Verification Checklist (Pass / Fail)

- [ ] **Guardrail:** DP Fashion colors, palettes, logo, and single-category structure unchanged
- [ ] **Guardrail:** Multi-layout switcher remains **hidden** (`className="hidden"`) in Tab 04
- [ ] **Guardrail:** Zero foreign brand names, domains, or `localStorage` prefixes anywhere
- [ ] **Tab Order:** All 13 admin tabs present with `clients` at position #12 (before `logs`)
- [ ] **Tab 04 (`cms`):** Sticky compact navigator (`All`, `Global`, `Home`, `About`, `Contact & Policies`, `FAQ`, `Layout`, `Fonts`) + Preview & Save buttons
- [ ] **Tab 04 (`home`):** Hero Offer Badge (`56–180px`, default `96px`, auto solid-background removal via `removeBadgeBackground`) + up to 10 reorderable slides + `heroShowLogoBadge` toggle
- [ ] **Tab 04 (`typography`):** `AdminTypographyCard` with 5 roles (`logo`, `heading`, `body`, `nav`, `product`), language scopes (`both`/`bn`/`en`), custom font upload, and **Confirm/Cancel** staging gate
- [ ] **Tab 05 (`catalog`):** `AdminCatalogBoxFlow` progressive 3-stage box flow, protected core category rule, direct products bucket (`__none__`), and cascade delete confirmation for subcategories/products
- [ ] **Tab 05 (`catalog`):** Product Showcase Video upload (MP4/WebM, max 15 MB, URL validation, inline preview, Clear Video) persisted as `promoVideoUrl`
- [ ] **Tab 06 (`promo`):** `AdminCategoryDiscountsCard` + `AdminLoyaltySettingsCard` parity verified
- [ ] **Tab 11 (`ai`):** Clean Hub with live `cs_daily_stats` badge (no Developer button), Full-Width Studio, `DraftReviewModal` (outside-click locked, Undo/Redo, clears post-save, variant `sku`, `verifiedSaved` DB readback), `AdminPromoReelBuilder` working
- [ ] **Tab 01 (`orders`):** Pending Orders KPI gentle left-right hop when `> 0`, CSV exports, daily settlement & RTS strip
- [ ] **Helpers:** `typography.ts`, `riskEngine.ts` (`dp_*` keys), `mediaCompression.ts`, `errorReporter.ts` added & wired
- [ ] **Components:** `BrowserPermissionsPrompt.tsx`, `CategoryIcon.tsx`, `VariableFontLogo.tsx` added & styled with DP Fashion tokens
- [ ] **Workers Payments:** `bkash.ts`, `nagad.ts`, `rocket.ts` + `/api/payments/{bkash,nagad,rocket}/callback` added without breaking existing adapters
- [ ] **Workers Admin Payments:** `GET /api/admin/payments/transactions`, `POST /api/admin/payments/verify`, `POST /api/admin/payments/refund` protected by Super Admin RBAC
- [ ] **Workers Messaging & Config:** `smsService.ts`, `orderNotifications.ts`, `configResolver.ts` added without duplicate notifications
- [ ] **Quality Gate:** `npm run lint`, `npm test`, and `npm run build` all pass cleanly
