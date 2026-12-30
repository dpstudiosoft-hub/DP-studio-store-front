# Phase 3 — Storefront UI, Card Symmetry, Table Alignment, Zero-Numbering, Spacing & Single-Category Adaptation

> **MOST CRITICAL RULE — READ FIRST:**
> **Keep DP Studio's OWN design philosophy** — its own layout aesthetic, color palette, typography pairing, logo, hero vibe, and brand imagery. Do **NOT** recolor DP Studio into another brand's palette!
> **DO** implement **100%** of the exact **geometric symmetry, spacing, alignment, empty-gap removal, clean-label, mobile clearance, table alignment, and micro-interaction safeguards** below.

---

## 1. Unified Symmetrical Product Card (`StorefrontProductCard.tsx`)
Use **ONE** single reusable product card component across **ALL** product grids (Featured Products, Special Offers, Shop Catalog, Wishlist). Never allow divergent heights or mixed image ratios!

### Exact Fixed-Slot Geometry (Use DP Studio's Own Theme Colors)
1. **Image Container:** Uniform **`aspect-[4/5]`** across **both mobile & desktop** (never mix `4:3` on mobile vs `4:5` on desktop!). Top-right Wishlist heart button (`w-8 h-8 sm:w-9 sm:h-9 rounded-full`). **NO floating corner discount stickers** blocking the photo!
2. **Row 1 — Category + Stock Header:** Fixed **`h-4 flex items-center justify-between gap-2 text-[10px] sm:text-[11px]`**. Category uses `truncate min-w-0`. Stock status uses `shrink-0 whitespace-nowrap`. Never wrap, never show trailing middots, never put `-XX%` here!
3. **Row 2 — Product Title:** Fixed **2-line height** (`line-clamp-2 min-h-[2.25rem] sm:min-h-[3.05rem] leading-[1.35]`).
4. **Desktop Subtitle Slot:** Reserved 1-line height (`hidden sm:block text-xs truncate h-4`) — stays cleanly empty when subtitle is blank so adjacent cards align horizontally!
5. **Row 3 — Reserved Color Swatch Slot:** Fixed **`h-6 sm:h-7 flex items-center gap-1.5`** — **stays cleanly blank when a product has no colors**, keeping every card row in the grid perfectly level!
6. **Row 4 — Bottom Price + Inline Discount Row:** `mt-auto pt-2.5 sm:pt-3 border-t` + **`flex items-center justify-between gap-1.5 min-h-[24px]`**. Price & crossed-out Compare Price on the left (`tabular-nums whitespace-nowrap`). Inline **`-{discount}%`** badge placed consistently on the right inside this row (never floating on the image!).
7. **Row 5 — Full-Width CTA Button:** Identical **`w-full h-9 sm:h-10 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center whitespace-nowrap`**.
8. **Parent Article:** `h-full flex flex-col justify-between overflow-hidden rounded-xl sm:rounded-2xl` so every card in a row stretches to identical height.

---

## 2. Zero-Numbering & Clean Prefix Rule (ZERO EXCEPTIONS)
Remove **ALL** display-only sequential numbering prefixes and stray dots across the ENTIRE app (Storefront + Admin CMS):
- NO `01`, `01.`, `01 ·`, `02 ·`, `#01` prefixes on cards, sections, lookbooks, tables, or checkout headers
- NO `Look 01`, `Drop 01`, `Work 01`, `Plate I`, `Plate 01 / 03` stamps
- NO `01`–`13` on Admin sidebar tabs
- NO `All (01–07)`, `01 ·`–`07 ·` on CMS sub-tabs
- NO `1A`–`4B`, `Box 01B`, `Tab 06`, `Typography 07` on CMS section/box headers
- NO `Step 1`–`3` / `ধাপ ১`–`৩` prefixes in Catalog flow or Smart Filter
- NO `V1`–`V4` / `Version 1`–`4` / `ভার্সন ১`–`৪` display labels on layout selectors or hero badges
- NO `(count)` beside the Shop page heading
- NO leading **`'· '`** dot before level-2 subcategory filter pills (`sub.level === 2 ? '· ' : ''` → remove completely!)

