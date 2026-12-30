import { useEffect, useState } from 'react';
import { BadgeCheck, Download, Eye, Mail, Printer, RotateCcw, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import {
  ALLOWED_ORDER_TRANSITIONS,
  formatBDT,
  type CustomerPublic,
  type DailySettlementSummary,
  type EmailLogRecord,
  type Language,
  type Order,
  type OrderHistoryCounts,
  type OrderStatus,
  type OrderStatusCounts,
  type PaymentVerificationStatus,
  type SiteCMSConfig,
  type SupportTicket,
} from '../../lib/commerce';
import {
  downloadOrderInvoicePdf,
  fetchOrderPaymentProofObjectUrl,
} from '../../lib/supabaseService';
import { CommercialInvoiceCard } from '../CommercialInvoiceCard';
import { OrderStatusTimeline } from '../OrderStatusTimeline';
import { normalizeBdPhoneDigits } from '../../lib/phone';

interface AdminOrdersSectionProps {
  lang: Language;
  cms?: SiteCMSConfig | null;
  totalRevenue: number;
  totalOrdersCount: number;
  productsCount: number;
  lowStockCount: number;
  totalCustomersCount: number;
  ticketsTotal: number;
  orders: Order[];
  ordersPage: number;
  ordersTotal: number;
  ordersStatusFilter: string;
  statusCounts?: OrderStatusCounts;
  historyCounts?: OrderHistoryCounts;
  dailySettlement?: DailySettlementSummary;
  setOrdersStatusFilter: (val: string) => void;
  ordersSearch: string;
  setOrdersSearch: (val: string) => void;
  loadOrdersPage: (page: number, status?: string, search?: string) => Promise<void>;
  handleExportOrdersCsv: () => void;
  exportingAllOrders: boolean;
  handleExportAllOrdersCsv: () => Promise<void>;
  handleOrderUpdate: (
    order: Order,
    patch: {
      status?: OrderStatus;
      paymentVerificationStatus?: PaymentVerificationStatus;
      paymentRejectionReason?: string;
    }
  ) => Promise<void>;
  inspectOrder: Order | null;
  setInspectOrder: (order: Order | null) => void;
  customers: CustomerPublic[];
  customersPage: number;
  customersTotal: number;
  loadCustomersPage: (page: number) => Promise<void>;
  exportingCustomers: boolean;
  handleExportCustomersCsv: () => Promise<void>;
  supportTickets: SupportTicket[];
  ticketsPage: number;
  loadTicketsPage: (page: number) => Promise<void>;
  handleTicketStatus: (ticketId: string, status: SupportTicket['status']) => Promise<void>;
  emailLogs: EmailLogRecord[];
  loadingEmailLogs: boolean;
  onRefreshEmailLogs: () => void;
  onError: (msg: string) => void;
}

export function AdminOrdersSection({
  lang,
  cms,
  totalRevenue,
  totalOrdersCount,
  productsCount,
  lowStockCount,
  totalCustomersCount,
  ticketsTotal,
  orders,
  ordersPage,
  ordersTotal,
  ordersStatusFilter,
  statusCounts,
  historyCounts,
  dailySettlement,
  setOrdersStatusFilter,
  ordersSearch,
  setOrdersSearch,
  loadOrdersPage,
  handleExportOrdersCsv,
  exportingAllOrders,
  handleExportAllOrdersCsv,
  handleOrderUpdate,
  inspectOrder,
  setInspectOrder,
  customers,
  customersPage,
  customersTotal,
  loadCustomersPage,
  exportingCustomers,
  handleExportCustomersCsv,
  supportTickets,
  ticketsPage,
  loadTicketsPage,
  handleTicketStatus,
  emailLogs,
  loadingEmailLogs,
  onRefreshEmailLogs,
  onError,
}: AdminOrdersSectionProps) {
  const [proofPreview, setProofPreview] = useState<{
    orderNumber: string;
    objectUrl: string;
  } | null>(null);
  const [proofLoadingOrder, setProofLoadingOrder] = useState<string | null>(null);
  const [rejectionDraft, setRejectionDraft] = useState('');

  useEffect(() => {
    setRejectionDraft(inspectOrder?.paymentRejectionReason || '');
  }, [inspectOrder?.id, inspectOrder?.paymentRejectionReason]);

  useEffect(() => {
    const clearPrintClass = () => {
      document.body.classList.remove('printing-commercial-invoice');
    };
    window.addEventListener('afterprint', clearPrintClass);
    return () => {
      window.removeEventListener('afterprint', clearPrintClass);
      clearPrintClass();
      if (proofPreview?.objectUrl) {
        URL.revokeObjectURL(proofPreview.objectUrl);
      }
    };
  }, [proofPreview]);

  function closeProofPreview() {
    setProofPreview((prev) => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
  }

  async function openProofPreview(orderNumber: string) {
    setProofLoadingOrder(orderNumber);
    try {
      const res = await fetchOrderPaymentProofObjectUrl({ orderNumber, isAdmin: true });
      setProofPreview((prev) => {
        if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
        return { orderNumber, objectUrl: res.objectUrl };
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load payment receipt proof.');
    } finally {
      setProofLoadingOrder(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5 no-print">
        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">Total Sales</div>
          <div className="font-mono-num text-xl font-semibold text-dp-accent-deep">
            {formatBDT(totalRevenue, lang)}
          </div>
        </div>
        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">Total Orders</div>
          <div className="font-mono-num text-xl font-semibold text-dp-ink">
            {totalOrdersCount}
          </div>
        </div>
        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
            Active Products / Low Stock
          </div>
          <div className="font-mono-num text-xl font-semibold text-dp-ink">
            {productsCount}{' '}
            <span className="text-xs text-dp-accent-deep">({lowStockCount} low)</span>
          </div>
        </div>
        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
            Customers / Support Tickets
          </div>
          <div className="font-mono-num text-xl font-semibold text-dp-ink">
            {totalCustomersCount} / {ticketsTotal}
          </div>
        </div>
      </div>

      {/* Today Settled / Return to Sender Daily Settlement Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 no-print">
        <div className="atelier-panel border-emerald-300/70 bg-emerald-50/40 px-4 py-3 flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-emerald-800 font-semibold">
              {lang === 'bn' ? 'আজকের সেটেল্ড অর্ডার' : 'Today Settled'}
            </div>
            <div className="font-mono-num text-lg font-bold text-emerald-900">
              {dailySettlement?.settledCount ?? 0}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wider text-emerald-700">
              {lang === 'bn' ? 'আদায়কৃত পরিমাণ' : 'Settled Amount'}
            </div>
            <div className="font-mono-num text-sm font-semibold text-emerald-800">
              {formatBDT(dailySettlement?.settledAmountBDT ?? 0, lang)}
            </div>
          </div>
        </div>
        <div className="atelier-panel border-amber-300/80 bg-amber-50/45 px-4 py-3 flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-amber-900 font-semibold">
              {lang === 'bn' ? 'আজকের রিটার্ন (RTS)' : 'Return to Sender Today'}
            </div>
            <div className="font-mono-num text-lg font-bold text-amber-900">
              {dailySettlement?.returnedTodayCount ?? 0}
            </div>
          </div>
          <div className="text-[11px] font-mono-num text-amber-800">
            {lang === 'bn' ? 'মোট রিটার্ন:' : 'History:'} {historyCounts?.returned_to_sender ?? 0}
          </div>
        </div>
        <div className="atelier-panel border-dp-ink/15 bg-dp-paper-muted/50 px-4 py-3 flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft font-semibold">
              {lang === 'bn' ? 'বকেয়া ডেলিভারি (Carry-over)' : 'Unsettled Delivered'}
            </div>
            <div className="font-mono-num text-lg font-bold text-dp-ink">
              {statusCounts?.delivered ?? orders.filter((o) => o.status === 'delivered').length}
            </div>
          </div>
          <div className="text-[11px] font-mono-num text-dp-ink-soft">
            {lang === 'bn' ? 'সেটেল্ড:' : 'Settled:'} {historyCounts?.settled ?? 0}
          </div>
        </div>
      </div>

      <div className="space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-lg font-semibold text-dp-ink">
              {ordersStatusFilter === 'history'
                ? lang === 'bn'
                  ? `হিস্ট্রি (সেটেল্ড ও রিটার্ন) (${ordersTotal})`
                  : `History / Settled & Returned (${ordersTotal})`
                : lang === 'bn'
                  ? `সক্রিয় অর্ডার কিউ (${ordersTotal})`
                  : `Order Fulfillment Queue (${ordersTotal})`}
            </h2>
            <div className="inline-flex rounded-lg border border-dp-ink/15 bg-dp-paper-muted p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setOrdersStatusFilter('all');
                  void loadOrdersPage(1, 'all', ordersSearch);
                }}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  ordersStatusFilter !== 'history'
                    ? 'bg-dp-ink text-dp-on-dark'
                    : 'text-dp-ink-soft hover:text-dp-ink'
                }`}
              >
                {lang === 'bn' ? 'সক্রিয় কিউ' : 'Active Queue'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOrdersStatusFilter('history');
                  void loadOrdersPage(1, 'history', ordersSearch);
                }}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  ordersStatusFilter === 'history'
                    ? 'bg-dp-ink text-dp-on-dark'
                    : 'text-dp-ink-soft hover:text-dp-ink'
                }`}
              >
                {lang === 'bn' ? 'হিস্ট্রি / সেটেল্ড ও রিটার্ন' : 'History / Settled & Returned'} (
                {(historyCounts?.settled ?? 0) + (historyCounts?.returned_to_sender ?? 0)})
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              value={ordersSearch}
              onChange={(e) => setOrdersSearch(e.target.value)}
              placeholder="Order # / Name / Phone..."
              className="atelier-input text-xs py-1.5 px-2.5 w-44"
            />
            <select
              aria-label="Filter orders by status"
              value={ordersStatusFilter}
              onChange={(e) => {
                const nextStatus = e.target.value;
                setOrdersStatusFilter(nextStatus);
                void loadOrdersPage(1, nextStatus, ordersSearch);
              }}
              className="atelier-input text-xs py-1.5 px-2.5 w-auto"
            >
              <option value="all">Active Queue (All Days)</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="shipped">Shipped</option>
              <option value="delivered">Delivered (Unsettled)</option>
              <option value="cancelled">Cancelled</option>
              <option value="history">History / Settled &amp; Returned</option>
              <option value="settled">Settled Only</option>
              <option value="returned_to_sender">Returned to Sender Only</option>
            </select>
            <button
              type="button"
              onClick={() => void loadOrdersPage(1, ordersStatusFilter, ordersSearch)}
              className="atelier-btn-secondary px-2.5 py-1.5 text-xs"
            >
              Search
            </button>
            <button
              type="button"
              onClick={handleExportOrdersCsv}
              className="atelier-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5 text-dp-accent-deep" />
              <span>Export Page CSV</span>
            </button>
            <button
              type="button"
              disabled={exportingAllOrders}
              onClick={() => void handleExportAllOrdersCsv()}
              className="atelier-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-dp-accent-deep" />
              <span>{exportingAllOrders ? 'Exporting...' : 'Export All CSV'}</span>
            </button>
          </div>
        </div>

        <div className="atelier-panel overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-dp-paper-muted text-[10px] uppercase tracking-wider text-dp-ink-soft border-b border-dp-ink/10">
              <tr>
                <th className="text-left px-3 sm:px-4 py-2.5 sm:py-3 align-middle whitespace-nowrap">Order #</th>
                <th className="text-left px-3 sm:px-4 py-2.5 sm:py-3 align-middle">Customer</th>
                <th className="text-left px-3 sm:px-4 py-2.5 sm:py-3 align-middle">Payment & Verification</th>
                <th className="text-right px-3 sm:px-4 py-2.5 sm:py-3 align-middle whitespace-nowrap">Total</th>
                <th className="text-left px-3 sm:px-4 py-2.5 sm:py-3 align-middle whitespace-nowrap">Order Status</th>
                <th className="text-right px-3 sm:px-4 py-2.5 sm:py-3 align-middle whitespace-nowrap">Invoice</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dp-ink/10">
              {orders.map((ord) => (
                <tr key={ord.id} className="hover:bg-dp-paper-muted/60 transition-colors">
                  <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle font-mono-num text-dp-accent-deep font-semibold whitespace-nowrap">
                    <div>{ord.orderNumber}</div>
                    {ord.promoCode && (
                      <div className="text-[10px] text-emerald-700 font-normal">
                        Code: {ord.promoCode} (-{formatBDT(ord.discountBDT || 0, lang)})
                      </div>
                    )}
                  </td>
                  <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle">
                    <div className="text-dp-ink font-medium">{ord.customerName}</div>
                    <div className="text-[11px] text-dp-ink-soft font-mono-num">
                      {ord.customerPhone} · {ord.city}
                    </div>
                  </td>
                  <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle text-xs space-y-1">
                    <div className="uppercase text-dp-ink font-mono-num flex flex-wrap items-center gap-1.5">
                      <span>{ord.paymentMethod}</span>
                      {ord.paymentReference && (
                        <span className="text-dp-accent-deep font-semibold">
                          · TrxID: {ord.paymentReference}
                        </span>
                      )}
                      {ord.paymentProofPath && (
                        <button
                          type="button"
                          onClick={() => {
                            setInspectOrder(ord);
                            void openProofPreview(ord.orderNumber);
                          }}
                          className="px-1.5 py-0.5 rounded bg-dp-accent/15 border border-dp-accent/40 text-[10px] text-dp-ink normal-case inline-flex items-center gap-1 hover:bg-dp-accent/25"
                        >
                          <Eye className="w-3 h-3 text-dp-accent-deep" />
                          <span>{proofLoadingOrder === ord.orderNumber ? '...' : 'Receipt'}</span>
                        </button>
                      )}
                    </div>
                    <div className="text-[10px] text-dp-ink-soft font-mono-num whitespace-nowrap">
                      Submitted: {new Date(ord.createdAt).toLocaleString()}
                    </div>
                    <select
                      aria-label={`Payment verification for ${ord.orderNumber}`}
                      value={ord.paymentVerificationStatus || 'pending_cod'}
                      onChange={(e) =>
                        void handleOrderUpdate(ord, {
                          paymentVerificationStatus: e.target.value as PaymentVerificationStatus,
                        })
                      }
                      className="atelier-input text-[11px] py-1 px-2.5 w-auto"
                    >
                      <option value="pending_cod">COD Upon Delivery</option>
                      <option value="awaiting_gateway">Awaiting Gateway</option>
                      <option value="manual_unverified">Manual Unverified</option>
                      <option value="gateway_not_integrated">Gateway Not Integrated</option>
                      <option value="verified">Verified Paid</option>
                      <option value="failed">Payment Failed</option>
                      <option value="refunded">Refunded</option>
                    </select>
                    {ord.paymentVerifiedBy && (
                      <div className="text-[10px] text-dp-ink-soft">
                        By {ord.paymentVerifiedBy}
                      </div>
                    )}
                    {ord.paymentRejectionReason && (
                      <div className="text-[10px] text-red-700">
                        Reason: {ord.paymentRejectionReason}
                      </div>
                    )}
                  </td>
                  <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle text-right font-mono-num tabular-nums font-semibold text-dp-ink whitespace-nowrap">
                    {formatBDT(ord.totalBDT, lang)}
                  </td>
                  <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle whitespace-nowrap space-y-1.5">
                    <select
                      aria-label={`Order status for ${ord.orderNumber}`}
                      value={ord.status}
                      disabled={
                        ord.status === 'settled' ||
                        ord.status === 'returned_to_sender' ||
                        ord.status === 'cancelled'
                      }
                      onChange={(e) =>
                        void handleOrderUpdate(ord, {
                          status: e.target.value as OrderStatus,
                        })
                      }
                      className="atelier-input text-xs py-1 px-2 w-auto disabled:opacity-65"
                    >
                      {(ALLOWED_ORDER_TRANSITIONS[ord.status] || [ord.status]).map((st) => (
                        <option key={st} value={st}>
                          {st === 'returned_to_sender'
                            ? 'Returned to Sender'
                            : st === 'settled'
                              ? 'Settled (Paid)'
                              : st.charAt(0).toUpperCase() + st.slice(1)}
                        </option>
                      ))}
                    </select>
                    {ord.status === 'delivered' && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void handleOrderUpdate(ord, {
                              status: 'settled',
                            })
                          }
                          className="px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                        >
                          <BadgeCheck className="w-3 h-3" />
                          <span>Payment Received</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleOrderUpdate(ord, {
                              status: 'returned_to_sender',
                            })
                          }
                          className="px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Return to Sender</span>
                        </button>
                      </div>
                    )}
                    {(ord.status === 'confirmed' || ord.status === 'shipped') && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleOrderUpdate(ord, {
                              status: 'returned_to_sender',
                            })
                          }
                          className="px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Return to Sender</span>
                        </button>
                      </div>
                    )}
                    {ord.status === 'settled' && ord.settledAt && (
                      <div className="text-[10px] text-emerald-700 font-mono-num">
                        Settled {new Date(ord.settledAt).toLocaleDateString()}
                      </div>
                    )}
                    {ord.status === 'returned_to_sender' && ord.returnedAt && (
                      <div className="text-[10px] text-amber-800 font-mono-num">
                        Returned {new Date(ord.returnedAt).toLocaleDateString()}
                      </div>
                    )}
                  </td>
                  <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setInspectOrder(ord)}
                      className="atelier-btn-secondary px-2.5 py-1.5 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5 text-dp-accent-deep" />
                      <span>Inspect / Invoice</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {ordersTotal > 20 && (
          <div className="flex items-center justify-between text-xs text-dp-ink-soft pt-1">
            <span className="font-mono-num">
              Page {ordersPage} of {Math.max(1, Math.ceil(ordersTotal / 20))} ({ordersTotal} orders)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={ordersPage <= 1}
                onClick={() => void loadOrdersPage(ordersPage - 1)}
                className="atelier-btn-secondary px-3 py-1.5 text-xs disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={ordersPage * 20 >= ordersTotal}
                onClick={() => void loadOrdersPage(ordersPage + 1)}
                className="atelier-btn-secondary px-3 py-1.5 text-xs disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {inspectOrder && (
        <div className="atelier-panel border-dp-accent/50 p-4 sm:p-5 space-y-4 atelier-card-shadow print-sheet-reset">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dp-ink/10 pb-3 no-print">
            <h3 className="font-display text-lg font-semibold text-dp-ink">
              Order &amp; Official Commercial Invoice ·{' '}
              <span className="font-mono-num text-dp-accent-deep">{inspectOrder.orderNumber}</span>
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  void downloadOrderInvoicePdf({
                    orderNumber: inspectOrder.orderNumber,
                    mockOrder: inspectOrder,
                    isAdmin: true,
                  }).catch((err) => onError(err instanceof Error ? err.message : 'Unable to download PDF'))
                }
                className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5 text-dp-accent-deep" />
                <span>Download PDF</span>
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
                className="atelier-btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Invoice</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectOrder(null)}
                className="atelier-btn-secondary px-3 py-1.5 text-xs"
              >
                Close
              </button>
            </div>
          </div>

          <div className="no-print space-y-3">
            <OrderStatusTimeline status={inspectOrder.status} lang={lang} surface="ivory" />
          </div>

          <div className="p-3.5 rounded-lg bg-dp-paper-muted border border-dp-ink/12 space-y-2.5 text-xs no-print">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-dp-ink uppercase tracking-wider text-[11px]">
                Payment Verification &amp; Receipt Evidence
              </div>
              <span className="font-mono-num text-[11px] uppercase px-2 py-0.5 rounded border border-dp-ink/15 bg-dp-paper-elevated">
                {inspectOrder.paymentMethod} · {inspectOrder.paymentVerificationStatus || 'pending_cod'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
              <div>
                <span className="text-dp-ink-soft">TrxID / Reference:</span>{' '}
                <span className="font-mono-num font-semibold text-dp-ink">
                  {inspectOrder.paymentReference || '—'}
                </span>
              </div>
              <div>
                <span className="text-dp-ink-soft">Submitted:</span>{' '}
                <span className="font-mono-num text-dp-ink">
                  {new Date(inspectOrder.createdAt).toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-dp-ink-soft">Reviewed By:</span>{' '}
                <span className="text-dp-ink">
                  {inspectOrder.paymentVerifiedBy
                    ? `${inspectOrder.paymentVerifiedBy}${
                        inspectOrder.paymentVerifiedAt
                          ? ` (${new Date(inspectOrder.paymentVerifiedAt).toLocaleString()})`
                          : ''
                      }`
                    : 'Not reviewed yet'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  void handleOrderUpdate(inspectOrder, {
                    paymentVerificationStatus: 'verified',
                    paymentRejectionReason: '',
                  })
                }
                className="atelier-btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Mark Verified Paid</span>
              </button>

              {inspectOrder.paymentProofPath ? (
                <button
                  type="button"
                  disabled={proofLoadingOrder === inspectOrder.orderNumber}
                  onClick={() => void openProofPreview(inspectOrder.orderNumber)}
                  className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Eye className="w-3.5 h-3.5 text-dp-accent-deep" />
                  <span>
                    {proofLoadingOrder === inspectOrder.orderNumber
                      ? 'Loading Receipt...'
                      : 'View Payment Receipt'}
                  </span>
                </button>
              ) : (
                <span className="text-[11px] text-dp-ink-soft">
                  No receipt screenshot attached (TrxID-only submission).
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                value={rejectionDraft}
                onChange={(e) => setRejectionDraft(e.target.value)}
                placeholder="Rejection reason (e.g. TrxID mismatch / wrong amount)..."
                className="atelier-input text-xs py-1.5 px-2.5 flex-1 min-w-[220px]"
              />
              <button
                type="button"
                onClick={() =>
                  void handleOrderUpdate(inspectOrder, {
                    paymentVerificationStatus: 'failed',
                    paymentRejectionReason: rejectionDraft.trim() || 'Payment verification failed',
                  })
                }
                className="atelier-btn-secondary px-3 py-1.5 text-xs text-red-700 border-red-300 hover:bg-red-50 inline-flex items-center gap-1.5"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Mark Failed with Reason</span>
              </button>
            </div>
          </div>

          {proofPreview && proofPreview.orderNumber === inspectOrder.orderNumber && (
            <div className="p-4 rounded-lg border border-dp-accent/45 bg-dp-paper-muted space-y-2.5 no-print">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-dp-ink">
                  Authenticated Payment Receipt · {proofPreview.orderNumber}
                </span>
                <button
                  type="button"
                  onClick={closeProofPreview}
                  className="atelier-btn-secondary px-2.5 py-1 text-[11px] inline-flex items-center gap-1"
                >
                  <X className="w-3 h-3" />
                  <span>Close Receipt</span>
                </button>
              </div>
              <img
                src={proofPreview.objectUrl}
                alt={`Payment receipt for ${proofPreview.orderNumber}`}
                className="max-h-96 rounded-lg border border-dp-ink/15 object-contain bg-dp-paper-elevated"
              />
            </div>
          )}

          <div className="pt-1">
            <CommercialInvoiceCard
              order={inspectOrder}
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 no-print">
        <div className="atelier-panel p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-semibold text-dp-ink">
              Customer Profiles ({customersTotal})
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={exportingCustomers}
                onClick={() => void handleExportCustomersCsv()}
                className="atelier-btn-secondary px-2.5 py-1 text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Download className="w-3 h-3 text-dp-accent-deep" />
                <span>{exportingCustomers ? 'Exporting...' : 'Export CSV'}</span>
              </button>
              {customersTotal > 20 && (
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    disabled={customersPage <= 1}
                    onClick={() => void loadCustomersPage(customersPage - 1)}
                    className="atelier-btn-secondary px-2.5 py-1 text-[11px] disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span className="font-mono-num text-[11px] text-dp-ink-soft">
                    {customersPage}/{Math.max(1, Math.ceil(customersTotal / 20))}
                  </span>
                  <button
                    type="button"
                    disabled={customersPage * 20 >= customersTotal}
                    onClick={() => void loadCustomersPage(customersPage + 1)}
                    className="atelier-btn-secondary px-2.5 py-1 text-[11px] disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </div>
          {customers.length === 0 ? (
            <p className="text-xs text-dp-ink-soft">No signed-in customer profiles recorded yet.</p>
          ) : (
            <div className="divide-y divide-dp-ink/10 text-xs max-h-80 overflow-y-auto pr-1">
              {customers.map((c) => {
                const normCustPhone = normalizeBdPhoneDigits(c.phone || '');
                const matchedOrders = orders.filter(
                  (ord) =>
                    (c.uid && ord.customerUid === c.uid) ||
                    (normCustPhone.length >= 6 &&
                      normalizeBdPhoneDigits(ord.customerPhone) === normCustPhone)
                );
                return (
                  <div key={c.id} className="py-3 space-y-1.5">
                    <div className="flex justify-between gap-3">
                      <div>
                        <div className="text-dp-ink font-medium">{c.name}</div>
                        <div className="text-dp-ink-soft">{c.email}</div>
                      </div>
                      <div className="text-right font-mono-num text-dp-ink-soft">
                        <div>{c.phone || '—'}</div>
                        <div>{c.defaultCity || '—'}</div>
                      </div>
                    </div>
                    {matchedOrders.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[10px] text-dp-ink-soft">
                          Linked Orders ({matchedOrders.length}):
                        </span>
                        {matchedOrders.slice(0, 4).map((ord) => (
                          <button
                            key={ord.id}
                            type="button"
                            onClick={() => {
                              setInspectOrder(ord);
                              if (ord.paymentProofPath) {
                                void openProofPreview(ord.orderNumber);
                              }
                            }}
                            className="px-2 py-0.5 rounded bg-dp-paper-muted border border-dp-ink/15 hover:border-dp-accent text-[10px] font-mono-num text-dp-ink"
                          >
                            {ord.orderNumber} · {ord.paymentMethod.toUpperCase()}
                            {ord.paymentReference ? ` (${ord.paymentReference})` : ''}
                            {ord.paymentProofPath ? ' · Proof' : ''}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="atelier-panel p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-semibold text-dp-ink">
              Support Tickets & Inquiries ({ticketsTotal})
            </h3>
            {ticketsTotal > 20 && (
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  disabled={ticketsPage <= 1}
                  onClick={() => void loadTicketsPage(ticketsPage - 1)}
                  className="atelier-btn-secondary px-2.5 py-1 text-[11px] disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="font-mono-num text-[11px] text-dp-ink-soft">
                  {ticketsPage}/{Math.max(1, Math.ceil(ticketsTotal / 20))}
                </span>
                <button
                  type="button"
                  disabled={ticketsPage * 20 >= ticketsTotal}
                  onClick={() => void loadTicketsPage(ticketsPage + 1)}
                  className="atelier-btn-secondary px-2.5 py-1 text-[11px] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>
          {supportTickets.length === 0 ? (
            <p className="text-xs text-dp-ink-soft">
              Messages from the Contact form and Agent B escalations appear here.
            </p>
          ) : (
            <div className="divide-y divide-dp-ink/10 text-xs max-h-72 overflow-y-auto pr-1">
              {supportTickets.map((tkt) => (
                <div key={tkt.id} className="py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-dp-ink font-medium flex flex-wrap items-center gap-1.5">
                      <span>{tkt.customerName}</span>
                      {tkt.source === 'wholesale_inquiry' && (
                        <span className="px-2 py-0.5 rounded bg-dp-accent/15 border border-dp-accent/45 text-dp-ink font-semibold text-[10px] uppercase tracking-wider">
                          Wholesale Inquiry
                        </span>
                      )}
                      <span className="text-dp-accent-deep font-mono-num">
                        ({tkt.source} · {tkt.customerContact || '—'})
                      </span>
                    </span>
                    <select
                      aria-label={`Ticket status for ${tkt.id}`}
                      value={tkt.status}
                      onChange={(e) =>
                        void handleTicketStatus(tkt.id, e.target.value as SupportTicket['status'])
                      }
                      className="atelier-input text-[11px] py-1 px-2 w-auto"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  </div>
                  <p className="text-dp-ink-soft leading-relaxed">{tkt.question}</p>
                  {tkt.agentReplySummary && (
                    <p className="text-[11px] text-dp-accent-deep italic">
                      Summary: {tkt.agentReplySummary}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Transactional Email Delivery Logs */}
      <div className="atelier-panel p-4 sm:p-5 space-y-3.5 no-print">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-lg font-semibold text-dp-ink flex items-center gap-2">
            <Mail className="w-4 h-4 text-dp-accent-deep" />
            <span>Transactional Email Logs ({emailLogs.length})</span>
          </h3>
          <button
            type="button"
            disabled={loadingEmailLogs}
            onClick={onRefreshEmailLogs}
            className="atelier-btn-secondary px-3 py-1.5 text-xs disabled:opacity-50"
          >
            {loadingEmailLogs ? 'Refreshing...' : 'Refresh Logs'}
          </button>
        </div>
        {emailLogs.length === 0 ? (
          <p className="text-xs text-dp-ink-soft">
            No transactional emails recorded yet. Configure RESEND_API_KEY or POSTMARK_SERVER_TOKEN
            to send order confirmation emails.
          </p>
        ) : (
          <div className="divide-y divide-dp-ink/10 text-xs max-h-60 overflow-y-auto pr-1">
            {emailLogs.map((log) => (
              <div
                key={log.id}
                className="py-2 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="font-medium text-dp-ink truncate">
                    {log.template} · {log.recipient}
                  </div>
                  <div className="text-[11px] text-dp-ink-soft truncate">
                    Order: {log.orderNumber || '—'} · Provider: {log.provider}
                    {log.lastError ? ` · ${log.lastError}` : ''}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-mono-num text-[10px] uppercase font-semibold ${
                    log.status === 'sent'
                      ? 'bg-dp-paper-muted text-dp-accent-deep border border-dp-accent/40'
                      : log.status === 'failed'
                        ? 'bg-red-50 text-red-700 border border-red-200'
                        : 'bg-dp-paper-muted text-dp-ink-soft border border-dp-ink/15'
                  }`}
                >
                  {log.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
