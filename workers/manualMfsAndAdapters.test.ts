import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canDispatchOrderWithPayment,
  directMerchantAdapter,
  getPaymentAdaptersHealth,
  resolvePaymentAdapter,
} from './payments';
import { decodeAndValidateBase64Image } from './mediaPipeline';
import { handleOrderPlace } from './ordersApi';
import { handleWorkerRequest } from './index';
import type { WorkerEnv } from './supabaseAuth';

const VALID_1X1_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function makeProdEnv(overrides?: Partial<WorkerEnv>): WorkerEnv {
  return {
    ENVIRONMENT: 'production',
    ENABLE_MOCK_FALLBACK: 'false',
    SUPABASE_URL: 'https://sim.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    ALLOWED_ORIGINS: 'https://dpfashion.com',
    APP_URL: 'https://dpfashion.com',
    TURNSTILE_SECRET_KEY: 'turnstile-secret',
    RATE_LIMITER: {
      limit: async () => ({ success: true }),
    },
    ...overrides,
  };
}

function makePlaceOrderPayload(overrides?: Record<string, unknown>) {
  return {
    customerName: 'Nadia Rahman',
    customerPhone: '01711223344',
    customerEmail: 'nadia@example.com',
    address: 'House 14, Road 7, Banani',
    city: 'Dhaka',
    shippingZone: 'dhaka',
    paymentMethod: 'bkash',
    paymentReference: 'TRX8A412K9X',
    turnstileToken: 'turnstile-ok',
    items: [
      {
        productId: 'prod-1',
        variantId: 'v-1',
        quantity: 1,
      },
    ],
    ...overrides,
  };
}

test('payment adapters: isolates COD, Manual MFS, SSLCommerz, and disables Direct Merchant API', async () => {
  const env = makeProdEnv();
  const cod = resolvePaymentAdapter('cod');
  const mfs = resolvePaymentAdapter('bkash');
  const sslcz = resolvePaymentAdapter('card');

  assert.equal(cod.id, 'cod');
  assert.equal(cod.getAvailability(env).enabledInCheckout, true);
  assert.equal(mfs.id, 'manual_mfs');
  assert.equal(mfs.getAvailability(env).enabledInCheckout, true);
  assert.equal(sslcz.id, 'sslcommerz');
  assert.equal(directMerchantAdapter.id, 'direct_merchant_api');
  assert.equal(directMerchantAdapter.getAvailability(env).enabledInCheckout, false);

  const directInit = await directMerchantAdapter.initiatePayment({
    order: {
      id: 'ord-1',
      orderNumber: 'DP-2026-10001',
      customerName: 'Test',
      customerPhone: '01711223344',
      address: 'Dhaka',
      city: 'Dhaka',
      shippingZone: 'dhaka',
      items: [],
      subtotalBDT: 1000,
      deliveryFeeBDT: 70,
      totalBDT: 1070,
      paymentMethod: 'bkash',
      status: 'pending',
      createdAt: new Date().toISOString(),
    },
    appOrigin: 'https://dpfashion.com',
    env,
  });
  assert.equal(directInit.ok, false);
  assert.equal(directInit.adapterId, 'direct_merchant_api');

  const health = getPaymentAdaptersHealth(env);
  assert.equal(health.cod.enabledInCheckout, true);
  assert.equal(health.manualMfs.enabledInCheckout, true);
  assert.equal(health.directMerchantApi.enabledInCheckout, false);
  assert.equal(health.directMerchantApi.mode, 'disabled_skeleton');
});

