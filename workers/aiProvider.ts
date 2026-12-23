import {
  fetchWithTimeout,
  supabaseRestGetOne,
  type WorkerEnv,
} from './supabaseAuth';
import { toReadableErrorMessage } from '../src/lib/readableError';

export type AiProviderType = 'gemini' | 'openai_compatible' | 'custom_http';
export type AiAuthHeaderMode = 'bearer' | 'x_api_key' | 'custom_header';

export interface StoredAiProviderConfig {
  provider: AiProviderType;
  model: string;
  baseUrl: string;
  authHeaderMode: AiAuthHeaderMode;
  customHeaderName: string;
  apiKey: string;
  updatedAt?: string;
}

export interface PublicAiProviderSummary {
  provider: AiProviderType;
  model: string;
  baseUrl: string;
  authHeaderMode: AiAuthHeaderMode;
  customHeaderName: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  source: 'database' | 'env' | 'none';
  updatedAt?: string;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

function isPrivateOrBlockedIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (parts.some((n) => n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateOrBlockedIpv6(host: string): boolean {
  const stripped = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!stripped.includes(':')) return false;
  if (stripped === '::1' || stripped === '::') return true;
  if (stripped.startsWith('fc') || stripped.startsWith('fd')) return true;
  if (stripped.startsWith('fe80:')) return true;
  if (stripped.startsWith('::ffff:')) {
    const v4 = stripped.slice('::ffff:'.length);
    return isPrivateOrBlockedIpv4(v4);
  }
  return false;
}

/**
 * Strict HTTPS-only SSRF validator for user-configured AI endpoints.
 * Blocks localhost, .local, .internal, embedded credentials, and private/link-local IP ranges.
 */
export function validateAiEndpointUrl(rawUrl: string): {
  ok: boolean;
  url?: string;
  error?: string;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Endpoint URL is required for custom or OpenAI-compatible providers.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Endpoint URL is not a valid absolute URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS endpoints are permitted for AI provider URLs.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded credentials are not allowed in AI provider URLs.' };
  }

  const host = parsed.hostname.trim().toLowerCase();
  if (!host) {
    return { ok: false, error: 'AI provider URL must include a hostname.' };
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { ok: false, error: 'Local, internal, and metadata hostnames are blocked for security.' };
  }

  if (isPrivateOrBlockedIpv4(host) || isPrivateOrBlockedIpv6(host)) {
    return { ok: false, error: 'Private, loopback, and link-local IP addresses are blocked for security.' };
  }

  return { ok: true, url: parsed.toString() };
}

/**
 * Normalizes OpenAI-compatible base URLs so `/v1` or bare host becomes `/v1/chat/completions`.
 */
export function normalizeOpenAiEndpoint(rawUrl: string): string {
  const clean = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return DEFAULT_OPENAI_BASE_URL;
  if (/\/chat\/completions$/i.test(clean)) return clean;
  if (/\/v1$/i.test(clean)) return `${clean}/chat/completions`;
  try {
    const parsed = new URL(clean);
    if (!parsed.pathname || parsed.pathname === '/') {
      return `${clean}/v1/chat/completions`;
    }
  } catch {
    // Fall through to validator error later
  }
  return clean;
}

export function maskSecretKey(rawKey: string | undefined): string {
  const clean = (rawKey || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return `${clean.slice(0, 2)}••••`;
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function sanitizeProviderType(raw: unknown): AiProviderType {
  if (raw === 'openai_compatible' || raw === 'custom_http') return raw;
  return 'gemini';
}

export function sanitizeAuthHeaderMode(raw: unknown): AiAuthHeaderMode {
  if (raw === 'x_api_key' || raw === 'custom_header') return raw;
  return 'bearer';
}

export function sanitizeCustomHeaderName(raw: unknown): string {
  const clean = String(raw || '').trim();
  if (!clean) return 'X-API-Key';
  return /^[a-zA-Z0-9-]{2,64}$/.test(clean) ? clean : 'X-API-Key';
}

export function buildPublicAiSummary(
  stored: Partial<StoredAiProviderConfig> | null,
  env: WorkerEnv
): PublicAiProviderSummary {
  const dbKey = typeof stored?.apiKey === 'string' ? stored.apiKey.trim() : '';
  const provider = sanitizeProviderType(stored?.provider);
  const envGeminiKey = (env.GEMINI_API_KEY || '').trim();
  const hasDbKey = dbKey.length > 0;
  const effectiveSource: PublicAiProviderSummary['source'] = hasDbKey
    ? 'database'
    : provider === 'gemini' && envGeminiKey.length > 0
      ? 'env'
      : 'none';
  const activeKey = hasDbKey ? dbKey : provider === 'gemini' ? envGeminiKey : '';

  return {
    provider,
    model:
      (typeof stored?.model === 'string' && stored.model.trim()) ||
      (provider === 'openai_compatible' ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_MODEL),
    baseUrl: typeof stored?.baseUrl === 'string' ? stored.baseUrl.trim() : '',
    authHeaderMode: sanitizeAuthHeaderMode(stored?.authHeaderMode),
    customHeaderName: sanitizeCustomHeaderName(stored?.customHeaderName),
    hasApiKey: activeKey.length > 0,
    maskedApiKey: maskSecretKey(activeKey),
    source: effectiveSource,
    ...(typeof stored?.updatedAt === 'string' ? { updatedAt: stored.updatedAt } : {}),
  };
}

export function buildAuthHeaders(config: {
  authHeaderMode: AiAuthHeaderMode;
  customHeaderName: string;
  apiKey: string;
}): Record<string, string> {
  const key = (config.apiKey || '').trim();
  if (!key) return {};
  if (config.authHeaderMode === 'x_api_key') {
    return { 'x-api-key': key };
  }
  if (config.authHeaderMode === 'custom_header') {
    return { [sanitizeCustomHeaderName(config.customHeaderName)]: key };
  }
  return { Authorization: `Bearer ${key}` };
}

export async function loadStoredAiConfig(env: WorkerEnv): Promise<StoredAiProviderConfig | null> {
  try {
    const row = await supabaseRestGetOne('site_settings', 'key=eq.admin_integrations', env);
    const val = row?.value as Record<string, unknown> | undefined;
    const raw = val?.aiConfig as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== 'object') return null;

    return {
      provider: sanitizeProviderType(raw.provider),
      model: typeof raw.model === 'string' ? raw.model.trim() : '',
      baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : '',
      authHeaderMode: sanitizeAuthHeaderMode(raw.authHeaderMode),
      customHeaderName: sanitizeCustomHeaderName(raw.customHeaderName),
      apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    };
  } catch {
    return null;
  }
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Try scanning outermost braces
  }
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try {
      const parsed = JSON.parse(candidate.slice(first, last + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function readOpenAiChoiceText(choice0: {
  message?: { content?: unknown; reasoning_content?: unknown };
  text?: unknown;
}): string {
  const msgContent = choice0?.message?.content;
  if (typeof msgContent === 'string' && msgContent.trim()) return msgContent.trim();
  if (Array.isArray(msgContent)) {
    const joined = msgContent
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof (part as { text?: unknown }).text === 'string') {
          return String((part as { text: string }).text);
        }
        return '';
      })
      .join('')
      .trim();
    if (joined) return joined;
  }
  if (typeof choice0?.message?.reasoning_content === 'string' && choice0.message.reasoning_content.trim()) {
    return choice0.message.reasoning_content.trim();
  }
  if (typeof choice0?.text === 'string' && choice0.text.trim()) return choice0.text.trim();
  return '';
}

function isAbortTimeoutError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof Error && (err.name === 'AbortError' || /aborted|timeout/i.test(err.message))) {
    return true;
  }
  return /aborted|timeout/i.test(String(err));
}

