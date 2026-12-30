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

export interface BkashConfigStatus {
  configured: boolean;
  sandbox: boolean;
  baseUrl: string;
}

export function getBkashConfigStatus(env: WorkerEnv): BkashConfigStatus {
  const appKey = (env.BKASH_APP_KEY || '').trim();
  const appSecret = (env.BKASH_APP_SECRET || '').trim();
  const username = (env.BKASH_USERNAME || '').trim();
  const password = (env.BKASH_PASSWORD || '').trim();
  const sandbox = (env.BKASH_SANDBOX || 'true').trim().toLowerCase() !== 'false';
  const customBase = (env.BKASH_BASE_URL || '').trim().replace(/\/+$/, '');
  const baseUrl =
    customBase && customBase.startsWith('https://')
      ? customBase
      : sandbox
        ? 'https://tokenized.sandbox.bka.sh/v1.2.0-beta'
        : 'https://tokenized.pay.bka.sh/v1.2.0-beta';

  return {
    configured: Boolean(appKey && appSecret && username && password),
    sandbox,
    baseUrl,
  };
}

async function grantBkashToken(
  env: WorkerEnv,
  cfg: BkashConfigStatus
): Promise<{ ok: true; idToken: string } | { ok: false; status: number; error: string }> {
  try {
    const res = await fetchWithTimeout(
      `${cfg.baseUrl}/tokenized/checkout/token/grant`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          username: (env.BKASH_USERNAME || '').trim(),
          password: (env.BKASH_PASSWORD || '').trim(),
        },
        body: JSON.stringify({
          app_key: (env.BKASH_APP_KEY || '').trim(),
          app_secret: (env.BKASH_APP_SECRET || '').trim(),
        }),
      },
      10000
    );
    const data = (await res.json().catch(() => null)) as { id_token?: string; statusMessage?: string } | null;
    if (!res.ok || !data?.id_token) {
      return {
        ok: false,
        status: 502,
        error: data?.statusMessage || `bKash token grant failed (HTTP ${res.status}).`,
      };
    }
    return { ok: true, idToken: data.id_token };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: toReadableErrorMessage(err, 'Unable to reach bKash token service.'),
    };
  }
}

export async function initiateBkashSession(params: {
  order: Order;
  appOrigin: string;
  env: WorkerEnv;
}): Promise<
  | { ok: true; gatewayUrl: string; paymentId: string; tranId: string }
  | { ok: false; status: number; error: string }
> {
  const { order, appOrigin, env } = params;
  const cfg = getBkashConfigStatus(env);
  if (!cfg.configured) {
    return { ok: false, status: 503, error: 'bKash tokenized merchant credentials are not configured.' };
  }
  if (!hasSupabaseServiceRole(env)) {
    return { ok: false, status: 503, error: 'Database service credentials are required for bKash checkout.' };
  }

  const tokenRes = await grantBkashToken(env, cfg);
  if (!tokenRes.ok) return tokenRes;

  const origin = appOrigin.replace(/\/+$/, '');
  const tranId = `BK-${order.orderNumber}-${Date.now().toString(36).toUpperCase()}`;

  try {
    const createRes = await fetchWithTimeout(
      `${cfg.baseUrl}/tokenized/checkout/create`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: tokenRes.idToken,
          'X-App-Key': (env.BKASH_APP_KEY || '').trim(),
        },
        body: JSON.stringify({
          mode: '0011',
          payerReference: order.customerPhone || order.orderNumber,
          callbackURL: `${origin}/api/payments/bkash/callback?tranId=${encodeURIComponent(tranId)}`,
          amount: String(Math.round(order.totalBDT)),
          currency: 'BDT',
          intent: 'sale',
          merchantInvoiceNumber: order.orderNumber,
        }),
      },
      12000
    );
    const data = (await createRes.json().catch(() => null)) as {
      paymentID?: string;
      bkashURL?: string;
      statusMessage?: string;
    } | null;

    if (!createRes.ok || !data?.paymentID || !data?.bkashURL) {
      return {
        ok: false,
        status: 502,
        error: data?.statusMessage || 'bKash session creation failed.',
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
        gateway: 'bkash',
        amount_bdt: Math.round(order.totalBDT),
        currency: 'BDT',
        status: 'initiated',
        session_key: data.paymentID,
        created_at: nowIso,
        updated_at: nowIso,
      },
      env,
    });

    return {
      ok: true,
      gatewayUrl: data.bkashURL,
      paymentId: data.paymentID,
      tranId,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: toReadableErrorMessage(err, 'Unable to initialize bKash payment.'),
    };
  }
}

