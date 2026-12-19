# DP Fashion — Deferred Issues & Owner Escalation Register

**Canonical Reference:** `DP-FASHION-EXECUTION-MASTER-v1.4.md` (Architecture Freeze v1.4, Commit `118025cfaa71aa9cebe29d525677420e0f5f9eb5`).  
**Format:** Each entry follows Section 3 of `DP-FASHION-EXECUTION-MASTER-v1.4.md` so the project owner can resolve blockers one item at a time.

---

## P0-GIT · Phase 0 — Git Backup Branch & Safety Tag Execution

- **ID & Phase:** `P0-GIT` · Phase 0 (Repository Backup & Branch Isolation)
- **Affected Files / DB Objects:** Local/origin Git refs (`main`, tag `backup/freeze-v1.4-baseline`, branch `architecture-refactor-v1.4`)
- **Why Deferred / Blocked:** The AI Studio workspace sandbox does not contain a `.git` repository (`git status` exits with code 128: `not a git repository`).
- **Safe Current Behavior:** All workspace edits were performed non-destructively inside the sandbox without touching remote `main` or force-pushing any branch. Legacy deletions were strictly avoided by quarantining unused files into `_legacy_quarantine/`.
- **Exact Question for Owner:** Before pushing or merging these changes from your local Git clone of `dpstudiosoft-hub/DP-studio-store-front`, please run the exact Phase 0 snapshot commands and confirm whether you want the baseline tag and refactor branch pushed:
  ```bash
  git status --porcelain
  git fetch origin main
  git checkout main
  git pull --ff-only origin main
  git tag -a "backup/freeze-v1.4-baseline" -m "Pre-execution snapshot at 118025cfaa71aa9cebe29d525677420e0f5f9eb5"
  git push origin "backup/freeze-v1.4-baseline"
  git checkout -b "architecture-refactor-v1.4"
  git push -u origin "architecture-refactor-v1.4"
  ```

---

## DEF-01 · Phase 2 — Migration `009_super_admin_bootstrap_hardening.sql` (Live DB Verified · Staged Only)

- **ID & Phase:** `DEF-01` · Phase 2 (Database & Drift Readiness) · **Status:** `STAGED IN REPO (DO NOT EXECUTE YET)`
- **Affected Files / DB Objects:** `supabase/migrations/009_super_admin_bootstrap_hardening.sql`, `public.initialize_first_super_admin(p_uid uuid)` (live), `workers/adminApi.ts`
- **Live Verification & Current State:** Owner verified live Supabase (`tyeebvrgypbjcuivyezz`) already has **2 `super_admin` accounts** active and retains the 1-arg `public.initialize_first_super_admin(p_uid uuid)` signature from Migration `003`. Because `admins` is already populated, first-admin bootstrap is closed in production.
- **Safe Current Behavior:** `supabase/migrations/009_super_admin_bootstrap_hardening.sql` remains staged in the repository without altering live DB objects. Existing `super_admin` and `admin` workflows remain unaffected, and unauthenticated or duplicate bootstrap calls cannot elevate accounts while `admins` rows already exist.
- **Next Action (Deferred):** Apply `009_super_admin_bootstrap_hardening.sql` (and optionally set `BOOTSTRAP_SUPER_ADMIN_EMAIL`) only during a scheduled DB migration window if aligning live RPC signatures with `workers/adminApi.ts`.

---

## DEF-02 · Phase 2 — Reconcile Remote-Only Migration `20261215074230_security_hardening_trigger_functions`

- **ID & Phase:** `DEF-02` · Phase 2 (Database & Drift Readiness) · **Status:** `DEFERRED`
- **Affected Files / DB Objects:** Live `supabase_migrations.schema_migrations` row `20261215074230_security_hardening_trigger_functions`, trigger functions (`handle_updated_at`, `normalize_email_logs`, `prevent_audit_log_mutation`), and `supabase/migrations/`
- **Why Deferred / Blocked:** Remote migration history contains `20261215074230_security_hardening_trigger_functions` which is missing from the local `supabase/migrations/` folder (`001`–`009`). Live SQL definition capture is required before committing a matching tracking file to Git.
- **Safe Current Behavior:** No existing local migration (`001`–`008`) was altered or reordered, and `docs/db-reconciliation/01_verify_live_drift.sql` provides read-only `SELECT` diagnostics to extract the live function definitions safely.
- **Exact Question for Owner:** Whenever convenient, can you share the output from `docs/db-reconciliation/01_verify_live_drift.sql` for `20261215074230` so we can record a matching non-destructive file in `supabase/migrations/`?

