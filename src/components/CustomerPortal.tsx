import { useEffect, useState, type FormEvent } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  Heart,
  LogOut,
  Package,
  Printer,
  RotateCcw,
  Save,
  ShieldCheck,
  Ticket,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  formatBDT,
  isOrderRealizedPaidAndDelivered,
  type CustomerPublic,
  type Language,
  type Order,
  type Product,
  type SiteCMSConfig,
} from '../lib/commerce';
import dpCrestLogo from '../assets/images/dp_fashion_crest_logo.jpg';
import {
  requestSupabasePasswordReset,
  resendSupabaseSignupConfirmation,
  signInWithSupabaseEmailPassword,
  signInWithSupabaseGoogle,
  signUpWithSupabaseEmailPassword,
  updateSupabasePassword,
  type AppAuthUser,
} from '../lib/supabaseClient';
import {
  downloadOrderInvoicePdf,
  fetchOrderPaymentProofObjectUrl,
  isLocalMockModeEnabled,
  updateCustomerProfile,
} from '../lib/supabaseService';
import { t } from '../lib/i18n';
// TODO: REMOVE BEFORE PRODUCTION
import { setMockSessionRole } from '../lib/mockStore';
import { SectionReveal } from './MotionPrimitives';
import { OrderStatusTimeline } from './OrderStatusTimeline';
import { MediaImage } from './MediaImage';
import { CommercialInvoiceCard } from './CommercialInvoiceCard';
import { CustomerMiniGames } from './CustomerMiniGames';
import { getBdPhoneErrorMessage, normalizeBdPhone } from '../lib/phone';

const HIDDEN_ORDERS_KEY_PREFIX = 'dpfashion_hidden_orders_v1_';

interface CustomerPortalProps {
  lang: Language;
  cms?: SiteCMSConfig;
  customer: CustomerPublic | null;
  authUser: AppAuthUser | null;
  customerOrders: Order[];
  wishlistProducts?: Product[];
  passwordRecoveryActive?: boolean;
  onClearPasswordRecovery?: () => void;
  onOpenProduct?: (product: Product) => void;
  onToggleWishlist?: (productId: string) => void;
  onProfileUpdated: (customer: CustomerPublic) => void;
  onLogout: () => Promise<void> | void;
}

