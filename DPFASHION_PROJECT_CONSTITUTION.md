# DP FASHION — PROJECT CONSTITUTION & FEATURE CONTROL REGISTER

**File:** `DPFASHION_PROJECT_CONSTITUTION.md`  
**Document ID:** DPF-ARCH-001  
**Status:** ACTIVE — Canonical project reference (Aligned with Architecture Freeze v1.4)  
**Owner:** DP Fashion project owner  
**Last updated:** 18 December 2026  
**Repository currently reviewed:** `dpstudiosoft-hub/DP-studio-store-front` (`main`)

---

## 1. Purpose and authority

This document is the single canonical reference for DP Fashion's approved product scope, architecture, feature inventory, implementation status, and change history.

Every future feature request, code change, refactor, deployment, AI-generated implementation task, and audit MUST be checked against this document before work begins and after work is completed.

### Authority rules
1. This file (`DPFASHION_PROJECT_CONSTITUTION.md`) is the canonical DP Fashion project reference at the repository root.
2. Existing Markdown files, blueprints, setup notes, comments, and AI-generated plans are supporting material only.
3. If two sources conflict, follow this document's approved decisions and record the conflict in the Decision Log. If unapproved, mark `PENDING DECISION`.
4. Never treat a visible UI element, placeholder, mock response, local-only behavior, or unverified configuration as a completed feature.

## 2. Project identity and scope boundary
- **Active project name:** **DP Fashion** (formerly DP Studio / Digital Point Fashion).
- **Canonical domain:** `dpfashion.com` (**PENDING** owner domain registration/verification; configurable via environment variables).
- **Transactional Email Domain Boundary:** `trisutro.bond` (`no-reply@mail.trisutro.bond`) is strictly for outbound email/auth notifications via Resend; storefront, Worker URLs, and canonical SEO belong exclusively to `dpfashion.com`.
- **Brand Crest Logo:** Official embroidered faceted "dp" crest logo (`src/assets/images/dp_fashion_crest_logo.jpg`).
- **Scope:** One DP Fashion retail website only. Wholesale is inquiry-form only (no B2B portal, bulk cart, or wholesale pricing login).
- **Permanent Backward-Compatible Aliases (`DEF-03`):** Internal identifiers (`fuglu-media`, `is_fuglu_admin()`, `002_fuglu_master_enhancements.sql`, `X-Fuglu-Cache`, `fuglu-live-stock`, and historical `FC-` order lookup regex) remain permanently for live compatibility while customer-facing output uses **DP Fashion** and `DP-YYYY-NNNNN`.
- **Excluded:** AI-generated product image creation, AI promotional video generation, and AI audio generation are strictly out of scope.

## 3. Approved technology architecture
| Layer | Approved technology | Responsibility |
|---|---|---|
| Application development | Google AI Studio | Primary environment for building and evolving the application. |
| Frontend/application | TypeScript + React + Vite + Tailwind | Storefront, customer experience, admin interface and client-side workflows. |
| Backend/data/auth | Supabase | PostgreSQL database, authentication, user management, storage (`fuglu-media` public catalog, `order-payment-proofs` private receipts) and backend data services. |
| Hosting/delivery/infrastructure | Cloudflare + Cloudflare R2 | Production Worker hosting (`/api/*`), dynamic `robots.txt` / `sitemap.xml`, Turnstile verification, rate limiting, and offsite R2 encrypted backups. |
| AI services | Google Gemini API (via server-side proxy routes `/api/agent-a` and `/api/agent-b`) | Exactly two AI agents: Agent A — CMS Operations (`/api/agent-a`) and Agent B — Customer Support (`/api/agent-b`). |
| Payments | Isolated Payment Adapters (`workers/payments/`): COD + Manual MFS (bKash, Nagad, Rocket) + SSLCommerz (+ disabled Direct Merchant API adapter slot) | Order placement, manual TrxID + optional non-public receipt verification, IPN verification, and strict pre-dispatch payment gate. |
| Marketing/analytics | Meta Pixel/CAPI, TikTok Pixel, GTM, GA4 | Consent-aware analytics and conversion tracking. |

## 4. The Two Approved AI Agents

DP Fashion features **exactly two AI agents** with strict access boundaries:

### Agent A — CMS Operations Agent (`/api/agent-a`)
- **Responsibility:** Assist authenticated `admin` / `super_admin` staff in managing products, inventory, pricing, SEO metadata packs, and catalog copy.
- **Permission & Safety Rules:** Server-side admin verification via `admins` table is required. High-risk catalog mutations require explicit admin confirmation (`confirmHighRisk`). Strictly prohibited from generating product images, videos, or audio, and cannot verify payments or dispatch orders autonomously.

### Agent B — Customer Support Agent (`/api/agent-b`)
- **Responsibility:** Answer customer questions about published products, stock availability, order status (`orderNumber` + phone check), and store policies in Bengali and English.
- **Access Restrictions:** Read-only access to published public catalog, CMS policies, and customer-verified order status summaries. Cannot modify database records, perform admin actions, or access private payment receipt proofs. Escalates unresolved queries via `support_tickets`.

## 5. Order Number Format (DEC-10)
- **New Orders:** Must use format `DP-YYYY-NNNNN` (e.g. `DP-2026-10421`).
- **Legacy Compatibility:** Existing historical orders using the `FC-YYYY-NNNNN` prefix remain fully supported across order tracking, invoice generation, Agent B lookup, and webhook callbacks.

## 6. Payment Methods & Verification Rules (Architecture Freeze v1.4)
Active checkout options:
1. **Cash on Delivery (COD)** — verified upon courier delivery (`pending_cod`).
2. **Manual MFS (bKash, Nagad, Rocket)** — mandatory customer Transaction ID (`TrxID`), optional non-public receipt screenshot upload stored in private `order-payment-proofs`, initialized as `manual_unverified`.
3. **SSLCommerz (Online Gateway)** — when `SSLCZ_STORE_ID` / `SSLCZ_STORE_PASSWD` or CMS gateway configuration is active.
4. *(Disabled / Future Adapter Slot)* Direct MFS Merchant APIs under `workers/payments/directMerchantAdapter.ts` (`enabledInCheckout: false`).
5. *(Deferred / Not Enabled)* Manual Bank Transfer is deferred and excluded from active checkout options per Architecture Freeze v1.4.

**Strict Dispatch Rule:** Submitting a `TrxID` or optional receipt proof never marks an order as paid automatically. All `bkash`, `nagad`, `rocket`, and `card` orders are blocked from transitioning to `shipped` or `delivered` until staff marks `paymentVerificationStatus = 'verified'` with verifier/timestamp/reason audit fields.

## 7. Change log
| Date | Change | Evidence / reference |
|---|---|---|
| 2026-12-18 | Aligned Agent A (`/api/agent-a` CMS Operations) & Agent B (`/api/agent-b` Customer Support) labels, deferred Bank Transfer per Architecture Freeze v1.4, and codified non-public MFS proof & dispatch-gate boundaries (`DEF-04`, `DEF-06`). | Architecture Freeze v1.4 & implementation sprint. |
| 2026-12-14 | Updated root Constitution to incorporate final owner decisions: exact 2-agent scope, removal of AI media generation, and `DP-` order number prefix with legacy `FC-` support. | Owner Constitution directives (14 Dec 2026). |
| 2026-12-14 | Replaced brand name and logo across storefront, CMS defaults, HTML headers, metadata, and test assertions to **DP Fashion**, integrating the official embroidered faceted crest logo asset. | Owner branding instruction & new logo asset. |

---
**End of canonical project reference.**
