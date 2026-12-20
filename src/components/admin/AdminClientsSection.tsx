import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  ShoppingBag,
  Users,
} from 'lucide-react';
import {
  formatBDT,
  type ClientHistoryRecord,
  type ClientsHistoryResponse,
  type Language,
} from '../../lib/commerce';
import { buildClientsHistoryCsv, triggerCsvDownload } from '../../lib/csvExport';
import { fetchAdminClientsHistory } from '../../lib/supabaseService';

type ClientSortKey = 'recent' | 'spend' | 'orders';

interface AdminClientsSectionProps {
  lang: Language;
  onError?: (msg: string) => void;
}

function formatDateShort(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function AdminClientsSection({ lang, onError }: AdminClientsSectionProps) {
  const [data, setData] = useState<ClientsHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [sortBy, setSortBy] = useState<ClientSortKey>('recent');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const loadClients = useCallback(
    async (query: string) => {
      setLoading(true);
      setError('');
      try {
        const res = await fetchAdminClientsHistory({ search: query });
        setData(res);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load client directory.';
        setError(msg);
        if (onError) onError(msg);
      } finally {
        setLoading(false);
      }
    },
    [onError]
  );

  useEffect(() => {
    void loadClients(appliedSearch);
  }, [appliedSearch, loadClients]);

  const sortedClients = useMemo<ClientHistoryRecord[]>(() => {
    const list = [...(data?.clients || [])];
    if (sortBy === 'spend') {
      return list.sort(
        (a, b) =>
          b.totalSpentBDT - a.totalSpentBDT ||
          (b.lastOrderAt || '').localeCompare(a.lastOrderAt || '')
      );
    }
    if (sortBy === 'orders') {
      return list.sort(
        (a, b) =>
          b.orderCount - a.orderCount ||
          b.totalSpentBDT - a.totalSpentBDT
      );
    }
    return list.sort(
      (a, b) =>
        (b.lastOrderAt || '').localeCompare(a.lastOrderAt || '') ||
        b.totalSpentBDT - a.totalSpentBDT
    );
  }, [data, sortBy]);

  const summary = data?.summary || {
    totalClients: 0,
    registeredClients: 0,
    repeatBuyers: 0,
    lifetimeSpendBDT: 0,
    totalUnitsSold: 0,
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleExportCsv = () => {
    if (!sortedClients.length) return;
    triggerCsvDownload(
      `dp-fashion-clients-history-${new Date().toISOString().slice(0, 10)}.csv`,
      buildClientsHistoryCsv(sortedClients)
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
            {lang === 'bn' ? 'মোট ক্লায়েন্ট' : 'Total Clients'}
          </div>
          <div className="font-mono-num text-xl font-semibold text-dp-ink">
            {summary.totalClients}
          </div>
          <div className="text-[11px] text-dp-ink-soft">
            {summary.registeredClients} {lang === 'bn' ? 'নিবন্ধিত' : 'registered'}
          </div>
        </div>

        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
            {lang === 'bn' ? 'রিপিট ক্রেতা' : 'Repeat Buyers'}
          </div>
          <div className="font-mono-num text-xl font-semibold text-dp-accent-deep">
            {summary.repeatBuyers}
          </div>
          <div className="text-[11px] text-dp-ink-soft">
            {lang === 'bn' ? '২+ অর্ডারকারী' : '2+ orders placed'}
          </div>
        </div>

        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
            {lang === 'bn' ? 'মোট ক্রয়মূল্য' : 'Lifetime Spend'}
          </div>
          <div className="font-mono-num text-xl font-semibold text-dp-accent-deep">
            {formatBDT(summary.lifetimeSpendBDT, lang)}
          </div>
          <div className="text-[11px] text-dp-ink-soft">
            {lang === 'bn' ? 'বাতিল অর্ডার বাদে' : 'Excl. cancelled orders'}
          </div>
        </div>

        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
            {lang === 'bn' ? 'মোট বিক্রীত ইউনিট' : 'Total Units Sold'}
          </div>
          <div className="font-mono-num text-xl font-semibold text-dp-ink">
            {summary.totalUnitsSold}
          </div>
          <div className="text-[11px] text-dp-ink-soft">
            {lang === 'bn' ? 'সকল পণ্যের সংখ্যা' : 'Across valid orders'}
          </div>
        </div>
      </div>

      <div className="atelier-panel dp-tactile-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dp-ink/10 pb-3">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'ক্লায়েন্ট ডিরেক্টরি' : 'Unified Client Directory'}</span>
            </div>
            <h2 className="font-display text-lg font-semibold text-dp-ink">
              {lang === 'bn'
                ? `ক্লায়েন্ট ও ক্রয়ের ইতিহাস (${sortedClients.length})`
                : `Clients & Purchase History (${sortedClients.length})`}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedSearch(searchInput.trim());
              }}
              className="flex items-center gap-1.5"
            >
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-dp-ink-soft absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={lang === 'bn' ? 'নাম / ফোন / ইমেইল / অর্ডার...' : 'Name / Phone / Email / Order...'}
                  className="atelier-input text-xs py-1.5 pl-8 pr-2.5 w-52 sm:w-60"
                />
              </div>
              <button
                type="submit"
                className="atelier-btn-secondary px-2.5 py-1.5 text-xs shrink-0"
              >
                {lang === 'bn' ? 'খুঁজুন' : 'Search'}
              </button>
            </form>

            <select
              aria-label="Sort clients"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ClientSortKey)}
              className="atelier-input text-xs py-1.5 px-2.5 w-36"
            >
              <option value="recent">{lang === 'bn' ? 'সাম্প্রতিক' : 'Most Recent'}</option>
              <option value="spend">{lang === 'bn' ? 'সর্বোচ্চ ক্রয়' : 'Highest Spend'}</option>
              <option value="orders">{lang === 'bn' ? 'সর্বাধিক অর্ডার' : 'Most Orders'}</option>
            </select>

            <button
              type="button"
              onClick={() => void loadClients(appliedSearch)}
              disabled={loading}
              className="atelier-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!sortedClients.length}
              className="atelier-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-dp-accent-deep" />
              <span>{lang === 'bn' ? 'CSV' : 'Export CSV'}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-xs text-dp-ink-soft">
            {lang === 'bn' ? 'ক্লায়েন্ট তালিকা লোড হচ্ছে...' : 'Loading unified client purchase records...'}
          </div>
        ) : sortedClients.length === 0 ? (
          <div className="py-12 text-center space-y-2 text-xs text-dp-ink-soft">
            <ShoppingBag className="w-6 h-6 mx-auto opacity-40" />
            <p>
              {lang === 'bn'
                ? 'কোনো ক্লায়েন্ট বা অর্ডারের তথ্য পাওয়া যায়নি।'
                : 'No client records matched your query.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[620px] overflow-y-auto pr-1">
            {sortedClients.map((client) => {
              const isExpanded = Boolean(expandedIds[client.id]);
              return (
                <div
                  key={client.id}
                  className="dp-tactile-card rounded-lg border border-dp-ink/10 bg-white overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => toggleExpand(client.id)}
                    className="w-full text-left px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-dp-paper-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dp-accent/50"
                    aria-expanded={isExpanded}
                  >
                    <div className="flex items-start gap-2.5 min-w-[200px] flex-1">
                      <span className="mt-0.5 text-dp-ink-soft shrink-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-dp-accent-deep" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-dp-ink truncate">
                            {client.name}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                              client.isRegistered
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-dp-paper-muted text-dp-ink-soft border-dp-ink/15'
                            }`}
                          >
                            {client.isRegistered ? 'Registered' : 'Guest'}
                          </span>
                        </div>
                        <div className="text-[11px] text-dp-ink-soft font-mono-num truncate">
                          {client.phone || '—'}
                          {client.email ? ` · ${client.email}` : ''}
                          {client.city ? ` · ${client.city}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-4 text-right font-mono-num text-xs shrink-0">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
                          Orders
                        </div>
                        <div className="font-semibold text-dp-ink">{client.orderCount}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
                          Units
                        </div>
                        <div className="font-semibold text-dp-ink">{client.totalUnits}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
                          Total Spend
                        </div>
                        <div className="font-semibold text-dp-accent-deep">
                          {formatBDT(client.totalSpentBDT, lang)}
                        </div>
                      </div>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-dp-ink/10 bg-dp-paper-muted/40 px-4 py-3 space-y-3 text-xs">
                      <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-dp-ink-soft">
                        <div>
                          <span className="font-semibold text-dp-ink">Address:</span>{' '}
                          {client.address || '—'}
                        </div>
                        <div>
                          <span className="font-semibold text-dp-ink">First Order:</span>{' '}
                          {formatDateShort(client.firstOrderAt)}
                        </div>
                        <div>
                          <span className="font-semibold text-dp-ink">Last Order:</span>{' '}
                          {formatDateShort(client.lastOrderAt)}
                        </div>
                      </div>

                      {client.orders.length === 0 ? (
                        <div className="text-[11px] text-dp-ink-soft">
                          Registered account — no orders placed yet.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {client.orders.map((ord) => (
                            <div
                              key={ord.id}
                              className="rounded-md border border-dp-ink/10 bg-white p-3 space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dp-ink/10 pb-1.5">
                                <div className="flex flex-wrap items-center gap-2 font-mono-num">
                                  <span className="font-semibold text-dp-accent-deep">
                                    {ord.orderNumber}
                                  </span>
                                  <span className="text-[11px] text-dp-ink-soft">
                                    {formatDateShort(ord.createdAt)}
                                  </span>
                                  <span className="text-[11px] uppercase text-dp-ink-soft">
                                    {ord.paymentMethod}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2.5 font-mono-num">
                                  <span
                                    className={`text-[10px] uppercase font-medium px-1.5 py-0.5 rounded border ${
                                      ord.status === 'cancelled'
                                        ? 'bg-red-50 text-red-700 border-red-200'
                                        : ord.status === 'delivered'
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                          : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                  >
                                    {ord.status}
                                  </span>
                                  <span className="font-semibold text-dp-ink">
                                    {formatBDT(ord.totalBDT, lang)}
                                  </span>
                                </div>
                              </div>

                              {ord.items.length > 0 && (
                                <div className="overflow-x-auto">
                                  <table className="w-full text-[11px]">
                                    <thead>
                                      <tr className="text-left text-dp-ink-soft border-b border-dp-ink/10">
                                        <th className="py-1 pr-2 font-medium">Item</th>
                                        <th className="py-1 px-2 font-medium">Variant / Color</th>
                                        <th className="py-1 px-2 font-medium text-right">Qty</th>
                                        <th className="py-1 px-2 font-medium text-right">Unit</th>
                                        <th className="py-1 pl-2 font-medium text-right">Line Total</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-dp-ink/5">
                                      {ord.items.map((it, idx) => (
                                        <tr key={`${ord.id}-it-${idx}`}>
                                          <td className="py-1 pr-2 text-dp-ink">
                                            {lang === 'bn' && it.titleBn ? it.titleBn : it.title}
                                          </td>
                                          <td className="py-1 px-2 text-dp-ink-soft">
                                            {[it.variant, it.color].filter(Boolean).join(' · ') || '—'}
                                          </td>
                                          <td className="py-1 px-2 text-right font-mono-num">
                                            {it.quantity}
                                          </td>
                                          <td className="py-1 px-2 text-right font-mono-num">
                                            {formatBDT(it.unitPriceBDT, lang)}
                                          </td>
                                          <td className="py-1 pl-2 text-right font-mono-num font-medium text-dp-ink">
                                            {formatBDT(it.lineTotalBDT, lang)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
