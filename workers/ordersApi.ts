import { phonesMatchForTracking } from './agentB';
import { BD_PHONE_ERROR_EN, normalizeBdPhone, normalizeBdPhoneDigits } from '../src/lib/phone';
import { purgeStorefrontCaches } from './cacheHelper';
import { checkDistributedRateLimit, rateLimitExceededResponse } from './rateLimit';
import { dispatchTransactionalEmail } from './emailService';
import { dispatchNewOrderAlerts } from './orderNotifications';
import { getSmsConfigStatus } from './smsService';
import {
  decodeAndValidateBase64Image,
  detectImageSignatureAndDimensions,
  fetchPrivatePaymentProof,
  uploadPrivatePaymentProof,
  type ParsedImageSignature,
} from './mediaPipeline';
import { resolvePaymentAdapter } from './payments';
import { buildOrderInvoicePdfBytes } from './pdfInvoice';
import { getSslCommerzConfigStatus } from './sslcommerz';
import {
  hasSupabaseServiceRole,
  isMockAuthUser,
  isMockFallbackAllowed,
  logWorkerEvent,
  resolveRequestMockHostname,
  supabaseRestGetOne,
  supabaseRestSelect,
  supabaseRestUpdate,
  supabaseRestUpsert,
  supabaseServiceRpc,
  verifySupabaseToken,
  verifyTurnstileToken,
  type WorkerEnv,
} from './supabaseAuth';
import {
  calculateShippingFee,
  computeOrderDiscounts,
  evaluatePromoCode,
  getProductColorOptions,
  isColorNotApplicable,
  resolveColorHex,
  type Category,
  type DiscountSettings,
  type Order,
  type OrderDiscountItemInput,
  type PaymentMethod,
  type ProductColorOption,
  type ProductVariant,
  type PromoCode,
} from '../src/lib/commerce';
import { DEFAULT_PROMO_CODES } from '../src/lib/defaultSeed';
import { resolveCanonicalAppOrigin } from '../src/lib/domainConfig';

const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
};

function mapSupabasePromoRow(row: Record<string, unknown>): PromoCode {
  return {
    id: String(row.id || ''),
    code: String(row.code || '').toUpperCase(),
    descriptionBn: typeof row.description_bn === 'string' ? row.description_bn : '',
    descriptionEn: typeof row.description_en === 'string' ? row.description_en : '',
    discountPercent: Number(row.discount_percent || 0),
    minOrderBDT: Number(row.min_order_bdt || 0),
    maxDiscountBDT:
      row.max_discount_bdt === null || row.max_discount_bdt === undefined
        ? undefined
        : Number(row.max_discount_bdt),
    startsAt: typeof row.starts_at === 'string' ? row.starts_at : new Date(0).toISOString(),
    expiresAt:
      typeof row.expires_at === 'string'
        ? row.expires_at
        : new Date(Date.now() + 86400_000).toISOString(),
    usageLimit:
      row.usage_limit === null || row.usage_limit === undefined
        ? undefined
        : Number(row.usage_limit),
    usedCount: Number(row.used_count || 0),
    isActive: row.is_active !== false,
  };
}

