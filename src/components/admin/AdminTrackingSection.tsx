import type { FormEvent } from 'react';
import type { TrackingConfig } from '../../lib/commerce';

interface AdminTrackingSectionProps {
  tracking: TrackingConfig;
  setTracking: (next: TrackingConfig) => void;
  onSaveIntegrations: (e: FormEvent) => Promise<void>;
  onTestCapiRelay: () => Promise<void>;
  capiTestOutput: string;
}

export function AdminTrackingSection({
  tracking,
  setTracking,
  onSaveIntegrations,
  onTestCapiRelay,
  capiTestOutput,
}: AdminTrackingSectionProps) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      <form onSubmit={onSaveIntegrations} className="xl:col-span-6 atelier-panel p-4 sm:p-5 space-y-3.5">
        <h2 className="font-display text-lg font-semibold text-dp-ink">
          GA4, GTM, Stape sGTM, Meta CAPI &amp; TikTok Pixel
        </h2>
        <p className="text-xs text-dp-ink-soft leading-relaxed">
          Public Pixel/GA4/GTM IDs sync automatically to storefront scripts and respect customer
          Privacy preferences (Essential Only & GPC). Server-side tokens remain exclusively in
          Cloudflare Worker Secrets for SHA-256 PII relay at{' '}
          <span className="font-mono-num text-dp-ink">/api/tracking/meta-capi</span>.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-dp-ink-soft mb-1.5">
              GA4 Measurement ID (G-XXXX)
            </label>
            <input
              value={tracking.ga4MeasurementId}
              onChange={(e) => setTracking({ ...tracking, ga4MeasurementId: e.target.value })}
              placeholder="G-XXXXXXXXXX"
              className="atelier-input text-xs py-2 font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs text-dp-ink-soft mb-1.5">
              GTM Container ID (GTM-XXXX)
            </label>
            <input
              value={tracking.gtmContainerId}
              onChange={(e) => setTracking({ ...tracking, gtmContainerId: e.target.value })}
              placeholder="GTM-XXXXXXX"
              className="atelier-input text-xs py-2 font-mono-num"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs text-dp-ink-soft mb-1.5">
              Stape sGTM Server URL (HTTPS custom tagging subdomain)
            </label>
            <input
              value={tracking.stapeServerUrl}
              onChange={(e) => setTracking({ ...tracking, stapeServerUrl: e.target.value })}
              placeholder="https://sgtm.yourdomain.com"
              className="atelier-input text-xs py-2 font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs text-dp-ink-soft mb-1.5">Meta Business ID</label>
            <input
              value={tracking.metaBusinessId}
              onChange={(e) => setTracking({ ...tracking, metaBusinessId: e.target.value })}
              className="atelier-input text-xs py-2 font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs text-dp-ink-soft mb-1.5">Meta Pixel ID</label>
            <input
              value={tracking.metaPixelId}
              onChange={(e) => setTracking({ ...tracking, metaPixelId: e.target.value })}
              className="atelier-input text-xs py-2 font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs text-dp-ink-soft mb-1.5">TikTok Pixel ID</label>
            <input
              value={tracking.tiktokPixelId}
              onChange={(e) => setTracking({ ...tracking, tiktokPixelId: e.target.value })}
              className="atelier-input text-xs py-2 font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs text-dp-ink-soft mb-1.5">
              Search Console Verification Token
            </label>
            <input
              value={tracking.googleSiteVerification || ''}
              onChange={(e) =>
                setTracking({ ...tracking, googleSiteVerification: e.target.value })
              }
              placeholder="google-site-verification content"
              className="atelier-input text-xs py-2 font-mono-num"
            />
          </div>
        </div>
        <div className="space-y-2 pt-1">
          <label className="flex items-center gap-2 text-xs text-dp-ink cursor-pointer">
            <input
              type="checkbox"
              checked={tracking.metaCapiEnabled}
              onChange={(e) => setTracking({ ...tracking, metaCapiEnabled: e.target.checked })}
              className="accent-dp-accent"
            />
            <span>Enable Meta Server-Side Conversion API (CAPI) Deduplication</span>
          </label>
          <label className="flex items-center gap-2 text-xs text-dp-ink cursor-pointer">
            <input
              type="checkbox"
              checked={tracking.tiktokAdsEnabled}
              onChange={(e) => setTracking({ ...tracking, tiktokAdsEnabled: e.target.checked })}
              className="accent-dp-accent"
            />
            <span>Enable TikTok Pixel Browser Events</span>
          </label>
        </div>
        <button type="submit" className="atelier-btn-primary px-5 py-2.5 text-xs">
          Save Tracking Settings
        </button>
      </form>

      <div className="xl:col-span-6 atelier-panel p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between border-b border-dp-ink/10 pb-2.5">
          <h2 className="font-display text-lg font-semibold text-dp-ink">
            Meta CAPI Worker Diagnostics
          </h2>
          <button
            type="button"
            onClick={() => void onTestCapiRelay()}
            className="atelier-btn-secondary px-4 py-2 text-xs"
          >
            Send Test CAPI Event
          </button>
        </div>
        <p className="text-xs text-dp-ink-soft leading-relaxed">
          Every ViewContent, AddToCart, InitiateCheckout, Search, Lead, and Purchase event fires
          with a shared <span className="font-mono-num text-dp-accent-deep">event_id</span> across
          GTM dataLayer, GA4, Meta Pixel, TikTok Pixel, and Cloudflare Worker Meta CAPI.
        </p>
        {capiTestOutput && (
          <pre className="p-4 rounded-lg bg-dp-ink border border-dp-accent-dark/30 text-xs font-mono-num text-dp-on-dark whitespace-pre-wrap overflow-x-auto">
            {capiTestOutput}
          </pre>
        )}
      </div>
    </div>
  );
}