---

## DEF-03 · Phase 3 — Internal `fuglu` Identifiers Locked Permanently as Backward-Compatible Aliases

- **ID & Phase:** `DEF-03` · Phase 3 (Clean Modularization & Fuglu Branding Alignment) · **Status:** `RESOLVED (PERMANENT INTERNAL ALIASES)`
- **Affected Files / DB Objects:**
  - Storage bucket & RLS policies: `'fuglu-media'` (`001_init_schema.sql`, `006_security_and_consistency_hardening.sql`, `008_enterprise_hardening_and_rbac.sql`, `workers/mediaPipeline.ts`, `src/lib/supabaseStorage.ts`)
  - SQL function: `public.is_fuglu_admin()` (`001_init_schema.sql`)
  - Applied migration filename: `supabase/migrations/002_fuglu_master_enhancements.sql`
  - Cache response header: `X-Fuglu-Cache` (`workers/index.ts`)
  - Realtime channel name: `.channel('fuglu-live-stock')` (`src/lib/supabaseService.ts`)
  - Legacy order prefix regex: `/^(DP|FC)-[0-9]{4}-[0-9]{4,8}$/` (`workers/ordersApi.ts`, `src/components/InfoPages.tsx`)
  - Security blocklist entry: `'fuglucollection.com'` (`src/lib/mockAccess.ts`, `workers/mockFallback.ts`)
- **Resolution Decision:** Owner confirmed all internal `fuglu` technical identifiers listed above are to remain **permanently as backward-compatible internal aliases** to protect live storage URLs, RLS helpers, historical `FC-` order lookups, and applied migrations.
- **Safe Current Behavior:** Zero customer-facing `"Fuglu Collection"` branding remains in UI/SEO/emails/invoices (all customer-facing output uses **DP Fashion** and `DP-YYYY-NNNNN` for new orders), while internal aliases remain stable with zero migration risk.
- **Next Action:** None required (`RESOLVED`).

---

## DEF-04 · Phase 1 & Phase 5 — Quarantined Legacy Docs, Dynamic `robots.txt` & Constitution Alignment

- **ID & Phase:** `DEF-04` · Phase 1 / Phase 5 (Documentation & Routing Consistency) · **Status:** `RESOLVED`
- **Affected Files / DB Objects:**
  - Quarantined into `_legacy_quarantine/`: `blueprint.md`, `security_spec.md`, `walkthrough.md`
  - Removed static file: `public/robots.txt` (now served exclusively via `workers/index.ts` -> `buildRobotsTxt`)
  - Updated canonical reference: `DPFASHION_PROJECT_CONSTITUTION.md` (Agent A = CMS Operations, Agent B = Customer Support, Bank Transfer deferred, private MFS receipt & R2 backup alignment)
- **Action Taken:** Legacy docs were quarantined into `_legacy_quarantine/`, static `public/robots.txt` was removed, and `DPFASHION_PROJECT_CONSTITUTION.md` now matches Architecture Freeze v1.4 cleanly.
- **Next Action:** None required (`RESOLVED`).

---

## DEF-05 · Phase 4 — Production Runtime Secrets & Turnstile Enforcement Readiness

