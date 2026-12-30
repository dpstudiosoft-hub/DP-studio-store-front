import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { handleAdminMutationOrQuery } from './adminApi';
import { resolveWorkerEnvWithSupabase } from './configResolver';
import { handleWorkerRequest } from './index';
import { cleanAlertRecipients, formatOrderAlertMessage } from './orderNotifications';
import { getBkashConfigStatus, handleBkashCallback } from './payments/bkash';
import { getNagadConfigStatus, handleNagadCallback } from './payments/nagad';
import { getRocketConfigStatus, handleRocketCallback } from './payments/rocket';
import { getSmsConfigStatus, normalizeBangladeshPhone, renderOrderSmsText } from './smsService';
import type { Order } from '../src/lib/commerce';
import { publishAppError, subscribeAppErrors } from '../src/lib/errorReporter';
import {
  assessVideoCompressionAdvice,
  computeColorDistance,
  computeScaledDimensions,
  formatBytesCompact,
} from '../src/lib/mediaCompression';
import {
  computeCustomerRisk,
  isOrderReturnOrFailed,
  isOrderSpecificallyReturned,
  isOrderSuccessful,
  normalizeCustomerRiskKey,
  shouldRouteOrderToReview,
} from '../src/lib/riskEngine';
import {
  buildTypographyRuntimeCss,
  BUILTIN_FONT_PRESETS,
  DEFAULT_TYPOGRAPHY_ROLES,
  isSafeFontUrl,
  sanitizeFontFamilyName,
} from '../src/lib/typography';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

function sampleOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord-test-1',
    orderNumber: 'DP-100999',
    customerUid: null,
    customerName: 'Samira Rahman',
    customerPhone: '01711223344',
    customerEmail: 'samira@example.com',
    address: 'House 12, Road 4, Dhanmondi',
    city: 'Dhaka',
    shippingZone: 'dhaka',
    items: [
      {
        productId: 'prod-1',
        variantId: 'v-1',
        titleBn: 'জর্জেট থ্রি-পিস',
        titleEn: 'Royal Georgette 3-Piece',
        variantLabel: 'Unstitched',
        sku: 'DP-TEST-1',
        unitPriceBDT: 2800,
        quantity: 1,
      },
    ],
    subtotalBDT: 2800,
    discountBDT: 0,
    deliveryFeeBDT: 70,
    totalBDT: 2870,
    paymentMethod: 'bkash',
    paymentVerificationStatus: 'awaiting_gateway',
    status: 'pending',
    createdAt: '2026-12-30T10:00:00.000Z',
    ...overrides,
  };
}

test('Missing CMS 1: typography.ts supports all 5 roles, safe sanitization, and legacy fallback CSS', () => {
  assert.equal(DEFAULT_TYPOGRAPHY_ROLES.length, 5);
  assert.ok(BUILTIN_FONT_PRESETS.length >= 6);
  assert.equal(sanitizeFontFamilyName("Playfair'; alert(1)//"), 'Playfair alert(1)//');
  assert.equal(isSafeFontUrl('https://fonts.googleapis.com/css2?family=Galada&display=swap'), true);
  assert.equal(isSafeFontUrl('http://127.0.0.1/evil.woff2'), false);
  assert.equal(isSafeFontUrl('javascript:alert(1)'), false);

  const css = buildTypographyRuntimeCss({
    logo: { familyName: 'Cormorant Garamond', languageScope: 'en' },
    nav: { familyName: 'Plus Jakarta Sans', languageScope: 'both' },
    product: { familyName: 'Hind Siliguri', languageScope: 'bn' },
  });
  assert.ok(css.includes('html[lang="en"] .dp-logo-wordmark'));
  assert.ok(css.includes('.dp-nav-link'));
  assert.ok(css.includes('html[lang="bn"] .dp-product-title'));

  const legacyCss = buildTypographyRuntimeCss(undefined, {
    headingFontFamily: 'CustomSerif',
    headingFontUrl: '/uploads/fonts/custom.woff2',
  });
  assert.ok(legacyCss.includes("@font-face { font-family: 'CustomSerif'"));
});

