import { useState, type ChangeEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eraser,
  ImagePlus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Language, SiteCMSConfig } from '../../lib/commerce';
import { toReadableErrorMessage } from '../../lib/readableError';
import { HERO_SLIDE_DEFAULT_MS, HERO_SLIDE_MAX_MS, HERO_SLIDE_MIN_MS } from '../HeroMediaFrame';
import { AdminUploadThumb } from './AdminUploadThumb';

interface AdminHeroCmsPanelProps {
  lang: Language;
  cms: SiteCMSConfig;
  setCms: (next: SiteCMSConfig) => void;
  onUploadImage: (
    file: File,
    folder: 'site' | 'promos',
    onUploaded: (url: string) => void,
    compressionRole?: 'hero' | 'site' | 'logo'
  ) => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

/**
 * Zero-dependency browser Canvas solid-background remover for offer badge artwork.
 * Samples the 4 corners, computes average background RGB, and makes near-matching pixels transparent.
 */
async function removeSolidBackgroundFromImageUrl(imageUrl: string, tolerance = 42): Promise<File> {
  const res = await fetch(imageUrl, { mode: 'cors' });
  if (!res.ok) throw new Error('Unable to read badge image for background removal.');
  const blob = await res.blob();
  const bitmap = await createImageBitmap(bitmapSafeBlob(blob));
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Canvas context unavailable in this browser.');
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = img.data;
  const w = canvas.width;
  const h = canvas.height;

  const samplePoints = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  for (const [x, y] of samplePoints) {
    const i = (y * w + x) * 4;
    rSum += data[i];
    gSum += data[i + 1];
    bSum += data[i + 2];
  }
  const bgR = rSum / 4;
  const bgG = gSum / 4;
  const bgB = bSum / 4;

  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - bgR;
    const dg = data[i + 1] - bgG;
    const db = data[i + 2] - bgB;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    if (dist <= tolerance) {
      data[i + 3] = 0;
    } else if (dist <= tolerance + 18) {
      data[i + 3] = Math.round(((dist - tolerance) / 18) * data[i + 3]);
    }
  }
  ctx.putImageData(img, 0, 0);

  const outBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!outBlob) throw new Error('Could not export transparent PNG badge.');
  return new File([outBlob], `hero-badge-nobg-${Date.now()}.png`, { type: 'image/png' });
}

function bitmapSafeBlob(blob: Blob): Blob {
  return blob;
}