- **ID & Phase:** `DEF-05` · Phase 4 (Security & Integration Credentials) · **Status:** `DEFERRED (OWNER CLOUDFLARE SECRETS)`
- **Affected Files / DB Objects:** `wrangler.jsonc`, Cloudflare Worker Secrets (`TURNSTILE_SECRET_KEY`, `VITE_TURNSTILE_SITE_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `SSLCZ_STORE_ID`, `SSLCZ_STORE_PASSWD`, `GEMINI_API_KEY`, `META_CAPI_ACCESS_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_URL`, `ALLOWED_ORIGINS`)
- **Why Deferred / Blocked:** Live secrets are managed by the owner in Cloudflare Worker / build settings; `ENABLE_MOCK_FALLBACK` remains `"false"` in production.
- **Safe Current Behavior:** Production hosts fail closed cleanly: missing Turnstile/Service Role/SSLCommerz/Resend secrets return explicit `503`/disabled states without silent fake success, and `CheckoutModal.tsx` blocks online card checkout unless SSLCommerz credentials are configured.
- **Exact Question for Owner:** Which production secrets are currently configured on Worker `dp-studio-store-front` (especially `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, and `SSLCZ_STORE_ID`), and are you ready to enable SSLCommerz live/sandbox keys?

---

## DEF-06 · Phase 4 — Optional Manual Payment Screenshot / Receipt Evidence Upload

- **ID & Phase:** `DEF-06` · Phase 4 (Payments & Non-Public Evidence Boundaries) · **Status:** `CODE COMPLETE · AWAITING LIVE SQL 010`
- **Affected Files / DB Objects:** `supabase/migrations/010_manual_payment_evidence.sql`, `docs/db-reconciliation/03_storage_bucket_hardening.sql`, `orders.payment_proof_path` / `payment_verified_by` / `payment_verified_at` / `payment_rejection_reason`, Storage bucket `order-payment-proofs`, `src/components/CheckoutModal.tsx`, `src/components/admin/AdminOrdersSection.tsx`, `src/components/CustomerPortal.tsx`, `workers/ordersApi.ts`, `workers/adminApi.ts`, `workers/mediaPipeline.ts`
- **Action Taken:** Application code is implemented end-to-end (optional JPEG/PNG/WebP screenshot upload at checkout with magic-byte validation, private non-public Storage uploads, authenticated admin & customer proof viewer routes, TrxID guidance, customer-linked inspection, and strict pre-dispatch gate requiring `paymentVerificationStatus === 'verified'` before shipping/delivering MFS/card orders).
- **Safe Current Behavior Until SQL 010 Applied:** If a live order attaches a receipt screenshot before `010_manual_payment_evidence.sql` is executed on Supabase, checkout validates and places the order cleanly with `TrxID` and logs a non-blocking `paymentProofWarning` rather than dropping the order.
- **Exact Question for Owner:** Execute `supabase/migrations/010_manual_payment_evidence.sql` and `docs/db-reconciliation/03_storage_bucket_hardening.sql` in Supabase SQL Editor when ready to activate live private receipt persistence in `order-payment-proofs`.

---

## DEF-07 · Phase 4 — Cloudflare R2 Bucket & Scheduled Backup Runner Provisioning

- **ID & Phase:** `DEF-07` · Phase 4 (Offsite Backups & Disaster Recovery) · **Status:** `WORKFLOW READY · AWAITING OWNER R2 & SECRETS`
- **Affected Files / DB Objects:** `docs/backup-runner-contract.md`, `.github/workflows/offsite-backup.yml`, `.github/workflows/ci.yml`, Cloudflare R2 bucket (`dp-fashion-backups`)
- **Action Taken:** Added manual `.github/workflows/offsite-backup.yml` (`workflow_dispatch`) implementing encrypted `pg_dump`, authenticated Supabase Storage mirroring (`fuglu-media` + `order-payment-proofs`), `manifest.json` + `SHA256SUMS`, and private R2 upload, alongside `.github/workflows/ci.yml`.
- **Why Still Deferred Live:** Executing `.github/workflows/offsite-backup.yml` requires the owner to provision the private `dp-fashion-backups` R2 bucket and configure GitHub repository secrets (`SUPABASE_DB_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `BACKUP_ENCRYPTION_PASSPHRASE`).
- **Exact Question for Owner:** Once the private `dp-fashion-backups` R2 bucket and GitHub Actions secrets are configured, dispatch `.github/workflows/offsite-backup.yml` (`dry_run: true` first) to verify offsite backups.


