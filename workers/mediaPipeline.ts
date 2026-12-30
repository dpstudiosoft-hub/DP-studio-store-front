import {
  buildSupabaseKeyHeaders,
  fetchWithTimeout,
  hasSupabaseServiceRole,
  logWorkerEvent,
  supabaseRestUpsert,
  type VerifiedSupabaseUser,
  type WorkerEnv,
} from './supabaseAuth';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 15 * 1024 * 1024;
const MAX_FONT_BYTES = 2 * 1024 * 1024;
const ALLOWED_FOLDERS = new Set(['products', 'categories', 'site', 'promos', 'fonts']);

export interface ParsedImageSignature {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/avif' | 'image/gif';
  width: number;
  height: number;
}

export interface ParsedVideoSignature {
  mimeType: 'video/mp4' | 'video/webm';
  ext: 'mp4' | 'webm';
}

export interface ParsedFontSignature {
  mimeType: 'font/woff2' | 'font/woff' | 'font/ttf' | 'font/otf';
  ext: 'woff2' | 'woff' | 'ttf' | 'otf';
}

export function detectFontSignature(bytes: Uint8Array): ParsedFontSignature | null {
  if (!bytes || bytes.length < 4 || bytes.length > MAX_FONT_BYTES) return null;
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(128, bytes.length)))
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<html') ||
    headText.includes('<script')
  ) {
    return null;
  }
  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  const b3 = bytes[3];
  // wOF2 -> WOFF2
  if (b0 === 0x77 && b1 === 0x4f && b2 === 0x46 && b3 === 0x32) {
    return { mimeType: 'font/woff2', ext: 'woff2' };
  }
  // wOFF -> WOFF
  if (b0 === 0x77 && b1 === 0x4f && b2 === 0x46 && b3 === 0x46) {
    return { mimeType: 'font/woff', ext: 'woff' };
  }
  // OTTO -> OpenType (OTF)
  if (b0 === 0x4f && b1 === 0x54 && b2 === 0x54 && b3 === 0x4f) {
    return { mimeType: 'font/otf', ext: 'otf' };
  }
  // 00 01 00 00 or 'true' -> TrueType (TTF)
  if (
    (b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00) ||
    (b0 === 0x74 && b1 === 0x72 && b2 === 0x75 && b3 === 0x65)
  ) {
    return { mimeType: 'font/ttf', ext: 'ttf' };
  }
  return null;
}

export function detectVideoSignature(bytes: Uint8Array): ParsedVideoSignature | null {
  if (!bytes || bytes.length < 12 || bytes.length > MAX_VIDEO_BYTES) return null;
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(128, bytes.length)))
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<html') ||
    headText.includes('<script')
  ) {
    return null;
  }
  // WebM / EBML: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { mimeType: 'video/webm', ext: 'webm' };
  }
  // MP4 / ISO BMFF: 'ftyp' at offset 4
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (!brand.startsWith('avif') && !brand.startsWith('avis')) {
      return { mimeType: 'video/mp4', ext: 'mp4' };
    }
  }
  return null;
}

async function ensureStorageBucketExists(
  bucketId: string,
  env: WorkerEnv,
  isPublic = false
): Promise<boolean> {
  const supabaseBase = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseBase || !serviceKey) return false;
  try {
    const res = await fetchWithTimeout(
      `${supabaseBase}/storage/v1/bucket`,
      {
        method: 'POST',
        headers: buildSupabaseKeyHeaders(serviceKey, {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          id: bucketId,
          name: bucketId,
          public: isPublic,
        }),
      },
      8000
    );
    return res.ok || res.status === 409;
  } catch {
    return false;
  }
}

