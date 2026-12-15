# DP Fashion — Production Environment & Secrets Checklist

Complete this checklist across **Cloudflare Workers Secrets**, **Cloudflare Workers Vars / `wrangler.jsonc`**, and **Frontend Build Env (`VITE_*`)** before going live. Never place backend secrets into `VITE_*` variables or Git commits.

---

## 1. Frontend Build Variables (Public Client Bundle Only)

Configure in Cloudflare Pages / Vite build environment (or `.env` locally for local verification):

| Variable | Required Value (Production) | Purpose |
|---|---|---|
| `VITE_ENVIRONMENT` | `production` | Locks out client-side demo/mock login buttons and mock fallback |
| `VITE_ENABLE_MOCK_FALLBACK` | `false` | Disables `mockStore.ts` fallback |
| `VITE_APPROVED_PREVIEW_HOSTS` | *(empty in production)* | Preview host override list (only for non-production staging) |
| `VITE_SUPABASE_URL` | `https://tyeebvrgypbjcuivyezz.supabase.co` | Public Supabase project endpoint |
| `VITE_SUPABASE_ANON_KEY` | `<your-supabase-anon-key>` | Public Supabase anonymous key (safe for browser with RLS active) |
| `VITE_TURNSTILE_SITE_KEY` | `<your-turnstile-site-key>` | Public Cloudflare Turnstile widget site key for checkout/contact protection |
| `VITE_META_PIXEL_ID` | `<optional-numeric-pixel-id>` | Default Meta Pixel ID (can also be managed in Admin Integrations) |
| `VITE_GTM_CONTAINER_ID` | `<optional-GTM-XXXX>` | Default Google Tag Manager container ID (can also be managed in Admin Integrations) |

---

## 2. Cloudflare Worker Non-Secret Runtime Variables (`wrangler.jsonc` -> `vars`)

| Variable | Required Production Setting | Notes |
|---|---|---|
| `ENVIRONMENT` | `"production"` | Enforces strict security guards, HTTPS checks, and mock rejection |
| `ENABLE_MOCK_FALLBACK` | `"false"` | Must remain `"false"` in production |
| `APP_URL` | `"https://<your-verified-domain>"` | Canonical store URL for SSLCommerz redirects, email links, and CSRF origin checks |
| `ALLOWED_ORIGINS` | `"https://<your-verified-domain>,https://www.<your-verified-domain>"` | Strict CORS allowlist (comma-separated); leave out wildcard `*` |
| `EMAIL_FROM` | `"orders@<your-verified-domain>"` | Verified sender address configured in Resend |
| `EMAIL_SENDER_NAME` | `"DP Fashion"` | Display name on outgoing customer order emails |
| `GEMINI_MODEL` | `"gemini-4-hydrogen"` *(optional override)* | Defaults to `gemini-4-hydrogen` with automatic `gemini-3.5-flash-lite` fallback |
| `SSLCZ_SANDBOX` | `"true"` (testing) / `"false"` (live) | Switches SSLCommerz between sandbox and live gateway endpoints |

---

## 3. Cloudflare Worker Secrets (`npx wrangler secret put <NAME>`)

Never put these values in `wrangler.jsonc`, `.env.example`, or frontend code:

- [ ] `SUPABASE_URL` — `https://tyeebvrgypbjcuivyezz.supabase.co`
- [ ] `SUPABASE_ANON_KEY` — Supabase public anon key
- [ ] `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key (powers Worker REST/RPC mutations & CAPI order reads)
- [ ] `GEMINI_API_KEY` — Google Gemini API key for Agent A (Admin) and Agent B (Customer Concierge)
- [ ] `RESEND_API_KEY` — Resend API key for transactional order emails (`workers/emailService.ts`)
- [ ] `TURNSTILE_SECRET_KEY` — Cloudflare Turnstile secret key verified on `/api/orders/place` and `/api/support/ticket`
- [ ] `SSLCZ_STORE_ID` — SSLCommerz merchant store ID (required when online card/gateway is enabled)
- [ ] `SSLCZ_STORE_PASSWD` — SSLCommerz merchant store password
- [ ] `META_PIXEL_ID` — Meta Pixel ID for server-side Conversions API (`/api/tracking/meta-capi`)
- [ ] `META_CAPI_ACCESS_TOKEN` — Meta System User / Conversions API access token

### Temporary / Optional Secrets
- [ ] `META_TEST_EVENT_CODE` — Set only while testing events in Meta Events Manager; **delete (`npx wrangler secret delete META_TEST_EVENT_CODE`) before live ad spend**.
- [ ] `APPROVED_PREVIEW_HOSTS` — Staging host allowlist (never needed on custom production domain).
- [ ] `POSTMARK_SERVER_TOKEN` / `EMAIL_WEBHOOK_URL` — Leave unset unless intentionally routing transactional email away from Resend.

---

## 4. Environment Boundary Verification Checklist

- [ ] `.env` is ignored by `.gitignore` and never tracked in Git.
- [ ] `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `RESEND_API_KEY`, `SSLCZ_STORE_PASSWD`, `TURNSTILE_SECRET_KEY`, and `META_CAPI_ACCESS_TOKEN` appear **zero** times in `src/` or `dist/`.
- [ ] Client-side test hook `setTestSupabaseClient()` throws outside Node.js test environments and never runs in browser bundles.