test('Missing CMS 2: riskEngine.ts uses dp_* storage keys and accurately computes yellow/red/green risk', () => {
  const riskSrc = read('src/lib/riskEngine.ts');
  assert.ok(riskSrc.includes('dp_customer_risk_flags_v1'));
  assert.ok(riskSrc.includes('dp_order_review_decisions_v1'));

  const key = normalizeCustomerRiskKey('+880 1711-223344');
  assert.equal(key, 'phone:01711223344');
  const orderOk = sampleOrder({ status: 'settled' });
  const orderRet1 = sampleOrder({ id: 'o2', status: 'returned_to_sender' });
  const orderRet2 = sampleOrder({ id: 'o3', status: 'returned_to_sender' });
  assert.equal(isOrderSuccessful(orderOk), true);
  assert.equal(isOrderReturnOrFailed(orderRet1), true);
  assert.equal(isOrderSpecificallyReturned(orderRet2), true);

  const autoYellow = computeCustomerRisk([orderOk, orderRet1, orderRet2], key, {});
  assert.equal(autoYellow.effectiveFlag, 'yellow');
  assert.equal(autoYellow.returnedOrders, 2);
  assert.equal(shouldRouteOrderToReview(sampleOrder(), [orderOk, orderRet1, orderRet2], {}), true);

  const manualRed = computeCustomerRisk([orderOk], key, {
    [key]: {
      customerKey: key,
      flag: 'red',
      updatedAt: '2026-12-30T10:00:00.000Z',
    },
  });
  assert.equal(manualRed.effectiveFlag, 'red');
  assert.equal(
    shouldRouteOrderToReview(sampleOrder(), [orderOk], {
      [key]: {
        customerKey: key,
        flag: 'red',
        updatedAt: '2026-12-30T10:00:00.000Z',
      },
    }),
    true
  );
});

test('Missing CMS 3: mediaCompression.ts & errorReporter.ts utilities work cleanly', () => {
  assert.equal(formatBytesCompact(1536), '2 KB');
  assert.deepEqual(computeScaledDimensions(2800, 1400, 1400), { width: 1400, height: 700 });
  assert.equal(computeColorDistance([255, 255, 255], [255, 255, 255]), 0);
  const bigVideo = assessVideoCompressionAdvice({
    name: 'clip.mp4',
    size: 16 * 1024 * 1024,
    type: 'video/mp4',
  });
  assert.equal(bigVideo.level, 'error');

  const received: string[] = [];
  const unsub = subscribeAppErrors((err) => {
    if (err) received.push(err.message);
  });
  publishAppError('Sample error alert', 'test');
  unsub();
  assert.deepEqual(received, ['Sample error alert']);
});

test('Missing CMS 4: Admin CMS tabs, AdminCatalogBoxFlow, AdminTypographyCard, video upload, and hidden layout engine', () => {
  const portal = read('src/components/AdminPortal.tsx');
  const boxFlow = read('src/components/admin/AdminCatalogBoxFlow.tsx');
  const typoCard = read('src/components/admin/AdminTypographyCard.tsx');

  // Guardrail: layout preset engine stays hidden
  const layoutIdx = portal.indexOf('Layout Version Selection UI hidden');
  assert.ok(layoutIdx > -1);
  assert.ok(portal.slice(layoutIdx, layoutIdx + 200).includes('className="hidden"'));

  // Sticky Tab 04 preview/save + Tab 05 AdminCatalogBoxFlow + showcase video + red exclusion
  assert.ok(portal.includes("form=\"admin-cms-editor-form\""));
  assert.ok(portal.includes('<AdminTypographyCard'));
  assert.ok(portal.includes('<AdminCatalogBoxFlow'));
  assert.ok(portal.includes('handleUploadProductVideo'));
  assert.ok(portal.includes("isolatedReviewOrdersCount"));

  // BoxFlow covers direct products bucket & cascade delete trigger
  assert.ok(boxFlow.includes('__none__'));
  assert.ok(boxFlow.includes('Delete subcategory & products inside'));
  assert.ok(typoCard.includes('Confirm &amp; Stage') && typoCard.includes('Cancel'));

  // Guardrail: zero foreign brand leakage
  for (const file of [
    'src/lib/typography.ts',
    'src/lib/riskEngine.ts',
    'src/lib/mediaCompression.ts',
    'src/lib/errorReporter.ts',
    'src/components/admin/AdminCatalogBoxFlow.tsx',
    'src/components/admin/AdminTypographyCard.tsx',
    'src/components/BrowserPermissionsPrompt.tsx',
    'src/components/CategoryIcon.tsx',
    'src/components/VariableFontLogo.tsx',
  ]) {
    const content = read(file).toLowerCase();
    assert.equal(content.includes('appx'), false, `${file} must not reference Appx`);
    assert.equal(content.includes('mahmud'), false, `${file} must not reference foreign brand names`);
  }
});

