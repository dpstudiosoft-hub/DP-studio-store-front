import { computeScaledDimensions } from './mediaCompression';
import { supabase } from './supabaseClient';
import { isLocalMockModeEnabled } from './supabaseService';

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const ALLOWED_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
]);

const ALLOWED_FONT_EXTENSIONS = new Set(['woff2', 'woff', 'ttf', 'otf']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 15 * 1024 * 1024;
const MAX_FONT_BYTES = 2 * 1024 * 1024;

export type MediaFolder = 'products' | 'categories' | 'site' | 'promos' | 'fonts';
export type CompressionRole = 'hero' | 'site' | 'products' | 'promos' | 'categories' | 'logo';

export const ROLE_MAX_DIMENSIONS: Record<CompressionRole, number> = {
  hero: 1800,
  site: 1600,
  products: 1400,
  promos: 1400,
  categories: 1000,
  logo: 512,
};

export interface MediaUploadStats {
  url: string;
  originalBytes: number;
  uploadedBytes: number;
  savedBytes: number;
  savedPercent: number;
  convertedToWebp: boolean;
}

export function validateMediaUploadFile(file: File): { ok: boolean; error?: string } {
  if (!file) {
    return { ok: false, error: 'No file selected.' };
  }
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    return {
      ok: false,
      error: 'Unsupported image format. Only JPEG, PNG, and WebP images are allowed.',
    };
  }
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: 'Image size must be greater than 0 bytes and under 5 MB.',
    };
  }
  return { ok: true };
}

export function validateFontUploadFile(file: File): { ok: boolean; error?: string } {
  if (!file) return { ok: false, error: 'No font file selected.' };
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!ALLOWED_FONT_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: 'Unsupported font format. Only .woff2, .woff, .ttf, and .otf files are allowed.',
    };
  }
  if (file.size <= 0 || file.size > MAX_FONT_BYTES) {
    return { ok: false, error: 'Font file size must be between 1 byte and 2 MB.' };
  }
  return { ok: true };
}

export function validatePaymentProofFile(file: File): { ok: boolean; error?: string } {
  return validateMediaUploadFile(file);
}

export function validateVideoUploadFile(file: File): { ok: boolean; error?: string } {
  if (!file) {
    return { ok: false, error: 'No video file selected.' };
  }
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const mimeAllowed = ALLOWED_VIDEO_MIME_TYPES.has((file.type || '').toLowerCase());
  const extAllowed = ext === 'mp4' || ext === 'webm';
  if (!mimeAllowed && !extAllowed) {
    return {
      ok: false,
      error: 'Unsupported video format. Only MP4 and WebM videos are allowed.',
    };
  }
  if (file.size <= 0 || file.size > MAX_VIDEO_BYTES) {
    return {
      ok: false,
      error: 'Video file size must be between 1 byte and 15 MB.',
    };
  }
  return { ok: true };
}

/**
 * Zero-dependency browser Canvas -> WebP compression (strips EXIF, role-aware dimension caps).
 * Never inflates files that are already smaller than the re-encoded WebP output.
 */
export async function compressImageToWebp(
  file: File,
  role: CompressionRole = 'products',
  quality = 0.86
): Promise<{ file: File; originalBytes: number; compressedBytes: number; convertedToWebp: boolean }> {
  const originalBytes = file.size;
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return { file, originalBytes, compressedBytes: originalBytes, convertedToWebp: false };
  }
  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = ROLE_MAX_DIMENSIONS[role] ?? 1400;
    const { width: targetW, height: targetH } = computeScaledDimensions(
      bitmap.width,
      bitmap.height,
      maxDim
    );

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return { file, originalBytes, compressedBytes: originalBytes, convertedToWebp: false };
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', Math.max(0.7, Math.min(0.92, quality)))
    );
    if (!blob || blob.size >= originalBytes) {
      return { file, originalBytes, compressedBytes: originalBytes, convertedToWebp: false };
    }
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'asset';
    const webpFile = new File([blob], `${baseName}.webp`, { type: 'image/webp' });
    return {
      file: webpFile,
      originalBytes,
      compressedBytes: webpFile.size,
      convertedToWebp: true,
    };
  } catch {
    return { file, originalBytes, compressedBytes: originalBytes, convertedToWebp: false };
  }
}

