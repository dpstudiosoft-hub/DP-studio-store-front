import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  ALLOWED_ORDER_TRANSITIONS,
  canTransitionOrderStatus,
  isOrderRealizedPaidAndDelivered,
  type Order,
  type OrderStatus,
} from '../src/lib/commerce';
import { buildClientsHistoryFromRecords } from '../src/lib/clientsHistory';
import {
  getMockState,
  mockRecordCustomerReturnRisk,
  mockSetCustomerRiskFlag,
  mockUpdateOrderStatus,
  resetMockStore,
} from '../src/lib/mockStore';
import {
  dispatchVerifiedPurchaseCapiEvent,
  handleMetaCapi,
  resetMetaCapiPurchaseDedupeForTest,
} from './metaCapi';
import { buildOrderInvoicePdfBytes } from './pdfInvoice';
import { handleSslCommerzCallback } from './sslcommerz';

const EXPECTED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['pending', 'confirmed', 'shipped', 'cancelled'],
  confirmed: ['confirmed', 'shipped', 'delivered', 'returned_to_sender', 'cancelled'],
  shipped: ['shipped', 'delivered', 'returned_to_sender', 'cancelled'],
  delivered: ['delivered', 'settled', 'returned_to_sender'],
  settled: ['settled'],
  returned_to_sender: ['returned_to_sender'],
  cancelled: ['cancelled'],
};

test('Phase 5: ALLOWED_ORDER_TRANSITIONS matches exact 7-state machine in TS and SQL Migration 022', () => {
  assert.deepEqual(Object.keys(ALLOWED_ORDER_TRANSITIONS).sort(), Object.keys(EXPECTED_TRANSITIONS).sort());
  for (const [state, allowed] of Object.entries(EXPECTED_TRANSITIONS) as Array<[OrderStatus, readonly OrderStatus[]]>) {
    assert.deepEqual(ALLOWED_ORDER_TRANSITIONS[state], allowed, `Mismatch for state ${state}`);
  }

  // Disallowed jumps
  assert.equal(canTransitionOrderStatus('pending', 'delivered'), false);
  assert.equal(canTransitionOrderStatus('pending', 'settled'), false);
  assert.equal(canTransitionOrderStatus('pending', 'returned_to_sender'), false);
  assert.equal(canTransitionOrderStatus('delivered', 'cancelled'), false);
  assert.equal(canTransitionOrderStatus('delivered', 'pending'), false);
  assert.equal(canTransitionOrderStatus('settled', 'pending'), false);
  assert.equal(canTransitionOrderStatus('settled', 'returned_to_sender'), false);
  assert.equal(canTransitionOrderStatus('returned_to_sender', 'delivered'), false);
  assert.equal(canTransitionOrderStatus('cancelled', 'confirmed'), false);

  // Allowed transitions
  assert.equal(canTransitionOrderStatus('confirmed', 'delivered'), true);
  assert.equal(canTransitionOrderStatus('confirmed', 'returned_to_sender'), true);
  assert.equal(canTransitionOrderStatus('shipped', 'delivered'), true);
  assert.equal(canTransitionOrderStatus('shipped', 'returned_to_sender'), true);
  assert.equal(canTransitionOrderStatus('delivered', 'settled'), true);
  assert.equal(canTransitionOrderStatus('delivered', 'returned_to_sender'), true);

  const m022 = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '20261227020000_post_delivery_settlement_and_returns.sql'),
    'utf8'
  );
  const m022Normalized = m022.replace(/\s+/g, ' ');
  for (const sqlToken of [
    "status in ( 'pending', 'confirmed', 'shipped', 'delivered', 'settled', 'returned_to_sender', 'cancelled' )",
    "if v_order.status = 'cancelled' and v_new_status <> 'cancelled' then",
    "if v_order.status = 'returned_to_sender' and v_new_status <> 'returned_to_sender' then",
    "if v_order.status = 'settled' and v_new_status <> 'settled' then",
    "if v_order.status = 'pending' and v_new_status = 'delivered' then",
    "if v_order.status = 'delivered' and v_new_status not in ('delivered', 'settled', 'returned_to_sender') then",
    "if v_new_status = 'settled' and v_order.status not in ('delivered', 'settled') then",
    "v_new_status = 'returned_to_sender' and v_order.status not in ('confirmed', 'shipped', 'delivered', 'returned_to_sender')",
    "v_delivered_at := coalesce(v_order.delivered_at, v_now);",
    "v_settled_at := coalesce(v_order.settled_at, v_now);",
    "v_returned_at := coalesce(v_order.returned_at, v_now);",
    "if v_order.payment_verification_status = 'pending_cod' then v_new_ver_status := 'verified'; end if;",
  ]) {
    assert.ok(m022Normalized.includes(sqlToken), `Migration 022 missing SQL transition guard: ${sqlToken}`);
  }
});

