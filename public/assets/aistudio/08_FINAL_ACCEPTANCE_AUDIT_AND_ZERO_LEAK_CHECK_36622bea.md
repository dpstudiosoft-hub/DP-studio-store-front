# Phase 8 — Final Acceptance Audit, Zero-Leakage Check & Go-Live Smoke Test

> **Run this AFTER Phases 1–7 are completed.** Do NOT accept a vague "Everything looks good!" — require concrete proof (command results, grep counts, and exact `PASS / FAIL` lines).

---

## 1. Automated Verification Commands (MUST ALL BE GREEN)
1. **Build:** `npm run build` → exits `0`
2. **TypeScript / Lint:** `npx tsc --noEmit` → exits `0`
3. **Unit & Worker Test Suite:** `npx tsx --test src/lib/*.test.ts workers/*.test.ts` → **100% passing, 0 failures (179/179 reference baseline)**
4. **Zero-Leakage Grep (no old brand strings or stray secrets):**
   ```bash
   grep -rni 'fuglu' src/ workers/ public/ index.html wrangler.toml .env.example --exclude-dir=node_modules --exclude-dir=dist
   ```
   *(**LIST ONLY — DO NOT RENAME!** Do NOT rename any existing `fuglu`-named DB functions/RPCs or live identifiers; only report every matching name, function, file path, and line number explicitly in the final output!)*
4A. **Old `DP Studio` Rename Check:**
   ```bash
   grep -rni 'dp studio\|dpstudio' src/ workers/ public/ index.html wrangler.toml .env.example --exclude-dir=node_modules --exclude-dir=dist
   ```
   *(Must be renamed to **`DP Fashion`** / **`dpfashion`** everywhere — 0 leftover matches!)*
5. **Zero-Numbering UI Grep Check:**
   Verify zero `01 ·`, `02 ·`, `1A`, `1B`, `Step 1`, `ধাপ ১`, `Look 01`, `Drop 01`, `Plate 01`, `V1 ·`, `V4 ·`, `All (01–07)` strings remain in UI components.
6. **Alert/Open Hygiene Grep:**
   ```bash
   grep -rnE 'window\.alert|window\.confirm|window\.open\([^)]*_self' src/
   ```
   *(Must return **0 matches**!)*
7. **Secret Hygiene Check:**
   Inspect `.env.example` — zero real keys, zero concrete Supabase project refs (`https://your-project-ref.supabase.co` only).

---

## 2. Visual & Functional Smoke Test (Desktop + Mobile!)

