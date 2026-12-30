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

export interface NagadConfigStatus {
  configured: boolean;
  sandbox: boolean;
  baseUrl: string;
}

export function getNagadConfigStatus(env: WorkerEnv): NagadConfigStatus {
  const merchantId = (env.NAGAD_MERCHANT_ID || '').trim();
  const publicKey = (env.NAGAD_PUBLIC_KEY || '').trim();
  const privateKey = (env.NAGAD_PRIVATE_KEY || '').trim();
  const sandbox = (env.NAGAD_SANDBOX || 'true').trim().toLowerCase() !== 'false';
  const customBase = (env.NAGAD_BASE_URL || '').trim().replace(/\/+$/, '');
  const baseUrl =
    customBase && customBase.startsWith('https://')
      ? customBase
      : sandbox
        ? 'https://sandbox-ssl.mynagad.com/api/dfs'
        : 'https://api.mynagad.com/api/dfs';

  return {
    configured: Boolean(merchantId && publicKey && privateKey),
    sandbox,
    baseUrl,
  };
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const normalized = pem.replace(/(?:\\r)?\\n/g, '\n');
  const cleaned = normalized
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function encryptNagadPayload(
  payload: Record<string, unknown>,
  nagadPublicKeyPem: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'spki',
    pemToArrayBuffer(nagadPublicKeyPem),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt']
  );
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, encoded);
  return arrayBufferToBase64(encrypted);
}

export async function signNagadPayload(
  payload: Record<string, unknown>,
  merchantPrivateKeyPem: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(merchantPrivateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const signature = await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, key, encoded);
  return arrayBufferToBase64(signature);
}

export async function decryptNagadSensitiveData(
  encryptedBase64: string,
  merchantPrivateKeyPem: string
): Promise<Record<string, unknown>> {
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(merchantPrivateKeyPem),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['decrypt']
  );
  const decrypted = await crypto.subtle.decrypt(
    { name: 'RSA-OAEP' },
    key,
    base64ToArrayBuffer(encryptedBase64)
  );
  const decoded = new TextDecoder().decode(decrypted);
  return JSON.parse(decoded) as Record<string, unknown>;
}

export async function initiateNagadSession(params: {
  order: Order;
  appOrigin: string;
  env: WorkerEnv;
}): Promise<
  | { ok: true; gatewayUrl: string; paymentRefId: string; tranId: string }
  | { ok: false; status: number; error: string }