test('dispatch gate: blocks MFS and card orders from shipped/delivered until verified paid', () => {
  const blockedBkash = canDispatchOrderWithPayment({
    paymentMethod: 'bkash',
    paymentVerificationStatus: 'manual_unverified',
    targetStatus: 'shipped',
  });
  assert.equal(blockedBkash.allowed, false);

  const blockedNagad = canDispatchOrderWithPayment({
    paymentMethod: 'nagad',
    paymentVerificationStatus: 'failed',
    targetStatus: 'delivered',
  });
  assert.equal(blockedNagad.allowed, false);

  const allowedConfirmPendingMfs = canDispatchOrderWithPayment({
    paymentMethod: 'rocket',
    paymentVerificationStatus: 'manual_unverified',
    targetStatus: 'confirmed',
  });
  assert.equal(allowedConfirmPendingMfs.allowed, true);

  const allowedVerifiedShip = canDispatchOrderWithPayment({
    paymentMethod: 'bkash',
    paymentVerificationStatus: 'verified',
    targetStatus: 'shipped',
  });
  assert.equal(allowedVerifiedShip.allowed, true);

  const allowedCodShip = canDispatchOrderWithPayment({
    paymentMethod: 'cod',
    paymentVerificationStatus: 'pending_cod',
    targetStatus: 'shipped',
  });
  assert.equal(allowedCodShip.allowed, true);
});

test('mediaPipeline: rejects spoofed SVG/HTML and invalid image data URLs', () => {
  const svgSpoof = `data:image/png;base64,${Buffer.from('<svg onload="alert(1)"></svg>').toString('base64')}`;
  const svgRes = decodeAndValidateBase64Image(svgSpoof);
  assert.equal(svgRes.ok, false);

  const htmlSpoof = `data:image/jpeg;base64,${Buffer.from('<!doctype html><script>alert(1)</script>').toString('base64')}`;
  const htmlRes = decodeAndValidateBase64Image(htmlSpoof);
  assert.equal(htmlRes.ok, false);

  const validRes = decodeAndValidateBase64Image(VALID_1X1_PNG_DATA_URL);
  assert.equal(validRes.ok, true);
  if (validRes.ok) {
    assert.equal(validRes.sig.mimeType, 'image/png');
    assert.equal(validRes.sig.width, 1);
    assert.equal(validRes.sig.height, 1);
  }
});

