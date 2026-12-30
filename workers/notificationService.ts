import {
  fetchWithTimeout,
  hasSupabaseServiceRole,
  logWorkerEvent,
  supabaseRestUpsert,
  type WorkerEnv,
} from './supabaseAuth';
import { toReadableErrorMessage } from '../src/lib/readableError';

export type SmsProviderType = 'sslwireless' | 'bulksmsbd' | 'webhook' | 'unconfigured';

export interface NotificationDispatchResult {
  channel: 'sms' | 'telegram' | 'whatsapp';
  status: 'sent' | 'failed' | 'skipped';
  provider: string;
  recipient: string;
  messageId?: string;
  error?: string;
}

export interface ExtendedNotificationEnv extends WorkerEnv {
  SMS_PROVIDER?: string;
  SMS_API_KEY?: string;
  SMS_SID?: string;
  SMS_WEBHOOK_URL?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  WHATSAPP_WEBHOOK_URL?: string;
  WHATSAPP_API_TOKEN?: string;
  WHATSAPP_RECIPIENT?: string;
}

function resolveSmsProvider(env: ExtendedNotificationEnv): SmsProviderType {
  const raw = (env.SMS_PROVIDER || '').trim().toLowerCase();
  if (raw === 'sslwireless' || raw === 'bulksmsbd' || raw === 'webhook') return raw;
  if (env.SMS_WEBHOOK_URL?.trim()) return 'webhook';
  return 'unconfigured';
}

async function logSmsAttempt(params: {
  orderNumber?: string;
  template: string;
  recipient: string;
  provider: string;
  status: 'sent' | 'failed' | 'skipped' | 'queued';
  providerMessageId?: string;
  lastError?: string;
  env: WorkerEnv;
}): Promise<void> {
  if (!hasSupabaseServiceRole(params.env)) return;
  try {
    await supabaseRestUpsert({
      table: 'sms_logs',
      row: {
        order_number: params.orderNumber || null,
        template: params.template,
        recipient: params.recipient,
        provider: params.provider,
        status: params.status,
        provider_message_id: params.providerMessageId || null,
        attempts: 1,
        last_error: params.lastError ? params.lastError.slice(0, 400) : null,
      },
      env: params.env,
    });
  } catch {
    // Non-fatal audit log write
  }
}

export async function fetchWithBoundedRetry(
  url: string,
  init: RequestInit,
  options?: { timeoutMs?: number; maxRetries?: number }
): Promise<Response> {
  const timeoutMs = options?.timeoutMs ?? 8000;
  const maxRetries = Math.max(0, Math.min(3, options?.maxRetries ?? 2));
  let lastError: unknown;
  let lastRes: Response | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const res = await fetchWithTimeout(url, init, timeoutMs);
      if (res.ok || (res.status !== 429 && res.status < 500) || attempt === maxRetries) {
        return res;
      }
      lastRes = res;
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries) throw err;
    }
    const backoffMs = Math.min(800, 120 * 2 ** attempt);
    await new Promise((resolve) => setTimeout(resolve, backoffMs));
  }

  if (lastRes) return lastRes;
  throw lastError instanceof Error ? lastError : new Error('Notification request failed.');
}

async function logOutboxFailureTelemetry(params: {
  channel: 'sms' | 'telegram' | 'whatsapp' | 'email';
  provider: string;
  orderNumber?: string;
  error: string;
  env: WorkerEnv;
}): Promise<void> {
  logWorkerEvent('warn', 'order_alert.outbox_failed', {
    channel: params.channel,
    provider: params.provider,
    orderNumber: params.orderNumber || null,
    error: params.error.slice(0, 240),
  });
  if (!hasSupabaseServiceRole(params.env)) return;
  try {
    await supabaseRestUpsert({
      table: 'system_logs',
      row: {
        category: 'comms',
        level: 'warn',
        direction: 'out',
        event: 'order_alert.outbox_failed',
        actor: params.orderNumber || params.provider,
        message: `${params.channel.toUpperCase()} alert exhausted retries: ${params.error.slice(0, 200)}`,
        meta: {
          channel: params.channel,
          provider: params.provider,
          orderNumber: params.orderNumber || null,
          maxRetries: 2,
        },
      },
      env: params.env,
    });
  } catch {
    // Non-blocking telemetry write
  }
}

