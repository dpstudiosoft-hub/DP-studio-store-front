# Work Needed — DP Fashion vs AppX Commerce Platform v2.3 Gap Audit

Last Updated: 2026-12-27
Authoritative Reference: `public/assets/aistudio/appx_feature_manual_a8895134_608c1606.pdf` (AppX v2.3, 10 pages — supersedes v2.1 19-page PDF)
Companion Log: [`WORK_DONE.md`](./WORK_DONE.md) · Mirror: [`docs/WORK_NEEDED.md`](./docs/WORK_NEEDED.md)

---

## Active Backlog (Remaining AppX v2.3 Gaps)

- [x] **T25 (P0 — DONE) · Dual-Pipeline AI Separation, Circuit Breakers & Wall-Clock Budgets** — Completed and verified (see `WORK_DONE.md`).

- [x] **T26 (P0 — DONE) · Customer Service (`/api/agent-b`) Strict Text-Only, 600-Char Cap, 12 req/min, Top-6 Catalog & 90s Reply Cache** — Completed and verified (see `WORK_DONE.md`).

- [x] **T27 (P1 — DONE) · Store Manager (`/api/agent-a`) 768px WebP Vision Compression, Zero-LLM Fast Paths & `idempotencyKey` Dedup** — Completed and verified (see `WORK_DONE.md`).

- [x] **T28 (P1 — DONE) · SQL Migration #20: Explicit `save_product_atomic` `text[]` Cast Hardening** — Completed and verified (see `WORK_DONE.md`).

- [x] **T29 (P2 — DONE) · Lightweight Browser Canvas `.webm` Promo Reel Builder (`15 fps / 450 kbps`)** — Completed and verified (see `WORK_DONE.md`).

- [x] **Phase 1 (DONE) · Database Schema, Migrations 001–022, RPCs & Private-by-Default Storage Buckets** — Completed and verified (see `WORK_DONE.md`).

- [x] **Phase 2 (DONE) · Backend Worker APIs, Instant Admin Login, ETag/304 Caching, Security & Privacy** — Completed and verified (see `WORK_DONE.md`).

- [x] **Phase 3 (DONE) · Storefront UI Symmetry, Spacing, Table Alignment, Zero-Numbering & Single-Category Adaptation** — Completed and verified (see `WORK_DONE.md`).

- [x] **Phase 4 (DONE) · Admin CMS (All 13 Tabs), All 8 Inline Upload Previews (`AdminUploadThumb`), Spacing, Toasts & Ergonomics** — Completed and verified (see `WORK_DONE.md`).

- [x] **Phase 5 (DONE) · 7-State Order Lifecycle, Post-Delivery COD Settlement, Return-to-Sender, Auto-Yellow Risk Flags & Daily KPIs** — Completed and verified (`150/150` tests, see `WORK_DONE.md`).

- [x] **Phase 6 (DONE) · Dual-AI Pipelines, Isolated 15-Message Memory, Permissions, Two-Button Approval Gate & `23505` Slug Safety** — Completed and verified (`159/159` tests, see `WORK_DONE.md`).

*(All AppX v2.3 codebase tasks **T01–T29** and Parity Phases **1–6** are complete and verified.)*

---

## Completed Baseline (T01–T24 Verified in Prior Cycles)
All baseline items **T01–T24** (20 tables, 1 view, RLS/RBAC, 13-tab CMS, `/about` 3-column showcase, Bengali `letter-spacing: 0`, 3-zone shipping, 5 payment methods, `%PDF-1.4` invoices, Tab 02 5 review actions, Tab 04 `All (01–07)` + `3A–3C`, Tab 05 cascade delete, WebP/font uploads, `toReadableErrorMessage`, `Permissions-Policy`, Workers AI binding, Agent A 12 commands + chat memory, Agent B 3-zone grounding, dead-code cleanup) are verified complete in [`WORK_DONE.md`](./WORK_DONE.md).

---

## External / Pending User-Side Items
- **Pending Live Supabase Migrations:** Execute `20261223015000_appx_v2_parity.sql`, `20261223023000_appx_v2_1_parity.sql`, `20261225010000_appx_v2_3_save_product_atomic.sql`, `20261227010000_order_status_counts.sql` (Migration 021), and `20261227020000_post_delivery_settlement_and_returns.sql` (Migration 022 — tightened in place in Phase 5 with `returnedTodayCount` alias and strict `pending -> delivered` / `delivered` transition guards) in the Supabase SQL Editor.
- **Seed Category Confirmation:** `src/lib/defaultSeed.ts` currently defines 3 top-level DP Fashion fabric categories (`cat-georgette`, `cat-lawn`, `cat-cotton`); awaiting user confirmation if these should remain or consolidate to a single top-level category.
- **Cloudflare Worker Runtime Secrets:** Configure `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `TURNSTILE_SECRET_KEY`, and any direct gateway secrets before live launch.
- **Dev Mock Scaffolding (`TODO: REMOVE BEFORE PRODUCTION`):** Remains gated by `ENABLE_MOCK_FALLBACK="false"` in `wrangler.jsonc`.
- **Optional Footwear Sizing Strip (`EU 36–45`):** Not primary for DP Fashion's unstitched 3-piece apparel catalog.
- **`esbuild` Peer Version:** Currently `^0.25.0` with `vite ^8.3.0`; builds cleanly (`AppX v2.3` notes `^0.28.0` for Vite 8 if upgrading later).

