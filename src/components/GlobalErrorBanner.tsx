import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, X } from 'lucide-react';
import { subscribeAppErrors } from '../lib/errorReporter';
import { toReadableErrorMessage } from '../lib/readableError';

interface ErrorItem {
  id: number;
  message: string;
}

const AUTO_DISMISS_MS = 14000;

export function shouldSuppressGlobalError(raw: unknown): boolean {
  const text =
    raw instanceof Error
      ? `${raw.name}: ${raw.message}`
      : typeof raw === 'string'
        ? raw
        : raw && typeof raw === 'object' && 'message' in raw
          ? String((raw as { message?: unknown }).message || '')
          : toReadableErrorMessage(raw, '');

  const trimmed = text.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (lower === 'script error.' || lower === 'script error') return true;
  if (lower.includes('resizeobserver loop')) return true;
  if (lower.includes('aborterror')) return true;
  if (lower.includes('the operation was aborted')) return true;
  if (lower.includes('signal is aborted')) return true;
  if (lower.includes('the user aborted a request')) return true;
  if (lower.includes('websocket closed without opened')) return true;
  if (lower.includes('failed to connect to websocket')) return true;
  if (lower.includes('websocket connection')) return true;
  if (lower.includes('[vite]')) return true;
  return false;
}

function formatErrorMessage(raw: unknown): string {
  return toReadableErrorMessage(raw, 'Unexpected application error.');
}

export function GlobalErrorBanner() {
  const [queue, setQueue] = useState<ErrorItem[]>([]);
  const [paused, setPaused] = useState(false);
  const [copied, setCopied] = useState(false);
  const nextIdRef = useRef(1);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const pushError = (raw: unknown) => {
      if (shouldSuppressGlobalError(raw)) return;
      const message = formatErrorMessage(raw).slice(0, 320);
      setQueue((prev) => {
        if (prev.some((item) => item.message === message)) return prev;
        const id = nextIdRef.current++;
        return [...prev, { id, message }].slice(-5);
      });
    };

    const onWindowError = (event: ErrorEvent) => {
      pushError(event.error || event.message);
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      pushError(event.reason);
    };

    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    const unsubscribeReported = subscribeAppErrors((notice) => {
      pushError(notice.message);
    });

    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
      unsubscribeReported();
    };
  }, []);

  const current = queue[0] || null;

  useEffect(() => {
    if (!current || paused) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    timerRef.current = window.setTimeout(() => {
      setQueue((prev) => prev.slice(1));
    }, AUTO_DISMISS_MS);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [current, paused]);

  if (!current) return null;

  const extraCount = Math.max(0, queue.length - 1);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(current.message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable inside restricted iframes.
    }
  };

  return (
    <div
      role="alert"
      aria-live="assertive"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="no-print fixed bottom-20 right-3 sm:bottom-20 sm:right-5 xl:bottom-24 xl:right-6 z-[95] w-[calc(100vw-1.5rem)] max-w-sm"
    >
      <div className="frosted-glass-float rounded-2xl p-3.5 text-dp-ink flex items-start gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-amber-500/12 border border-amber-600/25 flex items-center justify-center shrink-0 mt-0.5">
          <AlertTriangle className="w-4 h-4 text-amber-800" aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-sans-ui font-semibold tracking-wide text-dp-ink">
              বিজ্ঞপ্তি
              {extraCount > 0 && (
                <span className="ml-1.5 font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-dp-ink/10 text-dp-ink">
                  +{extraCount}
                </span>
              )}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopy()}
                aria-label={copied ? 'কপি হয়েছে' : 'কপি করুন'}
                className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] font-medium text-dp-ink-soft hover:text-dp-ink hover:bg-dp-paper-muted transition-colors whitespace-nowrap"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-dp-accent-deep" />
                    <span>কপি হয়েছে</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>কপি করুন</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setQueue((prev) => prev.slice(1))}
                aria-label="বন্ধ করুন"
                className="p-1 rounded-md text-dp-ink-soft hover:text-dp-ink hover:bg-dp-paper-muted transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <p className="text-xs text-dp-ink/90 leading-relaxed break-words">
            {current.message}
          </p>
        </div>
      </div>
    </div>
  );
}
