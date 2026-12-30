import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BellRing,
  ChevronDown,
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  Send,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Language,
  SystemLogCategory,
  SystemLogLevel,
  SystemLogsResponse,
} from '../../lib/commerce';
import { buildSystemLogsCsv, triggerCsvDownload } from '../../lib/csvExport';
import { toReadableErrorMessage } from '../../lib/readableError';
import { fetchAdminSystemLogs, getActiveBearerToken } from '../../lib/supabaseService';

interface AdminSystemLogsSectionProps {
  lang: Language;
  onError?: (msg: string) => void;
  onNotify?: (msg: string) => void;
}

interface SmsLogItem {
  id: string;
  order_number?: string | null;
  template?: string | null;
  recipient?: string | null;
  provider?: string | null;
  status?: string | null;
  last_error?: string | null;
  created_at?: string | null;
}

interface DispatchResult {
  channel?: string;
  status?: string;
  provider?: string;
  error?: string;
  skipped?: boolean;
}

const CATEGORY_CHIPS: Array<{ id: SystemLogCategory | 'all'; labelEn: string; labelBn: string }> = [
  { id: 'all', labelEn: 'All', labelBn: 'সব' },
  { id: 'traffic', labelEn: 'Traffic', labelBn: 'ট্রাফিক' },
  { id: 'orders', labelEn: 'Orders & Payments', labelBn: 'অর্ডার ও পেমেন্ট' },
  { id: 'comms', labelEn: 'Email & SMS', labelBn: 'ইমেইল ও SMS' },
  { id: 'security', labelEn: 'Security', labelBn: 'নিরাপত্তা' },
  { id: 'system', labelEn: 'System', labelBn: 'সিস্টেম' },
];

function formatTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function AdminSystemLogsSection({ lang, onError, onNotify }: AdminSystemLogsSectionProps) {
  const [data, setData] = useState<SystemLogsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState<SystemLogCategory | 'all'>('all');
  const [levelFilter, setLevelFilter] = useState<SystemLogLevel | 'all'>('all');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Notification Test Dispatcher state (AppX v2.0 Tab 13)
  const [testChannel, setTestChannel] = useState<'all' | 'sms' | 'telegram' | 'whatsapp'>('all');
  const [testRecipient, setTestRecipient] = useState('');
  const [testMessage, setTestMessage] = useState('');
  const [testingDispatch, setTestingDispatch] = useState(false);
  const [dispatchResults, setDispatchResults] = useState<DispatchResult[] | null>(null);
  const [dispatchError, setDispatchError] = useState('');

  // SMS Logs summary
  const [smsLogs, setSmsLogs] = useState<SmsLogItem[]>([]);
  const [loadingSmsLogs, setLoadingSmsLogs] = useState(false);

  // Stale-response guard + Clear Logs portal confirmation modal
  const requestIdRef = useRef(0);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);

  useEffect(() => {
    if (!clearModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !clearingLogs) setClearModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearModalOpen, clearingLogs]);

  const loadSmsLogs = useCallback(async () => {
    setLoadingSmsLogs(true);
    try {
      const token = await getActiveBearerToken();
      if (!token) return;
      const res = await fetch('/api/admin/sms-logs?limit=20', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const payload = (await res.json().catch(() => ({}))) as { logs?: SmsLogItem[] };
      setSmsLogs(Array.isArray(payload.logs) ? payload.logs : []);
    } catch {
      // Optional table if migration pending
    } finally {
      setLoadingSmsLogs(false);
    }
  }, []);

  const loadLogs = useCallback(
    async (cat: SystemLogCategory | 'all') => {
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError('');
      try {
        const res = await fetchAdminSystemLogs({ limit: 150, category: cat });
        if (reqId !== requestIdRef.current) return;
        setData(res);
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        const msg = toReadableErrorMessage(err, 'Unable to load system logs.');
        setError(msg);
        if (onError) onError(msg);
      } finally {
        if (reqId === requestIdRef.current) setLoading(false);
      }
    },
    [onError]
  );

  useEffect(() => {
    void loadLogs(category);
  }, [category, loadLogs]);

  useEffect(() => {
    void loadSmsLogs();
  }, [loadSmsLogs]);

  const handleDispatchTest = async (e: FormEvent) => {
    e.preventDefault();
    setTestingDispatch(true);
    setDispatchError('');
    setDispatchResults(null);
    try {
      const token = await getActiveBearerToken();
      if (!token) throw new Error('Super Admin authentication required.');
      const res = await fetch('/api/admin/notifications/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          channel: testChannel,
          recipient: testRecipient.trim() || undefined,
          message: testMessage.trim() || undefined,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        results?: DispatchResult[];
      };
      if (!res.ok) throw new Error(payload.error || 'Notification test dispatch failed.');
      setDispatchResults(Array.isArray(payload.results) ? payload.results : []);
      void loadSmsLogs();
    } catch (err) {
      setDispatchError(toReadableErrorMessage(err, 'Unable to send notification test.'));
    } finally {
      setTestingDispatch(false);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.logs || []).filter((entry) => {
      if (levelFilter !== 'all' && entry.level !== levelFilter) return false;
      if (!q) return true;
      return (
        entry.event.toLowerCase().includes(q) ||
        entry.message.toLowerCase().includes(q) ||
        (entry.path || '').toLowerCase().includes(q) ||
        (entry.actor || '').toLowerCase().includes(q) ||
        entry.source.toLowerCase().includes(q)
      );
    });
  }, [data, levelFilter, search]);

  const summary = data?.summary || {
    total: 0,
    inboundTraffic: 0,
    outboundEvents: 0,
    warningsOrErrors: 0,
    hasSystemLogsTable: true,
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleExportCsv = () => {
    if (!filteredLogs.length) return;
    triggerCsvDownload(
      `dp-fashion-system-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      buildSystemLogsCsv(filteredLogs)
    );
    if (onNotify) {
      onNotify(
        lang === 'bn'
          ? `${filteredLogs.length}টি লগ CSV হিসেবে ডাউনলোড হয়েছে।`
          : `Exported ${filteredLogs.length} system log entries as CSV.`
      );
    }
  };

  const handleExportJson = () => {
    if (!filteredLogs.length) return;
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        category,
        level: levelFilter,
        count: filteredLogs.length,
        entries: filteredLogs,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dp-fashion-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    if (onNotify) {
      onNotify(
        lang === 'bn'
          ? `${filteredLogs.length}টি ডায়াগনস্টিক লগ JSON হিসেবে ডাউনলোড হয়েছে।`
          : `Exported ${filteredLogs.length} diagnostic entries as JSON.`
      );
    }
  };

  const handleConfirmClearLogs = async () => {
    setClearingLogs(true);
    try {
      const token = await getActiveBearerToken();
      if (!token) throw new Error('Super Admin authentication required.');
      const res = await fetch('/api/admin/system-logs', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || 'Clear logs endpoint is not available for historical audit records.');
      }
      setClearModalOpen(false);
      setExpandedIds({});
      await loadLogs(category);
      if (onNotify) {
        onNotify(lang === 'bn' ? 'সিস্টেম লগ পরিষ্কার করা হয়েছে।' : 'System logs cleared.');
      }
    } catch (err) {
      const msg = toReadableErrorMessage(err, 'Unable to clear system logs.');
      setError(msg);
      if (onError) onError(msg);
      setClearModalOpen(false);
    } finally {
      setClearingLogs(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
            {lang === 'bn' ? 'মোট ইভেন্ট' : 'Total Events'}
          </div>
          <div className="font-mono-num text-xl font-semibold text-dp-ink">
            {summary.total}
          </div>
        </div>

        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
            {lang === 'bn' ? 'ইনবাউন্ড ট্রাফিক' : 'Inbound Traffic'}
          </div>
          <div className="font-mono-num text-xl font-semibold text-dp-accent-deep">
            {summary.inboundTraffic}
          </div>
        </div>

        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
            {lang === 'bn' ? 'আউটবাউন্ড ইভেন্ট' : 'Outbound Events'}
          </div>
          <div className="font-mono-num text-xl font-semibold text-dp-ink">
            {summary.outboundEvents}
          </div>
        </div>

        <div className="atelier-panel dp-tactile-card p-4 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft">
            {lang === 'bn' ? 'সতর্কতা ও ত্রুটি' : 'Warnings & Errors'}
          </div>
          <div
            className={`font-mono-num text-xl font-semibold ${
              summary.warningsOrErrors > 0 ? 'text-amber-700' : 'text-dp-ink'
            }`}
          >
            {summary.warningsOrErrors}
          </div>
        </div>
      </div>

      {/* Notification Test Dispatcher & SMS Logs (AppX v2.0 Tab 13) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <form
          onSubmit={handleDispatchTest}
          className="xl:col-span-7 atelier-panel dp-tactile-panel p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 border-b border-dp-ink/10 pb-2">
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-semibold flex items-center gap-1.5">
                <BellRing className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'অ্যালার্ট টেস্ট ডিসপ্যাচার' : 'Notification Test Dispatcher'}</span>
              </div>
              <p className="text-[11px] text-dp-ink-soft">
                {lang === 'bn'
                  ? 'SMS, Telegram অথবা WhatsApp কনফিগারেশন সরাসরি টেস্ট করুন।'
                  : 'Verify live SMS, Telegram Bot, and WhatsApp alert channels.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              aria-label="Notification channel"
              value={testChannel}
              onChange={(e) =>
                setTestChannel(e.target.value as 'all' | 'sms' | 'telegram' | 'whatsapp')
              }
              className="atelier-input text-xs py-1.5"
            >
              <option value="all">All Channels</option>
              <option value="sms">SMS Only</option>
              <option value="telegram">Telegram Bot</option>
              <option value="whatsapp">WhatsApp</option>
            </select>
            <input
              value={testRecipient}
              onChange={(e) => setTestRecipient(e.target.value)}
              placeholder="Optional recipient / chat ID"
              className="atelier-input text-xs py-1.5 font-mono-num"
            />
            <input
              value={testMessage}
              onChange={(e) => setTestMessage(e.target.value)}
              placeholder="Optional test message..."
              className="atelier-input text-xs py-1.5"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-dp-ink-soft">
              Uses server secrets only — unconfigured channels honestly report{' '}
              <code className="font-mono-num">skipped</code>.
            </span>
            <button
              type="submit"
              disabled={testingDispatch}
              className="atelier-btn-primary px-3.5 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{testingDispatch ? 'Sending...' : 'Send Test Alert'}</span>
            </button>
          </div>

          {dispatchError && (
            <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-2">
              <span>{dispatchError}</span>
              <button
                type="button"
                onClick={() => setDispatchError('')}
                aria-label="Dismiss dispatch error"
                className="p-0.5 text-red-600 hover:text-red-900 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {dispatchResults && (
            <div className="space-y-1.5 pt-1">
              {dispatchResults.map((r, i) => (
                <div
                  key={`${r.channel || 'ch'}-${i}`}
                  className={`flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded border text-[11px] font-mono-num ${
                    r.status === 'sent'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : r.status === 'skipped' || r.skipped
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  <span className="uppercase font-semibold">
                    {r.channel || 'channel'} {r.provider ? `(${r.provider})` : ''}
                  </span>
                  <span>
                    {r.status || (r.skipped ? 'skipped' : 'done')}
                    {r.error ? ` — ${r.error}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </form>

        <div className="xl:col-span-5 atelier-panel dp-tactile-panel p-4 space-y-2.5">
          <div className="flex items-center justify-between border-b border-dp-ink/10 pb-2">
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-semibold">
                SMS Delivery Logs ({smsLogs.length})
              </div>
              <p className="text-[11px] text-dp-ink-soft">Recent outbound SMS dispatch records</p>
            </div>
            <button
              type="button"
              onClick={() => void loadSmsLogs()}
              disabled={loadingSmsLogs}
              className="atelier-btn-secondary px-2 py-1 text-[11px] inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${loadingSmsLogs ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
          {smsLogs.length === 0 ? (
            <p className="text-[11px] text-dp-ink-soft py-4 text-center">
              No SMS logs recorded yet.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[168px] overflow-y-auto pr-1 text-[11px]">
              {smsLogs.map((row) => (
                <div
                  key={row.id}
                  className="p-2 rounded border border-dp-ink/10 bg-white flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-mono-num font-semibold text-dp-ink truncate">
                      {row.recipient || '—'} · {row.template || 'alert'}
                    </div>
                    <div className="text-[10px] text-dp-ink-soft font-mono-num truncate">
                      {row.provider || 'sms'} {row.order_number ? `· ${row.order_number}` : ''}
                    </div>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded border text-[10px] uppercase font-semibold shrink-0 ${
                      row.status === 'sent'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : row.status === 'skipped'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-red-50 text-red-700 border-red-200'
                    }`}
                  >
                    {row.status || 'logged'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {!loading && data && !summary.hasSystemLogsTable && (
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <div>
            <div className="font-semibold">
              {lang === 'bn'
                ? 'সিস্টেম লগ স্টোরেজ এখনো সক্রিয় হয়নি'
                : 'Centralized system log stream is not yet active'}
            </div>
            <p className="text-[11px] opacity-90 mt-0.5">
              {lang === 'bn'
                ? 'সর্বশেষ অ্যাক্টিভিটি, অর্ডার, পেমেন্ট ও মেসেজিং ইভেন্টগুলো দেখানো হচ্ছে। সম্পূর্ণ অডিট ট্রেইল চালু করতে সর্বশেষ সিস্টেম আপডেট রান করুন।'
                : 'Showing live order, payment, traffic, email, and support activity from existing records. Apply the latest system database update to enable dedicated security and API request logs.'}
            </p>
          </div>
        </div>
      )}

      <div className="atelier-panel dp-tactile-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dp-ink/10 pb-3">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'সুপার অ্যাডমিন অডিট' : 'Super Admin Observability'}</span>
            </div>
            <h2 className="font-display text-lg font-semibold text-dp-ink">
              {lang === 'bn'
                ? `সিস্টেম লগ ও ট্রাফিক (${filteredLogs.length})`
                : `System Logs & Traffic (${filteredLogs.length})`}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-dp-ink-soft absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={lang === 'bn' ? 'ইভেন্ট / পাথ / অ্যাক্টর...' : 'Event / Path / Actor...'}
                className="atelier-input text-xs py-1.5 pl-8 pr-2.5 w-48 sm:w-56"
              />
            </div>

            <select
              aria-label="Filter by severity level"
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as SystemLogLevel | 'all')}
              className="atelier-input text-xs py-1.5 px-2.5 w-28"
            >
              <option value="all">All Levels</option>
              <option value="info">Info</option>
              <option value="warn">Warn</option>
              <option value="error">Error</option>
            </select>

            <button
              type="button"
              onClick={() => void loadLogs(category)}
              disabled={loading}
              className="atelier-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!filteredLogs.length}
              className="atelier-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-dp-accent-deep" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              disabled={!filteredLogs.length}
              className="atelier-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-dp-ink-soft" />
              <span>Diagnostic JSON</span>
            </button>

            <button
              type="button"
              onClick={() => setClearModalOpen(true)}
              disabled={loading}
              className="px-2.5 py-1.5 rounded-full border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'লগ মুছুন' : 'Clear Logs'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORY_CHIPS.map((chip) => {
            const active = category === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setCategory(chip.id)}
                className={`px-3 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                  active
                    ? 'bg-dp-ink text-white border-dp-ink'
                    : 'bg-white text-dp-ink border-dp-ink/15 hover:bg-dp-paper-muted'
                }`}
              >
                {lang === 'bn' ? chip.labelBn : chip.labelEn}
              </button>
            );
          })}
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError('')}
              aria-label="Dismiss error"
              className="p-0.5 text-red-600 hover:text-red-900 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-xs text-dp-ink-soft">
            {lang === 'bn' ? 'লগ ডেটা লোড হচ্ছে...' : 'Loading operational telemetry feed...'}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="py-12 text-center space-y-2 text-xs text-dp-ink-soft">
            <Server className="w-6 h-6 mx-auto opacity-40" />
            <p>
              {lang === 'bn'
                ? 'এই ফিল্টারে কোনো লগ পাওয়া যায়নি।'
                : 'No system events matched the selected filters.'}
            </p>
          </div>
        ) : (
          <div className="space-y-1.5 max-h-[600px] overflow-y-auto pr-1">
            {filteredLogs.map((entry) => {
              const isExpanded = Boolean(expandedIds[entry.id]);
              return (
                <div
                  key={entry.id}
                  className="rounded-md border border-dp-ink/10 bg-white overflow-hidden"
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleExpand(entry.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleExpand(entry.id);
                      }
                    }}
                    aria-expanded={isExpanded}
                    className="w-full text-left px-3 py-2 flex flex-wrap items-center gap-2.5 text-xs hover:bg-dp-paper-muted/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dp-accent/50"
                  >
                    <span className="text-dp-ink-soft shrink-0">
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-dp-accent-deep" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </span>

                    <span
                      className={`inline-flex items-center gap-0.5 text-[10px] font-mono-num uppercase font-semibold px-1.5 py-0.5 rounded border shrink-0 ${
                        entry.direction === 'in'
                          ? 'bg-sky-50 text-sky-800 border-sky-200'
                          : entry.direction === 'out'
                            ? 'bg-violet-50 text-violet-800 border-violet-200'
                            : 'bg-dp-paper-muted text-dp-ink-soft border-dp-ink/15'
                      }`}
                    >
                      {entry.direction === 'in' ? (
                        <ArrowDownLeft className="w-3 h-3" />
                      ) : entry.direction === 'out' ? (
                        <ArrowUpRight className="w-3 h-3" />
                      ) : null}
                      <span>{entry.direction === 'internal' ? 'INT' : entry.direction.toUpperCase()}</span>
                    </span>

                    <span
                      className={`text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded border shrink-0 ${
                        entry.level === 'error'
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : entry.level === 'warn'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {entry.level}
                    </span>

                    <span className="font-mono-num text-[11px] text-dp-ink-soft shrink-0 w-32">
                      {formatTimestamp(entry.createdAt)}
                    </span>

                    <span className="font-mono-num text-[11px] font-semibold text-dp-ink shrink-0">
                      {entry.event}
                    </span>

                    <span className="text-dp-ink-soft truncate flex-1 min-w-[160px]">
                      {entry.message}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpand(entry.id);
                      }}
                      className="px-2 py-0.5 rounded border border-dp-ink/15 bg-dp-paper-muted text-[10px] font-semibold text-dp-ink hover:border-dp-accent shrink-0"
                    >
                      {isExpanded ? (lang === 'bn' ? 'লুকান' : 'Hide') : lang === 'bn' ? 'দেখুন' : 'View'}
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-dp-ink/10 bg-dp-paper-muted/50 px-4 py-3 space-y-2 text-[11px]">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-dp-ink-soft">
                        <div>
                          <span className="font-semibold text-dp-ink">Category:</span> {entry.category}
                        </div>
                        <div>
                          <span className="font-semibold text-dp-ink">Source:</span> {entry.source}
                        </div>
                        <div>
                          <span className="font-semibold text-dp-ink">Actor:</span> {entry.actor || '—'}
                        </div>
                        <div>
                          <span className="font-semibold text-dp-ink">Method / Path:</span>{' '}
                          {[entry.method, entry.path].filter(Boolean).join(' ') || '—'}
                          {entry.statusCode ? ` (${entry.statusCode})` : ''}
                        </div>
                      </div>
                      <pre className="p-2.5 rounded bg-dp-ink text-emerald-100 font-mono text-[10px] overflow-x-auto max-h-48">
                        {JSON.stringify(entry.meta || {}, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {clearModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[110] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-logs-modal-title"
            onClick={() => {
              if (!clearingLogs) setClearModalOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-xl bg-dp-paper border border-dp-ink/20 shadow-2xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3
                    id="clear-logs-modal-title"
                    className="font-display text-lg font-semibold text-dp-ink"
                  >
                    {lang === 'bn' ? 'সিস্টেম লগ পরিষ্কার করবেন?' : 'Clear System Logs?'}
                  </h3>
                  <p className="text-xs text-dp-ink-soft mt-1 leading-relaxed">
                    {lang === 'bn'
                      ? 'এটি শুধুমাত্র ডিসপ্লে ও মুছে ফেলাযোগ্য লগ পরিষ্কার করবে। অর্ডার ও পেমেন্টের মূল রেকর্ড কখনো মুছবে না।'
                      : 'This attempts to clear purgeable system log entries. Historical order, payment, and compliance records are never hard-deleted.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={clearingLogs}
                  onClick={() => setClearModalOpen(false)}
                  aria-label="Close modal"
                  className="p-1 text-dp-ink-soft hover:text-dp-ink"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-dp-ink/10">
                <button
                  type="button"
                  disabled={clearingLogs}
                  onClick={() => setClearModalOpen(false)}
                  className="atelier-btn-secondary px-4 py-2 text-xs"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={clearingLogs}
                  onClick={() => void handleConfirmClearLogs()}
                  className="px-4 py-2 rounded-full bg-red-700 text-white text-xs font-semibold hover:bg-red-800 disabled:opacity-50"
                >
                  {clearingLogs
                    ? lang === 'bn'
                      ? 'পরিষ্কার হচ্ছে...'
                      : 'Clearing...'
                    : lang === 'bn'
                      ? 'নিশ্চিত মুছুন'
                      : 'Confirm Clear'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
