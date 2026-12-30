import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  formatDualCalendarTimestamp,
  getBanglaMonthLengths,
  toBanglaDate,
} from '../src/lib/banglaDate';
import {
  computeOrderDiscounts,
  getProductColorOptions,
  isColorNotApplicable,
  isOrderRealizedPaidAndDelivered,
  type DiscountSettings,
  type Order,
  type PromoCode,
} from '../src/lib/commerce';
import { handleWorkerRequest } from './index';
import { buildOrderInvoicePdfBytes } from './pdfInvoice';
import type { WorkerEnv } from './supabaseAuth';

function makeEnv(overrides?: Partial<WorkerEnv>): WorkerEnv {
  return {
    ENVIRONMENT: 'production',
    ENABLE_MOCK_FALLBACK: 'false',
    SUPABASE_URL: 'https://sim.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    ALLOWED_ORIGINS: 'https://dpfashion.example',
    APP_URL: 'https://dpfashion.example',
    RATE_LIMITER: {
      limit: async () => ({ success: true }),
    },
    ...overrides,
  };
}

test('Phase 2: computeOrderDiscounts handles all 4 stackingMode values, sequential compounding, cap, offer exemptions & loyalty', () => {
  const promo15: PromoCode = {
    id: 'p1',
    code: 'EID15',
    descriptionBn: '',
    descriptionEn: '',
    discountPercent: 15,
    minOrderBDT: 500,
    startsAt: '2025-01-01T00:00:00.000Z',
    expiresAt: '2030-01-01T00:00:00.000Z',
    usedCount: 0,
    isActive: true,
  };

  const baseSettings: DiscountSettings = {
    enabled: true,
    stackingMode: 'stack',
    maxTotalDiscountBDT: 0,
    applyCategoryToOfferItems: false,
    allowPromoOnOfferItems: false,
    rules: [
      {
        id: 'r-cat',
        categoryId: 'cat-three-piece',
        type: 'percent',
        value: 10,
        isActive: true,
      },
    ],
  };

  const items = [
    {
      productId: 'prod-1',
      categoryId: 'cat-three-piece',
      unitPriceBDT: 2000,
      quantity: 1,
      isOfferItem: false,
    },
  ];

  // 1. stack: sequential compounding (10% of 2000 = 200, then 15% of 1800 = 270 -> 470!)
  const stacked = computeOrderDiscounts({
    items,
    discountSettings: baseSettings,
    promo: promo15,
    nowMs: Date.parse('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(stacked.categoryDiscountBDT, 200);
  assert.equal(stacked.promoDiscountBDT, 270);
  assert.equal(stacked.totalDiscountBDT, 470);
  assert.equal(stacked.discountCapApplied, false);

  // 2. best_only: promo 15% (300) beats category 10% (200)
  const bestOnly = computeOrderDiscounts({
    items,
    discountSettings: { ...baseSettings, stackingMode: 'best_only' },
    promo: promo15,
    nowMs: Date.parse('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(bestOnly.categoryDiscountBDT, 0);
  assert.equal(bestOnly.promoDiscountBDT, 300);
  assert.equal(bestOnly.totalDiscountBDT, 300);

  // 3. category_only: ignores promo when category applies
  const catOnly = computeOrderDiscounts({
    items,
    discountSettings: { ...baseSettings, stackingMode: 'category_only' },
    promo: promo15,
    nowMs: Date.parse('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(catOnly.categoryDiscountBDT, 200);
  assert.equal(catOnly.promoDiscountBDT, 0);
  assert.equal(catOnly.totalDiscountBDT, 200);

  // 4. promo_only: overrides category when promo is valid
  const promoOnly = computeOrderDiscounts({
    items,
    discountSettings: { ...baseSettings, stackingMode: 'promo_only' },
    promo: promo15,
    nowMs: Date.parse('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(promoOnly.categoryDiscountBDT, 0);
  assert.equal(promoOnly.promoDiscountBDT, 300);
  assert.equal(promoOnly.totalDiscountBDT, 300);

  // 5. maxTotalDiscountBDT proportional cap + loyalty on remaining subtotal
  const capped = computeOrderDiscounts({
    items,
    discountSettings: { ...baseSettings, maxTotalDiscountBDT: 300 },
    promo: promo15,
    nowMs: Date.parse('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(capped.discountCapApplied, true);
  assert.equal(capped.categoryDiscountBDT + capped.promoDiscountBDT, 300);
  assert.equal(capped.totalDiscountBDT, 300);

  // 6. loyaltyDiscountPercent applies on remaining subtotal after base discounts
  const withLoyalty = computeOrderDiscounts({
    items,
    discountSettings: baseSettings,
    promo: promo15,
    loyaltyDiscountPercent: 10, // 10% of (2000 - 470 = 1530) = 153
    nowMs: Date.parse('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(withLoyalty.baseTotalDiscountBDT, 470);
  assert.equal(withLoyalty.loyaltyDiscountBDT, 153);
  assert.equal(withLoyalty.totalDiscountBDT, 623);

  // 7. Offer item exemptions
  const offerItemRes = computeOrderDiscounts({
    items: [{ ...items[0], isOfferItem: true }],
    discountSettings: baseSettings,
    promo: promo15,
    nowMs: Date.parse('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(offerItemRes.totalDiscountBDT, 0);
});

test('Phase 2: isColorNotApplicable filters sentinels only and preserves valid colors/shades on all categories', () => {
  for (const blank of ['', '  ', 'n/a', 'N/A', 'na', 'none', 'None', 'প্রযোজ্য নয়', 'প্রযোজ্য নয়']) {
    assert.equal(isColorNotApplicable(blank), true, `Expected ${JSON.stringify(blank)} to be N/A`);
  }
  assert.equal(isColorNotApplicable('Crimson Rose'), false);
  assert.equal(isColorNotApplicable('Velvet Berry 04'), false);
  assert.equal(isColorNotApplicable('Emerald'), false);

  const opts = getProductColorOptions({
    categoryId: 'cat-cosmetics',
    colors: ['Ruby Matte', 'N/A', 'প্রযোজ্য নয়', 'Peach Nude'],
    variants: [],
    images: [],
  });
  assert.deepEqual(
    opts.map((o) => o.name),
    ['Ruby Matte', 'Peach Nude']
  );
});

test('Phase 2: isOrderRealizedPaidAndDelivered counts settled OR (delivered && verified) only', () => {
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'settled', paymentVerificationStatus: 'verified' }), true);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'settled', paymentVerificationStatus: 'pending_cod' }), true);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'delivered', paymentVerificationStatus: 'verified' }), true);

  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'delivered', paymentVerificationStatus: 'pending_cod' }), false);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'pending', paymentVerificationStatus: 'verified' }), false);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'confirmed', paymentVerificationStatus: 'verified' }), false);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'shipped', paymentVerificationStatus: 'verified' }), false);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'cancelled', paymentVerificationStatus: 'verified' }), false);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'returned_to_sender', paymentVerificationStatus: 'verified' }), false);
});

