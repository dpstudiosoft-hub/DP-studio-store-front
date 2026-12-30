import {
  ALLOWED_ORDER_TRANSITIONS,
  canTransitionOrderStatus,
  isColorNotApplicable,
  type AgentPlatformConfig,
  type Category,
  type Order,
  type OrderStatus,
  type PaymentVerificationStatus,
  type Product,
  type PromoCode,
  type PromoPage,
  type SiteCMSConfig,
  type SupportTicket,
  type TrackingConfig,
} from '../src/lib/commerce';
import { purgeStorefrontCaches } from './cacheHelper';
import { dispatchTransactionalEmail, type EmailTemplateKey } from './emailService';
import { resolveCanonicalAppOrigin } from '../src/lib/domainConfig';
import { fetchPrivatePaymentProof, handleAdminMediaUpload } from './mediaPipeline';
import {
  buildFastestPresetConfig,
  buildPublicAiSummary,
  buildStoreManagerPresetConfig,
  executeWithAiFailover,
  getBudgetMsForTarget,
  invalidateAiConfigCache,
  isProviderAllowedForTarget,
  loadStoredDualAiConfigs,
  normalizeAiConfigSlots,
  normalizeOpenAiEndpoint,
  resetAiCircuitBreakers,
  sanitizeAuthHeaderMode,
  sanitizeCustomHeaderName,
  sanitizePipelineTarget,
  sanitizeProviderType,
  setMockPreviewDualAiConfig,
  testAiProviderConnection,
  validateAiEndpointUrl,
  type AiPipelineTarget,
  type AiSlotConfig,
  type StoredAiProviderConfig,
} from './aiProvider';
import {
  dispatchSmsAlert,
  dispatchTelegramAlert,
  dispatchWhatsAppAlert,
  type ExtendedNotificationEnv,
} from './notificationService';
import { canDispatchOrderWithPayment, refundBkashPayment } from './payments';
import { buildOrderInvoicePdfBytes } from './pdfInvoice';
import {
  hasSupabaseServiceRole,
  isMockAuthUser,
  isMockFallbackAllowed,
  logWorkerEvent,
  resolveCachedAdminAuth,
  resolveRequestMockHostname,
  supabaseRestDelete,
  supabaseRestGetOne,
  supabaseRestSelect,
  supabaseRestUpdate,
  supabaseRestUpsert,
  supabaseServiceRpc,
  verifySupabaseToken,
  type VerifiedAdminRole,
  type VerifiedSupabaseUser,
  type WorkerEnv,
} from './supabaseAuth';

const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
};

const VALID_ORDER_STATUSES = new Set<string>([
  'pending',
  'confirmed',
  'shipped',
  'delivered',
  'settled',
  'returned_to_sender',
  'cancelled',
]);

const VALID_PAYMENT_VERIFICATION = new Set<PaymentVerificationStatus>([
  'pending_cod',
  'manual_unverified',
  'gateway_not_integrated',
  'awaiting_gateway',
  'verified',
  'failed',
  'refunded',
]);

const VALID_TICKET_STATUSES = new Set<SupportTicket['status']>(['open', 'in_progress', 'resolved']);

async function requireAuthenticatedAdmin(request: Request, env: WorkerEnv): Promise<
  | { ok: true; user: VerifiedSupabaseUser; role: VerifiedAdminRole }
  | { ok: false; res: Response }
> {
  const cachedAuth = await resolveCachedAdminAuth(request, env);
  if (!cachedAuth.ok) {
    return {
      ok: false,
      res: Response.json(
        {
          error: cachedAuth.error,
          reason: cachedAuth.reason,
          ...(cachedAuth.pgCode ? { pgCode: cachedAuth.pgCode } : {}),
        },
        { status: cachedAuth.httpStatus, headers: NO_STORE_HEADERS }
      ),
    };
  }
  return { ok: true, user: cachedAuth.user, role: cachedAuth.role };
}