export function encodeFileAsDataUrl(file: File): Promise<string> {
  const check = validateMediaUploadFile(file);
  if (!check.ok) {
    return Promise.reject(new Error(check.error || 'Invalid image upload.'));
  }
  return readFileAsDataUrl(file);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadMediaWithStats(
  file: File,
  folder: MediaFolder,
  options?: { compressionRole?: CompressionRole; skipCompression?: boolean }
): Promise<MediaUploadStats> {
  const check =
    folder === 'fonts' ? validateFontUploadFile(file) : validateMediaUploadFile(file);
  if (!check.ok) {
    throw new Error(check.error || 'Invalid file upload.');
  }

  let fileToUpload = file;
  let originalBytes = file.size;
  let convertedToWebp = false;

  if (folder !== 'fonts' && !options?.skipCompression) {
    const role: CompressionRole = options?.compressionRole || folder;
    const compressed = await compressImageToWebp(file, role);
    fileToUpload = compressed.file;
    originalBytes = compressed.originalBytes;
    convertedToWebp = compressed.convertedToWebp;
  }

  const uploadedBytes = fileToUpload.size;
  const savedBytes = Math.max(0, originalBytes - uploadedBytes);
  const savedPercent =
    originalBytes > 0 ? Math.round((savedBytes / originalBytes) * 100) : 0;

  let token = '';
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    token = data.session?.access_token || '';
  }

  if (token) {
    const formData = new FormData();
    formData.append('file', fileToUpload);
    formData.append('folder', folder);

    const res = await fetch('/api/admin/media/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    });
    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      publicUrl?: string;
      url?: string;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(payload.error || 'Media upload failed on server.');
    }
    const resolved = payload.publicUrl || payload.url;
    if (resolved) {
      return {
        url: resolved,
        originalBytes,
        uploadedBytes,
        savedBytes,
        savedPercent,
        convertedToWebp,
      };
    }
  }

  // TODO: REMOVE BEFORE PRODUCTION — Local mock preview DataURL fallback
  if (isLocalMockModeEnabled()) {
    const dataUrl = await readFileAsDataUrl(fileToUpload);
    return {
      url: dataUrl,
      originalBytes,
      uploadedBytes,
      savedBytes,
      savedPercent,
      convertedToWebp,
    };
  }

  throw new Error('Admin Supabase authentication is required to upload media assets.');
}

export async function uploadFontToStorage(file: File): Promise<MediaUploadStats> {
  return uploadMediaWithStats(file, 'fonts', { skipCompression: true });
}

export async function uploadVideoToStorage(
  file: File,
  folder: 'products' | 'site' | 'promos' = 'products'
): Promise<MediaUploadStats> {
  const check = validateVideoUploadFile(file);
  if (!check.ok) {
    throw new Error(check.error || 'Invalid video file.');
  }

  let token = '';
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    token = data.session?.access_token || '';
  }

  if (token) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('folder', folder);

    const res = await fetch('/api/admin/media/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    });
    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      publicUrl?: string;
      url?: string;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(payload.error || 'Video upload failed on server.');
    }
    const resolved = payload.publicUrl || payload.url;
    if (resolved) {
      return {
        url: resolved,
        originalBytes: file.size,
        uploadedBytes: file.size,
        savedBytes: 0,
        savedPercent: 0,
        convertedToWebp: false,
      };
    }
  }

  if (isLocalMockModeEnabled()) {
    const dataUrl = await readFileAsDataUrl(file);
    return {
      url: dataUrl,
      originalBytes: file.size,
      uploadedBytes: file.size,
      savedBytes: 0,
      savedPercent: 0,
      convertedToWebp: false,
    };
  }

  throw new Error('Admin Supabase authentication is required to upload video assets.');
}
