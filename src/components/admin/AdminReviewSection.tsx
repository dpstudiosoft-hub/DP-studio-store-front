import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  MessageSquareWarning,
  PackageX,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  formatBDT,
  getTotalProductStock,
  type Language,
  type Order,
  type OrderStatus,
  type PaymentVerificationStatus,
  type Product,
  type SupportTicket,
} from '../../lib/commerce';
import { getActiveBearerToken } from '../../lib/supabaseService';
import { toReadableErrorMessage } from '../../lib/readableError';

export interface CustomerRiskFlagEntry {
  customerKey: string;
  flag: 'green' | 'yellow' | 'red';
  note: string;
  updatedBy?: string | null;
  updatedAt?: string;
}

interface AdminReviewSectionProps {
  lang: Language;
  orders: Order[];
  products: Product[];
  supportTickets: SupportTicket[];
  onOrderUpdate: (
    order: Order,
    patch: {
      status?: OrderStatus;
      paymentVerificationStatus?: PaymentVerificationStatus;
      paymentRejectionReason?: string;
      reviewRequired?: boolean;
      reviewAction?: string;
    }
  ) => Promise<void>;
  onTicketStatus: (ticketId: string, status: SupportTicket['status']) => Promise<void>;
  onOpenOrderInspector: (order: Order) => void;
  onRestockProduct?: (product: Product) => void;
  onError: (msg: string) => void;
}