function isBucketMissingError(status: number, errText: string): boolean {
  const lower = (errText || '').toLowerCase();
  return status === 404 || lower.includes('bucket not found') || lower.includes('does not exist');
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

export function detectImageSignatureAndDimensions(
  bytes: Uint8Array
): ParsedImageSignature | null {
  if (!bytes || bytes.length < 12 || bytes.length > MAX_IMAGE_BYTES) {
    return null;
  }

  // Block disguised SVG / HTML / script uploads
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(256, bytes.length)))
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<html') ||
    headText.startsWith('<!doctype') ||
    headText.includes('<script')
  ) {
    return null;
  }

  // PNG signature: 89 50 4E 47 0D 0A 1A 0A + IHDR
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width > 0 && height > 0 && width <= 16384 && height <= 16384) {
      return { mimeType: 'image/png', width, height };
    }
    return null;
  }

  // JPEG signature: FF D8 FF
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xff) {
        offset += 1;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) {
        break;
      }
      if (offset + 3 >= bytes.length) break;
      const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (segLen < 2) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 8 < bytes.length) {
        const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
        const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
        if (width > 0 && height > 0) {
          return { mimeType: 'image/jpeg', width, height };
        }
        return null;
      }
      offset += 2 + segLen;
    }
    return null;
  }

  // WebP signature: RIFF....WEBP
  if (
    bytes.length >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunk === 'VP8X' && bytes.length >= 30) {
      const width = 1 + readUint24LE(bytes, 24);
      const height = 1 + readUint24LE(bytes, 27);
      if (width > 0 && height > 0) return { mimeType: 'image/webp', width, height };
    } else if (chunk === 'VP8L' && bytes.length >= 25) {
      const b1 = bytes[21];
      const b2 = bytes[22];
      const b3 = bytes[23];
      const b4 = bytes[24];
      const width = 1 + (((b2 & 0x3f) << 8) | b1);
      const height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
      if (width > 0 && height > 0) return { mimeType: 'image/webp', width, height };
    } else if (chunk === 'VP8 ' && bytes.length >= 30) {
      const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
      const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      if (width > 0 && height > 0) return { mimeType: 'image/webp', width, height };
    }
    return null;
  }

  // GIF signature: GIF87a or GIF89a
  if (
    bytes.length >= 10 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    const width = bytes[6] | (bytes[7] << 8);
    const height = bytes[8] | (bytes[9] << 8);
    if (width > 0 && height > 0) {
      return { mimeType: 'image/gif', width, height };
    }
    return null;
  }

  // AVIF signature: 'ftyp' + avif/avis brand
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (brand === 'avif' || brand === 'avis') {
      return { mimeType: 'image/avif', width: 1, height: 1 };
    }
  }

  return null;
}