export async function handlePromoValidate(request: Request, env: WorkerEnv): Promise<Response> {
  const reqHost = resolveRequestMockHostname(request, env);
  const allowMock = isMockFallbackAllowed(env, reqHost);
  const body = (await request.json().catch(() => ({}))) as {
    code?: string;
    subtotalBDT?: number;
    mockPromoCodes?: PromoCode[];
  };

  const normalized = (body.code || '').trim().toUpperCase();
  const subtotalBDT = Math.max(0, Number(body.subtotalBDT || 0));

  if (!normalized) {
    return Response.json(
      {
        valid: false,
        code: '',
        discountPercent: 0,
        discountBDT: 0,
        messageBn: 'প্রমো কোড লিখুন।',
        messageEn: 'Enter a promo code.',
      },
      { status: 400 }
    );
  }

  if (!hasSupabaseServiceRole(env) && !allowMock) {
    return Response.json(
      {
        valid: false,
        code: normalized,
        discountPercent: 0,
        discountBDT: 0,
        error: 'Promo code service is temporarily unavailable.',
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  let matchedPromo: PromoCode | null = null;
  if (hasSupabaseServiceRole(env)) {
    try {
      const rows = await supabaseRestSelect(
        'promo_codes',
        `select=*&code=eq.${encodeURIComponent(normalized)}&limit=1`,
        env
      );
      if (rows[0]) {
        matchedPromo = mapSupabasePromoRow(rows[0]);
      }
    } catch (err) {
      if (!allowMock) {
        logWorkerEvent('error', 'promo_validate_supabase_unavailable', {
          error: err instanceof Error ? err.message : 'unknown',
        });
        return Response.json(
          {
            valid: false,
            code: normalized,
            discountPercent: 0,
            discountBDT: 0,
            error: 'Promo code verification is temporarily unavailable.',
          },
          { status: 503, headers: NO_STORE_HEADERS }
        );
      }
    }
  }

  // TODO: REMOVE BEFORE PRODUCTION — fallback to mock/default promos ONLY when approved mock mode is enabled
  if (!matchedPromo && allowMock) {
    const pool =
      Array.isArray(body.mockPromoCodes) && body.mockPromoCodes.length > 0
        ? body.mockPromoCodes
        : DEFAULT_PROMO_CODES;
    matchedPromo = pool.find((p) => p.code.trim().toUpperCase() === normalized) || null;
  }

  const evaluation = evaluatePromoCode(matchedPromo, subtotalBDT);
  return Response.json(evaluation, { status: 200, headers: NO_STORE_HEADERS });
}

function generateOrderNumber(): string {
  const now = new Date();
  const yr = now.getUTCFullYear();
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const rand = 10000 + (buf[0] % 90000);
  return `DP-${yr}-${rand}`;
}

export function validatePaymentSubmission(params: {
  paymentMethod?: string;
  paymentReference?: string;
  customerEmail?: string;
  idempotencyKey?: string;
  sslcommerzConfigured?: boolean;
  cmsPaymentConfig?: {
    methods?: Record<string, { enabled?: boolean; apiConnectionStatus?: string }>;
  };
}): { ok: true } | { ok: false; error: string } {
  const email = (params.customerEmail || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Please provide a valid customer email address.' };
  }

  const idem = (params.idempotencyKey || '').trim();
  if (idem && !/^[a-zA-Z0-9_-]{4,100}$/.test(idem)) {
    return { ok: false, error: 'Invalid checkout idempotency key.' };
  }

  const method = params.paymentMethod;
  const methodCfg = method ? params.cmsPaymentConfig?.methods?.[method] : undefined;
  if (methodCfg && methodCfg.enabled === false) {
    return { ok: false, error: 'Selected payment method is currently disabled.' };
  }
  if (method === 'card') {
    const gatewayReady =
      params.sslcommerzConfigured === true ||
      methodCfg?.apiConnectionStatus === 'configured';
    if (!gatewayReady) {
      return {
        ok: false,
        error:
          'Online card payment gateway is not configured yet. Please select Cash on Delivery or Mobile Wallet.',
      };
    }
  }
  if (method === 'bkash' || method === 'nagad' || method === 'rocket') {
    const ref = (params.paymentReference || '').trim();
    if (ref.length < 4) {
      return {
        ok: false,
        error: 'Please enter your Transaction ID or sender number (at least 4 characters).',
      };
    }
  }
  return { ok: true };
}

export async function handleOrderPlace(
  request: Request,
  env: WorkerEnv,
  ip: string,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response> {
  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'Live checkout requires SUPABASE_SERVICE_ROLE_KEY configured on the server.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  let body: {
    customerName?: string;
    customerPhone?: string;
    customerEmail?: string;
    address?: string;
    city?: string;
    shippingZone?: string;
    paymentMethod?: string;
    paymentReference?: string;
    paymentProofDataUrl?: string;
    paymentProofBase64?: string;
    notes?: string;
    promoCode?: string;
    idempotencyKey?: string;
    turnstileToken?: string;
    turnstileFallback?: boolean;
    honeypot?: string;
    subtotalBDT?: number;
    deliveryFeeBDT?: number;
    totalBDT?: number;
    items?: Array<{
      productId?: string;
      variantId?: string;
      color?: string;
      quantity?: number;
      promoPageId?: string;
      unitPriceBDT?: number;
    }>;
  } = {};

  let multipartProofFile: File | null = null;
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData().catch(() => null);
    if (!form) {
      return Response.json(
        { error: 'Invalid multipart checkout payload.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const payloadRaw = form.get('payload');
    if (typeof payloadRaw === 'string') {
      try {
        body = JSON.parse(payloadRaw) as typeof body;
      } catch {
        return Response.json(
          { error: 'Invalid JSON payload field in multipart request.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
    }
    const fileField = form.get('paymentProof');
    if (fileField instanceof File && fileField.size > 0) {
      multipartProofFile = fileField;
    }
  } else {
    body = (await request.json().catch(() => ({}))) as typeof body;
  }

  const reqHost = resolveRequestMockHostname(request, env);
  const clientRequestsFallback = Boolean(body.turnstileFallback);
  if (clientRequestsFallback && !(body.turnstileToken || '').trim()) {
    const fallbackLimit = await checkDistributedRateLimit({
      ip,
      bucket: 'checkout-turnstile-fallback',
      max: 5,
      windowSeconds: 600,
      env,
    });
    if (!fallbackLimit.allowed) {
      return rateLimitExceededResponse(
        fallbackLimit,
        'Too many checkout attempts while security check is unavailable. Please try again in a few minutes.',
        NO_STORE_HEADERS
      );
    }
  }

  const turnstileCheck = await verifyTurnstileToken(
    body.turnstileToken,
    ip,
    env,
    reqHost,
    {
      allowFallback: clientRequestsFallback,
      honeypot: body.honeypot,
    }
  );
  if (!turnstileCheck.ok) {
    logWorkerEvent('warn', 'checkout_turnstile_failed', { ip, reason: turnstileCheck.reason });
    const status = turnstileCheck.status === 503 ? 503 : 403;
    const message =
      status === 503
        ? 'Security verification is misconfigured on server.'
        : 'Security verification failed. Please retry.';
    return Response.json({ error: message }, { status, headers: NO_STORE_HEADERS });
  }
  if (turnstileCheck.usedFallback) {
    logWorkerEvent('warn', 'turnstile_fallback_checkout_allowed', {
      ip,
      reason: turnstileCheck.reason,
    });
  }

  const customerName = (body.customerName || '').trim().slice(0, 120);
  const rawCustomerPhone = (body.customerPhone || '').trim().slice(0, 40);
  const customerPhone = normalizeBdPhone(rawCustomerPhone) || '';
  const customerEmail = (body.customerEmail || '').trim().slice(0, 160);
  const address = (body.address || '').trim().slice(0, 360);
  const city = (body.city || '').trim().slice(0, 80);
  const shippingZone =
    body.shippingZone === 'outside_dhaka'
      ? 'outside_dhaka'
      : body.shippingZone === 'sub_dhaka'
        ? 'sub_dhaka'
        : body.shippingZone === 'dhaka'
          ? 'dhaka'
          : null;
  const paymentMethod = body.paymentMethod;
  const validPayment =
    paymentMethod === 'cod' ||
    paymentMethod === 'bkash' ||
    paymentMethod === 'nagad' ||
    paymentMethod === 'rocket' ||
    paymentMethod === 'card';

  if (
    customerName.length < 2 ||
    address.length < 5 ||
    !city ||
    !shippingZone ||
    !validPayment
  ) {
    return Response.json(
      { error: 'Please provide complete customer delivery and payment details.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (!customerPhone) {
    return Response.json(
      { error: BD_PHONE_ERROR_EN },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const sslczStatus = getSslCommerzConfigStatus(env);
  const basicPaymentValidation = validatePaymentSubmission({
    paymentMethod,
    paymentReference: body.paymentReference,
    customerEmail,
    idempotencyKey: body.idempotencyKey,
    sslcommerzConfigured: sslczStatus.configured,
  });
  if (!basicPaymentValidation.ok) {
    return Response.json(
      { error: basicPaymentValidation.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Strictly validate optional Manual MFS payment receipt screenshot BEFORE order creation
  const isManualMfsMethod =
    paymentMethod === 'bkash' || paymentMethod === 'nagad' || paymentMethod === 'rocket';
  let validatedProof: { bytes: Uint8Array; sig: ParsedImageSignature } | null = null;
  const rawBase64Proof = (body.paymentProofDataUrl || body.paymentProofBase64 || '').trim();
  if (multipartProofFile) {
    if (!isManualMfsMethod) {
      return Response.json(
        { error: 'Payment receipt upload is only supported for Manual MFS payments.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (multipartProofFile.size <= 0 || multipartProofFile.size > 5 * 1024 * 1024) {
      return Response.json(
        { error: 'Payment receipt image must be between 1 byte and 5 MB.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const bytes = new Uint8Array(await multipartProofFile.arrayBuffer());
    const sig = detectImageSignatureAndDimensions(bytes);
    if (!sig) {
      return Response.json(
        {
          error:
            'Invalid or unsupported receipt image. Only verified JPEG, PNG, or WebP screenshots are accepted.',
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    validatedProof = { bytes, sig };
  } else if (rawBase64Proof) {
    if (!isManualMfsMethod) {
      return Response.json(
        { error: 'Payment receipt upload is only supported for Manual MFS payments.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const decoded = decodeAndValidateBase64Image(rawBase64Proof);
    if (!decoded.ok) {
      return Response.json({ error: decoded.error }, { status: 400, headers: NO_STORE_HEADERS });
    }
    validatedProof = { bytes: decoded.bytes, sig: decoded.sig };
  }

  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 50) {
    return Response.json(
      { error: 'Shopping bag must contain between 1 and 50 items.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Derive authenticated customerUid purely from verified bearer token (never trust body)
  const authHeader = request.headers.get('Authorization');
  let verifiedUid: string | null = null;
  if (authHeader) {
    const authUser = await verifySupabaseToken(authHeader, env, reqHost);
    if (authUser && !isMockAuthUser(authUser)) {
      verifiedUid = authUser.uid;
    }
  }

  const normalizedItems: Array<{
    productId: string;
    variantId: string;
    color?: string;
    quantity: number;
    promoPageId?: string;
    clientUnitPriceBDT?: number;
  }> = [];

  for (const item of body.items) {
    const productId = (item.productId || '').trim();
    const variantId = (item.variantId || '').trim();
    const color =
      typeof item.color === 'string' && item.color.trim()
        ? item.color.trim().slice(0, 60)
        : undefined;
    const quantity = Math.floor(Number(item.quantity || 0));
    if (!productId || !variantId || !Number.isFinite(quantity) || quantity < 1 || quantity > 20) {
      return Response.json(
        { error: 'Invalid product variation or quantity in bag.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    normalizedItems.push({
      productId,
      variantId,
      ...(color ? { color } : {}),
      quantity,
      promoPageId: item.promoPageId ? String(item.promoPageId).trim() : undefined,
      clientUnitPriceBDT:
        typeof item.unitPriceBDT === 'number' && Number.isFinite(item.unitPriceBDT)
          ? item.unitPriceBDT
          : undefined,
    });
  }

  // Fast tamper rejection against authoritative product/promo/delivery records before RPC
  const uniqueProductIds = Array.from(new Set(normalizedItems.map((i) => i.productId)));
  const productInFilter = uniqueProductIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
  const promoPageIds = Array.from(
    new Set(normalizedItems.map((i) => i.promoPageId).filter((v): v is string => Boolean(v)))
  );
  const cleanPromoCode = (body.promoCode || '').trim().toUpperCase();

  let dbProducts: Array<Record<string, unknown>> = [];
  let dbCategoryRows: Array<Record<string, unknown>> = [];
  let dbSettings: Record<string, unknown> | null = null;
  let dbPromoPages: Array<Record<string, unknown>> = [];
  let dbPromoRows: Array<Record<string, unknown>> = [];
  let dbCustomerRow: Record<string, unknown> | null = null;
  try {
    [dbProducts, dbCategoryRows, dbSettings, dbPromoPages, dbPromoRows, dbCustomerRow] = await Promise.all([
      supabaseRestSelect(
        'products',
        `select=id,category_id,subcategory_id,title_en,price_bdt,colors,color_options,variants,is_active&id=in.(${encodeURIComponent(productInFilter)})`,
        env
      ),
      supabaseRestSelect('categories', 'select=id,parent_id&limit=100', env).catch(() => []),
      supabaseRestGetOne('site_settings', 'key=eq.public', env),
      promoPageIds.length > 0
        ? supabaseRestSelect(
            'promo_pages',
            `select=id,product_id,offer_price_bdt,is_published&is_published=eq.true&id=in.(${encodeURIComponent(
              promoPageIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',')
            )})`,
            env
          )
        : Promise.resolve([]),
      cleanPromoCode
        ? supabaseRestSelect('promo_codes', `select=*&code=eq.${encodeURIComponent(cleanPromoCode)}&limit=1`, env)
        : Promise.resolve([]),
      verifiedUid
        ? supabaseRestGetOne('customers', `uid=eq.${encodeURIComponent(verifiedUid)}`, env).catch(() => null)
        : Promise.resolve(null),
    ]);
  } catch (err) {
    logWorkerEvent('error', 'checkout_supabase_unavailable', {
      ip,
      error: err instanceof Error ? err.message : String(err),
    });
    return Response.json(
      { error: 'Checkout verification service is temporarily unavailable. Please try again shortly.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const categoryNodes: Category[] = dbCategoryRows.map((c) => ({
    id: String(c.id || ''),
    parentId: typeof c.parent_id === 'string' ? c.parent_id : null,
    slug: '',
    nameBn: '',
    nameEn: '',
    descriptionBn: '',
    descriptionEn: '',
    imageUrl: '',
    sortOrder: 0,
    isActive: true,
  }));

  const prodMap = new Map(dbProducts.map((p) => [String(p.id), p]));
  const promoPageMap = new Map(dbPromoPages.map((pp) => [String(pp.id), pp]));
  const stalePromoPagesStripped: string[] = [];
  let pricingUpdatedNotice: string | null = null;

  let authoritativeSubtotal = 0;
  const discountItems: OrderDiscountItemInput[] = [];
  for (const item of normalizedItems) {
    const prod = prodMap.get(item.productId);
    if (!prod || prod.is_active === false) {
      return Response.json(
        { error: 'One or more selected products are no longer available.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const variants = Array.isArray(prod.variants)
      ? (prod.variants as Array<Record<string, unknown>>)
      : [];
    const matchedVariant = variants.find((v) => String(v.id || '') === item.variantId);
    if (!matchedVariant) {
      return Response.json(
        { error: `Invalid variation selected for ${String(prod.title_en || item.productId)}.` },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const categoryId = String(prod.category_id || '');
    const selectedColor = item.color && !isColorNotApplicable(item.color) ? item.color.trim() : undefined;
    if (selectedColor) {
      item.color = selectedColor;
    } else {
      delete item.color;
    }

    if (selectedColor) {
      const varColor =
        typeof matchedVariant.color === 'string' && !isColorNotApplicable(matchedVariant.color)
          ? matchedVariant.color.trim()
          : '';
      if (varColor) {
        if (varColor.toLowerCase() !== selectedColor.toLowerCase()) {
          return Response.json(
            { error: `Selected color "${selectedColor}" does not match variation "${varColor}".` },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
      } else {
        const allowedOptions = getProductColorOptions(
          {
            categoryId,
            colors: Array.isArray(prod.colors) ? (prod.colors as string[]) : undefined,
            colorOptions: Array.isArray(prod.color_options)
              ? (prod.color_options as ProductColorOption[])
              : undefined,
            variants: variants as unknown as ProductVariant[],
            images: Array.isArray(prod.images) ? (prod.images as string[]) : [],
          },
          categoryNodes
        );
        if (!allowedOptions.some((o) => o.name.toLowerCase() === selectedColor.toLowerCase())) {
          return Response.json(
            { error: `Invalid color "${selectedColor}" selected for ${String(prod.title_en || item.productId)}.` },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
      }
    }

    let basePrice = Number(prod.price_bdt || 0);
    let itemPromoStripped = false;
    if (item.promoPageId) {
      const pp = promoPageMap.get(item.promoPageId);
      if (!pp || String(pp.product_id) !== item.productId || pp.is_published !== true) {
        logWorkerEvent('info', 'checkout_stale_promo_page_ignored', {
          ip,
          productId: item.productId,
          promoPageId: item.promoPageId,
        });
        item.promoPageId = undefined;
        itemPromoStripped = true;
        stalePromoPagesStripped.push(item.productId);
      } else {
        const offerPrice = Number(pp.offer_price_bdt || 0);
        if (offerPrice > 0) basePrice = offerPrice;
      }
    }

    const delta = Number(matchedVariant.priceDeltaBDT || 0);
    const authoritativeUnitPrice = Math.max(1, Math.round(basePrice + delta));

    if (
      !itemPromoStripped &&
      item.clientUnitPriceBDT !== undefined &&
      Math.abs(item.clientUnitPriceBDT - authoritativeUnitPrice) > 1
    ) {
      logWorkerEvent('warn', 'checkout_price_tamper_rejected', {
        ip,
        productId: item.productId,
        submitted: item.clientUnitPriceBDT,
        authoritative: authoritativeUnitPrice,
      });
      return Response.json(
        { error: 'Submitted item price does not match current catalog pricing. Please refresh your bag.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (
      itemPromoStripped &&
      item.clientUnitPriceBDT !== undefined &&
      Math.abs(item.clientUnitPriceBDT - authoritativeUnitPrice) > 1
    ) {
      pricingUpdatedNotice =
        'One or more expired campaign offers were removed and updated to regular catalog pricing.';
    }

    authoritativeSubtotal += authoritativeUnitPrice * item.quantity;
    discountItems.push({
      productId: item.productId,
      categoryId,
      subcategoryId: typeof prod.subcategory_id === 'string' ? prod.subcategory_id : null,
      unitPriceBDT: authoritativeUnitPrice,
      quantity: item.quantity,
      isOfferItem: Boolean(item.promoPageId || prod.in_offer_page === true),
    });
  }

  let matchedPromoRecord: PromoCode | null = null;
  if (cleanPromoCode) {
    matchedPromoRecord = dbPromoRows[0] ? mapSupabasePromoRow(dbPromoRows[0]) : null;
    const promoEval = evaluatePromoCode(matchedPromoRecord, authoritativeSubtotal);
    if (!promoEval.valid) {
      return Response.json(
        { error: promoEval.messageEn },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  const cmsVal = ((dbSettings?.value as Record<string, unknown> | undefined)?.cms || {}) as Record<
    string,
    unknown
  >;
  const discountSettings =
    cmsVal.discountSettings && typeof cmsVal.discountSettings === 'object'
      ? (cmsVal.discountSettings as DiscountSettings)
      : null;
  const activeLoyaltyPercent = Math.max(
    0,
    Math.min(100, Number(dbCustomerRow?.active_loyalty_discount_percent ?? 0))
  );
  const discountBreakdown = computeOrderDiscounts({
    items: discountItems,
    discountSettings,
    promo: matchedPromoRecord,
    loyaltyDiscountPercent: activeLoyaltyPercent,
  });
  const authoritativeDiscount = discountBreakdown.totalDiscountBDT;
  const cmsPaymentValidation = validatePaymentSubmission({
    paymentMethod,
    paymentReference: body.paymentReference,
    customerEmail,
    idempotencyKey: body.idempotencyKey,
    sslcommerzConfigured: sslczStatus.configured,
    cmsPaymentConfig: cmsVal.paymentConfig as {
      methods?: Record<string, { enabled?: boolean; apiConnectionStatus?: string }>;
    },
  });
  if (!cmsPaymentValidation.ok) {
    return Response.json(
      { error: cmsPaymentValidation.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const dhakaFee = Math.max(0, Number(cmsVal.dhakaDeliveryFee ?? 70));
  const subDhakaFee = Math.max(0, Number(cmsVal.subDhakaDeliveryFee ?? 100));
  const outsideFee = Math.max(0, Number(cmsVal.outsideDhakaDeliveryFee ?? 130));
  const freeThreshold = Math.max(0, Number(cmsVal.freeShippingThreshold ?? 5000));
  const authoritativeDeliveryFee = calculateShippingFee(
    shippingZone,
    Math.max(0, authoritativeSubtotal - authoritativeDiscount),
    freeThreshold,
    dhakaFee,
    outsideFee,
    subDhakaFee
  );
  const authoritativeTotal =
    Math.max(0, authoritativeSubtotal - authoritativeDiscount) + authoritativeDeliveryFee;

  if (
    stalePromoPagesStripped.length === 0 &&
    ((typeof body.subtotalBDT === 'number' && Math.abs(body.subtotalBDT - authoritativeSubtotal) > 1) ||
      (typeof body.deliveryFeeBDT === 'number' &&
        Math.abs(body.deliveryFeeBDT - authoritativeDeliveryFee) > 1) ||
      (typeof body.totalBDT === 'number' && Math.abs(body.totalBDT - authoritativeTotal) > 1))
  ) {
    logWorkerEvent('warn', 'checkout_totals_tamper_rejected', {
      ip,
      submittedTotal: body.totalBDT,
      authoritativeTotal,
    });
    return Response.json(
      { error: 'Submitted order totals do not match verified server pricing. Please refresh checkout.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const orderId = `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const orderNumber = generateOrderNumber();
  const paymentVerificationStatus =
    paymentMethod === 'cod'
      ? 'pending_cod'
      : paymentMethod === 'card'
        ? sslczStatus.configured
          ? 'awaiting_gateway'
          : 'gateway_not_integrated'
        : 'manual_unverified';

  const rpcRes = await supabaseServiceRpc<Record<string, unknown>>(
    'place_order_atomic',
    {
      p_order_id: orderId,
      p_order_number: orderNumber,
      p_customer_uid: verifiedUid,
      p_customer_name: customerName,
      p_customer_phone: customerPhone,
      p_customer_email: customerEmail,
      p_address: address,
      p_city: city,
      p_shipping_zone: shippingZone,
      p_items: normalizedItems.map((i) => ({
        productId: i.productId,
        variantId: i.variantId,
        ...(i.color ? { color: i.color } : {}),
        quantity: i.quantity,
        ...(i.promoPageId ? { promoPageId: i.promoPageId } : {}),
      })),
      p_payment_method: paymentMethod,
      p_payment_reference: (body.paymentReference || '').trim().slice(0, 120),
      p_payment_verification_status: paymentVerificationStatus,
      p_notes: (body.notes || '').trim().slice(0, 600),
      p_promo_code: cleanPromoCode || null,
      p_idempotency_key: body.idempotencyKey
        ? String(body.idempotencyKey).trim().slice(0, 100)
        : null,
    },
    env,
    10000
  );

  if (!rpcRes.ok) {
    logWorkerEvent('warn', 'checkout_rpc_failed', {
      status: rpcRes.status,
      error: rpcRes.error,
    });
    const clientErr = rpcRes.status === 504 ? 504 : 400;
    return Response.json({ error: rpcRes.error }, { status: clientErr, headers: NO_STORE_HEADERS });
  }

  await purgeStorefrontCaches(ctx);
  const placedOrder = rpcRes.data as unknown as Order;
  if (!placedOrder.invoiceNumber && placedOrder.orderNumber) {
    placedOrder.invoiceNumber = `INV-${placedOrder.orderNumber}`;
  }
  if (placedOrder.categoryDiscountBDT === undefined) {
    placedOrder.categoryDiscountBDT = discountBreakdown.categoryDiscountBDT;
  }
  if (placedOrder.promoDiscountBDT === undefined) {
    placedOrder.promoDiscountBDT = discountBreakdown.promoDiscountBDT;
  }
  if (placedOrder.loyaltyDiscountBDT === undefined) {
    placedOrder.loyaltyDiscountBDT = discountBreakdown.loyaltyDiscountBDT;
  }
  if (placedOrder.loyaltyDiscountPercent === undefined && discountBreakdown.loyaltyDiscountPercent > 0) {
    placedOrder.loyaltyDiscountPercent = discountBreakdown.loyaltyDiscountPercent;
  }
  if (placedOrder.discountCapApplied === undefined) {
    placedOrder.discountCapApplied = discountBreakdown.discountCapApplied;
  }

  let paymentProofWarning: string | undefined;
  if (validatedProof && !rpcRes.data.duplicate) {
    const uploadRes = await uploadPrivatePaymentProof({
      bytes: validatedProof.bytes,
      sig: validatedProof.sig,
      orderNumber: placedOrder.orderNumber || orderNumber,
      customerUid: verifiedUid,
      env,
    });
    if (uploadRes.ok) {
      const proofPatch = await supabaseRestUpdate({
        table: 'orders',
        filterQuery: `id=eq.${encodeURIComponent(placedOrder.id || orderId)}`,
        patch: {
          payment_proof_path: uploadRes.objectPath,
          updated_at: new Date().toISOString(),
        },
        env,
      });
      if (proofPatch.ok) {
        placedOrder.paymentProofPath = uploadRes.objectPath;
      } else {
        logWorkerEvent('warn', 'payment_proof_column_pending', {
          orderNumber: placedOrder.orderNumber,
          error: proofPatch.error,
        });
        paymentProofWarning =
          'Order and TrxID were saved, but attaching receipt proof awaits Migration 010 schema activation.';
      }
    } else {
      logWorkerEvent('warn', 'payment_proof_storage_pending', {
        orderNumber: placedOrder.orderNumber,
        status: uploadRes.status,
        bucketMissing: uploadRes.bucketMissing,
        error: uploadRes.error,
      });
      paymentProofWarning = uploadRes.bucketMissing
        ? 'Order and TrxID were saved, but private receipt storage awaits Migration 010 setup.'
        : 'Order and TrxID were saved, though the optional receipt screenshot upload could not be completed.';
    }
  }

  const appOrigin = resolveCanonicalAppOrigin(request.url, env.APP_URL);

  if (placedOrder.customerEmail && !rpcRes.data.duplicate) {
    const emailTask = dispatchTransactionalEmail({
      template: 'order_placed',
      order: placedOrder,
      appUrl: appOrigin,
      env,
    }).catch(() => undefined);
    if (ctx?.waitUntil) ctx.waitUntil(emailTask);
    else await emailTask;
  }

  if (!rpcRes.data.duplicate) {
    const smsReady = getSmsConfigStatus(env).configured;
    const tgReady = Boolean(env.TELEGRAM_BOT_TOKEN?.trim() && env.TELEGRAM_CHAT_ID?.trim());
    const waReady = Boolean(env.WHATSAPP_WEBHOOK_URL?.trim());
    if (smsReady || tgReady || waReady) {
      const alertTask = dispatchNewOrderAlerts({
        order: placedOrder,
        env,
        notifyCustomerSms: smsReady,
      }).catch(() => undefined);
      if (ctx?.waitUntil) ctx.waitUntil(alertTask);
      else await alertTask;
    }
  }

  logWorkerEvent('info', 'checkout_order_placed', {
    orderNumber: placedOrder.orderNumber,
    duplicate: Boolean(rpcRes.data.duplicate),
    totalBDT: placedOrder.totalBDT,
    hasPaymentProof: Boolean(placedOrder.paymentProofPath),
  });

  if (paymentMethod === 'card' && sslczStatus.configured) {
    const adapter = resolvePaymentAdapter(paymentMethod as PaymentMethod);
    const sessionRes = await adapter.initiatePayment({
      order: placedOrder,
      appOrigin,
      env,
    });
    if (!sessionRes.ok) {
      return Response.json(
        {
          ok: false,
          error: sessionRes.error,
          order: placedOrder,
        },
        { status: sessionRes.status, headers: NO_STORE_HEADERS }
      );
    }
    return Response.json(
      {
        ok: true,
        order: placedOrder,
        gatewayUrl: sessionRes.gatewayUrl,
        paymentGateway: sessionRes.paymentGateway || 'sslcommerz',
        tranId: sessionRes.tranId,
        ...(pricingUpdatedNotice ? { pricingUpdatedNotice } : {}),
        ...(stalePromoPagesStripped.length > 0 ? { stalePromoPagesStripped } : {}),
      },
      { status: rpcRes.data.duplicate ? 200 : 201, headers: NO_STORE_HEADERS }
    );
  }

  return Response.json(
    {
      ok: true,
      order: placedOrder,
      ...(paymentProofWarning ? { paymentProofWarning } : {}),
      ...(pricingUpdatedNotice ? { pricingUpdatedNotice } : {}),
      ...(stalePromoPagesStripped.length > 0 ? { stalePromoPagesStripped } : {}),
    },
    { status: rpcRes.data.duplicate ? 200 : 201, headers: NO_STORE_HEADERS }
  );
}

export async function handleCustomerPaymentProofDownload(
  request: Request,
  env: WorkerEnv,
  routeOrderNumber?: string
): Promise<Response> {
  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'Payment proof lookup requires server database credentials.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  let orderNumber = (routeOrderNumber || '').trim().toUpperCase();
  let phone = '';
  if (request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      orderNumber?: string;
      phone?: string;
    };
    if (body.orderNumber) orderNumber = body.orderNumber.trim().toUpperCase();
    phone = (body.phone || '').trim();
  }

  if (!/^(DP|FC)-[0-9]{4}-[0-9]{4,8}$/.test(orderNumber)) {
    return Response.json(
      { error: 'Valid order number (e.g. DP-2026-10421) is required.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const reqHost = resolveRequestMockHostname(request, env);
  const authHeader = request.headers.get('Authorization');
  const authUser = authHeader
    ? await verifySupabaseToken(authHeader, env, reqHost).catch(() => null)
    : null;

  let row: Record<string, unknown> | null = null;
  try {
    row = await supabaseRestGetOne(
      'orders',
      `order_number=eq.${encodeURIComponent(orderNumber)}&select=order_number,customer_uid,customer_phone,payment_proof_path`,
      env
    );
  } catch {
    return Response.json(
      { error: 'Order database is temporarily unavailable.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  if (!row) {
    return Response.json({ error: 'Order not found.' }, { status: 404, headers: NO_STORE_HEADERS });
  }

  const matchesUid = Boolean(
    authUser &&
      !isMockAuthUser(authUser) &&
      row.customer_uid &&
      authUser.uid === String(row.customer_uid)
  );
  const matchesPhone =
    normalizeBdPhoneDigits(phone).length >= 6 &&
    phonesMatchForTracking(phone, String(row.customer_phone || ''));

  if (!matchesUid && !matchesPhone) {
    return Response.json(
      { error: 'Authorization failed for this payment proof.' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const proofPath = typeof row.payment_proof_path === 'string' ? row.payment_proof_path.trim() : '';
  if (!proofPath) {
    return Response.json(
      { error: 'No payment proof image attached to this order.' },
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

export async function handleOrderInvoicePdf(request: Request, env: WorkerEnv): Promise<Response> {
  const reqHost = resolveRequestMockHostname(request, env);
  const allowMock = isMockFallbackAllowed(env, reqHost);
  if (!hasSupabaseServiceRole(env) && !allowMock) {
    return Response.json(
      { error: 'Order invoice service requires server database credentials.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    orderNumber?: string;
    phone?: string;
    mockOrder?: Order;
  };
  const orderNumber = (body.orderNumber || '').trim().toUpperCase();
  const phone = (body.phone || '').trim();

  if (!/^(DP|FC)-[0-9]{4}-[0-9]{4,8}$/.test(orderNumber)) {
    return Response.json(
      { error: 'Valid order number (e.g. DP-2026-10421) is required.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let verifiedOrder: Order | null = null;
  if (hasSupabaseServiceRole(env)) {
    let row: Record<string, unknown> | null = null;
    try {
      row = await supabaseRestGetOne(
        'orders',
        `order_number=eq.${encodeURIComponent(orderNumber)}&select=*`,
        env
      );
    } catch {
      return Response.json(
        { error: 'Order database is temporarily unavailable.' },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    if (row) {
      const authHeader = request.headers.get('Authorization');
      const authUser = authHeader
        ? await verifySupabaseToken(authHeader, env, reqHost).catch(() => null)
        : null;
      const matchesUid = Boolean(
        authUser && !isMockAuthUser(authUser) && row.customer_uid && authUser.uid === String(row.customer_uid)
      );
      const matchesPhone =
        normalizeBdPhoneDigits(phone).length >= 6 &&
        phonesMatchForTracking(phone, String(row.customer_phone || ''));
      if (!matchesUid && !matchesPhone) {
        return Response.json(
          { error: 'Order not found or authorization failed.' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      verifiedOrder = {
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
        paymentReference: typeof row.payment_reference === 'string' ? row.payment_reference : undefined,
        paymentVerificationStatus: String(
          row.payment_verification_status || 'pending_cod'
        ) as Order['paymentVerificationStatus'],
        paymentGateway: typeof row.payment_gateway === 'string' ? row.payment_gateway : undefined,
        paymentTxId: typeof row.payment_tx_id === 'string' ? row.payment_tx_id : undefined,
        paidAt: typeof row.paid_at === 'string' ? row.paid_at : undefined,
        status: String(row.status || 'pending') as Order['status'],
        notes: typeof row.notes === 'string' ? row.notes : undefined,
        createdAt: String(row.created_at || new Date().toISOString()),
      };
    }
  } else if (allowMock && body.mockOrder) {
    if (body.mockOrder.orderNumber?.toUpperCase() === orderNumber) {
      const matchesPhone =
        normalizeBdPhoneDigits(phone).length >= 6 &&
        phonesMatchForTracking(phone, String(body.mockOrder.customerPhone || ''));
      if (matchesPhone) {
        verifiedOrder = body.mockOrder;
      }
    }
  }

  if (!verifiedOrder) {
    return Response.json(
      { error: 'Order not found or authorization failed.' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const pdfBytes = buildOrderInvoicePdfBytes(verifiedOrder);
  return new Response(pdfBytes as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="DP-Fashion-Invoice-${verifiedOrder.orderNumber}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}

export async function handleOrderTrack(request: Request, env: WorkerEnv): Promise<Response> {
  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'Order tracking requires server database credentials.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    orderNumber?: string;
    phone?: string;
  };
  const orderNumber = (body.orderNumber || '').trim().toUpperCase();
  const phone = (body.phone || '').trim();

  if (
    !/^(DP|FC)-[0-9]{4}-[0-9]{4,8}$/.test(orderNumber) ||
    normalizeBdPhoneDigits(phone).length < 6
  ) {
    return Response.json(
      {
        error:
          'Valid order number (e.g. DP-2026-10421) and phone number (01XXXXXXXXX, 8801XXXXXXXXX, or +8801XXXXXXXXX) are required.',
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let row: Record<string, unknown> | null = null;
  try {
    row = await supabaseRestGetOne(
      'orders',
      `order_number=eq.${encodeURIComponent(orderNumber)}&select=order_number,customer_phone,status,payment_method,payment_verification_status,city,items,subtotal_bdt,discount_bdt,promo_code,delivery_fee_bdt,total_bdt,created_at`,
      env
    );
  } catch {
    return Response.json(
      { error: 'Order tracking database is temporarily unavailable.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  if (!row || !phonesMatchForTracking(phone, String(row.customer_phone || ''))) {
    return Response.json(
      { error: 'Order not found or phone number did not match.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const rawItems = Array.isArray(row.items)
    ? (row.items as Array<Record<string, unknown>>)
    : [];
  const itemCount = Math.max(
    1,
    rawItems.reduce((s, it) => s + Math.max(1, Number(it.quantity || 1)), 0)
  );
  const trackingItems = rawItems.map((it) => {
    const color = typeof it.color === 'string' && it.color.trim() ? it.color.trim() : undefined;
    const colorHex =
      typeof it.colorHex === 'string' && it.colorHex.trim()
        ? it.colorHex.trim()
        : color
          ? resolveColorHex(color)
          : undefined;
    const size = typeof it.size === 'string' && it.size.trim() ? it.size.trim() : undefined;
    return {
      titleBn: String(it.titleBn || ''),
      titleEn: String(it.titleEn || ''),
      variantLabel: String(it.variantLabel || 'Standard'),
      ...(color ? { color, colorHex } : {}),
      ...(size ? { size } : {}),
      quantity: Math.max(1, Number(it.quantity || 1)),
    };
  });

  return Response.json(
    {
      ok: true,
      tracking: {
        orderNumber: String(row.order_number || orderNumber),
        status: String(row.status || 'pending'),
        paymentMethod: String(row.payment_method || 'cod'),
        paymentVerificationStatus: String(row.payment_verification_status || 'pending_cod'),
        city: String(row.city || ''),
        itemCount,
        items: trackingItems,
        subtotalBDT: Number(row.subtotal_bdt || 0),
        discountBDT: Number(row.discount_bdt || 0),
        promoCode: typeof row.promo_code === 'string' ? row.promo_code : undefined,
        deliveryFeeBDT: Number(row.delivery_fee_bdt || 0),
        totalBDT: Number(row.total_bdt || 0),
        createdAt: String(row.created_at || new Date().toISOString()),
      },
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