> {
  const { order, appOrigin, env } = params;
  const cfg = getNagadConfigStatus(env);
  if (!cfg.configured) {
    return { ok: false, status: 503, error: 'Nagad merchant credentials are not configured.' };
  }
  if (!hasSupabaseServiceRole(env)) {
    return { ok: false, status: 503, error: 'Database service credentials are required for Nagad checkout.' };
  }

  const merchantId = (env.NAGAD_MERCHANT_ID || '').trim();
  const origin = appOrigin.replace(/\/+$/, '');
  const tranId = `NGD${order.orderNumber.replace(/[^A-Z0-9]/gi, '').slice(-12)}${Date.now().toString().slice(-6)}`;
  const timestamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const sensitiveInit = {
    merchantId,
    datetime: timestamp,
    orderId: tranId,
    challenge: crypto.randomUUID().replace(/-/g, '').slice(0, 32),
  };

  try {
    const [sensitiveData, signature] = await Promise.all([
      encryptNagadPayload(sensitiveInit, env.NAGAD_PUBLIC_KEY!),
      signNagadPayload(sensitiveInit, env.NAGAD_PRIVATE_KEY!),
    ]);

    const initRes = await fetchWithTimeout(
      `${cfg.baseUrl}/check-out/initialize/${encodeURIComponent(merchantId)}/${encodeURIComponent(tranId)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-KM-Api-Version': 'v-0.2.0',
          'X-KM-IP-V4': '127.0.0.1',
          'X-KM-Client-Type': 'PC_WEB',
        },
        body: JSON.stringify({
          dateTime: timestamp,
          sensitiveData,
          signature,
        }),
      },
      12000
    );

    const initJson = (await initRes.json().catch(() => null)) as {
      sensitiveData?: string;
      reason?: string;
    } | null;

    if (!initRes.ok || !initJson?.sensitiveData) {
      return {
        ok: false,
        status: 502,
        error: initJson?.reason || 'Nagad initialization failed.',
      };
    }

    const decrypted = await decryptNagadSensitiveData(initJson.sensitiveData, env.NAGAD_PRIVATE_KEY!);
    const paymentRefId = String(decrypted.paymentReferenceId || '');
    const challenge = String(decrypted.challenge || '');
    if (!paymentRefId) {
      return { ok: false, status: 502, error: 'Nagad missing payment reference ID.' };
    }

    const completePayload = {
      merchantId,
      orderId: tranId,
      currencyCode: '050',
      amount: String(Math.round(order.totalBDT)),
      challenge,
    };

    const [completeSensitive, completeSig] = await Promise.all([
      encryptNagadPayload(completePayload, env.NAGAD_PUBLIC_KEY!),
      signNagadPayload(completePayload, env.NAGAD_PRIVATE_KEY!),
    ]);

    const completeRes = await fetchWithTimeout(
      `${cfg.baseUrl}/check-out/complete/${encodeURIComponent(paymentRefId)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-KM-Api-Version': 'v-0.2.0',
          'X-KM-IP-V4': '127.0.0.1',
          'X-KM-Client-Type': 'PC_WEB',
        },
        body: JSON.stringify({
          sensitiveData: completeSensitive,
          signature: completeSig,
          merchantCallbackURL: `${origin}/api/payments/nagad/callback?tranId=${encodeURIComponent(tranId)}`,
        }),
      },
      12000
    );

    const completeJson = (await completeRes.json().catch(() => null)) as {
      callBackUrl?: string;
      reason?: string;
    } | null;

    if (!completeRes.ok || !completeJson?.callBackUrl) {
      return {
        ok: false,
        status: 502,
        error: completeJson?.reason || 'Nagad checkout completion URL could not be created.',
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
        gateway: 'nagad',
        amount_bdt: Math.round(order.totalBDT),
        currency: 'BDT',
        status: 'initiated',
        session_key: paymentRefId,
        created_at: nowIso,
        updated_at: nowIso,
      },
      env,
    });

    return {
      ok: true,
      gatewayUrl: completeJson.callBackUrl,
      paymentRefId,
      tranId,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: toReadableErrorMessage(err, 'Unable to reach Nagad gateway.'),
    };
  }
}

export async function handleNagadCallback(request: Request, env: WorkerEnv): Promise<Response> {
  const appOrigin = resolveCanonicalAppOrigin(request.url, env.APP_URL);
  const url = new URL(request.url);
  const paymentRefId = (url.searchParams.get('payment_ref_id') || '').trim();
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

  if (!hasSupabaseServiceRole(env) || !paymentRefId) {
    return redirect(undefined, status === 'cancelled' || status === 'cancel' ? 'cancelled' : 'failed');
  }

  const txRow = tranId
    ? await supabaseRestGetOne('payment_transactions', `tran_id=eq.${encodeURIComponent(tranId)}&select=*`, env)
    : await supabaseRestGetOne('payment_transactions', `session_key=eq.${encodeURIComponent(paymentRefId)}&select=*`, env);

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

  const cfg = getNagadConfigStatus(env);
  if (!cfg.configured) return redirect(orderNumber, 'failed');

  try {
    const verifyRes = await fetchWithTimeout(
      `${cfg.baseUrl}/verify/payment/${encodeURIComponent(paymentRefId)}`,
      { method: 'GET' },
      10000
    );
    const verifyJson = (await verifyRes.json().catch(() => null)) as {
      status?: string;
      issuerPaymentRefNo?: string;
      amount?: string | number;
    } | null;

    const paidAmount = Number(verifyJson?.amount || 0);
    const expectedAmount = Number(txRow.amount_bdt || 0);
    const ok =
      verifyRes.ok &&
      String(verifyJson?.status || '').toLowerCase() === 'success' &&
      Math.abs(paidAmount - expectedAmount) <= 0.01;

    if (!ok) {
      logWorkerEvent('warn', 'nagad_verify_mismatch', { orderNumber, paymentRefId, paidAmount, expectedAmount });
      return redirect(orderNumber, 'failed');
    }

    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
      patch: {
        status: 'validated',
        bank_tran_id: verifyJson?.issuerPaymentRefNo || paymentRefId,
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
          payment_gateway: 'nagad',
          payment_tx_id: String(txRow.tran_id || paymentRefId),
          payment_reference: verifyJson?.issuerPaymentRefNo || paymentRefId,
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
