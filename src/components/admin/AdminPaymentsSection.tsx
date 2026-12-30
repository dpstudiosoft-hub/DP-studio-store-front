import { useEffect, useState, type FormEvent } from 'react';
import { CreditCard, ShieldAlert, ShieldCheck, Wallet } from 'lucide-react';
import type { Language, PaymentMethod, PaymentMethodSetting, SiteCMSConfig } from '../../lib/commerce';
import { fetchGatewayHealthStatus } from '../../lib/supabaseService';

interface AdminPaymentsSectionProps {
  lang: Language;
  cms: SiteCMSConfig;
  setCms: (next: SiteCMSConfig) => void;
  onSaveCms: (e: FormEvent) => Promise<void>;
}

const METHOD_KEYS: { key: PaymentMethod; label: string; hasAccountNumber: boolean }[] = [
  { key: 'cod', label: 'Cash on Delivery (COD)', hasAccountNumber: false },
  { key: 'bkash', label: 'bKash', hasAccountNumber: true },
  { key: 'nagad', label: 'Nagad', hasAccountNumber: true },
  { key: 'rocket', label: 'Rocket (DBBL)', hasAccountNumber: true },
  { key: 'card', label: 'Card / Online Gateway (SSLCommerz / Visa / MC)', hasAccountNumber: true },
];

