import type { TrackingConfig } from './commerce';

export type TrackingConsentMode = 'granted' | 'essential';

const CONSENT_STORAGE_KEY = 'dp_tracking_consent_v1';

interface WindowTrackingGlobals extends Window {
  fbq?: ((...args: unknown[]) => void) & { callMethod?: unknown; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown };
  _fbq?: unknown;
  dataLayer?: Array<Record<string, unknown>>;
  gtag?: (...args: unknown[]) => void;
  ttq?: {
    track?: (eventName: string, payload?: Record<string, unknown>) => void;
    page?: () => void;
  };
}

let activeConfig: Partial<TrackingConfig> = {};
let initializedMetaId = '';
let initializedGtmId = '';
let initializedGa4Id = '';

export function getTrackingConsent(): TrackingConsentMode {
  if (typeof window === 'undefined') return 'essential';
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    return raw === 'granted' ? 'granted' : 'essential';
  } catch {
    return 'essential';
  }
}

export function setTrackingConsent(mode: TrackingConsentMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota / privacy mode restrictions
  }
}

function generateEventId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function initClientTrackingScripts(trackingPublic: Partial<TrackingConfig>): void {
  activeConfig = { ...activeConfig, ...trackingPublic };
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (getTrackingConsent() !== 'granted') return;

  const w = window as WindowTrackingGlobals;
  const metaEnv =
    typeof import.meta !== 'undefined'
      ? ((import.meta as { env?: Record<string, unknown> }).env ?? {})
      : {};

  const pixelId = (
    trackingPublic.metaPixelId ||
    (typeof metaEnv.VITE_META_PIXEL_ID === 'string' ? metaEnv.VITE_META_PIXEL_ID : '')
  ).trim();
  const gtmId = (
    trackingPublic.gtmContainerId ||
    (typeof metaEnv.VITE_GTM_CONTAINER_ID === 'string' ? metaEnv.VITE_GTM_CONTAINER_ID : '')
  ).trim();
  const ga4Id = (trackingPublic.ga4MeasurementId || '').trim();

  if (pixelId && pixelId !== initializedMetaId && /^[0-9]{10,20}$/.test(pixelId)) {
    initializedMetaId = pixelId;
    if (!w.fbq) {
      const fbqFn = function (...args: unknown[]) {
        if (fbqFn.callMethod) {
          (fbqFn.callMethod as (...a: unknown[]) => void)(...args);
        } else {
          fbqFn.queue?.push(args);
        }
      } as NonNullable<WindowTrackingGlobals['fbq']>;
      fbqFn.push = fbqFn;
      fbqFn.loaded = true;
      fbqFn.version = '2.0';
      fbqFn.queue = [];
      w.fbq = fbqFn;
      w._fbq = fbqFn;

      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://connect.facebook.net/en_US/fbevents.js';
      document.head.appendChild(script);
    }
    w.fbq?.('init', pixelId);
  }

  if (gtmId && gtmId !== initializedGtmId && /^GTM-[A-Z0-9]+$/i.test(gtmId)) {
    initializedGtmId = gtmId;
    w.dataLayer = w.dataLayer || [];
    w.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`;
    document.head.appendChild(script);
  }

  if (ga4Id && ga4Id !== initializedGa4Id && /^G-[A-Z0-9]+$/i.test(ga4Id)) {
    initializedGa4Id = ga4Id;
    w.dataLayer = w.dataLayer || [];
    w.gtag =
      w.gtag ||
      function (...args: unknown[]) {
        w.dataLayer?.push({ gtagArgs: args });
      };
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Id)}`;
    document.head.appendChild(script);
    w.gtag('js', new Date());
    w.gtag('config', ga4Id);
  }
}

export interface TrackStoreEventParams {
  eventName:
    | 'PageView'
    | 'ViewContent'
    | 'AddToCart'
    | 'InitiateCheckout'
    | 'Purchase'
    | 'Search'
    | 'Lead';
  valueBDT?: number;
  currency?: string;
  orderNumber?: string;
  eventIdOverride?: string;
  contentIds?: string[];
  contentName?: string;
  contentCategory?: string;
  searchQuery?: string;
  userEmail?: string;
  userPhone?: string;
  externalId?: string;
}

export async function trackStoreEvent(params: TrackStoreEventParams): Promise<void> {
  if (typeof window === 'undefined') return;
  if (getTrackingConsent() !== 'granted') return;

  const w = window as WindowTrackingGlobals;
  const eventId =
    params.eventIdOverride ||
    (params.eventName === 'Purchase' && params.orderNumber
      ? `fc-purchase-${params.orderNumber}`
      : generateEventId(`fc-${params.eventName.toLowerCase()}`));

  const customData: Record<string, unknown> = {
    currency: params.currency || 'BDT',
    ...(typeof params.valueBDT === 'number' ? { value: params.valueBDT } : {}),
    ...(params.contentIds?.length ? { content_ids: params.contentIds, content_type: 'product' } : {}),
    ...(params.contentName ? { content_name: params.contentName } : {}),
    ...(params.contentCategory ? { content_category: params.contentCategory } : {}),
    ...(params.searchQuery ? { search_string: params.searchQuery } : {}),
    ...(params.orderNumber ? { order_id: params.orderNumber } : {}),
  };

  if (w.fbq && initializedMetaId) {
    w.fbq('track', params.eventName, customData, { eventID: eventId });
  }

  if (Array.isArray(w.dataLayer)) {
    w.dataLayer.push({
      event: params.eventName,
      event_id: eventId,
      ...customData,
    });
  }

  const shouldRelayCapi =
    Boolean(activeConfig.metaCapiEnabled) &&
    (params.eventName === 'ViewContent' ||
      params.eventName === 'AddToCart' ||
      params.eventName === 'InitiateCheckout' ||
      params.eventName === 'Purchase' ||
      params.eventName === 'Lead');

  if (!shouldRelayCapi) return;

  try {
    await fetch('/api/tracking/meta-capi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        eventName: params.eventName,
        eventId,
        eventSourceUrl: window.location.href,
        valueBDT: params.valueBDT,
        currency: 'BDT',
        orderNumber: params.orderNumber,
        contentIds: params.contentIds,
        contentName: params.contentName,
        userData: {
          email: params.userEmail,
          phone: params.userPhone,
          externalId: params.externalId,
        },
      }),
    });
  } catch {
    // Non-blocking CAPI telemetry
  }
}
