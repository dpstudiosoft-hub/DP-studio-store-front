export type CompressionProfile = 'product' | 'hero' | 'category' | 'logo' | 'promo' | 'site';

export interface CompressionResult {
  file: File;
  originalBytes: number;
  compressedBytes: number;
  convertedToWebp: boolean;
  width?: number;
  height?: number;
}

export const PROFILE_MAX_DIMENSIONS: Record<CompressionProfile, number> = {
  hero: 1800,
  site: 1600,
  product: 1400,
  promo: 1400,
  category: 1000,
  logo: 512,
};

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const limit = Math.max(1, Math.round(maxDimension));
  const largest = Math.max(safeW, safeH);
  if (largest <= limit) {
    return { width: safeW, height: safeH };
  }
  const scale = limit / largest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

export function assessVideoCompressionAdvice(file: Pick<File, 'name' | 'size' | 'type'>): {
  level: 'ok' | 'warn' | 'error';
  messageEn: string;
  messageBn: string;
} {
  const maxBytes = 15 * 1024 * 1024;
  if (file.size <= 0 || file.size > maxBytes) {
    return {
      level: 'error',
      messageEn: `Video exceeds 15 MB limit (${formatBytesCompact(file.size)}). Please compress to 720p MP4/WebM.`,
      messageBn: `ভিডিওটি ১৫ এমবি সীমার বেশি (${formatBytesCompact(file.size)})। অনুগ্রহ করে 720p MP4/WebM ফরম্যাটে কম্প্রেস করুন।`,
    };
  }
  if (file.size > 6 * 1024 * 1024) {
    return {
      level: 'warn',
      messageEn: `Video is ${formatBytesCompact(file.size)}. For faster mobile loading in Bangladesh, 2–5 MB (720p H.264/WebM) is ideal.`,
      messageBn: `ভিডিওর সাইজ ${formatBytesCompact(file.size)}। মোবাইল নেটওয়ার্কে দ্রুত লোডের জন্য ২–৫ এমবি (720p) হলে সবচেয়ে ভালো হয়।`,
    };
  }
  return {
    level: 'ok',
    messageEn: `Optimal lightweight showcase video (${formatBytesCompact(file.size)}).`,
    messageBn: `লাইটওয়েট শোকেস ভিডিও সাইজ উপযুক্ত (${formatBytesCompact(file.size)})।`,
  };
}

export function computeColorDistance(
  rgbA: [number, number, number],
  rgbB: [number, number, number]
): number {
  const dr = rgbA[0] - rgbB[0];
  const dg = rgbA[1] - rgbB[1];
  const db = rgbA[2] - rgbB[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Browser Canvas solid-background remover for Hero Offer Badge artwork.
 * Samples all 4 corners, computes average background RGB, and makes near-matching pixels transparent.
 */
export async function removeBadgeBackground(
  imageUrl: string,
  tolerance = 42
): Promise<File> {
  const res = await fetch(imageUrl, { mode: 'cors' });
  if (!res.ok) throw new Error('Unable to read badge image for background removal.');
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob);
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

  const samplePoints: Array<[number, number]> = [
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
  const bgRgb: [number, number, number] = [rSum / 4, gSum / 4, bSum / 4];

  for (let i = 0; i < data.length; i += 4) {
    const dist = computeColorDistance([data[i], data[i + 1], data[i + 2]], bgRgb);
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
