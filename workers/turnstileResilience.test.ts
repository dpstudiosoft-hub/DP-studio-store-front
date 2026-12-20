import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyTurnstileToken, type WorkerEnv } from './supabaseAuth';

function makeProdEnv(overrides?: Partial<WorkerEnv>): WorkerEnv {
  return {
    ENVIRONMENT: 'production',
    ENABLE_MOCK_FALLBACK: 'false',
    SUPABASE_URL: 'https://sim.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    TURNSTILE_SECRET_KEY: 'real-secret-key',
    ALLOWED_ORIGINS: 'https://dpfashion.com',
    APP_URL: 'https://dpfashion.com',
    ...overrides,
  };
}

test('verifyTurnstileToken rejects non-empty honeypot even when allowFallback is true', async () => {
  const result = await verifyTurnstileToken(
    undefined,
    '203.0.113.10',
    makeProdEnv(),
    'dpfashion.com',
    { allowFallback: true, honeypot: 'https://spam.example' }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 400);
});

test('verifyTurnstileToken rejects missing token when allowFallback is omitted or false', async () => {
  const env = makeProdEnv();
  const r1 = await verifyTurnstileToken(undefined, '203.0.113.11', env, 'dpfashion.com');
  assert.equal(r1.ok, false);
  assert.equal(r1.status, 400);

  const r2 = await verifyTurnstileToken('', '203.0.113.11', env, 'dpfashion.com', {
    allowFallback: false,
  });
  assert.equal(r2.ok, false);
  assert.equal(r2.status, 400);
});

test('verifyTurnstileToken allows missing token ONLY when allowFallback is true', async () => {
  const env = makeProdEnv();
  const result = await verifyTurnstileToken(undefined, '203.0.113.12', env, 'dpfashion.com', {
    allowFallback: true,
    honeypot: '',
  });
  assert.equal(result.ok, true);
  assert.equal(result.usedFallback, true);
  assert.equal(result.reason, 'client_unavailable_fallback');
});

test('verifyTurnstileToken rejects forged/invalid token even when allowFallback is true', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  try {
    const result = await verifyTurnstileToken('forged-token', '203.0.113.13', makeProdEnv(), 'dpfashion.com', {
      allowFallback: true,
    });
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
    assert.equal(result.usedFallback, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('verifyTurnstileToken falls back when siteverify is unreachable only if allowFallback is true', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError('Network failure reaching Cloudflare Turnstile');
  };
  try {
    const strict = await verifyTurnstileToken(
      'pending-token',
      '203.0.113.14',
      makeProdEnv(),
      'dpfashion.com'
    );
    assert.equal(strict.ok, false);
    assert.equal(strict.status, 503);

    const resilient = await verifyTurnstileToken(
      'pending-token',
      '203.0.113.14',
      makeProdEnv(),
      'dpfashion.com',
      { allowFallback: true }
    );
    assert.equal(resilient.ok, true);
    assert.equal(resilient.usedFallback, true);
    assert.equal(resilient.reason, 'siteverify_unreachable_fallback');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
