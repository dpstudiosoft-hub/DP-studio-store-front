# Phase 4 — Admin CMS (All 13 Tabs), All 8 Inline Upload Previews, Spacing & Ergonomics

> **DP Fashion Rule:** Keep DP Fashion's own brand name and clean readable Admin theme. Implement **ALL 13 tabs**, **ALL 8 inline `AdminUploadThumb` previews**, exact spacing/mobile symmetry, React `#310`/`#31` crash protection, and zero-numbering UI rules 100%.

---

## 1. Exact 13 Admin Tabs (Zero Numbers on Labels!)

| Tab `id` | English Label | Bengali Label | Access |
| :--- | :--- | :--- | :--- |
| `orders` | `Orders & Inbox` | `অর্ডার ও ইনবক্স` | All Admins |
| `review` | `Review & Action` *(glows on alerts!)* | `রিভিউ ও অ্যাকশন` | All Admins |
| `analytics` | `Analytics & Reports` | `অ্যানালিটিক্স` | All Admins |
| `cms` | `Site, Logo & CMS` | `সাইট ও লোগো CMS` | All Admins |
| `catalog` | `Categories & Products` | `ক্যাটাগরি ও প্রোডাক্ট` | All Admins |
| `promo` | `Promo Codes & Funnels` | `প্রমো ও ফানেল` | All Admins |
| `clients` | `Clients & Purchase History` | `ক্লায়েন্ট ও ক্রয় ইতিহাস` | All Admins |
| `payments` | `Payment Config` | `পেমেন্ট কনফিগ` | `super_admin` |
| `tracking` | `Tracking, GA4 & CAPI` | `ট্র্যাকিং, GA4 ও CAPI` | `super_admin` |
| `seo` | `SEO & Search Console` | `SEO ও সাইটম্যাপ` | `super_admin` |
| `admins` | `Admin Roles & RBAC` | `অ্যাডমিন ভূমিকা` | `super_admin` |
| `ai` | `AI & Agents` | `AI ও এজেন্ট` | `super_admin` |
| `logs` | `System Logs & Traffic` | `সিস্টেম লগ ও ট্রাফিক` | `super_admin` |

> Strictly NO `01`–`13` prefixes anywhere on sidebar buttons!
> `AdminPortal.tsx` MUST remain **`React.lazy` code-split**.

---

## 2. Admin Shell, Spacing, Mobile Symmetry & Fixed Floating Toast
- **Workspace Shell:** `max-w-[1680px] mx-auto px-4 sm:px-6 py-6 space-y-6`.
- **Desktop Split:** `lg:grid-cols-[224px_1fr]`.
- **Sticky CMS Sub-Tab Nav:** `sticky top-[72px] z-20`.
- **Mobile Action Symmetry:** Header action buttons and AI Save/Test buttons use **clean 2-column grids on mobile** (`grid-cols-2`). Tightened mobile card/tab padding. Clear Bengali/English loading labels (never bare `"..."`).
- **Hide Shopper Chat Pill inside `/admin`:** Render floating Customer Service widget strictly when `route !== 'admin'`.
- **Slim Frosted 2.5D Viewport-Top Floating Toast (`z-[120]`):**
  - Position: `fixed top-4 right-5 max-w-[380px] z-[120]` (compact horizontal sleek bar — **no bulky box, zero clashing pink/rose warning text**, uses `.frosted-glass-float` / DP Fashion palette with `5.5s` gentle float pausing on hover/focus)
  - Success notice: auto-dismiss after **`4.5s`**
  - Error notice: **stays visible until manual `×` dismiss**
  - Wire `onNotify` bubbling from sub-components (`AdminAgentSection`, etc.) so feedback is NEVER hidden off-screen at the top of a long scrolled page!