test('Phase 5: delivered -> settled preserves deliveredAt, sets settledAt, promotes pending_cod -> verified, and locks terminal state', () => {
  resetMockStore();
  const initial = getMockState();
  const deliveredOrder = initial.orders.find((o) => o.status === 'delivered' && o.paymentVerificationStatus === 'pending_cod');
  assert.ok(deliveredOrder, 'Expected a seeded delivered COD order in mockStore');

  // Set deliveredAt first via idempotent self-transition so we verify preservation
  mockUpdateOrderStatus({
    orderId: deliveredOrder.id,
    orderNumber: deliveredOrder.orderNumber,
    status: 'delivered',
  });
  const beforeSettle = getMockState().orders.find((o) => o.id === deliveredOrder.id)!;
  assert.ok(beforeSettle.deliveredAt);

  // Settle
  mockUpdateOrderStatus({
    orderId: deliveredOrder.id,
    orderNumber: deliveredOrder.orderNumber,
    status: 'settled',
  });
  const afterSettle = getMockState().orders.find((o) => o.id === deliveredOrder.id)!;
  assert.equal(afterSettle.status, 'settled');
  assert.equal(afterSettle.deliveredAt, beforeSettle.deliveredAt, 'deliveredAt must be preserved on settlement');
  assert.ok(afterSettle.settledAt, 'settledAt must be stamped on settlement');
  assert.equal(afterSettle.paymentVerificationStatus, 'verified', 'pending_cod must promote to verified');
  assert.ok(afterSettle.paidAt);

  // Tracking summary stays synced
  const tracked = getMockState().orderTracking[deliveredOrder.orderNumber];
  assert.equal(tracked?.status, 'settled');
  assert.equal(tracked?.paymentVerificationStatus, 'verified');

  // Terminal state blocks further transitions
  assert.throws(
    () =>
      mockUpdateOrderStatus({
        orderId: deliveredOrder.id,
        orderNumber: deliveredOrder.orderNumber,
        status: 'pending',
      }),
    /Invalid order transition/
  );
  assert.throws(
    () =>
      mockUpdateOrderStatus({
        orderId: deliveredOrder.id,
        orderNumber: deliveredOrder.orderNumber,
        status: 'returned_to_sender',
      }),
    /Invalid order transition/
  );
});

test('Phase 5: Return to Sender restores stock exactly once (idempotent stockRestoredAt) and blocks pending jumps', () => {
  resetMockStore();
  const initial = getMockState();
  const order = initial.orders.find((o) => o.status === 'delivered')!;
  assert.ok(order);
  const item = order.items[0];
  assert.ok(item);

  const productBefore = initial.products.find((p) => p.id === item.productId)!;
  const variantBefore = productBefore.variants.find((v) => v.id === item.variantId)!;
  const stockStart = variantBefore.stock;

  // First return restores stock once
  mockUpdateOrderStatus({
    orderId: order.id,
    orderNumber: order.orderNumber,
    status: 'returned_to_sender',
  });
  const afterFirst = getMockState();
  const orderAfterFirst = afterFirst.orders.find((o) => o.id === order.id)!;
  const stockAfterFirst = afterFirst.products
    .find((p) => p.id === item.productId)!
    .variants.find((v) => v.id === item.variantId)!.stock;

  assert.equal(orderAfterFirst.status, 'returned_to_sender');
  assert.ok(orderAfterFirst.returnedAt);
  assert.ok(orderAfterFirst.stockRestoredAt);
  assert.equal(stockAfterFirst, stockStart + item.quantity);

  // Calling returned_to_sender again MUST NOT double-restore
  mockUpdateOrderStatus({
    orderId: order.id,
    orderNumber: order.orderNumber,
    status: 'returned_to_sender',
  });
  const afterSecond = getMockState();
  const stockAfterSecond = afterSecond.products
    .find((p) => p.id === item.productId)!
    .variants.find((v) => v.id === item.variantId)!.stock;
  assert.equal(stockAfterSecond, stockStart + item.quantity, 'Stock must never restore twice');

  // Pending order cannot jump straight to delivered or settled
  const pendingOrder = afterSecond.orders.find((o) => o.status === 'pending');
  if (pendingOrder) {
    assert.throws(
      () =>
        mockUpdateOrderStatus({
          orderId: pendingOrder.id,
          orderNumber: pendingOrder.orderNumber,
          status: 'delivered',
        }),
      /Invalid order transition/
    );
    assert.throws(
      () =>
        mockUpdateOrderStatus({
          orderId: pendingOrder.id,
          orderNumber: pendingOrder.orderNumber,
          status: 'settled',
        }),
      /Invalid order transition/
    );
  }
});