export async function dispatchSmsAlert(params: {
  recipient: string;
  message: string;
  template?: string;
  orderNumber?: string;
  env: ExtendedNotificationEnv;
}): Promise<NotificationDispatchResult> {
  const provider = resolveSmsProvider(params.env);
  const template = params.template || 'order_notification';
  const recipient = (params.recipient || '').trim();

  if (!recipient) {
    return {
      channel: 'sms',
      status: 'skipped',
      provider,
      recipient: '',
      error: 'No SMS recipient phone number provided.',
    };
  }

  if (provider === 'unconfigured') {
    const error = 'SMS provider is not configured (set SMS_PROVIDER and provider secrets).';
    await logSmsAttempt({
      orderNumber: params.orderNumber,
      template,
      recipient,
      provider,
      status: 'skipped',
      lastError: error,
      env: params.env,
    });
    return { channel: 'sms', status: 'skipped', provider, recipient, error };
  }

  try {
    if (provider === 'sslwireless') {
      const apiKey = (params.env.SMS_API_KEY || '').trim();
      const sid = (params.env.SMS_SID || '').trim();
      if (!apiKey || !sid) {
        const error = 'SSLWireless requires SMS_API_KEY and SMS_SID.';
        await logSmsAttempt({ orderNumber: params.orderNumber, template, recipient, provider, status: 'skipped', lastError: error, env: params.env });
        return { channel: 'sms', status: 'skipped', provider, recipient, error };
      }
      const res = await fetchWithBoundedRetry(
        'https://smsplus.sslwireless.com/api/v3/send-sms',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_token: apiKey,
            sid,
            msisdn: recipient.replace(/^\+/, ''),
            sms: params.message,
            csms_id: params.orderNumber || `dp-${Date.now()}`,
          }),
        },
        { timeoutMs: 8000, maxRetries: 2 }
      );
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      const ok = res.ok && String(data?.status || '').toUpperCase() === 'SUCCESS';
      const errMsg = ok ? undefined : toReadableErrorMessage(data, `SSLWireless HTTP ${res.status}`);
      await logSmsAttempt({
        orderNumber: params.orderNumber,
        template,
        recipient,
        provider,
        status: ok ? 'sent' : 'failed',
        providerMessageId: typeof data?.smsinfo === 'object' ? undefined : undefined,
        lastError: errMsg,
        env: params.env,
      });
      return { channel: 'sms', status: ok ? 'sent' : 'failed', provider, recipient, error: errMsg };
    }

    if (provider === 'bulksmsbd') {
      const apiKey = (params.env.SMS_API_KEY || '').trim();
      const senderId = (params.env.SMS_SID || '').trim();
      if (!apiKey || !senderId) {
        const error = 'BulkSMSBD requires SMS_API_KEY and SMS_SID (senderid).';
        await logSmsAttempt({ orderNumber: params.orderNumber, template, recipient, provider, status: 'skipped', lastError: error, env: params.env });
        return { channel: 'sms', status: 'skipped', provider, recipient, error };
      }
      const url = new URL('https://bulksmsbd.net/api/smsapi');
      url.searchParams.set('api_key', apiKey);
      url.searchParams.set('type', 'text');
      url.searchParams.set('number', recipient.replace(/^\+/, ''));
      url.searchParams.set('senderid', senderId);
      url.searchParams.set('message', params.message);

      const res = await fetchWithBoundedRetry(url.toString(), { method: 'GET' }, { timeoutMs: 8000, maxRetries: 2 });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      const ok = res.ok && Number(data?.response_code) === 202;
      const errMsg = ok ? undefined : toReadableErrorMessage(data, `BulkSMSBD HTTP ${res.status}`);
      await logSmsAttempt({
        orderNumber: params.orderNumber,
        template,
        recipient,
        provider,
        status: ok ? 'sent' : 'failed',
        lastError: errMsg,
        env: params.env,
      });
      return { channel: 'sms', status: ok ? 'sent' : 'failed', provider, recipient, error: errMsg };
    }

    // Generic webhook SMS gateway
    const webhookUrl = (params.env.SMS_WEBHOOK_URL || '').trim();
    if (!webhookUrl) {
      const error = 'SMS webhook requires SMS_WEBHOOK_URL.';
      await logSmsAttempt({ orderNumber: params.orderNumber, template, recipient, provider, status: 'skipped', lastError: error, env: params.env });
      return { channel: 'sms', status: 'skipped', provider, recipient, error };
    }
    const res = await fetchWithBoundedRetry(
      webhookUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(params.env.SMS_API_KEY
            ? { Authorization: `Bearer ${params.env.SMS_API_KEY.trim()}` }
            : {}),
        },
        body: JSON.stringify({
          to: recipient,
          message: params.message,
          template,
          orderNumber: params.orderNumber,
        }),
      },
      { timeoutMs: 8000, maxRetries: 2 }
    );
    const ok = res.ok;
    const errMsg = ok ? undefined : `SMS webhook returned HTTP ${res.status}`;
    await logSmsAttempt({
      orderNumber: params.orderNumber,
      template,
      recipient,
      provider,
      status: ok ? 'sent' : 'failed',
      lastError: errMsg,
      env: params.env,
    });
    return { channel: 'sms', status: ok ? 'sent' : 'failed', provider, recipient, error: errMsg };
  } catch (err) {
    const errMsg = toReadableErrorMessage(err, 'SMS dispatch failed.');
    await logOutboxFailureTelemetry({
      channel: 'sms',
      provider,
      orderNumber: params.orderNumber,
      error: errMsg,
      env: params.env,
    });
    await logSmsAttempt({
      orderNumber: params.orderNumber,
      template,
      recipient,
      provider,
      status: 'failed',
      lastError: errMsg,
      env: params.env,
    });
    return { channel: 'sms', status: 'failed', provider, recipient, error: errMsg };
  }
}