export async function handleAdminMediaUpload(
  request: Request,
  user: VerifiedSupabaseUser,
  env: WorkerEnv
): Promise<Response> {
  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'Media upload requires SUPABASE_SERVICE_ROLE_KEY configured.' },
      { status: 503 }
    );
  }

  const form = await request.formData().catch(() => null);
  if (!form) {
    return Response.json({ error: 'Multipart form data is required.' }, { status: 400 });
  }

  const fileVal = form.get('file');
  if (!(fileVal instanceof File)) {
    return Response.json({ error: 'Image file field is required.' }, { status: 400 });
  }

  const rawFolder = String(form.get('folder') || 'products').trim().toLowerCase();
  const folder = ALLOWED_FOLDERS.has(rawFolder) ? rawFolder : 'products';
  const fileMimeHint = (fileVal.type || '').toLowerCase();
  const fileNameLower = (fileVal.name || '').toLowerCase();
  const isVideoCandidate =
    folder !== 'fonts' &&
    (fileMimeHint.startsWith('video/') || fileNameLower.endsWith('.mp4') || fileNameLower.endsWith('.webm'));
  const maxBytes =
    folder === 'fonts'
      ? MAX_FONT_BYTES
      : isVideoCandidate
        ? MAX_VIDEO_BYTES
        : MAX_IMAGE_BYTES;

  if (fileVal.size <= 0 || fileVal.size > maxBytes) {
    return Response.json(
      {
        error:
          folder === 'fonts'
            ? 'Font file must be between 1 byte and 2 MB.'
            : isVideoCandidate
              ? 'Video file must be between 1 byte and 15 MB.'
              : 'File must be between 1 byte and 5 MB.',
      },
      { status: 400 }
    );
  }

  const bytes = new Uint8Array(await fileVal.arrayBuffer());
  let mimeType = '';
  let ext = '';
  let width: number | null = null;
  let height: number | null = null;

  if (folder === 'fonts') {
    const fontSig = detectFontSignature(bytes);
    if (!fontSig) {
      return Response.json(
        {
          error:
            'Invalid or unsupported font file. Only verified .woff2, .woff, .ttf, and .otf files are accepted.',
        },
        { status: 400 }
      );
    }
    mimeType = fontSig.mimeType;
    ext = fontSig.ext;
  } else if (isVideoCandidate) {
    const videoSig = detectVideoSignature(bytes);
    if (!videoSig) {
      return Response.json(
        {
          error:
            'Invalid or unsupported video file. Only verified MP4 and WebM videos (max 15 MB) are accepted.',
        },
        { status: 400 }
      );
    }
    mimeType = videoSig.mimeType;
    ext = videoSig.ext;
  } else {
    const sig = detectImageSignatureAndDimensions(bytes);
    if (!sig) {
      return Response.json(
        {
          error:
            'Invalid or spoofed image file. Only verified PNG, JPEG, WebP, AVIF, and GIF images are accepted.',
        },
        { status: 400 }
      );
    }
    mimeType = sig.mimeType;
    ext =
      sig.mimeType === 'image/png'
        ? 'png'
        : sig.mimeType === 'image/webp'
          ? 'webp'
          : sig.mimeType === 'image/avif'
            ? 'avif'
            : sig.mimeType === 'image/gif'
              ? 'gif'
              : 'jpg';
    width = sig.width;
    height = sig.height;
  }

  const safeBase =
    fileVal.name
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 48) || 'asset';
  const objectPath = `${folder}/${Date.now()}-${safeBase}-${Math.random().toString(36).slice(2, 7)}.${ext}`;

  const supabaseBase = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const attemptUpload = () =>
    fetchWithTimeout(
      `${supabaseBase}/storage/v1/object/fuglu-media/${objectPath}`,
      {
        method: 'POST',
        headers: buildSupabaseKeyHeaders(serviceKey, {
          'Content-Type': mimeType,
          'x-upsert': 'true',
        }),
        body: bytes,
      },
      15000
    );

  let uploadRes = await attemptUpload();
  let errText = '';
  if (!uploadRes.ok) {
    errText = await uploadRes.text().catch(() => '');
    if (isBucketMissingError(uploadRes.status, errText)) {
      const created = await ensureStorageBucketExists('fuglu-media', env, true);
      if (created) {
        uploadRes = await attemptUpload();
        if (!uploadRes.ok) {
          errText = await uploadRes.text().catch(() => '');
        }
      }
    }
  }

  if (!uploadRes.ok) {
    return Response.json(
      { error: `Supabase Storage upload failed: ${errText.slice(0, 200) || uploadRes.status}` },
      { status: 502 }
    );
  }

  const publicUrl = `${supabaseBase}/storage/v1/object/public/fuglu-media/${objectPath}`;
  await supabaseRestUpsert({
    table: 'media_assets',
    row: {
      id: `media-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      bucket: 'fuglu-media',
      object_path: objectPath,
      public_url: publicUrl,
      mime_type: mimeType,
      size_bytes: bytes.length,
      width,
      height,
      uploaded_by: user.uid,
      created_at: new Date().toISOString(),
    },
    env,
  }).catch(() => undefined);

  logWorkerEvent('info', 'admin_media_uploaded', {
    uid: user.uid,
    objectPath,
    mimeType,
    sizeBytes: bytes.length,
  });

  return Response.json(
    {
      ok: true,
      publicUrl,
      mimeType,
      width,
      height,
      sizeBytes: bytes.length,
    },
    { status: 200 }
  );
}

const PAYMENT_PROOF_BUCKET = 'order-payment-proofs';

export function decodeAndValidateBase64Image(
  rawInput: string
):
  | {
      ok: true;
      bytes: Uint8Array;
      sig: ParsedImageSignature;
    }
  | { ok: false; error: string } {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Payment proof image payload is empty.' };
  }

  let base64Body = trimmed;
  if (trimmed.startsWith('data:')) {
    const commaIdx = trimmed.indexOf(',');
    if (commaIdx <= 5) {
      return { ok: false, error: 'Invalid image data URL.' };
    }
    const meta = trimmed.slice(5, commaIdx).toLowerCase();
    const mimeDecl = meta.split(';')[0]?.trim() || '';
    if (
      mimeDecl !== 'image/jpeg' &&
      mimeDecl !== 'image/jpg' &&
      mimeDecl !== 'image/png' &&
      mimeDecl !== 'image/webp'
    ) {
      return {
        ok: false,
        error: 'Unsupported receipt image format. Only JPEG, PNG, and WebP images are allowed.',
      };
    }
    if (!meta.includes(';base64')) {
      return { ok: false, error: 'Receipt upload must be base64-encoded image data.' };
    }
    base64Body = trimmed.slice(commaIdx + 1).trim();
  }

  // Approximate decoded size check before allocating full buffer (~4/3 expansion)
  const approxDecodedLen = Math.floor((base64Body.length * 3) / 4);
  if (approxDecodedLen <= 0 || approxDecodedLen > MAX_IMAGE_BYTES + 1024) {
    return {
      ok: false,
      error: 'Receipt image must be between 1 byte and 5 MB.',
    };
  }

  let binary: string;
  try {
    binary = atob(base64Body);
  } catch {
    return { ok: false, error: 'Malformed base64 receipt image payload.' };
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  if (bytes.length <= 0 || bytes.length > MAX_IMAGE_BYTES) {
    return { ok: false, error: 'Receipt image must be between 1 byte and 5 MB.' };
  }

  const sig = detectImageSignatureAndDimensions(bytes);
  if (!sig) {
    return {
      ok: false,
      error:
        'Invalid or unsupported receipt image. Only verified JPEG, PNG, or WebP screenshots are accepted.',
    };
  }

  return { ok: true, bytes, sig };
}

export async function uploadPrivatePaymentProof(params: {
  bytes: Uint8Array;
  sig: ParsedImageSignature;
  orderNumber: string;
  customerUid: string | null;
  env: WorkerEnv;
}): Promise<
  | { ok: true; objectPath: string }
  | { ok: false; status: number; error: string; bucketMissing?: boolean }
> {
  if (!hasSupabaseServiceRole(params.env)) {
    return { ok: false, status: 503, error: 'Storage credentials are not configured.' };
  }

  const ext =
    params.sig.mimeType === 'image/png'
      ? 'png'
      : params.sig.mimeType === 'image/webp'
        ? 'webp'
        : 'jpg';
  const safeOrderNum = params.orderNumber
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 32) || 'order';
  const ownerSegment = params.customerUid
    ? `customers/${params.customerUid.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)}`
    : 'guest';
  const objectPath = `${ownerSegment}/${safeOrderNum}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const supabaseBase = (params.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (params.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  const attemptProofUpload = () =>
    fetchWithTimeout(
      `${supabaseBase}/storage/v1/object/${PAYMENT_PROOF_BUCKET}/${objectPath}`,
      {
        method: 'POST',
        headers: buildSupabaseKeyHeaders(serviceKey, {
          'Content-Type': params.sig.mimeType,
          'x-upsert': 'false',
        }),
        body: params.bytes as unknown as BodyInit,
      },
      15000
    );

  let uploadRes = await attemptProofUpload();
  let errText = '';
  if (!uploadRes.ok) {
    errText = await uploadRes.text().catch(() => '');
    if (isBucketMissingError(uploadRes.status, errText)) {
      const created = await ensureStorageBucketExists(PAYMENT_PROOF_BUCKET, params.env, false);
      if (created) {
        uploadRes = await attemptProofUpload();
        if (!uploadRes.ok) {
          errText = await uploadRes.text().catch(() => '');
        }
      }
    }
  }

  if (!uploadRes.ok) {
    const bucketMissing = isBucketMissingError(uploadRes.status, errText);
    return {
      ok: false,
      status: uploadRes.status,
      error: errText.slice(0, 200) || `Storage upload returned ${uploadRes.status}`,
      bucketMissing,
    };
  }

  return { ok: true, objectPath };
}

export async function fetchPrivatePaymentProof(params: {
  objectPath: string;
  env: WorkerEnv;
}): Promise<
  | { ok: true; bytes: ArrayBuffer; contentType: string }
  | { ok: false; status: number; error: string }
> {
  if (!hasSupabaseServiceRole(params.env)) {
    return { ok: false, status: 503, error: 'Storage credentials are not configured.' };
  }

  const cleanPath = (params.objectPath || '').trim();
  if (
    !cleanPath ||
    cleanPath.startsWith('/') ||
    cleanPath.includes('..') ||
    cleanPath.includes('\\')
  ) {
    return { ok: false, status: 400, error: 'Invalid payment proof storage path.' };
  }

  const encodedPath = cleanPath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');

  const supabaseBase = (params.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (params.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  const res = await fetchWithTimeout(
    `${supabaseBase}/storage/v1/object/authenticated/${PAYMENT_PROOF_BUCKET}/${encodedPath}`,
    {
      method: 'GET',
      headers: buildSupabaseKeyHeaders(serviceKey),
    },
    15000
  );

  if (!res.ok) {
    return {
      ok: false,
      status: res.status === 404 ? 404 : 502,
      error: res.status === 404 ? 'Payment proof file not found.' : 'Unable to retrieve payment proof.',
    };
  }

  const rawType = (res.headers.get('Content-Type') || '').split(';')[0]?.trim().toLowerCase();
  const safeType =
    rawType === 'image/png' || rawType === 'image/jpeg' || rawType === 'image/webp'
      ? rawType
      : 'application/octet-stream';
  const bytes = await res.arrayBuffer();
  return { ok: true, bytes, contentType: safeType };
}

