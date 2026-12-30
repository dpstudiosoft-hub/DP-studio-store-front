import type { Order } from '../src/lib/commerce';
import {
  dispatchTelegramAlert,
  dispatchWhatsAppAlert,
  type ExtendedNotificationEnv,
  type NotificationDispatchResult,
} from './notificationService';
import { dispatchTransactionalSms } from './smsService';

export interface OrderAlertChannelResult {
  channel: 'sms' | 'telegram' | 'whatsapp';
  status: 'sent' | 'failed' | 'skipped';
  provider: string;
  recipient: string;
  error?: string;
}

export interface OrderAlertDispatchSummary {
  orderNumber: string;
  channels: OrderAlertChannelResult[];
  anySent: boolean;
}

export function cleanAlertRecipients(raw: string | string[] | undefined): string[] {
  const items = Array.isArray(raw) ? raw : String(raw || '').split(/[,\n;]+/);
  return Array.from(
    new Set(
      items
        .map((v) => v.trim())
        .filter((v) => v.length > 0 && v.length <= 120)
    )
  ).slice(0, 10);
}

export function formatOrderAlertMessage(order: Order): string {
  const itemSummary = (order.items || [])
    .slice(0, 3)
    .map((item) => `${item.titleEn} (${item.quantity}x)`)
    .join(', ');
  return [
    `New DP Fashion Order: ${order.orderNumber}`,
    `Customer: ${order.customerName} (${order.customerPhone})`,
    `City: ${order.city} · Zone: ${order.shippingZone}`,
    `Total: BDT ${Math.round(order.totalBDT || 0)} · Payment: ${order.paymentMethod.toUpperCase()}`,
    itemSummary ? `Items: ${itemSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function toChannelResult(res: NotificationDispatchResult): OrderAlertChannelResult {
  return {
    channel: res.channel,
    status: res.status,
    provider: res.provider,
    recipient: res.recipient,
    ...(res.error ? { error: res.error } : {}),
  };
}

export async function dispatchNewOrderAlerts(params: {
  order: Order;
  env: ExtendedNotificationEnv;
  notifyCustomerSms?: boolean;
}): Promise<OrderAlertDispatchSummary> {
  const text = formatOrderAlertMessage(params.order);
  const tasks: Array<Promise<OrderAlertChannelResult>> = [
    dispatchTelegramAlert({ text, env: params.env }).then(toChannelResult),
    dispatchWhatsAppAlert({ text, env: params.env }).then(toChannelResult),
  ];

  if (params.notifyCustomerSms && params.order.customerPhone) {
    tasks.push(
      dispatchTransactionalSms({
        template: 'order_placed',
        order: params.order,
        env: params.env,
      }).then((smsRes) => ({
        channel: 'sms',
        status: smsRes.status,
        provider: smsRes.provider,
        recipient: smsRes.recipient,
        ...(smsRes.error ? { error: smsRes.error } : {}),
      }))
    );
  }

  const results = await Promise.all(tasks);
  return {
    orderNumber: params.order.orderNumber,
    channels: results,
    anySent: results.some((r) => r.status === 'sent'),
  };
}
