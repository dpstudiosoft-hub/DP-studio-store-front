import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Download, Film, ImagePlus, Trash2 } from 'lucide-react';
import type { Language } from '../../lib/commerce';
import { validateMediaUploadFile } from '../../lib/supabaseStorage';

interface ReelSlideItem {
  id: string;
  name: string;
  url: string;
}

interface AdminPromoReelBuilderProps {
  lang: Language;
}

const REEL_WIDTH = 540;
const REEL_HEIGHT = 960;
const REEL_FPS = 15;
const REEL_VIDEO_BPS = 450_000;
const MAX_REEL_SLIDES = 4;

function pickSupportedWebmMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const candidate of [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ]) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return '';
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode slide image.'));
    img.src = src;
  });
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  scaleFactor: number,
  alpha: number
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const imgRatio = (img.naturalWidth || img.width) / Math.max(1, img.naturalHeight || img.height);
  const boxRatio = REEL_WIDTH / REEL_HEIGHT;
  let drawW = REEL_WIDTH;
  let drawH = REEL_HEIGHT;
  if (imgRatio > boxRatio) {
    drawH = REEL_HEIGHT * scaleFactor;
    drawW = drawH * imgRatio;
  } else {
    drawW = REEL_WIDTH * scaleFactor;
    drawH = drawW / imgRatio;
  }
  const offsetX = (REEL_WIDTH - drawW) / 2;
  const offsetY = (REEL_HEIGHT - drawH) / 2;
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
  ctx.restore();
}