test('Phase 2: banglaDate implements Revised 2019 Bangladesh Bangla Calendar & Asia/Dhaka BST', () => {
  // Pohela Boishakh permanently April 14 in 2019 revision
  const pohela = toBanglaDate('2026-04-14T00:00:00.000Z');
  assert.equal(pohela.day, 1);
  assert.equal(pohela.monthEn, 'Boishakh');
  assert.equal(pohela.year, 1433);
  assert.equal(pohela.formattedEn, '1 Boishakh 1433 BS');

  // 2026-12-30T05:42:05Z -> 11:42:05 AM BST, 15 Poush 1433 BS
  const dual = formatDualCalendarTimestamp('2026-12-30T05:42:05.000Z');
  assert.equal(dual.gregorianDateEn, '30 December 2026');
  assert.equal(dual.bangla.formattedEn, '15 Poush 1433 BS');
  assert.equal(dual.dhakaTimeEn, '11:42:05 AM BST');

  // Falgun length: 30 days in Gregorian leap year (1430 BS -> Feb 2024), 29 otherwise (1432 BS -> Feb 2026)
  assert.equal(getBanglaMonthLengths(1430)[10], 30);
  assert.equal(getBanglaMonthLengths(1432)[10], 29);
});

test('Phase 2: workers/pdfInvoice.ts embeds exact original DP Fashion crest JPEG XObject, dual calendar, BST & split discounts', () => {
  const sampleOrder: Order = {
    id: 'ord-test',
    orderNumber: 'DP-2026-4455',
    invoiceNumber: 'INV-DP-2026-4455',
    customerName: 'Fatema Akter',
    customerPhone: '01711223344',
    customerEmail: 'fatema@example.com',
    address: 'House 12, Road 5, Dhanmondi',
    city: 'Dhaka',
    shippingZone: 'dhaka',
    items: [
      {
        productId: 'prod-1',
        variantId: 'v-1',
        titleBn: 'জর্জেট থ্রি-পিস',
        titleEn: 'Georgette Three-Piece',
        variantLabel: 'Unstitched',
        color: 'Emerald',
        sku: 'DP-GEO-01',
        unitPriceBDT: 2500,
        quantity: 2,
      },
    ],
    subtotalBDT: 5000,
    categoryDiscountBDT: 500,
    promoDiscountBDT: 400,
    loyaltyDiscountPercent: 10,
    loyaltyDiscountBDT: 100,
    discountBDT: 1000,
    discountCapApplied: true,
    promoCode: 'EID10',
    deliveryFeeBDT: 0,
    totalBDT: 4000,
    paymentMethod: 'cod',
    paymentVerificationStatus: 'pending_cod',
    status: 'delivered',
    createdAt: '2026-12-30T05:42:05.000Z',
  };

  const bytes = buildOrderInvoicePdfBytes(sampleOrder, { brandName: 'DP Fashion' });
  const text = new TextDecoder('latin1').decode(bytes);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.includes('/Subtype /Image'));
  assert.ok(text.includes('/Filter /DCTDecode'));
  assert.ok(text.includes('/Width 1024 /Height 1024'));
  assert.ok(text.includes('30 December 2026'));
  assert.ok(text.includes('15 Poush 1433 BS'));
  assert.ok(text.includes('11:42:05 AM BST'));
  assert.ok(text.includes('Category Discount:'));
  assert.ok(text.includes('Promo Discount \\(EID10\\):'));
  assert.ok(text.includes('Loyalty Reward \\(10%\\):'));
  assert.ok(text.includes('Total Discount \\(Max Cap Applied\\):'));
  assert.ok(!text.includes('0.71 0.24 0.20 rg 276 742 18 22 re f'), 'Must not draw fake vector monogram rectangles');
  assert.ok(bytes.length > 274_221, 'Must embed the full original 274KB JPEG crest logo');
});