### Storefront
- [ ] DP Fashion's OWN layout, colors, logo, and **single product category** are intact (no orphan 1-of-3 slots, no irrelevant shoe/garment/cosmetics text!)
- [ ] Product cards are **100% symmetrical** across every grid (`aspect-[3/4]` + `object-top` portrait framing, even titles, blank/filled reserved swatch strip, inline `-XX%` beside price, equal button heights, no `.slice(0, 6)` storefront caps)
- [ ] Active announcement bar is single-line (`whitespace-nowrap`); dismissed bar shows **no wrapped fallback brand text**
- [ ] Floating rounded translucent header + symmetrical left/right `h-11` FABs + **`pb-28 sm:pb-16`** bottom clearance (FABs never overlap footer on mobile!)
- [ ] Smart Filter minimized by default; expands cleanly with only relevant filters for DP Fashion's single category
- [ ] `/about` upper narrative cards (`parseAboutCopy`, emoji stripper, `lucide-react` icons) sync seamlessly with lower 3-col layout (mobile photo-first!) with lightbox & `ResilientPhoto`
- [ ] Permanent `Offers` header link + `inOfferPage` products inside interactive `OfferCarousel25D` tracks (subcategory/collection groups for DP Fashion's single category) + `/promo` pickers passing dynamic offer price into cart/checkout
- [ ] Color-linked photo auto-switching works across Product Detail, Offer cards & carousels (valid shades preserved; `N/A` sentinel filtered via `isColorNotApplicable`)
- [ ] Redesigned `CustomerPortal` split-card auth (DP Fashion logo), single-row Purchase History with A4 preview/Print/PDF + `localStorage` soft-hide (never deletes DB orders), admin-configurable realized-spend Loyalty Checkpoints + one-click **Redeem Discount** (`POST /api/customer/loyalty/redeem` resetting `loyalty_reset_at`), and 2 mini-games (`CustomerMiniGames.tsx`)
- [ ] Sleek compact frosted 2.5D floating notifications (DP Fashion palette, zero clashing pink/rose text, `5.5s` bob + hover/focus pause, `bottom-20 left/right` clear of FABs/navbar/hero) + **zero `useScroll` hydration errors**
- [ ] TikTok link appears next to Facebook/Instagram/WhatsApp/Messenger when set, stays hidden when blank
- [ ] Modern Bangladeshi Bangla copy standard + Bengali conjuncts render crisply (`letter-spacing: 0`)
- [ ] `overscroll-behavior-y: none` + `OverscrollEdgeGlow` works smoothly on non-admin routes (zero white flicker)
- [ ] Checkout succeeds (`HTTP 201`) with empty promo code, applies server-authoritative category/subcategory discounts + 4-mode `stackingMode` + `maxTotalDiscountBDT`, AND gracefully updates totals if a stale `promoPageId` is in cart
- [ ] Empty DB tables show honest empty/loading states (zero fake `defaultSeed` data)

### Admin Portal (`/admin`)
- [ ] Admin login is fast with **zero `"Administrator Access Denied"` flash** (`authChecking` spinner works)
- [ ] Floating shopper Customer Service FAB is **HIDDEN** inside `/admin`
- [ ] All **13 tabs** visible/gated properly (`super_admin` vs `manager`) with **ZERO numbers (`01`–`13`)**
- [ ] Mobile header & AI Save/Test buttons align in crisp **2-column grids**
- [ ] Slim horizontal frosted 2.5D viewport-top toast (`max-w-[380px]`, `z-[120]`, zero pink/rose text): success auto-dismisses `4.5s`, error stays until manual `×` click
- [ ] **ALL 8 inline `AdminUploadThumb` previews** sit directly beside their upload buttons (Logo, Hero, Hero Slide, Product via `AdminColorPhotoManager`, Promo Hero `size="md"`, Category/Subcategory, Hero Badge, Store Manager Draft)
- [ ] `AdminColorPhotoManager` enforces mandatory Color Name or `N/A` + inline **Edit Color** syncing `variants[].color`; product `inOfferPage` checkbox persists cleanly
- [ ] Tab `promo` `AdminCategoryDiscountsCard` saves `cms.discountSettings` AND `AdminLoyaltySettingsCard` saves `cms.loyaltySettings` (0–90% unlimited tiers, zero hardcoding)
- [ ] **Pending Orders KPI card** continuously bounces left-right (`pendingOrderCuteHop` after `.atelier-panel:hover` + `transition-colors`) whenever pending count `> 0`
- [ ] CSV & Diagnostic JSON downloads work cleanly across Orders, Analytics, Clients, and System Logs; `/api/admin/system-logs` `'errors'` aggregates failed payment/email/SMS records
- [ ] Inactive products display visible **`Hidden` / `লুকানো`** badge
- [ ] Tables have clean column alignment (`tabular-nums` right-aligned numbers, `whitespace-nowrap` statuses/dates/actions, `overflow-x-auto` wrapper, no stray numbers in headers)
- [ ] Delivered order → click **`Payment Received`** → leaves active queue into **History / Settled & Returned** (`delivered_at` preserved, **Today Settled** increments); unpaid COD `delivered` orders do **NOT** inflate realized revenue or loyalty spend (`isOrderRealizedPaidAndDelivered`)
- [ ] A4 Web & `%PDF-1.4` invoices embed **DP Fashion's own logo**, Gregorian + revised 2019 Bangladesh Bangla calendar + exact `Asia/Dhaka` BST time + split discounts (`Category`/`Promo`/`Loyalty Reward`/`Total` + cap notice)
- [ ] All **24 SQL migrations (`001`–`024`)** verified and idempotent
- [ ] Two **`Return to Sender`** orders for same phone → stock restores **once**, `Returns: 2` + auto-`yellow` risk flag apply, manual `Red`/`Green` override saves cleanly across reloads via `/api/admin/risk-flags`
- [ ] Customer Service AI: **`8B → 70B → Gemini`** visible 3-slot preset, text-only (`400` on media), preserves valid colors/shades (filtering `N/A`), clickable product cards, zero raw JSON
- [ ] Store Manager AI: **`workers_ai` excluded**, clean Landing Hub (**NO Developer button**, live `cs_daily_stats` badge), **Full-Width Studio** (**NO 60/40 split**, in-chat `ImagePlus` upload, sticky Active Draft Bar), locked **`DraftReviewModal.tsx`** (`motion/react`, outside-click blocked, `×`/`Esc` keeps draft, post-save clears draft & blocks duplicate slugs/products, `Go to Saved Product →` opens Catalog editor, `sku` on variants), `prepare_product_draft` (`executed: false`, zero silent DB writes) + anti-hallucination + `verifiedSaved` DB readback, isolated memory (**30 msgs** `dpfashion_agent_a_memory_v2` + `dpfashion_agent_a_active_draft_v1` vs **15 msgs** `dpfashion_agent_b_memory_v1`), always-open Permissions panel (`read_only` blocks with `HTTP 403`), mandatory **`Confirm & Apply`** / **`Not Confirmed / Edit`** buttons, `23505` slug safety, password-popup-free key input
- [ ] `/docs/` and `/assets/aistudio/` return **`404` (`private, no-store`)** in Worker

---

## 3. Copy-Paste Final Audit Prompt
```text
Execute Phase 8 (FINAL AUDIT) using 08_FINAL_ACCEPTANCE_AUDIT_AND_ZERO_LEAK_CHECK.md.
Run ALL automated commands (`npm run build`, `npx tsc --noEmit`, `npx tsx --test src/lib/*.test.ts workers/*.test.ts`, zero-leakage grep, alert/confirm/window.open grep, .env.example check) and verify every checklist item honestly.
Report:
1. Exact command outputs (pass/fail counts — no guessing).
2. Complete PASS/FAIL table for every Storefront, Admin, Preview (all 8), Table Alignment, Single-Category, Lifecycle, Dual-AI, and Security item.
3. **READ-ONLY** explicit list of ANY existing `fuglu` DB functions/RPCs/names (with exact file paths & line numbers — **do NOT rename them!**), plus confirmation that zero `DP Studio` brand/storage strings remain.
4. Any remaining gap that still needs fixing (if zero gaps, explicitly confirm READY).
```
