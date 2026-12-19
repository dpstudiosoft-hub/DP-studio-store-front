import type { Order } from '../../src/lib/commerce';
import { getSslCommerzConfigStatus, initiateSslCommerzSession } from '../sslcommerz';
import type { WorkerEnv } from '../supabaseAuth';
import type {
  PaymentAdapterAvailability,
  PaymentAdapterContract,
  PaymentInitiationResult,
  PaymentSubmissionValidationInput,
  PaymentSubmissionValidationResult,
} from './types';

export const sslcommerzAdapter: PaymentAdapterContract = {
  id: 'sslcommerz',
  supportedMethods: ['card'],

  getAvailability(env: WorkerEnv): PaymentAdapterAvailability {
    const status = getSslCommerzConfigStatus(env);
    return {
      adapterId: 'sslcommerz',
      configured: status.configured,
      enabledInCheckout: status.configured,
      mode: status.configured ? (status.sandbox ? 'sandbox' : 'live') : 'disabled_skeleton',
      ...(status.configured
        ? {}
        : { reason: 'SSLCZ_STORE_ID and SSLCZ_STORE_PASSWD secrets are not configured.' }),
    };
  },

  validateSubmission(input: PaymentSubmissionValidationInput): PaymentSubmissionValidationResult {
    const sslczStatus = getSslCommerzConfigStatus(input.env);
    const methodCfg = input.cmsPaymentConfig?.methods?.card;
    const gatewayReady =
      sslczStatus.configured || methodCfg?.apiConnectionStatus === 'configured';
    if (!gatewayReady) {
      return {
        ok: false,
        status: 400,
        error:
          'Online card payment gateway is not configured yet. Please select Cash on Delivery or Mobile Wallet.',
      };
    }
    return {
      ok: true,
      adapterId: 'sslcommerz',
      initialVerificationStatus: sslczStatus.configured
        ? 'awaiting_gateway'
        : 'gateway_not_integrated',
      normalizedReference: (input.paymentReference || '').trim().slice(0, 120),
    };
  },

  async initiatePayment(params: {
    order: Order;
    appOrigin: string;
    env: WorkerEnv;
  }): Promise<PaymentInitiationResult> {
    const res = await initiateSslCommerzSession(params);
    if (!res.ok) {
      return {
        ok: false,
        adapterId: 'sslcommerz',
        status: res.status,
        error: res.error,
      };
    }
    return {
      ok: true,
      adapterId: 'sslcommerz',
      status: 201,
      gatewayUrl: res.gatewayUrl,
      tranId: res.tranId,
      paymentGateway: 'sslcommerz',
    };
  },
};
