import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import type { Language } from '../lib/commerce';
import { isProductionHostname } from '../lib/mockAccess';

export type TurnstileWidgetStatus = 'idle' | 'loading' | 'verified' | 'error' | 'unavailable';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          retry?: 'auto' | 'never';
          'retry-interval'?: number;
          'refresh-expired'?: 'auto' | 'manual' | 'never';
          'refresh-timeout'?: 'auto' | 'manual' | 'never';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: (code?: string) => boolean | void;
          'timeout-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

declare const __DP_TURNSTILE_SITE_KEY__: string | undefined;

const MAX_AUTO_RETRIES = 0;
const SCRIPT_TIMEOUT_MS = 4500;
const VERIFY_TIMEOUT_MS = 5000;

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.resolve();
  }
  if (window.turnstile) {
    return Promise.resolve();
  }
  if (turnstileScriptPromise) {
    return turnstileScriptPromise;
  }

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
    );
    if (existing) {
      if (window.turnstile) {
        resolve();
        return;
      }
      const timeout = window.setTimeout(() => {
        turnstileScriptPromise = null;
        existing.remove();
        reject(new Error('Turnstile script load timeout.'));
      }, SCRIPT_TIMEOUT_MS);
      existing.addEventListener(
        'load',
        () => {
          window.clearTimeout(timeout);
          resolve();
        },
        { once: true }
      );
      existing.addEventListener(
        'error',
        () => {
          window.clearTimeout(timeout);
          turnstileScriptPromise = null;
          existing.remove();
          reject(new Error('Failed to load Turnstile.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    const timeout = window.setTimeout(() => {
      turnstileScriptPromise = null;
      script.remove();
      reject(new Error('Turnstile script timed out.'));
    }, SCRIPT_TIMEOUT_MS);
    script.onload = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      turnstileScriptPromise = null;
      script.remove();
      reject(new Error('Failed to load Cloudflare Turnstile script.'));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export function preloadTurnstileScript(): void {
  if (typeof window === 'undefined') return;
  const { siteKey } = getTurnstileClientConfig();
  if (!siteKey) return;
  void loadTurnstileScript().catch(() => {
    // non-blocking preload; checkout handles fallback cleanly
  });
}

export function getTurnstileClientConfig(): {
  siteKey: string;
  isProductionEnv: boolean;
  missingSiteKeyInProd: boolean;
} {
  const rawViteKey = import.meta.env?.VITE_TURNSTILE_SITE_KEY;
  const fallbackKey =
    typeof __DP_TURNSTILE_SITE_KEY__ === 'string' ? __DP_TURNSTILE_SITE_KEY__ : '';
  const rawEnvName = import.meta.env?.VITE_ENVIRONMENT;
  const siteKey =
    typeof rawViteKey === 'string' && rawViteKey.trim()
      ? rawViteKey.trim()
      : fallbackKey.trim();
  const envName = typeof rawEnvName === 'string' ? rawEnvName.trim().toLowerCase() : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const isProductionEnv = envName === 'production' || isProductionHostname(host);
  return {
    siteKey,
    isProductionEnv,
    missingSiteKeyInProd: isProductionEnv && !siteKey,
  };
}

interface TurnstileWidgetProps {
  lang: Language;
  surface: 'dark' | 'ivory';
  disabled?: boolean;
  resetSignal?: number;
  onTokenChange: (token: string | undefined) => void;
  onStatusChange?: (status: TurnstileWidgetStatus) => void;
}

export function TurnstileWidget({
  lang,
  surface,
  disabled = false,
  resetSignal = 0,
  onTokenChange,
  onStatusChange,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  const stalledTimerRef = useRef<number | null>(null);

  const onTokenChangeRef = useRef(onTokenChange);
  onTokenChangeRef.current = onTokenChange;
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  const [status, setStatus] = useState<TurnstileWidgetStatus>('idle');
  const [mountNonce, setMountNonce] = useState(0);
  const { siteKey, missingSiteKeyInProd } = getTurnstileClientConfig();

  const updateStatus = useCallback((next: TurnstileWidgetStatus) => {
    setStatus(next);
    onStatusChangeRef.current?.(next);
  }, []);

  const clearTimers = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (stalledTimerRef.current !== null) {
      window.clearTimeout(stalledTimerRef.current);
      stalledTimerRef.current = null;
    }
  }, []);

  const handleManualRetry = useCallback(() => {
    clearTimers();
    retryCountRef.current = 0;
    turnstileScriptPromise = null;
    onTokenChangeRef.current(undefined);
    updateStatus('loading');
    setMountNonce((n) => n + 1);
  }, [clearTimers, updateStatus]);

  useEffect(() => {
    if (disabled) {
      updateStatus('verified');
      return;
    }
    if (missingSiteKeyInProd || !siteKey) {
      updateStatus('unavailable');
      onTokenChangeRef.current(undefined);
      return;
    }
    if (!containerRef.current) return;

    let cancelled = false;
    clearTimers();
    updateStatus('loading');

    const scheduleAutoRetry = () => {
      if (cancelled) return;
      if (retryCountRef.current < MAX_AUTO_RETRIES) {
        retryCountRef.current += 1;
        const delayMs = 1200 * retryCountRef.current;
        updateStatus('error');
        retryTimerRef.current = window.setTimeout(() => {
          if (!cancelled) {
            turnstileScriptPromise = null;
            setMountNonce((n) => n + 1);
          }
        }, delayMs);
      } else {
        updateStatus('unavailable');
      }
    };

    stalledTimerRef.current = window.setTimeout(() => {
      if (!cancelled) {
        onTokenChangeRef.current(undefined);
        scheduleAutoRetry();
      }
    }, VERIFY_TIMEOUT_MS);

    void loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore removal failures
          }
          widgetIdRef.current = null;
        }
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: surface === 'dark' ? 'dark' : 'light',
          retry: 'never',
          'refresh-expired': 'manual',
          'refresh-timeout': 'manual',
          callback: (token: string) => {
            if (cancelled) return;
            clearTimers();
            retryCountRef.current = 0;
            updateStatus('verified');
            onTokenChangeRef.current(token);
          },
          'expired-callback': () => {
            if (cancelled) return;
            onTokenChangeRef.current(undefined);
            updateStatus('loading');
          },
          'error-callback': () => {
            if (cancelled) return;
            clearTimers();
            onTokenChangeRef.current(undefined);
            scheduleAutoRetry();
            return true;
          },
          'timeout-callback': () => {
            if (cancelled) return;
            clearTimers();
            onTokenChangeRef.current(undefined);
            scheduleAutoRetry();
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          clearTimers();
          onTokenChangeRef.current(undefined);
          scheduleAutoRetry();
        }
      });

    return () => {
      cancelled = true;
      clearTimers();
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore cleanup failures
        }
        widgetIdRef.current = null;
      }
    };
  }, [clearTimers, disabled, missingSiteKeyInProd, mountNonce, siteKey, surface, updateStatus]);

  useEffect(() => {
    if (resetSignal > 0 && widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
        updateStatus('loading');
      } catch {
        // ignore reset failures
      }
      onTokenChangeRef.current(undefined);
    }
  }, [resetSignal, updateStatus]);

  if (disabled || !siteKey) {
    if (missingSiteKeyInProd) {
      return (
        <div
          className={`flex items-center gap-2 p-2.5 rounded-lg border text-[11px] ${
            surface === 'dark'
              ? 'bg-dp-ink-input border-dp-accent-dark/30 text-dp-on-dark/80'
              : 'bg-dp-paper-muted border-dp-ink/15 text-dp-ink-soft'
          }`}
        >
          <ShieldCheck className="w-4 h-4 shrink-0 text-dp-accent-deep" />
          <span>
            {lang === 'bn'
              ? 'উন্নত সার্ভার সুরক্ষা সক্রিয় আছে — আপনি নিশ্চিন্তে অর্ডার সম্পন্ন করতে পারেন।'
              : 'Protected by server-side order verification. You may complete your order safely.'}
          </span>
        </div>
      );
    }
    return null;
  }

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        className={status === 'unavailable' ? 'hidden' : 'min-h-[65px]'}
      />
      {status === 'error' && (
        <div
          className={`flex items-center justify-between gap-2 text-[11px] px-3 py-2 rounded-lg border ${
            surface === 'dark'
              ? 'bg-amber-950/35 border-amber-400/30 text-amber-200'
              : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <span>
            {lang === 'bn'
              ? 'নিরাপত্তা যাচাই পুনরায় চেষ্টা করা হচ্ছে...'
              : 'Retrying security check automatically...'}
          </span>
          <button
            type="button"
            onClick={handleManualRetry}
            className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{lang === 'bn' ? 'রিসেট' : 'Retry'}</span>
          </button>
        </div>
      )}
      {status === 'unavailable' && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 text-[11px] px-3 py-2.5 rounded-lg border ${
            surface === 'dark'
              ? 'bg-emerald-950/30 border-emerald-400/25 text-emerald-200'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'bn'
                ? 'সিকিউরিটি উইজেট লোড না হলেও সার্ভার সুরক্ষা চালু আছে — আপনি নিশ্চিন্তে অর্ডার করতে পারবেন।'
                : 'Security check is temporarily unreachable, so protected fallback verification is active. You can complete your purchase normally.'}
            </span>
          </span>
          <button
            type="button"
            onClick={handleManualRetry}
            className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{lang === 'bn' ? 'আবার চেষ্টা' : 'Retry'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
