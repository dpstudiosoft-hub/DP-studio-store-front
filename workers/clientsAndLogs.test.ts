import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildClientsHistoryFromRecords } from '../src/lib/clientsHistory';
import { handleWorkerRequest } from './index';
import type { WorkerEnv } from './supabaseAuth';

function makeEnv(overrides?: Partial<WorkerEnv>): WorkerEnv {
  return {
    ENVIRONMENT: 'production',
    ENABLE_MOCK_FALLBACK: 'false',
    SUPABASE_URL: 'https://sim.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    ALLOWED_ORIGINS: 'https://dpfashion.com',
    APP_URL: 'https://dpfashion.com',
    RATE_LIMITER: {
      limit: async () => ({ success: true }),
    },
    ...overrides,
  };
}

test('Clients History merge: deduplicates registered + guest orders across BD phone formats & excludes cancelled', () => {
  const result = buildClientsHistoryFromRecords({
    customers: [
      {
        id: 'c1',
        uid: 'uid-aisha',
        name: 'Aisha Rahman',
        email: 'Aisha@Example.com',
        phone: '+8801711-000111',
        defaultCity: 'Dhaka',
        defaultAddress: 'Gulshan 2',
      },
      {
        id: 'c2',
        uid: 'uid-no-phone',
        name: 'Nusrat Jahan',
        email: 'nusrat@example.com',
        phone: '',
        defaultCity: 'Chattogram',
      },
    ],
    orders: [
      {
        id: 'o1',
        orderNumber: 'DP-2026-1001',
        customerName: 'Aisha Guest',
        customerPhone: '০১৭১১০০০১১১',
        status: 'delivered',
        paymentMethod: 'cod',
        totalBDT: 4500,
        createdAt: '2026-12-10T10:00:00.000Z',
        items: [{ titleEn: 'Georgette 3-Piece', variantLabel: 'M', color: 'Teal', quantity: 2, unitPriceBDT: 2250 }],
      },
      {
        id: 'o2',
        orderNumber: 'DP-2026-1002',
        customerName: 'Aisha',
        customerPhone: '8801711000111',
        status: 'cancelled',
        paymentMethod: 'bkash',
        totalBDT: 3000,
        createdAt: '2026-12-12T10:00:00.000Z',
        items: [{ titleEn: 'Cancelled Item', variantLabel: 'L', quantity: 1, unitPriceBDT: 3000 }],
      },
      {
        id: 'o3',
        orderNumber: 'DP-2026-1003',
        customerName: 'Nusrat Guest',
        customerEmail: 'NUSRAT@EXAMPLE.COM',
        customerPhone: '',
        status: 'confirmed',
        paymentMethod: 'nagad',
        totalBDT: 2100,
        createdAt: '2026-12-15T10:00:00.000Z',
        items: [{ titleEn: 'Silk Dupatta', variantLabel: 'Std', quantity: 1, unitPriceBDT: 2100 }],
      },
      {
        id: 'o4',
        orderNumber: 'DP-2026-1004',
        customerName: 'Walk-in Buyer',
        customerPhone: '01999888777',
        status: 'pending',
        paymentMethod: 'cod',
        totalBDT: 1800,
        createdAt: '2026-12-16T10:00:00.000Z',
        items: [{ titleEn: 'Cotton Scarf', variantLabel: 'Std', quantity: 3, unitPriceBDT: 600 }],
      },
    ],
  });

  assert.equal(result.ok, true);
  assert.equal(result.summary.totalClients, 3);
  assert.equal(result.summary.registeredClients, 2);
  assert.equal(result.summary.repeatBuyers, 1);
  assert.equal(result.summary.lifetimeSpendBDT, 4500 + 2100 + 1800);
  assert.equal(result.summary.totalUnitsSold, 2 + 1 + 3);

  const aisha = result.clients.find((c) => c.email === 'Aisha@Example.com');
  assert.ok(aisha);
  assert.equal(aisha.isRegistered, true);
  assert.equal(aisha.phone, '01711000111');
  assert.equal(aisha.orderCount, 2);
  assert.equal(aisha.totalUnits, 2); // cancelled excluded
  assert.equal(aisha.totalSpentBDT, 4500); // cancelled excluded

  const nusrat = result.clients.find((c) => c.email === 'nusrat@example.com');
  assert.ok(nusrat);
  assert.equal(nusrat.orderCount, 1);
  assert.equal(nusrat.totalSpentBDT, 2100);
});