test('Phase 5: return_count >= 2 auto-marks yellow without overwriting manual red/green locks; manual override preserves returnCount & accountId', () => {
  resetMockStore();

  // First return stays 'none'
  const r1 = mockRecordCustomerReturnRisk('01799000111', '2026-12-27T01:00:00.000Z');
  assert.equal(r1.returnCount, 1);
  assert.equal(r1.flag, 'none');

  // Second return auto-promotes to 'yellow'
  const r2 = mockRecordCustomerReturnRisk('01799000111', '2026-12-27T02:00:00.000Z');
  assert.equal(r2.returnCount, 2);
  assert.equal(r2.flag, 'yellow');

  // Manual green override preserves returnCount and blocks future auto-yellow overwrite
  const lockedGreen = mockSetCustomerRiskFlag('01799000111', 'green', 'Trusted repeat buyer');
  assert.equal(lockedGreen.flag, 'green');
  assert.equal(lockedGreen.returnCount, 2);
  assert.equal(lockedGreen.lastReturnAt, '2026-12-27T02:00:00.000Z');

  const r3 = mockRecordCustomerReturnRisk('01799000111', '2026-12-27T03:00:00.000Z');
  assert.equal(r3.returnCount, 3);
  assert.equal(r3.flag, 'green', 'Manual green lock must never be overwritten by auto-yellow');

  // Manual red lock also persists
  mockSetCustomerRiskFlag('01799000222', 'red', 'Fraudulent refusals');
  const redAfterReturn = mockRecordCustomerReturnRisk('01799000222', '2026-12-27T04:00:00.000Z');
  const redAfterSecond = mockRecordCustomerReturnRisk('01799000222', '2026-12-27T05:00:00.000Z');
  assert.equal(redAfterReturn.flag, 'red');
  assert.equal(redAfterSecond.flag, 'red');
  assert.equal(redAfterSecond.returnCount, 2);

  // Check SQL RPC & admin API preserve return_count and account_id on manual override
  const m022 = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '20261227020000_post_delivery_settlement_and_returns.sql'),
    'utf8'
  );
  assert.ok(m022.includes("when public.customer_risk_flags.flag in ('red', 'green') then public.customer_risk_flags.flag"));
  assert.ok(m022.includes("when public.customer_risk_flags.return_count + 1 >= 2 then 'yellow'"));

  const adminApi = fs.readFileSync(path.join(process.cwd(), 'workers', 'adminApi.ts'), 'utf8');
  assert.ok(adminApi.includes('rowPayload.return_count = existingFlagRow.return_count'));
  assert.ok(adminApi.includes('rowPayload.account_id = existingFlagRow.account_id'));
});