export async function dispatchTelegramAlert(params: {
  text: string;
  env: ExtendedNotificationEnv;
  overrideChatId?: string;
}): Promise<NotificationDispatchResult> {
  const token = (params.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (params.overrideChatId || params.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) {
    return {
      channel: 'telegram',
      status: 'skipped',
      provider: 'telegram_bot',
      recipient: chatId,
      error: 'Telegram alerts are not configured (set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID).',
    };
  }
  try {
    const res = await fetchWithBoundedRetry(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: params.text }),
      },
      { timeoutMs: 8000, maxRetries: 2 }
    );
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || data?.ok === false) {
      const errMsg = toReadableErrorMessage(data, `Telegram API HTTP ${res.status}`);
      await logOutboxFailureTelemetry({
        channel: 'telegram',
        provider: 'telegram_bot',
        error: errMsg,
        env: params.env,
      });
      return {
        channel: 'telegram',
        status: 'failed',
        provider: 'telegram_bot',
        recipient: chatId,
        error: errMsg,
      };
    }
    const resultObj = (data?.result || {}) as { message_id?: number };
    return {
      channel: 'telegram',
      status: 'sent',
      provider: 'telegram_bot',
      recipient: chatId,
      messageId: resultObj.message_id ? String(resultObj.message_id) : undefined,
    };
  } catch (err) {
    const errMsg = toReadableErrorMessage(err, 'Telegram dispatch failed.');
    await logOutboxFailureTelemetry({
      channel: 'telegram',
      provider: 'telegram_bot',
      error: errMsg,
      env: params.env,
    });
    return {
      channel: 'telegram',
      status: 'failed',
      provider: 'telegram_bot',
      recipient: chatId,
      error: errMsg,
    };
  }
}

export async function dispatchWhatsAppAlert(params: {
  text: string;
  env: ExtendedNotificationEnv;
  overrideRecipient?: string;
}): Promise<NotificationDispatchResult> {
  const webhookUrl = (params.env.WHATSAPP_WEBHOOK_URL || '').trim();
  const recipient = (params.overrideRecipient || params.env.WHATSAPP_RECIPIENT || '').trim();
  if (!webhookUrl) {
    return {
      channel: 'whatsapp',
      status: 'skipped',
      provider: 'whatsapp_webhook',
      recipient,
      error: 'WhatsApp alerts are not configured (set WHATSAPP_WEBHOOK_URL).',
    };
  }
  try {
    const res = await fetchWithBoundedRetry(
      webhookUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(params.env.WHATSAPP_API_TOKEN
            ? { Authorization: `Bearer ${params.env.WHATSAPP_API_TOKEN.trim()}` }
            : {}),
        },
        body: JSON.stringify({ to: recipient, message: params.text }),
      },
      { timeoutMs: 8000, maxRetries: 2 }
    );
    if (!res.ok) {
      const errMsg = `WhatsApp webhook HTTP ${res.status}`;
      await logOutboxFailureTelemetry({
        channel: 'whatsapp',
        provider: 'whatsapp_webhook',
        error: errMsg,
        env: params.env,
      });
      return {
        channel: 'whatsapp',
        status: 'failed',
        provider: 'whatsapp_webhook',
        recipient,
        error: errMsg,
      };
    }
    logWorkerEvent('info', 'whatsapp_alert_sent', { recipient });
    return {
      channel: 'whatsapp',
      status: 'sent',
      provider: 'whatsapp_webhook',
      recipient,
    };
  } catch (err) {
    const errMsg = toReadableErrorMessage(err, 'WhatsApp dispatch failed.');
    await logOutboxFailureTelemetry({
      channel: 'whatsapp',
      provider: 'whatsapp_webhook',
      error: errMsg,
      env: params.env,
    });
    return {
      channel: 'whatsapp',
      status: 'failed',
      provider: 'whatsapp_webhook',
      recipient,
      error: errMsg,
    };
  }
}
