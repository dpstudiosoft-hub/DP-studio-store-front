import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Expand,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import { isValidPublicHttpUrl, type Language, type SiteCMSConfig } from '../lib/commerce';

const EMOJI_STRIP_RE = /[\p{Extended_Pictographic}\uFE0F]/gu;

export interface ParsedAboutSection {
  title: string;
  paragraphs: string[];
  bullets: string[];
}

export function stripAboutEmojis(text: string): string {
  return text.replace(EMOJI_STRIP_RE, '').replace(/\s{2,}/g, ' ').trim();
}

export function parseAboutCopy(raw: string): ParsedAboutSection[] {
  const cleaned = (raw || '')
    .split(/\r?\n/)
    .map((line) => stripAboutEmojis(line))
    .join('\n')
    .trim();
  if (!cleaned) return [];

  const blocks = cleaned
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  return blocks.map((block) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const paragraphs: string[] = [];
    const bullets: string[] = [];
    let title = '';

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^[-•*✓✔▪▸]\s+/.test(line)) {
        bullets.push(line.replace(/^[-•*✓✔▪▸]\s+/, '').trim());
      } else if (i === 0 && lines.length > 1 && line.length <= 68 && !/[.।!?]$/.test(line)) {
        title = line.replace(/:$/, '').trim();
      } else {
        paragraphs.push(line);
      }
    }

    return { title, paragraphs, bullets };
  });
}

interface AboutShowcasePageProps {
  cms: SiteCMSConfig;
  lang: Language;
  onNavigate?: (page: 'shop' | 'collections' | 'contact') => void;
}

const DEFAULT_FALLBACK_PHOTO = '/src/assets/images/dp_hero_editorial_1796980745036.jpg';

function ResilientPhoto({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const effectiveSrc = !failed && src && src.trim() ? src.trim() : DEFAULT_FALLBACK_PHOTO;

  return (
    <img
      src={effectiveSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        if (!failed) setFailed(true);
      }}
      className={className}
      loading="lazy"
      decoding="async"
    />
  );
}