test('Worker API: /api/admin/clients-history enforces auth and merges records', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    if (u.pathname.endsWith('/auth/v1/user')) {
      return Response.json({ id: 'admin-1', email: 'ops@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
    }
    if (u.pathname.includes('/rest/v1/admins')) {
      return Response.json([{ uid: 'admin-1', role: 'admin' }]);
    }
    if (u.pathname.includes('/rest/v1/customers')) {
      return Response.json([
        { id: 'c1', uid: 'u1', name: 'Farhana', email: 'f@example.com', phone: '+8801711000999', default_city: 'Dhaka' },
      ]);
    }
    if (u.pathname.includes('/rest/v1/orders')) {
      return Response.json([
        {
          id: 'o1',
          order_number: 'DP-2026-5001',
          customer_name: 'Farhana',
          customer_phone: '০১৭১১০০০৯৯৯',
          status: 'confirmed',
          payment_method: 'cod',
          total_bdt: 3200,
          created_at: '2026-12-18T12:00:00.000Z',
          items: [{ titleEn: 'Kameez Set', variantLabel: 'M', quantity: 1, unitPriceBDT: 3200 }],
        },
        {
          id: 'o2',
          order_number: 'DP-2026-5002',
          customer_name: 'Farhana Cancelled',
          customer_phone: '8801711000999',
          status: 'cancelled',
          payment_method: 'cod',
          total_bdt: 900,
          created_at: '2026-12-19T12:00:00.000Z',
          items: [{ titleEn: 'Cancelled Scarf', variantLabel: 'S', quantity: 1, unitPriceBDT: 900 }],
        },
      ]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const env = makeEnv();
    const unauth = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/clients-history'),
      env
    );
    assert.equal(unauth.status, 401);

    const res = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/clients-history?search=Farhana', {
        headers: { Authorization: 'Bearer valid-admin-jwt' },
      }),
      env
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      ok: boolean;
      clients: Array<{ phone: string; orderCount: number; totalSpentBDT: number; totalUnits: number }>;
    };
    assert.equal(body.ok, true);
    assert.equal(body.clients.length, 1);
    assert.equal(body.clients[0].phone, '01711000999');
    assert.equal(body.clients[0].orderCount, 2);
    assert.equal(body.clients[0].totalUnits, 1);
    assert.equal(body.clients[0].totalSpentBDT, 3200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Worker API: /api/admin/system-logs strictly enforces super_admin and reports hasSystemLogsTable accurately', async () => {
  const originalFetch = globalThis.fetch;
  let mode: 'admin' | 'super_empty_table' | 'super_missing_table' = 'admin';

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    if (u.pathname.endsWith('/auth/v1/user')) {
      return Response.json({ id: 'u-staff', email: 'staff@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
    }
    if (u.pathname.includes('/rest/v1/admins')) {
      return Response.json([
        { uid: 'u-staff', role: mode === 'admin' ? 'admin' : 'super_admin' },
      ]);
    }
    if (u.pathname.includes('/rest/v1/system_logs')) {
      if (mode === 'super_missing_table') {
        return new Response(JSON.stringify({ message: 'relation "public.system_logs" does not exist' }), { status: 404 });
      }
      return Response.json([]); // empty table MUST keep hasSystemLogsTable: true
    }
    if (u.pathname.includes('/rest/v1/site_analytics_events')) {
      return Response.json([
        { id: 1, event_type: 'page_view', path: '/shop', visitor_id: 'v-1', created_at: '2026-12-19T12:00:00.000Z' },
      ]);
    }
    if (u.pathname.includes('/rest/v1/payment_transactions')) {
      return Response.json([
        { id: 2, gateway: 'sslcommerz', status: 'failed', amount_bdt: 2500, order_number: 'DP-2026-1009', created_at: '2026-12-19T12:05:00.000Z' },
      ]);
    }
    if (u.pathname.includes('/rest/v1/email_logs')) {
      return Response.json([
        { id: 3, status: 'sent', recipient: 'buyer@example.com', email_type: 'order_confirmation', created_at: '2026-12-19T12:06:00.000Z' },
      ]);
    }
    if (u.pathname.includes('/rest/v1/sms_logs')) {
      return new Response(JSON.stringify({ message: 'missing sms_logs' }), { status: 404 });
    }
    if (u.pathname.includes('/rest/v1/support_tickets')) {
      return Response.json([
        { id: 4, status: 'open', name: 'Rina', source: 'contact', message: 'Need size help', created_at: '2026-12-19T12:07:00.000Z' },
      ]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const env = makeEnv();

    // Unauthenticated -> 401
    const unauth = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/system-logs'),
      env
    );
    assert.equal(unauth.status, 401);

    // Standard admin -> 403
    mode = 'admin';
    const forbidden = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/system-logs', {
        headers: { Authorization: 'Bearer staff-jwt' },
      }),
      env
    );
    assert.equal(forbidden.status, 403);

    // Super admin with empty system_logs table -> 200 & hasSystemLogsTable === true
    mode = 'super_empty_table';
    const emptyOk = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/system-logs?limit=50', {
        headers: { Authorization: 'Bearer super-jwt' },
      }),
      env
    );
    assert.equal(emptyOk.status, 200);
    const body1 = (await emptyOk.json()) as {
      ok: boolean;
      logs: Array<{ source: string; level: string; direction: string }>;
      summary: { total: number; inboundTraffic: number; outboundEvents: number; warningsOrErrors: number; hasSystemLogsTable: boolean };
    };
    assert.equal(body1.ok, true);
    assert.equal(body1.summary.hasSystemLogsTable, true);
    assert.equal(body1.summary.total, 4);
    assert.equal(body1.summary.inboundTraffic, 2); // analytics + ticket
    assert.equal(body1.summary.outboundEvents, 2); // payment + email
    assert.equal(body1.summary.warningsOrErrors, 2); // failed payment + open ticket

    // Super admin when system_logs table query throws -> 200 & hasSystemLogsTable === false
    mode = 'super_missing_table';
    const missingOk = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/system-logs?category=orders', {
        headers: { Authorization: 'Bearer super-jwt' },
      }),
      env
    );
    assert.equal(missingOk.status, 200);
    const body2 = (await missingOk.json()) as {
      logs: Array<{ category: string }>;
      summary: { hasSystemLogsTable: boolean };
    };
    assert.equal(body2.summary.hasSystemLogsTable, false);
    assert.equal(body2.logs.length, 1);
    assert.equal(body2.logs[0].category, 'orders');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('SQL migration: system_logs enforces super_admin RLS, grants service_role + sequence, and reloads schema', () => {
  const migrationPath = path.join(
    process.cwd(),
    'supabase/migrations/20261220013000_create_system_logs.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8').toLowerCase();
  assert.ok(sql.includes('create table if not exists public.system_logs'));
  assert.ok(sql.includes('enable row level security'));
  assert.ok(sql.includes('public.is_dp_super_admin()'));
  assert.ok(sql.includes('grant all on table public.system_logs to service_role'));
  assert.ok(sql.includes('grant usage, select on sequence public.system_logs_id_seq to service_role'));
  assert.ok(sql.includes('idx_system_logs_created_at'));
  assert.ok(sql.includes('idx_system_logs_category'));
  assert.ok(sql.includes('idx_system_logs_level'));
  assert.ok(sql.includes("notify pgrst, 'reload schema'"));
});
