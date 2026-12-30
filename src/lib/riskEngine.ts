import type { Order } from './commerce';
import { normalizeBdPhone, normalizeBdPhoneDigits } from './phone';

export type CustomerRiskFlag = 'none' | 'yellow' | 'red' | 'green';

export interface CustomerRiskOverride {
  customerKey: string;
  flag: CustomerRiskFlag;
  note?: string;
  updatedAt: string;
  updatedBy?: string;
}

export type ReviewDecisionAction = 'approve' | 'reject' | 'hold';

export interface StoredReviewDecision {
  orderId: string;
  action: ReviewDecisionAction;
  note?: string;
  updatedAt: string;
}

export interface ComputedCustomerRisk {
  customerKey: string;
  totalOrders: number;
  successfulOrders: number;
  returnedOrFailedOrders: number;
  returnedOrders: number;
  autoFlag: CustomerRiskFlag;
  effectiveFlag: CustomerRiskFlag;
  manualOverride?: CustomerRiskOverride;
}

const RISK_FLAGS_STORAGE_KEY = 'dp_customer_risk_flags_v1';
const REVIEW_DECISIONS_STORAGE_KEY = 'dp_order_review_decisions_v1';

export function normalizeCustomerRiskKey(phone?: string | null, email?: string | null): string {
  const cleanPhone = normalizeBdPhone(String(phone || '')) || normalizeBdPhoneDigits(String(phone || ''));
  if (cleanPhone) return `phone:${cleanPhone}`;
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (cleanEmail) return `email:${cleanEmail}`;
  return '';
}

export function isOrderSuccessful(order: Pick<Order, 'status'>): boolean {
  return order.status === 'delivered' || order.status === 'settled';
}

export function isOrderReturnOrFailed(order: Pick<Order, 'status' | 'paymentVerificationStatus'>): boolean {
  return (
    order.status === 'returned_to_sender' ||
    order.status === 'cancelled' ||
    order.paymentVerificationStatus === 'failed'
  );
}

export function isOrderSpecificallyReturned(order: Pick<Order, 'status'>): boolean {
  return order.status === 'returned_to_sender';
}

export function loadLocalCustomerRiskFlags(): Record<string, CustomerRiskOverride> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(RISK_FLAGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CustomerRiskOverride>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalCustomerRiskFlag(override: CustomerRiskOverride): Record<string, CustomerRiskOverride> {
  const current = loadLocalCustomerRiskFlags();
  const next = {
    ...current,
    [override.customerKey]: override,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RISK_FLAGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Non-blocking storage quota safety
    }
  }
  return next;
}

export function loadLocalReviewDecisions(): Record<string, StoredReviewDecision> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(REVIEW_DECISIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredReviewDecision>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalReviewDecision(
  orderId: string,
  action: ReviewDecisionAction,
  note?: string
): Record<string, StoredReviewDecision> {
  const current = loadLocalReviewDecisions();
  const next: Record<string, StoredReviewDecision> = {
    ...current,
    [orderId]: {
      orderId,
      action,
      note,
      updatedAt: new Date().toISOString(),
    },
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(REVIEW_DECISIONS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Non-blocking storage quota safety
    }
  }
  return next;
}

export function computeCustomerRisk(
  orders: Order[],
  customerKey: string,
  overrides: Record<string, CustomerRiskOverride> = loadLocalCustomerRiskFlags()
): ComputedCustomerRisk {
  const matching = customerKey
    ? orders.filter(
        (o) =>
          normalizeCustomerRiskKey(o.customerPhone, o.customerEmail) ===
          customerKey
      )
    : [];

  let successfulOrders = 0;
  let returnedOrFailedOrders = 0;
  let returnedOrders = 0;

  for (const order of matching) {
    if (isOrderSuccessful(order)) successfulOrders += 1;
    if (isOrderReturnOrFailed(order)) returnedOrFailedOrders += 1;
    if (isOrderSpecificallyReturned(order)) returnedOrders += 1;
  }

  const autoFlag: CustomerRiskFlag = returnedOrders >= 2 || returnedOrFailedOrders >= 2 ? 'yellow' : 'none';
  const manualOverride = customerKey ? overrides[customerKey] : undefined;
  const effectiveFlag: CustomerRiskFlag =
    manualOverride && manualOverride.flag !== 'none'
      ? manualOverride.flag
      : autoFlag;

  return {
    customerKey,
    totalOrders: matching.length,
    successfulOrders,
    returnedOrFailedOrders,
    returnedOrders,
    autoFlag,
    effectiveFlag,
    manualOverride,
  };
}

export function shouldRouteOrderToReview(
  order: Pick<
    Order,
    'status' | 'reviewRequired' | 'reviewReason' | 'paymentVerificationStatus' | 'customerPhone' | 'customerEmail'
  >,
  allOrders: Order[] = [],
  overrides: Record<string, CustomerRiskOverride> = {}
): boolean {
  if (order.status === 'settled' || order.status === 'cancelled' || order.status === 'returned_to_sender') {
    return false;
  }
  if (order.reviewRequired) return true;
  if (order.paymentVerificationStatus === 'manual_unverified') return true;
  if (order.reviewReason && order.reviewReason.toLowerCase().includes('red')) return true;

  const key = normalizeCustomerRiskKey(order.customerPhone, order.customerEmail);
  if (!key) return false;
  const computed = computeCustomerRisk(allOrders, key, overrides);
  return computed.effectiveFlag === 'red' || computed.effectiveFlag === 'yellow';
}
