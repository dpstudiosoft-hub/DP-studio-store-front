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

## DEF-01 · Phase 2 — Apply Migration `009_super_admin_bootstrap_hardening.sql` to Live Supabase

- **ID & Phase:** `DEF-01` · Phase 2 (Database & Drift Readiness)
- **Affected Files / DB Objects:** `supabase/migrations/009_super_admin_bootstrap_hardening.sql`, `public.initialize_first_super_admin(...)`, `workers/adminApi.ts`
- **Why Deferred / Blocked:** Live Supabase SQL execution is intentionally blocked in this run (`tyeebvrgypbjcuivyezz`). Inspection shows `supabase/migrations/009_super_admin_bootstrap_hardening.sql` defines `public.initialize_first_super_admin(p_uid text, p_expected_email text DEFAULT NULL)` (2-arg), whereas `008_enterprise_hardening_and_rbac.sql` defined the 1-arg `public.initialize_first_super_admin(p_uid text)`. `workers/adminApi.ts` already invokes the 2-arg signature when bootstrapping the first super admin.
- **Safe Current Behavior:** If `009` has not yet been applied to live Supabase, the bootstrap endpoint (`POST /api/admin/bootstrap-super-admin`) will fail cleanly with an RPC parameter error rather than elevating an unverified account, and existing super admin accounts remain unaffected.
- **Exact Question for Owner:** Please run `docs/db-reconciliation/01_verify_live_drift.sql` in the Supabase SQL Editor for project `tyeebvrgypbjcuivyezz` and confirm if `009_super_admin_bootstrap_hardening.sql` (and optional Worker secret `BOOTSTRAP_SUPER_ADMIN_EMAIL`) should now be applied in live Supabase?

---

## DEF-02 · Phase 2 — Reconcile Remote-Only Migration `20261215074230_security_hardening_trigger_functions`

- **ID & Phase:** `DEF-02` · Phase 2 (Database & Drift Readiness)
- **Affected Files / DB Objects:** Live `supabase_migrations.schema_migrations` row `20261215074230_security_hardening_trigger_functions`, trigger functions (`handle_updated_at`, `normalize_email_logs`, `prevent_audit_log_mutation`), and `supabase/migrations/`
- **Why Deferred / Blocked:** Remote migration history contains `20261215074230_security_hardening_trigger_functions` which is missing from the local `supabase/migrations/` folder (`001`–`009`). Live database inspection is required to extract its exact SQL definition before committing a tracking SQL file to Git.
- **Safe Current Behavior:** No existing local migration (`001`–`008`) was altered or reordered, and `docs/db-reconciliation/01_verify_live_drift.sql` provides read-only `SELECT` queries to inspect the live trigger definitions and `search_path` settings without modifying production.
- **Exact Question for Owner:** After running `docs/db-reconciliation/01_verify_live_drift.sql` in Supabase SQL Editor, can you paste the returned `20261215074230` trigger definitions so we can record a matching non-destructive file in `supabase/migrations/`?

---

## DEF-03 · Phase 3 — Risky Technical `fuglu` Aliases (Storage Bucket, SQL Helpers, Headers, Realtime Channel, Order Prefix)

- **ID & Phase:** `DEF-03` · Phase 3 (Clean Modularization & Fuglu Branding Alignment)
- **Affected Files / DB Objects:**
  - Storage bucket & RLS policies: `'fuglu-media'` in `001_init_schema.sql`, `006_security_and_consistency_hardening.sql`, `008_enterprise_hardening_and_rbac.sql`, `workers/mediaPipeline.ts`, `src/lib/supabaseStorage.ts`
  - SQL function: `public.is_fuglu_admin()` in `001_init_schema.sql` (and any dependent RLS policies)
  - Applied migration filename: `supabase/migrations/002_fuglu_master_enhancements.sql`
  - Cache response header: `X-Fuglu-Cache` in `workers/index.ts`
  - Realtime channel name: `.channel('fuglu-live-stock')` in `src/lib/supabaseService.ts`
  - Legacy order prefix regex `/^(DP|FC)-[0-9]{4}-[0-9]{4,8}$/` in `workers/ordersApi.ts` and `src/components/InfoPages.tsx`
  - Security blocklist entry: `'fuglucollection.com'` in `src/lib/mockAccess.ts` & `workers/mockFallback.ts`
