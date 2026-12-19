import type { Order, PaymentMethod } from '../../src/lib/commerce';
import type { WorkerEnv } from '../supabaseAuth';
import type {
  PaymentAdapterAvailability,
  PaymentAdapterContract,
  PaymentInitiationResult,
  PaymentSubmissionValidationInput,
  PaymentSubmissionValidationResult,
} from './types';

export type DirectMerchantProvider = 'bkash_merchant_api' | 'nagad_merchant_api' | 'rocket_merchant_api';

export interface DirectMerchantGatewayConfig {
  provider: DirectMerchantProvider;
  configured: boolean;
  sandbox: boolean;
}

/**
 * Isolated Direct Merchant API Adapter Skeleton (DISABLED by default).
 * Architecture Freeze v1.4 Section 10.3: Future Direct bKash/Nagad/Rocket Merchant
 * API integrations plug in here without altering Manual MFS or SSLCommerz flows.
 * Intentionally remains disabled until owner provisions dedicated merchant credentials
 * and enables direct API checkout explicitly.
 */
export function getDirectMerchantProviderStatus(
  provider: DirectMerchantProvider,
  env: WorkerEnv
): DirectMerchantGatewayConfig {
  const rec = env as unknown as Record<string, string | undefined>;
  const hasFlag = (rec.DIRECT_MFS_API_ENABLED || '').trim().toLowerCase() === 'true';

  if (provider === 'bkash_merchant_api') {
    const configured = Boolean(
      hasFlag &&
        rec.BKASH_APP_KEY?.trim() &&
        rec.BKASH_APP_SECRET?.trim() &&
        rec.BKASH_USERNAME?.trim() &&
        rec.BKASH_PASSWORD?.trim()
    );
    return { provider, configured, sandbox: (rec.BKASH_SANDBOX || 'true') !== 'false' };
  }

  if (provider === 'nagad_merchant_api') {
    const configured = Boolean(
      hasFlag &&
        rec.NAGAD_MERCHANT_ID?.trim() &&
        rec.NAGAD_PRIVATE_KEY?.trim() &&
        rec.NAGAD_PUBLIC_KEY?.trim()
    );
    return { provider, configured, sandbox: (rec.NAGAD_SANDBOX || 'true') !== 'false' };
  }

  const configured = Boolean(
    hasFlag && rec.ROCKET_MERCHANT_ID?.trim() && rec.ROCKET_API_KEY?.trim()
  );
  return { provider, configured, sandbox: (rec.ROCKET_SANDBOX || 'true') !== 'false' };
}

export function resolveDirectMerchantProviderForMethod(
  method: PaymentMethod
): DirectMerchantProvider | null {
  if (method === 'bkash') return 'bkash_merchant_api';
  if (method === 'nagad') return 'nagad_merchant_api';
  if (method === 'rocket') return 'rocket_merchant_api';
  return null;
}

export const directMerchantAdapter: PaymentAdapterContract = {
  id: 'direct_merchant_api',
  supportedMethods: ['bkash', 'nagad', 'rocket'],

  getAvailability(_env: WorkerEnv): PaymentAdapterAvailability {
    // Strictly disabled in checkout until dedicated merchant credentials & explicit cutover
    return {
      adapterId: 'direct_merchant_api',
      configured: false,
      enabledInCheckout: false,
      mode: 'disabled_skeleton',
      reason: 'Direct MFS Merchant APIs are staged/isolated and disabled until owner credentials are provisioned.',
    };
  },

  validateSubmission(_input: PaymentSubmissionValidationInput): PaymentSubmissionValidationResult {
    return {
      ok: false,
      status: 503,
      error: 'Direct MFS Merchant API is not enabled. Use Manual MFS verification instead.',
    };
  },

  async initiatePayment(_params: {
    order: Order;
    appOrigin: string;
    env: WorkerEnv;
  }): Promise<PaymentInitiationResult> {
    return {
      ok: false,
      adapterId: 'direct_merchant_api',
      status: 503,
      error: 'Direct MFS Merchant API is staged and disabled.',
    };
  },
};
