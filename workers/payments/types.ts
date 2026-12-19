import type {
  Order,
  OrderStatus,
  PaymentMethod,
  PaymentVerificationStatus,
} from '../../src/lib/commerce';
import type { WorkerEnv } from '../supabaseAuth';

export type PaymentAdapterId =
  | 'cod'
  | 'manual_mfs'
  | 'sslcommerz'
  | 'direct_merchant_api';

export interface PaymentAdapterAvailability {
  adapterId: PaymentAdapterId;
  configured: boolean;
  enabledInCheckout: boolean;
  mode: 'manual' | 'gateway' | 'sandbox' | 'live' | 'disabled_skeleton';
  reason?: string;
}

export interface PaymentSubmissionValidationInput {
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  hasProofUpload?: boolean;
  customerEmail?: string;
  idempotencyKey?: string;
  cmsPaymentConfig?: {
    methods?: Record<string, { enabled?: boolean; apiConnectionStatus?: string }>;
  };
  env: WorkerEnv;
}

export type PaymentSubmissionValidationResult =
  | {
      ok: true;
      adapterId: PaymentAdapterId;
      initialVerificationStatus: PaymentVerificationStatus;
      normalizedReference: string;
    }
  | { ok: false; error: string; status?: number };

export interface PaymentInitiationResult {
  ok: boolean;
  adapterId: PaymentAdapterId;
  status: number;
  gatewayUrl?: string;
  tranId?: string;
  paymentGateway?: string;
  error?: string;
}

export interface PaymentAdapterContract {
  readonly id: PaymentAdapterId;
  readonly supportedMethods: ReadonlyArray<PaymentMethod>;
  getAvailability(env: WorkerEnv): PaymentAdapterAvailability;
  validateSubmission(input: PaymentSubmissionValidationInput): PaymentSubmissionValidationResult;
  initiatePayment(params: {
    order: Order;
    appOrigin: string;
    env: WorkerEnv;
  }): Promise<PaymentInitiationResult>;
}

export function canDispatchOrderWithPayment(params: {
  paymentMethod: string;
  paymentVerificationStatus: string;
  targetStatus?: OrderStatus;
}): { allowed: true } | { allowed: false; error: string } {
  const isFulfillmentDispatch =
    params.targetStatus === 'shipped' || params.targetStatus === 'delivered';
  if (!isFulfillmentDispatch) {
    return { allowed: true };
  }

  const method = params.paymentMethod.trim().toLowerCase();
  if (method === 'bkash' || method === 'nagad' || method === 'rocket') {
    if (params.paymentVerificationStatus !== 'verified') {
      return {
        allowed: false,
        error:
          'Manual MFS payments (bKash/Nagad/Rocket) must be verified as Paid before shipping or delivery.',
      };
    }
  }

  if (method === 'card' && params.paymentVerificationStatus !== 'verified') {
    return {
      allowed: false,
      error:
        'Online card payment must be verified before shipping or delivery.',
    };
  }

  return { allowed: true };
}