test('Phase 5: clients-history excludes returned_to_sender from net spend/units and auto-flags >= 2 returns yellow', () => {
  const res = buildClientsHistoryFromRecords({
    customers: [],
    orders: [
      { id: 'o1', orderNumber: 'DP-1', customerName: 'Rafi', customerPhone: '01755551111', status: 'settled', totalBDT: 4000, items: [{ quantity: 2, unitPriceBDT: 2000 }] },
      { id: 'o2', orderNumber: 'DP-2', customerName: 'Rafi', customerPhone: '01755551111', status: 'returned_to_sender', totalBDT: 3000, items: [{ quantity: 1, unitPriceBDT: 3000 }] },
      { id: 'o3', orderNumber: 'DP-3', customerName: 'Rafi', customerPhone: '01755551111', status: 'returned_to_sender', totalBDT: 2500, items: [{ quantity: 1, unitPriceBDT: 2500 }] },
      { id: 'o4', orderNumber: 'DP-4', customerName: 'Rafi', customerPhone: '01755551111', status: 'cancelled', totalBDT: 1500, items: [{ quantity: 1, unitPriceBDT: 1500 }] },
    ],
  });
  const client = res.clients[0];
  assert.ok(client);
  assert.equal(client.orderCount, 4);
  assert.equal(client.returnedCount, 2);
  assert.equal(client.cancelledCount, 3);
  assert.equal(client.totalSpentBDT, 4000, 'returned_to_sender and cancelled must be excluded from net spend');
  assert.equal(client.totalUnits, 2, 'returned_to_sender and cancelled must be excluded from net units');
  assert.equal(client.autoRiskFlag, 'yellow');
});