export function AdminHeroCmsPanel({
  lang,
  cms,
  setCms,
  onUploadImage,
  onNotice,
  onError,
}: AdminHeroCmsPanelProps) {
  const [removingBg, setRemovingBg] = useState(false);

  const slides = cms.heroSlides || [];
  const intervalMs = Math.max(
    HERO_SLIDE_MIN_MS,
    Math.min(HERO_SLIDE_MAX_MS, cms.heroSlideIntervalMs || HERO_SLIDE_DEFAULT_MS)
  );
  const badge = cms.heroOfferBadge || {
    enabled: false,
    imageUrl: '',
    sizePx: 96,
    textBn: 'ঈদ\nঅফার',
    textEn: 'NEW\nOFFER',
    bgColor: '#0b2a2e',
    textColor: '#e6c57a',
    href: '/shop',
  };

  const updateBadge = (patch: Partial<NonNullable<SiteCMSConfig['heroOfferBadge']>>) => {
    setCms({
      ...cms,
      heroOfferBadge: {
        ...badge,
        ...patch,
      },
    });
  };

  const addSlide = (imageUrl: string) => {
    if (slides.length >= 10) {
      onError(
        lang === 'bn'
          ? 'সর্বোচ্চ ১০টি হিরো স্লাইড যোগ করা যাবে।'
          : 'Maximum 10 hero slideshow images allowed.'
      );
      return;
    }
    const next = [
      ...slides,
      {
        id: `slide-${Date.now()}`,
        imageUrl,
        captionBn: 'নতুন ফ্যাক্টরি ব্যাচ',
        captionEn: 'Atelier Loom Release',
        href: '/collections',
      },
    ];
    setCms({
      ...cms,
      heroSlides: next,
      heroImageUrl: next[0]?.imageUrl || cms.heroImageUrl,
    });
  };

  const moveSlide = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= slides.length) return;
    const next = [...slides];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setCms({ ...cms, heroSlides: next });
  };

  const removeSlide = (id: string) => {
    const next = slides.filter((s) => s.id !== id);
    setCms({ ...cms, heroSlides: next });
  };

  const updateSlide = (
    idx: number,
    patch: Partial<NonNullable<SiteCMSConfig['heroSlides']>[number]>
  ) => {
    const next = [...slides];
    next[idx] = { ...next[idx], ...patch };
    setCms({ ...cms, heroSlides: next });
  };

  const handleRemoveBadgeBg = async () => {
    if (!badge.imageUrl) return;
    setRemovingBg(true);
    try {
      const transparentFile = await removeSolidBackgroundFromImageUrl(badge.imageUrl, 45);
      await onUploadImage(
        transparentFile,
        'site',
        (url) => {
          updateBadge({ imageUrl: url });
          onNotice(
            lang === 'bn'
              ? 'ব্যাজ ইমেজের সলিড ব্যাকগ্রাউন্ড রিমুভ হয়েছে।'
              : 'Solid background removed and transparent badge uploaded.'
          );
        },
        'logo'
      );
    } catch (err) {
      onError(toReadableErrorMessage(err, 'Background removal failed.'));
    } finally {
      setRemovingBg(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* AppX v2.1 Hero Mode, Ambient Effect, Video URL & Rotating Logo Toggle */}
      <div className="rounded-xl border border-dp-accent/35 bg-dp-paper-muted/50 p-4 space-y-3">
        <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold">
          {lang === 'bn'
            ? 'হিরো মোড, অ্যাম্বিয়েন্ট ইফেক্ট ও লোগো ব্যাজ'
            : 'Hero Display Mode, Ambient Effect & Logo Badge'}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="hero-mode-select" className="block text-xs text-dp-ink-soft mb-1">
              {lang === 'bn' ? 'হিরো মোড' : 'Hero Mode'}
            </label>
            <select
              id="hero-mode-select"
              value={cms.heroMode || 'slideshow'}
              onChange={(e) =>
                setCms({
                  ...cms,
                  heroMode: e.target.value as 'static' | 'slideshow' | 'video',
                })
              }
              className="atelier-input text-xs py-1.5"
            >
              <option value="static">Static (Single Hero Image)</option>
              <option value="slideshow">Slideshow (Up to 10 Slides)</option>
              <option value="video">Video (MP4 / WebM Loop)</option>
            </select>
          </div>

          <div>
            <label htmlFor="hero-ambient-select" className="block text-xs text-dp-ink-soft mb-1">
              {lang === 'bn' ? 'অ্যাম্বিয়েন্ট ইফেক্ট' : 'Ambient Effect'}
            </label>
            <select
              id="hero-ambient-select"
              value={cms.heroAmbientEffect || 'none'}
              onChange={(e) =>
                setCms({
                  ...cms,
                  heroAmbientEffect: e.target.value as 'none' | 'rain' | 'glow_blur',
                })
              }
              className="atelier-input text-xs py-1.5"
            >
              <option value="none">None (Clean)</option>
              <option value="rain">Rain (Soft Light Streaks)</option>
              <option value="glow_blur">Glow Blur (Editorial Aura)</option>
            </select>
          </div>

          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-dp-ink cursor-pointer">
              <input
                type="checkbox"
                checked={cms.heroShowLogoBadge !== false}
                onChange={(e) => setCms({ ...cms, heroShowLogoBadge: e.target.checked })}
                className="accent-dp-accent w-4 h-4"
              />
              <span>
                {lang === 'bn' ? 'ঘূর্ণায়মান ক্রেস্ট লোগো দেখান' : 'Show Rotating Logo Badge'}
              </span>
            </label>
          </div>
        </div>

        {(cms.heroMode === 'video' || Boolean(cms.heroVideoUrl)) && (
          <div>
            <label htmlFor="hero-video-url" className="block text-xs text-dp-ink-soft mb-1">
              {lang === 'bn' ? 'হিরো ভিডিও URL (MP4 / WebM)' : 'Hero Video URL (MP4 / WebM)'}
            </label>
            <input
              id="hero-video-url"
              type="url"
              value={cms.heroVideoUrl || ''}
              onChange={(e) => setCms({ ...cms, heroVideoUrl: e.target.value })}
              placeholder="https://.../hero-loop.mp4"
              className="atelier-input text-xs py-1.5 font-mono-num"
            />
          </div>
        )}
      </div>

      {/* Hero Slideshow Configurator (1–10 images, 3–5s interval) */}
      <div className="rounded-xl border border-dp-accent/35 bg-dp-paper-muted/50 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dp-ink/10 pb-3">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {lang === 'bn'
                  ? 'হিরো স্লাইডশো অ্যানিমেশন (সর্বোচ্চ ১০টি)'
                  : 'Hero Slideshow Animation (Up to 10 Slides)'}
              </span>
            </div>
            <p className="text-[11px] text-dp-ink-soft mt-0.5">
              {lang === 'bn'
                ? 'একাধিক ছবি ৩–৫ সেকেন্ড পরপর স্মুথ ক্রসফেড অ্যানিমেশনে ঘুরবে (মাউস রাখলে থেমে যাবে)।'
                : 'Multiple hero photos auto-crossfade every 3–5 seconds with pause-on-hover.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AdminUploadThumb
              url={slides.length > 0 ? slides[slides.length - 1]?.imageUrl : ''}
              alt={lang === 'bn' ? 'সর্বশেষ স্লাইড প্রিভিউ' : 'Latest hero slide preview'}
              objectFit="cover"
              size="sm"
            />
            <label className="atelier-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs cursor-pointer">
              <ImagePlus className="w-3.5 h-3.5 text-dp-accent-deep" />
              <span>{lang === 'bn' ? 'স্লাইড আপলোড' : 'Upload Slide'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                disabled={slides.length >= 10}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void onUploadImage(f, 'site', addSlide, 'hero');
                }}
              />
            </label>
            <button
              type="button"
              disabled={slides.length >= 10}
              onClick={() => addSlide(cms.heroImageUrl)}
              className="atelier-btn-secondary px-3 py-1.5 text-xs disabled:opacity-45"
            >
              {lang === 'bn' ? '+ খালি স্লাইড' : '+ Add Slide URL'}
            </button>
          </div>
        </div>

        {/* Interval Slider: 3.0s – 5.0s */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="hero-slide-interval" className="font-medium text-dp-ink">
                {lang === 'bn'
                  ? 'স্লাইড পরিবর্তনের সময় (৩–৫ সেকেন্ড)'
                  : 'Slide Rotation Interval (3–5 seconds)'}
              </label>
              <span className="font-mono-num font-semibold text-dp-accent-deep">
                {(intervalMs / 1000).toFixed(1)}s ({intervalMs}ms)
              </span>
            </div>
            <input
              id="hero-slide-interval"
              type="range"
              min={HERO_SLIDE_MIN_MS}
              max={HERO_SLIDE_MAX_MS}
              step={250}
              value={intervalMs}
              onChange={(e) => setCms({ ...cms, heroSlideIntervalMs: Number(e.target.value) })}
              className="w-full accent-dp-accent cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono-num text-dp-ink-soft">
              <span>3.0s</span>
              <span>4.0s</span>
              <span>5.0s</span>
            </div>
          </div>

          <div className="text-[11px] text-dp-ink-soft bg-white rounded-lg border border-dp-ink/10 px-3 py-2">
            <span className="font-semibold text-dp-ink">
              {slides.length}/10 {lang === 'bn' ? 'টি স্লাইড সক্রিয়' : 'slides configured'}
            </span>
            <p className="mt-0.5">
              {lang === 'bn'
                ? 'কোনো স্লাইড না থাকলে উপরের মূল Hero Image ব্যবহৃত হবে।'
                : 'If empty, the primary Hero Image URL above is shown as a single frame.'}
            </p>
          </div>
        </div>

        {/* Slide Items List */}
        {slides.length > 0 && (
          <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
            {slides.map((slide, idx) => (
              <div
                key={slide.id || idx}
                className="flex flex-col sm:flex-row gap-3 p-3 rounded-lg bg-white border border-dp-ink/12"
              >
                <img
                  src={slide.imageUrl}
                  alt={`Slide ${idx + 1}`}
                  className="w-full sm:w-20 h-24 rounded-md object-cover border border-dp-ink/10 shrink-0 bg-dp-paper-muted"
                />
                <div className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-2 gap-2">
                  <div className="md:col-span-2 flex gap-2">
                    <input
                      value={slide.imageUrl}
                      onChange={(e) => updateSlide(idx, { imageUrl: e.target.value })}
                      placeholder="Image URL"
                      className="atelier-input text-[11px] py-1.5 font-mono-num flex-1"
                    />
                    <label className="atelier-btn-secondary px-2.5 py-1.5 text-[11px] cursor-pointer inline-flex items-center gap-1 shrink-0">
                      <Upload className="w-3 h-3 text-dp-accent-deep" />
                      <span>Upload</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e: ChangeEvent<HTMLInputElement>) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) {
                            void onUploadImage(
                              f,
                              'site',
                              (url) => updateSlide(idx, { imageUrl: url }),
                              'hero'
                            );
                          }
                        }}
                      />
                    </label>
                  </div>
                  <input
                    value={slide.captionBn || ''}
                    onChange={(e) => updateSlide(idx, { captionBn: e.target.value })}
                    placeholder="Caption (BN)"
                    className="atelier-input text-xs py-1.5"
                  />
                  <input
                    value={slide.captionEn || ''}
                    onChange={(e) => updateSlide(idx, { captionEn: e.target.value })}
                    placeholder="Caption (EN)"
                    className="atelier-input text-xs py-1.5"
                  />
                  <input
                    value={slide.href || ''}
                    onChange={(e) => updateSlide(idx, { href: e.target.value })}
                    placeholder="Link (e.g. /collections or /shop)"
                    className="atelier-input text-xs py-1.5 md:col-span-2 font-mono-num"
                  />
                </div>
                <div className="flex sm:flex-col justify-end gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveSlide(idx, -1)}
                    aria-label="Move slide up"
                    className="p-1.5 rounded border border-dp-ink/12 hover:bg-dp-paper-muted disabled:opacity-35"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === slides.length - 1}
                    onClick={() => moveSlide(idx, 1)}
                    aria-label="Move slide down"
                    className="p-1.5 rounded border border-dp-ink/12 hover:bg-dp-paper-muted disabled:opacity-35"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSlide(slide.id)}
                    aria-label="Remove slide"
                    className="p-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Hero Offer Badge Configurator (56–180px + Solid-BG Remover) */}
      <div className="rounded-xl border border-dp-accent/35 bg-dp-paper-muted/50 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dp-ink/10 pb-3">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold">
              {lang === 'bn' ? 'হিরো অফার ব্যাজ (ইমেজ মার্জিনের ভেতর)' : 'Hero Offer Badge (Inside Image Margin)'}
            </div>
            <p className="text-[11px] text-dp-ink-soft mt-0.5">
              {lang === 'bn'
                ? 'ছবি অথবা টেক্সট ব্যাজ চালু করুন, সাইজ (56–180px) ঠিক করুন এবং সলিড ব্যাকগ্রাউন্ড রিমুভ করুন।'
                : 'Toggle a promotional badge inside the hero corner with 56–180px sizing and solid-BG removal.'}
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-dp-ink cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(badge.enabled)}
              onChange={(e) => updateBadge({ enabled: e.target.checked })}
              className="accent-dp-accent w-4 h-4"
            />
            <span>{badge.enabled ? (lang === 'bn' ? 'চালু' : 'Enabled') : (lang === 'bn' ? 'বন্ধ' : 'Disabled')}</span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_200px] gap-4 items-start">
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-dp-ink-soft mb-1">
                  Badge Text (BN)
                </label>
                <input
                  value={badge.textBn || ''}
                  onChange={(e) => updateBadge({ textBn: e.target.value })}
                  placeholder="যেমন: ঈদ অফার"
                  className="atelier-input text-xs py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs text-dp-ink-soft mb-1">
                  Badge Text (EN)
                </label>
                <input
                  value={badge.textEn || ''}
                  onChange={(e) => updateBadge({ textEn: e.target.value })}
                  placeholder="e.g. 20% OFF"
                  className="atelier-input text-xs py-1.5"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="hero-badge-size" className="text-dp-ink-soft">
                  {lang === 'bn' ? 'ব্যাজ সাইজ (56–180px)' : 'Badge Size (56–180px)'}
                </label>
                <span className="font-mono-num font-semibold text-dp-accent-deep">
                  {Math.max(56, Math.min(180, badge.sizePx || 96))}px
                </span>
              </div>
              <input
                id="hero-badge-size"
                type="range"
                min={56}
                max={180}
                step={2}
                value={Math.max(56, Math.min(180, badge.sizePx || 96))}
                onChange={(e) => updateBadge({ sizePx: Number(e.target.value) })}
                className="w-full accent-dp-accent cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-dp-ink-soft mb-1">Background Color</label>
                <input
                  type="color"
                  value={badge.bgColor || '#0b2a2e'}
                  onChange={(e) => updateBadge({ bgColor: e.target.value })}
                  className="w-full h-9 rounded border border-dp-ink/15 bg-white cursor-pointer p-0.5"
                />
              </div>
              <div>
                <label className="block text-xs text-dp-ink-soft mb-1">Text Color</label>
                <input
                  type="color"
                  value={badge.textColor || '#e6c57a'}
                  onChange={(e) => updateBadge({ textColor: e.target.value })}
                  className="w-full h-9 rounded border border-dp-ink/15 bg-white cursor-pointer p-0.5"
                />
              </div>
              <div>
                <label className="block text-xs text-dp-ink-soft mb-1">Badge Link</label>
                <input
                  value={badge.href || ''}
                  onChange={(e) => updateBadge({ href: e.target.value })}
                  placeholder="/shop"
                  className="atelier-input text-xs py-1.5 font-mono-num"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <AdminUploadThumb
                url={badge.imageUrl || ''}
                alt={lang === 'bn' ? 'অফার ব্যাজ প্রিভিউ' : 'Hero offer badge preview'}
                objectFit="contain"
                size="sm"
              />
              <input
                value={badge.imageUrl || ''}
                onChange={(e) => updateBadge({ imageUrl: e.target.value })}
                placeholder="Optional badge image URL (PNG/WebP)"
                className="atelier-input text-xs py-1.5 font-mono-num flex-1 min-w-[180px]"
              />
              <label className="atelier-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-dp-accent-deep" />
                <span>{lang === 'bn' ? 'ব্যাজ আপলোড' : 'Upload Badge'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) {
                      void onUploadImage(f, 'site', (url) => updateBadge({ imageUrl: url }), 'logo');
                    }
                  }}
                />
              </label>
              {badge.imageUrl && (
                <>
                  <button
                    type="button"
                    disabled={removingBg}
                    onClick={() => void handleRemoveBadgeBg()}
                    className="atelier-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-dp-accent-deep disabled:opacity-50"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>{removingBg ? 'Removing...' : 'Remove Solid BG'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateBadge({ imageUrl: '' })}
                    className="atelier-btn-secondary px-2.5 py-1.5 text-xs"
                  >
                    Clear
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Live Mini Preview */}
          <div className="rounded-lg border border-dp-ink/15 bg-dp-ink aspect-square flex flex-col items-center justify-center p-3 gap-2">
            <span className="text-[9px] uppercase tracking-widest text-dp-on-dark/60">
              Live Preview
            </span>
            <div
              style={{
                width: `${Math.min(130, Math.max(56, badge.sizePx || 96))}px`,
                height: `${Math.min(130, Math.max(56, badge.sizePx || 96))}px`,
                backgroundColor: badge.imageUrl ? 'transparent' : badge.bgColor || '#0b2a2e',
                color: badge.textColor || '#e6c57a',
              }}
              className={`flex items-center justify-center text-center ${
                badge.imageUrl
                  ? ''
                  : 'rounded-full border border-dp-accent/55 shadow-lg p-2'
              }`}
            >
              {badge.imageUrl ? (
                <img
                  src={badge.imageUrl}
                  alt="Badge preview"
                  className="w-full h-full object-contain"
                />
              ) : (
                <span className="text-[11px] font-bold uppercase leading-tight whitespace-pre-line">
                  {(lang === 'bn' ? badge.textBn : badge.textEn) || 'OFFER'}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
