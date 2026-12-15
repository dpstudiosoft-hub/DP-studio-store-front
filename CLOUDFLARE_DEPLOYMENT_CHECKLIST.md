# DP Fashion — Cloudflare Worker & Deployment Checklist

**Worker Service Name:** `dp-studio-store-front` *(technical Worker identifier in `wrangler.jsonc` — preserve for existing Worker URL `https://dp-studio-store-front.dpstudio-soft.workers.dev/` and route continuity)*  
**Configuration File:** `wrangler.jsonc`  
**Main Entrypoint:** `workers/index.ts`  
*(Complements `/setup-instructions/02-cloudflare-configuration.txt`)*

---

## 1. Verify `wrangler.jsonc` Configuration

Inspect `wrangler.jsonc` prior to running `wrangler deploy`:

- [ ] `name`: `"dp-studio-store-front"`
- [ ] `main`: `"workers/index.ts"`
- [ ] `compatibility_flags`: `["nodejs_compat"]`
- [ ] `assets.directory`: `"./dist"`
- [ ] `assets.binding`: `"ASSETS"`
- [ ] `assets.not_found_handling`: `"single-page-application"`
- [ ] `assets.run_worker_first`: routes document navigation paths (`/*` excluding static assets `!/assets/*`, `!/src/*`, `!/*.js`, `!/*.css`, images/fonts) plus `/api/*`, `/robots.txt`, `/sitemap.xml` through the Worker first
- [ ] `ratelimits` binding `RATE_LIMITER` (`namespace_id: "1001"`, `limit: 120`, `period: 60`)
- [ ] `vars`:
  - `ENVIRONMENT`: `"production"`
  - `ENABLE_MOCK_FALLBACK`: `"false"`
  - `APP_URL`: Update from placeholder `https://dpfashion.com` to your verified production origin (e.g. `https://www.yourdomain.com`)
  - `EMAIL_FROM`: Update from placeholder `orders@dpfashion.com` to your verified Resend sender address (`orders@yourdomain.com`)
  - Optional `EMAIL_SENDER_NAME`: `"DP Fashion"`

---

## 2. Cloudflare Rate Limiter & Security Checks

- [ ] Confirm in **Cloudflare Dashboard -> Workers & Pages -> `dp-studio-store-front` -> Settings -> Bindings** that Rate Limiting binding `RATE_LIMITER` (`namespace_id: 1001`) is active.
- [ ] *Important:* In `ENVIRONMENT=production`, protected endpoints (`/api/orders/place`, `/api/orders/track`, `/api/orders/invoice`, `/api/agent-a`, `/api/agent-b`, `/api/support/ticket`, `/api/analytics/event`) **fail closed with HTTP 503** if `RATE_LIMITER` is unbound.
- [ ] Configure **Cloudflare Turnstile** widget (`VITE_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`) and whitelist both your custom domain and staging hostname in Turnstile settings.

---

## 3. Build, Secret Binding & Deployment Commands *(Run Externally When Ready)*

> **Note:** Deployment and live secret provisioning were **not** executed in this workspace audit. Run these commands from your authenticated local workstation or CI/CD pipeline:

```bash
# 1. Verify tests, types, and production Vite bundle
npm test
npm run lint
npm run build

# 2. Authenticate Wrangler CLI
npx wrangler login

# 3. Upload Worker secrets (interactive prompts; never commit secret values)
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_ANON_KEY
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put SSLCZ_STORE_ID
npx wrangler secret put SSLCZ_STORE_PASSWD
npx wrangler secret put META_PIXEL_ID
npx wrangler secret put META_CAPI_ACCESS_TOKEN

# 4. Deploy built dist/ assets + Cloudflare Worker
npx wrangler deploy
```

---

## 4. Custom Domain, DNS & Crawlability Architecture Notes

- [ ] **Custom Domain Routing:** Bind your purchased domain in **Cloudflare -> Workers & Pages -> `dp-studio-store-front` -> Settings -> Domains & Routes** with Cloudflare Proxy enabled (orange cloud) and Full (Strict) SSL.
- [ ] **Preview / Staging Crawl Protection:** Requests arriving on `*.workers.dev`, `*.pages.dev`, `*.run.app`, or `localhost` automatically serve `User-agent: *\nDisallow: /` on `/robots.txt` and `noindex, nofollow` in dynamic client/SSR SEO tags.
- [ ] **Edge Worker SSR SEO & Static Asset Routing:** `wrangler.jsonc` routes HTML document requests through `workers/index.ts`, which fetches `dist/index.html` via `env.ASSETS` and injects per-route `<title>`, `<meta name="description">`, `<meta name="robots">`, `<link rel="canonical">`, OpenGraph/Twitter tags, JSON-LD, and real HTTP `404` status via `renderDynamicSeoHtml` (`workers/seoHtml.ts`), while hashed `/assets/*`, JS, CSS, images, and fonts bypass the Worker directly at CDN speed.
- [ ] **Post-Deploy Smoke Checks:**
  - `GET /api/health` -> verify `ok: true`, `runtime: "dp-fashion-worker"`, `emailConfigured: true`, and `sslcommerz.configured` status.
  - `GET /robots.txt` & `GET /sitemap.xml` -> verify production custom domain origin returns `Sitemap: https://<domain>/sitemap.xml` and `.workers.dev` staging origin returns `Disallow: /`.
  - Verify `/api/orders/invoice` accepts `DP-YYYY-NNNNN` order numbers with matching customer phone and returns `application/pdf`.
