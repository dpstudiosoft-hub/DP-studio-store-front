import { handleAdminMutationOrQuery, handleDbReconcileAuditRoute } from './adminApi';
import { handleAgentA } from './agentA';
import { handleAgentB } from './agentB';
import {
  handleCustomerPaymentProofDownload,
  handleOrderInvoicePdf,
  handleOrderPlace,
  handleOrderTrack,
  handlePromoValidate,
  validatePaymentSubmission,
} from './ordersApi';
import {
  getBkashConfigStatus,
  getNagadConfigStatus,
  getPaymentAdaptersHealth,
  getRocketConfigStatus,
  handleBkashCallback,
  handleNagadCallback,
  handleRocketCallback,
} from './payments';
import { getSmsConfigStatus } from './smsService';
import { resolveWorkerEnvWithSupabase } from './configResolver';
import {
  buildSupabaseKeyHeaders,
  fetchWithTimeout,
  hasSupabaseServiceRole,
  isMockAuthUser,
  isMockFallbackAllowed,
  logWorkerEvent,
  resolveCachedAdminAuth,
  resolveRequestMockHostname,
  supabaseRestGetOne,
  supabaseRestSelect,
  supabaseRestSelectPaged,
  supabaseRestUpsert,
  supabaseServiceRpc,
  verifySupabaseToken,
  verifyTurnstileToken,
  type WorkerEnv,
} from './supabaseAuth';
import {
  buildStorefrontCacheUrl,
  computeWeakStorefrontEtag,
  matchesIfNoneMatch,
  purgeStorefrontCaches,
  readCachedJson,
  resolveStorefrontCacheRevisionEdge,
  writeCachedJson,
} from './cacheHelper';
import { handleMetaCapi } from './metaCapi';
import {
  checkDistributedRateLimit,
  rateLimitExceededResponse,
} from './rateLimit';
import {
  getSslCommerzConfigStatus,
  handleSslCommerzCallback,
} from './sslcommerz';
import { renderDynamicSeoHtml } from './seoHtml';
import { DEFAULT_CATEGORIES, DEFAULT_PRODUCTS, DEFAULT_PROMO_PAGES } from '../src/lib/defaultSeed';
import {
  parseOriginAllowlist,
  resolveConfiguredSenderEmail,
} from '../src/lib/domainConfig';
import { buildRobotsTxt, buildXmlSitemap } from '../src/lib/seo';
import { buildClientsHistoryFromRecords } from '../src/lib/clientsHistory';
import {
  isOrderRealizedPaidAndDelivered,
  type DailySettlementSummary,
  type LoyaltyProgramSettings,
  type OrderHistoryCounts,
  type OrderStatusCounts,
  type SystemLogCategory,
  type SystemLogDirection,
  type SystemLogEntry,
  type SystemLogLevel,
} from '../src/lib/commerce';

export { validatePaymentSubmission };

const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
};

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=()',
};

interface BufferedAnalyticsEvent {
  visitorId: string;
  sessionId: string;
  eventType: string;
  path: string;
  createdAt: string;
}

const workerAnalyticsBuffer: BufferedAnalyticsEvent[] = [];

function resolveCorsHeaders(request: Request, env: WorkerEnv): Record<string, string> {
  const origin = request.headers.get('Origin');
  const allowedList = parseOriginAllowlist(env.ALLOWED_ORIGINS || env.ALLOWED_ORIGIN);

  const reqOrigin = new URL(request.url).origin;
  const allowOrigin =
    origin && (origin === reqOrigin || allowedList.includes(origin))
      ? origin
      : reqOrigin;

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, If-None-Match',
    'Access-Control-Expose-Headers': 'ETag, X-DP-Fashion-Cache, X-DP-Storefront-Rev',
    Vary: 'Origin',
  };
}

const SKIP_DB_CONFIG_GET_PATHS = new Set([
  '/api/admin/orders',
  '/api/admin/customers',
  '/api/admin/tickets',
  '/api/admin/analytics-report',
  '/api/analytics/summary',
  '/api/admin/email-logs',
  '/api/admin/sms-logs',
  '/api/admin/system-logs',
]);

const STATIC_EXT_SKIP_REGEX =
  /\.(js|css|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|json|xml|txt|mp4|webm)$/i;

export function shouldSkipDbConfigResolve(method: string, pathname: string): boolean {
  if (method === 'OPTIONS') return true;
  if (
    pathname === '/robots.txt' ||
    pathname === '/api/storefront' ||
    pathname === '/api/agent-b' ||
    pathname === '/api/analytics/track' ||
    pathname === '/api/telemetry/client-error' ||
    pathname === '/api/admin/verify'
  ) {
    return true;
  }
  if (method === 'GET' && SKIP_DB_CONFIG_GET_PATHS.has(pathname)) {
    return true;
  }
  if (!pathname.startsWith('/api/') && STATIC_EXT_SKIP_REGEX.test(pathname)) {
    return true;
  }
  return false;
}

export function resolveSlowLatencyThresholdMs(
  pathname: string,
  method: string,
  status: number
): number {
  if (pathname === '/api/agent-b' && method === 'POST' && status === 200) return 6000;
  if (pathname === '/api/agent-a' && status < 500) return 8500;
  if (pathname === '/api/tracking/meta-capi' && status < 500) return 5000;
  if (
    status < 500 &&
    (pathname === '/api/admin/media/upload' ||
      pathname === '/api/admin/products' ||
      pathname.startsWith('/api/admin/products/') ||
      pathname === '/api/orders/place')
  ) {
    return 4000;
  }
  return 2500;
}

function attachCors(response: Response, cors: Record<string, string>): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function sanitizeSearchFilter(raw: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9\u0980-\u09ff\s\-_+@]/g, '')
    .slice(0, 60);
}

function isValidOptionalIsoDate(raw: string | null): boolean {
  if (!raw) return true;
  if (raw.length > 40) return false;
  return !Number.isNaN(Date.parse(raw));
}