export function CustomerPortal({
  lang,
  cms,
  customer,
  authUser,
  customerOrders,
  wishlistProducts = [],
  passwordRecoveryActive = false,
  onClearPasswordRecovery,
  onOpenProduct,
  onToggleWishlist,
  onProfileUpdated,
  onLogout,
}: CustomerPortalProps) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const [emailMode, setEmailMode] = useState<'none' | 'login' | 'signup' | 'forgot'>('none');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authFullName, setAuthFullName] = useState('');
  const [newRecoveryPassword, setNewRecoveryPassword] = useState('');
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [canResendConfirmation, setCanResendConfirmation] = useState(false);

  const [editName, setEditName] = useState(customer?.name || '');
  const [editPhone, setEditPhone] = useState(customer?.phone || '');
  const [editCity, setEditCity] = useState(customer?.defaultCity || 'Dhaka');
  const [editAddress, setEditAddress] = useState(customer?.defaultAddress || '');
  const [profileNotice, setProfileNotice] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [downloadingOrderNum, setDownloadingOrderNum] = useState<string | null>(null);
  const [invoiceError, setInvoiceError] = useState('');
  const [proofPreview, setProofPreview] = useState<{
    orderNumber: string;
    objectUrl: string;
  } | null>(null);
  const [loadingProofOrderNum, setLoadingProofOrderNum] = useState<string | null>(null);
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [invoicePreviewOrder, setInvoicePreviewOrder] = useState<Order | null>(null);
  const [confirmHideOrderNum, setConfirmHideOrderNum] = useState<string | null>(null);
  const [redeemingLoyalty, setRedeemingLoyalty] = useState(false);
  const [loyaltyNotice, setLoyaltyNotice] = useState('');
  const [loyaltyError, setLoyaltyError] = useState('');

  const hiddenStorageKey = `${HIDDEN_ORDERS_KEY_PREFIX}${customer?.id || authUser?.uid || 'guest'}`;
  const [hiddenOrderNums, setHiddenOrderNums] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(hiddenStorageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(hiddenStorageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      setHiddenOrderNums(
        Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
      );
    } catch {
      setHiddenOrderNums([]);
    }
  }, [hiddenStorageKey]);

  const persistHiddenOrders = (next: string[]) => {
    setHiddenOrderNums(next);
    try {
      localStorage.setItem(hiddenStorageKey, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  async function handleRedeemLoyalty() {
    if (!authUser || !customer) return;
    setRedeemingLoyalty(true);
    setLoyaltyError('');
    setLoyaltyNotice('');
    try {
      const token = authUser.accessToken;
      if (!token) {
        throw new Error(
          lang === 'bn'
            ? 'রিওয়ার্ড রিডিম করতে পুনরায় লগইন করুন।'
            : 'Please sign in again to redeem your loyalty reward.'
        );
      }
      const res = await fetch('/api/customer/loyalty/redeem', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        activeLoyaltyDiscountPercent?: number;
        tierName?: string;
        loyaltyResetAt?: string;
      };
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || 'Could not redeem loyalty reward right now.');
      }
      const pct = Number(payload.activeLoyaltyDiscountPercent || 0);
      const tierName = payload.tierName || 'Loyalty Reward';
      onProfileUpdated({
        ...customer,
        activeLoyaltyDiscountPercent: pct,
        activeLoyaltyTierName: tierName,
        loyaltyResetAt: payload.loyaltyResetAt || new Date().toISOString(),
      });
      setLoyaltyNotice(
        lang === 'bn'
          ? `অভিনন্দন! আপনার ${pct}% ডিসকাউন্ট ভাউচার পরবর্তী চেকআউটের জন্য সক্রিয় হয়েছে।`
          : `Redeemed! Your ${pct}% loyalty voucher is ready for your next checkout.`
      );
    } catch (err) {
      setLoyaltyError(err instanceof Error ? err.message : 'Unable to redeem loyalty reward.');
    } finally {
      setRedeemingLoyalty(false);
    }
  }

  const handlePrintPreviewInvoice = () => {
    document.body.classList.add('printing-commercial-invoice');
    const cleanup = () => document.body.classList.remove('printing-commercial-invoice');
    window.addEventListener('afterprint', cleanup, { once: true });
    window.print();
    window.setTimeout(cleanup, 1200);
  };

  useEffect(() => {
    if (customer) {
      setEditName(customer.name || '');
      setEditPhone(customer.phone || '');
      setEditCity(customer.defaultCity || 'Dhaka');
      setEditAddress(customer.defaultAddress || '');
    }
  }, [customer]);

  useEffect(() => {
    return () => {
      if (proofPreview?.objectUrl) {
        URL.revokeObjectURL(proofPreview.objectUrl);
      }
    };
  }, [proofPreview]);

  function closeCustomerProofPreview() {
    setProofPreview((prev) => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
  }

  async function handleToggleCustomerProof(ord: Order) {
    if (proofPreview?.orderNumber === ord.orderNumber) {
      closeCustomerProofPreview();
      return;
    }
    setInvoiceError('');
    setLoadingProofOrderNum(ord.orderNumber);
    try {
      const res = await fetchOrderPaymentProofObjectUrl({
        orderNumber: ord.orderNumber,
        phone: ord.customerPhone || customer?.phone,
        isAdmin: false,
      });
      setProofPreview((prev) => {
        if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
        return { orderNumber: ord.orderNumber, objectUrl: res.objectUrl };
      });
    } catch (err) {
      setInvoiceError(err instanceof Error ? err.message : 'Unable to load receipt screenshot.');
    } finally {
      setLoadingProofOrderNum(null);
    }
  }

  async function handleGoogleSignIn() {
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await signInWithSupabaseGoogle('/account');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Google sign-in via Supabase failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailAuth(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setCanResendConfirmation(false);
    setLoading(true);
    try {
      if (emailMode === 'forgot') {
        await requestSupabasePasswordReset(authEmail, '/account');
        setNotice(
          lang === 'bn'
            ? 'পাসওয়ার্ড রিসেট লিংক আপনার ইমেইলে পাঠানো হয়েছে।'
            : 'Password reset link sent to your email. Please check your inbox.'
        );
        setEmailMode('login');
      } else if (emailMode === 'signup') {
        const res = await signUpWithSupabaseEmailPassword(
          authEmail,
          authPassword,
          authFullName,
          '/account'
        );
        if (res.needsEmailConfirmation) {
          setNotice(
            lang === 'bn'
              ? 'আপনার ইমেইলে ভেরিফিকেশন লিংক পাঠানো হয়েছে। কনফার্ম করে লগইন করুন।'
              : 'Confirmation link sent to your email. Please verify before signing in.'
          );
          setCanResendConfirmation(true);
          setEmailMode('login');
        }
      } else {
        await signInWithSupabaseEmailPassword(authEmail, authPassword);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setError(msg);
      if (msg.toLowerCase().includes('confirm') && authEmail.trim()) {
        setCanResendConfirmation(true);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleResendConfirmation() {
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await resendSupabaseSignupConfirmation(authEmail, '/account');
      setNotice(
        lang === 'bn'
          ? 'ভেরিফিকেশন ইমেইল আবার পাঠানো হয়েছে।'
          : 'Verification email re-sent. Please check your inbox and spam folder.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification email.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCompletePasswordRecovery(e: FormEvent) {
    e.preventDefault();
    setRecoveryError('');
    setRecoveryNotice('');
    setLoading(true);
    try {
      await updateSupabasePassword(newRecoveryPassword);
      setNewRecoveryPassword('');
      setRecoveryNotice(
        lang === 'bn'
          ? 'নতুন পাসওয়ার্ড সফলভাবে সংরক্ষিত হয়েছে।'
          : 'Your password has been updated successfully.'
      );
      onClearPasswordRecovery?.();
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setLoading(false);
    }
  }

  async function handleUpdateProfile(e: FormEvent) {
    e.preventDefault();
    if (!authUser || !customer) return;
    setSavingProfile(true);
    setProfileNotice('');
    const rawPhone = editPhone.trim();
    const normalizedPhone = rawPhone ? normalizeBdPhone(rawPhone) : '';
    if (rawPhone && !normalizedPhone) {
      setProfileNotice(getBdPhoneErrorMessage(lang));
      setSavingProfile(false);
      return;
    }
    try {
      const savedPhone = normalizedPhone || '';
      await updateCustomerProfile(authUser.uid, {
        name: editName || customer.name,
        phone: savedPhone,
        defaultCity: editCity,
        defaultAddress: editAddress,
      });
      setEditPhone(savedPhone);
      onProfileUpdated({
        ...customer,
        name: editName || customer.name,
        phone: savedPhone,
        defaultCity: editCity,
        defaultAddress: editAddress,
      });
      setProfileNotice(lang === 'bn' ? 'প্রোফাইল তথ্য সংরক্ষিত হয়েছে।' : 'Profile details saved.');
    } catch (err) {
      setProfileNotice(err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setSavingProfile(false);
    }
  }

  if (customer && authUser) {
    return (
      <div className="max-w-5xl mx-auto px-6 py-14 space-y-10">
        <SectionReveal>
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-dp-ink/12">
            <div className="flex items-center gap-4">
              {authUser.photoURL ? (
                <img
                  src={authUser.photoURL}
                  alt={customer.name}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full border border-dp-accent object-cover"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-dp-ink border border-dp-accent flex items-center justify-center text-dp-accent-dark">
                  <UserIcon className="w-5 h-5" />
                </div>
              )}
              <div>
                <div className="text-[11px] uppercase tracking-[0.2em] text-dp-accent-deep font-sans-ui font-semibold">
                  {t(lang, 'customerPortal')}
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-semibold text-dp-ink">
                  {customer.name}
                </h1>
                <p className="text-xs text-dp-ink-soft font-mono-num mt-0.5">
                  {customer.email} · {customer.phone || '—'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="atelier-btn-secondary px-4 py-2 text-xs flex items-center gap-2"
            >
              <LogOut className="w-3.5 h-3.5 text-dp-accent-deep" />
              <span>{t(lang, 'logout')}</span>
            </button>
          </div>
        </SectionReveal>

        {/* Dynamic CMS-Driven Loyalty Checkpoints Progress Bar (strictly realized paid-and-delivered spend) */}
        {(() => {
          const loyalty = cms?.loyaltySettings;
          if (!loyalty || !loyalty.enabled || !Array.isArray(loyalty.tiers) || loyalty.tiers.length === 0) {
            return null;
          }
          const tiers = [...loyalty.tiers]
            .filter((t) => Number.isFinite(Number(t.minSpendBDT)) && Number(t.minSpendBDT) >= 0)
            .sort((a, b) => Number(a.minSpendBDT) - Number(b.minSpendBDT));
          if (tiers.length === 0) return null;

          const resetMs = customer.loyaltyResetAt ? Date.parse(customer.loyaltyResetAt) : NaN;
          const qualifiedSpend = Math.round(
            customerOrders
              .filter((o) => {
                if (!isOrderRealizedPaidAndDelivered(o)) return false;
                if (Number.isFinite(resetMs)) {
                  const createdMs = Date.parse(o.createdAt);
                  return Number.isFinite(createdMs) && createdMs > resetMs;
                }
                return true;
              })
              .reduce((sum, o) => sum + Math.max(0, Number(o.totalBDT) || 0), 0)
          );

          const unlockedTier = [...tiers]
            .filter((t) => Number(t.discountPercent) > 0 && qualifiedSpend >= Number(t.minSpendBDT))
            .sort((a, b) => Number(b.discountPercent) - Number(a.discountPercent))[0] || null;
          const nextTier = tiers.find((t) => Number(t.minSpendBDT) > qualifiedSpend) || null;
          const maxGoal = Math.max(1, Number(tiers[tiers.length - 1].minSpendBDT) || 1);
          const pct = Math.min(100, Math.max(0, Math.round((qualifiedSpend / maxGoal) * 100)));
          const activeVoucherPct = Math.max(0, Number(customer.activeLoyaltyDiscountPercent || 0));

          return (
            <SectionReveal delay={0.02}>
              <div className="atelier-panel p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold">
                      {lang === 'bn' ? 'লয়্যালটি রিওয়ার্ড প্রগ্রেস' : 'Loyalty Rewards'}
                    </div>
                    <div className="font-display text-lg font-semibold text-dp-ink">
                      {unlockedTier
                        ? lang === 'bn'
                          ? unlockedTier.nameBn || unlockedTier.nameEn
                          : unlockedTier.nameEn
                        : lang === 'bn'
                          ? 'পেইড ও ডেলিভারড খরচে আনলক হবে'
                          : 'Unlocks on paid & delivered orders'}
                    </div>
                    {customer.loyaltyResetAt && (
                      <p className="text-[11px] text-dp-ink-soft font-mono-num">
                        {lang === 'bn' ? 'নতুন চক্র শুরু:' : 'Cycle started:'}{' '}
                        {new Date(customer.loyaltyResetAt).toLocaleDateString()}
                      </p>
                    )}
                  </div>
                  <div className="text-right space-y-1">
                    <div className="font-mono-num text-base font-semibold text-dp-ink tabular-nums">
                      {formatBDT(qualifiedSpend, lang)}
                    </div>
                    <div className="text-[11px] text-dp-ink-soft font-mono-num tabular-nums">
                      {nextTier
                        ? lang === 'bn'
                          ? `${nextTier.nameBn || nextTier.nameEn} (${nextTier.discountPercent}%) পেতে আর ${formatBDT(Math.max(0, Number(nextTier.minSpendBDT) - qualifiedSpend), lang)}`
                          : `${formatBDT(Math.max(0, Number(nextTier.minSpendBDT) - qualifiedSpend), lang)} to ${nextTier.nameEn} (${nextTier.discountPercent}%)`
                        : lang === 'bn'
                          ? 'সর্বোচ্চ রিওয়ার্ড স্তরে পৌঁছেছেন'
                          : 'Highest loyalty tier reached'}
                    </div>
                  </div>
                </div>

                <div
                  className="h-2.5 w-full rounded-full bg-dp-paper-muted border border-dp-ink/10 overflow-hidden"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={lang === 'bn' ? 'লয়্যালটি অগ্রগতি' : 'Loyalty progress'}
                >
                  <div
                    className="h-full rounded-full bg-dp-accent transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-dp-ink-soft">
                  <div className="flex flex-wrap gap-2">
                    {tiers.map((tier, idx) => {
                      const reached = qualifiedSpend >= Number(tier.minSpendBDT);
                      return (
                        <span
                          key={tier.id || `${tier.nameEn}-${idx}`}
                          className={`px-2 py-0.5 rounded border font-mono-num tabular-nums ${
                            reached
                              ? 'border-dp-accent/50 bg-dp-accent/12 text-dp-ink font-semibold'
                              : 'border-dp-ink/12 bg-dp-paper-muted text-dp-ink-soft'
                          }`}
                        >
                          {lang === 'bn' ? tier.nameBn || tier.nameEn : tier.nameEn}:{' '}
                          {formatBDT(Number(tier.minSpendBDT), lang)} ({tier.discountPercent}%)
                        </span>
                      );
                    })}
                  </div>

                  {activeVoucherPct > 0 ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-dp-accent bg-dp-accent/15 text-dp-ink font-semibold">
                      <Ticket className="w-3.5 h-3.5 text-dp-accent-deep" />
                      <span>
                        {lang === 'bn'
                          ? `সক্রিয় ভাউচার: ${activeVoucherPct}% ছাড়`
                          : `Active Voucher: ${activeVoucherPct}% Off`}
                      </span>
                    </span>
                  ) : (
                    unlockedTier && (
                      <button
                        type="button"
                        disabled={redeemingLoyalty}
                        onClick={() => void handleRedeemLoyalty()}
                        className="atelier-btn-primary px-4 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Ticket className="w-3.5 h-3.5" />
                        <span>
                          {redeemingLoyalty
                            ? '...'
                            : lang === 'bn'
                              ? `রিডিম করুন (${unlockedTier.discountPercent}% ছাড়)`
                              : `Redeem ${unlockedTier.discountPercent}% Discount`}
                        </span>
                      </button>
                    )
                  )}
                </div>

                {loyaltyError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {loyaltyError}
                  </div>
                )}
                {loyaltyNotice && (
                  <div className="p-2.5 rounded-lg bg-dp-accent/15 border border-dp-accent/40 text-xs text-dp-ink">
                    {loyaltyNotice}
                  </div>
                )}
              </div>
            </SectionReveal>
          );
        })()}

        {passwordRecoveryActive && (
          <SectionReveal>
            <form
              onSubmit={handleCompletePasswordRecovery}
              className="atelier-panel border-dp-accent/50 p-6 space-y-4 atelier-card-shadow"
            >
              <h2 className="font-display text-xl font-semibold text-dp-ink">
                {lang === 'bn' ? 'নতুন পাসওয়ার্ড সেট করুন' : 'Complete Password Reset'}
              </h2>
              {recoveryError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-300 text-xs text-red-800">
                  {recoveryError}
                </div>
              )}
              {recoveryNotice && (
                <div className="p-3 rounded-lg bg-dp-accent/15 border border-dp-accent/45 text-xs text-dp-ink">
                  {recoveryNotice}
                </div>
              )}
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newRecoveryPassword}
                  onChange={(e) => setNewRecoveryPassword(e.target.value)}
                  placeholder={lang === 'bn' ? 'নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)' : 'New password (min 6 chars)'}
                  className="atelier-input text-xs py-2 flex-1"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="atelier-btn-primary px-5 py-2 text-xs disabled:opacity-50"
                >
                  {lang === 'bn' ? 'পাসওয়ার্ড আপডেট' : 'Update Password'}
                </button>
              </div>
            </form>
          </SectionReveal>
        )}

        {/* Profile Management */}
        <SectionReveal delay={0.04}>
          <form
            onSubmit={handleUpdateProfile}
            className="atelier-panel p-6 sm:p-7 space-y-5 atelier-card-shadow"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dp-ink/10 pb-3">
              <h2 className="font-display text-xl font-semibold text-dp-ink">
                {lang === 'bn' ? 'ডেলিভারি প্রোফাইল ও ঠিকানা' : 'Saved Delivery Profile'}
              </h2>
              {profileNotice && <span className="text-xs text-dp-accent-deep font-medium">{profileNotice}</span>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              <div>
                <label className="block text-xs text-dp-ink-soft mb-1.5" htmlFor="prof-name">
                  {t(lang, 'fullName')}
                </label>
                <input
                  id="prof-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="atelier-input"
                />
              </div>
              <div>
                <label className="block text-xs text-dp-ink-soft mb-1.5" htmlFor="prof-phone">
                  {t(lang, 'phone')}
                </label>
                <input
                  id="prof-phone"
                  inputMode="tel"
                  value={editPhone}
                  placeholder="01XXXXXXXXX / 8801... / +8801..."
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="atelier-input font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs text-dp-ink-soft mb-1.5" htmlFor="prof-city">
                  {t(lang, 'city')}
                </label>
                <input
                  id="prof-city"
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  className="atelier-input"
                />
              </div>
              <div>
                <label className="block text-xs text-dp-ink-soft mb-1.5" htmlFor="prof-addr">
                  {t(lang, 'address')}
                </label>
                <input
                  id="prof-addr"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="atelier-input"
                />
              </div>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingProfile}
                className="atelier-btn-primary px-5 py-2.5 text-xs flex items-center gap-2 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'প্রোফাইল আপডেট করুন' : 'Save Profile'}</span>
              </button>
            </div>
          </form>
        </SectionReveal>

        {/* Synced Wishlist Section */}
        {wishlistProducts.length > 0 && (
          <SectionReveal delay={0.07}>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-2xl font-semibold text-dp-ink flex items-center gap-2.5">
                  <Heart className="w-5 h-5 text-dp-accent-deep" />
                  <span>{t(lang, 'wishlistTitle')}</span>
                </h2>
                <span className="font-mono-num text-xs text-dp-ink-soft">
                  {wishlistProducts.length}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {wishlistProducts.map((item) => (
                  <div
                    key={item.id}
                    className="atelier-panel p-4 flex gap-3.5 items-center justify-between"
                  >
                    <div
                      className="flex gap-3 items-center min-w-0 cursor-pointer"
                      onClick={() => onOpenProduct?.(item)}
                    >
                      <MediaImage
                        src={item.images[0]}
                        alt={lang === 'bn' ? item.titleBn : item.titleEn}
                        aspectClass="w-16 h-20 rounded-lg shrink-0"
                        surface="ivory"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-dp-ink truncate">
                          {lang === 'bn' ? item.titleBn : item.titleEn}
                        </div>
                        <div className="font-mono-num text-xs font-semibold text-dp-accent-deep mt-1">
                          {formatBDT(item.priceBDT, lang)}
                        </div>
                      </div>
                    </div>
                    {onToggleWishlist && (
                      <button
                        type="button"
                        onClick={() => onToggleWishlist(item.id)}
                        aria-label={t(lang, 'removeFromWishlist')}
                        className="text-xs text-dp-ink-soft hover:text-red-700 px-2 py-1 shrink-0"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </SectionReveal>
        )}

        {/* Single-Row Purchase History Summary Table + A4 Preview + Local Soft-Hide */}
        <SectionReveal delay={0.1}>
          {(() => {
            const visibleOrders = customerOrders.filter(
              (o) => !hiddenOrderNums.includes(o.orderNumber)
            );
            const hiddenCount = customerOrders.length - visibleOrders.length;
            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-2xl font-semibold text-dp-ink flex items-center gap-2.5">
                    <Package className="w-5 h-5 text-dp-accent-deep" />
                    <span>{t(lang, 'trackOrders')}</span>
                  </h2>
                  <div className="flex items-center gap-3 text-xs">
                    {hiddenCount > 0 && (
                      <button
                        type="button"
                        onClick={() => persistHiddenOrders([])}
                        className="inline-flex items-center gap-1 text-dp-accent-deep hover:underline font-medium"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'bn'
                            ? `লুকানো অর্ডার ফিরিয়ে আনুন (${hiddenCount})`
                            : `Restore hidden (${hiddenCount})`}
                        </span>
                      </button>
                    )}
                    <span className="font-mono-num text-dp-ink-soft">
                      {visibleOrders.length} {lang === 'bn' ? 'অর্ডার' : 'orders'}
                    </span>
                  </div>
                </div>

                {invoiceError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-300 text-xs text-red-800">
                    {invoiceError}
                  </div>
                )}

                {visibleOrders.length === 0 ? (
                  <div className="p-10 atelier-panel text-center text-sm text-dp-ink-soft">
                    {lang === 'bn'
                      ? 'প্রদর্শনের মতো কোনো অর্ডার নেই।'
                      : 'No orders currently visible in your history.'}
                  </div>
                ) : (
                  <div className="atelier-panel overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-dp-paper-muted border-b border-dp-ink/12 font-sans-ui text-[11px] uppercase tracking-wider text-dp-ink-soft">
                            <th className="text-left px-4 py-3 align-middle whitespace-nowrap font-semibold">
                              {lang === 'bn' ? 'অর্ডার #' : 'Order #'}
                            </th>
                            <th className="text-left px-4 py-3 align-middle whitespace-nowrap font-semibold">
                              {lang === 'bn' ? 'তারিখ' : 'Date'}
                            </th>
                            <th className="text-left px-4 py-3 align-middle font-semibold">
                              {lang === 'bn' ? 'পণ্য' : 'Items'}
                            </th>
                            <th className="text-left px-4 py-3 align-middle whitespace-nowrap font-semibold">
                              {lang === 'bn' ? 'স্ট্যাটাস' : 'Status'}
                            </th>
                            <th className="text-right px-4 py-3 align-middle whitespace-nowrap font-semibold">
                              {lang === 'bn' ? 'মোট' : 'Total'}
                            </th>
                            <th className="text-right px-4 py-3 align-middle whitespace-nowrap font-semibold">
                              {lang === 'bn' ? 'অ্যাকশন' : 'Actions'}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-dp-ink/10">
                          {visibleOrders.map((ord) => (
                            <tr key={ord.id} className="hover:bg-dp-paper-muted/45 transition-colors">
                              <td className="px-4 py-3 align-middle font-mono-num font-semibold text-dp-ink whitespace-nowrap">
                                {ord.orderNumber}
                              </td>
                              <td className="px-4 py-3 align-middle font-mono-num text-dp-ink-soft whitespace-nowrap">
                                {new Date(ord.createdAt).toLocaleDateString()}
                              </td>
                              <td className="px-4 py-3 align-middle text-dp-ink max-w-[240px]">
                                <div className="truncate">
                                  {ord.items
                                    .map(
                                      (it) =>
                                        `${lang === 'bn' ? it.titleBn || it.titleEn : it.titleEn} ×${it.quantity}`
                                    )
                                    .join(', ')}
                                </div>
                              </td>
                              <td className="px-4 py-3 align-middle whitespace-nowrap">
                                <span className="uppercase tracking-wider text-[10px] font-semibold text-dp-ink border border-dp-ink/15 px-2 py-0.5 rounded bg-dp-paper-muted">
                                  {ord.status}
                                </span>
                              </td>
                              <td className="px-4 py-3 align-middle text-right font-mono-num tabular-nums font-semibold text-dp-ink whitespace-nowrap">
                                {formatBDT(ord.totalBDT, lang)}
                              </td>
                              <td className="px-4 py-3 align-middle text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setInvoicePreviewOrder(ord)}
                                    className="atelier-btn-secondary px-2.5 py-1 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <Eye className="w-3 h-3 text-dp-accent-deep" />
                                    <span>{lang === 'bn' ? 'ইনভয়েস' : 'Invoice'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={downloadingOrderNum === ord.orderNumber}
                                    onClick={() => {
                                      setDownloadingOrderNum(ord.orderNumber);
                                      setInvoiceError('');
                                      void downloadOrderInvoicePdf({
                                        orderNumber: ord.orderNumber,
                                        phone: ord.customerPhone || customer.phone,
                                        mockOrder: ord,
                                      })
                                        .catch((err) =>
                                          setInvoiceError(
                                            err instanceof Error
                                              ? err.message
                                              : 'Unable to download PDF invoice.'
                                          )
                                        )
                                        .finally(() => setDownloadingOrderNum(null));
                                    }}
                                    className="atelier-btn-secondary px-2.5 py-1 text-[11px] inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                                  >
                                    <Download className="w-3 h-3 text-dp-accent-deep" />
                                    <span>{downloadingOrderNum === ord.orderNumber ? '...' : 'PDF'}</span>
                                  </button>
                                  {ord.paymentProofPath && (
                                    <button
                                      type="button"
                                      disabled={loadingProofOrderNum === ord.orderNumber}
                                      onClick={() => void handleToggleCustomerProof(ord)}
                                      className="atelier-btn-secondary px-2.5 py-1 text-[11px] whitespace-nowrap disabled:opacity-50"
                                    >
                                      {proofPreview?.orderNumber === ord.orderNumber
                                        ? lang === 'bn'
                                          ? 'রিসিট লুকান'
                                          : 'Hide Receipt'
                                        : lang === 'bn'
                                          ? 'রিসিট'
                                          : 'Receipt'}
                                    </button>
                                  )}
                                  {confirmHideOrderNum === ord.orderNumber ? (
                                    <span className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          persistHiddenOrders([...hiddenOrderNums, ord.orderNumber]);
                                          setConfirmHideOrderNum(null);
                                        }}
                                        className="px-2 py-1 rounded bg-red-700 text-white text-[10px] font-semibold"
                                      >
                                        {lang === 'bn' ? 'নিশ্চিত' : 'Confirm'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmHideOrderNum(null)}
                                        className="px-2 py-1 rounded border border-dp-ink/20 text-[10px]"
                                      >
                                        {lang === 'bn' ? 'না' : 'Cancel'}
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmHideOrderNum(ord.orderNumber)}
                                      aria-label={lang === 'bn' ? 'তালিকা থেকে লুকান' : 'Hide from list'}
                                      title={lang === 'bn' ? 'তালিকা থেকে লুকান (মুছবে না)' : 'Hide from list (soft hide)'}
                                      className="p-1.5 rounded border border-dp-ink/15 text-dp-ink-soft hover:text-red-700 hover:border-red-300 transition-colors"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {proofPreview && (
                      <div className="p-4 border-t border-dp-ink/10 bg-dp-paper-muted space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-dp-ink">
                            {lang === 'bn'
                              ? `পেমেন্ট রিসিট · ${proofPreview.orderNumber}`
                              : `Payment Receipt · ${proofPreview.orderNumber}`}
                          </span>
                          <button
                            type="button"
                            onClick={closeCustomerProofPreview}
                            className="atelier-btn-secondary px-2 py-0.5 text-[11px] inline-flex items-center gap-1"
                          >
                            <X className="w-3 h-3" />
                            <span>{lang === 'bn' ? 'বন্ধ করুন' : 'Close'}</span>
                          </button>
                        </div>
                        <img
                          src={proofPreview.objectUrl}
                          alt={`Payment receipt for ${proofPreview.orderNumber}`}
                          className="max-h-72 rounded border border-dp-ink/15 object-contain bg-white"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Order Timelines for most recent active order */}
                {visibleOrders[0] && (
                  <div className="atelier-panel p-4 sm:p-5 space-y-3">
                    <div className="text-xs font-semibold text-dp-ink">
                      {lang === 'bn' ? 'সর্বশেষ অর্ডারের অগ্রগতি:' : 'Latest Order Status:'}{' '}
                      <span className="font-mono-num text-dp-accent-deep">
                        {visibleOrders[0].orderNumber}
                      </span>
                    </div>
                    <OrderStatusTimeline
                      status={visibleOrders[0].status}
                      lang={lang}
                      surface="ivory"
                    />
                  </div>
                )}
              </div>
            );
          })()}
        </SectionReveal>

        {/* Lightweight localStorage-only mini-games */}
        <SectionReveal delay={0.12}>
          <CustomerMiniGames lang={lang} />
        </SectionReveal>

        {/* A4 Invoice Preview Modal (+ Print) */}
        {invoicePreviewOrder && (
          <div
            className="print-modal-wrapper fixed inset-0 z-[100] bg-dp-ink/75 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label={`Invoice ${invoicePreviewOrder.orderNumber}`}
            onClick={() => setInvoicePreviewOrder(null)}
          >
            <div
              className="w-full max-w-[820px] space-y-3 my-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-dp-paper-elevated px-4 py-2.5 rounded-xl border border-dp-ink/15">
                <span className="text-xs font-semibold text-dp-ink font-mono-num">
                  {invoicePreviewOrder.invoiceNumber || `INV-${invoicePreviewOrder.orderNumber}`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrintPreviewInvoice}
                    className="atelier-btn-primary px-3.5 py-1.5 text-xs inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'প্রিন্ট করুন' : 'Print A4'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoicePreviewOrder(null)}
                    aria-label="Close invoice preview"
                    className="atelier-btn-secondary p-1.5"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <CommercialInvoiceCard
                order={invoicePreviewOrder}
                lang={lang}
                brand={{
                  brandName: cms?.brandNameEn || 'DP FASHION',
                  tagline: cms?.taglineEn || 'New Digital Point',
                  contactPhone: cms?.pages?.contactPhone,
                  contactEmail: cms?.pages?.contactEmail,
                  contactAddress: cms?.pages?.contactAddressEn,
                }}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16 pb-28 sm:pb-16">
      <SectionReveal>
        <div className="atelier-panel overflow-hidden grid grid-cols-1 md:grid-cols-12 atelier-card-shadow">
          {/* Left Editorial Split Panel featuring DP Fashion's exact crest logo */}
          <div className="md:col-span-5 bg-dp-ink text-dp-on-dark p-7 sm:p-9 flex flex-col justify-between gap-8">
            <div className="space-y-5">
              <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-dp-accent-dark bg-dp-paper shadow-lg">
                <img
                  src={dpCrestLogo}
                  alt="DP Fashion Crest"
                  className="w-full h-full object-cover object-center"
                />
              </div>
              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-[0.2em] text-dp-accent-dark font-sans-ui font-semibold">
                  {cms?.brandNameEn || 'DP FASHION'}
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold leading-snug">
                  {lang === 'bn' ? 'আপনার ব্যক্তিগত ফ্যাশন অ্যাকাউন্ট' : 'Your Personal Atelier Account'}
                </h2>
                <p className="text-xs text-dp-on-dark/75 leading-relaxed">
                  {lang === 'bn'
                    ? 'অর্ডার ট্র্যাকিং, লয়্যালটি রিওয়ার্ড ভাউচার, উইশলিস্ট ও A4 ইনভয়েস এক জায়গায় পান।'
                    : 'Track orders, unlock loyalty vouchers, sync your wishlist, and download official A4 invoices.'}
                </p>
              </div>
            </div>
            <div className="text-[11px] text-dp-on-dark/60 border-t border-dp-on-dark/12 pt-4">
              {lang === 'bn'
                ? 'গেস্ট চেকআউটও সর্বদা চালু আছে।'
                : 'Guest checkout stays open for Cash on Delivery.'}
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="md:col-span-7 p-7 sm:p-9 space-y-6">
            <div className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-[0.2em] text-dp-accent-deep font-sans-ui font-semibold">
                {t(lang, 'customerPortal')}
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-dp-ink">
                {t(lang, 'customerLogin')}
              </h1>
              <p className="text-xs text-dp-ink-soft leading-relaxed">
                {lang === 'bn'
                  ? 'ক্রেতাদের অর্ডার ইতিহাস, উইশলিস্ট, ডেলিভারি ঠিকানা এবং দ্রুত চেকআউটের জন্য Google বা ইমেইল দিয়ে সাইন-ইন করুন।'
                  : 'Sign in with Google or email to sync wishlist items, saved delivery details, and order history.'}
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-300 text-xs text-red-800">
                {error}
              </div>
            )}
            {notice && (
              <div className="p-3 rounded-lg bg-dp-accent/15 border border-dp-accent/45 text-xs text-dp-ink">
                {notice}
              </div>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleSignIn}
              className="atelier-btn-primary w-full py-3.5 px-5 text-sm flex items-center justify-center gap-2.5 disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {loading
                  ? '...'
                  : lang === 'bn'
                    ? 'Google দিয়ে সাইন-ইন / রেজিস্টার করুন'
                    : 'Continue with Google'}
              </span>
            </button>

            {emailMode === 'none' ? (
              <button
                type="button"
                onClick={() => setEmailMode('login')}
                className="w-full text-center text-xs text-dp-ink-soft hover:text-dp-ink underline transition-colors"
              >
                {lang === 'bn' ? 'অথবা ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন' : 'Or sign in with Email & Password'}
              </button>
            ) : (
              <form
                onSubmit={handleEmailAuth}
                className="p-4 rounded-lg bg-dp-paper-muted border border-dp-ink/12 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-dp-accent-deep font-semibold">
                  <span>
                    {emailMode === 'signup'
                      ? 'Create Account'
                      : emailMode === 'forgot'
                        ? 'Reset Password'
                        : 'Email Sign-In'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setEmailMode(emailMode === 'signup' ? 'login' : 'signup');
                    }}
                    className="text-dp-ink-soft hover:text-dp-ink underline normal-case"
                  >
                    {emailMode === 'signup' ? 'Switch to Sign-In' : 'New client? Register'}
                  </button>
                </div>
                {emailMode === 'signup' && (
                  <input
                    required
                    placeholder={t(lang, 'fullName')}
                    value={authFullName}
                    onChange={(e) => setAuthFullName(e.target.value)}
                    className="atelier-input py-2"
                  />
                )}
                <input
                  type="email"
                  required
                  placeholder="Email"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  className="atelier-input py-2"
                />
                {emailMode !== 'forgot' && (
                  <div className="relative">
                    <input
                      type={showAuthPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      placeholder="Password"
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      className="atelier-input py-2 pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAuthPassword((v) => !v)}
                      aria-label={showAuthPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-dp-ink-soft hover:text-dp-ink p-1"
                    >
                      {showAuthPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                )}
              <button
                type="submit"
                disabled={loading}
                className="atelier-btn-secondary w-full py-2.5 text-xs"
              >
                {emailMode === 'signup'
                  ? 'Create Supabase Account'
                  : emailMode === 'forgot'
                    ? 'Send Password Reset Email'
                    : 'Sign In'}
              </button>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setNotice('');
                    setEmailMode(emailMode === 'forgot' ? 'login' : 'forgot');
                  }}
                  className="text-dp-ink-soft hover:text-dp-ink underline"
                >
                  {emailMode === 'forgot'
                    ? lang === 'bn'
                      ? 'লগইনে ফিরুন'
                      : 'Back to Sign-In'
                    : lang === 'bn'
                      ? 'পাসওয়ার্ড ভুলে গেছেন?'
                      : 'Forgot Password?'}
                </button>
                {canResendConfirmation && authEmail.trim() && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleResendConfirmation}
                    className="text-dp-accent-deep hover:underline disabled:opacity-50"
                  >
                    {lang === 'bn' ? 'ভেরিফিকেশন ইমেইল আবার পাঠান' : 'Resend Confirmation'}
                  </button>
                )}
              </div>
            </form>
          )}

          {/* TODO: REMOVE BEFORE PRODUCTION — Local Test Mode Customer Sign-In */}
          {isLocalMockModeEnabled() && (
            <button
              type="button"
              onClick={() => {
                setError('');
                setMockSessionRole('customer');
              }}
              className="w-full py-3.5 px-4 rounded-full text-xs font-medium flex items-center justify-center gap-2 bg-dp-ink text-dp-on-dark hover:bg-dp-ink/90 border border-dp-accent-dark/45 transition-colors"
            >
              <UserIcon className="w-4 h-4 text-dp-accent-dark" />
              <span>
                {lang === 'bn'
                  ? 'গেস্ট / ডেমো ক্রেতা মোড (পাসওয়ার্ড প্রয়োজন নেই)'
                  : 'Enter Guest / Demo Customer Mode (No Password Needed)'}
              </span>
            </button>
          )}

            <div className="p-3.5 rounded-lg bg-dp-paper-muted border border-dp-ink/10 text-[11px] text-dp-ink-soft leading-relaxed">
              {lang === 'bn'
                ? 'গেস্ট চেকআউটও সচল আছে — অ্যাকাউন্ট ছাড়াই যেকোনো পণ্য সরাসরি অর্ডার করা যাবে।'
                : 'Guest checkout is always open — you can also place Cash on Delivery orders without signing in.'}
            </div>
          </div>
        </div>
      </SectionReveal>
    </div>
  );
}
