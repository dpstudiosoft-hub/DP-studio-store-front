import { useEffect, useState } from 'react';
import { Eye, Heart, ShoppingBag } from 'lucide-react';
import {
  findBestVariantForColor,
  formatBDT,
  getImagesForProductColor,
  getProductColorOptions,
  isColorInStock,
  type Category,
  type Language,
  type Product,
} from '../lib/commerce';
import { t } from '../lib/i18n';
import { MediaImage } from './MediaImage';

export interface StorefrontProductCardProps {
  product: Product;
  category?: Category;
  categories?: Category[];
  lang: Language;
  isWishlisted?: boolean;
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
  className?: string;
}

export function StorefrontProductCard({
  product,
  category,
  categories,
  lang,
  isWishlisted = false,
  onToggleWishlist,
  onOpenDetail,
  onAddToCart,
  darkSurface = false,
  className = '',
}: StorefrontProductCardProps) {
  const colorOptions = getProductColorOptions(product, categories);
  const [selectedColor, setSelectedColor] = useState<string>('');

  useEffect(() => {
    if (colorOptions.length === 0) {
      setSelectedColor('');
      return;
    }
    const stillValid = colorOptions.some(
      (opt) => opt.name.toLowerCase() === selectedColor.toLowerCase()
    );
    if (!stillValid) {
      const firstInStock = colorOptions.find((opt) =>
        isColorInStock(product, opt.name, categories)
      );
      setSelectedColor(firstInStock?.name || colorOptions[0].name);
    }
  }, [product, categories, colorOptions, selectedColor]);

  const activeVariant = selectedColor
    ? findBestVariantForColor(product, selectedColor, undefined, categories)
    : product.variants.find((v) => v.stock > 0) || product.variants[0];

  const totalStock = product.variants.reduce((sum, v) => sum + v.stock, 0);
  const isAvailable = selectedColor
    ? isColorInStock(product, selectedColor, categories)
    : totalStock > 0;

  const displayImages = selectedColor
    ? getImagesForProductColor(product, selectedColor)
    : product.images;
  const displayImage = displayImages[0] || product.images[0] || '';

  const effectivePrice = product.priceBDT + (activeVariant?.priceDeltaBDT || 0);
  const hasDiscount = Boolean(
    product.compareAtPriceBDT && product.compareAtPriceBDT > effectivePrice
  );
  const discountPercent =
    hasDiscount && product.compareAtPriceBDT
      ? Math.round(((product.compareAtPriceBDT - effectivePrice) / product.compareAtPriceBDT) * 100)
      : 0;

  const title = lang === 'bn' ? product.titleBn : product.titleEn;
  const subtitle = (
    lang === 'bn' ? product.subtitleBn || product.subtitleEn : product.subtitleEn || product.subtitleBn
  )?.trim();
  const categoryLabel =
    category && (lang === 'bn' ? category.nameBn || category.nameEn : category.nameEn || category.nameBn);
  const stockLabel = isAvailable
    ? lang === 'bn'
      ? 'স্টকে আছে'
      : 'In Stock'
    : t(lang, 'outOfStock');

  return (
    <article
      className={`group ${
        darkSurface ? 'atelier-panel-dark border-dp-on-dark/12' : 'atelier-panel'
      } atelier-card-hover h-full flex flex-col justify-between overflow-hidden rounded-xl sm:rounded-2xl ${className}`}
    >
      {/* Image Container: Original DP Fashion uniform aspect-[4/5] with object-top portrait framing */}
      <div
        className={`relative overflow-hidden ${
          darkSurface ? 'bg-dp-ink-input border-b border-dp-on-dark/10' : 'bg-dp-paper-muted border-b border-dp-ink/8'
        }`}
      >
        <button
          type="button"
          onClick={() => onOpenDetail(product, selectedColor || undefined)}
          className="block w-full text-left focus-visible:outline-none"
          aria-label={title}
        >
          <MediaImage
            src={displayImage}
            alt={title}
            aspectClass="aspect-[4/5]"
            imgClassName="object-top"
            surface={darkSurface ? 'ink' : 'ivory'}
            zoomOnHover
          />
        </button>

        {onToggleWishlist && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleWishlist(product.id);
            }}
            aria-label={isWishlisted ? t(lang, 'removeFromWishlist') : t(lang, 'addToWishlist')}
            aria-pressed={isWishlisted}
            className="absolute top-2.5 right-2.5 z-10 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-dp-paper-elevated/92 border border-dp-ink/12 flex items-center justify-center text-dp-ink hover:border-dp-accent hover:text-dp-accent-deep transition-colors shadow-sm"
          >
            <Heart
              className={`w-4 h-4 ${isWishlisted ? 'fill-dp-accent text-dp-accent' : ''}`}
            />
          </button>
        )}
      </div>

      {/* Fixed-Slot Symmetrical Body */}
      <div className="flex flex-col flex-1 p-3 sm:p-4 gap-1.5 sm:gap-2">
        {/* Row 1 — Category + Stock Header (fixed h-4) */}
        <div className="h-4 flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-sans-ui">
          <span
            className={`truncate min-w-0 uppercase tracking-[0.12em] font-medium ${
              darkSurface ? 'text-dp-on-dark/65' : 'text-dp-ink-soft'
            }`}
          >
            {categoryLabel || (lang === 'bn' ? 'কালেকশন' : 'Collection')}
          </span>
          <span
            className={`shrink-0 whitespace-nowrap font-semibold ${
              isAvailable
                ? darkSurface
                  ? 'text-dp-accent-dark'
                  : 'text-dp-accent-deep'
                : darkSurface
                  ? 'text-red-300'
                  : 'text-red-700'
            }`}
          >
            {stockLabel}
          </span>
        </div>

        {/* Row 2 — Product Title (fixed 2-line height) */}
        <button
          type="button"
          onClick={() => onOpenDetail(product, selectedColor || undefined)}
          className="text-left focus-visible:outline-none"
        >
          <h3
            className={`dp-product-title font-display text-sm sm:text-base font-semibold line-clamp-2 min-h-[2.25rem] sm:min-h-[3.05rem] leading-[1.35] transition-colors ${
              darkSurface
                ? 'text-dp-on-dark group-hover:text-dp-accent-dark'
                : 'text-dp-ink group-hover:text-dp-accent-deep'
            }`}
          >
            {title}
          </h3>
        </button>

        {/* Desktop Subtitle Slot (reserved 1-line height) */}
        <p
          className={`hidden sm:block text-xs truncate h-4 ${
            darkSurface ? 'text-dp-on-dark/65' : 'text-dp-ink-soft'
          }`}
        >
          {subtitle || ''}
        </p>

        {/* Row 3 — Reserved Color Swatch Slot (fixed h-6 sm:h-7, stays cleanly blank when empty) */}
        <div
          className="h-6 sm:h-7 flex items-center gap-1.5"
          aria-hidden={colorOptions.length === 0 || undefined}
        >
          {colorOptions.slice(0, 5).map((opt) => {
            const inStock = isColorInStock(product, opt.name, categories);
            const selected = opt.name.toLowerCase() === selectedColor.toLowerCase();
            const label = lang === 'bn' && opt.nameBn ? opt.nameBn : opt.name;
            return (
              <button
                key={opt.name}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedColor(opt.name);
                }}
                title={inStock ? label : `${label} (${t(lang, 'outOfStock')})`}
                aria-label={`Select color ${label}`}
                aria-pressed={selected}
                className={`w-4 h-4 sm:w-[18px] sm:h-[18px] rounded-full border transition-transform shrink-0 ${
                  selected
                    ? darkSurface
                      ? 'ring-2 ring-dp-accent-dark ring-offset-1 ring-offset-dp-ink-panel border-dp-on-dark scale-105'
                      : 'ring-2 ring-dp-accent ring-offset-1 ring-offset-dp-paper-elevated border-dp-ink scale-105'
                    : darkSurface
                      ? 'border-dp-on-dark/35 hover:scale-105'
                      : 'border-dp-ink/25 hover:scale-105'
                } ${!inStock ? 'opacity-45' : ''}`}
                style={{ backgroundColor: opt.hex }}
              />
            );
          })}
          {colorOptions.length > 5 && (
            <span
              className={`text-[10px] font-mono-num ml-0.5 shrink-0 ${
                darkSurface ? 'text-dp-on-dark/65' : 'text-dp-ink-soft'
              }`}
            >
              +{colorOptions.length - 5}
            </span>
          )}
        </div>

        {/* Row 4 — Bottom Price + Inline Discount Row */}
        <div
          className={`mt-auto pt-2.5 sm:pt-3 border-t flex items-center justify-between gap-1.5 min-h-[24px] ${
            darkSurface ? 'border-dp-on-dark/12' : 'border-dp-ink/10'
          }`}
        >
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span
              className={`font-mono-num text-sm sm:text-base font-bold whitespace-nowrap ${
                darkSurface ? 'text-dp-on-dark' : 'text-dp-ink'
              }`}
            >
              {formatBDT(effectivePrice, lang)}
            </span>
            {hasDiscount && product.compareAtPriceBDT && (
              <span
                className={`font-mono-num text-[11px] sm:text-xs line-through whitespace-nowrap truncate ${
                  darkSurface ? 'text-dp-on-dark/55' : 'text-dp-ink-soft'
                }`}
              >
                {formatBDT(product.compareAtPriceBDT, lang)}
              </span>
            )}
          </div>
          {hasDiscount && discountPercent > 0 && (
            <span
              className={`shrink-0 whitespace-nowrap font-mono-num text-[10px] sm:text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                darkSurface
                  ? 'bg-dp-accent/25 text-dp-accent-dark'
                  : 'bg-dp-accent/16 text-dp-accent-deep'
              }`}
            >
              -{discountPercent}%
            </span>
          )}
        </div>

        {/* Row 5 — Full-Width Uniform CTA Button */}
        {isAvailable && activeVariant ? (
          <button
            type="button"
            onClick={() =>
              onAddToCart(product, activeVariant.id, 1, false, selectedColor || undefined)
            }
            className="atelier-btn-primary w-full h-9 sm:h-10 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{lang === 'bn' ? 'ব্যাগে যোগ করুন' : 'Add to Bag'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onOpenDetail(product, selectedColor || undefined)}
            className={`${
              darkSurface ? 'atelier-btn-secondary-dark' : 'atelier-btn-secondary'
            } w-full h-9 sm:h-10 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap`}
          >
            <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{lang === 'bn' ? 'বিস্তারিত দেখুন' : 'View Details'}</span>
          </button>
        )}
      </div>
    </article>
  );
}
