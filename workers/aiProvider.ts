import {
  fetchWithTimeout,
  supabaseRestGetOne,
  type WorkerEnv,
} from './supabaseAuth';
import { toReadableErrorMessage } from '../src/lib/readableError';

export type AiProviderType = 'workers_ai' | 'gemini' | 'openai_compatible' | 'custom_http';
export type AiAuthHeaderMode = 'bearer' | 'x_api_key' | 'custom_header';
export type AiPipelineTarget = 'customer_service' | 'store_manager';

export interface AiSlotConfig {
  enabled: boolean;
  provider: AiProviderType;
  model: string;
  baseUrl: string;
  authHeaderMode: AiAuthHeaderMode;
  customHeaderName: string;
  apiKey: string;
}

export interface StoredAiProviderConfig {
  provider: AiProviderType;
  model: string;
  baseUrl: string;
  authHeaderMode: AiAuthHeaderMode;
  customHeaderName: string;
  apiKey: string;
  failovers?: AiSlotConfig[];
  updatedAt?: string;
}

export interface PublicAiSlotSummary {
  index: number;
  label: string;
  enabled: boolean;
  provider: AiProviderType;
  model: string;
  baseUrl: string;
  authHeaderMode: AiAuthHeaderMode;
  customHeaderName: string;
  hasApiKey: boolean;
  hasDbKey: boolean;
  maskedApiKey: string;
  source: 'binding' | 'database' | 'env' | 'none';
  cooldownRemainingSec?: number;
}

export interface PublicAiProviderSummary {
  provider: AiProviderType;
  model: string;
  baseUrl: string;
  authHeaderMode: AiAuthHeaderMode;
  customHeaderName: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  source: 'binding' | 'database' | 'env' | 'none';
  workersAiBinding: boolean;
  slots: PublicAiSlotSummary[];
  updatedAt?: string;
}

export interface AiExecutionResult {
  ok: boolean;
  text?: string;
  status?: number;
  error?: string;
  provider: AiProviderType;
  model: string;
  slotIndex: number;
  slotLabel: string;
  failoverUsed: boolean;
  latencyMs: number;
  attempts: Array<{
    slotIndex: number;
    slotLabel: string;
    provider: AiProviderType;
    model: string;
    ok: boolean;
    latencyMs: number;
    skipped?: boolean;
    error?: string;
  }>;
}

export const DEFAULT_WORKERS_AI_PRIMARY_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast';
export const DEFAULT_WORKERS_AI_FALLBACK_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const DEFAULT_WORKERS_AI_8B_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast';
export const DEFAULT_WORKERS_AI_70B_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const DEFAULT_GEMINI_MODEL = 'gemini-helium';
export const GEMINI_CASCADE_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;
const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

export const AI_BUDGET_MS_CUSTOMER_SERVICE = 22_000;
export const AI_BUDGET_MS_STORE_MANAGER = 22_000;
export const AI_SLOT0_8B_TIMEOUT_MS = 6_000;
export const AI_SLOT0_8B_PING_TIMEOUT_MS = 6_500;
export const AI_SLOT1_70B_TIMEOUT_MS = 8_000;
export const AI_COOLDOWN_429_MS = 5 * 60 * 1000;
export const AI_COOLDOWN_TRANSIENT_MS = 60 * 1000;
export const AI_CONFIG_CACHE_TTL_MS = 60 * 1000;

export const SLOT_LABELS = ['Primary', 'Failover 1', 'Failover 2'] as const;

// Independent per-slot cooldown circuit breakers (reset automatically on AI/integrations save)
const slotCircuitBreakers = new Map<string, { openUntilMs: number; reason: string }>();

// Account-wide Cloudflare Workers AI daily Neuron / 429 quota cooldown for 0ms bypass inside failover loop
let workersAiQuotaCooldownUntilMs = 0;

// 60s configResolver isolate cache keyed by cache epoch (invalidated on AI / integrations save)
let aiConfigCacheEpoch = 1;
let aiConfigCacheEntry: {
  epoch: number;
  expiresAtMs: number;
  data: {
    customerService: StoredAiProviderConfig | null;
    storeManager: StoredAiProviderConfig | null;
    legacy: StoredAiProviderConfig | null;
  };
} | null = null;

// Optional dev/preview-only isolate AI config store when Supabase credentials are not configured
let mockPreviewCustomerServiceConfig: StoredAiProviderConfig | null = null;
let mockPreviewStoreManagerConfig: StoredAiProviderConfig | null = null;

export function setMockPreviewDualAiConfig(
  target: AiPipelineTarget,
  config: StoredAiProviderConfig | null
): void {
  if (target === 'store_manager') {
    mockPreviewStoreManagerConfig = config;
  } else {
    mockPreviewCustomerServiceConfig = config;
  }
  invalidateAiConfigCache();
}

export function resetMockPreviewDualAiConfigs(): void {
  mockPreviewCustomerServiceConfig = null;
  mockPreviewStoreManagerConfig = null;
  invalidateAiConfigCache();
}

export function invalidateAiConfigCache(): void {
  aiConfigCacheEpoch += 1;
  aiConfigCacheEntry = null;
}

export function getAiConfigCacheEpoch(): number {
  return aiConfigCacheEpoch;
}

export function isWorkersAiQuotaCooldownActive(nowMs = Date.now()): boolean {
  if (workersAiQuotaCooldownUntilMs <= 0) return false;
  if (nowMs >= workersAiQuotaCooldownUntilMs) {
    workersAiQuotaCooldownUntilMs = 0;
    return false;
  }
  return true;
}

export function recordWorkersAiQuotaExhausted(durationMs = AI_COOLDOWN_429_MS): void {
  workersAiQuotaCooldownUntilMs = Date.now() + Math.max(1000, durationMs);
}

export function resetWorkersAiQuotaCooldown(): void {
  workersAiQuotaCooldownUntilMs = 0;
}

function circuitKey(target: AiPipelineTarget, slotIndex: number): string {
  return `${target}:${slotIndex}`;
}