export async function handleBkashCallback(request: Request, env: WorkerEnv): Promise<Response> {
  const appOrigin = resolveCanonicalAppOrigin(request.url, env.APP_URL);
  const url = new URL(request.url);
  const paymentId = (url.searchParams.get('paymentID') || '').trim();
  const status = (url.searchParams.get('status') || '').trim().toLowerCase();
  const tranId = (url.searchParams.get('tranId') || '').trim();

  const redirect = (orderNum: string | undefined, flag: string) => {
    const qs = new URLSearchParams();
    if (orderNum) qs.set('order', orderNum);
    qs.set('payment', flag);
    return new Response(null, {
      status: 302,
      headers: { Location: `${appOrigin}/track?${qs.toString()}` },
    });
  };

  if (!hasSupabaseServiceRole(env) || !paymentId) {
    return redirect(undefined, status === 'cancel' ? 'cancelled' : 'failed');
  }

  const txRow = tranId
    ? await supabaseRestGetOne('payment_transactions', `tran_id=eq.${encodeURIComponent(tranId)}&select=*`, env)
    : await supabaseRestGetOne('payment_transactions', `session_key=eq.${encodeURIComponent(paymentId)}&select=*`, env);

  if (!txRow) {
    return redirect(undefined, 'failed');
  }

  const orderId = String(txRow.order_id || '');
  const orderNumber = String(txRow.order_number || '');
  const nowIso = new Date().toISOString();

  if (status === 'cancel' || status === 'failure') {
    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
      patch: { status: status === 'cancel' ? 'cancelled' : 'failed', updated_at: nowIso },
      env,
    }).catch(() => undefined);
    return redirect(orderNumber, status === 'cancel' ? 'cancelled' : 'failed');
  }

  const cfg = getBkashConfigStatus(env);
  if (!cfg.configured) {
    return redirect(orderNumber, 'failed');
  }

  const tokenRes = await grantBkashToken(env, cfg);
  if (!tokenRes.ok) {
    return redirect(orderNumber, 'failed');
  }

  try {
    const execRes = await fetchWithTimeout(
      `${cfg.baseUrl}/tokenized/checkout/execute`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: tokenRes.idToken,
          'X-App-Key': (env.BKASH_APP_KEY || '').trim(),
        },
        body: JSON.stringify({ paymentID: paymentId }),
      },
      12000
    );
    const execData = (await execRes.json().catch(() => null)) as {
      transactionStatus?: string;
      trxID?: string;
      amount?: string | number;
    } | null;

    const paidAmount = Number(execData?.amount || 0);
    const expectedAmount = Number(txRow.amount_bdt || 0);
    const completed =
      execRes.ok &&
      String(execData?.transactionStatus || '').toLowerCase() === 'completed' &&
      Math.abs(paidAmount - expectedAmount) <= 0.01;

    if (!completed) {
      logWorkerEvent('warn', 'bkash_execute_mismatch', { orderNumber, paymentId, paidAmount, expectedAmount });
      return redirect(orderNumber, 'failed');
    }

    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
      patch: {
        status: 'validated',
        bank_tran_id: execData?.trxID || paymentId,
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
          payment_gateway: 'bkash',
          payment_tx_id: String(txRow.tran_id || paymentId),
          payment_reference: execData?.trxID || paymentId,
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

export async function refundBkashPayment(params: {
  paymentId: string;
  trxId: string;
  amountBDT: number;
  sku?: string;
  reason?: string;
  env: WorkerEnv;
}): Promise<{ ok: true; refundTrxId?: string } | { ok: false; status: number; error: string }> {
  const cfg = getBkashConfigStatus(params.env);
  if (!cfg.configured) {
    return { ok: false, status: 503, error: 'bKash merchant credentials are not configured on server.' };
  }
  const tokenRes = await grantBkashToken(params.env, cfg);
  if (!tokenRes.ok) return tokenRes;

  try {
    const res = await fetchWithTimeout(
      `${cfg.baseUrl}/tokenized/checkout/payment/refund`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: tokenRes.idToken,
          'X-App-Key': (params.env.BKASH_APP_KEY || '').trim(),
        },
        body: JSON.stringify({
          paymentID: params.paymentId,
          trxID: params.trxId,
          amount: String(Math.round(params.amountBDT)),
          sku: params.sku || 'DP-Fashion-Order',
          reason: params.reason || 'Customer Refund',
        }),
      },
      12000
    );
    const data = (await res.json().catch(() => null)) as {
      transactionStatus?: string;
      refundTrxID?: string;
      statusMessage?: string;
    } | null;

    if (!res.ok || String(data?.transactionStatus || '').toLowerCase() !== 'completed') {
      return {
        ok: false,
        status: 502,
        error: data?.statusMessage || `bKash refund failed (HTTP ${res.status}).`,
      };
    }

    return { ok: true, refundTrxId: data?.refundTrxID };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: toReadableErrorMessage(err, 'Unable to reach bKash refund API.'),
    };
  }
}