- **React `#310` Hook Discipline (CRITICAL):** Place **ALL** `useState`, `useEffect`, `useMemo`, `useCallback`, `useRef` hooks **unconditionally ABOVE every early `return`** in `AdminPortal.tsx` (especially `!authUser || !isAdmin`!).
- **React `#31` Error Safety:** Pass every caught error through recursive `toReadableErrorMessage(input, fallback)` — never render raw error objects in JSX!
- **Browser `"Save password?"` Popup Fix:** All API key/token inputs use `type="text"` + `WebkitTextSecurity: 'disc'` when hidden, `autoComplete="new-password"`, `data-lpignore="true"`, `data-1p-ignore="true"`, `data-bwignore="true"`, `data-form-type="other"`, plus an Eye/EyeOff toggle.
- **Fast Initial Admin Load & Lazy Tabs:**
  - Mount loads only **4 essential calls** (`bootstrap`, `orders`, `analytics`, `role`).
  - Stagger `tickets` / `emailLogs` / `smsLogs` by **`250ms`**.
  - Lazy-load `customers` (`clients` tab) and `adminAccounts` (`admins` tab) via `loadedAdminTabsRef`.
  - Gate `GET /api/admin/system-logs` sub-queries by `categoryFilter` (`orders` / `comms` / `traffic`).
- **Neutral Disabled Buttons:** Replace washed-out colored disabled buttons with crisp neutral styling + clear inline hint text explaining what is missing (e.g., upload a photo first).
- **Pending Orders KPI Alert Animation (`order-alert-card-pulse`):** Place `@keyframes pendingOrderCuteHop` (`-12px` lift, `±6px` left-right sway, `±2.6deg` tilt) and `.atelier-panel.order-alert-card-pulse` (including `:hover` override & `!important`) strictly **AFTER** `.atelier-panel:hover` in `src/index.css`. Use `transition-colors` + `pt-3 overflow-visible` grid wrapper so the Pending KPI card continuously bounces noticeably whenever active pending count `> 0`!
- **System Logs Button-Click Fix (`AdminSystemLogsSection.tsx`):** Scope `.atelier-panel` hover tilt and `:active { transform: scale(...) }` strictly to clickable `button.atelier-panel` / `a.atelier-panel` so container panels never shift buttons out from under the cursor on click. Add `requestIdRef` stale-response guard in `load()`, convert View/Hide toggles to real `<button type="button">` with `e.stopPropagation()`, add dismiss (`×`) buttons on notices/errors, and portal the Clear Logs modal to `document.body` (`z-[110]`, `Escape` + backdrop close).
- **DOM-Reliable CSV & Diagnostic JSON Exports (`csvExport.ts`):** All export buttons (Orders, Analytics, Clients, System Logs CSV + Diagnostic JSON) append hidden `<a>` elements to `document.body` and delay `URL.revokeObjectURL` by `4000ms` with visible toast confirmations (`onNotify` / `showNotice`).

---

## 3. ALL 8 Exact Inline Upload Thumbnail Previews (`AdminUploadThumb.tsx`)
**Do NOT miss even ONE!** Place `<AdminUploadThumb />` (`w-9 h-9` or `w-10 h-10`, rounded, `isSafeMediaUrl` guard, broken-image recovery, empty dashed placeholder icon) **directly beside ALL 8 Admin photo upload controls** (while keeping larger existing gallery strips/margin preview cards intact):