export function getSlotCooldownRemainingMs(target: AiPipelineTarget, slotIndex: number): number {
  const entry = slotCircuitBreakers.get(circuitKey(target, slotIndex));
  if (!entry) return 0;
  const rem = entry.openUntilMs - Date.now();
  if (rem <= 0) {
    slotCircuitBreakers.delete(circuitKey(target, slotIndex));
    return 0;
  }
  return rem;
}

export function isQuotaOrRateLimitError(status?: number, errorText?: string): boolean {
  return (
    status === 429 ||
    /\b429\b|quota|neuron|RESOURCE_EXHAUSTED|rate.?limit|daily limit/i.test(errorText || '')
  );
}

export function recordSlotFailure(
  target: AiPipelineTarget,
  slotIndex: number,
  status?: number,
  errorText?: string,
  provider?: AiProviderType
): void {
  const isQuota429 = isQuotaOrRateLimitError(status, errorText);
  if (isQuota429 && provider === 'workers_ai') {
    recordWorkersAiQuotaExhausted(AI_COOLDOWN_429_MS);
  }
  const isTransient =
    isQuota429 ||
    (typeof status === 'number' && (status >= 500 || status === 404 || status === 408)) ||
    /timeout|aborted|UNAVAILABLE|overloaded|high demand|not found/i.test(errorText || '');
  if (!isTransient) return;
  const durationMs = isQuota429 ? AI_COOLDOWN_429_MS : AI_COOLDOWN_TRANSIENT_MS;
  slotCircuitBreakers.set(circuitKey(target, slotIndex), {
    openUntilMs: Date.now() + durationMs,
    reason: isQuota429 ? 'quota_429' : 'transient',
  });
}

export function clearSlotCooldown(target: AiPipelineTarget, slotIndex: number): void {
  slotCircuitBreakers.delete(circuitKey(target, slotIndex));
}

export function resetAiCircuitBreakers(target?: AiPipelineTarget): void {
  invalidateAiConfigCache();
  if (!target) {
    slotCircuitBreakers.clear();
    resetWorkersAiQuotaCooldown();
    return;
  }
  if (target === 'customer_service') {
    resetWorkersAiQuotaCooldown();
  }
  for (const key of Array.from(slotCircuitBreakers.keys())) {
    if (key.startsWith(`${target}:`)) {
      slotCircuitBreakers.delete(key);
    }
  }
}

export function sanitizePipelineTarget(raw: unknown): AiPipelineTarget {
  return raw === 'store_manager' ? 'store_manager' : 'customer_service';
}

export function isProviderAllowedForTarget(
  provider: AiProviderType,
  target: AiPipelineTarget
): boolean {
  if (target === 'store_manager' && provider === 'workers_ai') return false;
  return true;
}

export function getBudgetMsForTarget(target: AiPipelineTarget): number {
  return target === 'store_manager'
    ? AI_BUDGET_MS_STORE_MANAGER
    : AI_BUDGET_MS_CUSTOMER_SERVICE;
}

export function getSlotLabel(index: number): string {
  return SLOT_LABELS[index] || `Slot ${index}`;
}

export function hasWorkersAiBinding(env: WorkerEnv): boolean {
  return Boolean(env.AI && typeof env.AI.run === 'function');
}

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
    const rest = stripped.slice('::ffff:'.length);
    if (rest.includes('.')) {
      return isPrivateOrBlockedIpv4(rest);
    }
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrBlockedIpv4(dotted);
    }
    return true;
  }
  return false;
}

