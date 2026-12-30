import assert from 'node:assert/strict';
import test from 'node:test';
import { handleWorkerRequest } from './index';
import {
  isMockFallbackAllowed,
  resetAdminAuthCacheForTests,
  verifyAdminRole,
  verifyAdminRoleDetailed,
  verifySupabaseToken,
  type WorkerEnv,
} from './supabaseAuth';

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

test('Database Auth & Authorization: verifySupabaseToken rejects malformed or unverified tokens', async () => {
  const env = makeEnv();
  assert.equal(await verifySupabaseToken(null, env), null);
  assert.equal(await verifySupabaseToken('Basic token123', env), null);
  assert.equal(await verifySupabaseToken('Bearer   ', env), null);
});

test('Database Auth & Authorization: verifyAdminRole enforces strict server-side table check', async () => {
  const originalFetch = globalThis.fetch;
  let selectQuery = '';

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const u = new URL(urlStr);
    if (u.pathname.includes('/rest/v1/admins')) {
      selectQuery = u.search;
      if (u.search.includes('uid=eq.admin-uuid')) {
        return Response.json([{ uid: 'admin-uuid', role: 'super_admin' }]);
      }
      if (u.search.includes('uid=eq.customer-uuid')) {
        return Response.json([]);
      }
      if (u.search.includes('uid=eq.dup-uid')) {
        return Response.json([
          { uid: 'dup-uid', role: 'super_admin' },
          { uid: 'dup-uid', role: 'admin' },
        ]);
      }
      if (u.search.includes('uid=eq.unknown-role-uid')) {
        return Response.json([{ uid: 'unknown-role-uid', role: 'editor' }]);
      }
      if (u.search.includes('uid=eq.fallback-uid')) {
        return Response.json([]);
      }
      if (u.search.includes('email=eq.sakib.trisutro%40gmail.com')) {
        return Response.json([{ uid: 'legacy-uid', role: 'super_admin' }]);
      }
      if (u.search.includes('email=eq.dup%40dpfashion.com')) {
        return Response.json([
          { uid: 'u1', role: 'admin' },
          { uid: 'u2', role: 'super_admin' },
        ]);
      }
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const env = makeEnv();
    const adminRole = await verifyAdminRole(
      { uid: 'admin-uuid', emailVerified: true, accessToken: 'real-jwt' },
      env
    );
    assert.equal(adminRole, 'super_admin');
    assert.ok(selectQuery.includes('uid=eq.admin-uuid'));

    const customerRole = await verifyAdminRole(
      { uid: 'customer-uuid', emailVerified: true, accessToken: 'real-jwt' },
      env
    );
    assert.equal(customerRole, null);

    // Duplicate UID records must deny access
    assert.equal(
      await verifyAdminRole(
        { uid: 'dup-uid', email: 'sakib.trisutro@gmail.com', emailVerified: true, accessToken: 'real-jwt' },
        env
      ),
      null
    );

    // Unknown/unrecognized role must return null (never default to admin)
    assert.equal(
      await verifyAdminRole(
        { uid: 'unknown-role-uid', email: 'sakib.trisutro@gmail.com', emailVerified: true, accessToken: 'real-jwt' },
        env
      ),
      null
    );

    // Unverified email with no UID match -> EMAIL_NOT_CONFIRMED (never bypass by email)
    const unverifiedRes = await verifyAdminRoleDetailed(
      { uid: 'fallback-uid', email: 'sakib.trisutro@gmail.com', emailVerified: false, accessToken: 'real-jwt' },
      env
    );
    assert.equal(unverifiedRes.ok, false);
    assert.equal(unverifiedRes.reason, 'EMAIL_NOT_CONFIRMED');

    // Verified email whose UID does not match public.admins.uid -> UID_MISMATCH (never grant access!)
    const mismatchRes = await verifyAdminRoleDetailed(
      { uid: 'fallback-uid', email: 'sakib.trisutro@gmail.com', emailVerified: true, accessToken: 'real-jwt' },
      env
    );
    assert.equal(mismatchRes.ok, false);
    assert.equal(mismatchRes.reason, 'UID_MISMATCH');

    // Verified email with neither UID nor email row -> NOT_IN_PUBLIC_ADMINS
    const missingRes = await verifyAdminRoleDetailed(
      { uid: 'customer-uuid', email: 'nobody@dpfashion.com', emailVerified: true, accessToken: 'real-jwt' },
      env
    );
    assert.equal(missingRes.ok, false);
    assert.equal(missingRes.reason, 'NOT_IN_PUBLIC_ADMINS');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Database Auth & Authorization: protected admin endpoints reject unauthorized callers with 401/403', async () => {
  const env = makeEnv();
  const resNoAuth = await handleWorkerRequest(
    new Request('https://dpfashion.com/api/admin/orders', {
      method: 'GET',
    }),
    env
  );
  assert.equal(resNoAuth.status, 401);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const u = new URL(urlStr);
    if (u.pathname.includes('/auth/v1/user')) {
      return Response.json({
        id: 'cust-uuid-1',
        email: 'customer@example.com',
        email_confirmed_at: '2026-01-01T00:00:00Z',
      });
    }
    if (u.pathname.includes('/rest/v1/admins')) {
      return Response.json([]); // not an admin
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const resCustomerAuth = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/orders', {
        method: 'GET',
        headers: { Authorization: 'Bearer customer-jwt' },
      }),
      env
    );
    assert.equal(resCustomerAuth.status, 403);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Production Configuration & Canonical Identity: canonical domain dpfashion.com is recognized as production', async () => {
  const env = makeEnv();
  assert.equal(isMockFallbackAllowed(env, 'dpfashion.com'), false);
  assert.equal(isMockFallbackAllowed(env, 'www.dpfashion.com'), false);
  assert.equal(isMockFallbackAllowed(env, 'localhost'), false); // production environment fails closed on localhost
});

