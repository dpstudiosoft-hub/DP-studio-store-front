import type { Order } from '../../src/lib/commerce';
import type { WorkerEnv } from '../supabaseAuth';
import type {
  PaymentAdapterAvailability,
  PaymentAdapterContract,
  PaymentInitiationResult,
  PaymentSubmissionValidationInput,
  PaymentSubmissionValidationResult,
} from './types';

export const MANUAL_MFS_METHODS = new Set(['bkash', 'nagad', 'rocket']);

export const manualMfsAdapter: PaymentAdapterContract = {
  id: 'manual_mfs',
  supportedMethods: ['bkash', 'nagad', 'rocket'],

  getAvailability(_env: WorkerEnv): PaymentAdapterAvailability {
    return {
      adapterId: 'manual_mfs',
      configured: true,
      enabledInCheckout: true,
      mode: 'manual',
    };
  },

  validateSubmission(input: PaymentSubmissionValidationInput): PaymentSubmissionValidationResult {
    const ref = (input.paymentReference || '').trim();
    if (ref.length < 4) {
      return {
        ok: false,
        status: 400,
        error: 'Please enter your Transaction ID (TrxID) or sender number (at least 4 characters).',
      };
    }
    return {
      ok: true,
      adapterId: 'manual_mfs',
      initialVerificationStatus: 'manual_unverified',
      normalizedReference: ref.slice(0, 120),
    };
  },

  async initiatePayment(_params: {
    order: Order;
    appOrigin: string;
    env: WorkerEnv;
  }): Promise<PaymentInitiationResult> {
    return {
      ok: true,
      adapterId: 'manual_mfs',
      status: 200,
      paymentGateway: 'manual_mfs',
    };
  },
};
