export const STOREFRONT_CACHE_URL = 'https://cache.dpfashion.internal/v1/storefront';
export const AGENT_B_CATALOG_CACHE_URL = 'https://cache.dpfashion.internal/v1/agent-b-catalog';
export const AGENT_B_REPLY_CACHE_PREFIX = 'https://cache.dpfashion.internal/v1/agent-b-reply/';
const STOREFRONT_REVISION_CACHE_URL = 'https://cache.dpfashion.internal/v1/storefront-rev';

let storefrontCacheEpoch = 1;
let storefrontCacheVersion = `${storefrontCacheEpoch}-${Date.now().toString(36)}`;

export function resolveStorefrontCacheRevision(): string {
  return storefrontCacheVersion;
}

export function buildStorefrontCacheUrl(revision?: string): string {
  const rev = (revision || resolveStorefrontCacheRevision()).trim() || '1-0';
  return `${STOREFRONT_CACHE_URL}?rev=${encodeURIComponent(rev)}`;
}

export function bumpStorefrontCacheRevision(): string {
  storefrontCacheEpoch += 1;
  storefrontCacheVersion = `${storefrontCacheEpoch}-${Date.now().toString(36)}`;
  return storefrontCacheVersion;
}

export async function resolveStorefrontCacheRevisionEdge(): Promise<string> {
  const cache = getEdgeCache();
  if (!cache) return storefrontCacheVersion;
  try {
    const hit = await cache.match(STOREFRONT_REVISION_CACHE_URL);
    if (hit) {
      const text = (await hit.text()).trim();
      if (text) {
        const [epochPart] = text.split('-');
        const parsedEpoch = Number(epochPart);
        if (Number.isFinite(parsedEpoch) && parsedEpoch >= storefrontCacheEpoch) {
          storefrontCacheEpoch = parsedEpoch;
          storefrontCacheVersion = text;
        }
      }
    }
  } catch {
    // Fallback to isolate revision
  }
  return storefrontCacheVersion;
}

/**
 * Deterministic RFC 9110 weak ETag hash computed over normalized storefront JSON
 * explicitly excluding volatile `cachedAt` timestamp.
 */
export function computeWeakStorefrontEtag(payload: Record<string, unknown>): string {
  const clone: Record<string, unknown> = { ...payload };
  delete clone.cachedAt;
  const serialized = JSON.stringify(clone);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < serialized.length; i += 1) {
    const ch = serialized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `W/"sf-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}"`;
}

export function matchesIfNoneMatch(ifNoneMatchHeader: string | null, etag: string): boolean {
  if (!ifNoneMatchHeader || !etag) return false;
  const target = etag.trim().replace(/^W\//i, '');
  return ifNoneMatchHeader
    .split(',')
    .map((part) => part.trim())
    .some((candidate) => {
      if (candidate === '*') return true;
      return candidate.replace(/^W\//i, '') === target;
    });
}

interface WorkerCacheStorageLike {
  default?: {
    match: (req: string | Request) => Promise<Response | undefined>;
    put: (req: string | Request, res: Response) => Promise<void>;
    delete: (req: string | Request) => Promise<boolean>;
  };
}

export function hasCfEdgeCache(): boolean {
  try {
    const cacheStorage = (globalThis as { caches?: WorkerCacheStorageLike }).caches;
    return Boolean(cacheStorage?.default && typeof cacheStorage.default.match === 'function');
  } catch {
    return false;
  }
}

function getEdgeCache(): WorkerCacheStorageLike['default'] | null {
  try {
    const cacheStorage = (globalThis as { caches?: WorkerCacheStorageLike }).caches;
    return cacheStorage?.default ?? null;
  } catch {
    return null;
  }
}

export function hashNormalizedCacheKey(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function buildAgentBReplyCacheUrl(
  lang: 'bn' | 'en',
  normalizedMessage: string,
  catalogRevision?: string
): string {
  const rev = (catalogRevision || resolveStorefrontCacheRevision()).trim() || '1-0';
  const normalized = (normalizedMessage || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const msgHash = hashNormalizedCacheKey(normalized);
  const safeSlug = normalized.slice(0, 80);
  return `${AGENT_B_REPLY_CACHE_PREFIX}${encodeURIComponent(rev)}/${lang}/${msgHash}/${encodeURIComponent(safeSlug)}`;
}

export async function readCachedJson<T>(cacheUrl: string): Promise<T | null> {
  const cache = getEdgeCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(cacheUrl);
    if (!hit) return null;
    return (await hit.json()) as T;
  } catch {
    return null;
  }
}

export async function writeCachedJson(
  cacheUrl: string,
  data: unknown,
  ttlSeconds: number,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<void> {
  const cache = getEdgeCache();
  if (!cache) return;
  const response = Response.json(data, {
    headers: {
      'Cache-Control': `public, max-age=${Math.max(10, Math.floor(ttlSeconds))}`,
    },
  });
  const writePromise = cache.put(cacheUrl, response).catch(() => undefined);
  if (ctx?.waitUntil) {
    ctx.waitUntil(writePromise);
  } else {
    await writePromise;
  }
}

export async function purgeStorefrontCaches(
  _ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<void> {
  const prevUrl = buildStorefrontCacheUrl(storefrontCacheVersion);
  const nextRev = bumpStorefrontCacheRevision();
  const cache = getEdgeCache();
  if (!cache) return;

  // Always await revision bump & deletes so subsequent reads never race stale entries
  await Promise.all([
    cache
      .put(
        STOREFRONT_REVISION_CACHE_URL,
        new Response(nextRev, {
          headers: { 'Cache-Control': 'public, max-age=86400' },
        })
      )
      .catch(() => undefined),
    cache.delete(prevUrl).catch(() => false),
    cache.delete(STOREFRONT_CACHE_URL).catch(() => false),
    cache.delete(AGENT_B_CATALOG_CACHE_URL).catch(() => false),
  ]);
}