export function AboutShowcasePage({ cms, lang, onNavigate }: AboutShowcasePageProps) {
  const pages = cms.pages;

  const groupGallery = useMemo(() => {
    const custom = Array.isArray(pages.aboutGroupGalleryUrls)
      ? pages.aboutGroupGalleryUrls.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean)
      : [];
    if (custom.length > 0) return custom;

    const fromHeroSlides = Array.isArray(cms.heroSlides)
      ? cms.heroSlides.map((s) => (s?.imageUrl || '').trim()).filter(Boolean)
      : [];
    const fallbackPool = [
      ...fromHeroSlides,
      cms.heroImageUrl || '',
      '/src/assets/images/dp_georgette_embroidery_1796980745198.jpg',
      '/src/assets/images/dp_swiss_lawn_pastel_1796980745554.jpg',
    ].filter(Boolean);

    return Array.from(new Set(fallbackPool)).slice(0, 6);
  }, [pages.aboutGroupGalleryUrls, cms.heroSlides, cms.heroImageUrl]);

  const showroomPhoto = useMemo(() => {
    const raw = (pages.aboutShowroomImageUrl || '').trim();
    if (raw) return raw;
    return cms.heroImageUrl || DEFAULT_FALLBACK_PHOTO;
  }, [pages.aboutShowroomImageUrl, cms.heroImageUrl]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxState, setLightboxState] = useState<{
    open: boolean;
    images: string[];
    index: number;
    caption: string;
  }>({ open: false, images: [], index: 0, caption: '' });

  const safeIndex = groupGallery.length > 0 ? activeIndex % groupGallery.length : 0;

  useEffect(() => {
    if (!lightboxState.open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setLightboxState((prev) => ({ ...prev, open: false }));
      } else if (e.key === 'ArrowRight') {
        setLightboxState((prev) => ({
          ...prev,
          index: prev.images.length > 0 ? (prev.index + 1) % prev.images.length : 0,
        }));
      } else if (e.key === 'ArrowLeft') {
        setLightboxState((prev) => ({
          ...prev,
          index:
            prev.images.length > 0
              ? (prev.index - 1 + prev.images.length) % prev.images.length
              : 0,
        }));
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxState.open]);

  const brandName = lang === 'bn' ? cms.brandNameBn || cms.brandNameEn : cms.brandNameEn;
  const introText = (lang === 'bn' ? pages.aboutBn : pages.aboutEn) || '';
  const parsedIntroSections = useMemo(() => parseAboutCopy(introText), [introText]);

  const visionTitle =
    (lang === 'bn' ? pages.aboutVisionTitleBn : pages.aboutVisionTitleEn) ||
    (lang === 'bn' ? 'আমাদের দৃষ্টিভঙ্গি' : 'Our Vision');
  const visionBody =
    (lang === 'bn' ? pages.aboutVisionBn : pages.aboutVisionEn) ||
    (lang === 'bn'
      ? 'নিজস্ব কারখানায় নিখুঁত সেলাই, বাছাইকৃত সুতা ও সময়োপযোগী নকশার মাধ্যমে প্রতিটি পরিবারে আভিজাত্য ও আস্থা পৌঁছে দেওয়া।'
      : 'To deliver enduring elegance and unhurried comfort through own-factory tailoring, selected natural yarns, and honest craftsmanship.');

  const passionTitle =
    (lang === 'bn' ? pages.aboutPassionTitleBn : pages.aboutPassionTitleEn) ||
    (lang === 'bn' ? 'আমাদের অনুরাগ ও লক্ষ্য' : 'Passion & Mission');
  const passionBody =
    (lang === 'bn' ? pages.aboutPassionBn : pages.aboutPassionEn) ||
    (lang === 'bn'
      ? 'প্রতিটি জর্জেট, সুইস লন ও কম্বড কটন থ্রি-পিস সীমিত ব্যাচে তৈরি হয়—যাতে রঙ, কাজ ও ফিনিশিং থাকে অটুট।'
      : 'Every georgette, Swiss lawn, and combed cotton ensemble is finished in small batches so weave, embroidery, and drape stay faithful.');

  const showroomLeftTitle =
    (lang === 'bn' ? pages.aboutShowroomLeftTitleBn : pages.aboutShowroomLeftTitleEn) ||
    (lang === 'bn' ? 'শোরুম অভিজ্ঞতা' : 'The Showroom Experience');
  const showroomLeftBody =
    (lang === 'bn' ? pages.aboutShowroomLeftBodyBn : pages.aboutShowroomLeftBodyEn) ||
    (lang === 'bn'
      ? 'সরাসরি কাপড়ের টেক্সচার ও রঙের সূক্ষ্মতা অনুভব করুন অথবা সারা বাংলাদেশে নিরাপদ হোম ডেলিভারিতে ঘরে বসেই অর্ডার করুন।'
      : 'Experience fabric weight and embroidery tones up close, or order online with dependable nationwide doorstep delivery.');

  const showroomRightTitle =
    (lang === 'bn' ? pages.aboutShowroomRightTitleBn : pages.aboutShowroomRightTitleEn) ||
    (lang === 'bn' ? 'ভিজিট ও যোগাযোগ' : 'Visit & Connect');
  const showroomRightBody =
    (lang === 'bn' ? pages.aboutShowroomRightBodyBn : pages.aboutShowroomRightBodyEn) || '';

  const address = lang === 'bn' ? pages.contactAddressBn : pages.contactAddressEn;
  const whatsappClean = (cms.socialLinks.whatsappNumber || '').replace(/[^\d]/g, '');
  const safeFacebookUrl = isValidPublicHttpUrl(cms.socialLinks.facebookUrl)
    ? cms.socialLinks.facebookUrl.trim()
    : '';
  const safeInstagramUrl = isValidPublicHttpUrl(cms.socialLinks.instagramUrl)
    ? cms.socialLinks.instagramUrl.trim()
    : '';
  const safeTiktokUrl = isValidPublicHttpUrl(cms.socialLinks.tiktokUrl || '')
    ? (cms.socialLinks.tiktokUrl || '').trim()
    : '';

  const handleGoCollections = () => {
    if (onNavigate) onNavigate('collections');
    else window.location.assign('/collections');
  };

  const handleGoContact = () => {
    if (onNavigate) onNavigate('contact');
    else window.location.assign('/contact');
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-12 sm:pt-16 pb-28 sm:pb-16 space-y-[clamp(2.5rem,5vw,4.5rem)]">
      {/* Centered Editorial Header */}
      <header className="text-center space-y-4 max-w-3xl mx-auto">
        <div className="inline-flex items-center gap-2 text-xs font-sans-ui font-semibold text-dp-accent-deep tracking-[0.14em] uppercase">
          <Sparkles className="w-3.5 h-3.5" />
          <span>
            {brandName} · {lang === 'bn' ? 'ফ্ল্যাগশিপ' : 'Flagship'}
          </span>
        </div>
        <h1 className="font-display font-semibold text-dp-ink text-[clamp(2.25rem,4.6vw,3.85rem)] leading-[1.12]">
          {lang === 'bn' ? 'আমাদের গল্প' : 'Our Story'}
        </h1>
      </header>

      {/* Upper Structured Narrative & Checklist Cards (harmonized with lower 3-column grid) */}
      {parsedIntroSections.length > 0 && (
        <section
          className={`grid grid-cols-1 gap-[clamp(1.25rem,2.4vw,2rem)] items-stretch ${
            parsedIntroSections.length >= 3
              ? 'md:grid-cols-2 lg:grid-cols-3'
              : parsedIntroSections.length === 2
                ? 'md:grid-cols-2 max-w-5xl mx-auto'
                : 'max-w-3xl mx-auto'
          }`}
        >
          {parsedIntroSections.map((sec, idx) => (
            <article
              key={`${sec.title || 'story'}-${idx}`}
              className="atelier-panel p-[clamp(1.35rem,2.2vw,1.9rem)] space-y-3"
            >
              {sec.title && (
                <h2 className="font-display text-xl font-semibold text-dp-ink">{sec.title}</h2>
              )}
              {sec.paragraphs.map((p, pIdx) => (
                <p
                  key={pIdx}
                  className="text-[15px] text-dp-ink-soft leading-[1.75]"
                >
                  {p}
                </p>
              ))}
              {sec.bullets.length > 0 && (
                <ul className="space-y-2 pt-1">
                  {sec.bullets.map((item, bIdx) => (
                    <li key={bIdx} className="flex items-start gap-2.5 text-sm text-dp-ink">
                      <CheckCircle2 className="w-4 h-4 text-dp-accent-deep shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
        </section>
      )}

      {/* Row 1: Fluid 3-Column Editorial Showcase (Mobile focal-photo-first) */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-[minmax(240px,1fr)_minmax(0,2.15fr)_minmax(240px,1fr)] gap-[clamp(1.25rem,2.4vw,2rem)] items-stretch">
        {/* Left Card: Our Vision (clean card, zero corner numbers) */}
        <article className="order-2 lg:order-1 atelier-panel p-[clamp(1.5rem,2.4vw,2.15rem)] flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <h2 className="font-display text-2xl font-semibold text-dp-ink">{visionTitle}</h2>
            <p className="text-[15px] text-dp-ink-soft leading-[1.75] whitespace-pre-line">
              {visionBody}
            </p>
          </div>
          <div className="pt-5 border-t border-dp-ink/10 space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-dp-accent-deep">
              <ShieldCheck className="w-4 h-4" />
              <span>{lang === 'bn' ? 'আমাদের অঙ্গীকার' : 'Guiding Promise'}</span>
            </div>
            <p className="text-xs text-dp-ink-soft leading-relaxed">
              {lang === 'bn'
                ? 'প্রতিটি ব্যাচে রঙের স্থায়িত্ব, সূক্ষ্ম এমব্রয়ডারি ও আরামদায়ক ফ্যাব্রিকের নিশ্চয়তা।'
                : 'Verified dye fastness, clean embroidery density, and breathable comfort in every release.'}
            </p>
          </div>
        </article>

        {/* Center Focal Stage: Group Photo Collection */}
        <div className="order-1 lg:order-2 md:col-span-2 lg:col-span-1 flex flex-col gap-3">
          <div className="relative rounded-2xl overflow-hidden border border-dp-ink/12 bg-dp-paper-muted aspect-[4/5] sm:aspect-[4/3] lg:aspect-auto lg:min-h-[460px] flex-1 group">
            <ResilientPhoto
              src={groupGallery[safeIndex] || DEFAULT_FALLBACK_PHOTO}
              alt={`${brandName} collection showcase`}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
            />
            <div className="dp-card-bottom-scrim absolute inset-x-0 bottom-0 p-4 sm:p-5 flex items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-semibold text-dp-on-dark">
                  {lang === 'bn' ? 'কালেকশন ও কারিগরি গ্যালারি' : 'Group Photo Collection'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() =>
                  setLightboxState({
                    open: true,
                    images: groupGallery,
                    index: safeIndex,
                    caption: lang === 'bn' ? 'কালেকশন ও কারিগরি গ্যালারি' : 'Group Photo Collection',
                  })
                }
                aria-label={lang === 'bn' ? 'পূর্ণস্ক্রিনে দেখুন' : 'View fullscreen'}
                className="w-10 h-10 rounded-full bg-dp-ink/75 text-dp-on-dark border border-dp-on-dark/25 inline-flex items-center justify-center hover:bg-dp-accent hover:text-dp-accent-ink transition-colors shrink-0"
              >
                <Expand className="w-4 h-4" />
              </button>
            </div>

            {groupGallery.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setActiveIndex((prev) => (prev - 1 + groupGallery.length) % groupGallery.length)
                  }
                  aria-label={lang === 'bn' ? 'আগের ছবি' : 'Previous photo'}
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-dp-paper-elevated/90 text-dp-ink border border-dp-ink/15 inline-flex items-center justify-center shadow-md hover:bg-dp-accent hover:text-dp-accent-ink transition-colors"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => (prev + 1) % groupGallery.length)}
                  aria-label={lang === 'bn' ? 'পরবর্তী ছবি' : 'Next photo'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-dp-paper-elevated/90 text-dp-ink border border-dp-ink/15 inline-flex items-center justify-center shadow-md hover:bg-dp-accent hover:text-dp-accent-ink transition-colors"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Clean Thumbnail Strip (Zero numeric index stamps) */}
          {groupGallery.length > 1 && (
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
              {groupGallery.map((url, idx) => {
                const isActive = idx === safeIndex;
                return (
                  <button
                    key={`${url}-${idx}`}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={lang === 'bn' ? 'ছবি পরিবর্তন করুন' : 'Select gallery photo'}
                    aria-pressed={isActive}
                    className={`aspect-square rounded-lg overflow-hidden border-2 transition-all ${
                      isActive
                        ? 'border-dp-accent ring-2 ring-dp-accent/30'
                        : 'border-dp-ink/10 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <ResilientPhoto
                      src={url}
                      alt={`${brandName} gallery`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Card: Passion & Mission */}
        <article className="order-3 atelier-panel p-[clamp(1.5rem,2.4vw,2.15rem)] flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <h2 className="font-display text-2xl font-semibold text-dp-ink">{passionTitle}</h2>
            <p className="text-[15px] text-dp-ink-soft leading-[1.75] whitespace-pre-line">
              {passionBody}
            </p>
          </div>
          <div className="pt-5 border-t border-dp-ink/10 space-y-3">
            <p className="text-xs text-dp-ink-soft leading-relaxed">
              {lang === 'bn'
                ? 'সর্বশেষ জর্জেট, সুইস লন ও প্রিমিয়াম কটন কালেকশন ঘুরে দেখুন।'
                : 'Discover our latest limited-run georgette, Swiss lawn, and cotton editions.'}
            </p>
            <button
              type="button"
              onClick={handleGoCollections}
              className="atelier-btn-primary w-full min-h-[44px] px-4 py-2.5 text-xs inline-flex items-center justify-center gap-2"
            >
              <span>{lang === 'bn' ? 'কালেকশন দেখুন' : 'Explore Collections'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </article>
      </section>

      {/* Section Divider */}
      <div className="flex items-center gap-4">
        <span className="flex-1 h-px bg-dp-ink/12" />
        <h2 className="font-display text-xl sm:text-2xl font-semibold text-dp-ink text-center px-2">
          {lang === 'bn' ? 'আমাদের ফ্ল্যাগশিপ শোরুম' : 'Our Flagship Space'}
        </h2>
        <span className="flex-1 h-px bg-dp-ink/12" />
      </div>

      {/* Row 2: Showroom Experience | Flagship Showroom | Visit & Connect */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-[minmax(240px,1fr)_minmax(0,2.15fr)_minmax(240px,1fr)] gap-[clamp(1.25rem,2.4vw,2rem)] items-stretch">
        {/* Left Card: Showroom Experience */}
        <article className="order-2 lg:order-1 atelier-panel p-[clamp(1.5rem,2.4vw,2.15rem)] flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <h3 className="font-display text-2xl font-semibold text-dp-ink">
              {showroomLeftTitle}
            </h3>
            <p className="text-[15px] text-dp-ink-soft leading-[1.75] whitespace-pre-line">
              {showroomLeftBody}
            </p>
          </div>
          <div className="pt-5 border-t border-dp-ink/10 space-y-2 text-xs text-dp-ink-soft">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-dp-accent-deep shrink-0" />
              <span>
                {lang === 'bn'
                  ? 'ঢাকা, সাব-ঢাকা ও সারা দেশে নিরাপদ ডেলিভারি'
                  : 'Reliable Dhaka, Sub-Dhaka & nationwide delivery'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-dp-accent-deep shrink-0" />
              <span>
                {lang === 'bn'
                  ? 'সহজ এক্সচেঞ্জ ও কোয়ালিটি চেক সুবিধা'
                  : 'Quality-checked dispatch with straightforward exchange'}
              </span>
            </div>
          </div>
        </article>

        {/* Center Focal Photo: Flagship Showroom */}
        <div className="order-1 lg:order-2 md:col-span-2 lg:col-span-1">
          <button
            type="button"
            onClick={() =>
              setLightboxState({
                open: true,
                images: [showroomPhoto],
                index: 0,
                caption: lang === 'bn' ? 'ফ্ল্যাগশিপ শোরুম' : 'Flagship Showroom',
              })
            }
            className="relative block w-full h-full rounded-2xl overflow-hidden border border-dp-ink/12 bg-dp-paper-muted aspect-[16/10] lg:aspect-auto lg:min-h-[380px] group text-left"
            aria-label={lang === 'bn' ? 'শোরুমের ছবি বড় করে দেখুন' : 'Zoom showroom photo'}
          >
            <ResilientPhoto
              src={showroomPhoto}
              alt={`${brandName} flagship showroom`}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
            <div className="dp-card-bottom-scrim absolute inset-x-0 bottom-0 p-4 sm:p-5 flex items-end justify-between gap-3">
              <span className="font-display text-lg sm:text-xl font-semibold text-dp-on-dark">
                {lang === 'bn' ? 'ফ্ল্যাগশিপ শোরুম' : 'Flagship Showroom'}
              </span>
              <span className="w-10 h-10 rounded-full bg-dp-ink/75 text-dp-on-dark border border-dp-on-dark/25 inline-flex items-center justify-center shrink-0">
                <Expand className="w-4 h-4" />
              </span>
            </div>
          </button>
        </div>

        {/* Right Card: Visit & Connect (Synced from Box 04 Contact fields) */}
        <article className="order-3 atelier-panel p-[clamp(1.5rem,2.4vw,2.15rem)] flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <h3 className="font-display text-2xl font-semibold text-dp-ink">
              {showroomRightTitle}
            </h3>
            {showroomRightBody && (
              <p className="text-sm text-dp-ink-soft leading-relaxed whitespace-pre-line">
                {showroomRightBody}
              </p>
            )}
            <div className="space-y-3 text-sm text-dp-ink">
              {address && (
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-dp-accent-deep mt-0.5 shrink-0" />
                  <span className="leading-relaxed">{address}</span>
                </div>
              )}
              {pages.contactPhone && (
                <div className="flex items-center gap-2.5">
                  <Phone className="w-4 h-4 text-dp-accent-deep shrink-0" />
                  <a
                    href={`tel:${pages.contactPhone.replace(/[^\d+]/g, '')}`}
                    className="font-mono-num font-semibold hover:text-dp-accent-deep"
                  >
                    {pages.contactPhone}
                  </a>
                </div>
              )}
              {pages.contactEmail && (
                <div className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-dp-accent-deep shrink-0" />
                  <a
                    href={`mailto:${pages.contactEmail}`}
                    className="break-all hover:text-dp-accent-deep"
                  >
                    {pages.contactEmail}
                  </a>
                </div>
              )}
            </div>
          </div>

          <div className="pt-5 border-t border-dp-ink/10 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleGoContact}
              className="atelier-btn-secondary w-full min-h-[44px] px-4 py-2 text-xs inline-flex items-center justify-center gap-2"
            >
              <span>{lang === 'bn' ? 'মেসেজ পাঠান' : 'Contact Us'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            {whatsappClean && (
              <a
                href={`https://wa.me/${whatsappClean}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] px-4 py-2 rounded-full border border-dp-accent/35 bg-dp-accent/10 text-dp-accent-deep hover:bg-dp-accent hover:text-dp-accent-ink transition-colors text-xs font-semibold inline-flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{lang === 'bn' ? 'হোয়াটসঅ্যাপে কথা বলুন' : 'Chat on WhatsApp'}</span>
              </a>
            )}
            {(safeFacebookUrl || safeInstagramUrl || safeTiktokUrl) && (
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-2 text-xs text-dp-ink-soft">
                {safeFacebookUrl && (
                  <a
                    href={safeFacebookUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:text-dp-accent-deep transition-colors font-medium"
                  >
                    <span>Facebook</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </a>
                )}
                {safeInstagramUrl && (
                  <a
                    href={safeInstagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:text-dp-accent-deep transition-colors font-medium"
                  >
                    <span>Instagram</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </a>
                )}
                {safeTiktokUrl && (
                  <a
                    href={safeTiktokUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:text-dp-accent-deep transition-colors font-medium"
                  >
                    <span>TikTok</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        </article>
      </section>

      {/* Fullscreen Keyboard-Navigable Lightbox */}
      {lightboxState.open && lightboxState.images.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-dp-ink/92 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxState.caption}
          onClick={() => setLightboxState((prev) => ({ ...prev, open: false }))}
        >
          <button
            type="button"
            onClick={() => setLightboxState((prev) => ({ ...prev, open: false }))}
            aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close lightbox'}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-dp-paper-elevated/15 text-dp-on-dark border border-dp-on-dark/25 inline-flex items-center justify-center hover:bg-dp-paper-elevated/30"
          >
            <X className="w-5 h-5" />
          </button>

          {lightboxState.images.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxState((prev) => ({
                    ...prev,
                    index: (prev.index - 1 + prev.images.length) % prev.images.length,
                  }));
                }}
                aria-label={lang === 'bn' ? 'আগের ছবি' : 'Previous photo'}
                className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-dp-paper-elevated/15 text-dp-on-dark border border-dp-on-dark/25 inline-flex items-center justify-center hover:bg-dp-paper-elevated/30"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxState((prev) => ({
                    ...prev,
                    index: (prev.index + 1) % prev.images.length,
                  }));
                }}
                aria-label={lang === 'bn' ? 'পরবর্তী ছবি' : 'Next photo'}
                className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-dp-paper-elevated/15 text-dp-on-dark border border-dp-on-dark/25 inline-flex items-center justify-center hover:bg-dp-paper-elevated/30"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          <div
            className="max-w-5xl max-h-[88vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <ResilientPhoto
              src={lightboxState.images[lightboxState.index % lightboxState.images.length]}
              alt={lightboxState.caption}
              className="max-h-[80vh] w-auto rounded-xl object-contain shadow-2xl"
            />
            <p className="text-xs text-dp-on-dark/80 font-sans-ui">{lightboxState.caption}</p>
          </div>
        </div>
      )}
    </div>
  );
}
