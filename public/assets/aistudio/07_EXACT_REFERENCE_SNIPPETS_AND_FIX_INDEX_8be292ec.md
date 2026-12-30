# Reference Snippets & 29-Item Symptom → Exact Fix Playbook

> Use this file as a **drop-in safety net** when applying Phases 2–6. Every snippet below is brand-neutral and uses semantic tokens — adapt colors/fonts to **DP Fashion's own palette**.

---

## 1. Exact `AdminUploadThumb` Component (`src/components/admin/AdminUploadThumb.tsx`)
```tsx
import { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { isSafeMediaUrl } from '../../lib/commerce';

interface AdminUploadThumbProps {
  url?: string | null;
  alt: string;
  size?: 'sm' | 'md';
  objectFit?: 'cover' | 'contain';
  emptyLabel?: string;
}

export function AdminUploadThumb({
  url,
  alt,
  size = 'sm',
  objectFit = 'cover',
  emptyLabel = 'No preview',
}: AdminUploadThumbProps) {
  const cleanUrl = typeof url === 'string' ? url.trim() : '';
  const safeUrl = cleanUrl && isSafeMediaUrl(cleanUrl) ? cleanUrl : '';
  const [failedUrl, setFailedUrl] = useState<string>('');

  useEffect(() => {
    if (failedUrl && failedUrl !== safeUrl) {
      setFailedUrl('');
    }
  }, [failedUrl, safeUrl]);

  const sizeClass = size === 'md' ? 'w-10 h-10' : 'w-9 h-9';
  const showImage = Boolean(safeUrl && failedUrl !== safeUrl);

  if (showImage) {
    return (
      <span
        className={`${sizeClass} rounded-lg overflow-hidden border border-current/25 bg-white inline-flex items-center justify-center shrink-0 shadow-xs`}
        title={alt}
      >
        <img
          src={safeUrl}
          alt={alt}
          onError={() => setFailedUrl(safeUrl)}
          className={`w-full h-full ${objectFit === 'contain' ? 'object-contain p-0.5' : 'object-cover'}`}
        />
      </span>
    );
  }

  return (
    <span
      className={`${sizeClass} rounded-lg border border-dashed border-current/20 bg-black/[0.03] opacity-70 inline-flex items-center justify-center shrink-0`}
      title={emptyLabel}
      aria-label={emptyLabel}
    >
      <ImageIcon className="w-3.5 h-3.5 opacity-60" />
    </span>
  );
}
```

---

