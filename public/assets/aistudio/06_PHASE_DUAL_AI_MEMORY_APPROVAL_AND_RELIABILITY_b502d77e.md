# Phase 6 — Dual-AI Pipelines, Isolated 15-Message Memory, Permissions, Approval Gate & `23505` Safety

> **DP Studio Rule:** Use **`dpstudio_agent_a_memory_v2`** and **`dpstudio_agent_b_memory_v1`** browser storage namespaces (never reuse another brand's storage prefix!). Keep all failover logic, budgets, security rules, memory caps, and confirmation gates **100% identical**.

---

## 1. Strict Dual-Pipeline Separation (2 Independent 3-Slot Failover Bars)

| Pipeline | Endpoint | Purpose | Allowed Providers | Excluded |
| :--- | :--- | :--- | :--- | :--- |
| **Customer Service** | `/api/agent-b` | Shopper chat (**text & numbers only** — reject media/audio `HTTP 400`, zero file/mic UI) | `Primary` **`@cf/meta/llama-3.1-8b-instruct-fast`** → `Failover 1` **`@cf/meta/llama-3.3-70b-instruct-fp8-fast`** → `Failover 2` **`gemini-helium`** | Media/audio inputs |
| **Store Manager** | `/api/agent-a` | Admin ops, vision photo draft, voice dictation, SEO, 12 store commands | `gemini`, `openai_compatible`, `custom_http` (3 independent slots) | **`workers_ai` STRICTLY excluded** in UI, `POST /api/admin/ai-config`, `test_connection`, & runtime |

> **AI Studio Fast Preset Button (`Customer Service`):** 1-click button configures **`8B → 70B → Gemini`** visibly across all 3 slots!

---

## 2. Failover Reliability, Budgets, Zero Duplicate `70B` & Neuron Protection
- **Total Wall-Clock Budget:** **`22s`** on both pipelines (clamping remaining slot timeouts).
- **Per-Iteration `0ms` 429 Bypass:** Evaluate `isWorkersAiQuotaCooldownActive()` **inside** the `executeWithAiFailover` loop so if Slot 0 (`8B`) hits HTTP `429` daily Neuron exhaustion, Slot 1 (`70B`) is skipped in **`0ms`** straight to Slot 2 (`Gemini`).
- **Zero Duplicate `70B` Execution:** Pass `disableInternalFallback: true` whenever `workersAiSlotCount > 1` (keep automatic internal `8B <-> 70B` fallback only for 1-slot Workers AI configs).
- **Fair Slot Caps (3+ slots):** Cap Slot 0 (`8B-fast`) at **`6000ms`** runtime (`6500ms` test), leaving **`8000ms`** for `70B` and remaining ~`7.5s` for `Gemini`.
- **Independent Per-Slot Circuit Breaker:** `5m` cooldown on `429`/quota exhaustion, `60s` on transient `5xx`/`404`/timeout, half-open last-slot safety, reset on `POST /api/admin/ai-config` or `POST /api/admin/integrations`.
- **Speed & Compatibility:**
  - `useJsonMode: false` on Cloudflare Workers AI (disable slow FSM grammar decoding).
  - Drop `thinkingConfig` on connectivity ping tests & `gemini-3.5-flash-lite`.
  - Unconditional single retry **without `response_format`** on HTTP `400`/`422` external gateway rejections.
  - 60s `configResolver` isolate cache keyed by cache epoch; legacy flat `aiConfig` must **never** hijack dual-pipeline configs.
  - 90s Edge cache for normalized `/api/agent-b` replies (keyed by catalog revision + lang + message hash).
- **Customer Service Abuse & Token Protection:**
  - **`600`-char** message limit (client & server).
  - **`12 req/min`** IP rate limit.
  - Top-6 keyword-relevant compact pipe catalog lines (`selectRelevantProductsForQuery` + `formatCompactCatalogLines`).
  - Expanded Tier 1 zero-token replies (greetings, punctuation-only `?`, 3-zone delivery, returns, payment methods, active promos via `starts_at`/`expires_at`, contact/showroom).
  - `parseCustomerServiceAiOutput` normalizes leading-slash keys (`/reply`, `/recommendedProductIds`, etc.) + client `sanitizeAssistantReply` so raw JSON **never** leaks into chat.
  - Render clickable product cards (`title + BDT price + View arrow`).
- **Store Manager Speed & Reliability:**
  - Slim explicit DB selects on `products` and `categories` (never `select=*`).
  - `resolveDeterministicStoreManagerPlan` (0-LLM fast paths for analytics, single-zone delivery edits, explicit order transitions — **still under RBAC & approval gate!**).
  - Per-command `idempotencyKey` deduplication.
  - Structured **`maxOutputTokens`**: `2200` (`cms_command`), `2048` (`analyze_product_image`, `generate_seo`).
  - **JSON Truncation & 502 Recovery:** `extractGeminiFinishReason`, `extractGeminiResponseText` (candidates-parts fallback), `repairTruncatedJson` (closed & unclosed ```` ```json ```` fences, dangling keys/commas/odd `\`, LIFO brackets), `parseAgentJsonPayload`, 1-shot `COMPACT_JSON_RETRY_INSTRUCTION` compact retry (failing over cleanly if unrecoverable), `formatAgentAiFailureMessage` (never expose raw `SyntaxError` / `"Unterminated string in JSON"`!).
  - **AI Draft → Product Form Redirect** with neutral disabled draft button + inline hint when no photo is loaded.
- **API Key UX & Slot Reorder Safety:**
  - Automatic API key carry-over when shifting a provider (e.g., `Gemini` Failover 1 → Failover 2) without retyping!
  - Explicit `clearApiKey` fixes misleading `Key Saved` badge (`typeof dbAiConfig?.apiKey === 'string'`).
  - Inline `aiTestFeedback` banner + live `latencyMs` readout + per-slot `Test Slot` + `Test Failover Chain`.
  - Never expose raw keys; failover slots never inherit `env.AI_API_KEY`.

---

## 3. Isolated 15-Message Memory Per Agent
- Separate browser storage namespaces:
  - Store Manager (Admin): `dpstudio_agent_a_memory_v2`
  - Customer Service (Admin): `dpstudio_agent_b_memory_v1`
  - Storefront concierge widget: independent state
- Dedicated **"New Chat / Reset Memory"** button + visible message counter per agent.
- Server builders (`formatAgentConversationMemory` in `agentA.ts` & `normalizedHistory` in `agentB.ts`) **filter out cross-agent namespace tags *before* slicing to the latest 15 messages** (`280` chars Agent A / `220` chars Agent B). Neither agent may ever leak messages or drafts into the other!

---

## 4. Open Permissions & Settings Panel + Strict Server-Side Enforcement
- Keep **Permissions & Settings** panel **always open** with all 8 toggles visible.
- Default `read_only: false` when write scopes are enabled; default **`requireApprovalForHighRisk: true`**.
- Enforce **`read_only`** strictly **server-side** in `/api/agent-a` across `cms_command`, `analyze_product_image`, `generate_seo`, and preview mocks — blocking **ALL** mutations with **`HTTP 403`** even if stale write flags remain in DB!
- Enforce disabled scopes strictly server-side with **`HTTP 403`**.

---

## 5. Mandatory Two-Button Confirmation Gate (`pending_action`)
Exact 10 commands in `STORE_MANAGER_APPROVAL_COMMANDS`:
```ts
export const STORE_MANAGER_APPROVAL_COMMANDS = new Set([
  'create_product',
  'update_price',
  'update_stock',
  'toggle_featured',
  'update_seo',
  'delete_product',
  'create_category',
  'update_cms_delivery',
  'update_cms_announcement',
  'update_order_status',
]);
```
- When `requireApprovalForHighRisk` is ON (default), Store Manager **NEVER auto-commits mutations**!
- Returns **`executed: false`**, **`requiresApproval: true`**, and structured **`pending_action`** (`actionType`, `targetEntity`, `targetId`, `computedSlug`, `fields`).
- UI renders **two explicit buttons**:
  1. **`Confirm & Apply`** → executes DB write.
  2. **`Not Confirmed / Edit`** → zero DB writes; asks operator what to adjust.

---

## 6. Deterministic Duplicate-Slug / `23505` Safety (`workers/agentA.ts`)
- Implement `resolveUniqueProductSlug`, `isUniqueSlugViolation`, and `formatSlugConflictMessage` across `create_product`, `analyze_product_image`, and `create_category`.
- Deterministic suffix resolution + single `23505` (`products_slug_key` / `categories_slug_key`) retry.
- Readable EN/BN **`HTTP 409`** message on conflict.
- **Orphan cleanup** if `product_stock` initialization fails after product insert.

---

## 7. Copy-Paste Prompt for Phase 6
```text
Execute Phase 6 using 06_PHASE_DUAL_AI_MEMORY_APPROVAL_AND_RELIABILITY.md.
Verify and update workers/aiProvider.ts, workers/agentA.ts, workers/agentB.ts, workers/adminApi.ts, src/components/admin/AdminAgentSection.tsx, src/components/AIConciergeWidget.tsx, and src/lib/commerce.ts.
- Use DP Studio memory namespaces (`dpstudio_agent_a_memory_v2` / `dpstudio_agent_b_memory_v1`).
- Keep Customer Service `8B -> 70B -> Gemini` visible 3-slot layout, 0ms 429 bypass, zero duplicate 70B, 6s/8s caps inside 22s, text-only 400 guard, Tier 1 zero-token replies, and clickable product link cards.
- Keep Store Manager excluding `workers_ai`, `2200`/`2048` tokens, `repairTruncatedJson` + 1-shot compact retry, `idempotencyKey`, and clean error messages.
- Enforce isolated 15-message memory, always-open Permissions panel + server-side read_only/scope HTTP 403, mandatory two-button Confirm & Apply / Not Confirmed confirmation gate on all 10 commands, and deterministic `23505` slug safety + orphan cleanup.
- Ensure API key carry-over on slot reorder, clearApiKey badge fix, and password-popup-free input.
- Run build, `tsc --noEmit`, and all AI/memory/failover tests.
Return a PASS/FAIL table for every checklist item below.
```

---

## 8. Phase 6 Verification Checklist
- [ ] Dual pipelines strictly separated; Store Manager excludes `workers_ai` everywhere
- [ ] Customer Service visible `8B → 70B → Gemini` 3-slot layout + Fast Preset + `0ms` 429 bypass + zero duplicate `70B`
- [ ] Customer Service rejects media/audio (`HTTP 400`), caps `600` chars & `12 req/min`, clickable product cards, zero raw JSON leaks
- [ ] Store Manager `2200`/`2048` tokens + `repairTruncatedJson` + 1-shot compact retry + clean EN/BN 502 messages
- [ ] Isolated 15-message memory (`dpstudio_agent_a_memory_v2` vs `dpstudio_agent_b_memory_v1`) + Reset buttons + cross-agent filter before slice
- [ ] Always-open Permissions & Settings panel (8 toggles) + server-side `read_only` & disabled-scope `HTTP 403`
- [ ] Mandatory two-button `Confirm & Apply` / `Not Confirmed / Edit` gate on all 10 `STORE_MANAGER_APPROVAL_COMMANDS`
- [ ] `23505` deterministic slug safety + single retry + `HTTP 409` + orphan `product_stock` cleanup
- [ ] API key carry-over on slot reorder + truthful `clearApiKey` badge + password-popup-free masked key input
- [ ] `idempotencyKey` mutation dedup + `resolveDeterministicStoreManagerPlan` zero-LLM fast paths