test('Phase 5: Meta CAPI Purchase & SSLCommerz callbacks are blocked on terminal settled/returned/cancelled orders', async () => {
  resetMetaCapiPurchaseDedupeForTest();
  const origFetch = globalThis.fetch;

  try {
    // Direct dispatchVerifiedPurchaseCapiEvent guard
    for (const status of ['cancelled', 'returned_to_sender', 'settled'] as const) {
      const res = await dispatchVerifiedPurchaseCapiEvent(
        { order_number: `DP-TERM-${status}`, status, total_bdt: 2500 },
        { META_PIXEL_ID: '123', META_CAPI_ACCESS_TOKEN: 'tok' }
      );
      assert.equal(res.ok, true);
      assert.equal(res.dispatched, false);
      assert.equal(res.deduplicated, true);
    }

    // handleMetaCapi HTTP 400 guard
    globalThis.fetch = (async () =>
      Response.json([
        {
          id: 'ord-ret',
          order_number: 'DP-2026-9001',
          status: 'returned_to_sender',
          payment_verification_status: 'verified',
          total_bdt: 3000,
        },
      ])) as typeof fetch;

    const capiRes = await handleMetaCapi(
      new Request('https://dpfashion.example/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventName: 'Purchase', orderNumber: 'DP-2026-9001' }),
      }),
      {
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'srv-key-test',
        META_PIXEL_ID: '123',
        META_CAPI_ACCESS_TOKEN: 'tok',
      }
    );
    assert.equal(capiRes.status, 400);

    // SSLCommerz IPN guard on terminal settled / returned_to_sender orders
    for (const terminalStatus of ['settled', 'returned_to_sender', 'cancelled'] as const) {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('/rest/v1/payment_transactions')) {
          return Response.json([{ tran_id: 'TX-TERM', order_id: 'ord-t', order_number: 'DP-2026-9002', status: 'initiated', amount_bdt: 3000 }]);
        }
        if (u.includes('/rest/v1/orders')) {
          return Response.json([{ id: 'ord-t', order_number: 'DP-2026-9002', status: terminalStatus, payment_verification_status: 'awaiting_gateway', total_bdt: 3000 }]);
        }
        throw new Error(`Unexpected downstream call for terminal order: ${u}`);
      }) as typeof fetch;

      const form = new URLSearchParams({ tran_id: 'TX-TERM', val_id: 'VAL-1' });
      const cbRes = await handleSslCommerzCallback(
        new Request('https://dpfashion.example/api/payments/sslcommerz/ipn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        }),
        'ipn',
        {
          SUPABASE_URL: 'https://example.supabase.co',
          SUPABASE_SERVICE_ROLE_KEY: 'srv-key-test',
          SSLCZ_STORE_ID: 'store',
          SSLCZ_STORE_PASSWD: 'pass',
        }
      );
      assert.equal(cbRes.status, 200);
      const body = (await cbRes.json()) as { blocked?: boolean; terminal?: boolean; orderStatus?: string };
      assert.equal(body.blocked, true);
      assert.equal(body.terminal, true);
      assert.equal(body.orderStatus, terminalStatus);
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Phase 5: Zero hard-delete of orders, Worker active queue / ?status=history / RPC summary contract, and invoice parity', () => {
  // 1. Active carry-over queue, ?status=history, 5-key statusCounts, historyCounts, dailySettlement
  const workerIndex = fs.readFileSync(path.join(process.cwd(), 'workers', 'index.ts'), 'utf8');
  assert.ok(workerIndex.includes("status=not.in.(settled,returned_to_sender)"));
  assert.ok(workerIndex.includes("status=in.(settled,returned_to_sender)"));
  assert.ok(workerIndex.includes('get_order_status_counts'));
  assert.ok(workerIndex.includes('get_daily_settlement_summary'));
  assert.ok(workerIndex.includes('historyCounts'));
  assert.ok(workerIndex.includes('dailySettlement'));

  // 2. Audit events in adminApi
  const adminApi = fs.readFileSync(path.join(process.cwd(), 'workers', 'adminApi.ts'), 'utf8');
  assert.ok(adminApi.includes("'order.settled'"));
  assert.ok(adminApi.includes("'order.returned_to_sender'"));
  assert.ok(adminApi.includes('update_order_status_atomic'));
  assert.ok(adminApi.includes('record_customer_return_risk'));

  // 3. Zero hard-delete of orders anywhere in workers/ or src/
  const scanDirs = ['workers', 'src'];
  const collectFiles = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...collectFiles(full));
      else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) out.push(full);
    }
    return out;
  };
  for (const dir of scanDirs) {
    for (const file of collectFiles(path.join(process.cwd(), dir))) {
      const src = fs.readFileSync(file, 'utf8');
      assert.ok(
        !/supabaseRestDelete\s*\(\s*['"]orders['"]/.test(src) &&
          !/delete\s+from\s+public\.orders/i.test(src) &&
          !/\.from\(\s*['"]orders['"]\s*\)\s*\.delete\(/.test(src),
        `Historical orders must never be hard-deleted in ${file}`
      );
    }
  }

  // 4. Invoice parity (%PDF-1.4 vs CommercialInvoiceCard)
  const sampleOrder: Order = {
    id: 'ord-inv-1',
    orderNumber: 'DP-2026-8801',
    invoiceNumber: 'INV-DP-2026-8801',
    customerName: 'Nadia Rahman',
    customerPhone: '01711000111',
    customerEmail: 'nadia@example.com',
    address: 'House 12',
    city: 'Savar',
    shippingZone: 'sub_dhaka',
    items: [
      {
        productId: 'prod-1',
        variantId: 'v-1',
        titleBn: 'নূর-এ-জার',
        titleEn: 'Noor-e-Zar Georgette',
        variantLabel: 'Standard',
        color: 'Ink Charcoal',
        size: 'Unstitched',
        sku: 'DP-3P-8801',
        unitPriceBDT: 4000,
        quantity: 2,
      },
    ],
    subtotalBDT: 8000,
    discountBDT: 800,
    promoCode: 'DP10',
    deliveryFeeBDT: 100,
    totalBDT: 7300,
    paymentMethod: 'cod',
    paymentVerificationStatus: 'pending_cod',
    status: 'settled',
    createdAt: '2026-12-27T01:00:00.000Z',
  };

  const pdfBytes = buildOrderInvoicePdfBytes(sampleOrder, {
    brandName: 'DP Fashion',
    contactPhone: '+880 1700-000000',
    contactEmail: 'hello@dpfashion.example',
  });
  const pdfText = new TextDecoder('latin1').decode(pdfBytes);
  assert.ok(pdfText.startsWith('%PDF-1.4'));
  for (const token of [
    'OFFICIAL COMMERCIAL INVOICE',
    'INV-DP-2026-8801',
    'DP-2026-8801',
    'sub dhaka',
    'DP-3P-8801',
    'BDT 8,000',
    'BDT 800',
    'DP10',
    'BDT 100',
    'BDT 7,300',
    'PENDING COD',
    'SETTLED',
    'Thank you for choosing DP Fashion',
  ]) {
    assert.ok(pdfText.includes(token), `PDF invoice missing parity token: ${token}`);
  }

  // Verify dhaka & outside dhaka labels too
  const dhakaText = new TextDecoder('latin1').decode(
    buildOrderInvoicePdfBytes({ ...sampleOrder, shippingZone: 'dhaka', city: 'Dhaka' })
  );
  const outsideText = new TextDecoder('latin1').decode(
    buildOrderInvoicePdfBytes({ ...sampleOrder, shippingZone: 'outside_dhaka', city: 'Sylhet' })
  );
  assert.ok(dhakaText.includes('\\(dhaka\\)'));
  assert.ok(outsideText.includes('\\(outside dhaka\\)'));

  const cardSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'CommercialInvoiceCard.tsx'),
    'utf8'
  );
  assert.ok(cardSrc.includes("'dhaka'") && cardSrc.includes("'sub dhaka'") && cardSrc.includes("'outside dhaka'"));
  assert.ok(cardSrc.includes('OFFICIAL COMMERCIAL INVOICE'));
  assert.ok(cardSrc.includes('GRAND TOTAL:'));
  assert.ok(cardSrc.includes('Thank you for choosing DP Fashion'));
});