test('handleOrderPlace: rejects spoofed receipt screenshot before RPC & supports optional proof upload', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body?: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method || 'GET';
    const bodyText = typeof init?.body === 'string' ? init.body : undefined;
    calls.push({ url, method, body: bodyText });

    if (url.includes('turnstile/v0/siteverify')) {
      return Response.json({ success: true });
    }
    if (url.includes('/rest/v1/products?')) {
      return Response.json([
        {
          id: 'prod-1',
          category_id: 'cat-georgette',
          title_en: 'Noor-e-Zar Three Piece',
          price_bdt: 4650,
          variants: [{ id: 'v-1', labelEn: 'Standard', priceDeltaBDT: 0, stock: 5 }],
          is_active: true,
        },
      ]);
    }
    if (url.includes('/rest/v1/categories?')) {
      return Response.json([{ id: 'cat-georgette', parent_id: null }]);
    }
    if (url.includes('/rest/v1/site_settings?')) {
      return Response.json([{ key: 'public', value: { cms: { dhakaDeliveryFee: 70 } } }]);
    }
    if (url.includes('/rest/v1/rpc/place_order_atomic')) {
      return Response.json({
        id: 'ord-live-1',
        orderNumber: 'DP-2026-55001',
        customerName: 'Nadia Rahman',
        customerPhone: '01711223344',
        address: 'House 14, Road 7, Banani',
        city: 'Dhaka',
        shippingZone: 'dhaka',
        items: [
          {
            productId: 'prod-1',
            variantId: 'v-1',
            titleBn: 'নূর-ই-যার',
            titleEn: 'Noor-e-Zar Three Piece',
            variantLabel: 'Standard',
            sku: 'DP-101',
            unitPriceBDT: 4650,
            quantity: 1,
          },
        ],
        subtotalBDT: 4650,
        deliveryFeeBDT: 70,
        totalBDT: 4720,
        paymentMethod: 'bkash',
        paymentReference: 'TRX8A412K9X',
        paymentVerificationStatus: 'manual_unverified',
        status: 'pending',
        createdAt: '2026-12-18T10:00:00.000Z',
      });
    }
    if (url.includes('/storage/v1/object/order-payment-proofs/')) {
      assert.equal(url.includes('/public/'), false, 'Proof upload must never use public bucket path');
      return Response.json({ Key: 'order-payment-proofs/guest/DP-2026-55001/proof.png' });
    }
    if (url.includes('/rest/v1/orders?') && method === 'PATCH') {
      return new Response(null, { status: 204 });
    }
    if (url.includes('/rest/v1/email_logs')) {
      return Response.json([]);
    }
    return Response.json({});
  }) as typeof fetch;

  try {
    // 1. Spoofed SVG screenshot rejected cleanly with 400 BEFORE place_order_atomic
    const badSvgDataUrl = `data:image/png;base64,${Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64')}`;
    const badReq = new Request('https://dpfashion.com/api/orders/place', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makePlaceOrderPayload({ paymentProofDataUrl: badSvgDataUrl })),
    });
    const badRes = await handleOrderPlace(badReq, makeProdEnv(), '203.0.113.10');
    assert.equal(badRes.status, 400);
    assert.equal(
      calls.some((c) => c.url.includes('place_order_atomic')),
      false,
      'place_order_atomic must not run when proof image is invalid'
    );

    calls.length = 0;

    // 2. Valid Manual MFS checkout WITHOUT screenshot succeeds
    const noProofReq = new Request('https://dpfashion.com/api/orders/place', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makePlaceOrderPayload()),
    });
    const noProofRes = await handleOrderPlace(noProofReq, makeProdEnv(), '203.0.113.10');
    assert.equal(noProofRes.status, 201);
    const noProofJson = (await noProofRes.json()) as {
      ok?: boolean;
      order?: { orderNumber?: string; paymentProofPath?: string };
    };
    assert.equal(noProofJson.ok, true);
    assert.equal(noProofJson.order?.orderNumber, 'DP-2026-55001');
    assert.equal(noProofJson.order?.paymentProofPath, undefined);
    assert.equal(
      calls.some((c) => c.url.includes('/storage/v1/object/order-payment-proofs/')),
      false
    );

    calls.length = 0;

    // 3. Valid Manual MFS checkout WITH PNG screenshot uploads to private bucket and saves path
    const withProofReq = new Request('https://dpfashion.com/api/orders/place', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makePlaceOrderPayload({ paymentProofDataUrl: VALID_1X1_PNG_DATA_URL })),
    });
    const withProofRes = await handleOrderPlace(withProofReq, makeProdEnv(), '203.0.113.10');
    assert.equal(withProofRes.status, 201);
    const withProofJson = (await withProofRes.json()) as {
      ok?: boolean;
      order?: { paymentProofPath?: string };
    };
    assert.equal(withProofJson.ok, true);
    assert.match(withProofJson.order?.paymentProofPath || '', /^(guest|customers\/[^/]+)\/DP-2026-55001\/.+\.png$/);
    assert.equal(
      calls.some((c) => c.url.includes('/storage/v1/object/order-payment-proofs/')),
      true
    );
    assert.equal(
      calls.some((c) => c.url.includes('/rest/v1/orders?') && c.method === 'PATCH'),
      true
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('admin status API & authenticated proof viewer enforce dispatch gate and access control', async () => {
  const originalFetch = globalThis.fetch;
  const patchBodies: Array<Record<string, unknown>> = [];
  const samplePngBytes = Buffer.from(VALID_1X1_PNG_DATA_URL.split(',')[1], 'base64');

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method || 'GET';

    if (url.includes('/auth/v1/user')) {
      return Response.json({
        id: 'admin-uid-1',
        email: 'ops@dpfashion.com',
        email_confirmed_at: '2026-12-01T00:00:00.000Z',
      });
    }
    if (url.includes('/rest/v1/admins?')) {
      return Response.json([{ uid: 'admin-uid-1', role: 'super_admin' }]);
    }
    if (url.includes('/rest/v1/orders?') && method === 'GET') {
      return Response.json([
        {
          id: 'ord-live-1',
          order_number: 'DP-2026-55001',
          customer_uid: null,
          customer_name: 'Nadia Rahman',
          customer_phone: '01711223344',
          address: 'Banani',
          city: 'Dhaka',
          shipping_zone: 'dhaka',
          items: [],
          subtotal_bdt: 4650,
          discount_bdt: 0,
          delivery_fee_bdt: 70,
          total_bdt: 4720,
          payment_method: 'bkash',
          payment_reference: 'TRX8A412K9X',
          payment_proof_path: 'orders/DP-2026-55001/proof-123.png',
          payment_verification_status: 'manual_unverified',
          status: 'pending',
          created_at: '2026-12-18T10:00:00.000Z',
        },
      ]);
    }
    if (url.includes('/rest/v1/orders?') && method === 'PATCH') {
      if (typeof init?.body === 'string') {
        patchBodies.push(JSON.parse(init.body) as Record<string, unknown>);
      }
      return new Response(null, { status: 204 });
    }
    if (url.includes('/rest/v1/order_tracking?') && method === 'PATCH') {
      return new Response(null, { status: 204 });
    }
    if (url.includes('/rest/v1/email_logs')) {
      return Response.json([]);
    }
    if (url.includes('/storage/v1/object/authenticated/order-payment-proofs/')) {
      return new Response(samplePngBytes, {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    }
    return Response.json({});
  }) as typeof fetch;

  try {
    // 1. Admin cannot mark unverified bKash order as shipped -> 400
    const blockedRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/orders/status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer live-admin-jwt',
        },
        body: JSON.stringify({
          orderId: 'ord-live-1',
          orderNumber: 'DP-2026-55001',
          status: 'shipped',
        }),
      }),
      makeProdEnv()
    );
    assert.equal(blockedRes.status, 400);

    // 2. Admin can verify paid + mark shipped in same verified transition, capturing verifier audit fields
    const okRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/orders/status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer live-admin-jwt',
        },
        body: JSON.stringify({
          orderId: 'ord-live-1',
          orderNumber: 'DP-2026-55001',
          status: 'shipped',
          paymentVerificationStatus: 'verified',
        }),
      }),
      makeProdEnv()
    );
    assert.equal(okRes.status, 200);
    assert.equal(patchBodies.length, 1);
    assert.equal(patchBodies[0].payment_verification_status, 'verified');
    assert.equal(patchBodies[0].payment_verified_by, 'ops@dpfashion.com');
    assert.equal(typeof patchBodies[0].payment_verified_at, 'string');
    assert.equal(patchBodies[0].payment_rejection_reason, null);

    // 3. Admin proof viewer streams authenticated private image with no-store & nosniff
    const adminProofRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/orders/DP-2026-55001/payment-proof', {
        method: 'GET',
        headers: { Authorization: 'Bearer live-admin-jwt' },
      }),
      makeProdEnv()
    );
    assert.equal(adminProofRes.status, 200);
    assert.equal(adminProofRes.headers.get('Content-Type'), 'image/png');
    assert.equal(adminProofRes.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(adminProofRes.headers.get('X-Content-Type-Options'), 'nosniff');

    // 4. Customer proof viewer rejects mismatched phone and allows matching phone
    const wrongPhoneRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/orders/payment-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber: 'DP-2026-55001', phone: '01999999999' }),
      }),
      makeProdEnv()
    );
    assert.equal(wrongPhoneRes.status, 403);

    const matchingPhoneRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/orders/payment-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber: 'DP-2026-55001', phone: '+8801711223344' }),
      }),
      makeProdEnv()
    );
    assert.equal(matchingPhoneRes.status, 200);
    assert.equal(matchingPhoneRes.headers.get('Content-Type'), 'image/png');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
