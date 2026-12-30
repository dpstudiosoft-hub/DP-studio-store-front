import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (relPath: string) => fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

describe('Phase 3: Storefront UI Symmetry, Spacing, Zero-Numbering & Single-Category Adaptation', () => {
  it('StorefrontProductCard uses uniform aspect-[4/5] with object-top and removes legacy isCosmeticsCategory gating', () => {
    const src = read('src/components/StorefrontProductCard.tsx');
    assert.match(src, /aspectClass="aspect-\[4\/5\]"/);
    assert.match(src, /imgClassName="object-top"/);
    assert.doesNotMatch(src, /isCosmeticsCategory/);
    assert.match(src, /h-6 sm:h-7/);
    assert.match(src, /h-4 flex items-center justify-between/);
  });

  it('ProductDetailModal and App.tsx remove legacy isCosmeticsCategory color stripping', () => {
    const modal = read('src/components/ProductDetailModal.tsx');
    const app = read('src/App.tsx');
    assert.doesNotMatch(modal, /isCosmeticsCategory/);
    assert.doesNotMatch(app, /isCosmeticsCategory/);
    assert.match(modal, /aspectClass="aspect-\[4\/5\]"/);
    assert.match(modal, /imgClassName="object-top"/);
  });

  it('HeroMediaFrame sets explicit object-center framing for landscape hero media', () => {
    const hero = read('src/components/HeroMediaFrame.tsx');
    assert.match(hero, /object-cover object-center/);
    assert.match(hero, /max-w-\[38%\] max-h-\[44%\]/);
  });

  it('HeaderNav includes permanent Offers / অফার link and single-line announcement bar', () => {
    const header = read('src/components/HeaderNav.tsx');
    assert.match(header, /path: '\/promo', labelEn: 'Offers', labelBn: 'অফার'/);
    assert.match(header, /whitespace-nowrap/);
    assert.match(header, /sticky top-2 sm:top-3/);
  });

  it('index.css defines .offer-carousel-track, frostedFloat55, dp-frosted-bar, overscroll-behavior-y: none, and bn letter-spacing: 0', () => {
    const css = read('src/index.css');
    assert.match(css, /\.offer-carousel-track/);
    assert.match(css, /@keyframes frostedFloat55/);
    assert.match(css, /\.dp-frosted-bar/);
    assert.match(css, /animation-play-state: paused/);
    assert.match(css, /overscroll-behavior-y:\s*none/);
    assert.match(css, /letter-spacing:\s*0\s*!important/);
    assert.match(css, /@page\s*\{[^}]*size:\s*A4 portrait/s);
  });

  it('OfferCarousel25D exists with 2.5D perspective, arrow buttons, drag/swipe, and .offer-carousel-track', () => {
    const src = read('src/components/OfferCarousel25D.tsx');
    assert.match(src, /offer-carousel-track/);
    assert.match(src, /perspective:\s*'1150px'/);
    assert.match(src, /rotateY\(/);
    assert.match(src, /onPointerDown=/);
  });

  it('PromoLandingView groups inOfferPage products inside OfferCarousel25D', () => {
    const src = read('src/components/InfoPages.tsx');
    assert.match(src, /OfferCarousel25D/);
    assert.match(src, /inOfferPage/);
    assert.match(src, /promoPages\.length > 0/);
  });

  it('AboutShowcasePage includes parseAboutCopy with emoji stripping and CheckCircle2 icons', () => {
    const src = read('src/components/AboutShowcasePage.tsx');
    assert.match(src, /export function parseAboutCopy/);
    assert.match(src, /export function stripAboutEmojis/);
    assert.match(src, /CheckCircle2/);
    assert.match(src, /safeTiktokUrl/);
  });

  it('CommercialInvoiceCard uses DP Fashion crest logo, dual Gregorian + Bangla calendar timestamp, and split discounts', () => {
    const src = read('src/components/CommercialInvoiceCard.tsx');
    assert.match(src, /dp_fashion_crest_logo\.jpg/);
    assert.match(src, /formatDualCalendarTimestamp/);
    assert.match(src, /Category Discount:/);
    assert.match(src, /Promo Discount/);
    assert.match(src, /Loyalty Reward/);
    assert.match(src, /Max Cap Applied/);
    assert.match(src, /tabular-nums/);
  });

  it('CustomerPortal uses split-card auth with DP Fashion crest logo, dynamic cms.loyaltySettings, soft-hide orders, and CustomerMiniGames', () => {
    const src = read('src/components/CustomerPortal.tsx');
    assert.match(src, /dp_fashion_crest_logo\.jpg/);
    assert.match(src, /cms\?\.loyaltySettings/);
    assert.match(src, /isOrderRealizedPaidAndDelivered/);
    assert.match(src, /\/api\/customer\/loyalty\/redeem/);
    assert.match(src, /Restore hidden/);
    assert.match(src, /CommercialInvoiceCard/);
    assert.match(src, /CustomerMiniGames/);
    assert.match(src, /EyeOff/);
  });

  it('CustomerMiniGames stays 100% localStorage-only with Style Match Memory and Daily Style Spin', () => {
    const src = read('src/components/CustomerMiniGames.tsx');
    assert.match(src, /dpfashion_style_match_best_v1/);
    assert.match(src, /dpfashion_daily_spin_v1/);
    assert.doesNotMatch(src, /fetch\(/);
  });

  it('GlobalErrorBanner sits at bottom-20 right corner with concise Bangla copy and HMR noise suppression', () => {
    const src = read('src/components/GlobalErrorBanner.tsx');
    assert.match(src, /bottom-20 right-3 sm:bottom-20 sm:right-5 xl:bottom-24 xl:right-6/);
    assert.match(src, /বিজ্ঞপ্তি/);
    assert.match(src, /কপি করুন/);
    assert.match(src, /কপি হয়েছে/);
    assert.match(src, /resizeobserver loop/);
    assert.match(src, /websocket closed without opened/);
    assert.match(src, /failed to connect to websocket/);
    assert.match(src, /script error/);
  });

  it('OverscrollEdgeGlow implements deliberate 3-pull top refresh with exact thresholds', () => {
    const src = read('src/components/OverscrollEdgeGlow.tsx');
    assert.match(src, /REFRESH_TOUCH_THRESHOLD_PX = 52/);
    assert.match(src, /REFRESH_WHEEL_THRESHOLD = 24/);
    assert.match(src, /REFRESH_COOLDOWN_MS = 420/);
    assert.match(src, /REFRESH_RESET_WINDOW_MS = 2600/);
    assert.match(src, /REFRESH_REQUIRED_PULLS = 3/);
    assert.match(src, /window\.location\.reload\(\)/);
  });

  it('MotionPrimitives ParallaxAtelierFrame guards useScroll behind hydrated && containerRef.current', () => {
    const src = read('src/components/MotionPrimitives.tsx');
    assert.match(src, /export function ParallaxAtelierFrame/);
    assert.match(src, /hydrated && containerRef\.current/);
    assert.match(src, /useScroll\(/);
  });

  it('App.tsx wraps lazy imports with lazyWithRetry, lifts featured cap, removes wishlist (count), and wraps dp-frosted-bar in fixed outer container', () => {
    const app = read('src/App.tsx');
    assert.match(app, /lazyWithRetry\(/);
    assert.doesNotMatch(app, /wishlistTitle'\)\} \(\{wishlistProducts\.length\}\)/);
    assert.match(app, /pb-28 sm:pb-16/);
    assert.match(app, /fixed bottom-\[68px\] lg:bottom-5 left-1\/2 -translate-x-1\/2/);
    assert.match(app, /dp-frosted-bar/);
    assert.match(app, /cms=\{activeCms\}/);
  });

  it('lazyWithRetry helper retries failed dynamic imports', () => {
    const src = read('src/lib/lazyWithRetry.ts');
    assert.match(src, /export function lazyWithRetry/);
    assert.match(src, /retries = 2/);
  });

  it('tiktokUrl parity is wired across Footer, About, Contact, Concierge, and SEO schema', () => {
    assert.match(read('src/components/Footer.tsx'), /tiktokUrl/);
    assert.match(read('src/components/AboutShowcasePage.tsx'), /tiktokUrl/);
    assert.match(read('src/components/InfoPages.tsx'), /tiktokUrl/);
    assert.match(read('src/components/AIConciergeWidget.tsx'), /tiktokUrl/);
    assert.match(read('src/lib/seo.ts'), /tiktokUrl/);
  });
});