test('Phase 5: strict isOrderRealizedPaidAndDelivered accounting, manual lock badge, and split-discount dual-calendar invoice parity', () => {
  // Realized ONLY when settled OR (delivered && verified)
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'settled', paymentVerificationStatus: 'pending_cod' }), true);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'settled', paymentVerificationStatus: 'verified' }), true);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'delivered', paymentVerificationStatus: 'verified' }), true);

  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'delivered', paymentVerificationStatus: 'pending_cod' }), false);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'delivered', paymentVerificationStatus: 'manual_unverified' }), false);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'pending', paymentVerificationStatus: 'verified' }), false);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'confirmed', paymentVerificationStatus: 'verified' }), false);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'shipped', paymentVerificationStatus: 'verified' }), false);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'cancelled', paymentVerificationStatus: 'verified' }), false);
  assert.equal(isOrderRealizedPaidAndDelivered({ status: 'returned_to_sender', paymentVerificationStatus: 'verified' }), false);

  const adminPortalSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AdminPortal.tsx'), 'utf8');
  assert.ok(adminPortalSrc.includes('.filter((o) => isOrderRealizedPaidAndDelivered(o))'));

  const svcSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'supabaseService.ts'), 'utf8');
  assert.ok(svcSrc.includes('const isRealized = isOrderRealizedPaidAndDelivered(o);'));

  const clientsSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'admin', 'AdminClientsSection.tsx'), 'utf8');
  assert.ok(clientsSrc.includes("autoYellow && effectiveFlag === 'yellow'"));

  const cardSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'CommercialInvoiceCard.tsx'), 'utf8');
  assert.ok(cardSrc.includes('max-w-[210mm]'));
  assert.ok(cardSrc.includes('formatDualCalendarTimestamp'));
  assert.ok(cardSrc.includes('Category Discount:'));
  assert.ok(cardSrc.includes('Promo Discount'));
  assert.ok(cardSrc.includes('Total Discount'));
  assert.ok(cardSrc.includes('(Max Cap Applied)'));

  const splitOrder: Order = {
    id: 'ord-split-1',
    orderNumber: 'DP-2026-9901',
    invoiceNumber: 'INV-DP-2026-9901',
    customerName: 'Farhana Akter',
    customerPhone: '01711223344',
    address: 'Banani',
    city: 'Dhaka',
    shippingZone: 'dhaka',
    items: [
      {
        productId: 'p1',
        variantId: 'v1',
        titleBn: 'টেস্ট',
        titleEn: 'Emerald Lawn 3-Piece',
        variantLabel: 'Standard',
        sku: 'DP-EL-01',
        unitPriceBDT: 5000,
        quantity: 1,
      },
    ],
    subtotalBDT: 5000,
    categoryDiscountBDT: 500,
    promoDiscountBDT: 300,
    discountBDT: 700,
    discountCapApplied: true,
    promoCode: 'EID300',
    deliveryFeeBDT: 60,
    totalBDT: 4360,
    paymentMethod: 'cod',
    paymentVerificationStatus: 'verified',
    status: 'settled',
    createdAt: '2026-12-27T08:30:00.000Z',
  };
  const splitPdf = new TextDecoder('latin1').decode(buildOrderInvoicePdfBytes(splitOrder));
  assert.ok(splitPdf.includes('Category Discount:'));
  assert.ok(splitPdf.includes('Promo Discount \\(EID300\\):'));
  assert.ok(splitPdf.includes('Total Discount \\(Max Cap Applied\\):'));
  assert.ok(splitPdf.includes('Asia/Dhaka'));
});