Keep strictly clean, natural descriptive labels. Zero backend ID/route changes needed!

---

## 3. Header, Top Announcement Strip & Symmetrical Bottom FABs
1. **Top Announcement Utility Bar:**
   - When the announcement is dismissed, **DO NOT** render a redundant fallback brand name string that wraps into 2 lines above the logo!
   - Active announcement text MUST have **`whitespace-nowrap`** (single clean line).
2. **Floating Rounded Translucent Sticky Header:**
   - Wrapper: `sticky top-2 sm:top-3 px-2.5 sm:px-6`
   - Bar: `max-w-[1440px] mx-auto rounded-2xl sm:rounded-3xl border backdrop-blur-xl overflow-hidden` with subtle translucent alpha (`/86` across palettes) and compact `h-14 md:h-16` row height.
3. **Symmetrical Bottom Floating Action Buttons (FABs):**
   - Left B2B / Wholesale FAB (`fixed bottom-4 left-4 sm:bottom-5 sm:left-5 z-30`) and Right Customer Service FAB (`fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-40`) MUST share identical proportions: **`h-11 px-4 rounded-full text-xs whitespace-nowrap`**!
   - **Hide Customer Service FAB completely inside `/admin`** (`route !== 'admin'`).
4. **Mobile Floating-Button Clearance (MANDATORY):**
   - Every main storefront page wrapper MUST have **`pb-28 sm:pb-16`** bottom padding so floating bottom pills **NEVER** overlap footer links, captions, or form buttons on mobile phones!

---

## 4. Table Alignment & Numeric Consistency Rules
Every table across **Customer Portal, Invoice, Order Tracking, and Admin CMS** MUST obey:
- **Horizontal Scroll Safety:** Wrap every data table in `overflow-x-auto` so mobile viewports never overflow horizontally.
- **Numeric & Currency Columns:** Apply **`font-variant-numeric: tabular-nums`** (`font-mono-num`) and **right-align (`text-right`)** prices, totals, stock counts, and KPI metrics so decimal digits line up vertically.
- **Text Columns:** Left-align (`text-left`) titles, customer names, notes, addresses; apply `min-w-0` / `truncate` where appropriate.
- **Status / Date / Action Columns:** Apply **`whitespace-nowrap`** so badges, dates, and action buttons never wrap awkwardly onto 2 lines.
- **Consistent Header/Cell Padding:** Match `px-3 sm:px-4 py-2.5 sm:py-3` across both `<th>` and `<td>` with clean vertical centering (`align-middle`).
- **Clean Column Titles:** NO random numbers or suffixes inside table headers or table captions.

---

## 5. Single-Category Adaptation Rules (DP Studio Specific!)
Because DP Studio sells **1 product category** (unlike a 3-category store):
- Keep the underlying `categories` table & dynamic CMS engine intact so DP Studio can freely add subcategories/collections or expand later.
- **Do NOT hardcode** 3-category placeholders, shoe-size charts (`EU 36–45`), garment/stitched/unstitched labels, or cosmetics shade text unless DP Studio's actual single category needs them!
- **Smart Filter (Shop Page):** Minimized by default on both desktop & mobile. When expanded, show only relevant attribute filters (price range, subcategory/collection, color/variant if applicable, tags) tailored cleanly to DP Studio's single category — no empty or dead filter groups!
- **Home Featured Categories:** When there is only 1 active top-level category, render a clean balanced single-feature spotlight or its **subcategories/collections** evenly — **NO awkward 1-card-left / 2-empty-slots-right orphan grid!**
- **Hero & Category Icons:** Dynamic `CategoryIcon` with crisp fallback icon.

---

## 6. Empty-State & Loading Guardrails (Zero Fake Data Leakage)
- Outside explicit mock mode, initialize `categories`, `products`, and `promoPages` to **`[]`** (NEVER seed from `defaultSeed.ts` when live DB tables are empty!).
- Render clean, honest loading skeletons and empty-state notices on Shop/Featured/Offers/Promo views.
- Keep `AdminPortal.tsx` **`React.lazy` code-split** so shopper bundle stays light.

