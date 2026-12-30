import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Image as ImageIcon,
  Printer,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  calculateCartTotals,
  computeOrderDiscounts,
  formatBDT,
  formatCartItemKey,
  resolveColorHex,
  type CartItem,
  type CustomerPublic,
  type Language,
  type Order,
  type PaymentMethod,
  type Product,
  type PromoValidationResult,
  type ShippingZone,
  type SiteCMSConfig,
} from '../lib/commerce';
import type { AppAuthUser } from '../lib/supabaseClient';
import {
  downloadOrderInvoicePdf,
  fetchGatewayHealthStatus,
  isMockStoreActive,
  placeOrderInSupabase,
  validatePromoCodeForCheckout,
} from '../lib/supabaseService';
import { encodeFileAsDataUrl, validatePaymentProofFile } from '../lib/supabaseStorage';
import { t } from '../lib/i18n';
import { trackStoreEvent } from '../lib/metaTracking';
import { CommercialInvoiceCard } from './CommercialInvoiceCard';
import { OrderStatusTimeline } from './OrderStatusTimeline';
import { PaymentMethodGrid } from './PaymentMethodIcons';
import {
  getTurnstileClientConfig,
  preloadTurnstileScript,
  TurnstileWidget,
  type TurnstileWidgetStatus,
} from './TurnstileWidget';
import { getBdPhoneErrorMessage, normalizeBdPhone } from '../lib/phone';
import { toReadableErrorMessage } from '../lib/readableError';
import { useSafeBackdropClose } from '../lib/useSafeBackdropClose';

interface CheckoutModalProps {
  open: boolean;
  items: CartItem[];
  products: Product[];
  cms: SiteCMSConfig;
  lang: Language;
  customer: CustomerPublic | null;
  authUser: AppAuthUser | null;
  onClose: () => void;
  onOrderSuccess: (order: Order) => void;
}

function parseErrorMessage(err: unknown): string {
  return toReadableErrorMessage(err, 'Order failed. Please try again.');
}