export function AdminReviewSection({
  lang,
  orders,
  products,
  supportTickets,
  onOrderUpdate,
  onTicketStatus,
  onOpenOrderInspector,
  onRestockProduct,
  onError,
}: AdminReviewSectionProps) {
  const [riskFlags, setRiskFlags] = useState<CustomerRiskFlagEntry[]>([]);
  const [loadingFlags, setLoadingFlags] = useState(false);
  const [flagKeyInput, setFlagKeyInput] = useState('');
  const [flagLevel, setFlagLevel] = useState<'green' | 'yellow' | 'red'>('yellow');
  const [flagNote, setFlagNote] = useState('');
  const [savingFlag, setSavingFlag] = useState(false);
  const [migrationHint, setMigrationHint] = useState(false);

  async function loadRiskFlags() {
    setLoadingFlags(true);
    try {
      const token = await getActiveBearerToken();
      if (!token) return;
      const res = await fetch('/api/admin/customers/risk-flag', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        flags?: CustomerRiskFlagEntry[];
        migrationPending?: boolean;
      };
      if (data.migrationPending) setMigrationHint(true);
      if (Array.isArray(data.flags)) setRiskFlags(data.flags);
    } catch (err) {
      onError(toReadableErrorMessage(err, 'Failed to load risk flags.'));
    } finally {
      setLoadingFlags(false);
    }
  }

  useEffect(() => {
    void loadRiskFlags();
  }, []);

  async function saveRiskFlag(customerKey: string, flag: 'green' | 'yellow' | 'red', note: string) {
    const cleanKey = customerKey.trim().toLowerCase();
    if (!cleanKey) return;
    setSavingFlag(true);
    try {
      const token = await getActiveBearerToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch('/api/admin/customers/risk-flag', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ customerKey: cleanKey, flag, note: note.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to update risk flag.');
      setFlagKeyInput('');
      setFlagNote('');
      await loadRiskFlags();
    } catch (err) {
      onError(toReadableErrorMessage(err, 'Could not update customer risk flag.'));
    } finally {
      setSavingFlag(false);
    }
  }

  const flaggedOrders = useMemo(
    () => orders.filter((o) => Boolean(o.reviewRequired) && o.status === 'pending'),
    [orders]
  );

  const unverifiedPayments = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.paymentVerificationStatus === 'manual_unverified' && o.status !== 'cancelled'
      ),
    [orders]
  );

  const lowStockProducts = useMemo(
    () =>
      products
        .map((p) => ({ product: p, stock: getTotalProductStock(p) }))
        .filter((x) => x.stock <= 5)
        .sort((a, b) => a.stock - b.stock),
    [products]
  );

  const openTickets = useMemo(
    () => supportTickets.filter((t) => t.status === 'open'),
    [supportTickets]
  );

  const redOrYellowFlags = useMemo(
    () => riskFlags.filter((f) => f.flag === 'red' || f.flag === 'yellow'),
    [riskFlags]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-dp-ink flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-600" />
            <span>{lang === 'bn' ? 'রিভিউ ও অ্যাকশন কিউ' : 'Review & Action Queue'}</span>
          </h2>
          <p className="text-xs text-dp-ink-soft mt-0.5">
            {lang === 'bn'
              ? 'ঝুঁকিপূর্ণ অর্ডার, অমীমাংসিত ম্যানুয়াল পেমেন্ট, লো-স্টক ও ওপেন টিকেট এক নজরে।'
              : 'Isolated queue for flagged orders, unverified manual MFS payments, low-stock items, and open inquiries.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadRiskFlags()}
          disabled={loadingFlags}
          className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingFlags ? 'animate-spin' : ''}`} />
          <span>{lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="atelier-panel dp-tactile-panel p-3.5 border border-red-200/80">
          <div className="text-[11px] text-red-700 font-medium flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'রিভিউ প্রয়োজন অর্ডার' : 'Flagged Orders'}</span>
          </div>
          <div className="font-mono-num text-2xl font-bold text-dp-ink mt-1">
            {flaggedOrders.length}
          </div>
        </div>
        <div className="atelier-panel dp-tactile-panel p-3.5 border border-amber-200/80">
          <div className="text-[11px] text-amber-700 font-medium flex items-center gap-1.5">
            <CreditCard className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'ভেরিফাই বাকি পেমেন্ট' : 'Unverified MFS'}</span>
          </div>
          <div className="font-mono-num text-2xl font-bold text-dp-ink mt-1">
            {unverifiedPayments.length}
          </div>
        </div>
        <div className="atelier-panel dp-tactile-panel p-3.5 border border-dp-ink/12">
          <div className="text-[11px] text-dp-ink-soft font-medium flex items-center gap-1.5">
            <PackageX className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'লো / আউট অব স্টক' : 'Low Stock (<=5)'}</span>
          </div>
          <div className="font-mono-num text-2xl font-bold text-dp-ink mt-1">
            {lowStockProducts.length}
          </div>
        </div>
        <div className="atelier-panel dp-tactile-panel p-3.5 border border-dp-ink/12">
          <div className="text-[11px] text-dp-ink-soft font-medium flex items-center gap-1.5">
            <MessageSquareWarning className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'ওপেন টিকেট' : 'Open Tickets'}</span>
          </div>
          <div className="font-mono-num text-2xl font-bold text-dp-ink mt-1">
            {openTickets.length}
          </div>
        </div>
      </div>

      {/* Flagged / Risk-Isolated Orders Action List (Exact 5 AppX v2.1 Operator Actions) */}
      <div className="atelier-panel p-4 space-y-3 border border-red-200/80">
        <h3 className="text-sm font-semibold text-dp-ink flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-600" />
          <span>
            {lang === 'bn'
              ? 'ফ্ল্যাগড অর্ডার অ্যাকশন কিউ (Pending থেকে আলাদা)'
              : 'Flagged Orders Queue (Excluded from Active Pending)'}
          </span>
        </h3>
        {flaggedOrders.length === 0 ? (
          <div className="text-xs text-dp-ink-soft py-2 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>
              {lang === 'bn'
                ? 'এই মুহূর্তে কোনো রেড-ফ্ল্যাগড অর্ডার অপেক্ষমাণ নেই।'
                : 'No flagged orders require review right now.'}
            </span>
          </div>
        ) : (
          <div className="divide-y divide-dp-ink/10">
            {flaggedOrders.map((ord) => (
              <div key={ord.id} className="py-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-dp-ink flex flex-wrap items-center gap-2">
                      <span>
                        {ord.orderNumber} · {ord.customerName}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-red-50 border border-red-200 text-red-700 text-[10px] font-semibold">
                        {ord.reviewReason || (lang === 'bn' ? 'রিস্ক রিভিউ প্রয়োজন' : 'Risk Review Required')}
                      </span>
                      {ord.reviewAction && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px]">
                          {ord.reviewAction}
                        </span>
                      )}
                    </div>
                    <div className="text-dp-ink-soft font-mono-num">
                      {ord.customerPhone} · {formatBDT(ord.totalBDT, lang)} ·{' '}
                      {ord.paymentMethod.toUpperCase()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenOrderInspector(ord)}
                    className="atelier-btn-secondary px-2.5 py-1 text-[11px]"
                  >
                    {lang === 'bn' ? 'বিস্তারিত' : 'Inspect'}
                  </button>
                </div>

                {/* Exact 5 AppX v2.1 Operator Actions */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void onOrderUpdate(ord, {
                        status: 'pending',
                        reviewRequired: false,
                        reviewAction: 'approve_to_pending',
                      })
                    }
                    className="px-2.5 py-1.5 rounded-md bg-dp-ink text-dp-on-dark text-[11px] font-medium hover:opacity-90"
                  >
                    Approve → Move to Pending
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onOrderUpdate(ord, {
                        reviewRequired: true,
                        reviewAction: 'call_customer_first',
                      })
                    }
                    className="px-2.5 py-1.5 rounded-md border border-amber-300 bg-amber-50 text-amber-900 text-[11px] font-medium hover:bg-amber-100"
                  >
                    Call Customer First
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onOrderUpdate(ord, {
                        reviewRequired: true,
                        reviewAction: 'hold_for_deposit',
                      })
                    }
                    className="px-2.5 py-1.5 rounded-md border border-sky-300 bg-sky-50 text-sky-900 text-[11px] font-medium hover:bg-sky-100"
                  >
                    Hold for Deposit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const key = (ord.customerPhone || ord.customerEmail || '').trim().toLowerCase();
                      if (key) {
                        await saveRiskFlag(key, 'green', `Cleared via review on ${ord.orderNumber}`);
                      }
                      await onOrderUpdate(ord, {
                        status: 'pending',
                        reviewRequired: false,
                        reviewAction: 'mark_safe_and_approve',
                      });
                    }}
                    className="px-2.5 py-1.5 rounded-md bg-emerald-600 text-white text-[11px] font-medium hover:bg-emerald-700"
                  >
                    Mark Safe (Green) &amp; Approve
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onOrderUpdate(ord, {
                        status: 'cancelled',
                        reviewRequired: false,
                        reviewAction: 'rejected',
                        paymentRejectionReason: 'Rejected during risk review',
                      })
                    }
                    className="px-2.5 py-1.5 rounded-md bg-red-600 text-white text-[11px] font-medium hover:bg-red-700"
                  >
                    Reject / Cancel Order
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Unverified Manual MFS Payments */}
      <div className="atelier-panel p-4 space-y-3">
        <h3 className="text-sm font-semibold text-dp-ink flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-dp-accent-deep" />
          <span>
            {lang === 'bn' ? 'ভেরিফিকেশন বাকি ম্যানুয়াল পেমেন্ট' : 'Unverified Manual MFS Payments'}
          </span>
        </h3>
        {unverifiedPayments.length === 0 ? (
          <div className="text-xs text-dp-ink-soft py-2 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>
              {lang === 'bn'
                ? 'কোনো পেন্ডিং ম্যানুয়াল পেমেন্ট নেই।'
                : 'No pending manual payment proofs require review.'}
            </span>
          </div>
        ) : (
          <div className="divide-y divide-dp-ink/10">
            {unverifiedPayments.map((ord) => (
              <div
                key={ord.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-dp-ink">
                    {ord.orderNumber} · {ord.customerName} ({ord.paymentMethod.toUpperCase()})
                  </div>
                  <div className="text-dp-ink-soft">
                    {ord.customerPhone} · {formatBDT(ord.totalBDT, lang)} · TrxID:{' '}
                    <span className="font-mono-num">{ord.paymentReference || 'N/A'}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenOrderInspector(ord)}
                    className="atelier-btn-secondary px-2.5 py-1 text-[11px]"
                  >
                    {lang === 'bn' ? 'রসিদ দেখুন' : 'Inspect Proof'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onOrderUpdate(ord, {
                        status: 'confirmed',
                        paymentVerificationStatus: 'verified',
                      })
                    }
                    className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-medium hover:bg-emerald-700"
                  >
                    {lang === 'bn' ? 'ভেরিফাই ও কনফার্ম' : 'Verify & Confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onOrderUpdate(ord, {
                        status: 'cancelled',
                        paymentVerificationStatus: 'failed',
                        paymentRejectionReason: 'Payment proof rejected',
                      })
                    }
                    className="px-2.5 py-1 rounded-md bg-red-600 text-white text-[11px] font-medium hover:bg-red-700"
                  >
                    {lang === 'bn' ? 'বাতিল' : 'Reject'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Customer Risk Flags Manager */}
      <div className="atelier-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-dp-ink flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-dp-accent-deep" />
            <span>
              {lang === 'bn' ? 'ক্রেতা রিস্ক ফ্ল্যাগ (Green / Yellow / Red)' : 'Customer Risk Flags'}
            </span>
          </h3>
          {migrationHint && (
            <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
              Run migration 20261223015000 to persist flags
            </span>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void saveRiskFlag(flagKeyInput, flagLevel, flagNote);
          }}
          className="grid grid-cols-1 sm:grid-cols-[1fr_130px_1fr_auto] gap-2"
        >
          <input
            type="text"
            value={flagKeyInput}
            onChange={(e) => setFlagKeyInput(e.target.value)}
            placeholder={lang === 'bn' ? 'ফোন (017...) বা ইমেইল' : 'Phone (017...) or email key'}
            className="atelier-input text-xs py-1.5"
            required
          />
          <select
            value={flagLevel}
            onChange={(e) => setFlagLevel(e.target.value as 'green' | 'yellow' | 'red')}
            className="atelier-input text-xs py-1.5"
          >
            <option value="green">Green (Safe)</option>
            <option value="yellow">Yellow (Warning)</option>
            <option value="red">Red (Isolate)</option>
          </select>
          <input
            type="text"
            value={flagNote}
            onChange={(e) => setFlagNote(e.target.value)}
            placeholder={lang === 'bn' ? 'মন্তব্য (ঐচ্ছিক)' : 'Reason / note (optional)'}
            className="atelier-input text-xs py-1.5"
          />
          <button
            type="submit"
            disabled={savingFlag}
            className="atelier-btn-primary px-3 py-1.5 text-xs disabled:opacity-50"
          >
            {savingFlag ? (lang === 'bn' ? 'সেভ হচ্ছে...' : 'Saving...') : lang === 'bn' ? 'সেভ' : 'Save Flag'}
          </button>
        </form>

        {redOrYellowFlags.length > 0 && (
          <div className="divide-y divide-dp-ink/10 pt-1">
            {redOrYellowFlags.map((f) => (
              <div
                key={f.customerKey}
                className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      f.flag === 'red' ? 'bg-red-600' : 'bg-amber-500'
                    }`}
                  />
                  <span className="font-mono-num font-semibold text-dp-ink">{f.customerKey}</span>
                  {f.note && <span className="text-dp-ink-soft">— {f.note}</span>}
                </div>
                <button
                  type="button"
                  onClick={() => void saveRiskFlag(f.customerKey, 'green', 'Cleared after review')}
                  className="text-[11px] px-2 py-0.5 rounded border border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                >
                  {lang === 'bn' ? 'সেফ (Green) করুন' : 'Mark Safe (Green)'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Low Stock & Open Tickets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="atelier-panel p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-dp-ink flex items-center gap-2">
            <PackageX className="w-4 h-4 text-dp-accent-deep" />
            <span>{lang === 'bn' ? 'লো-স্টক প্রোডাক্ট' : 'Low / Out-of-Stock Products'}</span>
          </h3>
          {lowStockProducts.length === 0 ? (
            <p className="text-xs text-dp-ink-soft">
              {lang === 'bn' ? 'সব প্রোডাক্ট পর্যাপ্ত স্টকে আছে।' : 'All products are well stocked.'}
            </p>
          ) : (
            <ul className="divide-y divide-dp-ink/10 text-xs max-h-60 overflow-y-auto">
              {lowStockProducts.map(({ product, stock }) => (
                <li key={product.id} className="py-2 flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-dp-ink flex-1 min-w-0">
                    {lang === 'bn' ? product.titleBn : product.titleEn}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`font-mono-num font-semibold ${
                        stock === 0 ? 'text-red-600' : 'text-amber-700'
                      }`}
                    >
                      {stock} left
                    </span>
                    {onRestockProduct && (
                      <button
                        type="button"
                        onClick={() => onRestockProduct(product)}
                        className="text-[11px] px-2 py-0.5 rounded border border-dp-accent-deep/40 bg-dp-paper-muted text-dp-accent-deep font-medium hover:bg-dp-accent/15"
                      >
                        {lang === 'bn' ? 'রিস্টক' : 'Restock'}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="atelier-panel p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-dp-ink flex items-center gap-2">
            <MessageSquareWarning className="w-4 h-4 text-dp-accent-deep" />
            <span>{lang === 'bn' ? 'ওপেন সাপোর্ট টিকেট' : 'Open Support & Wholesale Tickets'}</span>
          </h3>
          {openTickets.length === 0 ? (
            <p className="text-xs text-dp-ink-soft">
              {lang === 'bn' ? 'কোনো ওপেন টিকেট নেই।' : 'No open support tickets.'}
            </p>
          ) : (
            <ul className="divide-y divide-dp-ink/10 text-xs max-h-60 overflow-y-auto">
              {openTickets.map((tk) => (
                <li key={tk.id} className="py-2 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-dp-ink truncate">
                      {tk.customerName} ({tk.source})
                    </div>
                    <div className="text-dp-ink-soft line-clamp-2">{tk.question}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onTicketStatus(tk.id, 'resolved')}
                    className="shrink-0 text-[11px] px-2 py-1 rounded border border-dp-ink/15 hover:bg-dp-paper-muted"
                  >
                    {lang === 'bn' ? 'সমাধান' : 'Resolve'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