test('Foundation Recovery: GET /api/admin/verify returns exact role & permissions and enforces 401/403', async () => {
  const env = makeEnv();
  const anonRes = await handleWorkerRequest(
    new Request('https://dpfashion.com/api/admin/verify', { method: 'GET' }),
    env
  );
  assert.equal(anonRes.status, 401);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    const authHeader =
      init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)
        ? String((init.headers as Record<string, string>).Authorization || '')
        : '';
    if (u.pathname === '/auth/v1/user') {
      if (authHeader.includes('super-jwt')) {
        return Response.json({ id: 'uid-super', email: 'owner@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
      }
      if (authHeader.includes('ops-jwt')) {
        return Response.json({ id: 'uid-ops', email: 'ops@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
      }
      return Response.json({ id: 'uid-cust', email: 'buyer@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
    }
    if (u.pathname === '/rest/v1/admins') {
      if (u.search.includes('uid=eq.uid-super')) return Response.json([{ uid: 'uid-super', role: 'super_admin' }]);
      if (u.search.includes('uid=eq.uid-ops')) return Response.json([{ uid: 'uid-ops', role: 'admin' }]);
      return Response.json([]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const custRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: 'Bearer cust-jwt' },
      }),
      env
    );
    assert.equal(custRes.status, 403);

    const opsRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: 'Bearer ops-jwt' },
      }),
      env
    );
    assert.equal(opsRes.status, 200);
    const opsJson = (await opsRes.json()) as { role?: string; permissions?: string[]; isAdmin?: boolean };
    assert.equal(opsJson.isAdmin, true);
    assert.equal(opsJson.role, 'admin');
    assert.ok(Array.isArray(opsJson.permissions) && !opsJson.permissions.includes('*'));

    const superRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: 'Bearer super-jwt' },
      }),
      env
    );
    assert.equal(superRes.status, 200);
    assert.equal(superRes.headers.get('Cache-Control'), 'private, no-store');
    const superJson = (await superRes.json()) as { role?: string; permissions?: string[]; source?: string };
    assert.equal(superJson.role, 'super_admin');
    assert.deepEqual(superJson.permissions, ['*']);
    assert.equal(superJson.source, 'admins');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Foundation Recovery: POST /api/db/reconcile is super_admin-only and strictly read-only', async () => {
  const env = makeEnv();
  const anonRes = await handleWorkerRequest(
    new Request('https://dpfashion.com/api/db/reconcile', { method: 'POST' }),
    env
  );
  assert.equal(anonRes.status, 401);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    const authHeader =
      init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)
        ? String((init.headers as Record<string, string>).Authorization || '')
        : '';
    if (u.pathname === '/auth/v1/user') {
      if (authHeader.includes('super-jwt')) {
        return Response.json({ id: 'uid-super', email: 'owner@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
      }
      return Response.json({ id: 'uid-ops', email: 'ops@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
    }
    if (u.pathname === '/rest/v1/admins' && u.search.includes('uid=eq.uid-super')) {
      return Response.json([{ uid: 'uid-super', role: 'super_admin' }]);
    }
    if (u.pathname === '/rest/v1/admins' && u.search.includes('uid=eq.uid-ops')) {
      return Response.json([{ uid: 'uid-ops', role: 'admin' }]);
    }
    if (u.pathname.startsWith('/rest/v1/rpc/')) {
      return Response.json({ ok: true });
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const opsRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/db/reconcile', {
        method: 'POST',
        headers: { Authorization: 'Bearer ops-jwt' },
      }),
      env
    );
    assert.equal(opsRes.status, 403);

    const superRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/db/reconcile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer super-jwt',
        },
        body: JSON.stringify({ mode: 'dry_run' }),
      }),
      env
    );
    assert.equal(superRes.status, 200);
    const json = (await superRes.json()) as {
      ok?: boolean;
      readOnly?: boolean;
      mode?: string;
      migration010ColumnsReady?: boolean;
      driftNotes?: string[];
    };
    assert.equal(json.ok, true);
    assert.equal(json.readOnly, true);
    assert.equal(json.mode, 'dry_run');
    assert.equal(json.migration010ColumnsReady, true);
    assert.deepEqual(json.driftNotes, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('verifyAdminRoleDetailed & protected routes return 503 with safe reason on missing secret or DB error, 403 on unauthorized/mock', async () => {
  resetAdminAuthCacheForTests();
  const originalFetch = globalThis.fetch;
  const prodNoServiceEnv = makeEnv({ SUPABASE_SERVICE_ROLE_KEY: '' });
  const prodEnv = makeEnv();

  // 1. Missing SUPABASE_SERVICE_ROLE_KEY -> 503 missing_service_role (NOT misleading 403)
  const missingKeyCheck = await verifyAdminRoleDetailed(
    { uid: 'uid-real-super', emailVerified: true, accessToken: 'real-jwt' },
    prodNoServiceEnv
  );
  assert.equal(missingKeyCheck.ok, false);
  assert.equal(missingKeyCheck.role, null);
  assert.equal(missingKeyCheck.httpStatus, 503);
  assert.equal(missingKeyCheck.reason, 'missing_service_role');

  // 2. Mock user blocked in production -> 403 mock_blocked
  const mockCheck = await verifyAdminRoleDetailed(
    { uid: 'mock-admin-1', emailVerified: true, accessToken: 'mock-admin-token' },
    prodEnv,
    'dpfashion.com'
  );
  assert.equal(mockCheck.ok, false);
  assert.equal(mockCheck.httpStatus, 403);
  assert.equal(mockCheck.reason, 'mock_blocked');

  // 3. Matching UID + super_admin / admin vs no row vs DB error via /api/admin/verify and /api/admin/orders
  let simulateDbFailure = false;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    const authHeader =
      init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)
        ? String((init.headers as Record<string, string>).Authorization || '')
        : '';
    if (u.pathname === '/auth/v1/user') {
      if (authHeader.includes('super-jwt')) {
        return Response.json({ id: 'uid-super-1', email: 'owner@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
      }
      if (authHeader.includes('admin-jwt')) {
        return Response.json({ id: 'uid-admin-1', email: 'ops@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
      }
      if (authHeader.includes('wrong-uid-jwt')) {
        return Response.json({ id: 'uid-wrong', email: 'other@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
      }
      return Response.json({ id: 'uid-missing', email: 'nobody@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
    }
    if (u.pathname === '/rest/v1/admins') {
      if (simulateDbFailure) {
        return new Response(JSON.stringify({ message: 'permission denied for table admins' }), { status: 403 });
      }
      if (u.search.includes('uid=eq.uid-super-1')) {
        return Response.json([{ uid: 'uid-super-1', role: 'super_admin' }]);
      }
      if (u.search.includes('uid=eq.uid-admin-1')) {
        return Response.json([{ uid: 'uid-admin-1', role: 'admin' }]);
      }
      return Response.json([]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    // Missing service role key on /api/admin/verify -> 503
    const verifyMissingKey = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: 'Bearer super-jwt' },
      }),
      prodNoServiceEnv
    );
    assert.equal(verifyMissingKey.status, 503);
    const missingBody = (await verifyMissingKey.json()) as { reason?: string; isAdmin?: boolean };
    assert.equal(missingBody.isAdmin, false);
    assert.equal(missingBody.reason, 'missing_service_role');

    // Missing service role key on protected /api/admin/orders -> 503
    const ordersMissingKey = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/orders', {
        method: 'GET',
        headers: { Authorization: 'Bearer super-jwt' },
      }),
      prodNoServiceEnv
    );
    assert.equal(ordersMissingKey.status, 503);
    assert.equal(((await ordersMissingKey.json()) as { reason?: string }).reason, 'missing_service_role');

    // DB query error -> 503 db_query_failed
    simulateDbFailure = true;
    const verifyDbErr = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: 'Bearer super-jwt' },
      }),
      prodEnv
    );
    assert.equal(verifyDbErr.status, 503);
    assert.equal(((await verifyDbErr.json()) as { reason?: string }).reason, 'db_query_failed');
    simulateDbFailure = false;

    // Matching UID + super_admin -> 200
    const superOk = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: 'Bearer super-jwt' },
      }),
      prodEnv
    );
    assert.equal(superOk.status, 200);
    assert.equal(((await superOk.json()) as { role?: string }).role, 'super_admin');

    // Matching UID + admin -> 200
    const adminOk = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: 'Bearer admin-jwt' },
      }),
      prodEnv
    );
    assert.equal(adminOk.status, 200);
    assert.equal(((await adminOk.json()) as { role?: string }).role, 'admin');

    // Wrong UID / no row -> 403 NOT_IN_PUBLIC_ADMINS
    const wrongUid = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: 'Bearer wrong-uid-jwt' },
      }),
      prodEnv
    );
    assert.equal(wrongUid.status, 403);
    assert.equal(((await wrongUid.json()) as { reason?: string }).reason, 'NOT_IN_PUBLIC_ADMINS');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Supabase API Keys: sb_secret_ keys omit Authorization Bearer header while legacy JWT keys include it', async () => {
  const originalFetch = globalThis.fetch;
  const seenHeaders: Array<{ apikey?: string; authorization?: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    if (u.pathname === '/rest/v1/admins') {
      const h = new Headers(init?.headers);
      seenHeaders.push({
        apikey: h.get('apikey') ?? undefined,
        authorization: h.get('authorization') ?? undefined,
      });
      return Response.json([{ uid: '55360bae-bd34-4736-beaf-9734d2f8cb39', role: 'super_admin' }]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const newKeyEnv = makeEnv({
      SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_example_opaque_key',
    });
    const resNew = await verifyAdminRoleDetailed(
      { uid: '55360bae-bd34-4736-beaf-9734d2f8cb39', emailVerified: true, accessToken: 'user-jwt' },
      newKeyEnv
    );
    assert.equal(resNew.ok, true);
    assert.equal(resNew.role, 'super_admin');
    assert.equal(seenHeaders[0]?.apikey, 'sb_secret_example_opaque_key');
    assert.equal(seenHeaders[0]?.authorization, undefined);

    const legacyJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig';
    const legacyEnv = makeEnv({
      SUPABASE_SERVICE_ROLE_KEY: legacyJwt,
    });
    const resLegacy = await verifyAdminRoleDetailed(
      { uid: '55360bae-bd34-4736-beaf-9734d2f8cb39', emailVerified: true, accessToken: 'user-jwt' },
      legacyEnv
    );
    assert.equal(resLegacy.ok, true);
    assert.equal(seenHeaders[1]?.apikey, legacyJwt);
    assert.equal(seenHeaders[1]?.authorization, `Bearer ${legacyJwt}`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Admin paged endpoints: upstream Supabase errors return JSON 502 instead of throwing unhandled Worker exception', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    if (u.pathname === '/auth/v1/user') {
      return Response.json({
        id: '55360bae-bd34-4736-beaf-9734d2f8cb39',
        email: 'sakib.protech@gmail.com',
        email_confirmed_at: '2026-01-01T00:00:00Z',
      });
    }
    if (u.pathname === '/rest/v1/admins') {
      return Response.json([{ uid: '55360bae-bd34-4736-beaf-9734d2f8cb39', role: 'super_admin' }]);
    }
    if (u.pathname === '/rest/v1/orders') {
      return new Response('permission denied for table orders', { status: 403 });
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const env = makeEnv();
    const res = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/orders?page=1&limit=20', {
        method: 'GET',
        headers: { Authorization: 'Bearer super-jwt' },
      }),
      env
    );
    assert.equal(res.status, 502);
    const body = (await res.json()) as { ok?: boolean; error?: string };
    assert.equal(body.ok, false);
    assert.ok(body.error?.includes('403') && body.error?.includes('orders'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('RBAC scoping: standard admin is blocked (403) from /api/admin/integrations and /api/agent-a while /api/admin/cms stays operational', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    const h = new Headers(init?.headers);
    const authHeader = h.get('Authorization') || '';

    if (u.pathname === '/auth/v1/user') {
      if (authHeader.includes('super-jwt')) {
        return Response.json({ id: 'uid-super-1', email: 'owner@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
      }
      return Response.json({ id: 'uid-ops-1', email: 'ops@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
    }
    if (u.pathname === '/rest/v1/admins') {
      if (u.search.includes('uid=eq.uid-super-1')) {
        return Response.json([{ uid: 'uid-super-1', role: 'super_admin' }]);
      }
      if (u.search.includes('uid=eq.uid-ops-1')) {
        return Response.json([{ uid: 'uid-ops-1', role: 'admin' }]);
      }
      return Response.json([]);
    }
    if (u.pathname === '/rest/v1/site_settings') {
      if (!init?.method || init.method === 'GET') {
        return Response.json([{ key: 'public', value: { cms: {}, tracking: {}, cmsVersions: [] } }]);
      }
      return Response.json([{ key: 'public' }]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const env = makeEnv({ GEMINI_API_KEY: 'gm-test-key' });

    // Standard admin cannot call POST /api/admin/integrations -> 403
    const opsIntRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ops-jwt' },
        body: JSON.stringify({ tracking: {}, agentConfig: { agentB: { enabled: true } }, cms: {} }),
      }),
      env
    );
    assert.equal(opsIntRes.status, 403);

    // Standard admin cannot call POST /api/agent-a -> 403
    const opsAgentRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/agent-a', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ops-jwt' },
        body: JSON.stringify({ action: 'test_connection' }),
      }),
      env
    );
    assert.equal(opsAgentRes.status, 403);

    // Standard admin CAN call POST /api/admin/cms -> 200
    const opsCmsRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/cms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ops-jwt' },
        body: JSON.stringify({ cms: { brandNameEn: 'DP Fashion' } }),
      }),
      env
    );
    assert.equal(opsCmsRes.status, 200);

    // Super admin CAN call POST /api/admin/integrations -> 200
    const superIntRes = await handleWorkerRequest(
      new Request('https://dpfashion.com/api/admin/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer super-jwt' },
        body: JSON.stringify({ tracking: {}, agentConfig: { agentB: { enabled: true } }, cms: {} }),
      }),
      env
    );
    assert.equal(superIntRes.status, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