export async function callConfiguredAiText(params: {
  prompt: string;
  systemInstruction?: string;
  config: StoredAiProviderConfig;
  env: WorkerEnv;
  timeoutMs?: number;
  responseFormatJson?: boolean;
}): Promise<{ ok: boolean; text?: string; status?: number; error?: string; provider: AiProviderType; model: string }> {
  const provider = params.config.provider;
  const timeoutMs = params.timeoutMs ?? 45000;
  const apiKey =
    (params.config.apiKey || '').trim() ||
    (provider === 'gemini' ? (params.env.GEMINI_API_KEY || '').trim() : '');
  const model =
    (params.config.model || '').trim() ||
    (provider === 'openai_compatible' ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_MODEL);

  if (!apiKey && provider !== 'custom_http') {
    return {
      ok: false,
      provider,
      model,
      error: 'No API key is configured for the selected AI provider.',
    };
  }

  try {
    if (provider === 'gemini') {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const bodyPayload: Record<string, unknown> = {
        contents: [{ role: 'user', parts: [{ text: params.prompt }] }],
      };
      if (params.systemInstruction) {
        bodyPayload.systemInstruction = { parts: [{ text: params.systemInstruction }] };
      }

      const res = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyPayload),
        },
        timeoutMs
      );
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok) {
        const hint =
          res.status === 405
            ? 'HTTP 405 Method Not Allowed — verify the endpoint supports POST JSON requests.'
            : toReadableErrorMessage(data, `AI provider returned HTTP ${res.status}.`);
        return { ok: false, status: res.status, provider, model, error: hint };
      }
      const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
      const first = (candidates[0] || {}) as {
        content?: { parts?: Array<{ text?: string }> };
      };
      const text =
        first?.content?.parts?.map((p) => p.text || '').join('').trim() || 'OK';
      return { ok: true, status: res.status, provider, model, text };
    }

    const rawUrl =
      provider === 'openai_compatible'
        ? normalizeOpenAiEndpoint(params.config.baseUrl)
        : (params.config.baseUrl || '').trim();
    const urlCheck = validateAiEndpointUrl(rawUrl);
    if (!urlCheck.ok || !urlCheck.url) {
      return { ok: false, provider, model, error: urlCheck.error || 'Invalid AI endpoint URL.' };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...buildAuthHeaders({
        authHeaderMode: params.config.authHeaderMode,
        customHeaderName: params.config.customHeaderName,
        apiKey,
      }),
    };

    const buildPayload = (includeJsonFormat: boolean) =>
      provider === 'openai_compatible'
        ? {
            model,
            messages: [
              ...(params.systemInstruction
                ? [{ role: 'system', content: params.systemInstruction }]
                : []),
              { role: 'user', content: params.prompt },
            ],
            temperature: 0.2,
            ...(includeJsonFormat ? { response_format: { type: 'json_object' } } : {}),
          }
        : {
            model,
            prompt: params.prompt,
            ...(params.systemInstruction ? { system: params.systemInstruction } : {}),
          };

    let res = await fetchWithTimeout(
      urlCheck.url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(buildPayload(Boolean(params.responseFormatJson && provider === 'openai_compatible'))),
      },
      timeoutMs
    );

    // Retry once without response_format if the provider rejects JSON mode (HTTP 400 / 422)
    if (
      params.responseFormatJson &&
      provider === 'openai_compatible' &&
      (res.status === 400 || res.status === 422)
    ) {
      res = await fetchWithTimeout(
        urlCheck.url,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(buildPayload(false)),
        },
        timeoutMs
      );
    }

    const rawText = await res.text().catch(() => '');
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const hint =
        res.status === 405
          ? 'HTTP 405 Method Not Allowed — ensure your endpoint URL points to the full POST chat/completions route (e.g. /v1/chat/completions).'
          : toReadableErrorMessage(parsed || rawText, `Endpoint returned HTTP ${res.status}.`);
      return { ok: false, status: res.status, provider, model, error: hint };
    }

    const choices = Array.isArray(parsed?.choices) ? parsed.choices : [];
    const choice0 = (choices[0] || {}) as {
      message?: { content?: unknown; reasoning_content?: unknown };
      text?: unknown;
    };
    const replyText =
      readOpenAiChoiceText(choice0) ||
      (typeof parsed?.output === 'string' ? parsed.output : '') ||
      (typeof parsed?.text === 'string' ? parsed.text : '') ||
      (typeof parsed?.reply === 'string' ? parsed.reply : '') ||
      rawText.slice(0, 300) ||
      'OK';

    return { ok: true, status: res.status, provider, model, text: replyText.trim() };
  } catch (err) {
    if (isAbortTimeoutError(err)) {
      return {
        ok: false,
        provider,
        model,
        error: `AI request timed out after ${Math.round(timeoutMs / 1000)}s. Try a faster model or retry.`,
      };
    }
    return {
      ok: false,
      provider,
      model,
      error: toReadableErrorMessage(err, 'Failed to reach the configured AI endpoint.'),
    };
  }
}

export async function testAiProviderConnection(
  config: StoredAiProviderConfig,
  env: WorkerEnv
): Promise<{
  ok: boolean;
  provider: AiProviderType;
  model: string;
  latencyMs: number;
  replyPreview?: string;
  error?: string;
}> {
  const started = Date.now();
  const result = await callConfiguredAiText({
    prompt: 'Reply with exactly: OK',
    config,
    env,
    timeoutMs: 25000,
  });
  const latencyMs = Date.now() - started;
  if (!result.ok) {
    return {
      ok: false,
      provider: result.provider,
      model: result.model,
      latencyMs,
      error: result.error,
    };
  }
  return {
    ok: true,
    provider: result.provider,
    model: result.model,
    latencyMs,
    replyPreview: (result.text || 'OK').slice(0, 80),
  };
}
