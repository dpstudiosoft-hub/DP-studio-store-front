# DP Fashion — Cloudflare Worker & Deployment Checklist

**Worker Service Name:** `dp-studio-store-front` *(technical Worker identifier in `wrangler.jsonc` — preserve for existing Worker URL `https://dp-studio-store-front.dpstudio-soft.workers.dev/` and route continuity)*  
**Configuration File:** `wrangler.jsonc`  
**Main Entrypoint:** `workers/index.ts`  
**Wrangler CLI:** Pinned in `package.json` `devDependencies` (`"wrangler": "^4.173.1"`)  
*(Supersedes historical `/setup-instructions/02-cloudflare-configuration.txt` Pages-era notes such as `wrangler.toml` and `public/_redirects`)*

---

## 1. Verify `wrangler.jsonc` Configuration

Inspect `wrangler.jsonc` prior to running `npx wrangler deploy`:

- [x] `name`: `"dp-studio-store-front"`
- [x] `main`: `"workers/index.ts"`
- [x] `compatibility_flags`: `["nodejs_compat"]`
- [x] `assets.directory`: `"./dist"`
- [x] `assets.binding`: `"ASSETS"`
- [x] `assets.not_found_handling`: `"single-page-application"`
- [x] `assets.run_worker_first`:
  - Uses `"/*"` as the sole positive rule so document navigation routes (`/`, `/shop`, `/product/*`, `/category/*`, `/wholesale`, `/collections`, `/track`, `/admin`, unknown 404s), `/api/*`, `/robots.txt`, and `/sitemap.xml` invoke `workers/index.ts` first.
  - Excludes static assets via negative patterns (`!/assets/*`, `!/src/assets/*`, `!/*.js`, `!/*.mjs`, `!/*.css`, `!/*.jpg`, `!/*.jpeg`, `!/*.png`, `!/*.webp`, `!/*.gif`, `!/*.avif`, `!/*.svg`, `!/*.ico`, `!/*.woff`, `!/*.woff2`, `!/*.ttf`, `!/*.eot`, `!/*.map`) without excluding `.html`, `.txt`, or `.xml`.
  - **Do NOT re-add** `/api/*`, `/robots.txt`, or `/sitemap.xml` while `"/*"` is present — Wrangler's `validateStaticRoutingRules` rejects narrower positive routes covered by `"/*"` (`rule '/*' makes it redundant`).
- [x] `ratelimits` binding `RATE_LIMITER` (`namespace_id: "1001"`, `limit: 120`, `period: 60`)
- [ ] `vars` *(verify before custom-domain cutover)*:
  - `ENVIRONMENT`: `"production"`
  - `ENABLE_MOCK_FALLBACK`: `"false"`
  - `APP_URL`: Update from placeholder `https://dpfashion.com` to your verified production origin (e.g. `https://www.yourdomain.com`)
  - `EMAIL_FROM`: Update from placeholder `orders@dpfashion.com` to your verified Resend sender address (`orders@yourdomain.com`)
  - `EMAIL_SENDER_NAME`: `"DP Fashion"`
  - Optional `ALLOWED_ORIGINS`: comma-separated apex + `www` production origins

---

## 2. Cloudflare Rate Limiter, Turnstile & Bun Lockfile Notes

- [ ] Confirm in **Cloudflare Dashboard -> Workers & Pages -> `dp-studio-store-front` -> Settings -> Bindings** that Rate Limiting binding `RATE_LIMITER` (`namespace_id: 1001`) is active.
- [ ] *Important:* In `ENVIRONMENT=production`, protected endpoints (`/api/orders/place`, `/api/orders/track`, `/api/orders/invoice`, `/api/agent-a`, `/api/agent-b`, `/api/support/ticket`, `/api/analytics/event`) **fail closed with HTTP 503** if `RATE_LIMITER` is unbound.
- [ ] Configure **Cloudflare Turnstile** widget (`VITE_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`) and whitelist both your custom domain and staging hostname (`dp-studio-store-front.dpstudio-soft.workers.dev`) in Turnstile settings.
- [ ] **Cloudflare Builds `bun install` Warning Note:** `bun.lock` records `hasInstallScript: true` for `esbuild`. Cloudflare Builds blocks untrusted `postinstall` scripts by default (`Blocked postinstall` warning). Do **not** add `trustedDependencies` blindly; `vite build` uses prebuilt `@esbuild/linux-x64` binaries without running fallback `postinstall` scripts.

---

## 3. Staged Verification & Deployment Commands

> **Workspace Boundary Note:** Live secret provisioning and remote `wrangler deploy` were **not** executed from this sandboxed workspace. Only local build validation and `npx wrangler deploy --dry-run` were executed here.

### Stage 1 — Local Pre-Deploy Validation
```bash
npm test
npm run lint
npm run build
npx wrangler deploy --dry-run --outdir /tmp/wrangler-dry-run && rm -rf /tmp/wrangler-dry-run
```

### Stage 2 — Staging Deployment (`workers.dev`)
```bash
npx wrangler login

# Upload Worker secrets (interactive prompts; never commit secret values)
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

# Deploy Worker + static dist/ bundle
npx wrangler deploy
```
Then verify on `https://dp-studio-store-front.dpstudio-soft.workers.dev/`:
- `GET /robots.txt` returns `User-agent: *\nDisallow: /`
- Document HTML includes `<meta name="robots" content="noindex, nofollow" />`
- `GET /api/health` returns `ok: true`, `runtime: "dp-fashion-worker"`, `emailConfigured: true`
- Unknown path returns real HTTP `404` HTML
- `/assets/*.js` & `/assets/*.css` serve with `Content-Type` matching assets (not SSR HTML)

### Stage 3 — Production Cutover Checklist
- [ ] Bind custom domain in **Cloudflare -> Workers & Pages -> `dp-studio-store-front` -> Settings -> Domains & Routes** with Cloudflare Proxy enabled and Full (Strict) SSL.
- [ ] Set `APP_URL`, `ALLOWED_ORIGINS`, `EMAIL_FROM`, `VITE_SUPABASE_*`, `VITE_TURNSTILE_SITE_KEY`, `VITE_ENVIRONMENT=production`, `VITE_ENABLE_MOCK_FALLBACK=false` and rebuild `dist/` before deploying.
- [ ] Verify custom domain `GET /robots.txt` returns `Sitemap: https://<domain>/sitemap.xml`, `GET /sitemap.xml` returns catalog URLs, SSLCommerz live/sandbox `SSLCZ_SANDBOX` matches intent, and temporary `META_TEST_EVENT_CODE` is deleted.