- **Why Deferred / Blocked:** Renaming live Supabase Storage bucket `'fuglu-media'`, SQL helper `public.is_fuglu_admin()`, or applied migration `002_fuglu_master_enhancements.sql` requires coordinated database migration, object URL backfilling, and live policy cutover; removing `FC-` prefix regex would break tracking/invoices for historical orders. Zero customer-facing `"Fuglu Collection"` copy remains in the storefront UI.
- **Safe Current Behavior:** All customer-facing titles, meta tags, invoices, emails, and UI labels present **DP Fashion** (`DP-YYYY-NNNNN` for all new orders), while live Storage URLs, RLS helpers, historical `FC-` lookup compatibility, and `'fuglucollection.com'` mock guardrails continue operating cleanly without breakage.
- **Exact Question for Owner:** Should we keep `'fuglu-media'`, `is_fuglu_admin()`, `002_fuglu_master_enhancements.sql`, and historical `FC-` order lookup permanently as backward-compatible internal identifiers, or schedule a separate maintenance window to migrate media objects to a `dp-fashion-media` bucket?

---

## DEF-04 · Phase 1 & Phase 5 — Legacy Docs Alignment (`DPFASHION_PROJECT_CONSTITUTION.md` Divergence) & Shadowed `public/robots.txt`

- **ID & Phase:** `DEF-04` · Phase 1 / Phase 5 (Documentation & Routing Consistency)
- **Affected Files / DB Objects:** `DPFASHION_PROJECT_CONSTITUTION.md`, `blueprint.md`, `security_spec.md`, `walkthrough.md`, `setup-instructions/05-backup-recovery-and-r2-guide.txt`, `public/robots.txt` vs `wrangler.jsonc` (`run_worker_first`)
- **Why Deferred / Blocked:**
  1. `DPFASHION_PROJECT_CONSTITUTION.md` contains conflicting instructions vs `DP-FASHION-EXECUTION-MASTER-v1.4.md` (e.g., Bank Transfer DEC-02/03 and swapped Agent A / Agent B labels). Per Section 0 of `DP-FASHION-EXECUTION-MASTER-v1.4.md`, v1.4 is authoritative, so `DPFASHION_PROJECT_CONSTITUTION.md` was left untouched rather than silently rewritten.
  2. `public/robots.txt` exists in static `public/` while `wrangler.jsonc` routes `/robots.txt` through `workers/index.ts` via `run_worker_first` (`buildRobotsTxt`). Deleting static files was avoided per Phase 1 non-deletion rules.
- **Safe Current Behavior:** `CheckoutModal.tsx`, `workers/ordersApi.ts`, `workers/agentA.ts`, `workers/agentB.ts`, and `AdminAgentSection.tsx` strictly follow Architecture Freeze v1.4 (no Bank Transfer; Agent A = CMS, Agent B = Customer Support), and Cloudflare Workers dynamically serves `/robots.txt` with `Disallow` rules for staging/admin routes.
- **Exact Question for Owner:** Would you like us to quarantine `blueprint.md`, `security_spec.md`, `walkthrough.md`, and remove `public/robots.txt` (since `workers/index.ts` serves `/robots.txt`), and update `DPFASHION_PROJECT_CONSTITUTION.md` to match v1.4?

---

## DEF-05 · Phase 4 — Production Runtime Secrets & Turnstile Enforcement Readiness

