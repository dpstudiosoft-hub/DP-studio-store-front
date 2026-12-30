import { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';

export interface AdminUploadThumbProps {
  url?: string | null;
  alt: string;
  size?: 'sm' | 'md';
  objectFit?: 'cover' | 'contain';
  className?: string;
}

/**
 * Allows only safe raster image URLs (https/http/relative path/safe base64 data URI).
 * Blocks javascript:, vbscript:, SVG data URIs, and other untrusted schemes.
 */
export function isSafeMediaUrl(raw?: string | null): boolean {
  const value = (raw || '').trim();
  if (!value) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  if (/^data:image\/(?:png|jpeg|jpg|webp|avif|gif);base64,/i.test(value)) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function AdminUploadThumb({
  url,
  alt,
  size = 'sm',
  objectFit = 'cover',
  className = '',
}: AdminUploadThumbProps) {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [url]);

  const sizeClass = size === 'md' ? 'w-10 h-10' : 'w-9 h-9';
  const fitClass = objectFit === 'contain' ? 'object-contain p-0.5' : 'object-cover';
  const valid = isSafeMediaUrl(url) && !broken;

  if (!valid) {
    return (
      <span
        className={`${sizeClass} rounded-lg border border-dashed border-dp-ink/25 bg-dp-paper-muted/70 inline-flex items-center justify-center shrink-0 text-dp-ink-soft/65 ${className}`}
        title={alt}
        aria-label={`${alt} (empty)`}
      >
        <ImageIcon className={size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
      </span>
    );
  }

  return (
    <span
      className={`${sizeClass} rounded-lg border border-dp-ink/15 bg-white overflow-hidden inline-flex items-center justify-center shrink-0 ${className}`}
      title={alt}
    >
      <img
        src={(url || '').trim()}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className={`w-full h-full ${fitClass}`}
      />
    </span>
  );
}
