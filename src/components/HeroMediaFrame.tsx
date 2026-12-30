import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { Language, SiteCMSConfig } from '../lib/commerce';

interface HeroMediaFrameProps {
  lang: Language;
  cms: SiteCMSConfig;
  hasBottomLeftBall?: boolean;
  onNavigateCollections: () => void;
  onNavigateHref?: (href: string) => void;
}

export const HERO_SLIDE_MIN_MS = 3000;
export const HERO_SLIDE_MAX_MS = 5000;
export const HERO_SLIDE_DEFAULT_MS = 4000;

export function clampHeroSlideIntervalMs(raw?: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return HERO_SLIDE_DEFAULT_MS;
  return Math.max(HERO_SLIDE_MIN_MS, Math.min(HERO_SLIDE_MAX_MS, Math.round(num)));
}

export function HeroMediaFrame({
  lang,
  cms,
  hasBottomLeftBall = true,
  onNavigateCollections,
  onNavigateHref,
}: HeroMediaFrameProps) {
  const rawSlides = (cms.heroSlides || [])
    .filter((s) => s && typeof s.imageUrl === 'string' && s.imageUrl.trim())
    .slice(0, 10);

  const fallbackSrc =
    cms.heroImageUrl || '/src/assets/images/dp_hero_editorial_1796980745036.jpg';

  const slides =
    rawSlides.length > 0
      ? rawSlides
      : [
          {
            id: 'hero-primary',
            imageUrl: fallbackSrc,
            captionBn: 'জর্জেট, সুইস লন ও কম্বড কটন',
            captionEn: 'Georgette, Swiss Lawn & Cotton',
          },
        ];

  const intervalMs = clampHeroSlideIntervalMs(cms.heroSlideIntervalMs);
  const heroMode = cms.heroMode || (slides.length > 1 ? 'slideshow' : 'static');
  const heroAmbientEffect = cms.heroAmbientEffect || 'none';
  const videoUrl = (cms.heroVideoUrl || '').trim();
  const effectiveSlides = heroMode === 'static' ? slides.slice(0, 1) : slides;

  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (heroMode !== 'slideshow' || effectiveSlides.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % effectiveSlides.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [heroMode, effectiveSlides.length, paused, intervalMs]);

  const safeIdx = effectiveSlides.length > 0 ? activeIndex % effectiveSlides.length : 0;
  const currentSlide = effectiveSlides[safeIdx];

  const badge = cms.heroOfferBadge;
  const badgeSize = Math.max(56, Math.min(180, badge?.sizePx || 96));

  return (
    <div
      className="relative rounded-xl overflow-hidden border border-dp-on-dark/15 aspect-[4/5] max-h-[600px] w-full bg-dp-ink-input"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {/* Hero Media Layer: Video, Static, or Stacked Crossfade Slideshow */}
      {heroMode === 'video' && videoUrl ? (
        <video
          src={videoUrl}
          poster={fallbackSrc}
          autoPlay
          muted
          loop
          playsInline
          className="absolute inset-0 w-full h-full object-cover object-center z-0"
        />
      ) : (
        effectiveSlides.map((slide, idx) => {
          const isCurrent = idx === safeIdx;
          return (
            <img
              key={slide.id || `${slide.imageUrl}-${idx}`}
              src={slide.imageUrl}
              alt={
                (lang === 'bn' ? slide.captionBn : slide.captionEn) ||
                (lang === 'bn'
                  ? 'DP Fashion পাকিস্তানি অনুপ্রাণিত আনস্টিচড থ্রি-পিস'
                  : 'DP Fashion Pakistani-inspired Unstitched Three Piece ensemble')
              }
              aria-hidden={!isCurrent}
              className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 ease-in-out ${
                isCurrent ? 'opacity-100 dp-ken-burns z-0' : 'opacity-0 pointer-events-none z-0'
              }`}
            />
          );
        })
      )}

      {/* Optional Ambient Visual Overlay (none | rain | glow_blur) */}
      {heroAmbientEffect === 'rain' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1] opacity-30 bg-[repeating-linear-gradient(108deg,transparent_0px,transparent_18px,rgba(255,255,255,0.28)_19px,transparent_20px)]"
        />
      )}
      {heroAmbientEffect === 'glow_blur' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1] opacity-40 bg-[radial-gradient(circle_at_22%_18%,rgba(104,198,167,0.45),transparent_48%),radial-gradient(circle_at_82%_76%,rgba(226,179,86,0.3),transparent_45%)] backdrop-blur-[1px]"
        />
      )}

      {/* Optional CMS-Controlled Hero Offer Badge (strictly inside image margin) */}
      {badge?.enabled && (
        <button
          type="button"
          onClick={() => {
            if (badge.href && onNavigateHref) onNavigateHref(badge.href);
            else onNavigateCollections();
          }}
          style={{
            width: `${badgeSize}px`,
            height: `${badgeSize}px`,
            backgroundColor: badge.imageUrl ? 'transparent' : badge.bgColor || undefined,
            color: badge.textColor || undefined,
          }}
          className={`absolute top-3 right-3 sm:top-4 sm:right-4 max-w-[38%] max-h-[44%] z-10 flex flex-col items-center justify-center text-center hover:scale-105 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dp-accent ${
            badge.imageUrl
              ? 'p-0 drop-shadow-xl'
              : 'rounded-full shadow-lg border border-dp-accent/55 bg-dp-ink text-dp-accent-dark p-2.5'
          }`}
          aria-label={
            lang === 'bn' ? badge.textBn || 'বিশেষ অফার' : badge.textEn || 'Special Offer'
          }
        >
          {badge.imageUrl ? (
            <img
              src={badge.imageUrl}
              alt={lang === 'bn' ? badge.textBn || 'Offer badge' : badge.textEn || 'Offer badge'}
              className="w-full h-full object-contain"
            />
          ) : (
            <span className="text-[11px] font-bold leading-tight uppercase tracking-wide whitespace-pre-line">
              {(lang === 'bn' ? badge.textBn : badge.textEn) ||
                (lang === 'bn' ? 'বিশেষ\nঅফার' : 'SPECIAL\nOFFER')}
            </span>
          )}
        </button>
      )}

      {/* Slideshow Dot Indicators */}
      {slides.length > 1 && (
        <div
          className="absolute top-4 left-4 z-10 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-dp-ink/60 backdrop-blur-sm border border-dp-on-dark/15"
          role="tablist"
          aria-label="Hero slides"
        >
          {slides.map((s, idx) => (
            <button
              key={s.id || idx}
              type="button"
              role="tab"
              aria-selected={idx === safeIdx}
              aria-label={`Slide ${idx + 1} of ${slides.length}`}
              onClick={() => setActiveIndex(idx)}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx === safeIdx
                  ? 'w-5 bg-dp-accent-dark'
                  : 'w-1.5 bg-dp-on-dark/55 hover:bg-dp-on-dark'
              }`}
            />
          ))}
          {paused && (
            <span className="ml-1 text-[9px] font-mono-num uppercase tracking-wider text-dp-on-dark/80">
              {lang === 'bn' ? 'বিরতি' : 'PAUSED'}
            </span>
          )}
        </div>
      )}

      {/* Bottom editorial caption bar inside hero margin with continuous running ticker */}
      <div
        className={`dp-card-bottom-scrim absolute inset-x-0 bottom-0 z-10 py-4 pr-4 sm:py-5 sm:pr-6 flex items-end justify-between gap-3 ${
          hasBottomLeftBall ? 'pl-[104px] sm:pl-[124px]' : 'pl-4 sm:pl-6'
        }`}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-[10px] sm:text-[11px] font-sans-ui uppercase tracking-[0.2em] text-dp-accent-dark">
            {lang === 'bn' ? 'নতুন ফ্যাক্টরি ব্যাচ' : 'Atelier Loom Release'}
          </p>
          <p className="font-display text-base sm:text-xl text-dp-on-dark truncate">
            {(lang === 'bn' ? currentSlide?.captionBn : currentSlide?.captionEn) ||
              (lang === 'bn'
                ? 'জর্জেট, সুইস লন ও কম্বড কটন'
                : 'Georgette, Swiss Lawn & Cotton')}
          </p>
          <div className="dp-hero-marquee-wrap overflow-hidden w-full border-t border-dp-on-dark/15 pt-1">
            <div className="dp-hero-marquee-track text-[10px] sm:text-[11px] font-sans-ui uppercase tracking-[0.18em] text-dp-accent-dark/95 whitespace-nowrap">
              <span className="pr-8">
                {lang === 'bn'
                  ? 'DP Fashion • নিজস্ব গার্মেন্টস কারখানা • পাকিস্তানি অনুপ্রাণিত থ্রি-পিস • ২৪–৪৮ ঘণ্টায় ডেলিভারি •'
                  : 'DP Fashion • Own Factory Direct • Pakistani-Inspired 3-Piece • 24–48h Express COD •'}
              </span>
              <span className="pr-8" aria-hidden="true">
                {lang === 'bn'
                  ? 'DP Fashion • নিজস্ব গার্মেন্টস কারখানা • পাকিস্তানি অনুপ্রাণিত থ্রি-পিস • ২৪–৪৮ ঘণ্টায় ডেলিভারি •'
                  : 'DP Fashion • Own Factory Direct • Pakistani-Inspired 3-Piece • 24–48h Express COD •'}
              </span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (currentSlide?.href && onNavigateHref) onNavigateHref(currentSlide.href);
            else onNavigateCollections();
          }}
          className="text-xs font-sans-ui uppercase tracking-wider text-dp-on-dark hover:text-dp-accent-dark whitespace-nowrap inline-flex items-center gap-1 shrink-0 pb-0.5"
        >
          <span>{lang === 'bn' ? 'কালেকশন' : 'Collections'}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