---

## 7. Fluid `/about` Showcase Grid & Resilient Photos
- Container: `max-w-[1440px] mx-auto px-4 sm:px-6 pb-28 sm:pb-16`
- Fluid 3-column grid: `lg:grid-cols-[minmax(240px,1fr)_minmax(0,2.15fr)_minmax(240px,1fr)]`, `gap-[clamp(1.25rem,2.4vw,2rem)]`, `space-y-[clamp(2.5rem,5vw,4.5rem)]`, card padding `p-[clamp(1.5rem,2.4vw,2.15rem)]`.
- Mobile reading order: focal imagery first → left card → right card.
- Row 1 center: interactive gallery switcher + thumbnails + prev/next + keyboard-accessible lightbox. Row 2 center: wide showroom photo with click-to-zoom lightbox.
- Wrap photos in `ResilientPhoto` (`referrerPolicy="no-referrer"`, styled fallback icon/label on error — zero broken-image icons).
- Zero corner `01.`–`04.` numbers, zero micro corner stamps, zero thumbnail number badges!

---

## 8. Interactive Offer Funnel (`/promo`, `/promo/:slug`)
- Interactive **color swatches** (switching preview images cleanly), **variant/size selectors**, **quantity stepper**, **live dynamic offer pricing** (`offerPriceBDT + priceDeltaBDT`), **stock count**, primary instant-order button passing chosen `(variantId, color, qty)`, and secondary **"View Details"** button opening `ProductDetailModal` at campaign pricing (`promoOfferPriceBDT`).

---

## 9. Bengali Typography Shaping & Fluid Type Scale
- **CRITICAL:** Add strictly zero letter-spacing for Bengali so conjuncts (যুক্তাক্ষর) never break:
  ```css
  html[lang="bn"] body,
  html[lang="bn"] h1,
  html[lang="bn"] h2,
  html[lang="bn"] h3,
  html[lang="bn"] h4,
  html[lang="bn"] p,
  html[lang="bn"] button,
  html[lang="bn"] a {
    letter-spacing: 0;
  }
  ```
- Body: `15px` mobile / `16px` desktop, `line-height: 1.75`. Headings: `text-wrap: balance`. Prose cap: `max-w-[62ch]`.
- Prices/KPIs/SKUs: `font-variant-numeric: tabular-nums`.
- Use semantic CSS custom properties (`--*-paper`, `--*-paper-elevated`, `--*-paper-muted`, `--*-ink`, `--*-ink-soft`, `--*-accent`, `--*-accent-deep`, `--*-accent-dark`, `--*-on-dark`, `--*-accent-ink`) so contrast holds across DP Studio's light/dark palettes (Admin locked to DP Studio's crisp readable theme).

---

