import type { Order } from '../../src/lib/commerce';
import { resolveCanonicalAppOrigin } from '../../src/lib/domainConfig';
import { toReadableErrorMessage } from '../../src/lib/readableError';
import {
  fetchWithTimeout,
  hasSupabaseServiceRole,
  logWorkerEvent,
  supabaseRestGetOne,
  supabaseRestUpdate,
  supabaseRestUpsert,
  type WorkerEnv,
} from '../supabaseAuth';

export interface RocketConfigStatus {
  configured: boolean;
  sandbox: boolean;
  baseUrl: string;
}

export function getRocketConfigStatus(env: WorkerEnv): RocketConfigStatus {
  const merchantId = (env.ROCKET_MERCHANT_ID || '').trim();
  const secret = (env.ROCKET_MERCHANT_SECRET || '').trim();
  const sandbox = (env.ROCKET_SANDBOX || 'true').trim().toLowerCase() !== 'false';
  const customBase = (env.ROCKET_BASE_URL || '').trim().replace(/\/+$/, '');
  const baseUrl =
    customBase && customBase.startsWith('https://')
      ? customBase
      : sandbox
        ? 'https://sandbox.dutchbanglabank.com/rocket/api'
        : 'https://ecom.dutchbanglabank.com/rocket/api';

  return {
    configured: Boolean(merchantId && secret),
    sandbox,
    baseUrl,
  };
}

export async function initiateRocketSession(params: {
  order: Order;
  appOrigin: string;
  env: WorkerEnv;
}): Promise<
  | { ok: true; gatewayUrl: string; tranId: string }
  | { ok: false; status: number; error: string }
> {
  const { order, appOrigin, env } = params;
  const cfg = getRocketConfigStatus(env);
  if (!cfg.configured) {
    return { ok: false, status: 503, error: 'Rocket (DBBL) merchant credentials are not configured.' };
  }
  if (!hasSupabaseServiceRole(env)) {
    return { ok: false, status: 503, error: 'Database service credentials are required for Rocket checkout.' };
  }

  const origin = appOrigin.replace(/\/+$/, '');
  const tranId = `RKT-${order.orderNumber}-${Date.now().toString(36).toUpperCase()}`;

  try {
    const res = await fetchWithTimeout(
      `${cfg.baseUrl}/payment/initiate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Merchant-Id': (env.ROCKET_MERCHANT_ID || '').trim(),
          'X-Merchant-Secret': (env.ROCKET_MERCHANT_SECRET || '').trim(),
        },
        body: JSON.stringify({
          tranId,
          orderNumber: order.orderNumber,
          amountBDT: Math.round(order.totalBDT),
          currency: 'BDT',
          customerPhone: order.customerPhone,
          callbackUrl: `${origin}/api/payments/rocket/callback?tranId=${encodeURIComponent(tranId)}`,
        }),
      },
      12000
    );
    const data = (await res.json().catch(() => null)) as {
      redirectUrl?: string;
      sessionKey?: string;
      error?: string;
    } | null;

    if (!res.ok || !data?.redirectUrl) {
      return {
        ok: false,
        status: 502,
        error: data?.error || 'Rocket session initiation failed.',
      };
    }

    const nowIso = new Date().toISOString();
    await supabaseRestUpsert({
      table: 'payment_transactions',
      row: {
        id: `ptx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        tran_id: tranId,
        order_id: order.id,
        order_number: order.orderNumber,
        gateway: 'rocket',
        amount_bdt: Math.round(order.totalBDT),
        currency: 'BDT',
        status: 'initiated',
        session_key: data.sessionKey || tranId,
        created_at: nowIso,
        updated_at: nowIso,
      },
      env,
    });

    return {
      ok: true,
      gatewayUrl: data.redirectUrl,
      tranId,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: toReadableErrorMessage(err, 'Unable to connect to Rocket gateway.'),
    };
  }
}

export async function handleRocketCallback(request: Request, env: WorkerEnv): Promise<Response> {
  const appOrigin = resolveCanonicalAppOrigin(request.url, env.APP_URL);
  const url = new URL(request.url);
  const tranId = (url.searchParams.get('tranId') || url.searchParams.get('tran_id') || '').trim();
  const status = (url.searchParams.get('status') || '').trim().toLowerCase();
  const bankRef = (url.searchParams.get('bankRef') || url.searchParams.get('trxId') || '').trim();

  const redirect = (orderNum: string | undefined, flag: string) => {
    const qs = new URLSearchParams();
    if (orderNum) qs.set('order', orderNum);
    qs.set('payment', flag);
    return new Response(null, {
      status: 302,
      headers: { Location: `${appOrigin}/track?${qs.toString()}` },
    });
  };

  if (!hasSupabaseServiceRole(env) || !tranId) {
    return redirect(undefined, status === 'cancelled' || status === 'cancel' ? 'cancelled' : 'failed');
  }

  const txRow = await supabaseRestGetOne(
    'payment_transactions',
    `tran_id=eq.${encodeURIComponent(tranId)}&select=*`,
    env
  );
  if (!txRow) return redirect(undefined, 'failed');

  const orderId = String(txRow.order_id || '');
  const orderNumber = String(txRow.order_number || '');
  const nowIso = new Date().toISOString();

  if (status === 'cancelled' || status === 'cancel' || status === 'failed') {
    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
      patch: { status: status.startsWith('cancel') ? 'cancelled' : 'failed', updated_at: nowIso },
      env,
    }).catch(() => undefined);
    return redirect(orderNumber, status.startsWith('cancel') ? 'cancelled' : 'failed');
  }

  const cfg = getRocketConfigStatus(env);
  if (!cfg.configured) return redirect(orderNumber, 'failed');

  try {
    const verifyRes = await fetchWithTimeout(
      `${cfg.baseUrl}/payment/verify?tranId=${encodeURIComponent(tranId)}`,
      {
        method: 'GET',
        headers: {
          'X-Merchant-Id': (env.ROCKET_MERCHANT_ID || '').trim(),
          'X-Merchant-Secret': (env.ROCKET_MERCHANT_SECRET || '').trim(),
        },
      },
      10000
    );
    const verifyJson = (await verifyRes.json().catch(() => null)) as {
      status?: string;
      amountBDT?: number;
      bankRef?: string;
    } | null;

    const paidAmount = Number(verifyJson?.amountBDT || 0);
    const expectedAmount = Number(txRow.amount_bdt || 0);
    const verified =
      verifyRes.ok &&
      (String(verifyJson?.status || '').toLowerCase() === 'valid' ||
        String(verifyJson?.status || '').toLowerCase() === 'success') &&
      Math.abs(paidAmount - expectedAmount) <= 0.01;

    if (!verified) {
      logWorkerEvent('warn', 'rocket_verify_mismatch', { orderNumber, tranId, paidAmount, expectedAmount });
      return redirect(orderNumber, 'failed');
    }

    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
      patch: {
        status: 'validated',
        bank_tran_id: verifyJson?.bankRef || bankRef || tranId,
        validated_at: nowIso,
        updated_at: nowIso,
      },
      env,
    });

    if (orderId) {
      await supabaseRestUpdate({
        table: 'orders',
        filterQuery: `id=eq.${encodeURIComponent(orderId)}`,
        patch: {
          payment_verification_status: 'verified',
          payment_gateway: 'rocket',
          payment_tx_id: tranId,
          payment_reference: verifyJson?.bankRef || bankRef || tranId,
          paid_at: nowIso,
          updated_at: nowIso,
        },
        env,
      });
    }

    return redirect(orderNumber, 'success');
  } catch {
    return redirect(orderNumber, 'failed');
  }
}
