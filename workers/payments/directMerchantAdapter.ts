import type { Order } from '../../src/lib/commerce';
import type { WorkerEnv } from '../supabaseAuth';
import type {
  PaymentAdapterAvailability,
  PaymentAdapterContract,
  PaymentInitiationResult,
  PaymentSubmissionValidationInput,
  PaymentSubmissionValidationResult,
} from './types';

/**
 * Isolated Direct Merchant API Adapter Skeleton (DISABLED by default).
 * Future Direct bKash/Nagad/Rocket Merchant API integrations plug in here
 * without altering Manual MFS or SSLCommerz flows.
 */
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