export function AdminPromoReelBuilder({ lang }: AdminPromoReelBuilderProps) {
  const [slides, setSlides] = useState<ReelSlideItem[]>([]);
  const [headline, setHeadline] = useState('');
  const [priceTag, setPriceTag] = useState('');
  const [secondsPerSlide, setSecondsPerSlide] = useState(2);
  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [outputUrl, setOutputUrl] = useState('');
  const [outputKb, setOutputKb] = useState(0);
  const slideUrlsRef = useRef<string[]>([]);
  const outputUrlRef = useRef('');

  useEffect(() => {
    slideUrlsRef.current = slides.map((s) => s.url);
  }, [slides]);

  useEffect(() => {
    outputUrlRef.current = outputUrl;
  }, [outputUrl]);

  useEffect(() => {
    return () => {
      for (const u of slideUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      if (outputUrlRef.current) {
        URL.revokeObjectURL(outputUrlRef.current);
      }
    };
  }, []);

  function handleSelectSlides(e: ChangeEvent<HTMLInputElement>) {
    setErrorMsg('');
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const remaining = Math.max(0, MAX_REEL_SLIDES - slides.length);
    if (remaining === 0) {
      setErrorMsg(`Maximum ${MAX_REEL_SLIDES} images allowed per promo reel.`);
      return;
    }

    const nextItems: ReelSlideItem[] = [];
    for (const file of Array.from(fileList).slice(0, remaining)) {
      const check = validateMediaUploadFile(file);
      if (!check.ok) {
        setErrorMsg(check.error || 'Only PNG, JPEG, or WebP images are supported.');
        continue;
      }
      nextItems.push({
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        url: URL.createObjectURL(file),
      });
    }
    if (nextItems.length > 0) {
      setSlides((prev) => [...prev, ...nextItems].slice(0, MAX_REEL_SLIDES));
    }
    e.target.value = '';
  }

  function handleRemoveSlide(id: string) {
    setSlides((prev) => {
      const target = prev.find((s) => s.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((s) => s.id !== id);
    });
  }

  async function handleBuildReel() {
    setErrorMsg('');
    if (slides.length < 2) {
      setErrorMsg(
        lang === 'bn'
          ? 'প্রোমো রিল তৈরি করতে কমপক্ষে ২টি ছবি নির্বাচন করুন।'
          : 'Select at least 2 images to build a promo reel.'
      );
      return;
    }

    const mimeType = pickSupportedWebmMime();
    const probeCanvas = document.createElement('canvas');
    if (!mimeType || typeof probeCanvas.captureStream !== 'function') {
      setErrorMsg(
        'Your browser does not support WebM MediaRecorder capture. Try a recent Chromium or Firefox browser.'
      );
      return;
    }

    setBuilding(true);
    setProgress(0);
    if (outputUrl) {
      URL.revokeObjectURL(outputUrl);
      setOutputUrl('');
      setOutputKb(0);
    }

    try {
      const loadedImages = await Promise.all(slides.map((s) => loadHtmlImage(s.url)));
      const canvas = document.createElement('canvas');
      canvas.width = REEL_WIDTH;
      canvas.height = REEL_HEIGHT;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not initialize 2D canvas context.');

      const stream = canvas.captureStream(REEL_FPS);
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: REEL_VIDEO_BPS,
      });

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const stoppedPromise = new Promise<Blob>((resolve, reject) => {
        recorder.onerror = () => reject(new Error('Video recorder failed during reel export.'));
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
      });

      const safeSlideMs = Math.max(1200, Math.min(4000, Math.round(secondsPerSlide * 1000)));
      const totalDurationMs = loadedImages.length * safeSlideMs;
      const fadeMs = 450;
      const frameIntervalMs = Math.round(1000 / REEL_FPS);
      const cleanHeadline = headline.trim().slice(0, 64);
      const cleanPrice = priceTag.trim().slice(0, 24);

      recorder.start();
      const startTime = performance.now();

      while (true) {
        const elapsed = performance.now() - startTime;
        if (elapsed >= totalDurationMs) break;

        const slideIdx = Math.min(loadedImages.length - 1, Math.floor(elapsed / safeSlideMs));
        const withinSlideMs = elapsed - slideIdx * safeSlideMs;
        const slideRatio = Math.min(1, withinSlideMs / safeSlideMs);
        const zoom = 1 + slideRatio * 0.05;

        ctx.fillStyle = '#0f0e0d';
        ctx.fillRect(0, 0, REEL_WIDTH, REEL_HEIGHT);
        drawCoverImage(ctx, loadedImages[slideIdx], zoom, 1);

        if (slideIdx + 1 < loadedImages.length && withinSlideMs > safeSlideMs - fadeMs) {
          const blend = (withinSlideMs - (safeSlideMs - fadeMs)) / fadeMs;
          drawCoverImage(ctx, loadedImages[slideIdx + 1], 1, Math.max(0, Math.min(1, blend)));
        }

        // Bottom contrast gradient + DP Fashion brand caption
        const grad = ctx.createLinearGradient(0, REEL_HEIGHT - 280, 0, REEL_HEIGHT);
        grad.addColorStop(0, 'rgba(15,14,13,0)');
        grad.addColorStop(1, 'rgba(15,14,13,0.86)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, REEL_HEIGHT - 280, REEL_WIDTH, 280);

        if (cleanHeadline) {
          ctx.fillStyle = '#faf7f2';
          ctx.font = '600 30px Georgia, serif';
          ctx.textAlign = 'center';
          ctx.fillText(cleanHeadline, REEL_WIDTH / 2, REEL_HEIGHT - 122, REEL_WIDTH - 48);
        }

        if (cleanPrice) {
          ctx.fillStyle = '#c8a96e';
          ctx.font = '700 26px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(cleanPrice, REEL_WIDTH / 2, REEL_HEIGHT - 82, REEL_WIDTH - 48);
        }

        ctx.fillStyle = 'rgba(250,247,242,0.82)';
        ctx.font = '600 15px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('DP FASHION', REEL_WIDTH / 2, REEL_HEIGHT - 36);

        setProgress(Math.min(99, Math.round((elapsed / totalDurationMs) * 100)));
        await new Promise((r) => setTimeout(r, frameIntervalMs));
      }

      recorder.stop();
      const blob = await stoppedPromise;
      stream.getTracks().forEach((t) => t.stop());
      const nextUrl = URL.createObjectURL(blob);
      setOutputUrl(nextUrl);
      setOutputKb(Math.max(1, Math.round(blob.size / 1024)));
      setProgress(100);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export promo reel.');
    } finally {
      setBuilding(false);
    }
  }

  return (
    <div className="atelier-panel border-dp-accent/35 p-4 sm:p-5 space-y-3.5">
      <div className="border-b border-dp-ink/10 pb-2.5">
        <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
          <Film className="w-3.5 h-3.5" />
          <span>05 · Lightweight Promo Reel Builder</span>
        </div>
        <h3 className="font-display text-lg font-semibold text-dp-ink">
          {lang === 'bn'
            ? 'ব্রাউজার ক্যানভাস প্রোমো রিল (.webm)'
            : 'Build .webm Promo Reel (15 fps / 450 kbps)'}
        </h3>
        <p className="text-xs text-dp-ink-soft mt-0.5">
          Combines 2–4 product photos directly in your browser into a lightweight 540×960 vertical
          .webm reel at 15 fps / 450 kbps — zero server GPU or API usage.
        </p>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-4">
          <label className="block text-xs text-dp-ink-soft mb-1.5">Add Slide Images (2–4 max)</label>
          <label className="atelier-btn-secondary w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs cursor-pointer">
            <ImagePlus className="w-3.5 h-3.5 text-dp-accent-deep" />
            <span>{slides.length < MAX_REEL_SLIDES ? `Add Images (${slides.length}/${MAX_REEL_SLIDES})` : 'Max 4 Selected'}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              disabled={building || slides.length >= MAX_REEL_SLIDES}
              className="hidden"
              onChange={handleSelectSlides}
            />
          </label>
        </div>
        <div className="md:col-span-4">
          <label className="block text-xs text-dp-ink-soft mb-1.5">Headline Overlay (optional)</label>
          <input
            value={headline}
            onChange={(e) => setHeadline(e.target.value.slice(0, 64))}
            placeholder="e.g. Eid Lawn Collection"
            className="atelier-input text-xs py-2"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs text-dp-ink-soft mb-1.5">Price Tag (optional)</label>
          <input
            value={priceTag}
            onChange={(e) => setPriceTag(e.target.value.slice(0, 24))}
            placeholder="BDT 3,850"
            className="atelier-input text-xs py-2 font-mono-num"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs text-dp-ink-soft mb-1.5">Sec / Slide</label>
          <input
            type="number"
            min={1.2}
            max={4}
            step={0.2}
            value={secondsPerSlide}
            onChange={(e) => setSecondsPerSlide(Number(e.target.value) || 2)}
            className="atelier-input text-xs py-2 font-mono-num"
          />
        </div>
      </div>

      {slides.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {slides.map((slide, idx) => (
            <div
              key={slide.id}
              className="relative rounded-lg overflow-hidden border border-dp-ink/15 bg-dp-paper-muted aspect-[9/12]"
            >
              <img src={slide.url} alt={slide.name} className="w-full h-full object-cover" />
              <div className="absolute inset-x-0 bottom-0 px-2 py-1 bg-black/55 text-[10px] text-white flex items-center justify-between gap-1">
                <span className="truncate font-mono-num">Slide {idx + 1}</span>
                <button
                  type="button"
                  disabled={building}
                  onClick={() => handleRemoveSlide(slide.id)}
                  aria-label={`Remove ${slide.name}`}
                  className="text-white/90 hover:text-red-300 disabled:opacity-40"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={building || slides.length < 2}
          onClick={() => void handleBuildReel()}
          className="atelier-btn-primary px-5 py-2.5 text-xs disabled:opacity-50 inline-flex items-center gap-1.5"
        >
          <Film className="w-3.5 h-3.5" />
          <span>{building ? `Rendering Reel (${progress}%)...` : 'Export .webm Reel'}</span>
        </button>

        {outputUrl && (
          <a
            href={outputUrl}
            download={`dp-fashion-reel-${Date.now()}.webm`}
            className="atelier-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-dp-accent-deep" />
            <span>Download .webm (~{outputKb} KB)</span>
          </a>
        )}
      </div>

      {outputUrl && (
        <div className="pt-2">
          <video
            src={outputUrl}
            controls
            playsInline
            className="w-full max-w-[260px] rounded-xl border border-dp-ink/15 bg-black"
          />
        </div>
      )}
    </div>
  );
}
