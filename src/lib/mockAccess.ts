const LOCAL_AND_PREVIEW_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '[::1]',
]);

const KNOWN_PRODUCTION_HOSTS = new Set([
  'fuglucollection.com',
  'www.fuglucollection.com',
  'dpstudio.com',
  'www.dpstudio.com',
  'digitalpointfashion.com',
  'www.digitalpointfashion.com',
]);

export function normalizeHostname(hostname?: string): string {
  return (hostname || '').trim().toLowerCase().replace(/:\d+$/, '');
}

export function isApprovedPreviewHostname(
  hostname?: string,
  approvedPreviewHostsCsv?: string
): boolean {
  const host = normalizeHostname(hostname);
  if (!host) return false;
  if (LOCAL_AND_PREVIEW_HOSTS.has(host)) return true;
  if (
    host.endsWith('.pages.dev') ||
    host.endsWith('.googleusercontent.com') ||
    host.endsWith('.aistudio.google.com') ||
    host.endsWith('.web.app') ||
    host.endsWith('.local')
  ) {
    return true;
  }
  if (approvedPreviewHostsCsv) {
    const customHosts = approvedPreviewHostsCsv
      .split(',')
      .map((h) => normalizeHostname(h))
      .filter(Boolean);
    if (customHosts.includes(host) && !KNOWN_PRODUCTION_HOSTS.has(host)) {
      return true;
    }
  }
  return false;
}

export function isProductionHostname(hostname?: string): boolean {
  const host = normalizeHostname(hostname);
  if (!host) return false;
  if (KNOWN_PRODUCTION_HOSTS.has(host)) return true;
  if (isApprovedPreviewHostname(host)) return false;
  return true;
}

export function evaluateFrontendMockAccess(params: {
  isDev?: boolean;
  isProdBuild?: boolean;
  environment?: string;
  enableMockFallback?: string;
  hostname?: string;
  approvedPreviewHosts?: string;
}): boolean {
  const host = normalizeHostname(params.hostname);
  if (isProductionHostname(host)) {
    return false;
  }

  const envName = (params.environment || '').trim().toLowerCase();
  if (envName === 'production') {
    return false;
  }

  const mockFlag = (params.enableMockFallback || '').trim().toLowerCase();
  if (mockFlag === 'false') {
    return false;
  }

  if (params.isDev) {
    return true;
  }

  if (mockFlag === 'true') {
    return isApprovedPreviewHostname(host, params.approvedPreviewHosts);
  }

  return false;
}
