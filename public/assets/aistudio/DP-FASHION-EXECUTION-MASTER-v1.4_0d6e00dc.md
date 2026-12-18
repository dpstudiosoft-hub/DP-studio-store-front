
Markdown
# DP-FASHION-EXECUTION-MASTER-v1.4.md
# Canonical Autonomous Execution & Governance Contract
# Base Specification: DP Fashion — Architecture Freeze v1.4 (Commit 118025cfaa71aa9cebe29d525677420e0f5f9eb5)

## 0. STRICT SOURCE-OF-TRUTH & ANTI-DRIFT CLAUSE (MANDATORY ON EVERY STEP)
1. Treat THIS FILE (`DP-FASHION-EXECUTION-MASTER-v1.4.md`) and the embedded `DP Fashion — Architecture Freeze v1.4` rules as the SINGLE SOURCE OF TRUTH for every decision, edit, file move, SQL check, UI change, and report.
2. Before ANY action in ANY phase, re-verify compliance against Sections 1, 2, 3, and 4 below.
3. Never silently override a CONFIRMED, OUT OF SCOPE, or DEFERRED rule from Architecture Freeze v1.4.
4. Do NOT stop for intermediate chatter between phases. Execute Phase 0 through Phase 5 continuously in a single run, recording every unresolved ambiguity, missing credential, schema/drift conflict, or risky dependency in `DEFERRED_ISSUES.md` (and in the final report).
5. Only at the VERY END of the full run, output ONE consolidated Execution Report + Deferred Issues Escalation List so the owner can resolve blockers one by one.

## 1. DO'S AND DON'TS (ANTI-HALLUCINATION GUARDRAILS)
### DO'S
- Preserve existing React 19/TS/Vite + Cloudflare Workers + Static Assets (`wrangler.jsonc`) topology.
- Keep Supabase PostgreSQL as the authoritative business database and Supabase Storage as primary media storage (`fuglu-media` references intact unless proven safe).
- Keep COD, Manual Payment (bKash/Nagad/Rocket; TrxID mandatory, screenshot optional), Direct Merchant API adapters (isolated), and SSLCommerz boundaries cleanly separated.
- Keep Bengali/English support and manual editing alongside AI-assisted flows.
- Quarantine proven-unreferenced legacy/dead candidates into `_legacy_quarantine/<original-relative-path>` ONLY after tracing imports, routes, build scripts, DB references, and external callers.
- Log every skipped/blocked item with exact file/object path, reason, and required owner decision in `DEFERRED_ISSUES.md`.

### DON'TS
- NEVER reset, drop, truncate, or rebuild production DB, or rewrite/delete applied migrations.
- NEVER permanently delete legacy files, migrations, originals, or aliases during this run.
- NEVER migrate from Cloudflare Workers + Static Assets to Cloudflare Pages or rename Worker/infrastructure identities.
- NEVER add image, video, or audio generation features or APIs.
- NEVER enable Bank Transfer in initial checkout or set `ENABLE_MOCK_FALLBACK=true` in production.
- NEVER weaken RLS, expose secrets/service keys in client code/logs, or invent an UNRESOLVED permission matrix.
- NEVER claim any test/build/migration passed unless actually executed in the environment.

## 2. PHASE-BY-PHASE AUTONOMOUS EXECUTION PLAN (SINGLE-RUN)

### Phase 0 — Backup Branch & Safety Snapshot (LITERAL COMMANDS)
Execute in a clean shell/git context before touching code (if git/shell is unavailable in the current sandbox, record exact commands in `DEFERRED_ISSUES.md` under `P0-GIT`):
```bash
git status --porcelain
git fetch origin main
git checkout main
git pull --ff-only origin main
git tag -a "backup/freeze-v1.4-baseline" -m "Pre-execution snapshot at 118025cfaa71aa9cebe29d525677420e0f5f9eb5"
git push origin "backup/freeze-v1.4-baseline"
git checkout -b "architecture-refactor-v1.4"
git push -u origin "architecture-refactor-v1.4"
Rollback rule: Never force-push main. To abort, switch back to main or restore from backup/freeze-v1.4-baseline.

Phase 1 — Repository Audit, Contract Map & Quarantine Triage
Inventory all routes, Worker endpoints, RPC calls, auth/role checks, checkout/payment flows, and Fuglu references.

Build CONTRACTS_SNAPSHOT.md (read-only mapping of existing API/DB/UI contracts).

Move ONLY verified dead/duplicate/orphan candidates with zero active references into _legacy_quarantine/. Any candidate with ambiguous/DB/cookie/media references goes to DEFERRED_ISSUES.md instead of moving.

Phase 2 — Database & Drift Readiness (Non-Destructive)
Inspect migrations (including 009 and initialize_first_super_admin signature mismatch) and RLS/Storage guardrail gaps.

Do NOT apply unverified destructive SQL to production. Generate forward-only draft SQL / verification notes under docs/db-reconciliation/ and log live-DB verification needs in DEFERRED_ISSUES.md.

Phase 3 — Clean Modularization & Fuglu Branding Alignment
Refactor oversized modules incrementally while preserving behavior parity.

Replace customer-facing "Fuglu Collection" branding/copy with DP Fashion identity.

Defer risky renames (cookies, bucket/DB aliases, migration filenames) to DEFERRED_ISSUES.md.

Phase 4 — Payments, CRM History & AI/Observability Boundaries
Reconcile checkout/payment UI states (COD preserved, Bank Transfer hidden/deferred, Manual TrxID required & screenshot optional, SSLCommerz/Direct API isolation).

Ensure payment/order fulfillment states stay distinct and TrxID/evidence links are non-public.

Keep Agent A (CMS) & Agent B (Customer Support) scoped; no media generation.

Draft external R2/local backup runner contract (no synchronous Worker ZIP bundling).

Phase 5 — Build/Typecheck Verification & Final Handoff Artifacts
Run available typecheck/lint/build/test commands; record exact pass/fail/skipped status honestly.

Produce DEFERRED_ISSUES.md with IDs (DEF-01, DEF-02, ...), exact blockers, and 1-question-at-a-time resolution prompts for the owner.

Output the single Final Execution Report (no extra phases started).

3. DEFERRED ISSUES ESCALATION FORMAT (DEFERRED_ISSUES.md)
For every pending/unclear item, record:

ID & Phase

Affected Files / DB Objects

Why Deferred / Blocked (e.g., UNRESOLVED D24–D31, missing env/credentials, DB drift, dependency proof needed)

Safe Current Behavior

Exact Question for Owner

4. EMBEDDED ARCHITECTURE FREEZE v1.4 SUMMARY (REFERENCE)
Repo: dpstudiosoft-hub/DP-studio-store-front, ref main, commit 118025cfaa71aa9cebe29d525677420e0f5f9eb5.

Decisions D01–D32 apply as written in DP-FASHION-ARCHITECTURE-FREEZE-v1.4.md (Section 19 & Section 21 Final Implementation Gate).