import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Download,
  Mail,
  MapPin,
  Minus,
  PackageCheck,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Truck,
} from 'lucide-react';
import {
  findBestVariantForColor,
  formatBDT,
  getImagesForProductColor,
  getProductColorOptions,
  getVariantsForColor,
  isColorInStock,
  isValidPublicHttpUrl,
  resolveColorHex,
  type Category,
  type Language,
  type OrderTrackingSummary,
  type Product,
  type PromoPage,
  type SiteCMSConfig,
} from '../lib/commerce';
import {
  createSupportTicket,
  downloadOrderInvoicePdf,
  isMockStoreActive,
  trackOrderByNumber,
} from '../lib/supabaseService';
import { t } from '../lib/i18n';
import { trackStoreEvent } from '../lib/metaTracking';
import { MediaImage } from './MediaImage';
import { SectionReveal } from './MotionPrimitives';
import { OrderStatusTimeline } from './OrderStatusTimeline';
import { AboutShowcasePage } from './AboutShowcasePage';
import { OfferCarousel25D } from './OfferCarousel25D';
import { getBdPhoneErrorMessage, normalizeBdPhone } from '../lib/phone';
import {
  getTurnstileClientConfig,
  TurnstileWidget,
  type TurnstileWidgetStatus,
} from './TurnstileWidget';

interface PromoLandingViewProps {
  promoPages: PromoPage[];
  products: Product[];
  categories?: Category[];
  wishlistIds?: string[];
  onToggleWishlist?: (productId: string) => void;
  lang: Language;
  onOrderPromoProduct: (
    product: Product,
    promoPageId?: string,
    variantId?: string,
    quantity?: number,
    selectedColor?: string
  ) => void;
  onAddOfferToCart?: (
    product: Product,
    variantId: string,
    quantity: number,
    buyNow?: boolean,
    selectedColor?: string
  ) => void;
  onOpenPromoDetails?: (product: Product, offerPriceBDT: number, selectedColor?: string) => void;
}