## 2. Exact `StorefrontProductCard` Fixed-Slot Skeleton
*(Style colors/borders with DP Fashion's palette tokens; keep **every height & flex class identical** so cards never stagger!)*
```tsx
<article className="group h-full overflow-hidden flex flex-col justify-between rounded-xl sm:rounded-2xl border transition-colors">
  {/* 1. Uniform 3:4 Portrait Image w/ object-top — NO corner discount stickers */}
  <div className="relative">
    <button type="button" onClick={openProduct} className="text-left block w-full overflow-hidden">
      <MediaImage aspectClass="aspect-[3/4]" imgClassName="object-top" zoomOnHover ... />
    </button>
    <button type="button" aria-label={...} className="absolute top-2.5 right-2.5 sm:top-3 sm:right-3 w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shadow-sm">
      <Heart className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
    </button>
  </div>

  {/* 2. Symmetrical Body */}
  <div className="p-3 sm:p-5 flex-1 flex flex-col justify-between gap-2.5 sm:gap-3.5">
    <div className="space-y-1.5">
      {/* Row 1: Single-line Category + Stock */}
      <div className="h-4 flex items-center justify-between gap-2 text-[10px] sm:text-[11px]">
        <span className="truncate min-w-0 font-medium">{categoryLabel}</span>
        <span className="shrink-0 whitespace-nowrap font-semibold">{stockLabel}</span>
      </div>

      {/* Row 2: Fixed 2-line Title */}
      <button type="button" className="text-left w-full text-[13px] sm:text-lg font-semibold leading-[1.35] line-clamp-2 min-h-[2.25rem] sm:min-h-[3.05rem]">
        {title}
      </button>

      {/* Desktop Subtitle Slot (reserved 1-line) */}
      <p className="hidden sm:block text-xs truncate h-4">{subtitle || ''}</p>

      {/* Row 3: Reserved Color Swatches Slot (blank when none!) */}
      <div className="h-6 sm:h-7 flex items-center gap-1.5" aria-hidden={colors.length === 0 || undefined}>
        {/* max 5 swatches */}
      </div>
    </div>

    {/* Row 4 & 5: Price + Inline Discount Badge + Full-Width CTA */}
    <div className="mt-auto pt-2.5 sm:pt-3 border-t space-y-2.5">
      <div className="flex items-center justify-between gap-1.5 min-h-[24px]">
        <div className="flex items-baseline gap-1.5 min-w-0 overflow-hidden">
          <span className="tabular-nums text-[13px] sm:text-base font-bold whitespace-nowrap">{price}</span>
          {hasDiscount && <span className="tabular-nums text-[10px] sm:text-xs line-through whitespace-nowrap">{comparePrice}</span>}
        </div>
        {discountPercent > 0 && (
          <span className="shrink-0 px-1.5 py-0.5 rounded tabular-nums text-[10px] sm:text-[11px] font-bold whitespace-nowrap">
            -{discountPercent}%
          </span>
        )}
      </div>

      <button type="button" className="w-full h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center whitespace-nowrap">
        <span className="truncate">{ctaLabel}</span>
      </button>
    </div>
  </div>
</article>
```

---

## 3. Essential CSS Rules (`src/index.css`)
```css
html,
body {
  overscroll-behavior-y: none;
}

/* Strictly zero excessive letter-spacing for Bengali conjuncts (যুক্তাক্ষর) */
html[lang="bn"] body,
html[lang="bn"] h1,
html[lang="bn"] h2,
html[lang="bn"] h3,
html[lang="bn"] h4,
html[lang="bn"] p,
html[lang="bn"] button,
html[lang="bn"] a {
  letter-spacing: 0;
}
```

---

## 4. Exact `Permissions-Policy` & `public/.assetsignore`
- **`public/.assetsignore`:**
  ```
  assets/aistudio/
  docs/
  ```
- **Both `workers/index.ts` AND `public/_headers`:**
  ```
  Permissions-Policy: camera=(), microphone=(self), geolocation=()
  ```
- **Explicit Worker `404` guard before `env.ASSETS.fetch`:**
  ```ts
  if (
    url.pathname === '/docs' ||
    url.pathname.startsWith('/docs/') ||
    url.pathname === '/assets/aistudio' ||
    url.pathname.startsWith('/assets/aistudio/')
  ) {
    return attachCors(
      Response.json({ error: 'Not found.' }, { status: 404, headers: NO_STORE_HEADERS }),
      cors
    );
  }
  ```

---

## 4A. `ParallaxAtelierFrame` `useScroll` Hydration Guard (`src/components/MotionPrimitives.tsx`)
```tsx
function ParallaxMotionContent({
  targetRef,
  children,
}: {
  targetRef: { current: HTMLDivElement | null };
  children: ReactNode;
}) {
  const { scrollYProgress } = useScroll({
    target: targetRef,
    offset: ['start end', 'end start'],
  });
  const y = useTransform(scrollYProgress, [0, 1], [-10, 14]);
  const frameY = useTransform(scrollYProgress, [0, 1], [8, -10]);
  return (
    <>
      <motion.div style={{ y: frameY }} className="hidden sm:block absolute -inset-3 rounded-2xl border pointer-events-none" aria-hidden="true" />
      <motion.div style={{ y }} className="relative">{children}</motion.div>
    </>
  );
}

export function ParallaxAtelierFrame({ children, className = '' }: { children: ReactNode; className?: string }) {
  const prefersReduced = useReducedMotion();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  if (prefersReduced) return <div className={className}>{children}</div>;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {hydrated && containerRef.current ? (
        <ParallaxMotionContent targetRef={containerRef}>{children}</ParallaxMotionContent>
      ) : (
        <div className="relative">{children}</div>
      )}
    </div>
  );
}
```

## 4B. White Frosted Glass Notification CSS for DP Fashion (`src/index.css`)
*(Light white translucent frosted glass requested specifically for DP Fashion — **using the exact same sleek single-row bottom-center layout as FUGLU** between the two corner FABs on `lg:`/`xl:` and compact centered card above FABs on mobile, with outer positioning wrapper `fixed bottom-[68px] lg:bottom-5 left-1/2 -translate-x-1/2` so `-translate-x-1/2` never clashes with `frostedFloat55`! Do NOT alter FUGLU's dark obsidian glass!)*
```css
@keyframes frostedFloat55 {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-3px); }
}

.frosted-glass-float {
  background: linear-gradient(
    135deg,
    rgba(255, 255, 255, 0.72) 0%,
    rgba(244, 246, 250, 0.52) 55%,
    rgba(255, 255, 255, 0.66) 100%
  );
  backdrop-filter: blur(22px) saturate(165%);
  -webkit-backdrop-filter: blur(22px) saturate(165%);
  border: 1px solid rgba(255, 255, 255, 0.75);
  box-shadow:
    0 18px 40px -14px rgba(15, 20, 30, 0.16),
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    inset 0 -1px 0 rgba(15, 20, 30, 0.06);
  color: #161614;
  animation: frostedFloat55 5.5s ease-in-out infinite;
}

.frosted-glass-float:hover,
.frosted-glass-float:focus-within {
  animation-play-state: paused;
}

@media (prefers-reduced-motion: reduce) {
  .frosted-glass-float {
    animation: none !important;
  }
}
```

## 4C. `isColorNotApplicable` Helper (`src/lib/commerce.ts`)
```ts
export function isColorNotApplicable(colorName?: string | null): boolean {
  const normalized = (colorName || '').trim().toLowerCase();
  return (
    !normalized ||
    normalized === 'n/a' ||
    normalized === 'na' ||
    normalized === 'none' ||
    normalized === 'প্রযোজ্য নয়' ||
    normalized === 'প্রযোজ্য নয়'
  );
}
```

---

## 5. Exact 29-Item Symptom → Root Cause → Exact Fix Playbook

| # | Symptom | Root Cause | Exact Fix |
| :---: | :--- | :--- | :--- |
| 1 | Admin login takes 5–8s / flashes "Access Denied" | JS client Web Lock + uncached auth + missing `skipDbConfigResolve` | Direct REST `/rest/v1/admins` first, `resolveCachedAdminAuth` (30s), exact `skipDbConfigResolve`, `TOKEN_REFRESHED` skip, `authChecking` spinner, reuse `verifiedRole` |
| 2 | Customer Service AI slow / times out | `response_format` FSM decoding on edge AI + `thinkingConfig` + invisible `70B` | `useJsonMode: false`, drop `thinkingConfig` on pings/`flash-lite`, visible `8B → 70B → Gemini`, `0ms` 429 bypass, `6s`/`8s` slot caps in `22s` |
| 3 | Product save fails: `tags is text[] but jsonb` / `42804` | `save_product_atomic` passed JSONB into `text[]` | Apply Migration `020` + keep PostgREST upsert fallback on `42804` |
| 4 | `Minified React error #31` (`object with keys`) | Raw API error object rendered in JSX | Parse ALL errors via recursive `toReadableErrorMessage(input, fallback)` |
| 5 | `Minified React error #310` (hook count mismatch) | Hooks placed below `if (!authUser \|\| !isAdmin) return` | Move ALL hooks unconditionally above every early `return` |
| 6 | Chrome `"Save password?"` popup on AI API key input | `type="password"` triggers password manager | Use `type="text"` + `WebkitTextSecurity: 'disc'` + `autoComplete="new-password"` + `data-bwignore="true"` |
| 7 | Internal docs/attachments accessible publicly | Static asset bypass before Worker | Add `public/.assetsignore` + explicit Worker `404` on `/docs/*` & `/assets/aistudio/*` |
| 8 | AI Customer Service hides live promo codes | Queried phantom column `valid_until` | Query real columns `starts_at, expires_at` + purge cache on save/delete |
| 9 | Microphone blocked even when Allowed in browser | `Permissions-Policy: microphone=()` | Change to `microphone=(self)` in BOTH `workers/index.ts` and `public/_headers` + call `getUserMedia` first |
| 10 | Android Chrome white flicker on overscroll | Native browser bounce background | Add `overscroll-behavior-y: none` + `OverscrollEdgeGlow` on non-admin routes |
| 11 | Admin save/error alerts missed when scrolled down | Inline page-top banner scrolls out of view | Fixed viewport-top toast (`z-[120]`, `4.5s` ok / manual `×` error) + `onNotify` bubbling |
| 12 | `Key Saved` badge stays after clearing API key | Summary preferred `env.AI_API_KEY` over empty string `''` | Honor `typeof dbAiConfig?.apiKey === 'string'` in `getPublicAiProviderSummary` + pass `AI_API_KEY: nextApiKey` |
| 13 | `POST /api/admin/promo-pages` returns 404/blocked | Route allowlist only checked `startsWith('/api/admin/promo-pages/')` | Add exact match `pathname === '/api/admin/promo-pages'` |
| 14 | Broken Bengali conjuncts (যুক্তাক্ষর) | Non-zero `letter-spacing` on Bengali headings/buttons | Apply `letter-spacing: 0` under `html[lang="bn"]` |
| 15 | `Uncaught Error: Target ref is defined but not hydrated` (`useScroll`) | `motion/react` `useScroll` ran before `containerRef.current` mounted | Unconditionally mount `<div ref={containerRef}>` and render `<ParallaxMotionContent>` only when `hydrated && containerRef.current` |
| 16 | Bulky/pink floating notification overlapping hero/FABs | Oversized top card with clashing rose text & top positioning | Restyle `.frosted-glass-float*` to sleek compact horizontal frosted 2.5D glass (DP Fashion palette, zero pink/rose text, `5.5s` bob, hover/focus pause); dock `BrowserPermissionsPrompt` at `bottom-20 left-3`, `GlobalErrorBanner` at `bottom-20 right-3`, Admin toast at `top-4 right-5 max-w-[380px]` |
| 17 | Blanket category color stripping hides valid shades (e.g., lipstick) | Legacy category-ID exclusion stripped all color swatches | Remove blanket category color checks in UI, `workers/agentB.ts`, and SQL `place_order_atomic`; filter ONLY `isColorNotApplicable` (`''`, `'n/a'`, `'na'`, `'none'`, `'প্রযোজ্য নয়'`, `'প্রযোজ্য নয়'`) |
| 18 | Unpaid COD `delivered` orders inflate revenue & loyalty spend | Revenue summed `status !== 'cancelled'` instead of paid-and-delivered | Enforce `isOrderRealizedPaidAndDelivered` (`status === 'settled' \|\| (status === 'delivered' && paymentVerificationStatus === 'verified')`) in Admin KPIs, SQL `get_admin_order_analytics`, and Customer Loyalty Progress |
| 19 | Unbounded additive discount stacking erodes margin | Category % and promo % summed blindly with no mode/cap | Use `computeOrderDiscounts` (client + Worker + SQL `place_order_atomic`) with 4-mode `stackingMode` (`stack` sequential compounding, `best_only`, `category_only`, `promo_only`), `maxTotalDiscountBDT`, and offer-item exemptions |
| 20 | Store Manager claims product saved before DB write / draft button attaches to wrong reply bubble | Silent draft writes or `agentCommandOutput` `useEffect` racing after `handleSendActiveChat` | Add `prepare_product_draft` (`executed: false`, zero DB writes), anti-hallucination prompt, `create_product` DB readback `verifiedSaved`, skip `setAgentCommandOutput` in `AdminPortal.tsx` for inline draft/verified replies, and always append fresh assistant bubble in `AdminAgentSection.tsx` |
| 21 | Build/TS errors after adding `DraftReviewModal` & `cs_daily_stats` | Importing uninstalled `framer-motion`, omitting required `ProductVariant.sku`, missing `'cs_daily_stats'` in `buildMockAgentAResponse` | Import `AnimatePresence`/`motion` from `motion/react`, generate `sku` on every `ProductVariant` in `handleSaveDraftProduct`, and add `'cs_daily_stats'` union + handler in `workers/mockFallback.ts` |
| 22 | Pending Orders KPI card stops bouncing despite pending count > 0 | `.atelier-panel:hover` `transform: none` or `transition-all` overrode keyframe animation; container lacked headroom | Define `@keyframes pendingOrderCuteHop` (`-12px` lift, `±6px` sway, `±2.6deg` tilt) + `.atelier-panel.order-alert-card-pulse` (`:hover` + `!important`) AFTER `.atelier-panel:hover`, use `transition-colors` + `pt-3 overflow-visible` |
| 23 | CSV / log exports fail silently & `'errors'` filter returns empty | Detached `<a>` element revoked immediately before browser download; PostgREST `system_logs` omitted failed transaction/comms tables | Append `<a>` to `document.body` and delay `URL.revokeObjectURL` by `4000ms`; push down `categoryFilter` on `system_logs` and merge failed rows from `payment_transactions`/`email_logs`/`sms_logs` under `'errors'`; add Diagnostic JSON export |
| 24 | Model foreheads cropped on portrait cards & Store Manager creates duplicate products on re-save | Portrait cards used `object-center`; AI draft generated new `-<ts>` slugs instead of matching existing products | Use `aspect-[3/4]` + `object-top` on portrait `MediaImage`/cards (keep `object-center` on landscape Hero), remove `.slice(0, 6)` storefront caps, enforce `!id` duplicate guard in `POST /api/admin/products` + pre-save `existingProductMatch`, and clear active draft post-save |
| 25 | Turnstile spins slowly & blocks first checkout clicks | `MAX_AUTO_RETRIES=1`, `8s` timeout, `elapsedMs>=6000`, and `formOpenedAtRef` reset on zone/payment/promo change | Preload script via `preloadTurnstileScript()` on Cart/Checkout open; `SCRIPT_TIMEOUT_MS=4500`, `VERIFY_TIMEOUT_MS=5000`, `MAX_AUTO_RETRIES=0`; move `formOpenedAtRef = Date.now()` into `[open]`-only effect; align `stalledWhileLoading` to `elapsedMs >= 1500` |
| 26 | Buttons inside Admin System Logs panel unclickable | Container `.atelier-panel` hover tilt / `:active` scale shifted inner buttons off cursor | Scope hover tilt & `:active` scale strictly to `button.atelier-panel` / `a.atelier-panel`; add `requestIdRef` guard, real `<button>` View/Hide (`stopPropagation`), dismissible notices, and `document.body` portal modal (`z-[110]`) |
| 27 | Invoice logo reshaped/replaced with vector monogram | Stylized SVG monogram substituted for client brand crest | Embed **DP Fashion's exact original crest logo** at native `1:1` ratio in both web `LuxuryCommercialInvoice.tsx` (`onError` guard) and backend `workers/pdfInvoice.ts` (`doc.embedJpg`) |
| 28 | Pull-to-refresh blocked at top of page | `overscroll-behavior-y: none` stopped native Chrome pull-to-refresh | Add deliberate 3-pull/3-flick reload at top inside `OverscrollEdgeGlow` (touch `>=52px`, wheel `>=24`, `420ms` cooldown, `2600ms` reset) while keeping elastic arc animation on pulls 1 & 2 |
| 29 | Transient dynamic import chunk error crashes storefront | Bare `React.lazy` failed on flaky network / preview reload | Wrap lazy components in `lazyWithRetry` (2 retries with backoff) and give optional `AIConciergeWidget` a silent `() => null` fallback |

---

## 6. Copy-Paste Prompt for Phase 7 (Verify All 24 Fixes)
```text
Use 07_EXACT_REFERENCE_SNIPPETS_AND_FIX_INDEX.md to audit DP Fashion line-by-line for ALL 29 known bugs/pitfalls.
Do NOT guess — actually inspect the files and fix any gap you find while keeping DP Fashion's own design palette, layout, and single category.
Return a 29-row PASS/FIXED/FAIL table with the exact file path and line reference for each fix.
```