test('Phase 2: POST /api/customer/loyalty/redeem enforces auth, realized spend, atomic single-use guard & cycle reset', async () => {
  const unauthRes = await handleWorkerRequest(
    new Request('https://dpfashion.example/api/customer/loyalty/redeem', { method: 'POST' }),
    makeEnv()
  );
  assert.equal(unauthRes.status, 401);

  const originalFetch = globalThis.fetch;
  let capturedPatchUrl = '';
  let capturedPatchBody: Record<string, unknown> | null = null;
  let currentVoucherPct = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const u = new URL(urlStr);
    if (u.pathname.endsWith('/auth/v1/user')) {
      return Response.json({ id: 'cust-uid-1', email: 'buyer@example.com' });
    }
    if (u.pathname.endsWith('/rest/v1/site_settings')) {
      return Response.json([
        {
          key: 'public',
          value: {
            cms: {
              loyaltySettings: {
                enabled: true,
                tiers: [
                  { nameEn: 'Silver', minSpendBDT: 3000, discountPercent: 5 },
                  { nameEn: 'Gold', minSpendBDT: 8000, discountPercent: 10 },
                ],
              },
            },
          },
        },
      ]);
    }
    if (u.pathname.endsWith('/rest/v1/customers') && (init?.method || 'GET') === 'GET') {
      return Response.json([
        {
          uid: 'cust-uid-1',
          active_loyalty_discount_percent: currentVoucherPct,
          loyalty_reset_at: '2026-12-01T00:00:00.000Z',
        },
      ]);
    }
    if (u.pathname.endsWith('/rest/v1/orders')) {
      return Response.json([
        { status: 'settled', payment_verification_status: 'verified', total_bdt: 4000, created_at: '2026-12-10T00:00:00.000Z' },
        // Unsettled COD delivered MUST NOT count toward Gold tier (8000)!
        { status: 'delivered', payment_verification_status: 'pending_cod', total_bdt: 5000, created_at: '2026-12-12T00:00:00.000Z' },
        { status: 'confirmed', payment_verification_status: 'verified', total_bdt: 6000, created_at: '2026-12-15T00:00:00.000Z' },
      ]);
    }
    if (u.pathname.endsWith('/rest/v1/customers') && init?.method === 'PATCH') {
      capturedPatchUrl = urlStr;
      capturedPatchBody = JSON.parse(String(init.body || '{}')) as Record<string, unknown>;
      currentVoucherPct = Number(capturedPatchBody.active_loyalty_discount_percent || 0);
      return Response.json([{ uid: 'cust-uid-1', active_loyalty_discount_percent: currentVoucherPct }]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const okRes = await handleWorkerRequest(
      new Request('https://dpfashion.example/api/customer/loyalty/redeem', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-jwt' },
      }),
      makeEnv()
    );
    assert.equal(okRes.status, 200);
    const data = (await okRes.json()) as Record<string, unknown>;
    assert.equal(data.activeLoyaltyDiscountPercent, 5, 'Only realized settled 4000 counts -> Silver 5%, not Gold 10%');
    assert.equal(data.realizedSpendBDT, 4000);
    assert.ok(capturedPatchUrl.includes('active_loyalty_discount_percent=eq.0'));
    assert.ok(Boolean((capturedPatchBody as Record<string, unknown> | null)?.loyalty_reset_at));

    const conflictRes = await handleWorkerRequest(
      new Request('https://dpfashion.example/api/customer/loyalty/redeem', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-jwt' },
      }),
      makeEnv()
    );
    assert.equal(conflictRes.status, 409);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Phase 2: POST /api/admin/products blocks duplicate (!id) in same category & GET /api/admin/system-logs?category=errors aggregates all 4 tables', async () => {
  const originalFetch = globalThis.fetch;
  const queriedUrls: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    queriedUrls.push(urlStr);
    const u = new URL(urlStr);
    if (u.pathname.endsWith('/auth/v1/user')) {
      return Response.json({ id: 'admin-p2-uid', email: 'super@dpfashion.example' });
    }
    if (u.pathname.endsWith('/rest/v1/admins')) {
      return Response.json([{ uid: 'admin-p2-uid', role: 'super_admin' }]);
    }
    if (u.pathname.endsWith('/rest/v1/products')) {
      return Response.json([
        { id: 'existing-prod-1', slug: 'emerald-georgette', title_en: 'Emerald Georgette', title_bn: 'এমেরাল্ড জর্জেট' },
      ]);
    }
    if (u.pathname.endsWith('/rest/v1/system_logs')) {
      return Response.json([{ id: 's1', category: 'system', level: 'error', direction: 'internal', event: 'boom', message: 'sys err', created_at: '2026-12-30T01:00:00Z' }]);
    }
    if (u.pathname.endsWith('/rest/v1/payment_transactions')) {
      return Response.json([{ id: 'p1', status: 'failed', gateway: 'sslcommerz', amount_bdt: 1200, created_at: '2026-12-30T02:00:00Z' }]);
    }
    if (u.pathname.endsWith('/rest/v1/email_logs')) {
      return Response.json([{ id: 'e1', status: 'failed', recipient: 'x@y.com', created_at: '2026-12-30T03:00:00Z' }]);
    }
    if (u.pathname.endsWith('/rest/v1/sms_logs')) {
      return Response.json([{ id: 'm1', status: 'failed', phone: '01700000000', created_at: '2026-12-30T04:00:00Z' }]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const dupRes = await handleWorkerRequest(
      new Request('https://dpfashion.example/api/admin/products', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-dup-token',
        },
        body: JSON.stringify({
          categoryId: 'cat-three-piece',
          titleEn: 'Emerald Georgette',
          titleBn: 'এমেরাল্ড জর্জেট',
          priceBDT: 2500,
        }),
      }),
      makeEnv()
    );
    assert.equal(dupRes.status, 409);

    const errLogsRes = await handleWorkerRequest(
      new Request('https://dpfashion.example/api/admin/system-logs?category=errors', {
        headers: { Authorization: 'Bearer admin-dup-token' },
      }),
      makeEnv()
    );
    assert.equal(errLogsRes.status, 200);
    const body = (await errLogsRes.json()) as { ok: boolean; logs: Array<{ source: string }> };
    const sources = new Set(body.logs.map((l) => l.source));
    assert.ok(sources.has('system_logs'));
    assert.ok(sources.has('payment_transactions'));
    assert.ok(sources.has('email_logs'));
    assert.ok(sources.has('sms_logs'));
    assert.ok(queriedUrls.some((u) => u.includes('/rest/v1/system_logs') && u.includes('level=in.(error,warn)')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Phase 2: Turnstile fast 1st-click checkout configuration in client components', () => {
  const widgetSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TurnstileWidget.tsx'), 'utf8');
  assert.ok(widgetSrc.includes('export function preloadTurnstileScript()'));
  assert.ok(widgetSrc.includes('const MAX_AUTO_RETRIES = 0;'));
  assert.ok(widgetSrc.includes('const SCRIPT_TIMEOUT_MS = 4500;'));
  assert.ok(widgetSrc.includes('const VERIFY_TIMEOUT_MS = 5000;'));
  assert.ok(widgetSrc.includes("retry: 'never'"));
  assert.ok(widgetSrc.includes("'refresh-timeout': 'manual'"));

  const cartSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CartDrawer.tsx'), 'utf8');
  assert.ok(cartSrc.includes('preloadTurnstileScript()'));

  const checkoutSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CheckoutModal.tsx'), 'utf8');
  assert.ok(checkoutSrc.includes('formOpenedAtRef'));
  assert.ok(checkoutSrc.includes('preloadTurnstileScript()'));
  assert.ok(checkoutSrc.includes('stalledWhileLoading'));
  assert.ok(checkoutSrc.includes('elapsedMs >= 1500'));
});
