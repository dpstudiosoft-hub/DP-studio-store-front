import type { Order, PaymentMethod } from '../../src/lib/commerce';
import type { WorkerEnv } from '../supabaseAuth';
import {
  getBkashConfigStatus,
  handleBkashCallback,
  initiateBkashSession,
  refundBkashPayment,
} from './bkash';
import {
  decryptNagadSensitiveData,
  encryptNagadPayload,
  getNagadConfigStatus,
  handleNagadCallback,
  initiateNagadSession,
  signNagadPayload,
} from './nagad';
import {
  getRocketConfigStatus,
  handleRocketCallback,
  initiateRocketSession,
} from './rocket';
import { directMerchantAdapter } from './directMerchantAdapter';
import { MANUAL_MFS_METHODS, manualMfsAdapter } from './manualMfsAdapter';
import { sslcommerzAdapter } from './sslcommerzAdapter';
import {
  canDispatchOrderWithPayment,
  type PaymentAdapterAvailability,
  type PaymentAdapterContract,
  type PaymentInitiationResult,
  type PaymentSubmissionValidationInput,
  type PaymentSubmissionValidationResult,
} from './types';

export {
  canDispatchOrderWithPayment,
  decryptNagadSensitiveData,
  directMerchantAdapter,
  encryptNagadPayload,
  getBkashConfigStatus,
  getNagadConfigStatus,
  getRocketConfigStatus,
  handleBkashCallback,
  handleNagadCallback,
  handleRocketCallback,
  initiateBkashSession,
  initiateNagadSession,
  initiateRocketSession,
  manualMfsAdapter,
  refundBkashPayment,
  signNagadPayload,
  sslcommerzAdapter,
};
export type {
  PaymentAdapterAvailability,
  PaymentAdapterContract,
  PaymentInitiationResult,
  PaymentSubmissionValidationInput,
  PaymentSubmissionValidationResult,
};

const codAdapter: PaymentAdapterContract = {
  id: 'cod',
  supportedMethods: ['cod'],
  getAvailability(): PaymentAdapterAvailability {
    return {
      adapterId: 'cod',
      configured: true,
      enabledInCheckout: true,
      mode: 'manual',
    };
  },
  validateSubmission(input: PaymentSubmissionValidationInput): PaymentSubmissionValidationResult {
    return {
      ok: true,
      adapterId: 'cod',
      initialVerificationStatus: 'pending_cod',
      normalizedReference: (input.paymentReference || '').trim().slice(0, 120),
    };
  },
  async initiatePayment(_params: {
    order: Order;
    appOrigin: string;
    env: WorkerEnv;
  }): Promise<PaymentInitiationResult> {
    return {
      ok: true,
      adapterId: 'cod',
      status: 200,
      paymentGateway: 'cod',
    };
  },
};

export function resolvePaymentAdapter(method: PaymentMethod): PaymentAdapterContract {
  if (method === 'card') return sslcommerzAdapter;
  if (MANUAL_MFS_METHODS.has(method)) return manualMfsAdapter;
  return codAdapter;
}

export function getPaymentAdaptersHealth(env: WorkerEnv): {
  cod: PaymentAdapterAvailability;
  manualMfs: PaymentAdapterAvailability;
  sslcommerz: PaymentAdapterAvailability;
  directMerchantApi: PaymentAdapterAvailability;
} {
  return {
    cod: codAdapter.getAvailability(env),
    manualMfs: manualMfsAdapter.getAvailability(env),
    sslcommerz: sslcommerzAdapter.getAvailability(env),
    directMerchantApi: directMerchantAdapter.getAvailability(env),
  };
}