- **ID & Phase:** `DEF-05` · Phase 4 (Security & Integration Credentials)
- **Affected Files / DB Objects:** `wrangler.jsonc`, `.env` / Cloudflare Worker Secrets (`TURNSTILE_SECRET_KEY`, `VITE_TURNSTILE_SITE_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `SSLCZ_STORE_ID`, `SSLCZ_STORE_PASSWD`, `GEMINI_API_KEY`, `META_CAPI_ACCESS_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_URL`, `ALLOWED_ORIGINS`)
- **Why Deferred / Blocked:** Live secrets cannot be read or provisioned from the workspace sandbox; `ENABLE_MOCK_FALLBACK` must remain `"false"` in production.
- **Safe Current Behavior:** Production hosts fail closed cleanly: `ENABLE_MOCK_FALLBACK` defaults to `"false"`, missing Turnstile/Service Role/SSLCommerz/Resend secrets return explicit `503`/disabled statuses without silent fake success, and `CheckoutModal.tsx` disables the online card payment option unless SSLCommerz credentials are configured.
- **Exact Question for Owner:** Which production secrets are currently set in Cloudflare Worker (`dp-studio-store-front`) and Vite build environment (especially `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, and `SSLCZ_STORE_ID`), and are you ready to enable SSLCommerz live/sandbox keys?

---

## DEF-06 · Phase 4 — Optional Manual Payment Screenshot / Receipt Evidence Upload

- **ID & Phase:** `DEF-06` · Phase 4 (Payments & Non-Public Evidence Boundaries)
- **Affected Files / DB Objects:** `docs/db-reconciliation/02_draft_manual_payment_evidence_forward.sql`, `orders.payment_proof_path`, Supabase Storage bucket `order-payment-proofs`, `src/components/CheckoutModal.tsx`, `workers/ordersApi.ts`
- **Why Deferred / Blocked:** Architecture Freeze v1.4 requires manual MFS (`bkash | nagad | rocket`) Transaction ID (`paymentReference`) to be mandatory and receipt screenshot uploads to be optional and stored **non-publicly** (never in public `fuglu-media`). Creating the private bucket (`order-payment-proofs`) and column `orders.payment_proof_path` requires live DB migration approval.
- **Safe Current Behavior:** `CheckoutModal.tsx` enforces mandatory Transaction ID entry for `bkash`/`nagad`/`rocket`, displays a clear bilingual transparency note explaining receipt upload is gated behind private storage, `ordersApi.ts` marks manual orders `manual_unverified` separately from fulfillment `status`, and `docs/db-reconciliation/02_draft_manual_payment_evidence_forward.sql` provides the ready-to-review forward-only draft DDL.
- **Exact Question for Owner:** Do you approve applying `docs/db-reconciliation/02_draft_manual_payment_evidence_forward.sql` to create the private `order-payment-proofs` bucket and `orders.payment_proof_path` column so we can wire signed Worker evidence uploads/previews in the next release?

---

## DEF-07 · Phase 4 — Cloudflare R2 Bucket & Scheduled Backup Runner Provisioning

- **ID & Phase:** `DEF-07` · Phase 4 (Offsite Backups & Disaster Recovery)
- **Affected Files / DB Objects:** `docs/backup-runner-contract.md`, external GitHub Actions workflow / CLI runner, Cloudflare R2 bucket (`dp-fashion-backups`)
- **Why Deferred / Blocked:** Provisioning a private Cloudflare R2 bucket, S3 API tokens, `SUPABASE_DB_URL`, and `BACKUP_ENCRYPTION_PASSPHRASE` requires owner Cloudflare/Supabase credentials outside the workspace sandbox.
- **Safe Current Behavior:** Synchronous ZIP bundling is explicitly excluded from `workers/index.ts` and `workers/adminApi.ts` (avoiding Cloudflare Worker timeouts/memory exhaustion), and `docs/backup-runner-contract.md` defines the exact encrypted `pg_dump` + Storage sync + monthly restore drill contract.
- **Exact Question for Owner:** Once you create the private `dp-fashion-backups` R2 bucket and generate scoped S3 credentials, would you like us to add the scheduled `.github/workflows/offsite-backup.yml` runner implementing `docs/backup-runner-contract.md`?