export function AdminPaymentsSection({
  lang,
  cms,
  setCms,
  onSaveCms,
}: AdminPaymentsSectionProps) {
  const [serverGateway, setServerGateway] = useState<{
    configured: boolean;
    sandbox: boolean;
    baseUrl: string;
  } | null>(null);
  const [directGateways, setDirectGateways] = useState<{
    bkash?: { configured: boolean; sandbox: boolean };
    nagad?: { configured: boolean; sandbox: boolean };
    rocket?: { configured: boolean; sandbox: boolean };
  } | null>(null);
  const [smsStatus, setSmsStatus] = useState<{ configured: boolean; provider: string } | null>(null);

  useEffect(() => {
    let active = true;
    void fetchGatewayHealthStatus().then((h) => {
      if (!active || !h) return;
      if (h.sslcommerz) setServerGateway(h.sslcommerz);
      if ('directGateways' in h && h.directGateways && typeof h.directGateways === 'object') {
        setDirectGateways(h.directGateways as typeof directGateways);
      }
      if ('sms' in h && h.sms && typeof h.sms === 'object') {
        setSmsStatus(h.sms as typeof smsStatus);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  function updateMethod(key: PaymentMethod, patch: Partial<PaymentMethodSetting>) {
    const current = cms.paymentConfig.methods[key];
    const updatedMethod: PaymentMethodSetting = { ...current, ...patch };
    const nextPaymentConfig = {
      ...cms.paymentConfig,
      methods: {
        ...cms.paymentConfig.methods,
        [key]: updatedMethod,
      },
    };
    if (key === 'cod' && patch.enabled !== undefined) {
      nextPaymentConfig.codEnabled = patch.enabled;
    }
    if (key === 'bkash') {
      if (patch.enabled !== undefined) nextPaymentConfig.bkashEnabled = patch.enabled;
      if (patch.accountNumber !== undefined) nextPaymentConfig.bkashNumber = patch.accountNumber;
    }
    if (key === 'nagad') {
      if (patch.enabled !== undefined) nextPaymentConfig.nagadEnabled = patch.enabled;
      if (patch.accountNumber !== undefined) nextPaymentConfig.nagadNumber = patch.accountNumber;
    }
    if (key === 'rocket') {
      if (patch.enabled !== undefined) nextPaymentConfig.rocketEnabled = patch.enabled;
      if (patch.accountNumber !== undefined) nextPaymentConfig.rocketNumber = patch.accountNumber;
    }
    if (key === 'card' && patch.enabled !== undefined) {
      nextPaymentConfig.cardEnabled = patch.enabled;
    }

    setCms({
      ...cms,
      paymentConfig: nextPaymentConfig,
    });
  }

  return (
    <form onSubmit={onSaveCms} className="space-y-4">
      <div className="atelier-panel border-dp-accent/45 p-4 sm:p-5 flex items-start gap-3">
        <ShieldAlert className="w-4 h-4 text-dp-accent-deep shrink-0 mt-0.5" />
        <div className="text-xs text-dp-ink-soft leading-relaxed space-y-1">
          <div className="font-semibold text-sm text-dp-ink">
            {lang === 'bn'
              ? 'পেমেন্ট গেটওয়ে ও ম্যানুয়াল ভেরিফিকেশন নীতি'
              : 'Payment Gateway & Manual Verification Transparency'}
          </div>
          <p>
            {lang === 'bn'
              ? 'কোনো ভুয়া গেটওয়ে ক্রেডেনশিয়াল বা নম্বর এখানে আগে থেকে সেট করা হয়নি। বিকাশ, নগদ ও রকেট নম্বর এখান থেকে সেট করলে চেকআউটে ম্যানুয়াল TrxID ভেরিফিকেশন হিসেবে কাজ করবে। কার্ড বা মার্চেন্ট API পেমেন্টের জন্য সার্ভার এনভায়রনমেন্ট ভেরিয়েবল প্রয়োজন।'
              : 'No placeholder merchant numbers or fake gateway credentials are pre-filled. Configuring bKash, Nagad, or Rocket account numbers enables transparent manual Transaction ID collection at checkout. Live Merchant API verification requires server environment credentials.'}
          </p>
        </div>
      </div>

      <div className="atelier-panel p-4 sm:p-5 space-y-2.5 border-dp-ink/15">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-dp-ink">
            <ShieldCheck className="w-4 h-4 text-dp-accent-deep" />
            <span>SSLCommerz Server Runtime Status</span>
          </div>
          <span
            className={`px-2.5 py-1 rounded text-[11px] font-mono-num font-semibold ${
              serverGateway?.configured
                ? 'bg-dp-ink text-dp-accent-dark border border-dp-ink'
                : 'bg-dp-paper-muted text-dp-accent-deep border border-dp-accent/45'
            }`}
          >
            {serverGateway?.configured
              ? serverGateway.sandbox
                ? 'Configured (Sandbox)'
                : 'Configured (Live)'
              : 'Awaiting Server Env Vars: SSLCZ_STORE_ID, SSLCZ_STORE_PASSWD'}
          </span>
        </div>
        <div className="text-xs text-dp-ink-soft font-mono-num space-y-1.5">
          <div>
            Callbacks: /api/payments/sslcommerz/success · /api/payments/sslcommerz/fail ·
            /api/payments/sslcommerz/cancel · /api/payments/sslcommerz/ipn
          </div>
          <div>
            Direct MFS Callbacks: /api/payments/bkash/callback · /api/payments/nagad/callback ·
            /api/payments/rocket/callback
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {(['bkash', 'nagad', 'rocket'] as const).map((gw) => {
              const st = directGateways?.[gw];
              return (
                <span
                  key={gw}
                  className={`px-2 py-0.5 rounded text-[10px] border ${
                    st?.configured
                      ? 'bg-dp-ink text-dp-accent-dark border-dp-ink'
                      : 'bg-dp-paper-muted text-dp-ink-soft border-dp-ink/15'
                  }`}
                >
                  {gw.toUpperCase()} API:{' '}
                  {st?.configured ? (st.sandbox ? 'Sandbox Ready' : 'Live Ready') : 'Env Vars Unset'}
                </span>
              );
            })}
            <span
              className={`px-2 py-0.5 rounded text-[10px] border ${
                smsStatus?.configured
                  ? 'bg-dp-ink text-dp-accent-dark border-dp-ink'
                  : 'bg-dp-paper-muted text-dp-ink-soft border-dp-ink/15'
              }`}
            >
              SMS: {smsStatus?.configured ? smsStatus.provider.toUpperCase() : 'Env Vars Unset'}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {METHOD_KEYS.map(({ key, label, hasAccountNumber }) => {
          const m = cms.paymentConfig.methods[key];
          return (
            <div
              key={key}
              className={`atelier-panel p-4 sm:p-5 space-y-3.5 transition-colors ${
                m.enabled ? 'border-dp-accent/55' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-3 border-b border-dp-ink/10 pb-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  {key === 'card' ? (
                    <CreditCard className="w-4 h-4 text-dp-accent-deep shrink-0" />
                  ) : (
                    <Wallet className="w-4 h-4 text-dp-accent-deep shrink-0" />
                  )}
                  <h3 className="font-display text-base font-semibold text-dp-ink truncate">
                    {label}
                  </h3>
                </div>
                <label className="flex items-center gap-2 text-xs text-dp-ink cursor-pointer shrink-0 select-none">
                  <input
                    type="checkbox"
                    checked={m.enabled}
                    onChange={(e) => updateMethod(key, { enabled: e.target.checked })}
                    className="accent-dp-accent"
                  />
                  <span className={m.enabled ? 'text-dp-accent-deep font-semibold' : 'text-dp-ink-soft'}>
                    {m.enabled ? 'Enabled' : 'Disabled'}
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-dp-ink-soft mb-1.5">
                    Display Name (BN)
                  </label>
                  <input
                    value={m.displayNameBn}
                    onChange={(e) => updateMethod(key, { displayNameBn: e.target.value })}
                    className="atelier-input text-xs py-2"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-dp-ink-soft mb-1.5">
                    Display Name (EN)
                  </label>
                  <input
                    value={m.displayNameEn}
                    onChange={(e) => updateMethod(key, { displayNameEn: e.target.value })}
                    className="atelier-input text-xs py-2"
                  />
                </div>
              </div>

              {hasAccountNumber && (
                <div>
                  <label className="block text-[11px] text-dp-ink-soft mb-1.5">
                    {key === 'card'
                      ? 'Merchant Store / Gateway Identifier'
                      : `${key.toUpperCase()} Merchant / Personal Number`}
                  </label>
                  <input
                    value={m.accountNumber || ''}
                    onChange={(e) => updateMethod(key, { accountNumber: e.target.value })}
                    placeholder={
                      key === 'card'
                        ? 'Enter SSLCommerz Store ID when ready'
                        : 'Enter verified 01XXXXXXXXX number'
                    }
                    className="atelier-input text-xs py-2 font-mono-num"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-dp-ink-soft mb-1.5">
                    Checkout Instructions (BN)
                  </label>
                  <textarea
                    rows={2}
                    value={m.instructionsBn}
                    onChange={(e) => updateMethod(key, { instructionsBn: e.target.value })}
                    className="atelier-input text-xs py-2"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-dp-ink-soft mb-1.5">
                    Checkout Instructions (EN)
                  </label>
                  <textarea
                    rows={2}
                    value={m.instructionsEn}
                    onChange={(e) => updateMethod(key, { instructionsEn: e.target.value })}
                    className="atelier-input text-xs py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] text-dp-ink-soft mb-1.5">
                    Integration Mode
                  </label>
                  <select
                    value={m.integrationMode}
                    onChange={(e) => {
                      const mode = e.target.value as 'manual' | 'merchant_api';
                      updateMethod(key, {
                        integrationMode: mode,
                        apiConnectionStatus: mode === 'manual' ? 'manual_only' : 'not_configured',
                      });
                    }}
                    className="atelier-input text-xs py-2"
                  >
                    <option value="manual">Manual Payment / COD</option>
                    <option value="merchant_api">Merchant API (External)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-dp-ink-soft mb-1.5">Environment</label>
                  <select
                    value={m.environmentMode}
                    onChange={(e) =>
                      updateMethod(key, { environmentMode: e.target.value as 'test' | 'live' })
                    }
                    className="atelier-input text-xs py-2"
                  >
                    <option value="test">Test / Sandbox</option>
                    <option value="live">Live Production</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-dp-ink-soft mb-1.5">API Status</label>
                  <div className="px-3 py-2 rounded-lg bg-dp-paper-muted border border-dp-ink/12 text-[11px] font-mono-num text-dp-accent-deep truncate">
                    {m.apiConnectionStatus}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex justify-end">
        <button type="submit" className="atelier-btn-primary px-6 py-3 text-sm">
          {lang === 'bn' ? 'পেমেন্ট সেটিংস সংরক্ষণ করুন' : 'Save Payment Configuration'}
        </button>
      </div>
    </form>
  );
}