| # | Admin Control Location | `url` Source | Props / Notes |
| :---: | :--- | :--- | :--- |
| 1 | **CMS → Brand Logo upload** | `cms.logoImageUrl` | `objectFit="contain"`, `size="sm"` |
| 2 | **CMS → Hero Image upload** | `cms.heroImageUrl` | `objectFit="cover"`, `size="sm"` |
| 3 | **CMS → Hero Slideshow upload** *(max 10 slides, 3s auto-rotate)* | `(cms.heroSlides \|\| [])[length - 1]` | `objectFit="cover"`, `size="sm"` |
| 4 | **Catalog → Product Image upload** (`AdminColorPhotoManager.tsx`) | `prodImages[prodImages.length - 1]` | `objectFit="cover"`, `size="sm"`, **requires Color Name OR explicit `N/A` checkbox + inline `Edit Color` rename syncing `variants[].color`** |
| 5 | **Promo Funnels → Promo Hero Image upload** | `pp.heroImageUrl` | `objectFit="cover"`, **`size="md"` (`w-10 h-10`)** |
| 6 | **Catalog Box Flow → Category / Subcategory Image upload** (`AdminCatalogBoxFlow.tsx`) | `value.imageUrl` | `objectFit="cover"`, `size="sm"` |
| 7 | **CMS → Hero Offer Badge upload** (`AdminHeroBadgeCard.tsx`) | `badge.imageUrl` | `objectFit="contain"`, `size="sm"` |
| 8 | **AI & Agents → Store Manager In-Chat Photo Composer** (`AdminAgentSection.tsx`) | `chatImageBase64` *(replacing redundant duplicate inline form with direct in-chat `ImagePlus` upload + `DraftReviewModal` gallery preview)* | `objectFit="cover"`, `size="sm"` |

---

## 4. `Site, Logo & CMS` — Exact 7 Clean Sub-Tabs & Center-Aligned Headers
Remove ALL `All (01–07)`, `01 ·`, `1A`–`4B`, `Box 01B`, `Tab 06`, `Typography 07` numbering! Use **enlarged centered headers**:
1. **Common / Global:** Header/Brand (Logo + preview, Name, Tagline, Crest), Top Announcement Bar, Footer & **Social Channels** (Facebook, Instagram, **TikTok**, WhatsApp, Messenger + **inline helper note** explaining blank URLs stay hidden across Footer/Contact/About/Concierge/JSON-LD), Delivery Fees (`dhaka`/`sub_dhaka`/`outside_dhaka` + free-shipping threshold) & Order Alerts.
2. **Home Page:** Hero (bigger logo lockup + **Hero Offer Badge card** with `sizePx` slider `56–180px`, corner flood-fill BG remover `removeBadgeBackground`, live Image Margin Preview, **strictly inside hero image frame `max-w-[38%] max-h-[44%]`**, bottom-center intro subtitle strapline, slideshow up to 10 images / `3000ms`), Featured Categories, Special Offers, Featured Products, Home Brand Story band.
3. **About Page (`/about`):** Vision copy, Passion/Mission copy, Group Gallery photo URLs (3 plates), Showroom photo URL, Showroom Experience & Visit/Connect side copy.
4. **Contact & Policies:** Shared Contact Details (address, phone, email, maps/hours) + Privacy Policy & Terms & Conditions.
5. **FAQ:** Bilingual Q&A manager.
6. **Layout & Colors:** Admin-only layout & color palette controls (remove any public floating switcher!).
7. **Typography & Custom Fonts (`AdminTypographyCard.tsx`):** Role selector (`Logo`, `Headings`, `Body & UI`, `Navigation`, `Product Titles`), language scope (`bn`, `en`, `both`), font family selector, custom font importer (`.woff2`, `.woff`, `.ttf`, `.otf` max 2 MB, magic-byte validation, block SVG/HTML/JS), and explicit **Confirm / Cancel** step before applying!

---