async function handleStorefrontGet(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response> {
  if (!env.SUPABASE_URL || (!env.SUPABASE_ANON_KEY && !env.SUPABASE_SERVICE_ROLE_KEY)) {
    return Response.json(
      { configured: false, error: 'Supabase storefront credentials are not configured.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const rev = await resolveStorefrontCacheRevisionEdge();
  const cacheUrl = buildStorefrontCacheUrl(rev);
  const ifNoneMatch = request.headers.get('If-None-Match');

  const cached = await readCachedJson<Record<string, unknown>>(cacheUrl);
  if (cached) {
    const etag = computeWeakStorefrontEtag(cached);
    const cacheHeaders = {
      'Cache-Control': 'public, max-age=0, must-revalidate',
      ETag: etag,
      'X-DP-Fashion-Cache': 'HIT',
      'X-DP-Storefront-Rev': rev,
    };
    if (matchesIfNoneMatch(ifNoneMatch, etag)) {
      return new Response(null, { status: 304, headers: cacheHeaders });
    }
    return Response.json(cached, { status: 200, headers: cacheHeaders });
  }

  let categories: Record<string, unknown>[] = [];
  let products: Record<string, unknown>[] = [];
  let productStock: Record<string, unknown>[] = [];
  let promoPages: Record<string, unknown>[] = [];
  let publicSettings: Record<string, unknown> | null = null;

  try {
    [categories, products, productStock, promoPages, publicSettings] = await Promise.all([
      supabaseRestSelect(
        'categories',
        'select=*&is_active=eq.true&order=sort_order.asc&limit=100',
        env
      ),
      supabaseRestSelect(
        'products',
        'select=*&is_active=eq.true&order=created_at.desc&limit=250',
        env
      ),
      supabaseRestSelect(
        'product_stock',
        'select=product_id,variant_id,stock&limit=1000',
        env
      ),
      supabaseRestSelect(
        'promo_pages',
        'select=*&is_published=eq.true&limit=50',
        env
      ),
      supabaseRestGetOne('site_settings', 'key=eq.public', env),
    ]);
  } catch (err) {
    logWorkerEvent('error', 'storefront_supabase_unavailable', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return Response.json(
      { configured: false, error: 'Storefront database is temporarily unavailable.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const payload = {
    configured: true,
    categories,
    products,
    productStock,
    promoPages,
    siteSettings: publicSettings?.value || null,
    cachedAt: new Date().toISOString(),
  };

  if (categories.length > 0 || products.length > 0) {
    await writeCachedJson(cacheUrl, payload, 45, ctx);
  }

  const etag = computeWeakStorefrontEtag(payload);
  const missHeaders = {
    'Cache-Control': 'public, max-age=0, must-revalidate',
    ETag: etag,
    'X-DP-Fashion-Cache': 'MISS',
    'X-DP-Storefront-Rev': rev,
  };
  if (matchesIfNoneMatch(ifNoneMatch, etag)) {
    return new Response(null, { status: 304, headers: missHeaders });
  }
  return Response.json(payload, { status: 200, headers: missHeaders });
}

async function handleStorefrontPurge(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response> {
  const cachedAuth = await resolveCachedAdminAuth(request, env);
  if (!cachedAuth.ok) {
    return Response.json(
      { error: cachedAuth.error, reason: cachedAuth.reason },
      { status: cachedAuth.httpStatus, headers: NO_STORE_HEADERS }
    );
  }

  await purgeStorefrontCaches(ctx);
  return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
}

async function handleSupportTicketCreate(
  request: Request,
  env: WorkerEnv,
  ip: string
): Promise<Response> {
  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'Support submissions require server database credentials.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    source?: string;
    customerName?: string;
    customerContact?: string;
    orderNumber?: string;
    question?: string;
    turnstileToken?: string;
    turnstileFallback?: boolean;
    honeypot?: string;
  };
  const ticketSource: 'contact_form' | 'wholesale_inquiry' =
    body.source === 'wholesale_inquiry' ? 'wholesale_inquiry' : 'contact_form';

  const reqHost = resolveRequestMockHostname(request, env);
  const clientRequestsFallback = Boolean(body.turnstileFallback);
  if (clientRequestsFallback && !(body.turnstileToken || '').trim()) {
    const fbLimit = await checkDistributedRateLimit({
      ip,
      bucket: 'support-turnstile-fallback',
      max: 4,
      windowSeconds: 600,
      env,
    });
    if (!fbLimit.allowed) {
      return rateLimitExceededResponse(
        fbLimit,
        'Too many inquiries while security check is unavailable. Please try again later.',
        NO_STORE_HEADERS
      );
    }
  }
  const turnstileCheck = await verifyTurnstileToken(
    body.turnstileToken,
    ip,
    env,
    reqHost,
    { allowFallback: clientRequestsFallback, honeypot: body.honeypot }
  );
  if (!turnstileCheck.ok) {
    logWorkerEvent('warn', 'support_turnstile_failed', { ip, reason: turnstileCheck.reason });
    const status = turnstileCheck.status === 503 ? 503 : 403;
    const message =
      status === 503
        ? 'Security verification is misconfigured on server.'
        : 'Security verification failed.';
    return Response.json({ error: message }, { status, headers: NO_STORE_HEADERS });
  }

  const customerName = (body.customerName || '').trim().slice(0, 120);
  const customerContact = (body.customerContact || '').trim().slice(0, 160);
  const orderNumber = body.orderNumber ? body.orderNumber.trim().slice(0, 40) : null;
  const question = (body.question || '').trim().slice(0, 2000);

  if (customerName.length < 2 || customerContact.length < 4 || question.length < 4) {
    return Response.json(
      { error: 'Please complete your name, contact details, and message.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const authHeader = request.headers.get('Authorization');
  let verifiedUid: string | null = null;
  if (authHeader) {
    const authUser = await verifySupabaseToken(authHeader, env, reqHost);
    if (authUser && !isMockAuthUser(authUser)) {
      verifiedUid = authUser.uid;
    }
  }

  const id = `tkt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const createdAt = new Date().toISOString();
  const upsertRes = await supabaseRestUpsert({
    table: 'support_tickets',
    row: {
      id,
      source: ticketSource,
      customer_uid: verifiedUid,
      customer_name: customerName,
      customer_contact: customerContact,
      order_number: orderNumber,
      question,
      agent_reply_summary: null,
      status: 'open',
      created_at: createdAt,
    },
    env,
  });

  if (!upsertRes.ok) {
    return Response.json(
      { error: upsertRes.error || 'Could not submit support request.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return Response.json(
    {
      ok: true,
      ticket: {
        id,
        source: ticketSource,
        customerUid: verifiedUid,
        customerName,
        customerContact,
        orderNumber: orderNumber || undefined,
        question,
        status: 'open',
        createdAt,
      },
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

async function handleAnalyticsTrack(request: Request, env: WorkerEnv): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as {
    eventId?: string;
    visitorId?: string;
    sessionId?: string;
    eventType?: string;
    path?: string;
    productId?: string;
    orderNumber?: string;
  };

  const visitorId = (body.visitorId || '').trim().slice(0, 80);
  const sessionId = (body.sessionId || '').trim().slice(0, 80);
  const rawEventType = (body.eventType || 'page_view').trim().slice(0, 40);
  if (rawEventType !== 'page_view' && rawEventType !== 'session_start') {
    return Response.json({ ok: false, error: 'Unsupported analytics event type.' }, { status: 400 });
  }
  const eventType = rawEventType;
  const path = (body.path || '/').trim().slice(0, 200);

  if (!visitorId || !sessionId) {
    return Response.json({ ok: false, error: 'Missing visitorId or sessionId.' }, { status: 400 });
  }

  const createdAt = new Date().toISOString();

  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    const id =
      body.eventId && /^[a-zA-Z0-9_-]{8,80}$/.test(body.eventId.trim())
        ? body.eventId.trim()
        : `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

    const res = await supabaseRestUpsert({
      table: 'site_analytics_events',
      row: {
        id,
        visitor_id: visitorId,
        session_id: sessionId,
        event_type: eventType,
        path,
        product_id: body.productId ? String(body.productId).slice(0, 80) : null,
        order_number: body.orderNumber ? String(body.orderNumber).slice(0, 60) : null,
        created_at: createdAt,
      },
      env,
    }).catch(() => ({ ok: false }));

    if (!res.ok) {
      logWorkerEvent('warn', 'analytics_persist_failed', { eventType, path });
    }
  } else if (isMockFallbackAllowed(env, resolveRequestMockHostname(request, env))) {
    workerAnalyticsBuffer.push({ visitorId, sessionId, eventType, path, createdAt });
    if (workerAnalyticsBuffer.length > 1000) {
      workerAnalyticsBuffer.splice(0, workerAnalyticsBuffer.length - 1000);
    }
  }

  return Response.json({ ok: true });
}

async function handleAnalyticsSummary(request: Request, env: WorkerEnv): Promise<Response> {
  const reqHost = resolveRequestMockHostname(request, env);
  const cachedAuth = await resolveCachedAdminAuth(request, env, reqHost);
  if (!cachedAuth.ok) {
    return Response.json(
      { error: cachedAuth.error, reason: cachedAuth.reason },
      { status: cachedAuth.httpStatus, headers: NO_STORE_HEADERS }
    );
  }

  const url = new URL(request.url);
  const fromParam = url.searchParams.get('from');
  const toParam = url.searchParams.get('to');
  if (!isValidOptionalIsoDate(fromParam) || !isValidOptionalIsoDate(toParam)) {
    return Response.json({ error: 'Invalid ISO date filter parameter.' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  if (hasSupabaseServiceRole(env)) {
    const rpcRes = await supabaseServiceRpc<Record<string, unknown>>(
      'get_analytics_summary',
      {
        p_from: fromParam || null,
        p_to: toParam || null,
      },
      env
    );
    if (rpcRes.ok && rpcRes.data) {
      return Response.json({ ok: true, ...rpcRes.data }, { status: 200, headers: NO_STORE_HEADERS });
    }
    logWorkerEvent('error', 'analytics_summary_rpc_failed', {
      error: rpcRes.ok ? 'empty' : rpcRes.error,
    });
    return Response.json(
      { error: rpcRes.ok ? 'Empty analytics response.' : rpcRes.error },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }

  if (!isMockFallbackAllowed(env, reqHost)) {
    return Response.json(
      { error: 'Analytics requires SUPABASE_SERVICE_ROLE_KEY configured.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const events = workerAnalyticsBuffer.filter((ev) => {
    if (fromParam && ev.createdAt < fromParam) return false;
    if (toParam && ev.createdAt > toParam) return false;
    return true;
  });

  const allVisitors = new Set<string>();
  const allSessions = new Set<string>();
  const todayVisitors = new Set<string>();
  const todaySessions = new Set<string>();
  let totalPageViews = 0;
  let todayPageViews = 0;

  for (const ev of events) {
    allVisitors.add(ev.visitorId);
    allSessions.add(ev.sessionId);
    if (ev.eventType === 'page_view') totalPageViews += 1;
    if (ev.createdAt.slice(0, 10) === todayIso) {
      todayVisitors.add(ev.visitorId);
      todaySessions.add(ev.sessionId);
      if (ev.eventType === 'page_view') todayPageViews += 1;
    }
  }

  return Response.json(
    {
      ok: true,
      totalVisitors: allVisitors.size,
      totalSessions: allSessions.size,
      totalPageViews,
      todayVisitors: todayVisitors.size,
      todaySessions: todaySessions.size,
      todayPageViews,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function requireAdmin(request: Request, env: WorkerEnv) {
  const cachedAuth = await resolveCachedAdminAuth(request, env);
  if (!cachedAuth.ok) {
    return {
      ok: false as const,
      res: Response.json(
        { error: cachedAuth.error, reason: cachedAuth.reason },
        { status: cachedAuth.httpStatus, headers: NO_STORE_HEADERS }
      ),
    };
  }
  return { ok: true as const, user: cachedAuth.user, role: cachedAuth.role };
}

async function handleAdminPagedEndpoint(
  request: Request,
  env: WorkerEnv,
  resource: 'orders' | 'customers' | 'tickets'
): Promise<Response> {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return auth.res;

  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'Admin data endpoints require SUPABASE_SERVICE_ROLE_KEY.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const url = new URL(request.url);
  const page = Math.max(1, Math.floor(Number(url.searchParams.get('page') || 1)));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get('limit') || 20))));
  const offset = (page - 1) * limit;
  const status = (url.searchParams.get('status') || '').trim();
  const search = sanitizeSearchFilter(url.searchParams.get('search'));

  const parts = ['select=*', 'order=created_at.desc', `limit=${limit}`, `offset=${offset}`];

  const tableName =
    resource === 'orders'
      ? 'orders'
      : resource === 'customers'
        ? 'customers'
        : 'support_tickets';

  if (resource === 'orders') {
    if (status === 'history') {
      parts.push('status=in.(settled,returned_to_sender)');
    } else if (
      status &&
      status !== 'all' &&
      ['pending', 'confirmed', 'shipped', 'delivered', 'settled', 'returned_to_sender', 'cancelled'].includes(
        status
      )
    ) {
      parts.push(`status=eq.${encodeURIComponent(status)}`);
    } else {
      // Active carry-over operational queue across all days (never hide unsettled Delivered orders)
      parts.push('status=not.in.(settled,returned_to_sender)');
    }
    if (search) {
      parts.push(
        `or=(order_number.ilike.*${encodeURIComponent(search)}*,customer_name.ilike.*${encodeURIComponent(search)}*,customer_phone.ilike.*${encodeURIComponent(search)}*)`
      );
    }
  } else if (resource === 'customers') {
    if (search) {
      parts.push(
        `or=(name.ilike.*${encodeURIComponent(search)}*,email.ilike.*${encodeURIComponent(search)}*,phone.ilike.*${encodeURIComponent(search)}*)`
      );
    }
  } else if (status && status !== 'all' && ['open', 'in_progress', 'resolved'].includes(status)) {
    parts.push(`status=eq.${encodeURIComponent(status)}`);
  }

  try {
    const res = await supabaseRestSelectPaged(tableName, parts.join('&'), env, auth.user.accessToken);
    if (resource === 'orders') {
      const todayUtc = new Date().toISOString().slice(0, 10);
      const [statusRpc, dailyRpc] = await Promise.all([
        supabaseServiceRpc<Record<string, unknown>>('get_order_status_counts', {}, env, 6000).catch(
          () => ({ ok: false as const, status: 500, error: 'rpc_unavailable' })
        ),
        supabaseServiceRpc<Record<string, unknown>>(
          'get_daily_settlement_summary',
          { p_day: todayUtc },
          env,
          6000
        ).catch(() => ({ ok: false as const, status: 500, error: 'rpc_unavailable' })),
      ]);

      let statusCounts: OrderStatusCounts = {
        pending: 0,
        confirmed: 0,
        shipped: 0,
        delivered: 0,
        cancelled: 0,
      };
      let historyCounts: OrderHistoryCounts = {
        settled: 0,
        returned_to_sender: 0,
      };

      if (statusRpc.ok && statusRpc.data && typeof statusRpc.data === 'object') {
        const d = statusRpc.data;
        statusCounts = {
          pending: Number(d.pending ?? 0),
          confirmed: Number(d.confirmed ?? 0),
          shipped: Number(d.shipped ?? 0),
          delivered: Number(d.delivered ?? 0),
          cancelled: Number(d.cancelled ?? 0),
        };
        historyCounts = {
          settled: Number(d.settled ?? 0),
          returned_to_sender: Number(d.returned_to_sender ?? 0),
        };
      } else {
        // Safe multi-query fallback when get_order_status_counts RPC is unavailable
        const statuses: Array<keyof OrderStatusCounts | keyof OrderHistoryCounts> = [
          'pending',
          'confirmed',
          'shipped',
          'delivered',
          'cancelled',
          'settled',
          'returned_to_sender',
        ];
        const fallbackResults = await Promise.all(
          statuses.map((st) =>
            supabaseRestSelectPaged('orders', `select=id&status=eq.${st}&limit=1&offset=0`, env, auth.user.accessToken)
              .then((r) => ({ st, total: Number(r.total || 0) }))
              .catch(() => ({ st, total: 0 }))
          )
        );
        for (const item of fallbackResults) {
          if (item.st === 'settled' || item.st === 'returned_to_sender') {
            historyCounts[item.st] = item.total;
          } else {
            statusCounts[item.st] = item.total;
          }
        }
      }

      let dailySettlement: DailySettlementSummary = {
        day: todayUtc,
        settledCount: 0,
        settledAmountBDT: 0,
        returnedTodayCount: 0,
      };

      if (dailyRpc.ok && dailyRpc.data && typeof dailyRpc.data === 'object') {
        const dd = dailyRpc.data;
        dailySettlement = {
          day: typeof dd.day === 'string' ? dd.day : todayUtc,
          settledCount: Number(dd.settledCount ?? dd.settled_count ?? 0),
          settledAmountBDT: Number(dd.settledAmountBDT ?? dd.settled_amount_bdt ?? 0),
          returnedTodayCount: Number(
            dd.returnedTodayCount ?? dd.returnedCount ?? dd.returned_count ?? 0
          ),
        };
      } else {
        const dayStartIso = `${todayUtc}T00:00:00.000Z`;
        const [settledTodayRows, returnedTodayRows] = await Promise.all([
          supabaseRestSelect(
            'orders',
            `select=total_bdt&settled_at=gte.${encodeURIComponent(dayStartIso)}&limit=500`,
            env
          ).catch(() => [] as Array<Record<string, unknown>>),
          supabaseRestSelect(
            'orders',
            `select=id&returned_at=gte.${encodeURIComponent(dayStartIso)}&limit=500`,
            env
          ).catch(() => [] as Array<Record<string, unknown>>),
        ]);
        dailySettlement = {
          day: todayUtc,
          settledCount: settledTodayRows.length,
          settledAmountBDT: settledTodayRows.reduce((s, r) => s + Number(r.total_bdt || 0), 0),
          returnedTodayCount: returnedTodayRows.length,
        };
      }

      return Response.json(
        {
          ok: true,
          ...res,
          page,
          limit,
          statusCounts,
          historyCounts,
          dailySettlement,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    return Response.json({ ok: true, ...res, page, limit }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : `Failed to load ${resource}.`;
    const statusMatch = /\((\d{3})\)/.exec(rawMsg);
    logWorkerEvent('error', 'admin_paged_query_failed', {
      resource,
      table: tableName,
      upstreamStatus: statusMatch ? Number(statusMatch[1]) : undefined,
    });
    return Response.json(
      { ok: false, error: rawMsg.slice(0, 260) },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}

async function handleAdminClientsHistory(
  request: Request,
  env: WorkerEnv
): Promise<Response> {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return auth.res;

  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'Admin clients history requires SUPABASE_SERVICE_ROLE_KEY.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const url = new URL(request.url);
  const search = sanitizeSearchFilter(url.searchParams.get('search'));

  try {
    const [customersRows, ordersRows] = await Promise.all([
      supabaseRestSelect(
        'customers',
        'select=*&order=created_at.desc&limit=1000',
        env
      ),
      supabaseRestSelect(
        'orders',
        'select=*&order=created_at.desc&limit=2000',
        env
      ),
    ]);

    const payload = buildClientsHistoryFromRecords({
      customers: customersRows as Record<string, unknown>[],
      orders: ordersRows as Record<string, unknown>[],
      search,
    });
    return Response.json(payload, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Failed to load clients history.';
    logWorkerEvent('error', 'admin_clients_history_failed', {
      error: rawMsg.slice(0, 180),
    });
    return Response.json(
      { ok: false, error: 'Unable to load clients and purchase history right now.' },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}

function normalizeLogCategory(raw: unknown): SystemLogCategory {
  const v = String(raw || '').toLowerCase();
  if (v === 'traffic' || v === 'orders' || v === 'comms' || v === 'security' || v === 'system') {
    return v;
  }
  return 'system';
}

function normalizeLogLevel(raw: unknown): SystemLogLevel {
  const v = String(raw || '').toLowerCase();
  if (v === 'warn' || v === 'warning') return 'warn';
  if (v === 'error' || v === 'fatal') return 'error';
  return 'info';
}

function normalizeLogDirection(raw: unknown): SystemLogDirection {
  const v = String(raw || '').toLowerCase();
  if (v === 'in' || v === 'inbound') return 'in';
  if (v === 'out' || v === 'outbound') return 'out';
  return 'internal';
}

async function handleAdminSystemLogs(
  request: Request,
  env: WorkerEnv
): Promise<Response> {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return auth.res;

  if (auth.role !== 'super_admin') {
    return Response.json(
      { ok: false, error: 'Super Admin access is required to view system logs.' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'System logs require SUPABASE_SERVICE_ROLE_KEY.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const url = new URL(request.url);
  const limit = Math.min(300, Math.max(10, Math.floor(Number(url.searchParams.get('limit') || 120))));
  const rawCategory = (url.searchParams.get('category') || 'all').trim().toLowerCase();
  const isErrorsFilter = rawCategory === 'errors';
  const isAiFilter = rawCategory === 'ai';
  const categoryFilter: SystemLogCategory | 'all' | 'errors' | 'ai' =
    isErrorsFilter
      ? 'errors'
      : isAiFilter
        ? 'ai'
        : rawCategory === 'traffic' ||
            rawCategory === 'orders' ||
            rawCategory === 'comms' ||
            rawCategory === 'security' ||
            rawCategory === 'system'
          ? rawCategory
          : 'all';

  let hasSystemLogsTable = true;
  const fetchSafe = async (
    table: string,
    query: string,
    onError?: () => void
  ): Promise<Record<string, unknown>[]> => {
    try {
      return await supabaseRestSelect(table, query, env);
    } catch {
      if (onError) onError();
      return [];
    }
  };

  // Push down category filters into PostgREST queries
  let systemLogsQuery = `select=*&order=created_at.desc&limit=${limit}`;
  if (isErrorsFilter) {
    systemLogsQuery += '&level=in.(error,warn)';
  } else if (isAiFilter) {
    systemLogsQuery += '&or=(event.ilike.*agent*,event.ilike.*ai*,path.ilike.*agent-*)';
  } else if (categoryFilter !== 'all') {
    systemLogsQuery += `&category=eq.${encodeURIComponent(categoryFilter)}`;
  }

  const includeTraffic = categoryFilter === 'all' || categoryFilter === 'traffic';
  const includeOrders = categoryFilter === 'all' || categoryFilter === 'orders' || isErrorsFilter;
  const includeComms = categoryFilter === 'all' || categoryFilter === 'comms' || isErrorsFilter;
  const includeTickets = categoryFilter === 'all' || categoryFilter === 'comms';

  const paymentQuery = isErrorsFilter
    ? 'select=*&status=in.(failed,error,cancelled)&order=created_at.desc&limit=60'
    : 'select=*&order=created_at.desc&limit=60';
  const emailQuery = isErrorsFilter
    ? 'select=*&status=in.(failed,error)&order=created_at.desc&limit=60'
    : 'select=*&order=created_at.desc&limit=60';
  const smsQuery = isErrorsFilter
    ? 'select=*&status=in.(failed,error)&order=created_at.desc&limit=60'
    : 'select=*&order=created_at.desc&limit=60';

  const [
    systemLogRows,
    analyticsRows,
    paymentRows,
    emailRows,
    smsRows,
    ticketRows,
  ] = await Promise.all([
    fetchSafe('system_logs', systemLogsQuery, () => {
      hasSystemLogsTable = false;
    }),
    includeTraffic
      ? fetchSafe('site_analytics_events', 'select=*&order=created_at.desc&limit=80')
      : Promise.resolve([]),
    includeOrders
      ? fetchSafe('payment_transactions', paymentQuery)
      : Promise.resolve([]),
    includeComms
      ? fetchSafe('email_logs', emailQuery)
      : Promise.resolve([]),
    includeComms
      ? fetchSafe('sms_logs', smsQuery)
      : Promise.resolve([]),
    includeTickets
      ? fetchSafe('support_tickets', 'select=*&order=created_at.desc&limit=50')
      : Promise.resolve([]),
  ]);

  const entries: SystemLogEntry[] = [];

  for (const row of systemLogRows) {
    const meta =
      row.meta && typeof row.meta === 'object' && !Array.isArray(row.meta)
        ? (row.meta as Record<string, unknown>)
        : {};
    entries.push({
      id: `sys-${String(row.id ?? Math.random())}`,
      source: 'system_logs',
      category: normalizeLogCategory(row.category),
      level: normalizeLogLevel(row.level),
      direction: normalizeLogDirection(row.direction),
      event: String(row.event || 'system_event'),
      method: typeof row.method === 'string' ? row.method : undefined,
      path: typeof row.path === 'string' ? row.path : undefined,
      statusCode: typeof row.status_code === 'number' ? row.status_code : undefined,
      actor: typeof row.actor === 'string' ? row.actor : undefined,
      ip: typeof row.ip === 'string' ? row.ip : undefined,
      message: String(row.message || row.event || ''),
      meta,
      createdAt: String(row.created_at || ''),
    });
  }

  for (const row of analyticsRows) {
    const eventType = String(row.event_type || 'page_view');
    const path = typeof row.path === 'string' ? row.path : '/';
    entries.push({
      id: `ana-${String(row.id ?? Math.random())}`,
      source: 'site_analytics_events',
      category: 'traffic',
      level: 'info',
      direction: 'in',
      event: eventType,
      method: 'GET',
      path,
      actor: typeof row.visitor_id === 'string' ? row.visitor_id : undefined,
      message: `${eventType} on ${path}`,
      meta: {
        sessionId: row.session_id ?? null,
        productId: row.product_id ?? null,
        referrer: row.referrer ?? null,
        deviceType: row.device_type ?? null,
      },
      createdAt: String(row.created_at || ''),
    });
  }

  for (const row of paymentRows) {
    const status = String(row.status || 'initiated').toLowerCase();
    const level: SystemLogLevel =
      status === 'failed' || status === 'error'
        ? 'error'
        : status === 'cancelled' || status === 'pending'
          ? 'warn'
          : 'info';
    const gateway = String(row.gateway || row.provider || 'payment');
    entries.push({
      id: `pay-${String(row.id ?? Math.random())}`,
      source: 'payment_transactions',
      category: 'orders',
      level,
      direction: 'out',
      event: `payment_${status}`,
      actor: typeof row.order_number === 'string' ? row.order_number : undefined,
      message: `${gateway.toUpperCase()} transaction ${status}${row.amount_bdt ? ` · BDT ${row.amount_bdt}` : ''}`,
      meta: {
        orderNumber: row.order_number ?? null,
        gateway,
        txId: row.tran_id ?? row.tx_id ?? null,
        amountBDT: row.amount_bdt ?? null,
        status,
      },
      createdAt: String(row.created_at || ''),
    });
  }

  for (const row of emailRows) {
    const status = String(row.status || 'sent').toLowerCase();
    const level: SystemLogLevel =
      status === 'failed' || status === 'error' ? 'error' : status === 'queued' ? 'warn' : 'info';
    const recipient = String(row.recipient || row.to_email || '');
    entries.push({
      id: `eml-${String(row.id ?? Math.random())}`,
      source: 'email_logs',
      category: 'comms',
      level,
      direction: 'out',
      event: String(row.email_type || row.template || 'email_dispatch'),
      actor: recipient || undefined,
      message: `Email (${status})${recipient ? ` to ${recipient}` : ''}${row.subject ? ` — ${String(row.subject).slice(0, 80)}` : ''}`,
      meta: {
        status,
        recipient,
        subject: row.subject ?? null,
        orderNumber: row.order_number ?? null,
        provider: row.provider ?? null,
        error: row.error_message ?? null,
      },
      createdAt: String(row.created_at || ''),
    });
  }

  for (const row of smsRows) {
    const status = String(row.status || 'sent').toLowerCase();
    const level: SystemLogLevel =
      status === 'failed' || status === 'error' ? 'error' : status === 'queued' ? 'warn' : 'info';
    const phone = String(row.phone || row.recipient || '');
    entries.push({
      id: `sms-${String(row.id ?? Math.random())}`,
      source: 'sms_logs',
      category: 'comms',
      level,
      direction: 'out',
      event: String(row.sms_type || 'sms_dispatch'),
      actor: phone || undefined,
      message: `SMS (${status})${phone ? ` to ${phone}` : ''}`,
      meta: {
        status,
        phone,
        provider: row.provider ?? null,
        error: row.error_message ?? null,
      },
      createdAt: String(row.created_at || ''),
    });
  }

  for (const row of ticketRows) {
    const status = String(row.status || 'open').toLowerCase();
    const level: SystemLogLevel = status === 'open' ? 'warn' : 'info';
    entries.push({
      id: `tkt-${String(row.id ?? Math.random())}`,
      source: 'support_tickets',
      category: 'comms',
      level,
      direction: 'in',
      event: 'support_ticket',
      actor: typeof row.name === 'string' ? row.name : undefined,
      message: `${String(row.source || 'contact')} ticket (${status}): ${String(row.message || '').slice(0, 100)}`,
      meta: {
        status,
        channel: row.channel ?? null,
        source: row.source ?? null,
        orderNumber: row.order_number ?? null,
      },
      createdAt: String(row.created_at || ''),
    });
  }

  const filtered = entries
    .filter((entry) => {
      if (categoryFilter === 'all') return true;
      if (categoryFilter === 'errors') {
        return entry.level === 'error' || entry.level === 'warn';
      }
      if (categoryFilter === 'ai') {
        const hay = `${entry.event} ${entry.path || ''} ${entry.message}`.toLowerCase();
        return hay.includes('agent') || hay.includes('/api/agent') || hay.includes('ai_');
      }
      return entry.category === categoryFilter;
    })
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, limit);

  const summary = {
    total: filtered.length,
    inboundTraffic: filtered.filter((e) => e.direction === 'in').length,
    outboundEvents: filtered.filter((e) => e.direction === 'out').length,
    warningsOrErrors: filtered.filter((e) => e.level === 'warn' || e.level === 'error').length,
    hasSystemLogsTable,
  };

  return Response.json({ ok: true, logs: filtered, summary }, { status: 200, headers: NO_STORE_HEADERS });
}

async function handleAdminAnalyticsReport(request: Request, env: WorkerEnv): Promise<Response> {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return auth.res;

  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'Admin analytics requires SUPABASE_SERVICE_ROLE_KEY.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const url = new URL(request.url);
  const fromParam = url.searchParams.get('from');
  const toParam = url.searchParams.get('to');
  if (!isValidOptionalIsoDate(fromParam) || !isValidOptionalIsoDate(toParam)) {
    return Response.json({ error: 'Invalid ISO date filter parameter.' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const todayStartIso = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  const [orderAnalyticsRes, trafficRes, todayOrdersRows] = await Promise.all([
    supabaseServiceRpc<Record<string, unknown>>(
      'get_admin_order_analytics',
      { p_from: fromParam || null, p_to: toParam || null },
      env
    ),
    supabaseServiceRpc<Record<string, unknown>>(
      'get_analytics_summary',
      { p_from: fromParam || null, p_to: toParam || null },
      env
    ),
    supabaseRestSelect(
      'orders',
      `select=status,payment_verification_status,total_bdt&created_at=gte.${encodeURIComponent(todayStartIso)}`,
      env
    ).catch(() => [] as Array<Record<string, unknown>>),
  ]);

  if (!orderAnalyticsRes.ok) {
    return Response.json(
      { error: orderAnalyticsRes.error },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }

  let todayShipped = Number(orderAnalyticsRes.data.todayShipped ?? 0);
  let todayDelivered = Number(orderAnalyticsRes.data.todayDelivered ?? 0);
  let todayCancelled = Number(orderAnalyticsRes.data.todayCancelled ?? 0);
  let todayRevenue = Number(orderAnalyticsRes.data.todayRevenue ?? 0);
  if (Array.isArray(todayOrdersRows) && todayOrdersRows.length > 0) {
    todayShipped = 0;
    todayDelivered = 0;
    todayCancelled = 0;
    todayRevenue = 0;
    for (const row of todayOrdersRows) {
      if (row.status === 'shipped') todayShipped += 1;
      else if (row.status === 'delivered') todayDelivered += 1;
      else if (row.status === 'cancelled') todayCancelled += 1;
      // Strict realized paid-and-delivered accounting rule
      if (isOrderRealizedPaidAndDelivered(row as { status?: string; payment_verification_status?: string })) {
        todayRevenue += Math.max(0, Number(row.total_bdt ?? 0));
      }
    }
  }

  return Response.json(
    {
      ok: true,
      orderAnalytics: {
        ...orderAnalyticsRes.data,
        todayRevenue: Math.round(todayRevenue),
        todayShipped,
        todayDelivered,
        todayCancelled,
      },
      trafficSummary: trafficRes.ok
        ? trafficRes.data
        : {
            totalVisitors: 0,
            totalSessions: 0,
            totalPageViews: 0,
            todayVisitors: 0,
            todaySessions: 0,
            todayPageViews: 0,
          },
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handleCustomerLoyaltyRedeem(
  request: Request,
  env: WorkerEnv
): Promise<Response> {
  const verifiedUser = await verifySupabaseToken(request.headers.get('Authorization'), env);
  if (!verifiedUser || isMockAuthUser(verifiedUser)) {
    return Response.json(
      { ok: false, error: 'Authentication required to redeem loyalty rewards.' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (!hasSupabaseServiceRole(env) || !env.SUPABASE_URL) {
    return Response.json(
      { ok: false, error: 'Loyalty redemption requires SUPABASE_SERVICE_ROLE_KEY.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const [settingsRow, customerRow] = await Promise.all([
      supabaseRestGetOne('site_settings', 'key=eq.public', env),
      supabaseRestGetOne('customers', `uid=eq.${encodeURIComponent(verifiedUser.uid)}`, env),
    ]);

    const cmsVal = ((settingsRow?.value as Record<string, unknown> | undefined)?.cms || {}) as Record<
      string,
      unknown
    >;
    const loyaltySettings =
      cmsVal.loyaltySettings && typeof cmsVal.loyaltySettings === 'object'
        ? (cmsVal.loyaltySettings as LoyaltyProgramSettings)
        : null;

    if (!loyaltySettings || !loyaltySettings.enabled || !Array.isArray(loyaltySettings.tiers)) {
      return Response.json(
        { ok: false, error: 'Loyalty rewards program is not currently enabled.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!customerRow) {
      return Response.json(
        { ok: false, error: 'Customer profile not found.' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const currentVoucherPct = Number(customerRow.active_loyalty_discount_percent ?? 0);
    if (currentVoucherPct > 0) {
      return Response.json(
        {
          ok: false,
          error: `You already have an active ${currentVoucherPct}% loyalty voucher waiting for checkout.`,
          activeLoyaltyDiscountPercent: currentVoucherPct,
        },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const resetAtIso =
      typeof customerRow.loyalty_reset_at === 'string' && customerRow.loyalty_reset_at.trim()
        ? customerRow.loyalty_reset_at.trim()
        : null;
    const ordersQuery =
      `select=status,payment_verification_status,total_bdt,created_at&customer_uid=eq.${encodeURIComponent(verifiedUser.uid)}` +
      (resetAtIso ? `&created_at=gt.${encodeURIComponent(resetAtIso)}` : '') +
      '&limit=1000';
    const orderRows = await supabaseRestSelect('orders', ordersQuery, env);

    const realizedSpendBDT = Math.round(
      orderRows.reduce(
        (sum, row) =>
          isOrderRealizedPaidAndDelivered(
            row as { status?: string; payment_verification_status?: string }
          )
            ? sum + Math.max(0, Number(row.total_bdt ?? 0))
            : sum,
        0
      )
    );

    const unlockedTier = [...loyaltySettings.tiers]
      .filter(
        (t) =>
          Number.isFinite(Number(t.minSpendBDT)) &&
          Number.isFinite(Number(t.discountPercent)) &&
          Number(t.discountPercent) > 0 &&
          realizedSpendBDT >= Number(t.minSpendBDT)
      )
      .sort((a, b) => Number(b.discountPercent) - Number(a.discountPercent))[0];

    if (!unlockedTier) {
      return Response.json(
        {
          ok: false,
          error: 'You have not reached the minimum realized spend required to unlock a loyalty reward yet.',
          realizedSpendBDT,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const nextPct = Math.max(1, Math.min(100, Math.round(Number(unlockedTier.discountPercent))));
    const nowIso = new Date().toISOString();
    const tierName = String(unlockedTier.nameEn || unlockedTier.nameBn || 'Loyalty Reward').slice(0, 80);

    // Atomic single-use compare-and-swap guard: active_loyalty_discount_percent=eq.0
    const patchUrl =
      `${env.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/customers` +
      `?uid=eq.${encodeURIComponent(verifiedUser.uid)}&active_loyalty_discount_percent=eq.0`;
    const patchRes = await fetchWithTimeout(
      patchUrl,
      {
        method: 'PATCH',
        headers: buildSupabaseKeyHeaders(env.SUPABASE_SERVICE_ROLE_KEY || '', {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        }),
        body: JSON.stringify({
          active_loyalty_discount_percent: nextPct,
          active_loyalty_tier_name: tierName,
          loyalty_reset_at: nowIso,
          updated_at: nowIso,
        }),
      },
      7000
    );

    if (!patchRes.ok) {
      const errBody = await patchRes.text().catch(() => '');
      return Response.json(
        { ok: false, error: errBody || 'Failed to activate loyalty voucher.' },
        { status: 502, headers: NO_STORE_HEADERS }
      );
    }

    const updatedRows = (await patchRes.json().catch(() => [])) as Array<Record<string, unknown>>;
    if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
      return Response.json(
        { ok: false, error: 'A loyalty voucher is already active for this account.' },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    return Response.json(
      {
        ok: true,
        activeLoyaltyDiscountPercent: nextPct,
        activeLoyaltyTierName: tierName,
        loyaltyResetAt: nowIso,
        realizedSpendBDT,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Unable to redeem loyalty reward.';
    logWorkerEvent('error', 'loyalty_redeem_failed', { error: rawMsg.slice(0, 180) });
    return Response.json(
      { ok: false, error: 'Unable to redeem loyalty reward right now.' },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}

async function handleClientErrorTelemetry(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as {
    message?: string;
    path?: string;
    context?: string;
  };
  logWorkerEvent('error', 'client_error', {
    message: String(body.message || 'Unknown error').slice(0, 300),
    path: String(body.path || '/').slice(0, 160),
    context: String(body.context || 'spa').slice(0, 80),
  });
  return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
}

export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response> {
  const startMs = Date.now();
  const url = new URL(request.url);
  const cors = resolveCorsHeaders(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  // Explicit privacy guard: block internal docs and uploaded attachment paths
  if (
    url.pathname === '/docs' ||
    url.pathname.startsWith('/docs/') ||
    url.pathname === '/assets/aistudio' ||
    url.pathname.startsWith('/assets/aistudio/')
  ) {
    return attachCors(
      new Response('Not Found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', ...NO_STORE_HEADERS },
      }),
      cors
    );
  }

  const res = await handleWorkerRequestInner(request, url, env, cors, ctx);
  if (url.pathname.startsWith('/api/')) {
    const latencyMs = Math.max(0, Date.now() - startMs);
    const threshold = resolveSlowLatencyThresholdMs(url.pathname, request.method, res.status);
    if (res.status >= 500) {
      logWorkerEvent('error', 'api.error', {
        method: request.method,
        path: url.pathname,
        statusCode: res.status,
        latencyMs,
      });
    } else if (latencyMs > threshold) {
      logWorkerEvent('warn', 'api.slow_latency', {
        method: request.method,
        path: url.pathname,
        statusCode: res.status,
        latencyMs,
        thresholdMs: threshold,
      });
    }
  }
  return res;
}

async function handleWorkerRequestInner(
  request: Request,
  url: URL,
  rawEnv: WorkerEnv,
  cors: Record<string, string>,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response> {
  const env = shouldSkipDbConfigResolve(request.method, url.pathname)
    ? rawEnv
    : await resolveWorkerEnvWithSupabase(rawEnv, request);
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'local';

  if (url.pathname === '/robots.txt' && request.method === 'GET') {
    const stagingHosts = [env.STAGING_HOSTNAMES, env.APPROVED_PREVIEW_HOSTS]
      .filter(Boolean)
      .join(',');
    return attachCors(
      new Response(buildRobotsTxt(url.origin, stagingHosts), {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      }),
      cors
    );
  }

  if (
    (url.pathname === '/sitemap.xml' || url.pathname === '/api/sitemap.xml') &&
    request.method === 'GET'
  ) {
    let categories: Array<{ slug: string; isActive?: boolean }> = [];
    let products: Array<{ slug: string; isActive?: boolean; updatedAt?: string; createdAt?: string }> = [];
    let promos: Array<{ slug: string; isPublished?: boolean }> = [];

    if (env.SUPABASE_URL && (env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY)) {
      const [dbCats, dbProds, dbPromos] = await Promise.all([
        supabaseRestSelect(
          'categories',
          'select=slug,is_active&is_active=eq.true&limit=100',
          env
        ).catch(() => []),
        supabaseRestSelect(
          'products',
          'select=slug,is_active,updated_at,created_at&is_active=eq.true&limit=250',
          env
        ).catch(() => []),
        supabaseRestSelect(
          'promo_pages',
          'select=slug,is_published&is_published=eq.true&limit=50',
          env
        ).catch(() => []),
      ]);
      categories = dbCats.map((c) => ({
        slug: String(c.slug || ''),
        isActive: c.is_active !== false,
      }));
      products = dbProds.map((p) => ({
        slug: String(p.slug || ''),
        isActive: p.is_active !== false,
        updatedAt: typeof p.updated_at === 'string' ? p.updated_at : undefined,
        createdAt: typeof p.created_at === 'string' ? p.created_at : undefined,
      }));
      promos = dbPromos.map((pr) => ({
        slug: String(pr.slug || ''),
        isPublished: pr.is_published !== false,
      }));
    } else if (isMockFallbackAllowed(env, resolveRequestMockHostname(request, env))) {
      categories = DEFAULT_CATEGORIES;
      products = DEFAULT_PRODUCTS;
      promos = DEFAULT_PROMO_PAGES;
    }

    return attachCors(
      new Response(buildXmlSitemap({ origin: url.origin, categories, products, promoPages: promos }), {
        status: 200,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=1800, s-maxage=3600',
        },
      }),
      cors
    );
  }

  if (url.pathname === '/api/health' && request.method === 'GET') {
    return attachCors(
      Response.json({
        ok: true,
        runtime: 'dp-fashion-worker',
        geminiModel: env.GEMINI_MODEL || 'gemini-helium',
        workersAiBinding: Boolean(env.AI && typeof env.AI.run === 'function'),
        sslcommerz: getSslCommerzConfigStatus(env),
        paymentAdapters: getPaymentAdaptersHealth(env),
        directGateways: {
          bkash: getBkashConfigStatus(env),
          nagad: getNagadConfigStatus(env),
          rocket: getRocketConfigStatus(env),
        },
        sms: getSmsConfigStatus(env),
        emailConfigured: Boolean(
          resolveConfiguredSenderEmail(env.EMAIL_FROM) &&
            ((env.RESEND_API_KEY || '').trim() ||
              (env.POSTMARK_SERVER_TOKEN || '').trim() ||
              (env.EMAIL_WEBHOOK_URL || '').trim())
        ),
      }),
      cors
    );
  }

  if (url.pathname === '/api/storefront' && request.method === 'GET') {
    return attachCors(await handleStorefrontGet(request, env, ctx), cors);
  }

  if (url.pathname === '/api/storefront/purge' && request.method === 'POST') {
    return attachCors(await handleStorefrontPurge(request, env, ctx), cors);
  }

  if (url.pathname.startsWith('/api/payments/sslcommerz/')) {
    const action = url.pathname.replace('/api/payments/sslcommerz/', '') as
      | 'success'
      | 'fail'
      | 'cancel'
      | 'ipn';
    if (
      (action === 'success' || action === 'fail' || action === 'cancel' || action === 'ipn') &&
      (request.method === 'POST' || request.method === 'GET')
    ) {
      return attachCors(await handleSslCommerzCallback(request, action, env), cors);
    }
  }

  if (
    url.pathname === '/api/payments/bkash/callback' &&
    (request.method === 'GET' || request.method === 'POST')
  ) {
    return attachCors(await handleBkashCallback(request, env), cors);
  }

  if (
    url.pathname === '/api/payments/nagad/callback' &&
    (request.method === 'GET' || request.method === 'POST')
  ) {
    return attachCors(await handleNagadCallback(request, env), cors);
  }

  if (
    url.pathname === '/api/payments/rocket/callback' &&
    (request.method === 'GET' || request.method === 'POST')
  ) {
    return attachCors(await handleRocketCallback(request, env), cors);
  }

  if (url.pathname === '/api/orders/place' && request.method === 'POST') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'orders-place',
      max: 15,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(
        rateLimitExceededResponse(rl, 'Too many checkout attempts. Please wait a moment.', NO_STORE_HEADERS),
        cors
      );
    }
    return attachCors(await handleOrderPlace(request, env, ip, ctx), cors);
  }

  if (url.pathname === '/api/orders/track' && request.method === 'POST') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'orders-track',
      max: 30,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(
        rateLimitExceededResponse(rl, 'Too many order lookup requests.', NO_STORE_HEADERS),
        cors
      );
    }
    return attachCors(await handleOrderTrack(request, env), cors);
  }

  if (url.pathname === '/api/orders/invoice' && request.method === 'POST') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'orders-invoice',
      max: 25,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(
        rateLimitExceededResponse(rl, 'Too many invoice download requests.', NO_STORE_HEADERS),
        cors
      );
    }
    return attachCors(await handleOrderInvoicePdf(request, env), cors);
  }

  if (
    (url.pathname === '/api/orders/payment-proof' && request.method === 'POST') ||
    (url.pathname.startsWith('/api/orders/') &&
      url.pathname.endsWith('/payment-proof') &&
      request.method === 'GET')
  ) {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'orders-proof',
      max: 25,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(
        rateLimitExceededResponse(rl, 'Too many payment proof requests.', NO_STORE_HEADERS),
        cors
      );
    }
    const routeOrderNum =
      url.pathname.startsWith('/api/orders/') && url.pathname.endsWith('/payment-proof')
        ? url.pathname.slice('/api/orders/'.length, -'/payment-proof'.length)
        : undefined;
    return attachCors(await handleCustomerPaymentProofDownload(request, env, routeOrderNum), cors);
  }

  if (url.pathname === '/api/customer/loyalty/redeem' && request.method === 'POST') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'loyalty-redeem',
      max: 10,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(
        rateLimitExceededResponse(rl, 'Too many loyalty redemption requests.', NO_STORE_HEADERS),
        cors
      );
    }
    return attachCors(await handleCustomerLoyaltyRedeem(request, env), cors);
  }

  if (url.pathname === '/api/support/ticket' && request.method === 'POST') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'support-ticket',
      max: 10,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(
        rateLimitExceededResponse(rl, 'Too many support submissions.', NO_STORE_HEADERS),
        cors
      );
    }
    return attachCors(await handleSupportTicketCreate(request, env, ip), cors);
  }

  if (url.pathname === '/api/agent-a' && request.method === 'POST') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'agent-a',
      max: 30,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(rateLimitExceededResponse(rl, 'Rate limit exceeded.', NO_STORE_HEADERS), cors);
    }
    return attachCors(await handleAgentA(request, env, ctx), cors);
  }

  if (url.pathname === '/api/agent-b' && request.method === 'POST') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'agent-b',
      max: 12,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(rateLimitExceededResponse(rl, 'Too many chat requests.', NO_STORE_HEADERS), cors);
    }
    return attachCors(await handleAgentB(request, env, ctx), cors);
  }

  if (url.pathname === '/api/tracking/meta-capi' && request.method === 'POST') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'meta-capi',
      max: 60,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(rateLimitExceededResponse(rl, 'Rate limit exceeded.', NO_STORE_HEADERS), cors);
    }
    return attachCors(await handleMetaCapi(request, env, ctx), cors);
  }

  if (url.pathname === '/api/promo/validate' && request.method === 'POST') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'promo-validate',
      max: 40,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(rateLimitExceededResponse(rl, 'Too many promo checks.', NO_STORE_HEADERS), cors);
    }
    return attachCors(await handlePromoValidate(request, env), cors);
  }

  if (url.pathname === '/api/analytics/track' && request.method === 'POST') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'analytics-track',
      max: 120,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(rateLimitExceededResponse(rl, 'Rate limit exceeded.', NO_STORE_HEADERS), cors);
    }
    return attachCors(await handleAnalyticsTrack(request, env), cors);
  }

  if (url.pathname === '/api/analytics/summary' && request.method === 'GET') {
    return attachCors(await handleAnalyticsSummary(request, env), cors);
  }

  if (url.pathname === '/api/admin/bootstrap-super-admin') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'admin-bootstrap',
      max: 10,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(
        rateLimitExceededResponse(rl, 'Too many bootstrap attempts.', NO_STORE_HEADERS),
        cors
      );
    }
  }

  if (url.pathname.startsWith('/api/admin/')) {
    const handledAdmin = await handleAdminMutationOrQuery(request, env, ctx);
    if (handledAdmin) {
      return attachCors(handledAdmin, cors);
    }
  }

  if (url.pathname === '/api/admin/orders' && request.method === 'GET') {
    return attachCors(await handleAdminPagedEndpoint(request, env, 'orders'), cors);
  }

  if (url.pathname === '/api/admin/customers' && request.method === 'GET') {
    return attachCors(await handleAdminPagedEndpoint(request, env, 'customers'), cors);
  }

  if (url.pathname === '/api/admin/tickets' && request.method === 'GET') {
    return attachCors(await handleAdminPagedEndpoint(request, env, 'tickets'), cors);
  }

  if (url.pathname === '/api/admin/analytics-report' && request.method === 'GET') {
    return attachCors(await handleAdminAnalyticsReport(request, env), cors);
  }

  if (url.pathname === '/api/admin/clients-history' && request.method === 'GET') {
    return attachCors(await handleAdminClientsHistory(request, env), cors);
  }

  if (url.pathname === '/api/admin/system-logs' && request.method === 'GET') {
    return attachCors(await handleAdminSystemLogs(request, env), cors);
  }

  if (url.pathname === '/api/db/reconcile') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'db-reconcile',
      max: 10,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(
        rateLimitExceededResponse(rl, 'Too many database audit requests.', NO_STORE_HEADERS),
        cors
      );
    }
    return attachCors(await handleDbReconcileAuditRoute(request, env), cors);
  }

  if (url.pathname === '/api/telemetry/client-error' && request.method === 'POST') {
    const rl = await checkDistributedRateLimit({
      ip,
      bucket: 'client-error',
      max: 20,
      windowSeconds: 60,
      env,
      ctx,
    });
    if (!rl.allowed) {
      return attachCors(rateLimitExceededResponse(rl, 'Too many telemetry events.', NO_STORE_HEADERS), cors);
    }
    return attachCors(await handleClientErrorTelemetry(request), cors);
  }

  void fetchWithTimeout;
  if (env.ASSETS && typeof env.ASSETS.fetch === 'function' && !url.pathname.startsWith('/api/')) {
    const isDocumentRoute =
      (request.method === 'GET' || request.method === 'HEAD') &&
      !/\.[a-z0-9]{1,8}$/i.test(url.pathname);
    let assetReq = request;
    if (
      isDocumentRoute &&
      (request.headers.has('If-None-Match') || request.headers.has('If-Modified-Since'))
    ) {
      const strippedHeaders = new Headers(request.headers);
      strippedHeaders.delete('If-None-Match');
      strippedHeaders.delete('If-Modified-Since');
      assetReq = new Request(request.url, { method: 'GET', headers: strippedHeaders });
    }
    const assetRes = await env.ASSETS.fetch(assetReq);
    const contentType = assetRes.headers.get('Content-Type') || '';
    if (!isDocumentRoute || !contentType.includes('text/html')) {
      return assetRes;
    }

    const templateHtml = await assetRes.text();
    const { html, statusCode } = await renderDynamicSeoHtml({
      request,
      templateHtml,
      env,
    });
    const cleanPath = url.pathname.replace(/\/+$/, '') || '/';
    const isPrivateRoute =
      cleanPath === '/admin' ||
      cleanPath.startsWith('/admin/') ||
      cleanPath === '/account' ||
      cleanPath === '/wishlist' ||
      statusCode === 404;
    const headers = new Headers(assetRes.headers);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set(
      'Cache-Control',
      isPrivateRoute ? 'no-store, no-cache, must-revalidate' : 'public, max-age=60, s-maxage=300'
    );
    return attachCors(
      new Response(request.method === 'HEAD' ? null : html, {
        status: statusCode,
        headers,
      }),
      cors
    );
  }
  return attachCors(Response.json({ error: 'Worker route not found.' }, { status: 404 }), cors);
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx?: { waitUntil?: (p: Promise<unknown>) => void }
  ): Promise<Response> {
    return handleWorkerRequest(request, env, ctx);
  },
};