test('Missing CMS 5: workers smsService, orderNotifications, and configResolver behave safely', () => {
  assert.equal(normalizeBangladeshPhone('01711-223344'), '+8801711223344');
  assert.equal(normalizeBangladeshPhone('8801812345678'), '+8801812345678');
  assert.equal(getSmsConfigStatus({}).configured, false);
  const msg = renderOrderSmsText('order_placed', sampleOrder());
  assert.ok(msg.includes('DP Fashion: Order DP-100999 received'));

  assert.deepEqual(cleanAlertRecipients('a@x.com, a@x.com\n+8801711'), ['a@x.com', '+8801711']);
  const alertText = formatOrderAlertMessage(sampleOrder());
  assert.ok(alertText.includes('DP-100999') && alertText.includes('Royal Georgette 3-Piece'));

  assert.equal(typeof resolveWorkerEnvWithSupabase, 'function');
  assert.equal(getBkashConfigStatus({}).configured, false);
  assert.equal(getNagadConfigStatus({}).configured, false);
  assert.equal(getRocketConfigStatus({}).configured, false);
});

test('Missing CMS 6: Direct gateway callbacks reject missing credentials cleanly and redirect to canonical /track', async () => {
  for (const [handler, pathUrl] of [
    [handleBkashCallback, 'https://dp-studio-store-front.dpstudio-soft.workers.dev/api/payments/bkash/callback?status=cancel'],
    [handleNagadCallback, 'https://dp-studio-store-front.dpstudio-soft.workers.dev/api/payments/nagad/callback?status=cancel'],
    [handleRocketCallback, 'https://dp-studio-store-front.dpstudio-soft.workers.dev/api/payments/rocket/callback?status=cancel'],
  ] as const) {
    const res = await handler(new Request(pathUrl), {});
    assert.equal(res.status, 302);
    const loc = res.headers.get('Location') || '';
    assert.ok(loc.startsWith('https://dp-studio-store-front.dpstudio-soft.workers.dev/track'));
    assert.ok(loc.includes('payment=cancelled'));
  }

  // Verify worker router wires all 3 callback URLs
  const workerRes = await handleWorkerRequest(
    new Request('https://dp-studio-store-front.dpstudio-soft.workers.dev/api/payments/bkash/callback?status=cancel'),
    { ENVIRONMENT: 'production', ENABLE_MOCK_FALLBACK: 'false' }
  );
  assert.equal(workerRes.status, 302);
});

