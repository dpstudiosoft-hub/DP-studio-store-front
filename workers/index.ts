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
import { getPaymentAdaptersHealth } from './payments';
import {
  fetchWithTimeout,
  hasSupabaseServiceRole,
  isMockAuthUser,
  isMockFallbackAllowed,
  logWorkerEvent,
  resolveRequestMockHostname,
  supabaseRestGetOne,
  supabaseRestSelect,
  supabaseRestSelectPaged,
  supabaseRestUpsert,
  supabaseServiceRpc,
  verifyAdminRoleDetailed,
  verifySupabaseToken,
  verifyTurnstileToken,
  type WorkerEnv,
} from './supabaseAuth';
import {
  STOREFRONT_CACHE_URL,
  purgeStorefrontCaches,
  readCachedJson,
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

export { validatePaymentSubmission };

const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
};

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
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
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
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
  env: WorkerEnv,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response> {
  if (!env.SUPABASE_URL || (!env.SUPABASE_ANON_KEY && !env.SUPABASE_SERVICE_ROLE_KEY)) {
    return Response.json(
      { configured: false, error: 'Supabase storefront credentials are not configured.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const cached = await readCachedJson<Record<string, unknown>>(STOREFRONT_CACHE_URL);
  if (cached) {
    return Response.json(cached, {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=30, s-maxage=45, stale-while-revalidate=90',
        'X-DP-Fashion-Cache': 'HIT',
      },
    });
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
    await writeCachedJson(STOREFRONT_CACHE_URL, payload, 45, ctx);
  }

  return Response.json(payload, {
    status: 200,
    headers: {
      'Cache-Control': 'public, max-age=30, s-maxage=45, stale-while-revalidate=90',
      'X-DP-Fashion-Cache': 'MISS',
    },
  });
}

async function handleStorefrontPurge(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response> {
  const reqHost = resolveRequestMockHostname(request, env);
  const user = await verifySupabaseToken(request.headers.get('Authorization'), env, reqHost);
  if (!user) {
    return Response.json({ error: 'Authentication required.' }, { status: 401, headers: NO_STORE_HEADERS });
  }
  const check = await verifyAdminRoleDetailed(user, env, reqHost);
  if (!check.ok) {
    return Response.json(
      { error: check.error || 'Admin role required.', reason: check.reason },
      { status: check.httpStatus, headers: NO_STORE_HEADERS }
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
  };
  const ticketSource: 'contact_form' | 'wholesale_inquiry' =
    body.source === 'wholesale_inquiry' ? 'wholesale_inquiry' : 'contact_form';

  const reqHost = resolveRequestMockHostname(request, env);
  const turnstileCheck = await verifyTurnstileToken(body.turnstileToken, ip, env, reqHost);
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
  const eventType = (body.eventType || 'page_view').trim().slice(0, 40);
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
  const authUser = await verifySupabaseToken(request.headers.get('Authorization'), env, reqHost);
  if (!authUser) {
    return Response.json({ error: 'Authentication required.' }, { status: 401, headers: NO_STORE_HEADERS });
  }
  const check = await verifyAdminRoleDetailed(authUser, env, reqHost);
  if (!check.ok) {
    return Response.json(
      { error: check.error || 'Admin role required.', reason: check.reason },
      { status: check.httpStatus, headers: NO_STORE_HEADERS }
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
  const reqHost = resolveRequestMockHostname(request, env);
  const authUser = await verifySupabaseToken(request.headers.get('Authorization'), env, reqHost);
  if (!authUser) {
    return { ok: false as const, res: Response.json({ error: 'Authentication required.' }, { status: 401, headers: NO_STORE_HEADERS }) };
  }
  const check = await verifyAdminRoleDetailed(authUser, env, reqHost);
  if (!check.ok) {
    return {
      ok: false as const,
      res: Response.json(
        { error: check.error || 'Admin role required.', reason: check.reason },
        { status: check.httpStatus, headers: NO_STORE_HEADERS }
      ),
    };
  }
  return { ok: true as const, user: authUser };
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
    if (status && status !== 'all' && ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'].includes(status)) {
      parts.push(`status=eq.${encodeURIComponent(status)}`);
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
      `select=status&created_at=gte.${encodeURIComponent(todayStartIso)}`,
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
  if (Array.isArray(todayOrdersRows) && todayOrdersRows.length > 0) {
    todayShipped = 0;
    todayDelivered = 0;
    todayCancelled = 0;
    for (const row of todayOrdersRows) {
      if (row.status === 'shipped') todayShipped += 1;
      else if (row.status === 'delivered') todayDelivered += 1;
      else if (row.status === 'cancelled') todayCancelled += 1;
    }
  }

  return Response.json(
    {
      ok: true,
      orderAnalytics: {
        ...orderAnalyticsRes.data,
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
  const cors = resolveCorsHeaders(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const url = new URL(request.url);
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
        geminiModel: env.GEMINI_MODEL || 'gemini-4-hydrogen',
        sslcommerz: getSslCommerzConfigStatus(env),
        paymentAdapters: getPaymentAdaptersHealth(env),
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
    return attachCors(await handleStorefrontGet(env, ctx), cors);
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
      max: 25,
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
    return attachCors(await handleMetaCapi(request, env), cors);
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