export function validateWorkersAiModelId(model: string): boolean {
  const clean = (model || '').trim();
  if (!clean || clean.includes('..') || clean.length > 160) return false;
  return /^[@a-zA-Z0-9._\-\/:]+$/.test(clean);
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
  if (raw === 'workers_ai' || raw === 'openai_compatible' || raw === 'custom_http') return raw;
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

export function defaultModelForProvider(provider: AiProviderType, env?: WorkerEnv): string {
  if (provider === 'workers_ai') return DEFAULT_WORKERS_AI_PRIMARY_MODEL;
  if (provider === 'openai_compatible') return DEFAULT_OPENAI_MODEL;
  if (provider === 'gemini') return (env?.GEMINI_MODEL || '').trim() || DEFAULT_GEMINI_MODEL;
  return '';
}

export function createDefaultSlot(
  index: number,
  env?: WorkerEnv,
  target: AiPipelineTarget = 'customer_service'
): AiSlotConfig {
  const allowWorkersAi = target !== 'store_manager' && hasWorkersAiBinding(env || {});
  if (index === 0) {
    return {
      enabled: true,
      provider: allowWorkersAi ? 'workers_ai' : 'gemini',
      model: allowWorkersAi
        ? DEFAULT_WORKERS_AI_8B_MODEL
        : defaultModelForProvider('gemini', env),
      baseUrl: '',
      authHeaderMode: 'bearer',
      customHeaderName: 'X-API-Key',
      apiKey: '',
    };
  }
  if (index === 1) {
    if (target === 'customer_service') {
      return {
        enabled: allowWorkersAi,
        provider: allowWorkersAi ? 'workers_ai' : 'gemini',
        model: allowWorkersAi
          ? DEFAULT_WORKERS_AI_70B_MODEL
          : defaultModelForProvider('gemini', env),
        baseUrl: '',
        authHeaderMode: 'bearer',
        customHeaderName: 'X-API-Key',
        apiKey: '',
      };
    }
    return {
      enabled: false,
      provider: 'openai_compatible',
      model: DEFAULT_OPENAI_MODEL,
      baseUrl: DEFAULT_OPENAI_BASE_URL,
      authHeaderMode: 'bearer',
      customHeaderName: 'X-API-Key',
      apiKey: '',
    };
  }
  if (target === 'customer_service') {
    return {
      enabled: allowWorkersAi || Boolean((env?.GEMINI_API_KEY || '').trim()),
      provider: 'gemini',
      model: defaultModelForProvider('gemini', env),
      baseUrl: '',
      authHeaderMode: 'bearer',
      customHeaderName: 'X-API-Key',
      apiKey: '',
    };
  }
  return {
    enabled: false,
    provider: 'openai_compatible',
    model: DEFAULT_OPENAI_MODEL,
    baseUrl: DEFAULT_OPENAI_BASE_URL,
    authHeaderMode: 'bearer',
    customHeaderName: 'X-API-Key',
    apiKey: '',
  };
}

export function buildStoreManagerPresetConfig(
  existingSlots?: AiSlotConfig[],
  env?: WorkerEnv
): StoredAiProviderConfig {
  const prev0 = existingSlots?.[0];
  const prev1 = existingSlots?.[1];
  const prev2 = existingSlots?.[2];
  const existingGeminiKey =
    prev0?.provider === 'gemini'
      ? prev0.apiKey
      : prev1?.provider === 'gemini'
        ? prev1.apiKey
        : prev2?.provider === 'gemini'
          ? prev2.apiKey
          : '';
  const slot0: AiSlotConfig = {
    enabled: true,
    provider: 'gemini',
    model: (env?.GEMINI_MODEL || '').trim() || DEFAULT_GEMINI_MODEL,
    baseUrl: '',
    authHeaderMode: 'bearer',
    customHeaderName: 'X-API-Key',
    apiKey: existingGeminiKey,
  };
  const slot1Candidate = prev1?.provider !== 'workers_ai' ? prev1 : undefined;
  const slot1: AiSlotConfig = {
    enabled: Boolean(slot1Candidate?.enabled && slot1Candidate?.apiKey && slot1Candidate?.baseUrl),
    provider: slot1Candidate?.provider || 'openai_compatible',
    model: slot1Candidate?.model || DEFAULT_OPENAI_MODEL,
    baseUrl: slot1Candidate?.baseUrl || DEFAULT_OPENAI_BASE_URL,
    authHeaderMode: slot1Candidate?.authHeaderMode || 'bearer',
    customHeaderName: slot1Candidate?.customHeaderName || 'X-API-Key',
    apiKey: slot1Candidate?.apiKey || '',
  };
  const slot2Candidate = prev2?.provider !== 'workers_ai' ? prev2 : undefined;
  const slot2: AiSlotConfig = {
    enabled: Boolean(slot2Candidate?.enabled && slot2Candidate?.apiKey && slot2Candidate?.baseUrl),
    provider: slot2Candidate?.provider || 'openai_compatible',
    model: slot2Candidate?.model || DEFAULT_OPENAI_MODEL,
    baseUrl: slot2Candidate?.baseUrl || DEFAULT_OPENAI_BASE_URL,
    authHeaderMode: slot2Candidate?.authHeaderMode || 'bearer',
    customHeaderName: slot2Candidate?.customHeaderName || 'X-API-Key',
    apiKey: slot2Candidate?.apiKey || '',
  };
  return {
    provider: slot0.provider,
    model: slot0.model,
    baseUrl: slot0.baseUrl,
    authHeaderMode: slot0.authHeaderMode,
    customHeaderName: slot0.customHeaderName,
    apiKey: slot0.apiKey,
    failovers: [slot1, slot2],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Customer Service Fastest Preset: 8B -> 70B -> Gemini visibly across all 3 slots!
 */
export function buildFastestPresetConfig(
  existingSlots?: AiSlotConfig[],
  env?: WorkerEnv
): StoredAiProviderConfig {
  const prev0 = existingSlots?.[0];
  const prev1 = existingSlots?.[1];
  const prev2 = existingSlots?.[2];
  const carriedGeminiKey =
    prev2?.provider === 'gemini' && prev2.apiKey
      ? prev2.apiKey
      : prev1?.provider === 'gemini' && prev1.apiKey
        ? prev1.apiKey
        : prev0?.provider === 'gemini' && prev0.apiKey
          ? prev0.apiKey
          : '';
  const slot0: AiSlotConfig = {
    enabled: true,
    provider: 'workers_ai',
    model: DEFAULT_WORKERS_AI_8B_MODEL,
    baseUrl: '',
    authHeaderMode: 'bearer',
    customHeaderName: 'X-API-Key',
    apiKey: '',
  };
  const slot1: AiSlotConfig = {
    enabled: true,
    provider: 'workers_ai',
    model: DEFAULT_WORKERS_AI_70B_MODEL,
    baseUrl: '',
    authHeaderMode: 'bearer',
    customHeaderName: 'X-API-Key',
    apiKey: '',
  };
  const slot2: AiSlotConfig = {
    enabled: true,
    provider: 'gemini',
    model: (env?.GEMINI_MODEL || '').trim() || DEFAULT_GEMINI_MODEL,
    baseUrl: '',
    authHeaderMode: 'bearer',
    customHeaderName: 'X-API-Key',
    apiKey: carriedGeminiKey,
  };
  return {
    provider: slot0.provider,
    model: slot0.model,
    baseUrl: slot0.baseUrl,
    authHeaderMode: slot0.authHeaderMode,
    customHeaderName: slot0.customHeaderName,
    apiKey: slot0.apiKey,
    failovers: [slot1, slot2],
    updatedAt: new Date().toISOString(),
  };
}

function normalizeSlot(
  raw: Partial<AiSlotConfig> | undefined,
  index: number,
  env?: WorkerEnv,
  target: AiPipelineTarget = 'customer_service'
): AiSlotConfig {
  const base = createDefaultSlot(index, env, target);
  if (!raw || typeof raw !== 'object') return base;
  let provider = sanitizeProviderType(raw.provider ?? base.provider);
  let enabled = typeof raw.enabled === 'boolean' ? raw.enabled : index === 0;
  let model = (typeof raw.model === 'string' && raw.model.trim()) || defaultModelForProvider(provider, env);

  // Strictly exclude workers_ai from Store Manager pipeline
  if (!isProviderAllowedForTarget(provider, target)) {
    provider = 'gemini';
    model = defaultModelForProvider('gemini', env);
    if (index > 0) enabled = false;
  }

  const rawBase = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : '';
  return {
    enabled,
    provider,
    model,
    baseUrl:
      provider === 'openai_compatible' && rawBase
        ? normalizeOpenAiEndpoint(rawBase)
        : rawBase,
    authHeaderMode: sanitizeAuthHeaderMode(raw.authHeaderMode),
    customHeaderName: sanitizeCustomHeaderName(raw.customHeaderName),
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
  };
}

/**
 * Resolves exactly 3 ordered slots: [0: Primary, 1: Failover 1, 2: Failover 2].
 * Flat top-level fields on StoredAiProviderConfig always mirror Slot 0.
 */
export function normalizeAiConfigSlots(
  stored: Partial<StoredAiProviderConfig> | null,
  env?: WorkerEnv,
  target: AiPipelineTarget = 'customer_service'
): [AiSlotConfig, AiSlotConfig, AiSlotConfig] {
  const slot0: AiSlotConfig = stored
    ? normalizeSlot(
        {
          enabled: true,
          provider: stored.provider,
          model: stored.model,
          baseUrl: stored.baseUrl,
          authHeaderMode: stored.authHeaderMode,
          customHeaderName: stored.customHeaderName,
          apiKey: stored.apiKey,
        },
        0,
        env,
        target
      )
    : createDefaultSlot(0, env, target);
  const failovers = Array.isArray(stored?.failovers) ? stored.failovers : [];
  const slot1 = normalizeSlot(failovers[0], 1, env, target);
  const slot2 = normalizeSlot(failovers[1], 2, env, target);
  return [slot0, slot1, slot2];
}

function summarizeSingleSlot(
  slot: AiSlotConfig,
  index: number,
  env: WorkerEnv,
  target: AiPipelineTarget = 'customer_service'
): PublicAiSlotSummary {
  const dbKey = (slot.apiKey || '').trim();
  const envGeminiKey = (env.GEMINI_API_KEY || '').trim();
  const bindingAvailable = hasWorkersAiBinding(env);
  const cooldownRemainingMs = getSlotCooldownRemainingMs(target, index);

  let source: PublicAiSlotSummary['source'] = 'none';
  let activeKey = '';
  if (slot.provider === 'workers_ai') {
    source = bindingAvailable ? 'binding' : 'none';
  } else if (dbKey.length > 0) {
    source = 'database';
    activeKey = dbKey;
  } else if (slot.provider === 'gemini' && envGeminiKey.length > 0) {
    source = 'env';
    activeKey = envGeminiKey;
  }

  return {
    index,
    label: getSlotLabel(index),
    enabled: slot.enabled,
    provider: slot.provider,
    model: slot.model || defaultModelForProvider(slot.provider, env),
    baseUrl: slot.baseUrl || '',
    authHeaderMode: slot.authHeaderMode,
    customHeaderName: slot.customHeaderName,
    hasApiKey: slot.provider === 'workers_ai' ? bindingAvailable : activeKey.length > 0,
    hasDbKey: slot.provider !== 'workers_ai' && typeof slot.apiKey === 'string' && dbKey.length > 0,
    maskedApiKey: slot.provider === 'workers_ai' ? (bindingAvailable ? 'Edge Binding' : '') : maskSecretKey(activeKey),
    source,
    ...(cooldownRemainingMs > 0 ? { cooldownRemainingSec: Math.ceil(cooldownRemainingMs / 1000) } : {}),
  };
}

export function buildPublicAiSummary(
  stored: Partial<StoredAiProviderConfig> | null,
  env: WorkerEnv,
  target: AiPipelineTarget = 'customer_service'
): PublicAiProviderSummary {
  const slots = normalizeAiConfigSlots(stored, env, target);
  const slotSummaries = slots.map((s, idx) => summarizeSingleSlot(s, idx, env, target));
  const primary = slotSummaries[0];

  return {
    provider: primary.provider,
    model: primary.model,
    baseUrl: primary.baseUrl,
    authHeaderMode: primary.authHeaderMode,
    customHeaderName: primary.customHeaderName,
    hasApiKey: primary.hasApiKey,
    maskedApiKey: primary.maskedApiKey,
    source: primary.source,
    workersAiBinding: hasWorkersAiBinding(env),
    slots: slotSummaries,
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

function parseRawStoredAiConfig(
  raw: unknown,
  env: WorkerEnv,
  target: AiPipelineTarget
): StoredAiProviderConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const failovers = Array.isArray(obj.failovers)
    ? obj.failovers
        .slice(0, 2)
        .map((item, idx) => normalizeSlot(item as Partial<AiSlotConfig>, idx + 1, env, target))
    : undefined;

  const normalized0 = normalizeSlot(
    {
      enabled: true,
      provider: obj.provider as AiProviderType,
      model: typeof obj.model === 'string' ? obj.model : '',
      baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl : '',
      authHeaderMode: sanitizeAuthHeaderMode(obj.authHeaderMode),
      customHeaderName: sanitizeCustomHeaderName(obj.customHeaderName),
      apiKey: typeof obj.apiKey === 'string' ? obj.apiKey : '',
    },
    0,
    env,
    target
  );

  return {
    provider: normalized0.provider,
    model: normalized0.model,
    baseUrl: normalized0.baseUrl,
    authHeaderMode: normalized0.authHeaderMode,
    customHeaderName: normalized0.customHeaderName,
    apiKey: normalized0.apiKey,
    ...(failovers ? { failovers } : {}),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
  };
}

/**
 * Loads independent Customer Service and Store Manager AI configs with 60s epoch-keyed
 * isolate caching. Legacy flat `aiConfig` NEVER hijacks dual-pipeline configs once
 * `aiConfigCustomerService` or `aiConfigStoreManager` is configured.
 */
export async function loadStoredDualAiConfigs(
  env: WorkerEnv,
  options?: { bypassCache?: boolean }
): Promise<{
  customerService: StoredAiProviderConfig | null;
  storeManager: StoredAiProviderConfig | null;
  legacy: StoredAiProviderConfig | null;
}> {
  const nowMs = Date.now();
  if (
    !options?.bypassCache &&
    aiConfigCacheEntry &&
    aiConfigCacheEntry.epoch === aiConfigCacheEpoch &&
    nowMs < aiConfigCacheEntry.expiresAtMs
  ) {
    return aiConfigCacheEntry.data;
  }

  if (!(env.SUPABASE_URL || '').trim() || !(env.SUPABASE_SERVICE_ROLE_KEY || '').trim()) {
    return {
      customerService: mockPreviewCustomerServiceConfig,
      storeManager: mockPreviewStoreManagerConfig,
      legacy: null,
    };
  }

  try {
    const requestEpoch = aiConfigCacheEpoch;
    const row = await supabaseRestGetOne('site_settings', 'key=eq.admin_integrations', env);
    const val = row?.value as Record<string, unknown> | undefined;
    const legacyRaw = val?.aiConfig;
    const csRaw = val?.aiConfigCustomerService;
    const smRaw = val?.aiConfigStoreManager;

    const legacy = parseRawStoredAiConfig(legacyRaw, env, 'customer_service');
    const hasDualConfigs = Boolean(csRaw && typeof csRaw === 'object') || Boolean(smRaw && typeof smRaw === 'object');
    const customerService =
      parseRawStoredAiConfig(csRaw, env, 'customer_service') || (hasDualConfigs ? null : legacy);
    const storeManager =
      parseRawStoredAiConfig(smRaw, env, 'store_manager') ||
      (hasDualConfigs ? null : parseRawStoredAiConfig(legacyRaw, env, 'store_manager'));

    const resolved = { customerService, storeManager, legacy };
    if (requestEpoch === aiConfigCacheEpoch) {
      aiConfigCacheEntry = {
        epoch: requestEpoch,
        expiresAtMs: Date.now() + AI_CONFIG_CACHE_TTL_MS,
        data: resolved,
      };
    }
    return resolved;
  } catch {
    return { customerService: null, storeManager: null, legacy: null };
  }
}

export async function loadStoredAiConfig(env: WorkerEnv): Promise<StoredAiProviderConfig | null> {
  const dual = await loadStoredDualAiConfigs(env);
  return dual.customerService;
}

export function extractGeminiFinishReason(data: Record<string, unknown> | null): string | undefined {
  if (!data || !Array.isArray(data.candidates) || data.candidates.length === 0) return undefined;
  const first = data.candidates[0] as Record<string, unknown> | undefined;
  if (!first || typeof first !== 'object') return undefined;
  const reason = first.finishReason ?? first.finish_reason;
  return typeof reason === 'string' && reason.trim() ? reason.trim() : undefined;
}

export function extractGeminiResponseText(data: Record<string, unknown> | null): string {
  if (!data || !Array.isArray(data.candidates)) return '';
  for (const cand of data.candidates) {
    if (!cand || typeof cand !== 'object') continue;
    const candObj = cand as {
      content?: { parts?: Array<{ text?: unknown; thought?: unknown }> };
      text?: unknown;
    };
    const parts = Array.isArray(candObj.content?.parts) ? candObj.content!.parts : [];
    const nonThought = parts
      .filter((p) => p && !p.thought && typeof p.text === 'string')
      .map((p) => String(p.text || ''))
      .join('')
      .trim();
    if (nonThought) return nonThought;

    const anyPartText = parts
      .filter((p) => p && typeof p.text === 'string')
      .map((p) => String(p.text || ''))
      .join('')
      .trim();
    if (anyPartText) return anyPartText;

    if (typeof candObj.text === 'string' && candObj.text.trim()) {
      return candObj.text.trim();
    }
  }
  return '';
}

/**
 * Deterministically repairs truncated LLM JSON outputs (closed & unclosed ```json fences,
 * dangling trailing escape characters, unclosed strings, dangling keys/commas, and LIFO brackets).
 */
export function repairTruncatedJson(raw: string): string {
  let text = (raw || '').trim();
  if (!text) return '';

  // Strip closed or unclosed markdown code fences
  const closedFence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (closedFence) {
    text = closedFence[1].trim();
  } else {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/```+$/g, '').trim();
  }

  const startIdx = text.search(/[{[]/);
  if (startIdx === -1) return '';
  text = text.slice(startIdx);

  // Fast check if already valid
  try {
    JSON.parse(text);
    return text;
  } catch {
    // Continue surgical repair
  }

  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if (ch === '}' || ch === ']') {
      if (stack.length > 0 && stack[stack.length - 1] === ch) {
        stack.pop();
      }
    }
  }

  // Strip odd trailing backslash inside unclosed string before closing quote
  if (inString) {
    if (escaped && text.endsWith('\\')) {
      text = text.slice(0, -1);
    }
    text += '"';
  }

  // Strip incomplete trailing JSON primitives (e.g., `tru`, `fals`, `nul`, `45.`, `1e+`, `-`) without touching valid `true`/`false`/`null`
  text = text
    .replace(/(:\s*)(-?(?:\d+\.\d*|\d+))[eE][+-]?\s*$/s, '$1$2')
    .replace(/(:\s*-?\d+)\.\s*$/s, '$1')
    .replace(/:\s*(?:tru|tr|t|fals|fal|fa|f|nul|nu|n|-)\s*$/s, ': null')
    .replace(/([\[,]\s*)(-?(?:\d+\.\d*|\d+))[eE][+-]?\s*$/s, '$1$2')
    .replace(/([\[,]\s*-?\d+)\.\s*$/s, '$1')
    .replace(/([\[,]\s*)(?:tru|tr|t|fals|fal|fa|f|nul|nu|n|-)\s*$/s, '$1');

  // Strip dangling colon-only keys or trailing commas inside objects/arrays
  text = text
    .replace(/,\s*"[^"]*"\s*:\s*$/s, '')
    .replace(/{\s*"[^"]*"\s*:\s*$/s, '{')
    .replace(/,\s*"[^"]*"\s*$/s, '')
    .replace(/:\s*$/s, ': null')
    .replace(/,\s*$/s, '');

  // Recount unclosed brackets cleanly after stripping trailing tokens
  const cleanStack: string[] = [];
  inString = false;
  escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') cleanStack.push('}');
    else if (ch === '[') cleanStack.push(']');
    else if (ch === '}' || ch === ']') {
      if (cleanStack.length > 0 && cleanStack[cleanStack.length - 1] === ch) {
        cleanStack.pop();
      }
    }
  }

  while (cleanStack.length > 0) {
    text = text.replace(/,\s*$/s, '') + cleanStack.pop()!;
  }

  return text;
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed.replace(/^```(?:json)?\s*/i, '').trim();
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

export function parseAgentJsonPayload(raw: string): Record<string, unknown> | null {
  const direct = extractJsonObject(raw);
  if (direct) return direct;
  const repaired = repairTruncatedJson(raw);
  if (!repaired) return null;
  try {
    const parsed = JSON.parse(repaired);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return extractJsonObject(repaired);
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

function isGeminiRetryableStatus(status?: number, errText?: string): boolean {
  if (status && [404, 429, 500, 502, 503, 504].includes(status)) return true;
  return /UNAVAILABLE|high demand|overloaded|quota|RESOURCE_EXHAUSTED|not found|timeout|aborted/i.test(
    errText || ''
  );
}

function runPromiseWithTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  if (!timeoutMs || timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Native Cloudflare Workers AI binding execution (10k free Neurons/day).
 * - Disables slow FSM JSON grammar (`useJsonMode: false`)
 * - Passes `disableInternalFallback: true` when multi-slot Workers AI is configured (zero duplicate 70B)
 * - Enforces slot timeout caps and detects 429 daily Neuron quota exhaustion cleanly
 */
export async function callWorkersAi(params: {
  prompt: string;
  systemInstruction?: string;
  model?: string;
  env: WorkerEnv;
  hasImage?: boolean;
  maxTokens?: number;
  timeoutMs?: number;
  disableInternalFallback?: boolean;
  useJsonMode?: boolean;
}): Promise<{ ok: boolean; status?: number; text?: string; error?: string; model: string; skipped?: boolean }> {
  const primaryModel = (params.model || '').trim() || DEFAULT_WORKERS_AI_PRIMARY_MODEL;
  if (params.hasImage) {
    return {
      ok: false,
      skipped: true,
      model: primaryModel,
      error: 'Workers AI text model skipped for image/vision request (<1ms).',
    };
  }
  if (!hasWorkersAiBinding(params.env)) {
    return {
      ok: false,
      skipped: true,
      model: primaryModel,
      error: 'Cloudflare Workers AI binding (env.AI) is not attached in this runtime.',
    };
  }

  const useJsonMode = params.useJsonMode ?? false;
  const fallbackSibling =
    primaryModel === DEFAULT_WORKERS_AI_FALLBACK_MODEL
      ? DEFAULT_WORKERS_AI_PRIMARY_MODEL
      : DEFAULT_WORKERS_AI_FALLBACK_MODEL;
  const modelsToTry =
    params.disableInternalFallback || primaryModel === fallbackSibling
      ? [primaryModel]
      : [primaryModel, fallbackSibling];

  const messages = [
    ...(params.systemInstruction ? [{ role: 'system', content: params.systemInstruction }] : []),
    { role: 'user', content: params.prompt },
  ];

  let lastError = 'Workers AI failed.';
  let lastStatus: number | undefined;
  for (const m of modelsToTry) {
    try {
      const payload: Record<string, unknown> = {
        messages,
        max_tokens: params.maxTokens ?? 700,
        temperature: 0.2,
      };
      if (useJsonMode) {
        payload.response_format = { type: 'json_object' };
      }
      const aiPromise = params.env.AI!.run(m, payload);
      const output = (await runPromiseWithTimeout(
        aiPromise,
        params.timeoutMs ?? 8000,
        `Workers AI (${m})`
      )) as { response?: unknown; text?: unknown; choices?: Array<{ message?: { content?: unknown } }> } | null;

      const text =
        (typeof output?.response === 'string' && output.response.trim()) ||
        (typeof output?.text === 'string' && output.text.trim()) ||
        (typeof output?.choices?.[0]?.message?.content === 'string' &&
          output.choices[0].message.content.trim()) ||
        '';
      if (text) {
        return { ok: true, text, model: m };
      }
      lastError = `Workers AI model ${m} returned an empty reply.`;
    } catch (err) {
      const errStatus =
        typeof (err as { status?: unknown })?.status === 'number'
          ? ((err as { status: number }).status)
          : undefined;
      const errMsg = toReadableErrorMessage(err, `Workers AI model ${m} failed.`);
      lastStatus = errStatus ?? (isQuotaOrRateLimitError(undefined, errMsg) ? 429 : undefined);
      lastError = errMsg;
      if (isQuotaOrRateLimitError(lastStatus, lastError)) {
        recordWorkersAiQuotaExhausted();
        return { ok: false, status: 429, model: m, error: lastError };
      }
    }
  }

  return { ok: false, ...(lastStatus ? { status: lastStatus } : {}), model: primaryModel, error: lastError };
}

export async function callConfiguredAiText(params: {
  prompt: string;
  systemInstruction?: string;
  config: StoredAiProviderConfig | AiSlotConfig;
  env: WorkerEnv;
  timeoutMs?: number;
  geminiTimeoutMs?: number;
  externalTimeoutMs?: number;
  responseFormatJson?: boolean;
  maxOutputTokens?: number;
  imageInline?: { mimeType: string; data: string };
  hasImage?: boolean;
  disableInternalFallback?: boolean;
  isConnectivityTest?: boolean;
}): Promise<{
  ok: boolean;
  text?: string;
  status?: number;
  error?: string;
  provider: AiProviderType;
  model: string;
  finishReason?: string;
  skipped?: boolean;
}> {
  const provider = params.config.provider;
  const hasImage = Boolean(params.hasImage || params.imageInline);

  if (provider === 'workers_ai') {
    const res = await callWorkersAi({
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      model: params.config.model,
      env: params.env,
      hasImage,
      maxTokens: params.maxOutputTokens,
      timeoutMs: params.timeoutMs ?? params.externalTimeoutMs ?? 8000,
      disableInternalFallback: params.disableInternalFallback,
      useJsonMode: false,
    });
    return { ...res, provider: 'workers_ai' };
  }

  const timeoutMs =
    params.timeoutMs ??
    (provider === 'gemini' ? params.geminiTimeoutMs ?? 45000 : params.externalTimeoutMs ?? 45000);
  const apiKey =
    (params.config.apiKey || '').trim() ||
    (provider === 'gemini' ? (params.env.GEMINI_API_KEY || '').trim() : '');
  const model =
    (params.config.model || '').trim() ||
    (provider === 'openai_compatible' ? DEFAULT_OPENAI_MODEL : defaultModelForProvider('gemini', params.env));

  if (!apiKey && provider !== 'custom_http') {
    return {
      ok: false,
      skipped: true,
      provider,
      model,
      error: 'No API key is configured for the selected AI provider.',
    };
  }

  try {
    if (provider === 'gemini') {
      // Trim nested Gemini retries to max 2 attempts so wall-clock budgets stay tight
      const candidateModels = Array.from(new Set([model, ...GEMINI_CASCADE_MODELS])).slice(0, 2);
      let lastStatus: number | undefined;
      let lastErr = 'Gemini request failed.';
      let lastModel = model;

      for (const candidateModel of candidateModels) {
        lastModel = candidateModel;
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          candidateModel
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        const parts: Array<Record<string, unknown>> = [];
        if (params.imageInline) {
          parts.push({ inlineData: params.imageInline });
        }
        parts.push({ text: params.prompt });

        const generationConfig: Record<string, unknown> = {};
        if (params.maxOutputTokens) generationConfig.maxOutputTokens = params.maxOutputTokens;
        if (params.responseFormatJson) generationConfig.responseMimeType = 'application/json';
        // Drop thinkingConfig on connectivity ping tests & gemini-3.5-flash-lite
        const omitThinking =
          Boolean(params.isConnectivityTest) || /gemini-3\.5-flash-lite/i.test(candidateModel);
        if (!omitThinking && /gemini-2\.5|gemini-3/i.test(candidateModel)) {
          generationConfig.thinkingConfig = { thinkingBudget: 0 };
        }

        const bodyPayload: Record<string, unknown> = {
          contents: [{ role: 'user', parts }],
          ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
        };
        if (params.systemInstruction) {
          bodyPayload.systemInstruction = { parts: [{ text: params.systemInstruction }] };
        }

        try {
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
            lastStatus = res.status;
            lastErr =
              res.status === 405
                ? 'HTTP 405 Method Not Allowed — verify the endpoint supports POST JSON requests.'
                : toReadableErrorMessage(data, `AI provider returned HTTP ${res.status}.`);
            if (isGeminiRetryableStatus(res.status, lastErr)) continue;
            return { ok: false, status: res.status, provider, model: candidateModel, error: lastErr };
          }
          const finishReason = extractGeminiFinishReason(data);
          const text = extractGeminiResponseText(data);
          if (!text) {
            lastErr = `Gemini model ${candidateModel} returned an empty reply.`;
            continue;
          }
          return {
            ok: true,
            status: res.status,
            provider,
            model: candidateModel,
            text,
            ...(finishReason ? { finishReason } : {}),
          };
        } catch (err) {
          lastErr = isAbortTimeoutError(err)
            ? `AI request timed out after ${Math.round(timeoutMs / 1000)}s.`
            : toReadableErrorMessage(err, 'Gemini request failed.');
          if (!isGeminiRetryableStatus(undefined, lastErr)) {
            return { ok: false, provider, model: candidateModel, error: lastErr };
          }
        }
      }

      return { ok: false, status: lastStatus, provider, model: lastModel, error: lastErr };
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

    const userContent = params.imageInline
      ? [
          { type: 'text', text: params.prompt },
          {
            type: 'image_url',
            image_url: { url: `data:${params.imageInline.mimeType};base64,${params.imageInline.data}` },
          },
        ]
      : params.prompt;

    const buildPayload = (includeJsonFormat: boolean) =>
      provider === 'openai_compatible'
        ? {
            model,
            messages: [
              ...(params.systemInstruction
                ? [{ role: 'system', content: params.systemInstruction }]
                : []),
              { role: 'user', content: userContent },
            ],
            temperature: 0.2,
            ...(params.maxOutputTokens ? { max_tokens: params.maxOutputTokens } : {}),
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

    // Retry once unconditionally without response_format if the provider rejects JSON mode (HTTP 400 / 422)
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
      '';

    if (!replyText.trim()) {
      return { ok: false, status: res.status, provider, model, error: 'AI endpoint returned an empty reply.' };
    }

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

/**
 * Executes an AI request strictly across Slot 0 (Primary) -> Slot 1 (Failover 1) -> Slot 2 (Failover 2).
 * - Evaluates `isWorkersAiQuotaCooldownActive()` inside the loop for 0ms 429 bypass across Workers AI slots
 * - Disables duplicate internal 70B fallback when multiple Workers AI slots are enabled
 * - Enforces fair 6000ms (8B) / 8000ms (70B) slot caps inside the 22s total wall-clock budget
 */
export async function executeWithAiFailover(params: {
  prompt: string;
  systemInstruction?: string;
  config?: StoredAiProviderConfig | null;
  env: WorkerEnv;
  target?: AiPipelineTarget;
  budgetMs?: number;
  bypassCircuitBreaker?: boolean;
  geminiTimeoutMs?: number;
  externalTimeoutMs?: number;
  responseFormatJson?: boolean;
  maxOutputTokens?: number;
  imageInline?: { mimeType: string; data: string };
  hasImage?: boolean;
  requireJsonObject?: boolean;
  isConnectivityTest?: boolean;
}): Promise<AiExecutionResult> {
  const target: AiPipelineTarget = params.target || 'customer_service';
  const slots = normalizeAiConfigSlots(params.config || null, params.env, target);
  const enabledSlots = slots.filter((s) => s.enabled && isProviderAllowedForTarget(s.provider, target));
  const workersAiSlotCount = enabledSlots.filter((s) => s.provider === 'workers_ai').length;
  const attempts: AiExecutionResult['attempts'] = [];
  let firstAttemptedNonSkipped = -1;

  const effectiveBudgetMs =
    typeof params.budgetMs === 'number' && params.budgetMs > 0
      ? params.budgetMs
      : params.target
        ? getBudgetMsForTarget(target)
        : undefined;
  const deadlineMs = effectiveBudgetMs ? Date.now() + effectiveBudgetMs : undefined;

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const slotLabel = getSlotLabel(i);
    if (!slot.enabled) {
      attempts.push({
        slotIndex: i,
        slotLabel,
        provider: slot.provider,
        model: slot.model,
        ok: false,
        latencyMs: 0,
        skipped: true,
        error: 'Slot disabled',
      });
      continue;
    }

    if (!isProviderAllowedForTarget(slot.provider, target)) {
      attempts.push({
        slotIndex: i,
        slotLabel,
        provider: slot.provider,
        model: slot.model,
        ok: false,
        latencyMs: 0,
        skipped: true,
        error: `Provider ${slot.provider} is excluded from ${target}.`,
      });
      continue;
    }

    if (!params.bypassCircuitBreaker) {
      if (slot.provider === 'workers_ai' && isWorkersAiQuotaCooldownActive()) {
        attempts.push({
          slotIndex: i,
          slotLabel,
          provider: slot.provider,
          model: slot.model,
          ok: false,
          latencyMs: 0,
          skipped: true,
          error: 'Workers AI daily quota cooldown active (0ms bypass).',
        });
        continue;
      }
      const remCooldownMs = getSlotCooldownRemainingMs(target, i);
      if (remCooldownMs > 0) {
        attempts.push({
          slotIndex: i,
          slotLabel,
          provider: slot.provider,
          model: slot.model,
          ok: false,
          latencyMs: 0,
          skipped: true,
          error: `Cooldown active (${Math.ceil(remCooldownMs / 1000)}s remaining).`,
        });
        continue;
      }
    }

    let slotGeminiTimeout = params.geminiTimeoutMs;
    let slotExternalTimeout = params.externalTimeoutMs;
    let slotSpecificTimeout: number | undefined;
    if (enabledSlots.length >= 3 && slot.provider === 'workers_ai') {
      if (i === 0) {
        slotSpecificTimeout = params.isConnectivityTest
          ? AI_SLOT0_8B_PING_TIMEOUT_MS
          : AI_SLOT0_8B_TIMEOUT_MS;
      } else if (i === 1) {
        slotSpecificTimeout = AI_SLOT1_70B_TIMEOUT_MS;
      }
    }

    if (deadlineMs !== undefined) {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 400) {
        attempts.push({
          slotIndex: i,
          slotLabel,
          provider: slot.provider,
          model: slot.model,
          ok: false,
          latencyMs: 0,
          skipped: true,
          error: `Wall-clock budget (${Math.round((effectiveBudgetMs || 0) / 1000)}s) exhausted.`,
        });
        break;
      }
      const capped = Math.max(1000, remainingMs);
      slotGeminiTimeout = slotGeminiTimeout ? Math.min(slotGeminiTimeout, capped) : capped;
      slotExternalTimeout = slotExternalTimeout ? Math.min(slotExternalTimeout, capped) : capped;
      slotSpecificTimeout = slotSpecificTimeout ? Math.min(slotSpecificTimeout, capped) : capped;
    }

    const started = Date.now();
    const res = await callConfiguredAiText({
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      config: slot,
      env: params.env,
      timeoutMs: slot.provider === 'workers_ai' ? slotSpecificTimeout : undefined,
      geminiTimeoutMs: slotGeminiTimeout,
      externalTimeoutMs: slotExternalTimeout,
      responseFormatJson: params.responseFormatJson,
      maxOutputTokens: params.maxOutputTokens,
      imageInline: params.imageInline,
      hasImage: params.hasImage,
      disableInternalFallback: workersAiSlotCount > 1,
      isConnectivityTest: params.isConnectivityTest,
    });
    const latencyMs = Date.now() - started;

    if (!res.skipped && firstAttemptedNonSkipped === -1) {
      firstAttemptedNonSkipped = i;
    }

    if (res.ok && res.text) {
      if (params.requireJsonObject && !parseAgentJsonPayload(res.text)) {
        const parseErr = `${slotLabel} (${res.provider}) returned non-JSON output.`;
        attempts.push({
          slotIndex: i,
          slotLabel,
          provider: res.provider,
          model: res.model,
          ok: false,
          latencyMs,
          error: parseErr,
        });
        continue;
      }
      clearSlotCooldown(target, i);
      attempts.push({
        slotIndex: i,
        slotLabel,
        provider: res.provider,
        model: res.model,
        ok: true,
        latencyMs,
      });
      return {
        ok: true,
        text: res.text,
        status: res.status,
        provider: res.provider,
        model: res.model,
        slotIndex: i,
        slotLabel,
        failoverUsed: i > 0,
        latencyMs,
        attempts,
      };
    }

    if (!res.skipped) {
      recordSlotFailure(target, i, res.status, res.error, slot.provider);
    }

    attempts.push({
      slotIndex: i,
      slotLabel,
      provider: res.provider,
      model: res.model,
      ok: false,
      latencyMs,
      skipped: res.skipped,
      error: res.error,
    });
  }

  const relevantErrors = attempts
    .filter((a) => !a.skipped || a.slotIndex === 0)
    .map((a) => `${a.slotLabel} (${a.provider}): ${a.error || 'failed'}`);
  const summaryError =
    relevantErrors.length > 0
      ? relevantErrors.join(' | ')
      : 'No AI provider slot is enabled or configured.';

  return {
    ok: false,
    provider: slots[0].provider,
    model: slots[0].model,
    slotIndex: firstAttemptedNonSkipped >= 0 ? firstAttemptedNonSkipped : 0,
    slotLabel: getSlotLabel(firstAttemptedNonSkipped >= 0 ? firstAttemptedNonSkipped : 0),
    failoverUsed: false,
    latencyMs: attempts.reduce((acc, a) => acc + a.latencyMs, 0),
    error: summaryError,
    attempts,
  };
}

export async function testAiProviderConnection(
  config: StoredAiProviderConfig | AiSlotConfig,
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
    timeoutMs: config.provider === 'workers_ai' ? AI_SLOT0_8B_PING_TIMEOUT_MS : 25000,
    maxOutputTokens: 80,
    isConnectivityTest: true,
    disableInternalFallback: true,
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