test('Missing CMS 7: Admin payment ledger, verify & refund routes enforce Super Admin RBAC strictly', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.toString());
    if (url.pathname === '/auth/v1/user') {
      const auth = new Headers(init?.headers).get('Authorization') || '';
      const uid = auth.includes('regular-admin') ? 'admin-uid-2' : 'super-uid-1';
      return new Response(
        JSON.stringify({ id: uid, email: `${uid}@dpfashion.test`, email_confirmed_at: '2026-01-01T00:00:00Z' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname === '/rest/v1/admins') {
      const query = url.searchParams.get('uid') || '';
      const role = query.includes('admin-uid-2') ? 'admin' : 'super_admin';
      return new Response(JSON.stringify([{ uid: role === 'admin' ? 'admin-uid-2' : 'super-uid-1', role, email: 'a@b.c' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/rest/v1/payment_transactions') {
      return new Response(
        JSON.stringify([
          {
            id: 'ptx-1',
            tran_id: 'TX-1001',
            order_id: 'ord-1',
            order_number: 'DP-1001',
            gateway: 'bkash',
            amount_bdt: 2800,
            currency: 'BDT',
            status: 'initiated',
            created_at: '2026-12-30T10:00:00Z',
            updated_at: '2026-12-30T10:00:00Z',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname === '/rest/v1/orders') {
      return new Response(
        JSON.stringify([
          {
            id: 'ord-1',
            order_number: 'DP-1001',
            total_bdt: 2800,
            payment_gateway: 'sslcommerz',
            payment_verification_status: 'awaiting_gateway',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  try {
    const env = {
      SUPABASE_URL: 'https://demo.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-key',
    };

    // Regular admin -> 403 Forbidden
    const forbidRes = await handleAdminMutationOrQuery(
      new Request('https://dpfashion.example/api/admin/payments/transactions', {
        headers: { Authorization: 'Bearer regular-admin' },
      }),
      env
    );
    assert.equal(forbidRes?.status, 403);

    // Super admin -> 200 OK
    const listRes = await handleAdminMutationOrQuery(
      new Request('https://dpfashion.example/api/admin/payments/transactions', {
        headers: { Authorization: 'Bearer super-admin' },
      }),
      env
    );
    assert.equal(listRes?.status, 200);
    const listBody = (await listRes?.json()) as { transactions: Array<{ tranId: string }> };
    assert.equal(listBody.transactions[0]?.tranId, 'TX-1001');

    const verifyRes = await handleAdminMutationOrQuery(
      new Request('https://dpfashion.example/api/admin/payments/verify', {
        method: 'POST',
        headers: { Authorization: 'Bearer super-admin', 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber: 'DP-1001', txRef: 'BANK-REF-1' }),
      }),
      env
    );
    assert.equal(verifyRes?.status, 200);

    const refundRes = await handleAdminMutationOrQuery(
      new Request('https://dpfashion.example/api/admin/payments/refund', {
        method: 'POST',
        headers: { Authorization: 'Bearer super-admin', 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber: 'DP-1001', amountBDT: 2800, reason: 'Cancelled' }),
      }),
      env
    );
    assert.equal(refundRes?.status, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Missing CMS 8: Nagad RSA PEM parser decodes literal escaped \\n newlines cleanly', async () => {
  const { encryptNagadPayload, signNagadPayload, decryptNagadSensitiveData } = await import(
    './payments/nagad'
  );

  // Generate ephemeral RSA-OAEP and RSASSA-PKCS1-v1_5 keys using Web Crypto
  const oaepPair = await crypto.subtle.generateKey(
    { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['encrypt', 'decrypt']
  );
  const signPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );

  const toEscapedPem = async (type: 'spki' | 'pkcs8', key: CryptoKey, label: string) => {
    const exported = await crypto.subtle.exportKey(type, key);
    const b64 = Buffer.from(exported).toString('base64').match(/.{1,64}/g)?.join('\\n') || '';
    return `-----BEGIN ${label}-----\\n${b64}\\n-----END ${label}-----`;
  };

  const spkiEscaped = await toEscapedPem('spki', oaepPair.publicKey, 'PUBLIC KEY');
  const pkcs8DecryptEscaped = await toEscapedPem('pkcs8', oaepPair.privateKey, 'PRIVATE KEY');
  const pkcs8SignEscaped = await toEscapedPem('pkcs8', signPair.privateKey, 'PRIVATE KEY');

  const samplePayload = { merchantId: '683002007104225', orderId: 'DP100999', challenge: 'abc123' };
  const encrypted = await encryptNagadPayload(samplePayload, spkiEscaped);
  const decrypted = await decryptNagadSensitiveData(encrypted, pkcs8DecryptEscaped);
  assert.deepEqual(decrypted, samplePayload);

  const sig = await signNagadPayload(samplePayload, pkcs8SignEscaped);
  assert.ok(sig.length > 20);
});

test('Missing CMS 9: inOfferPage persistence, typography deep merge, Catalog BoxFlow sentinels, and /api/health gateway readiness are wired', async () => {
  const adminApiSrc = read('workers/adminApi.ts');
  const supabaseSrc = read('src/lib/supabaseService.ts');
  const portalSrc = read('src/components/AdminPortal.tsx');
  const ordersApiSrc = read('workers/ordersApi.ts');
  const serverSrc = read('server.ts');

  assert.ok(adminApiSrc.includes('in_offer_page: Boolean(prod.inOfferPage)'));
  assert.ok(adminApiSrc.includes('inOfferPage: Boolean(prod.inOfferPage)'));
  assert.ok(supabaseSrc.includes('in_offer_page?: boolean | null;'));
  assert.ok(supabaseSrc.includes('inOfferPage: row.in_offer_page === true'));
  assert.ok(supabaseSrc.includes('typographyConfig: {'));

  assert.ok(portalSrc.includes("catalogParentFilter !== '__new__'"));
  assert.ok(portalSrc.includes("catalogSubFilter === '__none__'"));
  assert.ok(ordersApiSrc.includes('dispatchNewOrderAlerts'));
  assert.ok(serverSrc.includes('NAGAD_PRIVATE_KEY'));

  const healthRes = await handleWorkerRequest(
    new Request('https://dpfashion.example/api/health'),
    {
      ENVIRONMENT: 'production',
      ENABLE_MOCK_FALLBACK: 'false',
      BKASH_APP_KEY: 'key',
      BKASH_APP_SECRET: 'sec',
      BKASH_USERNAME: 'usr',
      BKASH_PASSWORD: 'pwd',
    }
  );
  assert.equal(healthRes.status, 200);
  const health = (await healthRes.json()) as {
    directGateways?: { bkash?: { configured: boolean }; nagad?: { configured: boolean }; rocket?: { configured: boolean } };
    sms?: { configured: boolean };
    paymentAdapters?: { cod?: { enabledInCheckout: boolean } };
  };
  assert.equal(health.paymentAdapters?.cod?.enabledInCheckout, true);
  assert.equal(health.directGateways?.bkash?.configured, true);
  assert.equal(health.directGateways?.nagad?.configured, false);
  assert.equal(health.directGateways?.rocket?.configured, false);
  assert.equal(health.sms?.configured, false);
});