## 5. Progressive Click-to-Narrow Catalog Flow (`AdminCatalogBoxFlow.tsx`)
*(Works cleanly with DP Fashion's 1 category + unlimited subcategories/collections!)*
- **Level 1 (Category Boxes):** `+ Add New Category` box + existing category boxes with icon & count. Clicking locks Level 1 (`Change` / `Edit` / non-core `Delete`).
- **Level 2 (Subcategory Boxes / Form):** Opens beneath Level 1 (`+ Add New Subcategory` + aligned subcategories + `General / Direct Products`). Direct trash delete button + clear **`Delete Subcategory` / `সাব মুছুন`** button.
- **Level 3 (Scoped Product Boxes / Form):** Opens beneath Level 2 (`+ Add New Product` + products under that exact category & subcategory). Clear **`Delete Subcategory & All N Products`** button.
- **Hidden Product Indicator:** Inactive products (`isActive === false`) display a visible **`Hidden` / `লুকানো`** badge!
- **In-App Permanent Delete Confirmation Modal:** NEVER use `window.confirm` / `window.alert`! Show exact counts of nested subcategories and products that will be permanently deleted (`?cascade=true`).
- **Low-Stock `Restock` Deep Link:** Clicking Restock jumps straight into the locked Category → Subcategory → Product path.
- **Product Color-Linked Photos (`src/components/AdminColorPhotoManager.tsx`):** Every photo URL add and file upload **requires** a Color Name (e.g., shade/color) **OR** explicit `N/A` toggle (`isColorNotApplicable`). Include an inline **Edit Color** button allowing admins to rename/change a photo's linked color later while automatically syncing `variants[].color`.
- **`inOfferPage` Checkbox:** Every product form includes an **`Include in Offers Page`** checkbox (`products.in_offer_page`) placing the product inside the permanent categorized/subcategory 2.5D carousels on `/promo`.
- **Category / Subcategory Common Discounts Card (`src/components/AdminCategoryDiscountsCard.tsx`, inside Tab `promo`):** Save rules to `site_settings` (`public.cms.discountSettings`) with category/subcategory multi-select, `%` discount, **`maxTotalDiscountBDT`** (`0` = uncapped), **4-mode `stackingMode`** (`stack` / `best_only` / `category_only` / `promo_only`), and offer-item exemptions (`applyCategoryToOfferItems`, `allowPromoOnOfferItems`).
- **Admin-Editable Loyalty Program Card (`src/components/AdminLoyaltySettingsCard.tsx`, inside Tab `promo` below Category Discounts):** Save rules to `site_settings` (`public.cms.loyaltySettings`) with `programEnabled` toggle, custom EN/BN headlines, `singleOrderBonusThresholdBDT`/`Points`, `doubleLeapThresholdBDT`/`Points`, and unlimited add/remove/reorder tiers (`0–90%` discount). Zero hardcoded percentages!
- **Compare Price Guidance:** Clear label/helper explaining `compareAtPriceBDT > priceBDT` shows crossed-out price, inline `-XX%` badge, and Special Offers inclusion.
- **Collapsible Full Category Tree Overview** tucked cleanly at bottom.

---

## 6. Media Compression & Video Rules (`src/lib/mediaCompression.ts`)
- Client Canvas → WebP (`0.84–0.90` quality), strips EXIF, never increases file size, smart caps (`hero` 1800px, `site` 1600px, `product`/`promo` 1400px, `category` 1000px, `logo` 512px). Display exact byte savings (`2.10 MB → 260.0 KB (-88%)`).
- Store Manager vision draft compression: **`768px` WebP `0.76`** (JPEG `0.76` fallback) + KB readout.
- Videos `≤ 15 MB` preserved cleanly; advisory note if `> 8 MB`. Canvas promo `.webm` reels: **`15 fps`**, **`45 frames (~3s)`**, **`450 kbps`**.

---

## 7. Glowing `Review & Action` Tab & Client Risk Controls
- `Review & Action` tab **glows/pulses** whenever there is: any red-flagged order, yellow/red buyer, unverified manual payment, low/out-of-stock variant, or open support/wholesale ticket.
- Red-flagged buyers can still place orders, but unresolved orders route straight into `Review & Action` and stay **excluded from active `Pending` counts** until the admin picks an action (`Approve → Move to Pending`, `Call Customer First`, `Hold for Deposit`, `Mark Safe (Green) & Approve`, `Reject / Cancel Order`).
- **`AdminClientsSection.tsx`:** Compact cards with personal details, invoices, items per invoice, Successful vs Returned counts, **`Returns: N`** badge, auto-Yellow highlight (`>= 2` returns), and manual Red / Green overrides saved server-side via `POST /api/admin/risk-flags`.

---

## 7A. Redesigned `AI & Agents` Hub, Full-Width Studio & `DraftReviewModal.tsx` (13th Admin Module)
- **Clean Landing Hub (`AdminAgentSection.tsx`):** Twin Failover & Connection Test bars at top → prominent **"Talk to Store Manager"** hero card (with live daily **Customer Service chat count & limit** badge from `cs_daily_stats` + running-draft shortcut) → compact collapsible **"Create Video / Reel"** (`0` AI cost `<canvas>` reel) and **"Customer Service Test & Permissions"** cards. **NO Developer button.**
- **Full-Width Focused Store Manager Studio** *(NO cramped 60/40 split!)*: `30`-message memory + Reset button, in-chat compressed WebP photo upload (`ImagePlus`), Voice dictation (`Mic`), sticky **Active Draft Bar**, inline **"Review Draft"** buttons attached to fresh assistant draft bubbles, and verified DB save receipts with **`Go to Saved Product →` / `View in Catalog`** (clearing active draft state cleanly post-save while pre-matching existing `(categoryId, slug|titleEn|titleBn)` to prevent duplicate product creation).
- **Blurred-Backdrop Full-Focus Draft Review Modal (`src/components/admin/DraftReviewModal.tsx`):**
  - `backdrop-blur-md` locked backdrop (**outside click does NOT close** — pulses border + lock notice; closes strictly via top-right `×`, `Esc`, or Save).
  - Closing via `×` keeps the entire draft intact in `localStorage` (`dpfashion_agent_a_active_draft_v1`); confirming a DB save clears `activeDraft`, `draftPast`, `draftFuture`, and `localStorage` while leaving `Go to Saved Product →` to open and scroll directly to `AdminCatalogBoxFlow` editor.
  - Real storefront preview (`aspect-[3/4]` + `object-top`, **zero fake placeholder images**), clearable click-to-edit fields, photo gallery with color/`N/A` linking, SEO/tags editor, missing-fields checklist, responsive Preview/Edit pane switcher, **two-tier Undo** (pre-save Undo/Redo stack + post-save DB rollback), and explicit **Draft (hidden) vs Live** confirmation save (generating valid `sku` on every `ProductVariant`).
- **Animation Import Rule:** Import `AnimatePresence` / `motion` from **`motion/react`** (never uninstalled `framer-motion`).

---

## 8. Copy-Paste Prompt for Phase 4
```text
Execute Phase 4 using 04_PHASE_ADMIN_CMS_ALL_13_TABS_AND_PREVIEWS.md.
Verify and update DP Fashion's AdminPortal and src/components/admin/* components:
- All 13 exact tabs with clean zero-numbering labels and superAdminOnly gating
- Create/verify reusable AdminUploadThumb and place it directly beside ALL 8 Admin photo upload controls (Logo, Hero, Hero Slide, Product, Promo Hero size="md", Category/Subcategory, Hero Badge, Store Manager Draft)
- Slim horizontal frosted 2.5D viewport-top toast (`max-w-[380px]`, `z-[120]`, zero pink/rose text, 4.5s success, manual X error, `onNotify` bubbling), mobile 2-col button symmetry, hide shopper chat pill inside /admin
- Verify ALL React hooks sit unconditionally above every early return (no #310) and ALL errors pass through toReadableErrorMessage (no #31)
- CMS 7 clean sub-tabs + TikTok helper note + Hero Offer Badge slider/BG-remover/inside-margin + Typography Confirm/Cancel
- Progressive Catalog Box Flow + `AdminColorPhotoManager` (mandatory Color Name or `N/A` + inline rename syncing `variants[].color`) + `inOfferPage` checkbox + Tab `promo` `AdminCategoryDiscountsCard` (`cms.discountSettings`, 4-mode `stackingMode`, `maxTotalDiscountBDT`, offer exemptions) + Hidden badge + Delete Subcategory & Cascade modal (no window.confirm)
- Password-popup-free API key input (`WebkitTextSecurity: 'disc'`), 4-call mount + lazy clients/admins tabs, glowing Review & Action tab
- Run build, `tsc --noEmit`, and tests.
Return a PASS/FAIL table covering EVERY single tab AND ALL 8 upload previews.
```

---

## 9. Phase 4 Verification Checklist
- [ ] All **13 Admin tabs** exist with exact RBAC and **zero `01`–`13` numbers**
- [ ] **Preview 1/8:** Brand Logo `AdminUploadThumb` (`objectFit="contain"`)
- [ ] **Preview 2/8:** Hero Image `AdminUploadThumb`
- [ ] **Preview 3/8:** Hero Slideshow `AdminUploadThumb`
- [ ] **Preview 4/8:** Product Image `AdminUploadThumb`
- [ ] **Preview 5/8:** Promo Hero Image `AdminUploadThumb` (`size="md"`)
- [ ] **Preview 6/8:** Category / Subcategory `AdminUploadThumb`
- [ ] **Preview 7/8:** Hero Offer Badge `AdminUploadThumb` (`objectFit="contain"`)
- [ ] **Preview 8/8:** Store Manager In-Chat Photo Composer preview (`AdminAgentSection.tsx`) + `DraftReviewModal` gallery
- [ ] **Turn 38/39 AI Hub & Modal:** Clean `AI & Agents` Landing Hub (live daily CS chat badge, collapsible Video & CS/Permissions, **NO Developer button**), **Full-Width Store Manager Studio** (**NO 60/40 split**), and locked blurred-backdrop **`DraftReviewModal.tsx`** (`motion/react`, `×`/`Esc` keeps draft, post-save clears active draft + prevents duplicates, `Go to Saved Product →` opens Catalog editor, `sku` on generated variants)
- [ ] Slim horizontal frosted 2.5D viewport-top toast (`max-w-[380px]`, `z-[120]`, zero pink/rose text, `4.5s` ok / manual `×` error) + `onNotify` bubbling
- [ ] **Pending Orders KPI card** continuously bounces left-right (`pendingOrderCuteHop` defined AFTER `.atelier-panel:hover` with `transition-colors`) whenever pending count `> 0`
- [ ] CSV & Diagnostic JSON downloads work reliably across Orders, Analytics, Clients, and System Logs (DOM-appended link + `4000ms` delayed revoke + confirmation toast)
- [ ] `AdminColorPhotoManager` enforces mandatory Color Name or `N/A` on add/upload + inline **Edit Color** syncing `variants[].color`
- [ ] Product `inOfferPage` checkbox saves to `products.in_offer_page`
- [ ] Tab `promo` `AdminCategoryDiscountsCard` saves `cms.discountSettings` AND `AdminLoyaltySettingsCard` saves `cms.loyaltySettings` (no hardcoded tiers/percentages)
- [ ] Mobile 2-column action button symmetry + shopper chat pill hidden on `/admin`
- [ ] Zero React `#310` hook violations + zero React `#31` raw object renders
- [ ] Zero `window.alert` / `window.confirm` anywhere in Admin
- [ ] CMS 7 clean sub-tabs (zero `1A`–`4B` / `Step` / `V1` labels) + TikTok helper note
- [ ] Inactive products show visible **`Hidden` / `লুকানো`** badge
- [ ] Password-popup-free masked key inputs + WebP compression readout + `AdminPortal` lazy-loaded
- [ ] Glowing `Review & Action` tab isolates red-flagged orders from active `Pending` counts
- [ ] 4-call initial mount + staggered tickets/logs + lazy `clients` & `admins` tabs
