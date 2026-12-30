import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Category, Language, Product } from '../lib/commerce';
import { StorefrontProductCard } from './StorefrontProductCard';

export interface OfferCarousel25DProps {
  products: Product[];
  categories: Category[];
  lang: Language;
  wishlistIds?: string[];
  onToggleWishlist?: (productId: string) => void;
  onOpenDetail: (product: Product, selectedColor?: string) => void;
  onAddToCart: (
    product: Product,
    variantId: string,
    quantity: number,
    buyNow?: boolean,
    selectedColor?: string
  ) => void;
  darkSurface?: boolean;
  label?: string;
}

/**
 * Interactive 2.5D horizontal product carousel with CSS perspective depth tilt,
 * hidden native scrollbars (.offer-carousel-track), left/right arrow controls,
 * mouse drag scrolling, and touch swipe momentum.
 */
export function OfferCarousel25D({
  products,
  categories,
  lang,
  wishlistIds = [],
  onToggleWishlist,
  onOpenDetail,
  onAddToCart,
  darkSurface = false,
  label,
}: OfferCarousel25DProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(products.length > 2);
  const [activeIdx, setActiveIdx] = useState(0);

  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const updateScrollMetrics = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 8);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
    const cardWidth = el.firstElementChild instanceof HTMLElement ? el.firstElementChild.offsetWidth + 20 : 280;
    const center = el.scrollLeft + el.clientWidth / 2;
    const approx = Math.max(0, Math.min(products.length - 1, Math.round(center / cardWidth) - 1));
    setActiveIdx(approx);
  }, [products.length]);

  useEffect(() => {
    updateScrollMetrics();
    window.addEventListener('resize', updateScrollMetrics);
    return () => window.removeEventListener('resize', updateScrollMetrics);
  }, [updateScrollMetrics]);

  const scrollByStep = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const amount = Math.max(260, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: direction * amount, behavior: 'smooth' });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = trackRef.current;
    if (!el) return;
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      scrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    const el = trackRef.current;
    if (!state.active || !el) return;
    const dx = e.clientX - state.startX;
    if (Math.abs(dx) > 6) state.moved = true;
    el.scrollLeft = state.scrollLeft - dx;
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  if (products.length === 0) return null;

  return (
    <div className="relative group" aria-label={label || (lang === 'bn' ? 'অফার ক্যারোসেল' : 'Offers carousel')}>
      {products.length > 1 && (
        <>
          <button
            type="button"
            disabled={!canPrev}
            onClick={() => scrollByStep(-1)}
            aria-label={lang === 'bn' ? 'আগের অফার' : 'Previous offers'}
            className="hidden sm:inline-flex absolute -left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full items-center justify-center border border-dp-ink/15 bg-dp-paper-elevated/95 text-dp-ink shadow-md hover:border-dp-accent hover:text-dp-accent-deep transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            disabled={!canNext}
            onClick={() => scrollByStep(1)}
            aria-label={lang === 'bn' ? 'পরবর্তী অফার' : 'Next offers'}
            className="hidden sm:inline-flex absolute -right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full items-center justify-center border border-dp-ink/15 bg-dp-paper-elevated/95 text-dp-ink shadow-md hover:border-dp-accent hover:text-dp-accent-deep transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </>
      )}

      <div
        ref={trackRef}
        onScroll={updateScrollMetrics}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onClickCapture={(e) => {
          if (dragStateRef.current.moved) {
            e.preventDefault();
            e.stopPropagation();
            dragStateRef.current.moved = false;
          }
        }}
        className="offer-carousel-track flex gap-4 sm:gap-5 overflow-x-auto snap-x snap-mandatory py-3 px-1 cursor-grab active:cursor-grabbing"
        style={{ perspective: '1150px' }}
      >
        {products.map((product, idx) => {
          const offset = idx - activeIdx;
          const tiltDeg = Math.max(-7, Math.min(7, offset * -3));
          const scaleVal = offset === 0 ? 1 : 0.985;
          return (
            <div
              key={product.id}
              className="snap-start shrink-0 w-[68vw] sm:w-[44vw] md:w-[30vw] lg:w-[260px] xl:w-[272px] transition-transform duration-300 ease-out"
              style={{
                transform: `perspective(1150px) rotateY(${tiltDeg}deg) scale(${scaleVal})`,
                transformStyle: 'preserve-3d',
              }}
            >
              <StorefrontProductCard
                product={product}
                category={categoryMap.get(product.categoryId)}
                categories={categories}
                lang={lang}
                isWishlisted={wishlistIds.includes(product.id)}
                onToggleWishlist={onToggleWishlist}
                onOpenDetail={onOpenDetail}
                onAddToCart={onAddToCart}
                darkSurface={darkSurface}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