export function CheckoutModal({
  open,
  items,
  products,
  cms,
  lang,
  customer,
  authUser,
  onClose,
  onOrderSuccess,
}: CheckoutModalProps) {
  const [name, setName] = useState(customer?.name || '');
  const [phone, setPhone] = useState(customer?.phone || '');
  const [email, setEmail] = useState(customer?.email || '');
  const [city, setCity] = useState(customer?.defaultCity || 'Dhaka');
  const [address, setAddress] = useState(customer?.defaultAddress || '');
  const [zone, setZone] = useState<ShippingZone>('dhaka');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentProofDataUrl, setPaymentProofDataUrl] = useState<string | undefined>(undefined);
  const [paymentProofFileName, setPaymentProofFileName] = useState('');
  const [paymentProofError, setPaymentProofError] = useState('');
  const [proofWarningNote, setProofWarningNote] = useState('');
  const [notes, setNotes] = useState('');

  // Promo code state
  const [promoInput, setPromoInput] = useState('');
  const [promoChecking, setPromoChecking] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<PromoValidationResult | null>(null);
  const [promoFeedback, setPromoFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [showOfficialInvoice, setShowOfficialInvoice] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [gatewayHealth, setGatewayHealth] = useState<{ configured: boolean; sandbox: boolean } | null>(
    null
  );
  const [turnstileToken, setTurnstileToken] = useState<string | undefined>(undefined);
  const [turnstileStatus, setTurnstileStatus] = useState<TurnstileWidgetStatus>('idle');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [honeypotWebsite, setHoneypotWebsite] = useState('');
  const panelRef = useRef<HTMLDivElement | null>(null);
  const backdropHandlers = useSafeBackdropClose({
    panelRef,
    onClose: () => {
      setConfirmedOrder(null);
      onClose();
    },
    safeMarginPx: 28,
  });
  const formOpenedAtRef = useRef<number>(Date.now());
  const idempotencyKeyRef = useRef<string>(
    `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  );
  const cartSignature = items
    .map((i) => `${i.productId}:${i.variantId}:${i.color || ''}:${i.quantity}`)
    .join('|');

  useEffect(() => {
    if (open) {
      idempotencyKeyRef.current = `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      let active = true;
      void fetchGatewayHealthStatus().then((h) => {
        if (active && h?.sslcommerz) {
          setGatewayHealth({
            configured: Boolean(h.sslcommerz.configured),
            sandbox: Boolean(h.sslcommerz.sandbox),
          });
        }
      });
      return () => {
        active = false;
      };
    }
  }, [open, cartSignature, zone, paymentMethod, appliedPromo?.code]);

  useEffect(() => {
    if (open) {
      formOpenedAtRef.current = Date.now();
      preloadTurnstileScript();
    } else {
      setTurnstileToken(undefined);
      setTurnstileResetSignal((n) => n + 1);
      setPaymentProofDataUrl(undefined);
      setPaymentProofFileName('');
      setPaymentProofError('');
      setProofWarningNote('');
    }
  }, [open]);

  useEffect(() => {
    const clearPrintClass = () => {
      document.body.classList.remove('printing-commercial-invoice');
    };
    window.addEventListener('afterprint', clearPrintClass);
    return () => {
      window.removeEventListener('afterprint', clearPrintClass);
      clearPrintClass();
    };
  }, []);

  useEffect(() => {
    if (customer) {
      setName((prev) => prev || customer.name || '');
      setPhone((prev) => prev || customer.phone || '');
      setEmail((prev) => prev || customer.email || '');
      setCity((prev) => (prev === 'Dhaka' && customer.defaultCity ? customer.defaultCity : prev));
      setAddress((prev) => prev || customer.defaultAddress || '');
    }
  }, [customer, open]);

  useEffect(() => {
    if (!open) return;
    const m = cms.paymentConfig.methods;
    const order: PaymentMethod[] = ['cod', 'bkash', 'nagad', 'rocket', 'card'];
    if (m && m[paymentMethod]?.enabled === false) {
      const firstEnabled = order.find((key) => m[key]?.enabled !== false);
      if (firstEnabled) setPaymentMethod(firstEnabled);
    }
  }, [open, cms.paymentConfig.methods, paymentMethod]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setConfirmedOrder(null);
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Re-evaluate applied promo code whenever cart subtotal changes
  const rawSubtotal = items.reduce((s, it) => s + it.unitPriceBDT * it.quantity, 0);
  useEffect(() => {
    if (!appliedPromo?.code) return;
    let cancelled = false;
    void validatePromoCodeForCheckout(appliedPromo.code, rawSubtotal)
      .then((res) => {
        if (cancelled) return;
        if (res.valid) {
          setAppliedPromo(res);
          setPromoFeedback({ ok: true, text: lang === 'bn' ? res.messageBn : res.messageEn });
        } else {
          setAppliedPromo(null);
          setPromoFeedback({ ok: false, text: lang === 'bn' ? res.messageBn : res.messageEn });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [rawSubtotal, appliedPromo?.code, lang]);

  if (!open) return null;

  const methods = cms.paymentConfig.methods;
  const cardGatewayReady =
    methods?.card?.apiConnectionStatus === 'configured' || Boolean(gatewayHealth?.configured);
  const isMfsSelected =
    paymentMethod === 'bkash' || paymentMethod === 'nagad' || paymentMethod === 'rocket';
  const codEnabled = methods?.cod?.enabled !== false;

  const subDhakaFee = cms.subDhakaDeliveryFee ?? 100;
  const discountBreakdown = computeOrderDiscounts({
    items: items.map((i) => {
      const prod = products.find((p) => p.id === i.productId);
      return {
        productId: i.productId,
        categoryId: prod?.categoryId || '',
        subcategoryId: prod?.subcategoryId || null,
        unitPriceBDT: i.unitPriceBDT,
        quantity: i.quantity,
        isOfferItem: Boolean(i.promoPageId || prod?.inOfferPage),
      };
    }),
    discountSettings: cms.discountSettings,
    promoDiscountOverrideBDT: appliedPromo?.valid ? appliedPromo.discountBDT : 0,
  });
  const totals = calculateCartTotals(
    items,
    zone,
    cms.freeShippingThreshold,
    cms.dhakaDeliveryFee,
    cms.outsideDhakaDeliveryFee,
    discountBreakdown.totalDiscountBDT,
    subDhakaFee
  );

  async function handleApplyPromo() {
    const clean = promoInput.trim().toUpperCase();
    if (!clean) return;
    setPromoChecking(true);
    setPromoFeedback(null);
    try {
      const result = await validatePromoCodeForCheckout(clean, rawSubtotal);
      if (result.valid) {
        setAppliedPromo(result);
        setPromoFeedback({
          ok: true,
          text: lang === 'bn' ? result.messageBn : result.messageEn,
        });
      } else {
        setAppliedPromo(null);
        setPromoFeedback({
          ok: false,
          text: lang === 'bn' ? result.messageBn : result.messageEn,
        });
      }
    } finally {
      setPromoChecking(false);
    }
  }

  function handleRemovePromo() {
    setAppliedPromo(null);
    setPromoInput('');
    setPromoFeedback(null);
  }

  async function handlePaymentProofSelect(file: File | undefined) {
    setPaymentProofError('');
    if (!file) return;
    const check = validatePaymentProofFile(file);
    if (!check.ok) {
      setPaymentProofDataUrl(undefined);
      setPaymentProofFileName('');
      setPaymentProofError(check.error || 'Invalid receipt image.');
      return;
    }
    try {
      const encoded = await encodeFileAsDataUrl(file);
      setPaymentProofDataUrl(encoded);
      setPaymentProofFileName(file.name);
    } catch (err) {
      setPaymentProofDataUrl(undefined);
      setPaymentProofFileName('');
      setPaymentProofError(parseErrorMessage(err));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setProofWarningNote('');
    if (paymentMethod === 'card' && !cardGatewayReady) {
      setError(
        lang === 'bn'
          ? 'কার্ড পেমেন্ট গেটওয়ে এখনো কনফিগার করা হয়নি। অনুগ্রহ করে ক্যাশ অন ডেলিভারি বা মোবাইল ওয়ালেট নির্বাচন করুন।'
          : 'Online card payment gateway is not configured yet. Please select Cash on Delivery or a Mobile Wallet.'
      );
      return;
    }
    const normalizedPhone = normalizeBdPhone(phone);
    if (!normalizedPhone) {
      setError(getBdPhoneErrorMessage(lang));
      return;
    }
    if (isMfsSelected && paymentRef.trim().length < 4) {
      setError(
        lang === 'bn'
          ? 'মোবাইল পেমেন্টের ট্রানজেকশন আইডি (কমপক্ষে ৪ অক্ষর) লিখুন।'
          : 'Please enter the Transaction ID (minimum 4 characters) for manual verification.'
      );
      return;
    }

    const mockActive = isMockStoreActive();
    const { siteKey, missingSiteKeyInProd } = getTurnstileClientConfig();
    const elapsedMs = Date.now() - formOpenedAtRef.current;
    const stalledWhileLoading =
      (turnstileStatus === 'loading' || turnstileStatus === 'error') &&
      !turnstileToken &&
      elapsedMs >= 1500;
    const useTurnstileFallback =
      !mockActive &&
      (missingSiteKeyInProd ||
        !siteKey ||
        turnstileStatus === 'unavailable' ||
        stalledWhileLoading);

    if (!mockActive && !useTurnstileFallback && siteKey && !turnstileToken) {
      if (turnstileStatus === 'loading' || turnstileStatus === 'error') {
        setError(
          lang === 'bn'
            ? 'নিরাপত্তা যাচাই সম্পন্ন হচ্ছে — কয়েক সেকেন্ড অপেক্ষা করুন অথবা আবার চেষ্টা করুন।'
            : 'Security verification is still finishing. Please wait a moment or tap Retry.'
        );
      } else {
        setError(
          lang === 'bn'
            ? 'অনুগ্রহ করে নিচের নিরাপত্তা যাচাইকরণ সম্পন্ন করুন।'
            : 'Please complete the security verification check before placing your order.'
        );
      }
      return;
    }

    setSubmitting(true);
    try {
      const order = await placeOrderInSupabase({
        customerUid: authUser?.uid || null,
        customerName: name,
        customerPhone: normalizedPhone,
        customerEmail: email,
        address,
        city,
        shippingZone: zone,
        paymentMethod,
        paymentReference: paymentRef,
        paymentProofDataUrl: isMfsSelected ? paymentProofDataUrl : undefined,
        promoCode: appliedPromo?.valid ? appliedPromo.code : undefined,
        notes,
        idempotencyKey: idempotencyKeyRef.current,
        turnstileToken: useTurnstileFallback ? undefined : turnstileToken,
        turnstileFallback: useTurnstileFallback,
        honeypot: honeypotWebsite,
        subtotalBDT: totals.subtotalBDT,
        deliveryFeeBDT: totals.deliveryFeeBDT,
        totalBDT: totals.totalBDT,
        items: items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          ...(i.color ? { color: i.color } : {}),
          quantity: i.quantity,
          ...(i.promoPageId ? { promoPageId: i.promoPageId } : {}),
        })),
        products,
        cms,
      });

      if (order.gatewayUrl) {
        onOrderSuccess(order);
        window.location.assign(order.gatewayUrl);
        return;
      }

      void trackStoreEvent({
        eventName: 'Purchase',
        valueBDT: order.totalBDT,
        orderNumber: order.orderNumber,
        contentIds: order.items.map((i) => i.productId),
        contentName: order.items.map((i) => i.titleEn).join(', '),
        userEmail: email,
        userPhone: normalizedPhone,
        externalId: authUser?.uid,
      });

      setConfirmedOrder(order);
      setProofWarningNote(order.paymentProofWarning || '');
      setPaymentProofDataUrl(undefined);
      setPaymentProofFileName('');
      setAppliedPromo(null);
      setPromoInput('');
      setPromoFeedback(null);
      onOrderSuccess(order);
    } catch (err) {
      setError(parseErrorMessage(err));
    } finally {
      setSubmitting(false);
      setTurnstileToken(undefined);
      setTurnstileResetSignal((n) => n + 1);
    }
  }

  const activeSetting = methods?.[paymentMethod];

  return (
    <div
      {...backdropHandlers}
      className="dp-overlay-enter print-modal-wrapper fixed inset-0 z-50 flex items-center justify-center bg-dp-ink/75 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, 'checkoutTitle')}
    >
      <div
        ref={panelRef}
        className={`dp-modal-enter relative w-full max-w-3xl atelier-glass-modal-dark rounded-xl border border-dp-on-dark/15 p-5 sm:p-8 my-auto max-h-[94vh] overflow-y-auto shadow-2xl ${
          confirmedOrder ? 'print-sheet-reset' : ''
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setConfirmedOrder(null);
            onClose();
          }}
          aria-label="Close checkout"
          className="no-print absolute top-4 right-4 w-10 h-10 rounded-lg border border-dp-on-dark/18 text-dp-on-dark/70 hover:text-dp-on-dark hover:border-dp-accent-dark flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        {confirmedOrder ? (
          <div className="space-y-6">
            <div className="flex items-start gap-3.5 pb-5 border-b border-dp-on-dark/12 pr-10">
              <CheckCircle2 className="w-7 h-7 text-dp-accent-dark shrink-0 mt-0.5" />
              <div>
                <div className="text-[11px] uppercase tracking-[0.16em] text-dp-accent-dark font-sans-ui font-semibold">
                  {lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold text-dp-on-dark mt-0.5">
                  {t(lang, 'orderConfirmedTitle')}
                </h2>
                <p className="text-xs sm:text-sm text-dp-on-dark/70 mt-1">
                  <span className="font-mono-num text-dp-on-dark font-medium">
                    {confirmedOrder.orderNumber}
                  </span>
                  {' · '}
                  {new Date(confirmedOrder.createdAt).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="bg-dp-ink-input p-4 sm:p-5 rounded-lg border border-dp-on-dark/12">
              <OrderStatusTimeline status={confirmedOrder.status} lang={lang} surface="dark" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm bg-dp-ink-input p-5 rounded-lg border border-dp-on-dark/12">
              <div className="space-y-1">
                <p className="text-[11px] uppercase tracking-wider text-dp-on-dark/65">
                  {lang === 'bn' ? 'ক্রেতার তথ্য' : 'Customer & Delivery'}
                </p>
                <p className="font-medium text-dp-on-dark">{confirmedOrder.customerName}</p>
                <p className="font-mono-num text-xs text-dp-on-dark/70">
                  {confirmedOrder.customerPhone}
                </p>
                <p className="text-xs text-dp-on-dark/70 leading-relaxed">
                  {confirmedOrder.address}, {confirmedOrder.city}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-[11px] uppercase tracking-wider text-dp-on-dark/65">
                  {lang === 'bn' ? 'পেমেন্ট ও ভেরিফিকেশন' : 'Payment & Verification'}
                </p>
                <p className="font-medium uppercase text-dp-accent-dark">
                  {confirmedOrder.paymentMethod}
                </p>
                {confirmedOrder.paymentReference && (
                  <p className="font-mono-num text-xs text-dp-on-dark/70">
                    TrxID: {confirmedOrder.paymentReference}
                  </p>
                )}
                {confirmedOrder.paymentProofPath && (
                  <p className="text-[11px] text-emerald-300">
                    {lang === 'bn'
                      ? 'পেমেন্ট রিসিট স্ক্রিনশট নিরাপদে সংযুক্ত হয়েছে।'
                      : 'Receipt screenshot uploaded for private verification.'}
                  </p>
                )}
                {proofWarningNote && (
                  <p className="text-[11px] text-amber-300">{proofWarningNote}</p>
                )}
                <p className="text-xs text-dp-on-dark">
                  Order: {confirmedOrder.status} · Payment:{' '}
                  {confirmedOrder.paymentVerificationStatus || 'pending_cod'}
                </p>
              </div>
            </div>

            <div className="border border-dp-on-dark/12 rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-dp-ink-input text-[11px] uppercase tracking-wider text-dp-on-dark/65">
                    <tr>
                      <th className="text-left px-3 sm:px-4 py-2.5 sm:py-3 align-middle">Item</th>
                      <th className="text-right px-3 sm:px-4 py-2.5 sm:py-3 align-middle whitespace-nowrap">Qty</th>
                      <th className="text-right px-3 sm:px-4 py-2.5 sm:py-3 align-middle whitespace-nowrap">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-dp-on-dark/10">
                    {confirmedOrder.items.map((it, idx) => (
                      <tr key={idx}>
                        <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle">
                          <div className="text-dp-on-dark">
                            {lang === 'bn' ? it.titleBn : it.titleEn}
                          </div>
                          <div className="text-xs text-dp-on-dark/65 flex flex-wrap items-center gap-2 mt-0.5">
                            <span>{it.variantLabel}</span>
                            {it.color && (
                              <span className="inline-flex items-center gap-1 text-dp-accent-dark">
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-dp-on-dark/35 inline-block"
                                  style={{
                                    backgroundColor: it.colorHex || resolveColorHex(it.color),
                                  }}
                                />
                                <span>{lang === 'bn' && it.colorBn ? it.colorBn : it.color}</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle text-right font-mono-num tabular-nums whitespace-nowrap">{it.quantity}</td>
                        <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle text-right font-mono-num tabular-nums whitespace-nowrap">
                          {formatBDT(it.unitPriceBDT * it.quantity, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="bg-dp-ink-input px-4 py-3.5 border-t border-dp-on-dark/12 flex flex-col items-end gap-1 text-sm">
                <div className="text-dp-on-dark/70 text-xs">
                  {t(lang, 'subtotal')}:{' '}
                  <span className="font-mono-num text-dp-on-dark">
                    {formatBDT(confirmedOrder.subtotalBDT, lang)}
                  </span>
                </div>
                {confirmedOrder.discountBDT && confirmedOrder.discountBDT > 0 ? (
                  <div className="text-dp-accent-dark text-xs">
                    {t(lang, 'discount')}{' '}
                    {confirmedOrder.promoCode ? `(${confirmedOrder.promoCode})` : ''}:{' '}
                    <span className="font-mono-num">
                      -{formatBDT(confirmedOrder.discountBDT, lang)}
                    </span>
                  </div>
                ) : null}
                <div className="text-dp-on-dark/70 text-xs">
                  {t(lang, 'deliveryFee')}:{' '}
                  <span className="font-mono-num text-dp-on-dark">
                    {formatBDT(confirmedOrder.deliveryFeeBDT, lang)}
                  </span>
                </div>
                <div className="text-base font-semibold text-dp-accent-dark pt-1">
                  {t(lang, 'total')}:{' '}
                  <span className="font-mono-num">{formatBDT(confirmedOrder.totalBDT, lang)}</span>
                </div>
              </div>
            </div>

            {showOfficialInvoice ? (
              <div className="pt-1">
                <CommercialInvoiceCard
                  order={confirmedOrder}
                  lang={lang}
                  brand={{
                    brandName: cms.brandNameEn || 'DP FASHION',
                    tagline: cms.taglineEn || 'New Digital Point',
                    contactPhone: cms.pages.contactPhone,
                    contactEmail: cms.pages.contactEmail,
                    contactAddress: cms.pages.contactAddressEn,
                  }}
                />
              </div>
            ) : (
              <div className="hidden print:block">
                <CommercialInvoiceCard
                  order={confirmedOrder}
                  lang={lang}
                  brand={{
                    brandName: cms.brandNameEn || 'DP FASHION',
                    tagline: cms.taglineEn || 'New Digital Point',
                    contactPhone: cms.pages.contactPhone,
                    contactEmail: cms.pages.contactEmail,
                    contactAddress: cms.pages.contactAddressEn,
                  }}
                />
              </div>
            )}

            <div className="no-print flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowOfficialInvoice((v) => !v)}
                className="atelier-btn-secondary-dark px-3.5 py-2 text-xs sm:text-sm flex items-center gap-2"
              >
                <FileText className="w-4 h-4 text-dp-accent-dark" />
                <span>
                  {showOfficialInvoice
                    ? lang === 'bn'
                      ? 'ইনভয়েস লুকান'
                      : 'Hide Invoice'
                    : lang === 'bn'
                      ? 'অফিশিয়াল ইনভয়েস দেখুন'
                      : 'Preview Invoice'}
                </span>
              </button>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={() => {
                  setPdfBusy(true);
                  setError('');
                  void downloadOrderInvoicePdf({
                    orderNumber: confirmedOrder.orderNumber,
                    phone: confirmedOrder.customerPhone,
                    mockOrder: confirmedOrder,
                  })
                    .catch((err) => setError(parseErrorMessage(err)))
                    .finally(() => setPdfBusy(false));
                }}
                className="atelier-btn-secondary-dark px-4 py-2 text-xs sm:text-sm flex items-center gap-2 disabled:opacity-50"
              >
                <Download className="w-4 h-4 text-dp-accent-dark" />
                <span>
                  {pdfBusy
                    ? '...'
                    : lang === 'bn'
                      ? 'PDF ইনভয়েস'
                      : 'Download PDF Invoice'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  document.body.classList.add('printing-commercial-invoice');
                  window.print();
                  window.setTimeout(() => {
                    document.body.classList.remove('printing-commercial-invoice');
                  }, 1500);
                }}
                className="atelier-btn-secondary-dark px-4 py-2 text-xs sm:text-sm flex items-center gap-2"
              >
                <Printer className="w-4 h-4 text-dp-accent-dark" />
                <span>{t(lang, 'printInvoice')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmedOrder(null);
                  setShowOfficialInvoice(false);
                  onClose();
                }}
                className="atelier-btn-primary px-5 py-2 text-xs sm:text-sm"
              >
                {t(lang, 'continueShopping')}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="pr-10 border-b border-dp-on-dark/12 pb-4">
              <div className="text-[11px] uppercase tracking-[0.16em] text-dp-accent-dark font-sans-ui font-semibold">
                {lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-dp-on-dark mt-0.5">
                {t(lang, 'checkoutTitle')}
              </h2>
              <p className="text-xs text-dp-on-dark/70 mt-1">
                {lang === 'bn'
                  ? 'ঢাকায় ২৪–৪৮ ঘণ্টায় ও সারাদেশে ২–৪ দিনে রিটেইল ডেলিভারি'
                  : '24–48h Dhaka retail delivery · 2–4 working days nationwide'}
              </p>
            </div>

            {error && (
              <div className="p-3.5 rounded-lg bg-red-950/60 border border-red-400/35 text-sm text-red-200">
                {error}
              </div>
            )}

            {items.length > 0 && (
              <div className="p-4 rounded-lg bg-dp-ink-input border border-dp-on-dark/12 space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-dp-on-dark/65 flex items-center justify-between">
                  <span>{lang === 'bn' ? 'অর্ডার সামারি' : 'Order Items'}</span>
                  <span className="font-mono-num text-dp-accent-dark">{totals.itemCount}</span>
                </div>
                <div className="divide-y divide-dp-on-dark/10 text-xs">
                  {items.map((it) => (
                    <div
                      key={formatCartItemKey(it.productId, it.variantId, it.color)}
                      className="py-1.5 flex items-center justify-between gap-3"
                    >
                      <span className="text-dp-on-dark/90 truncate flex items-center gap-1.5">
                        <span className="truncate">
                          {lang === 'bn' ? it.titleBn : it.titleEn} (
                          {lang === 'bn' ? it.variantLabelBn : it.variantLabelEn})
                        </span>
                        {it.color && (
                          <span className="inline-flex items-center gap-1 text-dp-accent-dark shrink-0">
                            ·
                            <span
                              className="w-2 h-2 rounded-full border border-dp-on-dark/35 inline-block"
                              style={{
                                backgroundColor: it.colorHex || resolveColorHex(it.color),
                              }}
                            />
                            <span>{lang === 'bn' && it.colorBn ? it.colorBn : it.color}</span>
                          </span>
                        )}
                        <span className="shrink-0">× {it.quantity}</span>
                      </span>
                      <span className="font-mono-num text-dp-accent-dark shrink-0">
                        {formatBDT(it.unitPriceBDT * it.quantity, lang)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <div className="text-xs font-medium text-dp-accent-dark">
                {lang === 'bn' ? 'ডেলিভারি তথ্য' : 'Delivery Details'}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-dp-on-dark/70 mb-1.5" htmlFor="chk-name">
                    {t(lang, 'fullName')}
                  </label>
                  <input
                    id="chk-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="atelier-input-dark w-full px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-dp-on-dark/70 mb-1.5" htmlFor="chk-phone">
                    {t(lang, 'phone')}
                  </label>
                  <input
                    id="chk-phone"
                    required
                    inputMode="tel"
                    placeholder="01XXXXXXXXX / 8801... / +8801..."
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="atelier-input-dark w-full px-3.5 py-2.5 text-sm font-mono-num"
                  />
                  <p className="text-[11px] text-dp-on-dark/55 mt-1">
                    {lang === 'bn'
                      ? '১১ ডিজিট (01...), ১৩ ডিজিট (8801...), +8801..., অথবা বাংলা সংখ্যা (০-৯)'
                      : 'Accepts 01XXXXXXXXX, 8801XXXXXXXXX, +8801XXXXXXXXX, or Bengali digits.'}
                  </p>
                </div>
                <div>
                  <label className="block text-xs text-dp-on-dark/70 mb-1.5" htmlFor="chk-email">
                    {t(lang, 'emailOptional')}
                  </label>
                  <input
                    id="chk-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="atelier-input-dark w-full px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-dp-on-dark/70 mb-1.5" htmlFor="chk-city">
                    {t(lang, 'city')}
                  </label>
                  <input
                    id="chk-city"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="atelier-input-dark w-full px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs text-dp-on-dark/70 mb-1.5" htmlFor="chk-address">
                    {t(lang, 'address')}
                  </label>
                  <input
                    id="chk-address"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="atelier-input-dark w-full px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="text-xs font-medium text-dp-accent-dark">
                {t(lang, 'shippingZone')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setZone('dhaka')}
                  className={`p-3.5 rounded-lg border text-left text-sm transition-colors ${
                    zone === 'dhaka'
                      ? 'border-dp-accent-dark bg-dp-accent/15 text-dp-on-dark'
                      : 'border-dp-on-dark/15 bg-dp-ink-input text-dp-on-dark/70 hover:text-dp-on-dark'
                  }`}
                >
                  <div className="font-medium">{t(lang, 'dhakaInside')}</div>
                  <div className="font-mono-num text-xs text-dp-accent-dark mt-0.5">
                    {formatBDT(cms.dhakaDeliveryFee, lang)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setZone('sub_dhaka')}
                  className={`p-3.5 rounded-lg border text-left text-sm transition-colors ${
                    zone === 'sub_dhaka'
                      ? 'border-dp-accent-dark bg-dp-accent/15 text-dp-on-dark'
                      : 'border-dp-on-dark/15 bg-dp-ink-input text-dp-on-dark/70 hover:text-dp-on-dark'
                  }`}
                >
                  <div className="font-medium">
                    {lang === 'bn' ? 'সাব-ঢাকা (সাভার/গাজীপুর)' : 'Sub-Dhaka'}
                  </div>
                  <div className="font-mono-num text-xs text-dp-accent-dark mt-0.5">
                    {formatBDT(subDhakaFee, lang)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setZone('outside_dhaka')}
                  className={`p-3.5 rounded-lg border text-left text-sm transition-colors ${
                    zone === 'outside_dhaka'
                      ? 'border-dp-accent-dark bg-dp-accent/15 text-dp-on-dark'
                      : 'border-dp-on-dark/15 bg-dp-ink-input text-dp-on-dark/70 hover:text-dp-on-dark'
                  }`}
                >
                  <div className="font-medium">{t(lang, 'dhakaOutside')}</div>
                  <div className="font-mono-num text-xs text-dp-accent-dark mt-0.5">
                    {formatBDT(cms.outsideDhakaDeliveryFee, lang)}
                  </div>
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-medium text-dp-accent-dark">
                  {t(lang, 'paymentMethod')}
                </div>
                <span className="text-[10px] text-dp-on-dark/55">
                  {lang === 'bn' ? 'সক্রিয় মাধ্যম নির্বাচন করুন' : 'Grayed icons are unavailable'}
                </span>
              </div>

              <PaymentMethodGrid
                lang={lang}
                selected={paymentMethod}
                methods={methods}
                cardGatewayReady={cardGatewayReady}
                onSelect={(m) => setPaymentMethod(m)}
              />

              {paymentMethod === 'cod' && codEnabled && (
                <div className="rounded-lg border border-dp-accent-dark/55 bg-dp-accent/10 px-4 py-3 text-xs text-dp-on-dark/85 space-y-1">
                  <div className="font-semibold text-dp-accent-dark">
                    {lang === 'bn' ? methods.cod.displayNameBn : methods.cod.displayNameEn}
                  </div>
                  <p className="text-dp-on-dark/75 leading-relaxed">
                    {lang === 'bn' ? methods.cod.instructionsBn : methods.cod.instructionsEn}
                  </p>
                </div>
              )}

              {isMfsSelected && methods?.[paymentMethod]?.enabled && (
                <div className="rounded-lg border border-dp-accent-dark/55 bg-dp-ink-input px-4 pb-4 pt-3 space-y-3 text-xs">
                  {activeSetting && (
                    <div className="p-3 rounded-lg bg-dp-ink/45 border border-dp-on-dark/12 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-dp-on-dark/80">
                        <span>
                          {lang === 'bn'
                            ? activeSetting.instructionsBn
                            : activeSetting.instructionsEn}
                        </span>
                        <span className="font-mono-num text-[11px] text-dp-accent-dark">
                          {lang === 'bn' ? 'ম্যানুয়াল ভেরিফিকেশন' : 'Manual Verification'}
                        </span>
                      </div>
                      <p className="text-dp-on-dark">
                        {paymentMethod.toUpperCase()}{' '}
                        {lang === 'bn' ? 'মার্চেন্ট / পার্সোনাল নম্বর:' : 'Account Number:'}{' '}
                        <span className="font-mono-num text-dp-accent-dark font-semibold select-all">
                          {activeSetting.accountNumber ||
                            (lang === 'bn'
                              ? 'অ্যাডমিন CMS-এ নম্বর সেট করা হয়নি'
                              : 'Account number not configured in Admin CMS')}
                        </span>
                      </p>
                    </div>
                  )}

                  <div className="p-3 rounded-lg bg-dp-ink/35 border border-dp-accent-dark/25 text-[11px] text-dp-on-dark/75 space-y-1 leading-relaxed">
                    <div className="font-semibold text-dp-accent-dark">
                      {lang === 'bn'
                        ? 'TrxID কী এবং কোথায় পাবেন?'
                        : 'What is a TrxID & where do I find it?'}
                    </div>
                    <p>
                      {lang === 'bn'
                        ? 'বিকাশ, নগদ বা রকেট থেকে পেমেন্ট/সেন্ড মানি সম্পন্ন করলে আপনার ফোনের কনফার্মেশন SMS অথবা অ্যাপের Transaction History-তে একটি ইউনিক Transaction ID (TrxID, যেমন: 8A412K9X বা 7192837465) দেখা যায়। অর্ডার যাচাইয়ের জন্য নিচের ঘরে সেই সম্পূর্ণ TrxID বা অন্তত শেষ ৪ অক্ষর লিখুন।'
                        : 'Right after completing Send Money or Payment in bKash, Nagad, or Rocket, your confirmation SMS and app Transaction History show a unique Transaction ID (TrxID, e.g., 8A412K9X or 7192837465). Enter that TrxID below so our team can verify your payment.'}
                    </p>
                  </div>

                  <div>
                    <label className="block text-dp-on-dark/80 mb-1" htmlFor="chk-payref">
                      {t(lang, 'paymentRefLabel')} <span className="text-dp-accent-dark">*</span>
                    </label>
                    <input
                      id="chk-payref"
                      required
                      minLength={4}
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="e.g. TRX8A412K9X"
                      className="atelier-input-dark w-full px-3 py-2 text-xs font-mono-num"
                    />
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-dp-on-dark/80">
                        {lang === 'bn'
                          ? 'পেমেন্ট রিসিট / স্ক্রিনশট আপলোড (ঐচ্ছিক)'
                          : 'Payment Receipt Screenshot (Optional)'}
                      </span>
                      <span className="text-[11px] text-dp-on-dark/60">
                        JPEG / PNG / WebP · Max 5MB
                      </span>
                    </div>

                    {!paymentProofDataUrl ? (
                      <label
                        htmlFor="chk-payproof"
                        className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-dashed border-dp-accent-dark/45 bg-dp-ink/30 text-dp-on-dark/85 hover:border-dp-accent-dark hover:text-dp-on-dark cursor-pointer transition-colors"
                      >
                        <Upload className="w-4 h-4 text-dp-accent-dark shrink-0" />
                        <span>
                          {lang === 'bn'
                            ? 'স্ক্রিনশট নির্বাচন করুন (না দিলেও অর্ডার করা যাবে)'
                            : 'Attach payment screenshot (optional — TrxID alone works)'}
                        </span>
                        <input
                          id="chk-payproof"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            void handlePaymentProofSelect(file);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    ) : (
                      <div className="p-2.5 rounded-lg border border-dp-accent-dark/45 bg-dp-ink/45 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={paymentProofDataUrl}
                            alt="Payment receipt preview"
                            className="w-12 h-12 rounded object-cover border border-dp-on-dark/20 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-emerald-300 font-medium">
                              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{paymentProofFileName || 'receipt-image'}</span>
                            </div>
                            <div className="text-[11px] text-dp-on-dark/60">
                              {lang === 'bn'
                                ? 'প্রাইভেট ভেরিফিকেশনের জন্য প্রস্তুত'
                                : 'Attached for private verification review'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentProofDataUrl(undefined);
                            setPaymentProofFileName('');
                            setPaymentProofError('');
                          }}
                          className="px-2.5 py-1.5 rounded border border-dp-on-dark/20 text-dp-on-dark/75 hover:text-red-300 hover:border-red-400/40 inline-flex items-center gap-1 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'সরান' : 'Remove'}</span>
                        </button>
                      </div>
                    )}

                    {paymentProofError && (
                      <p className="text-[11px] text-red-300">{paymentProofError}</p>
                    )}
                  </div>
                </div>
              )}

              {paymentMethod === 'card' && methods?.card?.enabled && cardGatewayReady && (
                <div className="rounded-lg border border-dp-accent-dark/55 bg-emerald-950/35 px-4 py-3 text-xs text-emerald-200">
                  {lang === 'bn'
                    ? 'অর্ডার কনফার্ম করলে নিরাপদ SSLCommerz পেমেন্ট গেটওয়েতে নিয়ে যাওয়া হবে।'
                    : 'Confirming your order redirects securely to SSLCommerz to complete card, Visa/Mastercard, or bank payment.'}
                </div>
              )}
            </div>

            {/* Promo Code Section */}
            <div className="space-y-2.5 p-4 rounded-lg bg-dp-ink-input border border-dp-on-dark/12">
              <label
                htmlFor="chk-promo"
                className="flex items-center gap-2 text-xs font-medium text-dp-accent-dark"
              >
                <Tag className="w-3.5 h-3.5" />
                <span>{t(lang, 'promoCodeLabel')}</span>
              </label>
              <div className="flex gap-2">
                <input
                  id="chk-promo"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                  placeholder={t(lang, 'promoCodePlaceholder')}
                  disabled={Boolean(appliedPromo?.valid)}
                  className="atelier-input-dark flex-1 px-3 py-2 text-xs font-mono-num uppercase"
                />
                {appliedPromo?.valid ? (
                  <button
                    type="button"
                    onClick={handleRemovePromo}
                    className="atelier-btn-secondary-dark px-4 py-2 text-xs whitespace-nowrap"
                  >
                    {t(lang, 'removePromo')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={promoChecking || !promoInput.trim()}
                    onClick={handleApplyPromo}
                    className="atelier-btn-secondary-dark px-4 py-2 text-xs disabled:opacity-40 whitespace-nowrap"
                  >
                    {promoChecking ? '...' : t(lang, 'applyPromo')}
                  </button>
                )}
              </div>
              {promoFeedback && (
                <p className={`text-xs ${promoFeedback.ok ? 'text-dp-accent-dark' : 'text-red-300'}`}>
                  {promoFeedback.text}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs text-dp-on-dark/70 mb-1.5" htmlFor="chk-notes">
                {lang === 'bn' ? 'অতিরিক্ত নির্দেশনা (ঐচ্ছিক)' : 'Delivery Notes (Optional)'}
              </label>
              <input
                id="chk-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="atelier-input-dark w-full px-3.5 py-2.5 text-xs"
              />
            </div>

            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={honeypotWebsite}
              onChange={(e) => setHoneypotWebsite(e.target.value)}
              className="sr-only"
            />

            <TurnstileWidget
              lang={lang}
              surface="dark"
              disabled={isMockStoreActive()}
              resetSignal={turnstileResetSignal}
              onTokenChange={setTurnstileToken}
              onStatusChange={setTurnstileStatus}
            />

            <div className="pt-4 border-t border-dp-on-dark/12 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-sm space-y-0.5">
                <div className="text-xs text-dp-on-dark/70">
                  {t(lang, 'subtotal')}:{' '}
                  <span className="font-mono-num text-dp-on-dark">
                    {formatBDT(totals.subtotalBDT, lang)}
                  </span>{' '}
                  {totals.discountBDT > 0 && (
                    <>
                      · {t(lang, 'discount')}:{' '}
                      <span className="font-mono-num text-dp-accent-dark">
                        -{formatBDT(totals.discountBDT, lang)}
                      </span>{' '}
                    </>
                  )}
                  · {t(lang, 'deliveryFee')}:{' '}
                  <span className="font-mono-num text-dp-on-dark">
                    {formatBDT(totals.deliveryFeeBDT, lang)}
                  </span>
                </div>
                <div className="text-lg font-semibold text-dp-accent-dark">
                  {t(lang, 'total')}:{' '}
                  <span className="font-mono-num">{formatBDT(totals.totalBDT, lang)}</span>
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting || items.length === 0}
                className="atelier-btn-primary px-7 py-3.5 text-sm disabled:opacity-50 whitespace-nowrap"
              >
                {submitting
                  ? lang === 'bn'
                    ? 'প্রসেসিং হচ্ছে...'
                    : 'Processing...'
                  : t(lang, 'confirmOrder')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
