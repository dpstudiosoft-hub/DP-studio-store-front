import type { Order } from '../src/lib/commerce';
import {
  dispatchSmsAlert,
  type ExtendedNotificationEnv,
  type NotificationDispatchResult,
} from './notificationService';

export type SmsTemplateKey =
  | 'order_placed'
  | 'order_confirmed'
  | 'order_shipped'
  | 'order_delivered'
  | 'payment_confirmed'
  | 'order_cancelled';

export interface SmsDispatchResult {
  ok: boolean;
  status: 'sent' | 'failed' | 'skipped';
  provider: string;
  recipient: string;
  messageId?: string;
  error?: string;
}

export interface SmsConfigStatus {
  configured: boolean;
  provider: 'sslwireless' | 'bulksmsbd' | 'webhook' | 'unconfigured';
}

export function normalizeBangladeshPhone(raw: string): string {
  const digits = String(raw || '').replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+8801') && digits.length === 14) return digits;
  const onlyNums = digits.replace(/\D/g, '');
  if (onlyNums.startsWith('8801') && onlyNums.length === 13) {
    return `+${onlyNums}`;
  }
  if (onlyNums.startsWith('01') && onlyNums.length === 11) {
    return `+88${onlyNums}`;
  }
  if (onlyNums.startsWith('1') && onlyNums.length === 10) {
    return `+880${onlyNums}`;
  }
  return digits;
}

export function getSmsConfigStatus(env: ExtendedNotificationEnv): SmsConfigStatus {
  const raw = (env.SMS_PROVIDER || '').trim().toLowerCase();
  if (raw === 'sslwireless') {
    const ok = Boolean((env.SMS_API_KEY || '').trim() && (env.SMS_SID || '').trim());
    return { configured: ok, provider: 'sslwireless' };
  }
  if (raw === 'bulksmsbd') {
    const ok = Boolean((env.SMS_API_KEY || '').trim() && (env.SMS_SID || '').trim());
    return { configured: ok, provider: 'bulksmsbd' };
  }
  if (raw === 'webhook' || (env.SMS_WEBHOOK_URL || '').trim()) {
    return { configured: Boolean((env.SMS_WEBHOOK_URL || '').trim()), provider: 'webhook' };
  }
  return { configured: false, provider: 'unconfigured' };
}

export function renderOrderSmsText(template: SmsTemplateKey, order: Order): string {
  const ord = order.orderNumber || 'DP';
  const total = Math.round(order.totalBDT || 0);
  switch (template) {
    case 'order_placed':
      return `DP Fashion: Order ${ord} received (BDT ${total}). Track at /track?order=${ord}. Thank you.`;
    case 'order_confirmed':
      return `DP Fashion: Order ${ord} is confirmed and entering quality dispatch. Total BDT ${total}.`;
    case 'order_shipped':
      return `DP Fashion: Great news! Order ${ord} has shipped with our courier partner.`;
    case 'order_delivered':
      return `DP Fashion: Order ${ord} marked delivered. Enjoy your Unstitched Three-Piece!`;
    case 'payment_confirmed':
      return `DP Fashion: Payment received for Order ${ord} (BDT ${total}). Preparing dispatch.`;
    case 'order_cancelled':
      return `DP Fashion: Order ${ord} was cancelled. Contact support if you need assistance.`;
  }
}

export async function dispatchTransactionalSms(params: {
  template: SmsTemplateKey;
  order: Order;
  env: ExtendedNotificationEnv;
  overridePhone?: string;
}): Promise<SmsDispatchResult> {
  const normalizedPhone = normalizeBangladeshPhone(params.overridePhone || params.order.customerPhone || '');
  const message = renderOrderSmsText(params.template, params.order);

  const res: NotificationDispatchResult = await dispatchSmsAlert({
    recipient: normalizedPhone,
    message,
    template: params.template,
    orderNumber: params.order.orderNumber,
    env: params.env,
  });

  return {
    ok: res.status === 'sent',
    status: res.status,
    provider: res.provider,
    recipient: res.recipient,
    messageId: res.messageId,
    error: res.error,
  };
}