function sanitizeCmsSocialUrl(raw: unknown): string {
  const val = String(raw ?? '').trim().slice(0, 400);
  if (!val) return '';
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function sanitizeCmsSocialLinks(
  links: Record<string, unknown> | undefined
): Record<string, string> {
  if (!links || typeof links !== 'object') return {};
  const result: Record<string, string> = {};
  if ('facebookUrl' in links) result.facebookUrl = sanitizeCmsSocialUrl(links.facebookUrl);
  if ('instagramUrl' in links) result.instagramUrl = sanitizeCmsSocialUrl(links.instagramUrl);
  if ('tiktokUrl' in links) result.tiktokUrl = sanitizeCmsSocialUrl(links.tiktokUrl);
  if ('whatsappNumber' in links) {
    result.whatsappNumber = String(links.whatsappNumber ?? '')
      .replace(/[^0-9+\-\s]/g, '')
      .trim()
      .slice(0, 30);
  }
  if ('messengerUsername' in links) {
    result.messengerUsername = String(links.messengerUsername ?? '')
      .replace(/[^a-zA-Z0-9._-]/g, '')
      .trim()
      .slice(0, 80);
  }
  return result;
}

function buildSlug(raw: string | undefined, fallback: string): string {
  const clean = (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return clean || fallback;
}

function safeDecodeURIComponent(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function makeId(prefix: string, raw?: string): string {
  const clean = (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  const suffix = Math.random().toString(36).slice(2, 7);
  return clean ? `${prefix}-${clean}-${suffix}` : `${prefix}-${Date.now()}-${suffix}`;
}

async function handleAdminBootstrapRoute(
  request: Request,
  env: WorkerEnv
): Promise<Response> {
  const reqHost = resolveRequestMockHostname(request, env);
  const authUser = await verifySupabaseToken(request.headers.get('Authorization'), env, reqHost);
  if (!authUser || isMockAuthUser(authUser)) {
    return Response.json(
      { error: 'Valid Supabase authentication is required.' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'Initial Super Admin bootstrap requires SUPABASE_SERVICE_ROLE_KEY on the server.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const expectedEmail = (env.INITIAL_SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  const emailConfigured = Boolean(expectedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(expectedEmail));
  const callerEmail = (authUser.email || '').trim().toLowerCase();

  let existingAdmins: Array<Record<string, unknown>> = [];
  try {
    existingAdmins = await supabaseRestSelect('admins', 'select=uid,role&limit=2', env);
  } catch {
    return Response.json(
      { error: 'Administrator registry is temporarily unavailable.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const bootstrapped = existingAdmins.length > 0;
  const emailMatches = emailConfigured && callerEmail !== '' && callerEmail === expectedEmail;
  const eligible = !bootstrapped && emailMatches && Boolean(authUser.emailVerified);

  if (request.method === 'GET') {
    return Response.json(
      {
        ok: true,
        bootstrapped,
        eligible,
        emailConfigured,
        emailVerified: Boolean(authUser.emailVerified),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: NO_STORE_HEADERS });
  }

  if (!emailConfigured) {
    return Response.json(
      { error: 'INITIAL_SUPER_ADMIN_EMAIL is not configured on the server.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  if (!authUser.emailVerified) {
    return Response.json(
      { error: 'Please verify your email address before claiming Super Admin access.' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!emailMatches) {
    logWorkerEvent('warn', 'admin_bootstrap_unauthorized_attempt', {
      uid: authUser.uid,
    });
    return Response.json(
      { error: 'This account is not authorized to initialize the primary Super Admin.' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (bootstrapped) {
    return Response.json(
      {
        error:
          'Initial Super Admin has already been initialized. An existing Super Admin must grant additional admin roles.',
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  let rpcRes = await supabaseServiceRpc<Record<string, unknown>>(
    'initialize_first_super_admin',
    {
      p_uid: authUser.uid,
      p_expected_email: expectedEmail,
    },
    env,
    10000
  );

  // Preserve compatibility with live DBs still running Migration 003's 1-arg signature (DEF-01).
  // Server-side checks above already enforced emailConfigured, emailVerified, emailMatches, and !bootstrapped.
  if (
    !rpcRes.ok &&
    (rpcRes.status === 404 || /pgrst202|could not find the function/i.test(rpcRes.error || ''))
  ) {
    rpcRes = await supabaseServiceRpc<Record<string, unknown>>(
      'initialize_first_super_admin',
      { p_uid: authUser.uid },
      env,
      10000
    );
  }

  if (!rpcRes.ok) {
    const errMsg = rpcRes.error || 'Failed to initialize primary Super Admin.';
    const status = errMsg.toLowerCase().includes('already') ? 409 : 400;
    return Response.json({ error: errMsg }, { status, headers: NO_STORE_HEADERS });
  }

  logWorkerEvent('info', 'admin_super_admin_bootstrapped', {
    uid: authUser.uid,
    role: 'super_admin',
  });

  return Response.json(
    {
      ok: true,
      admin: {
        uid: authUser.uid,
        email: expectedEmail,
        role: 'super_admin',
      },
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

const ADMIN_SCOPED_PERMISSIONS = [
  'catalog:read',
  'catalog:write',
  'orders:read',
  'orders:write',
  'customers:read',
  'tickets:read',
  'tickets:write',
  'cms:read',
  'cms:write',
  'media:upload',
  'analytics:read',
] as const;

async function handleAdminVerifyRoute(request: Request, env: WorkerEnv): Promise<Response> {
  if (request.method !== 'GET') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: NO_STORE_HEADERS });
  }

  const cachedAuth = await resolveCachedAdminAuth(request, env);
  if (!cachedAuth.ok) {
    return Response.json(
      {
        ok: false,
        authenticated: cachedAuth.httpStatus !== 401,
        isAdmin: false,
        role: null,
        permissions: [],
        reason: cachedAuth.reason,
        ...(cachedAuth.pgCode ? { pgCode: cachedAuth.pgCode } : {}),
        error: cachedAuth.error,
      },
      { status: cachedAuth.httpStatus, headers: NO_STORE_HEADERS }
    );
  }
  const authUser = cachedAuth.user;

  return Response.json(
    {
      ok: true,
      authenticated: true,
      isAdmin: true,
      role: cachedAuth.role,
      permissions: cachedAuth.role === 'super_admin' ? ['*'] : [...ADMIN_SCOPED_PERMISSIONS],
      uid: authUser.uid,
      email: authUser.email || null,
      emailVerified: Boolean(authUser.emailVerified),
      source: cachedAuth.source,
      reason: cachedAuth.reason,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

const CORE_FOUNDATION_TABLES = [
  'admins',
  'categories',
  'products',
  'product_stock',
  'promo_pages',
  'promo_codes',
  'customers',
  'orders',
  'order_tracking',
  'support_tickets',
  'site_settings',
  'wishlists',
  'site_analytics_events',
  'payment_transactions',
  'email_logs',
  'media_assets',
] as const;

export async function handleDbReconcileAuditRoute(
  request: Request,
  env: WorkerEnv
): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: NO_STORE_HEADERS });
  }

  const auth = await requireAuthenticatedAdmin(request, env);
  if (!auth.ok) return auth.res;

  if (auth.role !== 'super_admin') {
    return Response.json(
      { error: 'Super Admin role is required to run database health reconciliation checks.' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'Database reconciliation checks require SUPABASE_SERVICE_ROLE_KEY on the server.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const body = (await request.json().catch(() => ({}))) as { mode?: string };
  const mode = body.mode === 'dry_run' ? 'dry_run' : 'audit';

  const tableChecks = await Promise.all(
    CORE_FOUNDATION_TABLES.map(async (table) => {
      try {
        await supabaseRestSelect(table, 'select=*&limit=0', env);
        return { table, ok: true };
      } catch {
        return { table, ok: false };
      }
    })
  );

  const [m010ColsOk, analyticsRpc, orderAnalyticsRpc, foundationRpc] = await Promise.all([
    supabaseRestSelect(
      'orders',
      'select=payment_proof_path,payment_verified_by,payment_verified_at,payment_rejection_reason&limit=0',
      env
    )
      .then(() => true)
      .catch(() => false),
    supabaseServiceRpc<Record<string, unknown>>(
      'get_analytics_summary',
      { p_from: null, p_to: null },
      env,
      8000
    ),
    supabaseServiceRpc<Record<string, unknown>>(
      'get_admin_order_analytics',
      { p_from: null, p_to: null },
      env,
      8000
    ),
    supabaseServiceRpc<Record<string, unknown>>('check_dp_foundation_health', {}, env, 8000),
  ]);

  const driftNotes: string[] = [];
  const missingTables = tableChecks.filter((t) => !t.ok).map((t) => t.table);
  if (missingTables.length > 0) {
    driftNotes.push(`Missing or inaccessible core tables: ${missingTables.join(', ')}.`);
  }
  if (!m010ColsOk) {
    driftNotes.push(
      'Migration 010 evidence columns missing on public.orders. Stage supabase/migrations/010_manual_payment_evidence.sql in Supabase SQL Editor.'
    );
  }
  if (!analyticsRpc.ok) {
    driftNotes.push('RPC public.get_analytics_summary unavailable. Verify Migration 003.');
  }
  if (!orderAnalyticsRpc.ok) {
    driftNotes.push('RPC public.get_admin_order_analytics unavailable. Verify Migration 003.');
  }
  if (!foundationRpc.ok) {
    driftNotes.push(
      'RPC public.check_dp_foundation_health not installed yet. Stage supabase/migrations/011_foundation_recovery_hardening.sql in Supabase SQL Editor.'
    );
  }

  logWorkerEvent('info', 'db_reconcile_audit_executed', {
    uid: auth.user.uid,
    role: auth.role,
    mode,
    driftCount: driftNotes.length,
  });

  return Response.json(
    {
      ok: driftNotes.length === 0,
      mode,
      readOnly: true,
      checkedAt: new Date().toISOString(),
      tables: tableChecks,
      migration010ColumnsReady: m010ColsOk,
      rpcs: {
        get_analytics_summary: analyticsRpc.ok,
        get_admin_order_analytics: orderAnalyticsRpc.ok,
        check_dp_foundation_health: foundationRpc.ok,
      },
      foundationHealth: foundationRpc.ok ? foundationRpc.data : null,
      driftNotes,
      stagedMigrations: [
        'supabase/migrations/009_super_admin_bootstrap_hardening.sql',
        'supabase/migrations/010_manual_payment_evidence.sql',
        'supabase/migrations/011_foundation_recovery_hardening.sql',
        'docs/db-reconciliation/01_verify_live_drift.sql',
      ],
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function handleAdminMutationOrQuery(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response | null> {
  const url = new URL(request.url);
  const pathname = url.pathname;

  if (pathname === '/api/admin/bootstrap-super-admin') {
    return handleAdminBootstrapRoute(request, env);
  }

  if (pathname === '/api/admin/verify') {
    return handleAdminVerifyRoute(request, env);
  }

  // Match only new Admin mutation/media/email/invoice routes; existing GET endpoints remain in workers/index.ts
  const isNewAdminRoute =
    pathname === '/api/admin/cms' ||
    pathname === '/api/admin/integrations' ||
    pathname === '/api/admin/ai-config' ||
    pathname === '/api/admin/categories' ||
    pathname.startsWith('/api/admin/categories/') ||
    pathname === '/api/admin/products' ||
    pathname.startsWith('/api/admin/products/') ||
    pathname === '/api/admin/promo-codes' ||
    pathname.startsWith('/api/admin/promo-codes/') ||
    pathname === '/api/admin/promo-pages' ||
    pathname.startsWith('/api/admin/promo-pages/') ||
    pathname === '/api/admin/orders/status' ||
    pathname === '/api/admin/tickets/status' ||
    pathname === '/api/admin/media/upload' ||
    pathname === '/api/admin/email-logs' ||
    pathname === '/api/admin/sms-logs' ||
    pathname === '/api/admin/notifications/test' ||
    pathname === '/api/admin/risk-flags' ||
    pathname === '/api/admin/customers/risk-flag' ||
    pathname === '/api/admin/payments/transactions' ||
    pathname === '/api/admin/payments/verify' ||
    pathname === '/api/admin/payments/refund' ||
    (pathname.startsWith('/api/admin/orders/') &&
      (pathname.endsWith('/invoice') || pathname.endsWith('/payment-proof')));

  if (!isNewAdminRoute) return null;

  const auth = await requireAuthenticatedAdmin(request, env);
  if (!auth.ok) return auth.res;

  const reqHost = resolveRequestMockHostname(request, env);
  const allowMockPreviewAiConfig =
    pathname === '/api/admin/ai-config' &&
    !hasSupabaseServiceRole(env) &&
    isMockFallbackAllowed(env, reqHost);

  if (!hasSupabaseServiceRole(env) && !allowMockPreviewAiConfig) {
    return Response.json(
      { error: 'Live Admin API routes require SUPABASE_SERVICE_ROLE_KEY configured on the server.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  // 1. Admin Media Upload (Magic bytes + dimensions + media_assets)
  if (pathname === '/api/admin/media/upload' && request.method === 'POST') {
    return handleAdminMediaUpload(request, auth.user, env);
  }

  // 2. Admin Email Delivery Logs
  if (pathname === '/api/admin/email-logs' && request.method === 'GET') {
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 30)));
    try {
      const rows = await supabaseRestSelect(
        'email_logs',
        `select=*&order=created_at.desc&limit=${limit}`,
        env
      );
      const logs = rows.map((r) => ({
        id: String(r.id || ''),
        orderNumber: typeof r.order_number === 'string' ? r.order_number : undefined,
        template: String(r.template || ''),
        recipient: String(r.recipient || ''),
        provider: String(r.provider || 'unconfigured'),
        status: String(r.status || 'not_configured'),
        providerMessageId:
          typeof r.provider_message_id === 'string' ? r.provider_message_id : undefined,
        attempts: Number(r.attempts || 1),
        lastError: typeof r.last_error === 'string' ? r.last_error : undefined,
        createdAt: String(r.created_at || ''),
      }));
      return Response.json({ ok: true, logs }, { status: 200, headers: NO_STORE_HEADERS });
    } catch {
      return Response.json(
        { ok: true, logs: [], migrationPending: true },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }
  }

  // 3. Admin Commercial PDF Invoice Download
  if (pathname.startsWith('/api/admin/orders/') && pathname.endsWith('/invoice') && request.method === 'GET') {
    const seg = pathname.slice('/api/admin/orders/'.length, -'/invoice'.length);
    const decodedSeg = safeDecodeURIComponent(seg);
    if (decodedSeg === null) {
      return Response.json(
        { error: 'Malformed URL parameter encoding.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const orderNumber = decodedSeg.trim().toUpperCase();
    if (!/^(DP|FC)-[0-9]{4}-[0-9]{4,8}$/.test(orderNumber)) {
      return Response.json(
        { error: 'Valid order number (e.g. DP-2026-10421) is required.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const row = await supabaseRestGetOne(
      'orders',
      `order_number=eq.${encodeURIComponent(orderNumber)}`,
      env
    );
    if (!row) {
      return Response.json({ error: 'Order not found.' }, { status: 404, headers: NO_STORE_HEADERS });
    }
    const order: Order = {
      id: String(row.id || ''),
      orderNumber: String(row.order_number || orderNumber),
      invoiceNumber:
        typeof row.invoice_number === 'string' && row.invoice_number
          ? row.invoice_number
          : `INV-${orderNumber}`,
      customerUid: typeof row.customer_uid === 'string' ? row.customer_uid : null,
      customerName: String(row.customer_name || ''),
      customerPhone: String(row.customer_phone || ''),
      customerEmail: typeof row.customer_email === 'string' ? row.customer_email : undefined,
      address: String(row.address || ''),
      city: String(row.city || ''),
      shippingZone:
        row.shipping_zone === 'outside_dhaka'
          ? 'outside_dhaka'
          : row.shipping_zone === 'sub_dhaka'
            ? 'sub_dhaka'
            : 'dhaka',
      items: Array.isArray(row.items) ? (row.items as Order['items']) : [],
      subtotalBDT: Number(row.subtotal_bdt || 0),
      discountBDT: Number(row.discount_bdt || 0),
      promoCode: typeof row.promo_code === 'string' ? row.promo_code : undefined,
      deliveryFeeBDT: Number(row.delivery_fee_bdt || 0),
      totalBDT: Number(row.total_bdt || 0),
      paymentMethod: String(row.payment_method || 'cod') as Order['paymentMethod'],
      paymentReference:
        typeof row.payment_reference === 'string' ? row.payment_reference : undefined,
      paymentVerificationStatus: String(
        row.payment_verification_status || 'pending_cod'
      ) as Order['paymentVerificationStatus'],
      paymentTxId: typeof row.payment_tx_id === 'string' ? row.payment_tx_id : undefined,
      status: String(row.status || 'pending') as Order['status'],
      notes: typeof row.notes === 'string' ? row.notes : undefined,
      createdAt: String(row.created_at || new Date().toISOString()),
    };
    const pdfBytes = buildOrderInvoicePdfBytes(order);
    return new Response(pdfBytes as unknown as BodyInit, {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="DP-Fashion-Invoice-${order.orderNumber}.pdf"`,
      },
    });
  }

  // 3b. Admin Authenticated Payment Proof Viewer/Downloader
  if (
    pathname.startsWith('/api/admin/orders/') &&
    pathname.endsWith('/payment-proof') &&
    request.method === 'GET'
  ) {
    const seg = pathname.slice('/api/admin/orders/'.length, -'/payment-proof'.length);
    const decodedSeg = safeDecodeURIComponent(seg);
    if (decodedSeg === null) {
      return Response.json(
        { error: 'Malformed URL parameter encoding.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const orderNumber = decodedSeg.trim().toUpperCase();
    if (!/^(DP|FC)-[0-9]{4}-[0-9]{4,8}$/.test(orderNumber)) {
      return Response.json(
        { error: 'Valid order number (e.g. DP-2026-10421) is required.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const row = await supabaseRestGetOne(
      'orders',
      `order_number=eq.${encodeURIComponent(orderNumber)}&select=order_number,payment_proof_path`,
      env
    );
    if (!row) {
      return Response.json({ error: 'Order not found.' }, { status: 404, headers: NO_STORE_HEADERS });
    }
    const proofPath =
      typeof row.payment_proof_path === 'string' ? row.payment_proof_path.trim() : '';
    if (!proofPath) {
      return Response.json(
        { error: 'No payment receipt proof was attached to this order.' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    const proofRes = await fetchPrivatePaymentProof({ objectPath: proofPath, env });
    if (!proofRes.ok) {
      return Response.json(
        { error: proofRes.error },
        { status: proofRes.status, headers: NO_STORE_HEADERS }
      );
    }
    return new Response(proofRes.bytes, {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        'Content-Type': proofRes.contentType,
        'Content-Disposition': `inline; filename="DP-Fashion-Proof-${orderNumber}"`,
      },
    });
  }

  // 4. Save CMS & Version History
  if (pathname === '/api/admin/cms' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      cms?: SiteCMSConfig;
      trackingPublic?: Partial<TrackingConfig>;
      versionMeta?: { label?: string; savedBy?: string };
    };
    if (!body.cms || typeof body.cms !== 'object') {
      return Response.json({ error: 'Valid CMS configuration is required.' }, { status: 400 });
    }
    const existingPublic = await supabaseRestGetOne('site_settings', 'key=eq.public', env);
    const prevVal = (existingPublic?.value as Record<string, unknown> | undefined) || {};
    const prevTracking = (prevVal.tracking as Record<string, unknown> | undefined) || {};
    const nextTracking = body.trackingPublic
      ? { ...prevTracking, ...body.trackingPublic }
      : prevTracking;
    const prevHistory = Array.isArray(prevVal.cmsVersions)
      ? (prevVal.cmsVersions as Array<Record<string, unknown>>)
      : [];

    const sanitizedCms: SiteCMSConfig = {
      ...body.cms,
      ...(body.cms.socialLinks && typeof body.cms.socialLinks === 'object'
        ? {
            socialLinks: {
              ...body.cms.socialLinks,
              ...sanitizeCmsSocialLinks(body.cms.socialLinks as unknown as Record<string, unknown>),
            },
          }
        : {}),
    };

    const entry = {
      id: makeId('ver'),
      label:
        (body.versionMeta?.label || `Published Snapshot (${new Date().toLocaleTimeString()})`).slice(0, 140),
      savedAt: new Date().toISOString(),
      savedBy: (body.versionMeta?.savedBy || auth.user.email || 'DP Fashion Admin').slice(0, 120),
      cms: sanitizedCms,
    };
    const nextHistory = [entry, ...prevHistory].slice(0, 15);

    const upsertRes = await supabaseRestUpsert({
      table: 'site_settings',
      row: {
        key: 'public',
        value: {
          ...prevVal,
          cms: sanitizedCms,
          tracking: nextTracking,
          cmsVersions: nextHistory,
        },
        updated_at: new Date().toISOString(),
      },
      env,
    });
    if (!upsertRes.ok) {
      return Response.json({ error: upsertRes.error || 'Failed to save CMS.' }, { status: 500 });
    }

    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      role: auth.role,
      action: 'save_cms',
    });
    return Response.json({ ok: true, versions: nextHistory }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 5. Save Integrations & Public Analytics/Agent Flags
  if (pathname === '/api/admin/integrations' && request.method === 'POST') {
    if (auth.role !== 'super_admin') {
      return Response.json(
        { error: 'Super Admin access is required to modify payment, tracking, SEO, or AI agent integrations.' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    const body = (await request.json().catch(() => ({}))) as {
      tracking?: TrackingConfig;
      agentConfig?: AgentPlatformConfig;
      cms?: SiteCMSConfig;
    };
    if (!body.tracking || !body.agentConfig || !body.cms) {
      return Response.json({ error: 'Missing tracking, agentConfig, or cms payload.' }, { status: 400 });
    }

    const [existingPublic, existingIntegrations] = await Promise.all([
      supabaseRestGetOne('site_settings', 'key=eq.public', env),
      supabaseRestGetOne('site_settings', 'key=eq.admin_integrations', env),
    ]);
    const prevVal = (existingPublic?.value as Record<string, unknown> | undefined) || {};
    const prevIntVal = (existingIntegrations?.value as Record<string, unknown> | undefined) || {};

    const publicTracking: Partial<TrackingConfig> = {
      metaBusinessId: body.tracking.metaBusinessId,
      metaPixelId: body.tracking.metaPixelId,
      metaCapiEnabled: body.tracking.metaCapiEnabled,
      gtmContainerId: body.tracking.gtmContainerId,
      stapeServerUrl: body.tracking.stapeServerUrl,
      tiktokPixelId: body.tracking.tiktokPixelId,
      tiktokAdsEnabled: body.tracking.tiktokAdsEnabled,
      ga4MeasurementId: body.tracking.ga4MeasurementId,
      googleSiteVerification: body.tracking.googleSiteVerification || '',
    };

    const [intRes, pubRes] = await Promise.all([
      supabaseRestUpsert({
        table: 'site_settings',
        row: {
          key: 'admin_integrations',
          value: {
            ...prevIntVal,
            tracking: body.tracking,
            agentConfig: body.agentConfig,
          },
          updated_at: new Date().toISOString(),
        },
        env,
      }),
      supabaseRestUpsert({
        table: 'site_settings',
        row: {
          key: 'public',
          value: {
            ...prevVal,
            cms: body.cms,
            tracking: publicTracking,
            agentBEnabled: body.agentConfig.agentB.enabled,
          },
          updated_at: new Date().toISOString(),
        },
        env,
      }),
    ]);

    if (!intRes.ok || !pubRes.ok) {
      return Response.json(
        { error: intRes.error || pubRes.error || 'Failed to save integrations.' },
        { status: 500 }
      );
    }

    invalidateAiConfigCache();
    resetAiCircuitBreakers();
    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      role: auth.role,
      action: 'save_integrations',
    });
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 5b. Dual-Pipeline Pluggable AI Provider Configuration (Super Admin Only, SSRF-Safe, Masked Keys)
  if (pathname === '/api/admin/ai-config' && request.method === 'GET') {
    if (auth.role !== 'super_admin') {
      return Response.json(
        { error: 'Super Admin access is required to view AI provider settings.' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    const targetParam = new URL(request.url).searchParams.get('target');
    const target = sanitizePipelineTarget(targetParam);
    const dual = await loadStoredDualAiConfigs(env);
    const customerService = buildPublicAiSummary(dual.customerService, env, 'customer_service');
    const storeManager = buildPublicAiSummary(dual.storeManager, env, 'store_manager');
    return Response.json(
      {
        ok: true,
        target,
        config: target === 'store_manager' ? storeManager : customerService,
        customerService,
        storeManager,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (pathname === '/api/admin/ai-config' && request.method === 'POST') {
    if (auth.role !== 'super_admin') {
      return Response.json(
        { error: 'Super Admin access is required to update AI provider settings.' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    const body = (await request.json().catch(() => ({}))) as {
      target?: AiPipelineTarget;
      action?: 'save' | 'save_slot' | 'save_fastest_preset' | 'test_connection' | 'test_slot' | 'test_chain';
      slotIndex?: number;
      enabled?: boolean;
      provider?: string;
      model?: string;
      baseUrl?: string;
      authHeaderMode?: string;
      customHeaderName?: string;
      apiKey?: string;
      clearApiKey?: boolean;
      carryOverFromSlot?: number;
      slots?: Array<{
        enabled?: boolean;
        provider?: string;
        model?: string;
        baseUrl?: string;
        authHeaderMode?: string;
        customHeaderName?: string;
        apiKey?: string;
        clearApiKey?: boolean;
        carryOverFromSlot?: number;
      }>;
      testConfig?: {
        slotIndex?: number;
        provider?: string;
        model?: string;
        baseUrl?: string;
        authHeaderMode?: string;
        customHeaderName?: string;
        apiKey?: string;
        clearApiKey?: boolean;
        carryOverFromSlot?: number;
      };
    };

    const target: AiPipelineTarget = sanitizePipelineTarget(body.target);
    const dual = await loadStoredDualAiConfigs(env);
    const storedForTarget = target === 'store_manager' ? dual.storeManager : dual.customerService;
    const currentSlots = normalizeAiConfigSlots(storedForTarget, env, target);

    const resolveCarriedSlotApiKey = (params: {
      provider: string;
      incomingKey: string;
      clearApiKey?: boolean;
      prevSlot?: AiSlotConfig;
      carryOverFromSlot?: number;
    }): string => {
      if (params.provider === 'workers_ai') return '';
      if (params.clearApiKey === true) return '';
      if (params.incomingKey) return params.incomingKey;
      if (
        params.prevSlot &&
        params.prevSlot.provider === params.provider &&
        typeof params.prevSlot.apiKey === 'string' &&
        params.prevSlot.apiKey.trim()
      ) {
        return params.prevSlot.apiKey.trim();
      }
      if (
        typeof params.carryOverFromSlot === 'number' &&
        params.carryOverFromSlot >= 0 &&
        params.carryOverFromSlot <= 2
      ) {
        const donor = currentSlots[Math.floor(params.carryOverFromSlot)];
        if (
          donor &&
          donor.provider === params.provider &&
          typeof donor.apiKey === 'string' &&
          donor.apiKey.trim()
        ) {
          return donor.apiKey.trim();
        }
      }
      const sameProviderSlot = currentSlots.find(
        (s) =>
          s.provider === params.provider &&
          typeof s.apiKey === 'string' &&
          s.apiKey.trim().length > 0
      );
      return sameProviderSlot ? sameProviderSlot.apiKey.trim() : '';
    };

    const persistAiConfig = async (nextAiConfig: StoredAiProviderConfig, actionName: string) => {
      if (!hasSupabaseServiceRole(env) && isMockFallbackAllowed(env, reqHost)) {
        setMockPreviewDualAiConfig(target, nextAiConfig);
        resetAiCircuitBreakers(target);
        const nextCs = target === 'customer_service' ? nextAiConfig : dual.customerService;
        const nextSm = target === 'store_manager' ? nextAiConfig : dual.storeManager;
        const csSummary = buildPublicAiSummary(nextCs, env, 'customer_service');
        const smSummary = buildPublicAiSummary(nextSm, env, 'store_manager');
        return Response.json(
          {
            ok: true,
            mock: true,
            target,
            config: target === 'store_manager' ? smSummary : csSummary,
            customerService: csSummary,
            storeManager: smSummary,
          },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }
      const existingIntRow = await supabaseRestGetOne('site_settings', 'key=eq.admin_integrations', env);
      const prevIntVal = (existingIntRow?.value as Record<string, unknown> | undefined) || {};
      const nextIntVal: Record<string, unknown> = {
        ...prevIntVal,
        ...(target === 'store_manager'
          ? { aiConfigStoreManager: nextAiConfig }
          : { aiConfigCustomerService: nextAiConfig, aiConfig: nextAiConfig }),
      };
      const saveRes = await supabaseRestUpsert({
        table: 'site_settings',
        row: {
          key: 'admin_integrations',
          value: nextIntVal,
          updated_at: nextAiConfig.updatedAt,
        },
        env,
      });
      if (!saveRes.ok) {
        return Response.json(
          { error: saveRes.error || 'Failed to save AI provider configuration.' },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }
      invalidateAiConfigCache();
      resetAiCircuitBreakers(target);
      const nextCs = target === 'customer_service' ? nextAiConfig : dual.customerService;
      const nextSm = target === 'store_manager' ? nextAiConfig : dual.storeManager;
      const csSummary = buildPublicAiSummary(nextCs, env, 'customer_service');
      const smSummary = buildPublicAiSummary(nextSm, env, 'store_manager');
      logWorkerEvent('info', 'admin_mutation_audit', {
        uid: auth.user.uid,
        role: auth.role,
        action: `${actionName}_${target}`,
        provider: nextAiConfig.provider,
      });
      return Response.json(
        {
          ok: true,
          target,
          config: target === 'store_manager' ? smSummary : csSummary,
          customerService: csSummary,
          storeManager: smSummary,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    };

    const rejectDisallowedProvider = (provider: string) => {
      const sanitized = sanitizeProviderType(provider);
      if (!isProviderAllowedForTarget(sanitized, target)) {
        return Response.json(
          {
            ok: false,
            error:
              'Cloudflare Workers AI is strictly excluded from Store Manager (/api/agent-a). Choose Gemini, OpenAI-Compatible, or Custom HTTPS.',
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      return null;
    };

    if (body.action === 'test_chain') {
      const chainRes = await executeWithAiFailover({
        prompt: 'Reply with exactly: OK',
        config: storedForTarget,
        env,
        target,
        budgetMs: getBudgetMsForTarget(target),
        bypassCircuitBreaker: true,
        geminiTimeoutMs: 9000,
        externalTimeoutMs: 12000,
        maxOutputTokens: 80,
      });
      return Response.json(
        {
          ok: chainRes.ok,
          target,
          provider: chainRes.provider,
          model: chainRes.model,
          slotIndex: chainRes.slotIndex,
          slotLabel: chainRes.slotLabel,
          failoverUsed: chainRes.failoverUsed,
          latencyMs: chainRes.latencyMs,
          replyPreview: (chainRes.text || '').slice(0, 80),
          attempts: chainRes.attempts,
          error: chainRes.error,
        },
        { status: chainRes.ok ? 200 : 400, headers: NO_STORE_HEADERS }
      );
    }

    if (body.action === 'test_connection' || body.action === 'test_slot') {
      const tc = body.testConfig || body;
      const slotIdx =
        typeof tc.slotIndex === 'number' && tc.slotIndex >= 0 && tc.slotIndex <= 2
          ? Math.floor(tc.slotIndex)
          : 0;
      const prevSlot = currentSlots[slotIdx];
      const rawProvider = String(tc.provider ?? prevSlot?.provider ?? 'gemini');
      const blocked = rejectDisallowedProvider(rawProvider);
      if (blocked) return blocked;

      const provider = sanitizeProviderType(rawProvider);
      const rawBase =
        typeof tc.baseUrl === 'string' && tc.baseUrl.trim()
          ? tc.baseUrl.trim()
          : prevSlot?.baseUrl || '';
      const incomingTestKey = typeof tc.apiKey === 'string' ? tc.apiKey.trim() : '';
      const resolvedTestKey = resolveCarriedSlotApiKey({
        provider,
        incomingKey: incomingTestKey,
        clearApiKey: tc.clearApiKey,
        prevSlot,
        carryOverFromSlot: tc.carryOverFromSlot,
      });
      const candidate: AiSlotConfig = {
        enabled: true,
        provider,
        model:
          typeof tc.model === 'string' && tc.model.trim()
            ? tc.model.trim()
            : prevSlot?.model || '',
        baseUrl:
          provider === 'openai_compatible' && rawBase
            ? normalizeOpenAiEndpoint(rawBase)
            : rawBase,
        authHeaderMode: sanitizeAuthHeaderMode(tc.authHeaderMode ?? prevSlot?.authHeaderMode),
        customHeaderName: sanitizeCustomHeaderName(tc.customHeaderName ?? prevSlot?.customHeaderName),
        apiKey: resolvedTestKey,
      };

      if (provider !== 'gemini' && provider !== 'workers_ai') {
        const check = validateAiEndpointUrl(candidate.baseUrl);
        if (!check.ok) {
          return Response.json({ ok: false, error: check.error }, { status: 400, headers: NO_STORE_HEADERS });
        }
      }

      const testResult = await testAiProviderConnection(candidate, env);
      return Response.json(
        { ...testResult, target, slotIndex: slotIdx },
        {
          status: testResult.ok ? 200 : 400,
          headers: NO_STORE_HEADERS,
        }
      );
    }

    if (body.action === 'save_fastest_preset') {
      const preset =
        target === 'store_manager'
          ? buildStoreManagerPresetConfig(currentSlots, env)
          : buildFastestPresetConfig(currentSlots, env);
      return persistAiConfig(preset, 'save_ai_fastest_preset');
    }

    // Per-slot update without wiping the other 2 slots
    if (body.action === 'save_slot' || (typeof body.slotIndex === 'number' && !Array.isArray(body.slots))) {
      const slotIdx =
        typeof body.slotIndex === 'number' && body.slotIndex >= 0 && body.slotIndex <= 2
          ? Math.floor(body.slotIndex)
          : 0;
      const prev = currentSlots[slotIdx];
      const rawProvider = String(body.provider ?? prev.provider);
      const blocked = rejectDisallowedProvider(rawProvider);
      if (blocked) return blocked;

      const provider = sanitizeProviderType(rawProvider);
      const rawBaseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : prev.baseUrl;
      const normalizedBaseUrl =
        provider === 'openai_compatible' && rawBaseUrl
          ? normalizeOpenAiEndpoint(rawBaseUrl)
          : rawBaseUrl;
      if (provider !== 'gemini' && provider !== 'workers_ai' && (body.enabled !== false || slotIdx === 0)) {
        const check = validateAiEndpointUrl(normalizedBaseUrl);
        if (!check.ok) {
          return Response.json({ error: check.error }, { status: 400, headers: NO_STORE_HEADERS });
        }
      }
      const incomingKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      const nextKey = resolveCarriedSlotApiKey({
        provider,
        incomingKey,
        clearApiKey: body.clearApiKey,
        prevSlot: prev,
        carryOverFromSlot: body.carryOverFromSlot,
      });

      const updatedSlot: AiSlotConfig = {
        enabled: slotIdx === 0 ? true : typeof body.enabled === 'boolean' ? body.enabled : prev.enabled,
        provider,
        model: typeof body.model === 'string' ? body.model.trim().slice(0, 120) : prev.model,
        baseUrl: normalizedBaseUrl.slice(0, 400),
        authHeaderMode: sanitizeAuthHeaderMode(body.authHeaderMode ?? prev.authHeaderMode),
        customHeaderName: sanitizeCustomHeaderName(body.customHeaderName ?? prev.customHeaderName),
        apiKey: nextKey,
      };
      const nextSlots: [AiSlotConfig, AiSlotConfig, AiSlotConfig] = [
        slotIdx === 0 ? updatedSlot : currentSlots[0],
        slotIdx === 1 ? updatedSlot : currentSlots[1],
        slotIdx === 2 ? updatedSlot : currentSlots[2],
      ];
      const nextAiConfig: StoredAiProviderConfig = {
        provider: nextSlots[0].provider,
        model: nextSlots[0].model,
        baseUrl: nextSlots[0].baseUrl,
        authHeaderMode: nextSlots[0].authHeaderMode,
        customHeaderName: nextSlots[0].customHeaderName,
        apiKey: nextSlots[0].apiKey,
        failovers: [nextSlots[1], nextSlots[2]],
        updatedAt: new Date().toISOString(),
      };
      return persistAiConfig(nextAiConfig, `save_ai_slot_${slotIdx}`);
    }

    // Batch 3-slot save
    if (Array.isArray(body.slots) && body.slots.length > 0) {
      const nextSlots: [AiSlotConfig, AiSlotConfig, AiSlotConfig] = [
        currentSlots[0],
        currentSlots[1],
        currentSlots[2],
      ];
      for (let i = 0; i < Math.min(3, body.slots.length); i++) {
        const inc = body.slots[i];
        if (!inc || typeof inc !== 'object') continue;
        const prev = currentSlots[i];
        const rawProvider = String(inc.provider ?? prev.provider);
        const blocked = rejectDisallowedProvider(rawProvider);
        if (blocked) return blocked;

        const provider = sanitizeProviderType(rawProvider);
        const rawBaseUrl = typeof inc.baseUrl === 'string' ? inc.baseUrl.trim() : prev.baseUrl;
        const normalizedBaseUrl =
          provider === 'openai_compatible' && rawBaseUrl
            ? normalizeOpenAiEndpoint(rawBaseUrl)
            : rawBaseUrl;
        const enabled = i === 0 ? true : typeof inc.enabled === 'boolean' ? inc.enabled : prev.enabled;
        if (enabled && provider !== 'gemini' && provider !== 'workers_ai') {
          const check = validateAiEndpointUrl(normalizedBaseUrl);
          if (!check.ok) {
            return Response.json(
              { error: `Slot ${i}: ${check.error}` },
              { status: 400, headers: NO_STORE_HEADERS }
            );
          }
        }
        const incomingKey = typeof inc.apiKey === 'string' ? inc.apiKey.trim() : '';
        const carriedKey = resolveCarriedSlotApiKey({
          provider,
          incomingKey,
          clearApiKey: inc.clearApiKey,
          prevSlot: prev,
          carryOverFromSlot: inc.carryOverFromSlot,
        });
        nextSlots[i] = {
          enabled,
          provider,
          model: typeof inc.model === 'string' ? inc.model.trim().slice(0, 120) : prev.model,
          baseUrl: normalizedBaseUrl.slice(0, 400),
          authHeaderMode: sanitizeAuthHeaderMode(inc.authHeaderMode ?? prev.authHeaderMode),
          customHeaderName: sanitizeCustomHeaderName(inc.customHeaderName ?? prev.customHeaderName),
          apiKey: carriedKey,
        };
      }
      const nextAiConfig: StoredAiProviderConfig = {
        provider: nextSlots[0].provider,
        model: nextSlots[0].model,
        baseUrl: nextSlots[0].baseUrl,
        authHeaderMode: nextSlots[0].authHeaderMode,
        customHeaderName: nextSlots[0].customHeaderName,
        apiKey: nextSlots[0].apiKey,
        failovers: [nextSlots[1], nextSlots[2]],
        updatedAt: new Date().toISOString(),
      };
      return persistAiConfig(nextAiConfig, 'save_ai_config_chain');
    }

    // Legacy flat Slot 0 save (preserves existing failovers!)
    const rawProvider = String(body.provider ?? 'gemini');
    const blocked = rejectDisallowedProvider(rawProvider);
    if (blocked) return blocked;

    const provider = sanitizeProviderType(rawProvider);
    const rawBaseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : '';
    const normalizedBaseUrl =
      provider === 'openai_compatible' && rawBaseUrl
        ? normalizeOpenAiEndpoint(rawBaseUrl)
        : rawBaseUrl;

    if (provider !== 'gemini' && provider !== 'workers_ai') {
      const check = validateAiEndpointUrl(normalizedBaseUrl);
      if (!check.ok) {
        return Response.json({ error: check.error }, { status: 400, headers: NO_STORE_HEADERS });
      }
    }

    const incomingKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const nextApiKey = body.clearApiKey
      ? ''
      : incomingKey
        ? incomingKey
        : storedForTarget?.apiKey || '';

    const nextAiConfig: StoredAiProviderConfig = {
      provider,
      model: typeof body.model === 'string' ? body.model.trim().slice(0, 120) : '',
      baseUrl: normalizedBaseUrl.slice(0, 400),
      authHeaderMode: sanitizeAuthHeaderMode(body.authHeaderMode),
      customHeaderName: sanitizeCustomHeaderName(body.customHeaderName),
      apiKey: nextApiKey,
      ...(storedForTarget?.failovers ? { failovers: storedForTarget.failovers } : {}),
      updatedAt: new Date().toISOString(),
    };
    return persistAiConfig(nextAiConfig, 'save_ai_config');
  }

  // 5c. Server-Authoritative Customer Risk Flags (none / green / yellow / red)
  //     Supports both /api/admin/risk-flags and legacy /api/admin/customers/risk-flag
  const isRiskFlagRoute =
    pathname === '/api/admin/risk-flags' || pathname === '/api/admin/customers/risk-flag';
  if (isRiskFlagRoute && request.method === 'GET') {
    try {
      const rows = await supabaseRestSelect(
        'customer_risk_flags',
        'select=*&order=updated_at.desc&limit=500',
        env
      );
      return Response.json(
        {
          ok: true,
          flags: rows.map((r) => ({
            customerKey: String(r.customer_key || ''),
            flag: (r.flag === 'red' || r.flag === 'yellow' || r.flag === 'green' || r.flag === 'none'
              ? r.flag
              : 'none') as 'none' | 'green' | 'yellow' | 'red',
            note: String(r.note || ''),
            returnCount: Number(r.return_count ?? 0),
            lastReturnAt: typeof r.last_return_at === 'string' ? r.last_return_at : null,
            accountId: typeof r.account_id === 'string' ? r.account_id : null,
            updatedBy: typeof r.updated_by === 'string' ? r.updated_by : null,
            updatedAt: String(r.updated_at || ''),
          })),
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    } catch {
      return Response.json(
        { ok: true, flags: [], migrationPending: true },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }
  }

  if (isRiskFlagRoute && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      customerKey?: string;
      flag?: string;
      note?: string;
    };
    const customerKey = String(body.customerKey || '').trim().toLowerCase().slice(0, 160);
    const flag =
      body.flag === 'none' || body.flag === 'red' || body.flag === 'yellow' || body.flag === 'green'
        ? body.flag
        : null;
    if (!customerKey || !flag) {
      return Response.json(
        { error: 'Valid customerKey and flag (none, green, yellow, or red) are required.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const now = new Date().toISOString();
    // Preserve return_count, last_return_at, and account_id on manual override
    const existingFlagRow = await supabaseRestGetOne(
      'customer_risk_flags',
      `customer_key=eq.${encodeURIComponent(customerKey)}`,
      env
    ).catch(() => null);
    const rowPayload: Record<string, unknown> = {
      customer_key: customerKey,
      flag,
      note: String(body.note || '').trim().slice(0, 400),
      updated_by: (auth.user.email || auth.user.uid).slice(0, 160),
      updated_at: now,
    };
    if (existingFlagRow) {
      if (existingFlagRow.return_count !== undefined) rowPayload.return_count = existingFlagRow.return_count;
      if (existingFlagRow.last_return_at !== undefined) rowPayload.last_return_at = existingFlagRow.last_return_at;
      if (existingFlagRow.account_id !== undefined) rowPayload.account_id = existingFlagRow.account_id;
    }
    const res = await supabaseRestUpsert({
      table: 'customer_risk_flags',
      row: rowPayload,
      onConflict: 'customer_key',
      env,
    });
    if (!res.ok) {
      return Response.json(
        { error: res.error || 'Failed to update customer risk flag.' },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    return Response.json(
      {
        ok: true,
        customerKey,
        flag,
        returnCount: Number(existingFlagRow?.return_count ?? 0),
        lastReturnAt: typeof existingFlagRow?.last_return_at === 'string' ? existingFlagRow.last_return_at : null,
        accountId: typeof existingFlagRow?.account_id === 'string' ? existingFlagRow.account_id : null,
        updatedAt: now,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  // 5d. Super Admin Payment Ledger, Gateway Verification & Refunds
  if (
    pathname === '/api/admin/payments/transactions' ||
    pathname === '/api/admin/payments/verify' ||
    pathname === '/api/admin/payments/refund'
  ) {
    if (auth.role !== 'super_admin') {
      return Response.json(
        { error: 'Forbidden: Super Admin privileges required for payment gateway operations.' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    if (pathname === '/api/admin/payments/transactions' && request.method === 'GET') {
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 50)));
      const gatewayFilter = (url.searchParams.get('gateway') || '').trim().toLowerCase();
      const statusFilter = (url.searchParams.get('status') || '').trim().toLowerCase();
      let query = `select=*&order=created_at.desc&limit=${limit}`;
      if (gatewayFilter) query += `&gateway=eq.${encodeURIComponent(gatewayFilter)}`;
      if (statusFilter) query += `&status=eq.${encodeURIComponent(statusFilter)}`;

      const rows = await supabaseRestSelect('payment_transactions', query, env).catch(() => []);
      return Response.json(
        {
          ok: true,
          transactions: rows.map((r) => ({
            id: String(r.id || ''),
            tranId: String(r.tran_id || ''),
            orderId: String(r.order_id || ''),
            orderNumber: String(r.order_number || ''),
            gateway: String(r.gateway || ''),
            amountBDT: Number(r.amount_bdt || 0),
            currency: String(r.currency || 'BDT'),
            status: String(r.status || ''),
            sessionKey: typeof r.session_key === 'string' ? r.session_key : undefined,
            valId: typeof r.val_id === 'string' ? r.val_id : undefined,
            bankTranId: typeof r.bank_tran_id === 'string' ? r.bank_tran_id : undefined,
            validatedAt: typeof r.validated_at === 'string' ? r.validated_at : undefined,
            createdAt: String(r.created_at || ''),
            updatedAt: String(r.updated_at || ''),
          })),
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    if (pathname === '/api/admin/payments/verify' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        tranId?: string;
        orderNumber?: string;
        txRef?: string;
        note?: string;
      };
      const tranId = String(body.tranId || '').trim();
      const orderNumber = String(body.orderNumber || '').trim();
      if (!tranId && !orderNumber) {
        return Response.json(
          { error: 'Either tranId or orderNumber is required.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const txRow = tranId
        ? await supabaseRestGetOne('payment_transactions', `tran_id=eq.${encodeURIComponent(tranId)}&select=*`, env)
        : await supabaseRestGetOne(
            'payment_transactions',
            `order_number=eq.${encodeURIComponent(orderNumber)}&order=created_at.desc&select=*`,
            env
          );

      const resolvedOrderNumber = orderNumber || (txRow ? String(txRow.order_number || '') : '');
      const orderRow = resolvedOrderNumber
        ? await supabaseRestGetOne('orders', `order_number=eq.${encodeURIComponent(resolvedOrderNumber)}&select=*`, env)
        : null;

      if (!txRow && !orderRow) {
        return Response.json(
          { error: 'No matching payment transaction or order found.' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      const nowIso = new Date().toISOString();
      if (txRow) {
        await supabaseRestUpdate({
          table: 'payment_transactions',
          filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
          patch: {
            status: 'validated',
            bank_tran_id: body.txRef?.trim() || (typeof txRow.bank_tran_id === 'string' ? txRow.bank_tran_id : null),
            validated_at: nowIso,
            updated_at: nowIso,
          },
          env,
        });
      }

      if (orderRow) {
        await supabaseRestUpdate({
          table: 'orders',
          filterQuery: `id=eq.${encodeURIComponent(String(orderRow.id || ''))}`,
          patch: {
            payment_verification_status: 'verified',
            ...(body.txRef?.trim() ? { payment_reference: body.txRef.trim().slice(0, 120) } : {}),
            paid_at: orderRow.paid_at || nowIso,
            updated_at: nowIso,
          },
          env,
        });
      }

      logWorkerEvent('info', 'admin_payment_verified', {
        uid: auth.user.uid,
        tranId: txRow ? String(txRow.tran_id || '') : tranId,
        orderNumber: resolvedOrderNumber,
      });

      return Response.json(
        {
          ok: true,
          verified: true,
          orderNumber: resolvedOrderNumber,
          tranId: txRow ? String(txRow.tran_id || '') : tranId || undefined,
          verifiedAt: nowIso,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    if (pathname === '/api/admin/payments/refund' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        tranId?: string;
        orderNumber?: string;
        amountBDT?: number;
        reason?: string;
      };
      const tranId = String(body.tranId || '').trim();
      const orderNumber = String(body.orderNumber || '').trim();
      if (!tranId && !orderNumber) {
        return Response.json(
          { error: 'Either tranId or orderNumber is required for a refund.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const txRow = tranId
        ? await supabaseRestGetOne('payment_transactions', `tran_id=eq.${encodeURIComponent(tranId)}&select=*`, env)
        : await supabaseRestGetOne(
            'payment_transactions',
            `order_number=eq.${encodeURIComponent(orderNumber)}&order=created_at.desc&select=*`,
            env
          );

      const resolvedOrderNumber = orderNumber || (txRow ? String(txRow.order_number || '') : '');
      const orderRow = resolvedOrderNumber
        ? await supabaseRestGetOne('orders', `order_number=eq.${encodeURIComponent(resolvedOrderNumber)}&select=*`, env)
        : null;

      if (!txRow && !orderRow) {
        return Response.json(
          { error: 'No matching payment transaction or order found to refund.' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      const amountBDT = Number(body.amountBDT ?? txRow?.amount_bdt ?? orderRow?.total_bdt ?? 0);
      if (!Number.isFinite(amountBDT) || amountBDT <= 0) {
        return Response.json(
          { error: 'Refund amount must be greater than zero.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      let gatewayRefundId: string | undefined;
      const gateway = String(txRow?.gateway || orderRow?.payment_gateway || '').toLowerCase();
      if (gateway === 'bkash' && txRow?.session_key && txRow?.bank_tran_id) {
        const bkashRes = await refundBkashPayment({
          paymentId: String(txRow.session_key),
          trxId: String(txRow.bank_tran_id),
          amountBDT,
          reason: body.reason?.trim() || 'Admin Refund',
          env,
        });
        if (!bkashRes.ok) {
          return Response.json(
            { error: bkashRes.error },
            { status: bkashRes.status, headers: NO_STORE_HEADERS }
          );
        }
        gatewayRefundId = bkashRes.refundTrxId;
      }

      const nowIso = new Date().toISOString();
      if (txRow) {
        await supabaseRestUpdate({
          table: 'payment_transactions',
          filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
          patch: { status: 'refunded', updated_at: nowIso },
          env,
        });
      }

      if (orderRow) {
        await supabaseRestUpdate({
          table: 'orders',
          filterQuery: `id=eq.${encodeURIComponent(String(orderRow.id || ''))}`,
          patch: {
            payment_verification_status: 'refunded',
            updated_at: nowIso,
          },
          env,
        });
      }

      logWorkerEvent('info', 'admin_payment_refunded', {
        uid: auth.user.uid,
        tranId: txRow ? String(txRow.tran_id || '') : tranId,
        orderNumber: resolvedOrderNumber,
        amountBDT,
        gatewayRefundId: gatewayRefundId || null,
      });

      return Response.json(
        {
          ok: true,
          refunded: true,
          orderNumber: resolvedOrderNumber,
          amountBDT,
          ...(gatewayRefundId ? { gatewayRefundId } : {}),
          refundedAt: nowIso,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }
  }

  // 5d. SMS Delivery Logs & Multi-Channel Alert Test
  if (pathname === '/api/admin/sms-logs' && request.method === 'GET') {
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 30)));
    try {
      const rows = await supabaseRestSelect(
        'sms_logs',
        `select=*&order=created_at.desc&limit=${limit}`,
        env
      );
      return Response.json(
        { ok: true, logs: rows },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    } catch {
      return Response.json(
        { ok: true, logs: [], migrationPending: true },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }
  }

  if (pathname === '/api/admin/notifications/test' && request.method === 'POST') {
    if (auth.role !== 'super_admin') {
      return Response.json(
        { error: 'Super Admin access is required to test notification channels.' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    const body = (await request.json().catch(() => ({}))) as {
      channel?: 'sms' | 'telegram' | 'whatsapp' | 'all';
      recipient?: string;
      message?: string;
    };
    const text =
      (body.message || '').trim().slice(0, 240) ||
      `DP Fashion alert test at ${new Date().toISOString()}`;
    const extEnv = env as ExtendedNotificationEnv;
    const channel = body.channel || 'all';
    const results = await Promise.all([
      channel === 'sms' || channel === 'all'
        ? dispatchSmsAlert({
            recipient: body.recipient || '',
            message: text,
            template: 'admin_test',
            env: extEnv,
          })
        : Promise.resolve(null),
      channel === 'telegram' || channel === 'all'
        ? dispatchTelegramAlert({ text, env: extEnv, overrideChatId: body.recipient || undefined })
        : Promise.resolve(null),
      channel === 'whatsapp' || channel === 'all'
        ? dispatchWhatsAppAlert({ text, env: extEnv, overrideRecipient: body.recipient || undefined })
        : Promise.resolve(null),
    ]);
    return Response.json(
      { ok: true, results: results.filter(Boolean) },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  // 6. Categories Upsert & Delete
  if (pathname === '/api/admin/categories' && request.method === 'POST') {
    const cat = (await request.json().catch(() => ({}))) as Partial<Category>;
    if (!cat.nameEn?.trim() && !cat.nameBn?.trim()) {
      return Response.json({ error: 'Category name is required.' }, { status: 400 });
    }
    const id = cat.id || makeId('cat', cat.nameEn || cat.nameBn);
    const slug = buildSlug(cat.slug || cat.nameEn, id);
    const parentId = cat.parentId || null;
    const level = typeof cat.level === 'number' ? cat.level : parentId ? 1 : 0;

    const row = {
      id,
      slug,
      parent_id: parentId,
      level,
      name_bn: (cat.nameBn || cat.nameEn || '').trim().slice(0, 140),
      name_en: (cat.nameEn || cat.nameBn || '').trim().slice(0, 140),
      description_bn: (cat.descriptionBn || '').trim().slice(0, 600),
      description_en: (cat.descriptionEn || '').trim().slice(0, 600),
      image_url: cat.imageUrl || '/src/assets/images/dp_festive_three_piece_1796980745547.jpg',
      sort_order: Number(cat.sortOrder) || 10,
      is_active: cat.isActive !== false,
      is_core: Boolean(cat.isCore),
      updated_at: new Date().toISOString(),
    };

    const res = await supabaseRestUpsert({ table: 'categories', row, env });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to save category.' }, { status: 400 });
    }

    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      action: 'save_category',
      categoryId: id,
    });

    return Response.json(
      {
        ok: true,
        category: {
          id,
          slug,
          parentId,
          level,
          nameBn: row.name_bn,
          nameEn: row.name_en,
          descriptionBn: row.description_bn,
          descriptionEn: row.description_en,
          imageUrl: row.image_url,
          sortOrder: row.sort_order,
          isActive: row.is_active,
          isCore: row.is_core,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (pathname.startsWith('/api/admin/categories/') && request.method === 'DELETE') {
    const decodedCategoryId = safeDecodeURIComponent(pathname.slice('/api/admin/categories/'.length));
    if (decodedCategoryId === null || !decodedCategoryId.trim()) {
      return Response.json({ error: 'Valid category ID is required.' }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const categoryId = decodedCategoryId.trim();
    const existing = await supabaseRestGetOne('categories', `id=eq.${encodeURIComponent(categoryId)}`, env);
    if (!existing) {
      return Response.json({ error: 'Category not found.' }, { status: 404 });
    }
    if (existing.is_core) {
      return Response.json(
        { error: 'Core DP Fashion categories cannot be deleted.' },
        { status: 400 }
      );
    }
    const cascade = url.searchParams.get('cascade') === 'true';
    const children = await supabaseRestSelect(
      'categories',
      `select=id,parent_id,is_core&limit=500`,
      env
    );
    const directChildren = children.filter((c) => c.parent_id === categoryId);

    if (directChildren.length > 0 && !cascade) {
      return Response.json(
        { error: 'Please reassign or delete child subcategories first, or confirm seasonal cascade delete.' },
        { status: 409 }
      );
    }

    if (cascade) {
      // Collect descendant category IDs deepest-first for FK-safe cleanup
      const toDeleteByDepth: string[][] = [[categoryId]];
      let frontier = [categoryId];
      const visited = new Set<string>([categoryId]);
      while (frontier.length > 0) {
        const nextLevel: string[] = [];
        for (const row of children) {
          const rid = String(row.id || '');
          const pid = String(row.parent_id || '');
          if (pid && frontier.includes(pid) && !visited.has(rid)) {
            if (row.is_core) {
              return Response.json(
                { error: 'Cannot cascade-delete a branch containing a protected core category.' },
                { status: 400, headers: NO_STORE_HEADERS }
              );
            }
            visited.add(rid);
            nextLevel.push(rid);
          }
        }
        if (nextLevel.length > 0) toDeleteByDepth.push(nextLevel);
        frontier = nextLevel;
      }

      const allCatIds = Array.from(visited);
      const promoPages = await supabaseRestSelect(
        'promo_pages',
        'select=id,product_id&limit=500',
        env
      ).catch(() => []);
      const protectedProductIds = new Set(
        promoPages.map((p) => String(p.product_id || '')).filter(Boolean)
      );

      let removedProducts = 0;
      for (const cid of allCatIds) {
        const prods = await supabaseRestSelect(
          'products',
          `select=id&category_id=eq.${encodeURIComponent(cid)}&limit=500`,
          env
        );
        const linkedPromo = prods.find((p) => protectedProductIds.has(String(p.id || '')));
        if (linkedPromo) {
          return Response.json(
            {
              error: `Product "${String(linkedPromo.id)}" is linked to a promo campaign funnel. Remove or reassign the promo page first.`,
            },
            { status: 409, headers: NO_STORE_HEADERS }
          );
        }
        for (const p of prods) {
          const pid = String(p.id || '');
          if (!pid) continue;
          await supabaseRestDelete({
            table: 'product_stock',
            filterQuery: `product_id=eq.${encodeURIComponent(pid)}`,
            env,
          });
          await supabaseRestDelete({
            table: 'products',
            filterQuery: `id=eq.${encodeURIComponent(pid)}`,
            env,
          });
          removedProducts += 1;
        }
      }

      // Delete deepest child categories first, then parent
      for (let d = toDeleteByDepth.length - 1; d >= 0; d--) {
        for (const cid of toDeleteByDepth[d]) {
          const delRes = await supabaseRestDelete({
            table: 'categories',
            filterQuery: `id=eq.${encodeURIComponent(cid)}`,
            env,
          });
          if (!delRes.ok) {
            return Response.json(
              { error: delRes.error || `Failed to delete category ${cid}.` },
              { status: 409, headers: NO_STORE_HEADERS }
            );
          }
        }
      }

      await purgeStorefrontCaches(ctx);
      logWorkerEvent('info', 'admin_mutation_audit', {
        uid: auth.user.uid,
        action: 'cascade_delete_category',
        categoryId,
        removedCategories: allCatIds.length,
        removedProducts,
      });
      return Response.json(
        { ok: true, cascade: true, removedCategories: allCatIds.length, removedProducts },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const del = await supabaseRestDelete({
      table: 'categories',
      filterQuery: `id=eq.${encodeURIComponent(categoryId)}`,
      env,
    });
    if (!del.ok) {
      return Response.json(
        { error: del.error || 'Cannot delete category referenced by products.' },
        { status: 409 }
      );
    }
    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      action: 'delete_category',
      categoryId,
    });
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 7. Products Upsert & Delete
  if (pathname === '/api/admin/products' && request.method === 'POST') {
    const prod = (await request.json().catch(() => ({}))) as Partial<Product>;
    if (!prod.titleEn?.trim() && !prod.titleBn?.trim()) {
      return Response.json({ error: 'Product title is required.' }, { status: 400 });
    }
    if (!prod.categoryId?.trim()) {
      return Response.json({ error: 'Category ID is required.' }, { status: 400 });
    }

    const isCreatingNew = !prod.id?.trim();
    const id = prod.id?.trim() || makeId('prod', prod.titleEn || prod.titleBn);
    const slug = buildSlug(prod.slug || prod.titleEn, id);
    const cleanTitleEn = (prod.titleEn || prod.titleBn || '').trim().slice(0, 200);
    const cleanTitleBn = (prod.titleBn || prod.titleEn || '').trim().slice(0, 200);
    const cleanCategoryId = prod.categoryId.trim();

    if (isCreatingNew) {
      const existingInCat = await supabaseRestSelect(
        'products',
        `select=id,slug,title_en,title_bn&category_id=eq.${encodeURIComponent(cleanCategoryId)}&limit=500`,
        env
      ).catch(() => [] as Array<Record<string, unknown>>);
      const normSlug = slug.trim().toLowerCase();
      const normEn = cleanTitleEn.toLowerCase();
      const normBn = cleanTitleBn.toLowerCase();
      const duplicate = existingInCat.find((row) => {
        const rSlug = String(row.slug || '').trim().toLowerCase();
        const rEn = String(row.title_en || '').trim().toLowerCase();
        const rBn = String(row.title_bn || '').trim().toLowerCase();
        return (
          (normSlug && rSlug === normSlug) ||
          (normEn && rEn === normEn) ||
          (normBn && rBn === normBn)
        );
      });
      if (duplicate) {
        return Response.json(
          {
            error: `Duplicate product detected in this category ("${String(
              duplicate.title_en || duplicate.title_bn || duplicate.slug || duplicate.id
            )}"). Edit the existing item instead of creating a duplicate.`,
            duplicateProductId: String(duplicate.id || ''),
          },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }
    }

    const rawVariants =
      Array.isArray(prod.variants) && prod.variants.length > 0
        ? prod.variants.slice(0, 30)
        : [
            {
              id: makeId('v', 'std'),
              labelBn: 'স্ট্যান্ডার্ড',
              labelEn: 'Standard',
              sku: `${prod.sku || 'DP'}-STD`,
              stock: 10,
            },
          ];

    const variants = rawVariants.map((v) => {
      const next = {
        ...v,
        stock: Math.max(0, Math.floor(Number(v.stock) || 0)),
      };
      if (next.color && isColorNotApplicable(next.color)) {
        delete next.color;
        delete next.colorBn;
        delete next.colorHex;
      }
      return next;
    });

    const colorOptions = (Array.isArray(prod.colorOptions) ? prod.colorOptions : [])
      .map((c) => ({
        name: (c.name || '').trim().slice(0, 60),
        ...(c.nameBn?.trim() ? { nameBn: c.nameBn.trim().slice(0, 80) } : {}),
        ...(c.hex?.trim() ? { hex: c.hex.trim().slice(0, 16) } : {}),
        images: Array.isArray(c.images) ? c.images.filter(Boolean).slice(0, 8) : [],
      }))
      .filter((c) => !isColorNotApplicable(c.name))
      .slice(0, 20);

    const mergedColors = Array.from(
      new Set([
        ...colorOptions.map((c) => c.name),
        ...(Array.isArray(prod.colors)
          ? prod.colors.map((c) => c.trim()).filter((c) => !isColorNotApplicable(c))
          : []),
      ])
    ).slice(0, 20);

    const row = {
      id,
      category_id: prod.categoryId.trim(),
      subcategory_id: prod.subcategoryId || null,
      slug,
      title_bn: (prod.titleBn || prod.titleEn || '').trim().slice(0, 200),
      title_en: (prod.titleEn || prod.titleBn || '').trim().slice(0, 200),
      subtitle_bn: (prod.subtitleBn || '').trim().slice(0, 300),
      subtitle_en: (prod.subtitleEn || '').trim().slice(0, 300),
      description_bn: (prod.descriptionBn || '').trim().slice(0, 3000),
      description_en: (prod.descriptionEn || '').trim().slice(0, 3000),
      seo_title: (prod.seoTitle || '').trim().slice(0, 180),
      seo_description: (prod.seoDescription || '').trim().slice(0, 360),
      tags: Array.isArray(prod.tags) ? prod.tags.slice(0, 20) : [],
      sizes: Array.isArray(prod.sizes) ? prod.sizes.slice(0, 20) : [],
      colors: mergedColors,
      color_options: colorOptions,
      sku: (prod.sku || `DP-${Date.now().toString().slice(-4)}`).trim().slice(0, 64),
      price_bdt: Math.max(1, Number(prod.priceBDT || 1)),
      compare_at_price_bdt: prod.compareAtPriceBDT ? Number(prod.compareAtPriceBDT) : null,
      images:
        Array.isArray(prod.images) && prod.images.length > 0
          ? prod.images.slice(0, 10)
          : ['/src/assets/images/dp_georgette_embroidery_1796980745198.jpg'],
      promo_video_url: prod.promoVideoUrl || null,
      variants,
      featured: prod.featured !== false,
      in_offer_page: Boolean(prod.inOfferPage),
      is_active: prod.isActive !== false,
      updated_at: new Date().toISOString(),
    };

    // Invoke atomic PostgreSQL function save_product_atomic via service role RPC
    const atomicRes = await supabaseServiceRpc<{ ok: boolean; productId: string; variantCount: number }>(
      'save_product_atomic',
      {
        p_product: row,
        p_variants: variants,
      },
      env,
      12000
    );

    if (!atomicRes.ok) {
      const errText = String(atomicRes.error || '');
      const isTextArrayTypeError =
        /is of type text\[\]|expression is of type jsonb|\b42804\b|(tags|sizes|colors).*(text\[\]|jsonb)/i.test(
          errText
        );
      if (isTextArrayTypeError) {
        // Automatic PostgREST upsert + product_stock sync fallback (AppX v2.1 Pitfall #4)
        const upsertRes = await supabaseRestUpsert({
          table: 'products',
          row,
          onConflict: 'id',
          env,
        });
        if (!upsertRes.ok) {
          return Response.json(
            { error: upsertRes.error || errText || 'Fallback product save failed.' },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
        await supabaseRestDelete({
          table: 'product_stock',
          filterQuery: `product_id=eq.${encodeURIComponent(id)}`,
          env,
        });
        for (const v of variants) {
          await supabaseRestUpsert({
            table: 'product_stock',
            row: {
              id: `${id}_${v.id}`,
              product_id: id,
              variant_id: v.id,
              stock: Math.max(0, Math.round(Number(v.stock || 0))),
              updated_at: new Date().toISOString(),
            },
            onConflict: 'id',
            env,
          });
        }
        logWorkerEvent('warn', 'admin_product_atomic_42804_fallback_used', { productId: id });
      } else {
        logWorkerEvent('error', 'admin_product_atomic_save_failed', {
          productId: id,
          error: atomicRes.error,
        });
        return Response.json(
          { error: atomicRes.error || 'Failed to save product and synchronize inventory atomically.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
    }

    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      action: 'save_product_atomic',
      productId: id,
    });

    return Response.json(
      {
        ok: true,
        product: {
          ...prod,
          id,
          slug,
          variants,
          inOfferPage: Boolean(prod.inOfferPage),
          colors: mergedColors.length > 0 ? mergedColors : undefined,
          colorOptions: colorOptions.length > 0 ? colorOptions : undefined,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (pathname.startsWith('/api/admin/products/') && request.method === 'DELETE') {
    const decodedProductId = safeDecodeURIComponent(pathname.slice('/api/admin/products/'.length));
    if (decodedProductId === null || !decodedProductId.trim()) {
      return Response.json({ error: 'Valid product ID is required.' }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const productId = decodedProductId.trim();
    const linkedPromo = await supabaseRestSelect(
      'promo_pages',
      `select=id,title_en&product_id=eq.${encodeURIComponent(productId)}&limit=1`,
      env
    );
    if (linkedPromo.length > 0) {
      return Response.json(
        {
          error: `Cannot delete product while promotional funnel "${String(linkedPromo[0].title_en || linkedPromo[0].id)}" references it. Delete or reassign that promo page first.`,
        },
        { status: 409 }
      );
    }

    await supabaseRestDelete({
      table: 'product_stock',
      filterQuery: `product_id=eq.${encodeURIComponent(productId)}`,
      env,
    }).catch(() => undefined);

    const delRes = await supabaseRestDelete({
      table: 'products',
      filterQuery: `id=eq.${encodeURIComponent(productId)}`,
      env,
    });
    if (!delRes.ok) {
      return Response.json({ error: delRes.error || 'Failed to delete product.' }, { status: 400 });
    }

    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      action: 'delete_product',
      productId,
    });
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 8. Promo Codes CRUD
  if (pathname === '/api/admin/promo-codes' && request.method === 'POST') {
    const promo = (await request.json().catch(() => ({}))) as Partial<PromoCode>;
    const cleanCode = (promo.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 32);
    if (!cleanCode) {
      return Response.json({ error: 'Promo code cannot be empty.' }, { status: 400 });
    }
    const id = promo.id || makeId('code', cleanCode);
    const nowIso = new Date().toISOString();
    const row = {
      id,
      code: cleanCode,
      description_bn: (promo.descriptionBn || '').trim().slice(0, 240),
      description_en: (promo.descriptionEn || '').trim().slice(0, 240),
      discount_percent: Math.max(1, Math.min(90, Math.round(Number(promo.discountPercent) || 10))),
      min_order_bdt: Math.max(0, Math.round(Number(promo.minOrderBDT) || 0)),
      max_discount_bdt:
        typeof promo.maxDiscountBDT === 'number' && promo.maxDiscountBDT > 0
          ? Math.round(promo.maxDiscountBDT)
          : null,
      starts_at: promo.startsAt || nowIso,
      expires_at: promo.expiresAt || new Date(Date.now() + 30 * 86400_000).toISOString(),
      usage_limit:
        typeof promo.usageLimit === 'number' && promo.usageLimit > 0
          ? Math.round(promo.usageLimit)
          : null,
      is_active: promo.isActive !== false,
      updated_at: nowIso,
    };

    const res = await supabaseRestUpsert({ table: 'promo_codes', row, env });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to save promo code.' }, { status: 400 });
    }
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      action: 'save_promo_code',
      promoId: id,
    });
    return Response.json(
      {
        ok: true,
        promoCode: {
          id,
          code: cleanCode,
          descriptionBn: row.description_bn,
          descriptionEn: row.description_en,
          discountPercent: row.discount_percent,
          minOrderBDT: row.min_order_bdt,
          maxDiscountBDT: row.max_discount_bdt ?? undefined,
          startsAt: row.starts_at,
          expiresAt: row.expires_at,
          usageLimit: row.usage_limit ?? undefined,
          usedCount: promo.usedCount || 0,
          isActive: row.is_active,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (pathname.startsWith('/api/admin/promo-codes/') && request.method === 'DELETE') {
    const decodedId = safeDecodeURIComponent(pathname.slice('/api/admin/promo-codes/'.length));
    if (decodedId === null || !decodedId.trim()) {
      return Response.json({ error: 'Valid promo code ID is required.' }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const id = decodedId.trim();
    const res = await supabaseRestDelete({
      table: 'promo_codes',
      filterQuery: `id=eq.${encodeURIComponent(id)}`,
      env,
    });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to delete promo code.' }, { status: 400 });
    }
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 9. Promo Pages CRUD
  if (pathname === '/api/admin/promo-pages' && request.method === 'POST') {
    const promo = (await request.json().catch(() => ({}))) as Partial<PromoPage>;
    if (!promo.titleEn?.trim() && !promo.titleBn?.trim()) {
      return Response.json({ error: 'Promo campaign title is required.' }, { status: 400 });
    }
    const id = promo.id || makeId('promo', promo.titleEn || promo.titleBn);
    const slug = buildSlug(promo.slug || promo.titleEn, id);
    const row = {
      id,
      slug,
      title_bn: (promo.titleBn || promo.titleEn || '').trim().slice(0, 200),
      title_en: (promo.titleEn || promo.titleBn || '').trim().slice(0, 200),
      eyebrow_bn: (promo.eyebrowBn || 'বিশেষ প্রমোশনাল অফার').slice(0, 160),
      eyebrow_en: (promo.eyebrowEn || 'Exclusive Campaign Offer').slice(0, 160),
      subtitle_bn: (promo.subtitleBn || '').slice(0, 500),
      subtitle_en: (promo.subtitleEn || '').slice(0, 500),
      product_id: promo.productId || '',
      offer_price_bdt: Math.max(1, Number(promo.offerPriceBDT) || 3500),
      benefits_bn: Array.isArray(promo.benefitsBn) ? promo.benefitsBn.slice(0, 10) : [],
      benefits_en: Array.isArray(promo.benefitsEn) ? promo.benefitsEn.slice(0, 10) : [],
      hero_image_url:
        promo.heroImageUrl || '/src/assets/images/dp_georgette_embroidery_1796980745198.jpg',
      promo_video_caption_bn: promo.promoVideoCaptionBn || '',
      promo_video_caption_en: promo.promoVideoCaptionEn || '',
      is_published: promo.isPublished !== false,
      updated_at: new Date().toISOString(),
    };

    const res = await supabaseRestUpsert({ table: 'promo_pages', row, env });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to save promo page.' }, { status: 400 });
    }
    await purgeStorefrontCaches(ctx);
    return Response.json(
      { ok: true, promoPage: { ...promo, id, slug } },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (pathname.startsWith('/api/admin/promo-pages/') && request.method === 'DELETE') {
    const decodedPromoId = safeDecodeURIComponent(pathname.slice('/api/admin/promo-pages/'.length));
    if (decodedPromoId === null || !decodedPromoId.trim()) {
      return Response.json({ error: 'Valid promo page ID is required.' }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const promoId = decodedPromoId.trim();
    const res = await supabaseRestDelete({
      table: 'promo_pages',
      filterQuery: `id=eq.${encodeURIComponent(promoId)}`,
      env,
    });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to delete promo page.' }, { status: 400 });
    }
    await purgeStorefrontCaches(ctx);
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 10. Order Status & Payment Verification Update (+ MFS Dispatch Guard + Audit + Email)
  if (pathname === '/api/admin/orders/status' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      orderId?: string;
      orderNumber?: string;
      status?: OrderStatus;
      paymentVerificationStatus?: PaymentVerificationStatus;
      paymentRejectionReason?: string;
      reviewRequired?: boolean;
      reviewAction?: string;
    };

    if (!body.orderId && !body.orderNumber) {
      return Response.json({ error: 'orderId or orderNumber is required.' }, { status: 400 });
    }
    if (body.status && !VALID_ORDER_STATUSES.has(body.status)) {
      return Response.json({ error: 'Invalid order status value.' }, { status: 400 });
    }
    if (
      body.paymentVerificationStatus &&
      !VALID_PAYMENT_VERIFICATION.has(body.paymentVerificationStatus)
    ) {
      return Response.json({ error: 'Invalid payment verification status.' }, { status: 400 });
    }

    const filter = body.orderId
      ? `id=eq.${encodeURIComponent(body.orderId)}`
      : `order_number=eq.${encodeURIComponent(String(body.orderNumber).toUpperCase())}`;

    const existingRow = await supabaseRestGetOne('orders', filter, env);
    if (!existingRow) {
      return Response.json({ error: 'Order not found.' }, { status: 404 });
    }

    const prevStatus = String(existingRow.status || 'pending') as OrderStatus;
    if (body.status && !canTransitionOrderStatus(prevStatus, body.status)) {
      const allowedList = ALLOWED_ORDER_TRANSITIONS[prevStatus] || [];
      return Response.json(
        {
          error: `Invalid order transition: ${prevStatus} -> ${body.status}. Allowed: ${allowedList.join(', ')}.`,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const effectiveVerificationStatus = (body.paymentVerificationStatus ||
      (body.status === 'settled' && existingRow.payment_verification_status === 'pending_cod'
        ? 'verified'
        : String(existingRow.payment_verification_status || 'pending_cod'))) as PaymentVerificationStatus;

    const dispatchCheck = canDispatchOrderWithPayment({
      paymentMethod: String(existingRow.payment_method || 'cod'),
      paymentVerificationStatus: effectiveVerificationStatus,
      targetStatus: body.status,
    });
    if (!dispatchCheck.allowed) {
      return Response.json({ error: dispatchCheck.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const now = new Date().toISOString();
    const verifierLabel = (auth.user.email || auth.user.uid).slice(0, 160);
    const cleanReason =
      typeof body.paymentRejectionReason === 'string'
        ? body.paymentRejectionReason.trim().slice(0, 300)
        : undefined;
    const ordNum = String(existingRow.order_number || body.orderNumber || '');

    let rpcApplied = false;
    let restoredUnits = 0;
    let resolvedDeliveredAt =
      typeof existingRow.delivered_at === 'string' ? existingRow.delivered_at : undefined;
    let resolvedSettledAt =
      typeof existingRow.settled_at === 'string' ? existingRow.settled_at : undefined;
    let resolvedReturnedAt =
      typeof existingRow.returned_at === 'string' ? existingRow.returned_at : undefined;
    let resolvedStockRestoredAt =
      typeof existingRow.stock_restored_at === 'string' ? existingRow.stock_restored_at : undefined;
    let finalVerificationStatus = effectiveVerificationStatus;

    if (body.status && body.status !== prevStatus) {
      const atomicRes = await supabaseServiceRpc<Record<string, unknown>>(
        'update_order_status_atomic',
        {
          p_order_id: String(existingRow.id || ordNum),
          p_new_status: body.status,
          p_note:
            body.status === 'settled'
              ? `Payment received by ${verifierLabel}`
              : body.status === 'returned_to_sender'
                ? `Return to sender by ${verifierLabel}`
                : null,
        },
        env,
        10000
      ).catch(() => ({ ok: false as const, status: 500, error: 'rpc_unavailable' }));

      if (atomicRes.ok && atomicRes.data) {
        rpcApplied = true;
        restoredUnits = Number(atomicRes.data.restoredUnits ?? 0);
        if (typeof atomicRes.data.deliveredAt === 'string') {
          resolvedDeliveredAt = atomicRes.data.deliveredAt;
        }
        if (typeof atomicRes.data.settledAt === 'string') {
          resolvedSettledAt = atomicRes.data.settledAt;
        }
        if (typeof atomicRes.data.returnedAt === 'string') {
          resolvedReturnedAt = atomicRes.data.returnedAt;
        }
        if (typeof atomicRes.data.stockRestoredAt === 'string') {
          resolvedStockRestoredAt = atomicRes.data.stockRestoredAt;
        }
        if (typeof atomicRes.data.paymentVerificationStatus === 'string') {
          finalVerificationStatus = atomicRes.data
            .paymentVerificationStatus as PaymentVerificationStatus;
        }
      }
    }

    const basePatch: Record<string, unknown> = { updated_at: now };
    const auditPatch: Record<string, unknown> = {};
    if (body.status && !rpcApplied) {
      basePatch.status = body.status;
      if (body.status === 'delivered') {
        resolvedDeliveredAt = resolvedDeliveredAt || now;
        auditPatch.delivered_at = resolvedDeliveredAt;
      } else if (body.status === 'settled') {
        resolvedDeliveredAt = resolvedDeliveredAt || now;
        resolvedSettledAt = resolvedSettledAt || now;
        auditPatch.delivered_at = resolvedDeliveredAt;
        auditPatch.settled_at = resolvedSettledAt;
        if (existingRow.payment_verification_status === 'pending_cod' && !body.paymentVerificationStatus) {
          finalVerificationStatus = 'verified';
          basePatch.payment_verification_status = 'verified';
          if (!existingRow.paid_at) basePatch.paid_at = now;
          auditPatch.payment_verified_by = verifierLabel;
          auditPatch.payment_verified_at = now;
        }
      } else if (body.status === 'returned_to_sender') {
        resolvedReturnedAt = resolvedReturnedAt || now;
        auditPatch.returned_at = resolvedReturnedAt;
      }
      if (
        !resolvedStockRestoredAt &&
        ((body.status === 'cancelled' && prevStatus !== 'cancelled') ||
          (body.status === 'returned_to_sender' &&
            (prevStatus === 'confirmed' || prevStatus === 'shipped' || prevStatus === 'delivered')))
      ) {
        const rawItems = Array.isArray(existingRow.items)
          ? (existingRow.items as Array<{ productId?: string; variantId?: string; quantity?: number }>)
          : [];
        for (const it of rawItems) {
          const pid = String(it.productId || '').trim();
          const vid = String(it.variantId || '').trim();
          const qty = Math.max(0, Math.floor(Number(it.quantity || 0)));
          if (pid && vid && qty > 0) {
            const stockRow = await supabaseRestGetOne(
              'product_stock',
              `id=eq.${encodeURIComponent(`${pid}_${vid}`)}`,
              env
            ).catch(() => null);
            if (stockRow) {
              await supabaseRestUpdate({
                table: 'product_stock',
                filterQuery: `id=eq.${encodeURIComponent(`${pid}_${vid}`)}`,
                patch: { stock: Number(stockRow.stock || 0) + qty, updated_at: now },
                env,
              }).catch(() => undefined);
              restoredUnits += qty;
            }
          }
        }
        resolvedStockRestoredAt = now;
        auditPatch.stock_restored_at = now;
      }
    }

    if (body.paymentVerificationStatus) {
      basePatch.payment_verification_status = body.paymentVerificationStatus;
      finalVerificationStatus = body.paymentVerificationStatus;
      if (body.paymentVerificationStatus === 'verified') {
        if (!existingRow.paid_at) basePatch.paid_at = now;
        auditPatch.payment_verified_by = verifierLabel;
        auditPatch.payment_verified_at = now;
        auditPatch.payment_rejection_reason = null;
      } else if (body.paymentVerificationStatus === 'failed') {
        auditPatch.payment_verified_by = verifierLabel;
        auditPatch.payment_verified_at = now;
        if (cleanReason !== undefined) {
          auditPatch.payment_rejection_reason = cleanReason || null;
        }
      } else if (cleanReason !== undefined) {
        auditPatch.payment_rejection_reason = cleanReason || null;
      }
    } else if (cleanReason !== undefined) {
      auditPatch.payment_rejection_reason = cleanReason || null;
    }
    if (typeof body.reviewRequired === 'boolean') {
      auditPatch.review_required = body.reviewRequired;
    }
    if (typeof body.reviewAction === 'string') {
      auditPatch.review_action = body.reviewAction.trim().slice(0, 120) || null;
    }

    if (!rpcApplied || Object.keys(auditPatch).length > 0 || body.paymentVerificationStatus) {
      let ordUpdate = await supabaseRestUpdate({
        table: 'orders',
        filterQuery: filter,
        patch: { ...basePatch, ...auditPatch },
        env,
      });
      // Graceful fallback if Migration 010/022 columns have not been applied to live DB yet
      if (
        !ordUpdate.ok &&
        Object.keys(auditPatch).length > 0 &&
        /payment_|delivered_at|settled_at|returned_at|stock_restored_at/i.test(ordUpdate.error || '')
      ) {
        logWorkerEvent('warn', 'orders_audit_columns_pending', {
          orderId: existingRow.id,
          error: ordUpdate.error,
        });
        ordUpdate = await supabaseRestUpdate({
          table: 'orders',
          filterQuery: filter,
          patch: basePatch,
          env,
        });
      }
      if (!ordUpdate.ok) {
        return Response.json({ error: ordUpdate.error || 'Failed to update order.' }, { status: 500 });
      }
    }

    // Fallback return-risk tracking when atomic RPC was unavailable
    if (
      !rpcApplied &&
      body.status === 'returned_to_sender' &&
      prevStatus !== 'returned_to_sender'
    ) {
      const custKey = String(existingRow.customer_phone || existingRow.customer_email || '')
        .replace(/\D+/g, '')
        .slice(-11) || String(existingRow.customer_email || '').trim().toLowerCase();
      if (custKey) {
        await supabaseServiceRpc(
          'record_customer_return_risk',
          { p_customer_key: custKey, p_returned_at: resolvedReturnedAt || now },
          env,
          6000
        ).catch(() => undefined);
      }
    }

    const trackingPatch: Record<string, unknown> = { updated_at: now };
    if (body.status) trackingPatch.status = body.status;
    if (body.paymentVerificationStatus || finalVerificationStatus !== existingRow.payment_verification_status) {
      trackingPatch.payment_verification_status = finalVerificationStatus;
    }
    await supabaseRestUpdate({
      table: 'order_tracking',
      filterQuery: `order_number=eq.${encodeURIComponent(ordNum)}`,
      patch: trackingPatch,
      env,
    }).catch(() => undefined);

    // Emit durable system_logs audit event for post-delivery settlement & courier returns
    const nextStatus = body.status || prevStatus;
    if (body.status === 'settled' && prevStatus !== 'settled') {
      const settleTask = supabaseRestUpsert({
        table: 'system_logs',
        row: {
          category: 'orders',
          level: 'info',
          direction: 'internal',
          event: 'order.settled',
          method: 'POST',
          path: '/api/admin/orders/status',
          status_code: 200,
          actor: verifierLabel,
          message: `Order ${ordNum} settled (Payment Received · BDT ${Math.round(Number(existingRow.total_bdt || 0))}).`,
          meta: {
            orderNumber: ordNum,
            previousStatus: prevStatus,
            nextStatus: 'settled',
            deliveredAt: resolvedDeliveredAt || null,
            settledAt: resolvedSettledAt || now,
            paymentVerificationStatus: finalVerificationStatus,
            totalBDT: Number(existingRow.total_bdt || 0),
          },
          created_at: now,
        },
        env,
      }).catch(() => undefined);
      if (ctx?.waitUntil) ctx.waitUntil(settleTask);
      else await settleTask;
    } else if (body.status === 'returned_to_sender' && prevStatus !== 'returned_to_sender') {
      const returnTask = supabaseRestUpsert({
        table: 'system_logs',
        row: {
          category: 'orders',
          level: 'warn',
          direction: 'internal',
          event: 'order.returned_to_sender',
          method: 'POST',
          path: '/api/admin/orders/status',
          status_code: 200,
          actor: verifierLabel,
          message: `Order ${ordNum} marked returned_to_sender (restored ${restoredUnits} unit(s)).`,
          meta: {
            orderNumber: ordNum,
            previousStatus: prevStatus,
            nextStatus: 'returned_to_sender',
            returnedAt: resolvedReturnedAt || now,
            stockRestoredAt: resolvedStockRestoredAt || null,
            restoredUnits,
          },
          created_at: now,
        },
        env,
      }).catch(() => undefined);
      if (ctx?.waitUntil) ctx.waitUntil(returnTask);
      else await returnTask;
    }

    // Dispatch transactional email on meaningful lifecycle transitions
    const templateMap: Partial<Record<OrderStatus, EmailTemplateKey>> = {
      confirmed: 'order_confirmed',
      shipped: 'order_shipped',
      delivered: 'order_delivered',
      cancelled: 'order_cancelled',
    };
    const templateToSend =
      body.status && body.status !== prevStatus ? templateMap[body.status] : undefined;

    if (templateToSend) {
      const orderObj: Order = {
        id: String(existingRow.id || ''),
        orderNumber: ordNum,
        customerUid: typeof existingRow.customer_uid === 'string' ? existingRow.customer_uid : null,
        customerName: String(existingRow.customer_name || ''),
        customerPhone: String(existingRow.customer_phone || ''),
        customerEmail:
          typeof existingRow.customer_email === 'string' ? existingRow.customer_email : undefined,
        address: String(existingRow.address || ''),
        city: String(existingRow.city || ''),
        shippingZone:
          existingRow.shipping_zone === 'outside_dhaka'
            ? 'outside_dhaka'
            : existingRow.shipping_zone === 'sub_dhaka'
              ? 'sub_dhaka'
              : 'dhaka',
        items: Array.isArray(existingRow.items) ? (existingRow.items as Order['items']) : [],
        subtotalBDT: Number(existingRow.subtotal_bdt || 0),
        discountBDT: Number(existingRow.discount_bdt || 0),
        deliveryFeeBDT: Number(existingRow.delivery_fee_bdt || 0),
        totalBDT: Number(existingRow.total_bdt || 0),
        paymentMethod: String(existingRow.payment_method || 'cod') as Order['paymentMethod'],
        paymentVerificationStatus: finalVerificationStatus,
        status: nextStatus,
        createdAt: String(existingRow.created_at || now),
      };
      const emailTask = dispatchTransactionalEmail({
        template: templateToSend,
        order: orderObj,
        appUrl: resolveCanonicalAppOrigin(request.url, env.APP_URL),
        env,
      });
      if (ctx?.waitUntil) ctx.waitUntil(emailTask);
      else await emailTask;
    }

    logWorkerEvent(
      'info',
      body.status === 'settled'
        ? 'order.settled'
        : body.status === 'returned_to_sender'
          ? 'order.returned_to_sender'
          : 'admin_mutation_audit',
      {
        uid: auth.user.uid,
        action: 'update_order_status',
        orderNumber: ordNum,
        previousStatus: prevStatus,
        status: nextStatus,
        paymentVerificationStatus: finalVerificationStatus,
        restoredUnits,
      }
    );

    return Response.json(
      {
        ok: true,
        orderNumber: ordNum,
        status: nextStatus,
        paymentVerificationStatus: finalVerificationStatus,
        deliveredAt: resolvedDeliveredAt || null,
        settledAt: resolvedSettledAt || null,
        returnedAt: resolvedReturnedAt || null,
        stockRestoredAt: resolvedStockRestoredAt || null,
        restoredUnits,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  // 11. Support Ticket Status Update
  if (pathname === '/api/admin/tickets/status' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      ticketId?: string;
      status?: SupportTicket['status'];
    };
    if (!body.ticketId || !body.status || !VALID_TICKET_STATUSES.has(body.status)) {
      return Response.json({ error: 'Valid ticketId and status are required.' }, { status: 400 });
    }
    const res = await supabaseRestUpdate({
      table: 'support_tickets',
      filterQuery: `id=eq.${encodeURIComponent(body.ticketId)}`,
      patch: { status: body.status, updated_at: new Date().toISOString() },
      env,
    });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to update ticket.' }, { status: 500 });
    }
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  return null;
}