function PromoCampaignCard({
  promo,
  linkedProduct,
  lang,
  onOrderPromoProduct,
  onOpenPromoDetails,
}: {
  promo: PromoPage;
  linkedProduct?: Product;
  lang: Language;
  onOrderPromoProduct: PromoLandingViewProps['onOrderPromoProduct'];
  onOpenPromoDetails?: PromoLandingViewProps['onOpenPromoDetails'];
}) {
  const colorOptions = linkedProduct ? getProductColorOptions(linkedProduct) : [];
  const [selectedColor, setSelectedColor] = useState<string>(() => {
    if (!linkedProduct || colorOptions.length === 0) return '';
    const firstInStock = colorOptions.find((opt) => isColorInStock(linkedProduct, opt.name));
    return firstInStock?.name || colorOptions[0].name;
  });

  const visibleVariants = linkedProduct
    ? selectedColor
      ? getVariantsForColor(linkedProduct, selectedColor)
      : linkedProduct.variants
    : [];

  const [selectedVariantId, setSelectedVariantId] = useState<string>(() => {
    if (!linkedProduct) return '';
    const best = selectedColor
      ? findBestVariantForColor(linkedProduct, selectedColor)
      : linkedProduct.variants.find((v) => v.stock > 0) || linkedProduct.variants[0];
    return best?.id || '';
  });

  const [quantity, setQuantity] = useState<number>(1);

  const activeVariant =
    visibleVariants.find((v) => v.id === selectedVariantId) ||
    visibleVariants.find((v) => v.stock > 0) ||
    visibleVariants[0] ||
    linkedProduct?.variants[0];

  const stockCount = activeVariant?.stock ?? 0;
  const variantDelta = activeVariant?.priceDeltaBDT || 0;
  const effectiveOfferPrice = promo.offerPriceBDT + variantDelta;
  const regularPrice = linkedProduct ? linkedProduct.priceBDT + variantDelta : 0;
  const discountPercent =
    regularPrice > effectiveOfferPrice
      ? Math.round(((regularPrice - effectiveOfferPrice) / regularPrice) * 100)
      : 0;

  const colorImages =
    linkedProduct && selectedColor ? getImagesForProductColor(linkedProduct, selectedColor) : [];
  const heroSrc = colorImages[0] || promo.heroImageUrl || linkedProduct?.images[0] || '';
  const benefits = lang === 'bn' ? promo.benefitsBn : promo.benefitsEn;

  const handleSelectColor = (colorName: string) => {
    setSelectedColor(colorName);
    setQuantity(1);
    if (linkedProduct) {
      const next = findBestVariantForColor(linkedProduct, colorName);
      setSelectedVariantId(next?.id || '');
    }
  };

  return (
    <SectionReveal>
      <section className="grid grid-cols-1 lg:grid-cols-12 items-stretch atelier-panel overflow-hidden atelier-card-shadow">
        <div className="lg:col-span-6 relative">
          <MediaImage
            key={heroSrc}
            src={heroSrc}
            alt={lang === 'bn' ? promo.titleBn : promo.titleEn}
            aspectClass="aspect-[4/5] lg:aspect-auto lg:h-full"
            surface="ivory"
            zoomOnHover
          />
        </div>
        <div className="lg:col-span-6 p-6 sm:p-9 lg:p-11 flex flex-col justify-between gap-7">
          <div className="space-y-5">
            <div className="flex items-center gap-3 text-[11px] uppercase tracking-[0.2em] text-dp-accent-deep font-sans-ui font-semibold">
              <span>{lang === 'bn' ? promo.eyebrowBn : promo.eyebrowEn}</span>
              <span className="h-px w-8 bg-dp-accent" aria-hidden="true" />
            </div>

            <h2 className="font-display text-2xl sm:text-3xl md:text-4xl font-semibold text-dp-ink leading-[1.18]">
              {lang === 'bn' ? promo.titleBn : promo.titleEn}
            </h2>

            <p className="text-sm text-dp-ink-soft leading-relaxed">
              {lang === 'bn' ? promo.subtitleBn : promo.subtitleEn}
            </p>

            <div className="flex flex-wrap items-baseline gap-3 pt-1">
              <span className="font-mono-num text-2xl sm:text-3xl font-semibold text-dp-ink">
                {formatBDT(effectiveOfferPrice, lang)}
              </span>
              {regularPrice > effectiveOfferPrice && (
                <>
                  <span className="font-mono-num text-sm text-dp-ink-soft line-through">
                    {formatBDT(regularPrice, lang)}
                  </span>
                  {discountPercent > 0 && (
                    <span className="font-mono-num text-xs font-semibold px-2 py-0.5 rounded bg-dp-accent/16 text-dp-accent-deep">
                      -{discountPercent}%
                    </span>
                  )}
                </>
              )}
              {linkedProduct && (
                <span
                  className={`ml-auto text-xs font-semibold whitespace-nowrap ${
                    stockCount > 0 ? 'text-dp-accent-deep' : 'text-red-700'
                  }`}
                >
                  {stockCount > 0
                    ? lang === 'bn'
                      ? `স্টক: ${stockCount}`
                      : `${stockCount} in stock`
                    : t(lang, 'outOfStock')}
                </span>
              )}
            </div>

            {linkedProduct && colorOptions.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-dp-ink/10">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-dp-ink-soft">{t(lang, 'selectColor')}</span>
                  <span className="text-dp-ink font-medium">{selectedColor}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {colorOptions.map((opt) => {
                    const active = opt.name.toLowerCase() === selectedColor.toLowerCase();
                    const inStock = isColorInStock(linkedProduct, opt.name);
                    return (
                      <button
                        key={opt.name}
                        type="button"
                        onClick={() => handleSelectColor(opt.name)}
                        aria-label={`Select color ${opt.name}`}
                        aria-pressed={active}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                          active
                            ? 'border-dp-accent bg-dp-accent/12 text-dp-ink font-semibold'
                            : 'border-dp-ink/15 bg-dp-paper-elevated text-dp-ink-soft hover:border-dp-accent'
                        } ${!inStock ? 'opacity-50' : ''}`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-dp-ink/25 shrink-0"
                          style={{ backgroundColor: opt.hex }}
                        />
                        <span>{lang === 'bn' && opt.nameBn ? opt.nameBn : opt.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {linkedProduct && visibleVariants.length > 0 && (
              <div className="space-y-2">
                <span className="block text-xs font-medium text-dp-ink-soft">
                  {lang === 'bn' ? 'ভ্যারিয়েন্ট নির্বাচন করুন' : 'Select Variant'}
                </span>
                <div className="flex flex-wrap gap-2">
                  {visibleVariants.map((variant) => {
                    const active = activeVariant?.id === variant.id;
                    const disabled = variant.stock <= 0;
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setSelectedVariantId(variant.id);
                          setQuantity(1);
                        }}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                          active
                            ? 'border-dp-ink bg-dp-ink text-dp-on-dark'
                            : 'border-dp-ink/15 bg-dp-paper-elevated text-dp-ink hover:border-dp-accent'
                        }`}
                      >
                        {lang === 'bn' ? variant.labelBn : variant.labelEn}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {benefits.length > 0 && (
              <ul className="space-y-2.5 pt-2 border-t border-dp-ink/10">
                {benefits.map((b, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm text-dp-ink">
                    <Check className="w-4 h-4 text-dp-accent-deep shrink-0 mt-0.5" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {linkedProduct && (
            <div className="pt-5 border-t border-dp-ink/10 space-y-3">
              {(promo.promoVideoCaptionBn || promo.promoVideoCaptionEn) && (
                <p className="text-xs text-dp-ink-soft">
                  {lang === 'bn' ? promo.promoVideoCaptionBn : promo.promoVideoCaptionEn}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center rounded-lg border border-dp-ink/18 bg-dp-paper-elevated">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    disabled={quantity <= 1}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="w-9 h-9 inline-flex items-center justify-center text-dp-ink disabled:opacity-40"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-8 text-center font-mono-num text-xs font-semibold text-dp-ink">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={stockCount > 0 ? quantity >= stockCount : true}
                    onClick={() => setQuantity((q) => Math.min(Math.max(1, stockCount), q + 1))}
                    className="w-9 h-9 inline-flex items-center justify-center text-dp-ink disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={stockCount <= 0 || !activeVariant}
                  onClick={() =>
                    onOrderPromoProduct(
                      {
                        ...linkedProduct,
                        priceBDT: promo.offerPriceBDT,
                      },
                      promo.id,
                      activeVariant?.id,
                      quantity,
                      selectedColor || undefined
                    )
                  }
                  className="atelier-btn-primary flex-1 min-w-[140px] h-10 px-5 text-xs font-semibold whitespace-nowrap disabled:opacity-45"
                >
                  {t(lang, 'buyNow')}
                </button>

                {onOpenPromoDetails && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPromoDetails(linkedProduct, promo.offerPriceBDT, selectedColor || undefined)
                    }
                    className="atelier-btn-secondary h-10 px-4 text-xs font-semibold whitespace-nowrap"
                  >
                    {lang === 'bn' ? 'বিস্তারিত দেখুন' : 'View Details'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </SectionReveal>
  );
}

export function PromoLandingView({
  promoPages,
  products,
  categories = [],
  wishlistIds = [],
  onToggleWishlist,
  lang,
  onOrderPromoProduct,
  onAddOfferToCart,
  onOpenPromoDetails,
}: PromoLandingViewProps) {
  const offerProducts = products.filter((p) => p.isActive !== false && p.inOfferPage);
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  // Group inOfferPage products by subcategory/collection (single-category DP Fashion adaptation)
  const groupedOffers = new Map<string, { labelEn: string; labelBn: string; items: Product[] }>();
  for (const prod of offerProducts) {
    const groupCat =
      (prod.subcategoryId && categoryMap.get(prod.subcategoryId)) ||
      categoryMap.get(prod.categoryId);
    const key = groupCat?.id || 'featured-offers';
    const labelEn = groupCat?.nameEn || 'Featured Three-Piece Offers';
    const labelBn = groupCat?.nameBn || 'বিশেষ থ্রি-পিস অফার';
    const existing = groupedOffers.get(key);
    if (existing) existing.items.push(prod);
    else groupedOffers.set(key, { labelEn, labelBn, items: [prod] });
  }
  const offerGroups = Array.from(groupedOffers.entries());

  if (promoPages.length === 0 && offerProducts.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-24 pb-28 sm:pb-24 text-center space-y-3">
        <div className="text-[11px] uppercase tracking-[0.22em] text-dp-accent-deep font-sans-ui font-semibold">
          {lang === 'bn' ? 'প্রমোশনাল কালেকশন' : 'Curated Campaigns'}
        </div>
        <p className="text-sm text-dp-ink-soft">
          {lang === 'bn'
            ? 'বর্তমানে কোনো সক্রিয় প্রমোশনাল ক্যাম্পেইন বা অফার নেই।'
            : 'No active promotional landing pages or offer items published right now.'}
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 sm:pt-14 pb-28 sm:pb-16 space-y-12">
      <SectionReveal className="space-y-3 border-b border-dp-ink/12 pb-6">
        <div className="text-[11px] uppercase tracking-[0.22em] text-dp-accent-deep font-sans-ui font-semibold">
          {lang === 'bn' ? 'বিশেষ রিটেইল অফার' : 'Seasonal Spotlight'}
        </div>
        <h1 className="font-display text-3xl md:text-5xl font-semibold text-dp-ink leading-tight">
          {t(lang, 'navPromo')}
        </h1>
      </SectionReveal>

      {/* Active Funnel Campaigns First */}
      {promoPages.length > 0 && (
        <div className="space-y-12">
          {promoPages.map((promo) => (
            <PromoCampaignCard
              key={promo.id}
              promo={promo}
              linkedProduct={products.find((p) => p.id === promo.productId) || products[0]}
              lang={lang}
              onOrderPromoProduct={onOrderPromoProduct}
              onOpenPromoDetails={onOpenPromoDetails}
            />
          ))}
        </div>
      )}

      {/* Offer Page Products Grouped by Subcategory / Collection in 2.5D Carousels */}
      {offerGroups.length > 0 && (
        <div className="space-y-10 pt-2">
          {offerGroups.map(([groupKey, group]) => (
            <section key={groupKey} className="space-y-4">
              <div className="flex items-end justify-between gap-4 border-b border-dp-ink/10 pb-3">
                <h2 className="font-display text-2xl sm:text-3xl font-semibold text-dp-ink">
                  {lang === 'bn' ? group.labelBn : group.labelEn}
                </h2>
              </div>
              <OfferCarousel25D
                products={group.items}
                categories={categories}
                lang={lang}
                wishlistIds={wishlistIds}
                onToggleWishlist={onToggleWishlist}
                onOpenDetail={(prod, selectedColor) => {
                  if (onOpenPromoDetails) {
                    onOpenPromoDetails(prod, prod.priceBDT, selectedColor);
                  }
                }}
                onAddToCart={(prod, variantId, qty, buyNow, selectedColor) => {
                  if (onAddOfferToCart) {
                    onAddOfferToCart(prod, variantId, qty, buyNow, selectedColor);
                  } else {
                    onOrderPromoProduct(prod, undefined, variantId, qty, selectedColor);
                  }
                }}
                label={lang === 'bn' ? group.labelBn : group.labelEn}
              />
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

interface StaticInfoPagesProps {
  section:
    | 'about'
    | 'faq'
    | 'contact'
    | 'privacy'
    | 'terms'
    | 'track'
    | 'shipping'
    | 'returns';
  cms: SiteCMSConfig;
  lang: Language;
  customerUid?: string | null;
}

export function StaticInfoPages({ section, cms, lang, customerUid }: StaticInfoPagesProps) {
  const [openFaq, setOpenFaq] = useState<string | null>(cms.pages.faqItems[0]?.id || null);
  const [orderLookup, setOrderLookup] = useState('');
  const [phoneLookup, setPhoneLookup] = useState('');
  const [foundOrder, setFoundOrder] = useState<OrderTrackingSummary | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [paymentRedirectState, setPaymentRedirectState] = useState<string | null>(null);
  const [pdfDownloading, setPdfDownloading] = useState(false);

  const [contactName, setContactName] = useState('');
  const [contactChannel, setContactChannel] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSending, setContactSending] = useState(false);
  const [contactTicketId, setContactTicketId] = useState('');
  const [contactError, setContactError] = useState('');
  const [contactTurnstileToken, setContactTurnstileToken] = useState<string | undefined>(undefined);
  const [contactTurnstileStatus, setContactTurnstileStatus] =
    useState<TurnstileWidgetStatus>('idle');
  const [contactHoneypot, setContactHoneypot] = useState('');
  const [contactTurnstileReset, setContactTurnstileReset] = useState(0);

  useEffect(() => {
    if (section !== 'track' || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const qOrder = params.get('order');
    const qPayment = params.get('payment');
    if (qOrder) {
      setOrderLookup(qOrder.trim().toUpperCase());
    }
    if (qPayment) {
      setPaymentRedirectState(qPayment.trim().toLowerCase());
    }
  }, [section]);

  async function handleTrackOrder(e: FormEvent) {
    e.preventDefault();
    setLookupError('');
    setFoundOrder(null);
    const trimmedOrder = orderLookup.trim();
    const trimmedPhone = phoneLookup.trim();
    if (!trimmedOrder || !trimmedPhone) {
      setLookupError(
        lang === 'bn'
          ? 'অর্ডার নম্বর এবং অর্ডারের সময় দেওয়া ফোন নম্বর উভয়ই লিখুন।'
          : 'Please enter both your order number and the phone number used at checkout.'
      );
      return;
    }
    const normalizedPhone = normalizeBdPhone(trimmedPhone);
    if (!normalizedPhone) {
      setLookupError(getBdPhoneErrorMessage(lang));
      return;
    }
    setLookupBusy(true);
    try {
      const summary = await trackOrderByNumber(trimmedOrder, normalizedPhone);
      if (!summary) {
        setLookupError(
          lang === 'bn'
            ? 'অর্ডার নম্বর বা ফোন নম্বর মিলেনি (ফরম্যাট: DP-2026-10421 এবং 01XXXXXXXXX / 8801XXXXXXXXX / +8801XXXXXXXXX)।'
            : 'Order not found or phone number did not match (format: DP-2026-10421 and 01XXXXXXXXX / 8801XXXXXXXXX / +8801XXXXXXXXX).'
        );
      } else {
        setFoundOrder(summary);
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Unable to look up order.');
    } finally {
      setLookupBusy(false);
    }
  }

  async function handleContactSubmit(e: FormEvent) {
    e.preventDefault();
    setContactError('');
    setContactTicketId('');

    const mockActive = isMockStoreActive();
    const { siteKey, missingSiteKeyInProd } = getTurnstileClientConfig();
    const useTurnstileFallback =
      !mockActive &&
      (missingSiteKeyInProd ||
        !siteKey ||
        contactTurnstileStatus === 'unavailable');
    if (!mockActive && !useTurnstileFallback && !contactTurnstileToken) {
      setContactError(
        lang === 'bn'
          ? 'নিরাপত্তা যাচাইকরণ চলছে অথবা ব্যর্থ হয়েছে। অনুগ্রহ করে একটু অপেক্ষা করুন বা Retry চাপুন।'
          : 'Security check is still loading or retrying. Please wait a moment or press Retry.'
      );
      return;
    }

    setContactSending(true);
    try {
      const ticketId = await createSupportTicket({
        source: 'contact_form',
        customerUid: customerUid || null,
        customerName: contactName,
        customerContact: contactChannel,
        question: contactMessage,
        turnstileToken: contactTurnstileToken,
        turnstileFallback: useTurnstileFallback || undefined,
        honeypot: contactHoneypot,
      });
      void trackStoreEvent({
        eventName: 'Lead',
        contentName: 'contact_form_inquiry',
        externalId: customerUid || undefined,
      });
      setContactTicketId(ticketId);
      setContactName('');
      setContactChannel('');
      setContactMessage('');
      setContactHoneypot('');
    } catch (err) {
      setContactError(err instanceof Error ? err.message : 'Could not submit inquiry');
    } finally {
      setContactSending(false);
      setContactTurnstileToken(undefined);
      setContactTurnstileReset((n) => n + 1);
    }
  }

  if (section === 'about') {
    return (
      <SectionReveal>
        <AboutShowcasePage cms={cms} lang={lang} />
      </SectionReveal>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-14 pb-28 sm:pb-16 space-y-10">

      {section === 'faq' && (
        <SectionReveal>
          <section className="space-y-8">
            <div className="space-y-3 border-b border-dp-ink/12 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-dp-accent-deep font-sans-ui font-semibold">
                {lang === 'bn' ? 'ক্রেতাদের সাধারণ জিজ্ঞাসা' : 'Client Care'}
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-dp-ink">
                {t(lang, 'faqTitle')}
              </h1>
            </div>

            <div className="atelier-panel px-6 divide-y divide-dp-ink/10">
              {cms.pages.faqItems.map((item) => {
                const isOpen = openFaq === item.id;
                return (
                  <div key={item.id} className="py-5">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : item.id)}
                      className="w-full flex items-center justify-between text-left gap-4 text-base font-medium text-dp-ink hover:text-dp-accent-deep transition-colors"
                    >
                      <span>{lang === 'bn' ? item.questionBn : item.questionEn}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-dp-accent-deep transition-transform duration-200 shrink-0 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="pt-3 pr-6">
                        <p className="text-sm text-dp-ink-soft leading-relaxed">
                          {lang === 'bn' ? item.answerBn : item.answerEn}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </SectionReveal>
      )}

      {section === 'contact' && (
        <SectionReveal>
          <section className="space-y-8">
            <div className="space-y-3 border-b border-dp-ink/12 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-dp-accent-deep font-sans-ui font-semibold">
                {lang === 'bn' ? 'যোগাযোগ ও সহায়তা' : 'DP Fashion Desk'}
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-dp-ink">
                {t(lang, 'contactTitle')}
              </h1>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
              <div className="md:col-span-5 space-y-6">
                <p className="text-sm text-dp-ink-soft leading-relaxed">
                  {lang === 'bn'
                    ? 'রিটেইল অর্ডার সহায়তা, ফ্যাব্রিক ও কারুকাজ সংক্রান্ত তথ্য বা ডেলিভারি আপডেটের জন্য সরাসরি আমাদের বার্তা পাঠান।'
                    : 'Reach our support desk for retail order help, fabric details, or delivery guidance.'}
                </p>
                <div className="space-y-4 text-sm pt-2">
                  {cms.pages.contactPhone && (
                    <div className="flex items-center gap-3 text-dp-ink">
                      <div className="w-9 h-9 rounded-lg bg-dp-paper-muted border border-dp-ink/12 flex items-center justify-center shrink-0">
                        <Phone className="w-4 h-4 text-dp-accent-deep" />
                      </div>
                      <span className="font-mono-num">{cms.pages.contactPhone}</span>
                    </div>
                  )}
                  {cms.pages.contactEmail && (
                    <div className="flex items-center gap-3 text-dp-ink">
                      <div className="w-9 h-9 rounded-lg bg-dp-paper-muted border border-dp-ink/12 flex items-center justify-center shrink-0">
                        <Mail className="w-4 h-4 text-dp-accent-deep" />
                      </div>
                      <span>{cms.pages.contactEmail}</span>
                    </div>
                  )}
                  <div className="flex items-start gap-3 text-dp-ink">
                    <div className="w-9 h-9 rounded-lg bg-dp-paper-muted border border-dp-ink/12 flex items-center justify-center shrink-0">
                      <MapPin className="w-4 h-4 text-dp-accent-deep" />
                    </div>
                    <span className="pt-1.5 text-sm leading-relaxed">
                      {lang === 'bn' ? cms.pages.contactAddressBn : cms.pages.contactAddressEn}
                    </span>
                  </div>
                </div>
                {(() => {
                  const safeFacebook = isValidPublicHttpUrl(cms.socialLinks?.facebookUrl)
                    ? cms.socialLinks.facebookUrl.trim()
                    : '';
                  const safeInstagram = isValidPublicHttpUrl(cms.socialLinks?.instagramUrl)
                    ? cms.socialLinks.instagramUrl.trim()
                    : '';
                  const safeTiktok = isValidPublicHttpUrl(cms.socialLinks?.tiktokUrl || '')
                    ? (cms.socialLinks.tiktokUrl || '').trim()
                    : '';
                  const waDigits = (cms.socialLinks?.whatsappNumber || '').replace(/[^\d]/g, '');
                  if (!safeFacebook && !safeInstagram && !safeTiktok && !waDigits) return null;
                  return (
                    <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-dp-ink/10 text-xs font-medium text-dp-ink-soft">
                      {waDigits && (
                        <a
                          href={`https://wa.me/${waDigits}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 hover:text-dp-accent-deep transition-colors"
                        >
                          <span>WhatsApp</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </a>
                      )}
                      {safeFacebook && (
                        <a
                          href={safeFacebook}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 hover:text-dp-accent-deep transition-colors"
                        >
                          <span>Facebook</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </a>
                      )}
                      {safeInstagram && (
                        <a
                          href={safeInstagram}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 hover:text-dp-accent-deep transition-colors"
                        >
                          <span>Instagram</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </a>
                      )}
                      {safeTiktok && (
                        <a
                          href={safeTiktok}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 hover:text-dp-accent-deep transition-colors"
                        >
                          <span>TikTok</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  );
                })()}
              </div>

              <form
                onSubmit={handleContactSubmit}
                className="md:col-span-7 atelier-panel p-6 sm:p-7 space-y-4 atelier-card-shadow"
              >
                {contactTicketId && (
                  <div className="p-3.5 rounded-lg bg-dp-accent/15 border border-dp-accent/50 text-xs text-dp-ink">
                    {lang === 'bn'
                      ? `আপনার সাপোর্ট টিকিট (${contactTicketId}) সংরক্ষিত হয়েছে। শীঘ্রই আমাদের টিম যোগাযোগ করবে।`
                      : `Support ticket ${contactTicketId} received. Our team will respond shortly.`}
                  </div>
                )}
                {contactError && (
                  <div className="p-3.5 rounded-lg bg-red-50 border border-red-300 text-xs text-red-800">
                    {contactError}
                  </div>
                )}
                <div>
                  <label className="block text-xs text-dp-ink-soft mb-1.5" htmlFor="cnt-name">
                    {t(lang, 'fullName')}
                  </label>
                  <input
                    id="cnt-name"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="atelier-input"
                  />
                </div>
                <div>
                  <label className="block text-xs text-dp-ink-soft mb-1.5" htmlFor="cnt-contact">
                    {lang === 'bn' ? 'ফোন বা ইমেইল' : 'Phone or Email'}
                  </label>
                  <input
                    id="cnt-contact"
                    required
                    value={contactChannel}
                    onChange={(e) => setContactChannel(e.target.value)}
                    className="atelier-input"
                  />
                </div>
                <div>
                  <label className="block text-xs text-dp-ink-soft mb-1.5" htmlFor="cnt-msg">
                    {lang === 'bn' ? 'বার্তা' : 'Message'}
                  </label>
                  <textarea
                    id="cnt-msg"
                    rows={4}
                    required
                    value={contactMessage}
                    onChange={(e) => setContactMessage(e.target.value)}
                    className="atelier-input"
                  />
                </div>
                <input
                  type="text"
                  name="website"
                  autoComplete="off"
                  tabIndex={-1}
                  aria-hidden="true"
                  value={contactHoneypot}
                  onChange={(e) => setContactHoneypot(e.target.value)}
                  className="sr-only"
                />
                <TurnstileWidget
                  lang={lang}
                  surface="ivory"
                  disabled={isMockStoreActive()}
                  resetSignal={contactTurnstileReset}
                  onTokenChange={setContactTurnstileToken}
                  onStatusChange={setContactTurnstileStatus}
                />
                <button
                  type="submit"
                  disabled={contactSending}
                  className="atelier-btn-primary px-6 py-3 text-sm disabled:opacity-50"
                >
                  {contactSending ? '...' : t(lang, 'send')}
                </button>
              </form>
            </div>
          </section>
        </SectionReveal>
      )}

      {section === 'track' && (
        <SectionReveal>
          <section className="space-y-8">
            <div className="space-y-3 border-b border-dp-ink/12 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-dp-accent-deep font-sans-ui font-semibold">
                {lang === 'bn' ? 'অর্ডার স্ট্যাটাস' : 'Order Status'}
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-dp-ink">
                {lang === 'bn' ? 'অর্ডার ট্র্যাকিং' : 'Track Your Order'}
              </h1>
              <p className="text-sm text-dp-ink-soft">
                {lang === 'bn'
                  ? 'নিরাপত্তার জন্য আপনার অর্ডার নম্বর এবং চেকআউটে দেওয়া ফোন নম্বর লিখুন।'
                  : 'Enter your order reference number (e.g. DP-2026-10421 or FC-2026-10421) and checkout phone number to verify and view live progress.'}
              </p>
            </div>

            {paymentRedirectState && (
              <div
                className={`p-4 rounded-lg border text-xs leading-relaxed ${
                  paymentRedirectState === 'success'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-amber-50 border-amber-300 text-amber-900'
                }`}
              >
                {paymentRedirectState === 'success'
                  ? lang === 'bn'
                    ? 'SSLCommerz পেমেন্ট যাচাই সম্পন্ন হয়েছে এবং অর্ডারটি কনফার্ম করা হয়েছে। ইনভয়েস PDF ডাউনলোড ও লাইভ আপডেট দেখতে চেকআউট ফোন নম্বর দিন।'
                    : 'Your SSLCommerz payment has been verified and confirmed. Enter your checkout phone number below to view status and download your PDF invoice.'
                  : paymentRedirectState === 'cancelled'
                    ? lang === 'bn'
                      ? 'অনলাইন পেমেন্ট বাতিল করা হয়েছে। অনুগ্রহ করে অর্ডার স্ট্যাটাস যাচাই করুন অথবা ক্যাশ অন ডেলিভারিতে পুনরায় অর্ডার করুন।'
                      : 'The online payment session was cancelled. Check your order status below or place a new order.'
                    : lang === 'bn'
                      ? 'অনলাইন পেমেন্ট যাচাই সম্পন্ন হয়নি। নিচের অর্ডার নম্বর দিয়ে বর্তমান অবস্থা দেখুন।'
                      : 'The online payment could not be completed or verified. Verify your order status below.'}
              </div>
            )}

            <form onSubmit={handleTrackOrder} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <input
                value={orderLookup}
                onChange={(e) => setOrderLookup(e.target.value)}
                placeholder="e.g. DP-2026-10421"
                aria-label="Order Number"
                required
                className="atelier-input sm:col-span-5 font-mono-num"
              />
              <input
                value={phoneLookup}
                onChange={(e) => setPhoneLookup(e.target.value)}
                placeholder={
                  lang === 'bn'
                    ? '01XXXXXXXXX / 8801XXXXXXXXX / +8801XXXXXXXXX'
                    : '01XXXXXXXXX / 8801XXXXXXXXX / +8801XXXXXXXXX'
                }
                aria-label="Checkout Phone Number"
                required
                className="atelier-input sm:col-span-4 font-mono-num"
              />
              <button
                type="submit"
                disabled={lookupBusy}
                className="atelier-btn-primary sm:col-span-3 px-6 py-3 text-sm flex items-center justify-center gap-2 shrink-0 disabled:opacity-50"
              >
                <Search className="w-4 h-4" />
                <span>{lookupBusy ? '...' : lang === 'bn' ? 'যাচাই ও খুঁজুন' : 'Verify & Lookup'}</span>
              </button>
            </form>

            {lookupError && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-300 text-xs text-red-800">
                {lookupError}
              </div>
            )}

            {foundOrder && (
              <div className="atelier-panel p-6 sm:p-7 space-y-6 text-sm atelier-card-shadow">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-dp-ink/10">
                  <div className="flex items-center gap-3">
                    <PackageCheck className="w-5 h-5 text-dp-accent-deep" />
                    <span className="font-mono-num text-lg font-semibold text-dp-ink">
                      {foundOrder.orderNumber}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-xs font-mono-num uppercase tracking-wider text-dp-ink border border-dp-ink/15 px-3 py-1.5 rounded-md bg-dp-paper-muted">
                      {foundOrder.status} · {foundOrder.paymentMethod}
                    </div>
                    <button
                      type="button"
                      disabled={pdfDownloading}
                      onClick={() => {
                        setPdfDownloading(true);
                        setLookupError('');
                        void downloadOrderInvoicePdf({
                          orderNumber: foundOrder.orderNumber,
                          phone: normalizeBdPhone(phoneLookup.trim()) || phoneLookup.trim(),
                        })
                          .catch((err) =>
                            setLookupError(
                              err instanceof Error ? err.message : 'Unable to download PDF invoice.'
                            )
                          )
                          .finally(() => setPdfDownloading(false));
                      }}
                      className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5 text-dp-accent-deep" />
                      <span>
                        {pdfDownloading
                          ? '...'
                          : lang === 'bn'
                            ? 'PDF ইনভয়েস'
                            : 'PDF Invoice'}
                      </span>
                    </button>
                  </div>
                </div>

                <OrderStatusTimeline status={foundOrder.status} lang={lang} surface="ivory" />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-dp-ink-soft pt-2">
                  <div>
                    {lang === 'bn' ? 'শহর' : 'City'}:{' '}
                    <span className="text-dp-ink font-medium">{foundOrder.city}</span>
                  </div>
                  <div>
                    {lang === 'bn' ? 'আইটেম সংখ্যা' : 'Items'}:{' '}
                    <span className="font-mono-num text-dp-ink font-medium">
                      {foundOrder.itemCount}
                    </span>
                  </div>
                  <div>
                    {lang === 'bn' ? 'পেমেন্ট অবস্থা' : 'Payment'}:{' '}
                    <span className="text-dp-ink font-medium">
                      {foundOrder.paymentVerificationStatus}
                    </span>
                  </div>
                </div>

                {foundOrder.items && foundOrder.items.length > 0 && (
                  <div className="pt-3 border-t border-dp-ink/10 space-y-2 text-xs">
                    <div className="text-[11px] uppercase tracking-wider text-dp-ink-soft font-semibold">
                      {lang === 'bn' ? 'অর্ডারকৃত পণ্যসমূহ' : 'Ordered Items'}
                    </div>
                    <div className="space-y-1.5">
                      {foundOrder.items.map((it, idx) => (
                        <div
                          key={idx}
                          className="flex flex-wrap items-center justify-between gap-2 text-dp-ink"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">
                              {lang === 'bn' ? it.titleBn || it.titleEn : it.titleEn || it.titleBn}
                            </span>
                            <span className="text-dp-ink-soft">({it.variantLabel})</span>
                            {it.color && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-dp-paper-muted border border-dp-ink/10 text-dp-ink">
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-dp-ink/20 inline-block"
                                  style={{
                                    backgroundColor: it.colorHex || resolveColorHex(it.color),
                                  }}
                                />
                                <span>{it.color}</span>
                              </span>
                            )}
                          </div>
                          <span className="font-mono-num text-dp-ink-soft">× {it.quantity}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-dp-ink/10 text-xs text-dp-ink-soft">
                  <span>
                    {t(lang, 'subtotal')}:{' '}
                    <span className="font-mono-num text-dp-ink">
                      {formatBDT(foundOrder.subtotalBDT, lang)}
                    </span>{' '}
                    {foundOrder.discountBDT && foundOrder.discountBDT > 0 ? (
                      <>
                        · {t(lang, 'discount')}:{' '}
                        <span className="font-mono-num text-dp-accent-deep">
                          -{formatBDT(foundOrder.discountBDT, lang)}
                        </span>{' '}
                      </>
                    ) : null}
                    · {t(lang, 'deliveryFee')}:{' '}
                    <span className="font-mono-num text-dp-ink">
                      {formatBDT(foundOrder.deliveryFeeBDT, lang)}
                    </span>
                  </span>
                  <span className="font-mono-num text-base font-semibold text-dp-ink">
                    {t(lang, 'total')}: {formatBDT(foundOrder.totalBDT, lang)}
                  </span>
                </div>
              </div>
            )}
          </section>
        </SectionReveal>
      )}

      {(section === 'privacy' ||
        section === 'terms' ||
        section === 'shipping' ||
        section === 'returns') && (
        <SectionReveal>
          <section className="space-y-6 max-w-3xl">
            <div className="space-y-3 border-b border-dp-ink/12 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-2">
                {section === 'shipping' && <Truck className="w-3.5 h-3.5" />}
                {section === 'returns' && <RotateCcw className="w-3.5 h-3.5" />}
                <span>{lang === 'bn' ? 'নীতিমালা' : 'House Policies'}</span>
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-dp-ink">
                {section === 'privacy'
                  ? t(lang, 'privacyTitle')
                  : section === 'terms'
                    ? t(lang, 'termsTitle')
                    : section === 'shipping'
                      ? t(lang, 'shippingTitle')
                      : t(lang, 'returnsTitle')}
              </h1>
            </div>
            <div className="atelier-panel p-7 sm:p-8">
              <p className="text-sm text-dp-ink/90 leading-relaxed whitespace-pre-line">
                {section === 'privacy'
                  ? lang === 'bn'
                    ? cms.pages.privacyBn
                    : cms.pages.privacyEn
                  : section === 'terms'
                    ? lang === 'bn'
                      ? cms.pages.termsBn
                      : cms.pages.termsEn
                    : section === 'shipping'
                      ? lang === 'bn'
                        ? cms.pages.shippingPolicyBn
                        : cms.pages.shippingPolicyEn
                      : lang === 'bn'
                        ? cms.pages.returnsPolicyBn
                        : cms.pages.returnsPolicyEn}
              </p>
            </div>
          </section>
        </SectionReveal>
      )}
    </div>
  );
}