## 10. Scroll Physics, Two-Layer Toasts & Social Parity
1. **Overscroll Flicker Fix:** Set `overscroll-behavior-y: none;` on `html`/`body` + render `OverscrollEdgeGlow` (elastic SVG arc tinted with **DP Studio's own palette**, non-admin routes only, ignores inner scrollables & dialogs, respects `prefers-reduced-motion`).
2. **GlobalErrorBanner (`z-[95]`):** Top-right floating notice, `14s` auto-dismiss with hover-pause, Copy button, queue count (`+N`), suppresses harmless `ResizeObserver loop`, `AbortError`, `The operation was aborted`, and dev HMR **`WebSocket closed without opened`** rejections.
3. **TikTok Social Parity:** Render sanitized `tiktokUrl` directly beside Facebook/Instagram/WhatsApp/Messenger in **Footer**, **Contact**, **About**, **AI Concierge direct channels**, and **Schema.org `Organization.sameAs`** whenever a valid `https://` URL is saved. Hide cleanly when blank.
4. **Invoice Print & PDF Parity:** Browser print layout matches `/api/orders/invoice` `%PDF-1.4` line-for-line.
5. **Hero Offer Badge Placement:** Strictly **inside** hero image frame (`top-3 right-3 sm:top-4 sm:right-4`, `max-w-[38%] max-h-[44%]`) so it never overflows outside the margin!
6. **Loyalty Progress Bar** inside Customer Portal & clickable **Customer Service Product Link Cards** (`title + BDT price + View arrow`).
7. **Live Storefront Revalidation:** Saving in Admin triggers immediate storefront refetch tick (`storefrontRefreshTick`) while keeping initial `PageView` analytics mount-only (no duplicate pageviews).

---

## 11. Copy-Paste Prompt for Phase 3
```text
Execute Phase 3 using 03_PHASE_STOREFRONT_UI_SYMMETRY_AND_SPACING.md.
CRITICAL: Keep DP Studio's OWN layout aesthetic, color palette, typography feel, logo, and SINGLE product category. Do NOT copy another brand's colors or 3-category text.
Implement EVERY structural, symmetry, spacing, alignment, zero-numbering, empty-state, and UX polish item:
- Unified symmetrical StorefrontProductCard (aspect-[4/5], reserved swatch slot h-6 sm:h-7, inline discount% in bottom price row, equal button heights) across ALL product grids
- Remove ALL sequential numbering prefixes (01, 1A, Step 1, V1, Look 01, leading subcategory dots, heading count)
- Clean top announcement strip (no wrapped fallback brand text), floating rounded translucent header, symmetrical h-11 bottom FABs, pb-28 sm:pb-16 mobile clearance
- Table alignment (tabular-nums, right-aligned numbers, whitespace-nowrap status/actions, overflow-x-auto)
- Single-category balanced grids & Smart Filter (no orphan 1-of-3 slots, no irrelevant garment/shoe filters)
- Empty-state guardrails (no defaultSeed leakage), fluid /about grid + ResilientPhoto, interactive /promo pickers, Bengali letter-spacing: 0, overscroll-behavior-y: none + OverscrollEdgeGlow (DP Studio palette), GlobalErrorBanner (z-[95]), TikTok social parity, inside-margin Hero Offer Badge
- Run build, `tsc --noEmit`, and tests.
Return a PASS/FAIL table for every checklist item below.
```

---

## 12. Phase 3 Verification Checklist
- [ ] All product grids use ONE symmetrical `StorefrontProductCard` (`aspect-[4/5]`, reserved `h-6 sm:h-7` swatch row, inline `-{discount}%` beside price, uniform CTA height)
- [ ] Zero `01` / `01.` / `01 ·` / `1A` / `Step 1` / `V1` / `Look 01` / leading `'· '` subcategory dots / heading `(count)` anywhere
- [ ] Top utility bar has no wrapped fallback brand text; active text uses `whitespace-nowrap`
- [ ] Floating rounded translucent sticky header + symmetrical `h-11` left/right FABs + `pb-28 sm:pb-16` clearance
- [ ] Customer Service FAB hidden inside `/admin`
- [ ] Every table has `overflow-x-auto`, `tabular-nums` right-aligned numeric columns, `whitespace-nowrap` status/date/action columns, and zero stray numbers in headers
- [ ] Single-category storefront has NO orphan empty slots and NO irrelevant multi-category filters/labels
- [ ] Live empty DB tables show honest empty/loading states (zero `defaultSeed` leakage)
- [ ] Fluid `/about` 3-col grid with `ResilientPhoto`, lightbox, mobile photo-first order, zero corner stamps
- [ ] Interactive `/promo` pickers pass selected `(variantId, color, qty)` and campaign pricing
- [ ] `html[lang="bn"]` enforces `letter-spacing: 0`
- [ ] `overscroll-behavior-y: none` + `OverscrollEdgeGlow` (non-admin routes, DP Studio palette) + `GlobalErrorBanner` (`z-[95]`, HMR suppressed)
- [ ] `tiktokUrl` rendered across Footer, Contact, About, AI Concierge, and JSON-LD `sameAs`
- [ ] Hero Offer Badge strictly inside image margin (`max-w-[38%] max-h-[44%]`)
