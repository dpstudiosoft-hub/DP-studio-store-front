import {
  hasSupabaseServiceRole,
  isMockFallbackAllowed,
  logWorkerEvent,
  resolveRequestMockHostname,
  supabaseRestDelete,
  supabaseRestGetOne,
  supabaseRestSelect,
  supabaseRestUpdate,
  supabaseRestUpsert,
  supabaseServiceRpc,
  verifyAdminRole,
  verifySupabaseToken,
  type WorkerEnv,
} from './supabaseAuth';
import {
  AI_BUDGET_MS_STORE_MANAGER,
  executeWithAiFailover,
  loadStoredDualAiConfigs,
  normalizeAiConfigSlots,
  parseAgentJsonPayload,
  repairTruncatedJson,
} from './aiProvider';
import { purgeStorefrontCaches } from './cacheHelper';
import { toAsciiDigits } from '../src/lib/phone';
import { canTransitionOrderStatus, type OrderStatus } from '../src/lib/commerce';
import { DEFAULT_CATEGORIES, DEFAULT_PRODUCTS } from '../src/lib/defaultSeed';
// TODO: REMOVE BEFORE PRODUCTION
import { buildMockAgentAResponse } from './mockFallback';

export const ALLOWED_AGENT_COMMANDS = new Set([
  'answer_only',
  'prepare_product_draft',
  'create_product',
  'update_price',
  'update_stock',
  'toggle_featured',
  'update_seo',
  'delete_product',
  'create_category',
  'update_cms_delivery',
  'update_cms_announcement',
  'store_analytics_summary',
  'update_order_status',
]);

export const STORE_MANAGER_APPROVAL_COMMANDS = new Set([
  'create_product',
  'update_price',
  'update_stock',
  'toggle_featured',
  'update_seo',
  'delete_product',
  'create_category',
  'update_cms_delivery',
  'update_cms_announcement',
  'update_order_status',
]);

export const HIGH_RISK_AGENT_TOOLS = STORE_MANAGER_APPROVAL_COMMANDS;

export const AGENT_A_MAX_MEMORY_MESSAGES = 30;
export const AGENT_A_MAX_MEMORY_CHARS = 280;
export const DEFAULT_CS_DAILY_CHAT_LIMIT = 500;

export const COMPACT_JSON_RETRY_INSTRUCTION =
  'PREVIOUS OUTPUT WAS TRUNCATED OR INVALID JSON. Return ONE compact, single-line valid JSON object ONLY with short concise string values, no markdown fences, and no commentary.';

const CROSS_AGENT_B_MARKERS = [
  'dpfashion_agent_b_memory_v1',
  'agent b',
  'customer service',
  'ticketId',
  'recommendedproductids',
  'customer concierge',
  '২৪/৭ কাস্টমার সার্ভিস',
];

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const ALLOWED_ORDER_STATUSES = new Set([
  'pending',
  'confirmed',
  'shipped',
  'delivered',
  'cancelled',
]);
const MAX_BASE64_IMAGE_CHARS = 6_900_000;

export interface AgentChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface PendingAgentAction {
  actionType: string;
  targetEntity: 'product' | 'category' | 'cms' | 'order';
  targetId: string | null;
  computedSlug: string | null;
  fields: Record<string, unknown>;
}

export const AGENT_A_IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;
const AGENT_A_IDEMPOTENCY_MAX_ENTRIES = 200;

const agentAIdempotencyCache = new Map<
  string,
  { expiresAt: number; payload: Record<string, unknown> }
>();

export function resetAgentAIdempotencyCache(): void {
  agentAIdempotencyCache.clear();
}

function getCachedAgentAResult(cacheKey: string): Record<string, unknown> | null {
  const hit = agentAIdempotencyCache.get(cacheKey);
  if (!hit) return null;
  if (Date.now() >= hit.expiresAt) {
    agentAIdempotencyCache.delete(cacheKey);
    return null;
  }
  return hit.payload;
}

function storeCachedAgentAResult(cacheKey: string, payload: Record<string, unknown>): void {
  if (agentAIdempotencyCache.size >= AGENT_A_IDEMPOTENCY_MAX_ENTRIES) {
    const oldestKey = agentAIdempotencyCache.keys().next().value;
    if (oldestKey) agentAIdempotencyCache.delete(oldestKey);
  }
  agentAIdempotencyCache.set(cacheKey, {
    expiresAt: Date.now() + AGENT_A_IDEMPOTENCY_TTL_MS,
    payload,
  });
}

export interface AgentACommandPlan {
  commandType?: string;
  targetProductId?: string;
  priceBDT?: number;
  stock?: number;
  featured?: boolean;
  titleEn?: string;
  titleBn?: string;
  categoryId?: string;
  nameEn?: string;
  nameBn?: string;
  parentId?: string;
  seoTitle?: string;
  seoDescription?: string;
  tags?: string[];
  dhakaDeliveryFee?: number;
  subDhakaDeliveryFee?: number;
  outsideDhakaDeliveryFee?: number;
  freeShippingThreshold?: number;
  announcementBn?: string;
  announcementEn?: string;
  orderNumber?: string;
  status?: string;
  message?: string;
  draftProduct?: Record<string, unknown>;
}

export interface CsDailyStats {
  used: number;
  errors: number;
  uniqueSessions: number;
  limit: number;
  dateDhaka: string;
}

/**
 * Fetches today's (Asia/Dhaka) Customer Service chat count, errors, and unique sessions from `system_logs`.
 */
export async function fetchCustomerServiceDailyStats(
  env: WorkerEnv,
  dailyLimitRaw?: unknown,
  _userAccessToken?: string
): Promise<CsDailyStats> {
  const parsedLimit = Number(dailyLimitRaw);
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit >= 1 && parsedLimit <= 100000
      ? Math.round(parsedLimit)
      : DEFAULT_CS_DAILY_CHAT_LIMIT;
  const dateDhaka = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  const startOfDayDhakaIso = new Date(`${dateDhaka}T00:00:00+06:00`).toISOString();

  try {
    const rows = await supabaseRestSelect(
      'system_logs',
      `select=event_type,metadata,created_at&event_type=in.(ai.customer_service.chat,ai.customer_service.error)&created_at=gte.${encodeURIComponent(startOfDayDhakaIso)}&limit=1000`,
      env
    );
    let used = 0;
    let errors = 0;
    const sessions = new Set<string>();
    for (const r of rows) {
      const et = String(r.event_type || '');
      if (et === 'ai.customer_service.chat') used += 1;
      else if (et === 'ai.customer_service.error') errors += 1;
      const meta = (r.metadata && typeof r.metadata === 'object' ? r.metadata : null) as Record<string, unknown> | null;
      const sid = typeof meta?.sessionId === 'string' && meta.sessionId.trim()
        ? meta.sessionId.trim()
        : typeof meta?.visitorId === 'string' && meta.visitorId.trim()
          ? meta.visitorId.trim()
          : '';
      if (sid) sessions.add(sid);
    }
    return { used, errors, uniqueSessions: sessions.size, limit, dateDhaka };
  } catch {
    return { used: 0, errors: 0, uniqueSessions: 0, limit, dateDhaka };
  }
}

/**
 * Cleans internal JSON/SyntaxError leaks into operator-safe EN/BN 502 error messages.
 */
export function formatAgentAiFailureMessage(rawError: unknown, lang: 'bn' | 'en' = 'en'): string {
  const raw = rawError instanceof Error ? rawError.message : String(rawError || '');
  const lower = raw.toLowerCase();
  const isParseLeak =
    lower.includes('syntaxerror') ||
    lower.includes('unterminated string') ||
    lower.includes('unexpected token') ||
    lower.includes('unexpected end of json') ||
    lower.includes('non-json output') ||
    lower.includes('invalid command payload') ||
    lower.includes('invalid product analysis format') ||
    lower.includes('invalid seo response format');
  const isTimeout = lower.includes('timed out') || lower.includes('timeout') || lower.includes('aborted');
  const isQuota = lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted');

  if (lang === 'bn') {
    if (isQuota) {
      return 'AI প্রোভাইডারের দৈনিক কোটা বা রেট-লিমিট শেষ হয়েছে। অনুগ্রহ করে বিকল্প প্রোভাইডার দিয়ে আবার চেষ্টা করুন।';
    }
    if (isTimeout) {
      return 'AI সার্ভিস থেকে সাড়া আসতে সময়সীমা অতিক্রম করেছে। অনুগ্রহ করে আরও সংক্ষিপ্ত নির্দেশ দিয়ে পুনরায় চেষ্টা করুন।';
    }
    if (isParseLeak) {
      return 'Store Manager AI-এর উত্তরটি সম্পূর্ণভাবে প্রক্রিয়া করা যায়নি। অনুগ্রহ করে আরও নির্দিষ্ট করে আবার চেষ্টা করুন।';
    }
    return 'Store Manager AI এই মুহূর্তে উত্তর দিতে পারেনি। অনুগ্রহ করে একটু পর আবার চেষ্টা করুন।';
  }

  if (isQuota) {
    return 'AI provider quota or rate limit exceeded. Try a failover slot or retry shortly.';
  }
  if (isTimeout) {
    return 'Store Manager AI timed out before completing the response. Please retry with a concise instruction.';
  }
  if (isParseLeak) {
    return 'Store Manager AI returned an incomplete structured response. Please retry or simplify the instruction.';
  }
  return raw && raw.length <= 200 && !/[<>{}]/.test(raw)
    ? raw
    : 'Store Manager AI could not complete the request cleanly. Please try again.';
}

/**
 * Filters out cross-agent Customer Service / Agent B namespace tags BEFORE slicing to 30 messages,
 * clamping each entry to 280 chars.
 */
export function formatAgentConversationMemory(
  messages: ReadonlyArray<{ role?: string; content?: unknown }> | undefined
): string {
  if (!Array.isArray(messages) || messages.length === 0) return '';
  const filtered = messages.filter((m) => {
    if (!m || typeof m.content !== 'string') return false;
    if (m.role !== 'user' && m.role !== 'assistant') return false;
    const lower = m.content.toLowerCase();
    return !CROSS_AGENT_B_MARKERS.some((marker) => lower.includes(marker));
  });
  return filtered
    .slice(-AGENT_A_MAX_MEMORY_MESSAGES)
    .map((m) => `${m.role === 'user' ? 'Admin' : 'Agent A'}: ${String(m.content).trim().slice(0, AGENT_A_MAX_MEMORY_CHARS)}`)
    .join('\n');
}

/**
 * Deterministic slug builder & collision resolver for `create_product`, `analyze_product_image`, & `create_category`.
 */
export function buildBaseSlug(input: string, fallbackPrefix = 'item'): string {
  const clean = toAsciiDigits(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || `${fallbackPrefix}-${Date.now().toString(36)}`;
}

export function resolveUniqueProductSlug(
  baseInput: string,
  existingSlugs: Iterable<string>,
  fallbackPrefix = 'product'
): string {
  const base = buildBaseSlug(baseInput, fallbackPrefix);
  const taken = new Set<string>();
  for (const s of existingSlugs) {
    const clean = String(s || '').trim().toLowerCase();
    if (clean) taken.add(clean);
  }
  if (!taken.has(base)) return base;
  for (let i = 2; i <= 99; i += 1) {
    const candidate = `${base.slice(0, 42)}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base.slice(0, 38)}-${Date.now().toString(36)}`;
}

export function isUniqueSlugViolation(errOrRes: unknown): boolean {
  if (!errOrRes) return false;
  const text =
    typeof errOrRes === 'string'
      ? errOrRes
      : errOrRes instanceof Error
        ? errOrRes.message
        : JSON.stringify(errOrRes);
  const lower = text.toLowerCase();
  return (
    lower.includes('23505') ||
    lower.includes('products_slug_key') ||
    lower.includes('categories_slug_key') ||
    lower.includes('duplicate key value')
  );
}

export function formatSlugConflictMessage(slug: string, lang: 'bn' | 'en' = 'en'): string {
  const safeSlug = String(slug || '').trim() || 'item';
  return lang === 'bn'
    ? `"${safeSlug}" স্লাগ নামে ইতিমধ্যে একটি আইটেম রয়েছে। অনুগ্রহ করে ভিন্ন নাম ব্যবহার করে আবার চেষ্টা করুন।`
    : `An item with slug "${safeSlug}" already exists (23505 conflict). Please retry with a slightly different title.`;
}

/**
 * Zero-LLM deterministic fast paths for unambiguous Store Manager operations
 * (analytics summary, single-zone delivery fee updates, explicit order transitions).
 */
export function matchDeterministicAgentACommand(rawInstruction: string): AgentACommandPlan | null {
  const clean = toAsciiDigits(rawInstruction || '').trim();
  const lower = clean.toLowerCase();
  if (!lower) return null;

  // 1. Store analytics summary (including Customer Service daily chat count queries)
  if (
    /^(?:please\s+)?(?:show|give|get|run|view)?\s*(?:me\s+)?(?:the\s+)?(?:store|sales|daily|live)?\s*(?:analytics|summary|stats|report)(?:\s+please)?[.?!]?$/.test(
      lower
    ) ||
    /^(?:স্টোর\s*(?:সামারি|রিপোর্ট|হিসাব)|অ্যানালিটিক্স(?:\s*দেখাও)?)[।.?!]?$/.test(clean) ||
    /(?:customer\s*service\s*chat|chat\s*count|how\s+many\s+(?:people|customers|users)\s+(?:chatted|messaged|asked)|ক[য়য়]জন|কতজন.*(?:চ্যাট|কথা\s*বলেছে|মেসেজ))/.test(
      clean.toLowerCase()
    )
  ) {
    return {
      commandType: 'store_analytics_summary',
      message: 'Live Store & Customer Service Summary.',
    };
  }

  // 2. Single-zone delivery fee / free shipping threshold update
  const freeShipMatch =
    /^(?:please\s+)?(?:set|change|update)\s+(?:the\s+)?free\s+(?:shipping|delivery)\s+(?:threshold|limit|minimum|over)\s+(?:to|at|=)?\s*(?:bdt|tk|৳)?\s*(\d{1,6})(?:\s*(?:bdt|tk|৳))?[.?!]?$/.exec(
      lower
    );
  if (freeShipMatch) {
    const val = Math.round(Number(freeShipMatch[1]));
    if (Number.isFinite(val) && val >= 0 && val <= 100000) {
      return {
        commandType: 'update_cms_delivery',
        freeShippingThreshold: val,
        message: `Updated free shipping threshold to BDT ${val}.`,
      };
    }
  }

  const deliveryZoneMatch =
    /^(?:please\s+)?(?:set|change|update)\s+(?:the\s+)?(inside\s+dhaka|dhaka|sub[\s-]?dhaka|outside\s+dhaka)\s+(?:delivery|shipping)(?:\s+(?:fee|charge))?\s+(?:to|at|=)?\s*(?:bdt|tk|৳)?\s*(\d{1,5})(?:\s*(?:bdt|tk|৳))?[.?!]?$/.exec(
      lower
    );
  if (deliveryZoneMatch) {
    const zoneRaw = deliveryZoneMatch[1].replace(/\s+/g, ' ').trim();
    const fee = Math.round(Number(deliveryZoneMatch[2]));
    if (Number.isFinite(fee) && fee >= 0 && fee <= 50000) {
      if (zoneRaw === 'dhaka' || zoneRaw === 'inside dhaka') {
        return {
          commandType: 'update_cms_delivery',
          dhakaDeliveryFee: fee,
          message: `Updated Inside Dhaka delivery fee to BDT ${fee}.`,
        };
      }
      if (zoneRaw.startsWith('sub')) {
        return {
          commandType: 'update_cms_delivery',
          subDhakaDeliveryFee: fee,
          message: `Updated Sub-Dhaka delivery fee to BDT ${fee}.`,
        };
      }
      return {
        commandType: 'update_cms_delivery',
        outsideDhakaDeliveryFee: fee,
        message: `Updated Outside Dhaka delivery fee to BDT ${fee}.`,
      };
    }
  }

  // 3. Explicit order status transition (strictly gated by order_management + approval gate)
  const cancelOrderMatch =
    /^(?:please\s+)?cancel\s+(?:the\s+)?order\s+([a-z]{2}-\d{4}-\d{3,6})[.?!]?$/i.exec(clean);
  if (cancelOrderMatch) {
    const orderNumber = cancelOrderMatch[1].toUpperCase();
    return {
      commandType: 'update_order_status',
      orderNumber,
      status: 'cancelled',
      message: `Order ${orderNumber} will be updated to "cancelled". Please confirm.`,
    };
  }

  const updateOrderMatch =
    /^(?:please\s+)?(?:mark|set|update|change)\s+(?:the\s+)?order\s+([a-z]{2}-\d{4}-\d{3,6})(?:\s+status)?\s+(?:as|to)\s+(pending|confirmed|shipped|delivered|cancelled)[.?!]?$/i.exec(
      clean
    );
  if (updateOrderMatch) {
    const orderNumber = updateOrderMatch[1].toUpperCase();
    const status = updateOrderMatch[2].toLowerCase();
    return {
      commandType: 'update_order_status',
      orderNumber,
      status,
      message: `Order ${orderNumber} will be updated to "${status}". Please confirm.`,
    };
  }

  return null;
}

export function resolveDeterministicStoreManagerPlan(rawInstruction: string): AgentACommandPlan | null {
  return matchDeterministicAgentACommand(rawInstruction);
}

/**
 * Normalizes Bengali digits and resolves fuzzy product target from:
 * 1) exact ID  2) misplaced title matching  3) substring  4) token overlap  5) pronoun fallback to lastAffectedProductId
 */
export function resolveFuzzyProductTarget(params: {
  rawTarget?: string;
  instruction: string;
  productRows: Array<Record<string, unknown>>;
  lastAffectedProductId?: string;
}): Record<string, unknown> | undefined {
  const { rawTarget, instruction, productRows, lastAffectedProductId } = params;
  const targetClean = toAsciiDigits(String(rawTarget || '')).trim().toLowerCase();
  const instClean = toAsciiDigits(String(instruction || '')).trim().toLowerCase();

  if (targetClean) {
    const byId = productRows.find((r) => String(r.id || '').trim().toLowerCase() === targetClean);
    if (byId) return byId;

    const byExactTitle = productRows.find((r) => {
      const en = String(r.title_en || '').trim().toLowerCase();
      const bn = String(r.title_bn || '').trim().toLowerCase();
      const slug = String(r.slug || '').trim().toLowerCase();
      return en === targetClean || bn === targetClean || (slug && slug === targetClean);
    });
    if (byExactTitle) return byExactTitle;

    if (targetClean.length >= 3) {
      const bySub = productRows.find((r) => {
        const en = String(r.title_en || '').toLowerCase();
        const bn = String(r.title_bn || '').toLowerCase();
        return en.includes(targetClean) || bn.includes(targetClean);
      });
      if (bySub) return bySub;
    }

    const tokens: string[] = targetClean.split(/[\s,.\-_]+/).filter((t: string) => t.length >= 3);
    if (tokens.length > 0) {
      let best: { row: Record<string, unknown>; score: number } | null = null;
      for (const r of productRows) {
        const hay = `${String(r.id || '')} ${String(r.title_en || '')} ${String(r.title_bn || '')}`.toLowerCase();
        const score = tokens.reduce((acc: number, tok: string) => acc + (hay.includes(tok) ? 1 : 0), 0);
        if (score > 0 && (!best || score > best.score)) {
          best = { row: r, score };
        }
      }
      if (best && best.score >= 1) return best.row;
    }
  }

  const hasPronounRef = /\b(it|this|that|same|the product|এটা|এইটা|ওইটা|একই)\b/i.test(instClean);
  if ((!targetClean || hasPronounRef) && lastAffectedProductId) {
    const prevRow = productRows.find((r) => String(r.id) === lastAffectedProductId);
    if (prevRow) return prevRow;
  }

  return undefined;
}

function hasUsableStoreManagerProvider(
  storedConfig: Awaited<ReturnType<typeof loadStoredDualAiConfigs>>['storeManager'],
  env: WorkerEnv
): boolean {
  if ((env.GEMINI_API_KEY || '').trim()) return true;
  const slots = normalizeAiConfigSlots(storedConfig, env, 'store_manager');
  return slots.some(
    (s) =>
      s.enabled &&
      s.provider !== 'workers_ai' &&
      (s.provider === 'custom_http'
        ? Boolean(s.baseUrl)
        : Boolean(s.apiKey || (s.provider === 'gemini' && (env.GEMINI_API_KEY || '').trim())))
  );
}

/**
 * Checks whether the current operation is allowed under Read-Only mode and the 8 explicit permission scopes.
 * Always enforces `read_only === true` strictly server-side (HTTP 403) across mutations even if write flags exist!
 */
export function resolvePermissionDenial(params: {
  action: 'generate_seo' | 'analyze_product_image' | 'cms_command';
  commandType?: string;
  permissions?: Record<string, boolean>;
}): { denied: boolean; reason?: string } {
  const perms = params.permissions || {};

  // Read-only operations allowed even when read_only === true (prepare_product_draft never writes to DB)
  if (
    params.action === 'cms_command' &&
    (params.commandType === 'answer_only' ||
      params.commandType === 'store_analytics_summary' ||
      params.commandType === 'prepare_product_draft')
  ) {
    return { denied: false };
  }

  if (perms.read_only === true) {
    return {
      denied: true,
      reason: 'Store Manager is in Read-Only mode. Disable Read-Only in Permissions & Settings to perform mutations or generate/edit store records.',
    };
  }

  if (perms.full_approved_website_management === true) {
    return { denied: false };
  }

  if (params.action === 'generate_seo') {
    if (perms.content_editing === false) {
      return { denied: true, reason: 'SEO & Copy Generation permission is disabled.' };
    }
    return { denied: false };
  }

  if (params.action === 'analyze_product_image') {
    if (perms.product_image_management === false || perms.product_management === false) {
      return { denied: true, reason: 'Product Image Drafting / Product Management permission is disabled.' };
    }
    return { denied: false };
  }

  const cmd = params.commandType || '';
  if (cmd === 'update_order_status' && perms.order_management === false) {
    return { denied: true, reason: 'Order Management permission is currently disabled in Store Manager governance settings.' };
  }
  if (cmd === 'update_stock' && perms.inventory_management === false) {
    return { denied: true, reason: 'Live Stock Updates (Inventory Management) permission is disabled.' };
  }
  if (cmd === 'update_seo' && perms.content_editing === false) {
    return { denied: true, reason: 'SEO & Copy Generation permission is disabled.' };
  }
  if (
    (cmd === 'create_product' ||
      cmd === 'update_price' ||
      cmd === 'toggle_featured' ||
      cmd === 'delete_product' ||
      cmd === 'create_category') &&
    perms.product_management === false
  ) {
    return { denied: true, reason: 'Product Catalog CRUD permission is disabled.' };
  }
  if ((cmd === 'update_cms_delivery' || cmd === 'update_cms_announcement') && perms.cms_management === false) {
    return { denied: true, reason: 'CMS & Merchandising permission is disabled.' };
  }

  return { denied: false };
}

function buildPendingAction(params: {
  commandType: string;
  plan: AgentACommandPlan;
  targetProductId?: string;
  computedSlug?: string;
}): PendingAgentAction {
  const { commandType, plan, targetProductId, computedSlug } = params;
  if (commandType === 'create_category') {
    return {
      actionType: commandType,
      targetEntity: 'category',
      targetId: null,
      computedSlug: computedSlug || null,
      fields: {
        nameEn: plan.nameEn || '',
        nameBn: plan.nameBn || plan.nameEn || '',
        ...(plan.parentId ? { parentId: plan.parentId } : {}),
      },
    };
  }
  if (commandType === 'update_order_status') {
    return {
      actionType: commandType,
      targetEntity: 'order',
      targetId: plan.orderNumber || null,
      computedSlug: null,
      fields: {
        orderNumber: plan.orderNumber || '',
        status: plan.status || '',
      },
    };
  }
  if (commandType === 'update_cms_delivery' || commandType === 'update_cms_announcement') {
    const fields: Record<string, unknown> = {};
    if (typeof plan.dhakaDeliveryFee === 'number') fields.dhakaDeliveryFee = plan.dhakaDeliveryFee;
    if (typeof plan.subDhakaDeliveryFee === 'number') fields.subDhakaDeliveryFee = plan.subDhakaDeliveryFee;
    if (typeof plan.outsideDhakaDeliveryFee === 'number') fields.outsideDhakaDeliveryFee = plan.outsideDhakaDeliveryFee;
    if (typeof plan.freeShippingThreshold === 'number') fields.freeShippingThreshold = plan.freeShippingThreshold;
    if (typeof plan.announcementBn === 'string') fields.announcementBn = plan.announcementBn;
    if (typeof plan.announcementEn === 'string') fields.announcementEn = plan.announcementEn;
    return {
      actionType: commandType,
      targetEntity: 'cms',
      targetId: 'site_settings:public',
      computedSlug: null,
      fields,
    };
  }
  const fields: Record<string, unknown> = {};
  if (typeof plan.titleEn === 'string') fields.titleEn = plan.titleEn;
  if (typeof plan.titleBn === 'string') fields.titleBn = plan.titleBn;
  if (typeof plan.priceBDT === 'number') fields.priceBDT = Math.round(plan.priceBDT);
  if (typeof plan.stock === 'number') fields.stock = Math.floor(plan.stock);
  if (typeof plan.featured === 'boolean') fields.featured = plan.featured;
  if (typeof plan.seoTitle === 'string') fields.seoTitle = plan.seoTitle;
  if (typeof plan.seoDescription === 'string') fields.seoDescription = plan.seoDescription;
  if (Array.isArray(plan.tags)) fields.tags = plan.tags;
  if (typeof plan.categoryId === 'string') fields.categoryId = plan.categoryId;
  return {
    actionType: commandType,
    targetEntity: 'product',
    targetId: targetProductId || null,
    computedSlug: computedSlug || null,
    fields,
  };
}

/**
 * Reconstructs a validated command plan directly from a prior gate's `pending_action`
 * so "Confirm & Apply" executes deterministically with zero duplicate LLM calls.
 */
export function planFromPendingAction(
  pending: PendingAgentAction | null | undefined
): AgentACommandPlan | null {
  if (!pending || typeof pending !== 'object') return null;
  const commandType = String(pending.actionType || '').trim();
  if (!ALLOWED_AGENT_COMMANDS.has(commandType)) return null;
  const fields = pending.fields && typeof pending.fields === 'object' ? pending.fields : {};
  const plan: AgentACommandPlan = { commandType };
  if (pending.targetEntity === 'product' && typeof pending.targetId === 'string' && pending.targetId.trim()) {
    plan.targetProductId = pending.targetId.trim();
  }
  if (pending.targetEntity === 'order') {
    if (typeof fields.orderNumber === 'string' && fields.orderNumber.trim()) {
      plan.orderNumber = fields.orderNumber.trim();
    } else if (typeof pending.targetId === 'string' && pending.targetId.trim()) {
      plan.orderNumber = pending.targetId.trim();
    }
    if (typeof fields.status === 'string') plan.status = fields.status;
  }
  if (typeof fields.titleEn === 'string') plan.titleEn = fields.titleEn;
  if (typeof fields.titleBn === 'string') plan.titleBn = fields.titleBn;
  if (typeof fields.priceBDT === 'number' && Number.isFinite(fields.priceBDT)) plan.priceBDT = fields.priceBDT;
  if (typeof fields.stock === 'number' && Number.isFinite(fields.stock)) plan.stock = fields.stock;
  if (typeof fields.featured === 'boolean') plan.featured = fields.featured;
  if (typeof fields.seoTitle === 'string') plan.seoTitle = fields.seoTitle;
  if (typeof fields.seoDescription === 'string') plan.seoDescription = fields.seoDescription;
  if (Array.isArray(fields.tags)) plan.tags = fields.tags.map(String);
  if (typeof fields.categoryId === 'string') plan.categoryId = fields.categoryId;
  if (typeof fields.nameEn === 'string') plan.nameEn = fields.nameEn;
  if (typeof fields.nameBn === 'string') plan.nameBn = fields.nameBn;
  if (typeof fields.parentId === 'string') plan.parentId = fields.parentId;
  if (typeof fields.dhakaDeliveryFee === 'number' && Number.isFinite(fields.dhakaDeliveryFee)) {
    plan.dhakaDeliveryFee = fields.dhakaDeliveryFee;
  }
  if (typeof fields.subDhakaDeliveryFee === 'number' && Number.isFinite(fields.subDhakaDeliveryFee)) {
    plan.subDhakaDeliveryFee = fields.subDhakaDeliveryFee;
  }
  if (typeof fields.outsideDhakaDeliveryFee === 'number' && Number.isFinite(fields.outsideDhakaDeliveryFee)) {
    plan.outsideDhakaDeliveryFee = fields.outsideDhakaDeliveryFee;
  }
  if (typeof fields.freeShippingThreshold === 'number' && Number.isFinite(fields.freeShippingThreshold)) {
    plan.freeShippingThreshold = fields.freeShippingThreshold;
  }
  if (typeof fields.announcementBn === 'string') plan.announcementBn = fields.announcementBn;
  if (typeof fields.announcementEn === 'string') plan.announcementEn = fields.announcementEn;
  return plan;
}

/**
 * Deterministic 23505 duplicate-slug safe product creator with single retry, HTTP 409 conflict formatting,
 * and automatic orphan `products` / `product_stock` cleanup if `product_stock` init fails.
 */
export async function insertProductWithSlugSafety(params: {
  idPrefix?: string;
  baseSlugInput: string;
  existingSlugs: Iterable<string>;
  buildRow: (ids: { id: string; slug: string }) => Record<string, unknown>;
  stockInit?: (productId: string) => Promise<{ ok: boolean; error?: string }>;
  env: WorkerEnv;
  lang?: 'bn' | 'en';
}): Promise<{ ok: boolean; id?: string; slug?: string; status: number; error?: string }> {
  const { idPrefix = 'prod', baseSlugInput, existingSlugs, buildRow, stockInit, env, lang = 'en' } = params;
  const taken = Array.from(existingSlugs);
  let slug = resolveUniqueProductSlug(baseSlugInput, taken, idPrefix);
  let id = `${idPrefix}-${slug.slice(0, 36)}-${Date.now().toString(36)}`;

  let up = await supabaseRestUpsert({
    table: 'products',
    row: buildRow({ id, slug }),
    env,
  });

  if (!up.ok && isUniqueSlugViolation(up)) {
    const retrySlug = resolveUniqueProductSlug(`${slug}-${Math.random().toString(36).slice(2, 6)}`, [...taken, slug], idPrefix);
    const retryId = `${idPrefix}-${retrySlug.slice(0, 36)}-${Date.now().toString(36)}`;
    up = await supabaseRestUpsert({
      table: 'products',
      row: buildRow({ id: retryId, slug: retrySlug }),
      env,
    });
    slug = retrySlug;
    id = retryId;
    if (!up.ok && isUniqueSlugViolation(up)) {
      return {
        ok: false,
        status: 409,
        slug,
        error: formatSlugConflictMessage(slug, lang),
      };
    }
  }

  if (!up.ok) {
    return { ok: false, status: 500, slug, error: up.error || 'Failed to save product.' };
  }

  if (stockInit) {
    let stockOk = false;
    let stockErr = 'Stock initialization failed.';
    try {
      const stockRes = await stockInit(id);
      stockOk = Boolean(stockRes?.ok);
      if (!stockOk && stockRes?.error) stockErr = stockRes.error;
    } catch (err) {
      stockErr = err instanceof Error ? err.message : 'Stock initialization failed.';
      stockOk = false;
    }
    if (!stockOk) {
      // Orphan cleanup if product_stock initialization failed after product insert
      await Promise.all([
        supabaseRestDelete({ table: 'product_stock', filterQuery: `product_id=eq.${encodeURIComponent(id)}`, env }).catch(() => undefined),
        supabaseRestDelete({ table: 'products', filterQuery: `id=eq.${encodeURIComponent(id)}`, env }).catch(() => undefined),
      ]);
      return {
        ok: false,
        status: 500,
        slug,
        error: `Product creation rolled back after stock initialization failure: ${stockErr}`,
      };
    }
  }

  return { ok: true, id, slug, status: 200 };
}

export async function insertCategoryWithSlugSafety(params: {
  baseSlugInput: string;
  existingSlugs: Iterable<string>;
  buildRow: (ids: { id: string; slug: string }) => Record<string, unknown>;
  env: WorkerEnv;
  lang?: 'bn' | 'en';
}): Promise<{ ok: boolean; id?: string; slug?: string; status: number; error?: string }> {
  const { baseSlugInput, existingSlugs, buildRow, env, lang = 'en' } = params;
  const taken = Array.from(existingSlugs);
  let slug = resolveUniqueProductSlug(baseSlugInput, taken, 'cat');
  let id = `cat-${slug.slice(0, 36)}-${Date.now().toString(36)}`;

  let up = await supabaseRestUpsert({
    table: 'categories',
    row: buildRow({ id, slug }),
    env,
  });

  if (!up.ok && isUniqueSlugViolation(up)) {
    const retrySlug = resolveUniqueProductSlug(`${slug}-${Math.random().toString(36).slice(2, 6)}`, [...taken, slug], 'cat');
    const retryId = `cat-${retrySlug.slice(0, 36)}-${Date.now().toString(36)}`;
    up = await supabaseRestUpsert({
      table: 'categories',
      row: buildRow({ id: retryId, slug: retrySlug }),
      env,
    });
    slug = retrySlug;
    id = retryId;
    if (!up.ok && isUniqueSlugViolation(up)) {
      return {
        ok: false,
        status: 409,
        slug,
        error: formatSlugConflictMessage(slug, lang),
      };
    }
  }

  if (!up.ok) {
    return { ok: false, status: 500, slug, error: up.error || 'Failed to create category.' };
  }
  return { ok: true, id, slug, status: 200 };
}

function hasMeaningfulJsonPayload(
  obj: Record<string, unknown> | null,
  requiredAnyKeys?: string[]
): boolean {
  if (!obj || Object.keys(obj).length === 0) return false;
  if (!requiredAnyKeys || requiredAnyKeys.length === 0) return true;
  return requiredAnyKeys.some((k) => {
    const val = obj[k];
    if (typeof val === 'string') return val.trim().length > 0;
    return val !== undefined && val !== null;
  });
}

async function executeWithCompactJsonRetry(params: {
  prompt: string;
  systemInstruction?: string;
  config: Awaited<ReturnType<typeof loadStoredDualAiConfigs>>['storeManager'];
  env: WorkerEnv;
  geminiTimeoutMs: number;
  externalTimeoutMs: number;
  maxOutputTokens: number;
  imageInline?: { mimeType: string; data: string };
  hasImage?: boolean;
  requiredAnyKeys?: string[];
}) {
  const firstRes = await executeWithAiFailover({
    prompt: params.prompt,
    systemInstruction: params.systemInstruction,
    config: params.config,
    env: params.env,
    target: 'store_manager',
    budgetMs: AI_BUDGET_MS_STORE_MANAGER,
    geminiTimeoutMs: params.geminiTimeoutMs,
    externalTimeoutMs: params.externalTimeoutMs,
    maxOutputTokens: params.maxOutputTokens,
    imageInline: params.imageInline,
    hasImage: params.hasImage,
    responseFormatJson: true,
    requireJsonObject: false,
  });

  if (firstRes.ok && firstRes.text) {
    const parsedFirst = parseAgentJsonPayload(firstRes.text);
    if (hasMeaningfulJsonPayload(parsedFirst, params.requiredAnyKeys)) {
      return { res: firstRes, parsed: parsedFirst, repaired: firstRes.text !== repairTruncatedJson(firstRes.text) };
    }
  }

  // Never waste another timeout/quota cycle retrying compact JSON when upstream failed or returned empty text
  if (!firstRes.ok || !firstRes.text?.trim()) {
    return {
      res: firstRes,
      parsed: null,
      retriedCompact: false,
    };
  }

  // 1-shot compact JSON retry when response text was truncated or unrecoverable
  const compactPrompt = `${params.prompt}\n\n${COMPACT_JSON_RETRY_INSTRUCTION}`;
  const retryRes = await executeWithAiFailover({
    prompt: compactPrompt,
    systemInstruction: params.systemInstruction,
    config: params.config,
    env: params.env,
    target: 'store_manager',
    budgetMs: AI_BUDGET_MS_STORE_MANAGER,
    geminiTimeoutMs: Math.min(params.geminiTimeoutMs, 12000),
    externalTimeoutMs: Math.min(params.externalTimeoutMs, 14000),
    maxOutputTokens: params.maxOutputTokens,
    imageInline: params.imageInline,
    hasImage: params.hasImage,
    responseFormatJson: true,
    requireJsonObject: true,
  });

  const parsedRetry = retryRes.ok && retryRes.text ? parseAgentJsonPayload(retryRes.text) : null;
  const validRetry = hasMeaningfulJsonPayload(parsedRetry, params.requiredAnyKeys) ? parsedRetry : null;
  return {
    res: retryRes.ok ? retryRes : firstRes,
    parsed: validRetry,
    retriedCompact: true,
  };
}

export async function handleAgentA(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response> {
  const reqHost = resolveRequestMockHostname(request, env);
  const authUser = await verifySupabaseToken(request.headers.get('Authorization'), env, reqHost);
  if (!authUser) {
    return Response.json({ error: 'Authentication required for Agent A.' }, { status: 401 });
  }
  const adminRole = await verifyAdminRole(authUser, env, reqHost);
  if (adminRole !== 'super_admin') {
    return Response.json(
      { error: 'Super Admin role required for Agent A.' },
      { status: 403 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: 'generate_seo' | 'cms_command' | 'test_connection' | 'analyze_product_image' | 'cs_daily_stats';
    topic?: string;
    categoryName?: string;
    instruction?: string;
    confirmHighRisk?: boolean;
    requireApprovalForHighRisk?: boolean;
    pendingAction?: PendingAgentAction | null;
    idempotencyKey?: string;
    messages?: AgentChatMessage[];
    lastAffectedProductId?: string;
    imageUrl?: string;
    imageBase64?: string;
    priceHint?: number;
    categoryHint?: string;
    saveDraft?: boolean;
    lang?: 'bn' | 'en';
    permissions?: Record<string, boolean>;
    mockContext?: Parameters<typeof buildMockAgentAResponse>[0]['mockContext'];
  };

  const lang: 'bn' | 'en' = body.lang === 'bn' ? 'bn' : 'en';
  const action: 'generate_seo' | 'cms_command' | 'test_connection' | 'analyze_product_image' | 'cs_daily_stats' =
    body.action === 'test_connection' ||
    body.action === 'generate_seo' ||
    body.action === 'analyze_product_image' ||
    body.action === 'cs_daily_stats'
      ? body.action
      : 'cms_command';
  const isCmsCommand = action === 'cms_command';

  // Load DB-persisted agentConfig governance settings (merged cleanly so server-side read_only always holds)
  let dbPermissions: Record<string, boolean> = {};
  let dbRequireApproval: boolean | undefined;
  let dbAgentBDailyLimit: number | undefined;
  try {
    const intRow = await supabaseRestGetOne('site_settings', 'key=eq.admin_integrations', env);
    const val = (intRow?.value as Record<string, unknown> | undefined) || undefined;
    const savedAgentA = (val?.agentConfig as { agentA?: { permissions?: Record<string, boolean>; requireApprovalForHighRisk?: boolean } } | undefined)?.agentA;
    const savedAgentB = (val?.agentConfig as { agentB?: { dailyChatLimit?: number } } | undefined)?.agentB;
    if (savedAgentA?.permissions && typeof savedAgentA.permissions === 'object') {
      dbPermissions = savedAgentA.permissions;
    }
    if (typeof savedAgentA?.requireApprovalForHighRisk === 'boolean') {
      dbRequireApproval = savedAgentA.requireApprovalForHighRisk;
    }
    if (typeof savedAgentB?.dailyChatLimit === 'number') {
      dbAgentBDailyLimit = savedAgentB.dailyChatLimit;
    }
  } catch {
    // DB permissions optional in isolated/mock runtime
  }

  if (action === 'cs_daily_stats') {
    if (!hasSupabaseServiceRole(env) && isMockFallbackAllowed(env, reqHost)) {
      return Response.json(
        buildMockAgentAResponse({ action: 'cs_daily_stats' }, { env, requestHost: reqHost }),
        { status: 200 }
      );
    }
    const csDailyStats = await fetchCustomerServiceDailyStats(env, dbAgentBDailyLimit);
    return Response.json({ ok: true, csDailyStats }, { status: 200 });
  }

  const effectivePermissions: Record<string, boolean> = {
    ...dbPermissions,
    ...(body.permissions && typeof body.permissions === 'object' ? body.permissions : {}),
  };
  if (body.permissions?.read_only === undefined && dbPermissions.read_only === true) {
    effectivePermissions.read_only = true;
  }

  const requireApprovalForHighRisk =
    typeof body.requireApprovalForHighRisk === 'boolean'
      ? body.requireApprovalForHighRisk
      : dbRequireApproval !== undefined
        ? dbRequireApproval
        : true;

  // Enforce server-side Read-Only & Scope Permissions on generate_seo & analyze_product_image BEFORE LLM or mock
  if (action === 'generate_seo' || action === 'analyze_product_image') {
    const check = resolvePermissionDenial({ action, permissions: effectivePermissions });
    if (check.denied) {
      return Response.json(
        { ok: false, executed: false, error: check.reason, message: check.reason },
        { status: 403 }
      );
    }
  }

  const rawIdempotencyKey =
    typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim().slice(0, 120) : '';
  const idempotencyCacheKey =
    isCmsCommand && rawIdempotencyKey
      ? `${authUser.uid}:${rawIdempotencyKey}:${body.confirmHighRisk ? 'confirm' : 'plan'}`
      : '';
  if (idempotencyCacheKey) {
    const cached = getCachedAgentAResult(idempotencyCacheKey);
    if (cached) {
      return Response.json({ ...cached, deduplicated: true }, { status: 200 });
    }
  }

  const trimmedInstruction = isCmsCommand
    ? toAsciiDigits((body.instruction || '').trim()).slice(0, 800)
    : '';
  const confirmedPendingPlan =
    isCmsCommand && body.confirmHighRisk === true
      ? planFromPendingAction(body.pendingAction)
      : null;
  const fastPathPlan =
    isCmsCommand && !confirmedPendingPlan
      ? resolveDeterministicStoreManagerPlan(trimmedInstruction)
      : null;
  const directPlan = confirmedPendingPlan || fastPathPlan;

  // Block confirmed/fast-path mutations BEFORE DB work if Read-Only or scope disabled
  if (directPlan?.commandType) {
    const fastPermCheck = resolvePermissionDenial({
      action: 'cms_command',
      commandType: directPlan.commandType,
      permissions: effectivePermissions,
    });
    if (fastPermCheck.denied) {
      return Response.json(
        {
          ok: false,
          executed: false,
          commandType: directPlan.commandType,
          error: fastPermCheck.reason,
          message: fastPermCheck.reason,
        },
        { status: 403 }
      );
    }
  }

  const useMockCatalogFallback = !hasSupabaseServiceRole(env) && isMockFallbackAllowed(env, reqHost);
  const respondWithPreviewMockFallback = () => {
    const mockPayload = buildMockAgentAResponse(
      { ...body, permissions: effectivePermissions, requireApprovalForHighRisk },
      { env, requestHost: reqHost }
    ) as Record<string, unknown>;
    if (mockPayload.httpStatus === 403) {
      return Response.json(
        {
          ok: false,
          executed: false,
          commandType: mockPayload.commandType,
          error: mockPayload.error,
          message: mockPayload.error,
        },
        { status: 403 }
      );
    }
    if (idempotencyCacheKey && (mockPayload.executed || mockPayload.commandType === 'store_analytics_summary')) {
      storeCachedAgentAResult(idempotencyCacheKey, mockPayload);
    }
    return Response.json(mockPayload, { status: 200 });
  };

  const { storeManager: storedConfig } = await loadStoredDualAiConfigs(env);
  if (!directPlan && !hasUsableStoreManagerProvider(storedConfig, env)) {
    if (isMockFallbackAllowed(env, reqHost)) {
      return respondWithPreviewMockFallback();
    }
    return Response.json(
      { error: 'No Store Manager AI provider (Gemini/OpenAI-Compatible/Custom HTTPS) or GEMINI_API_KEY is configured.' },
      { status: 503 }
    );
  }

  if (action === 'test_connection') {
    const res = await executeWithAiFailover({
      prompt: 'Respond with one concise sentence confirming DP Fashion Admin Agent A connectivity.',
      config: storedConfig,
      env,
      target: 'store_manager',
      budgetMs: AI_BUDGET_MS_STORE_MANAGER,
      geminiTimeoutMs: 9000,
      externalTimeoutMs: 12000,
      maxOutputTokens: 120,
      isConnectivityTest: true,
    });
    if (!res.ok) {
      if (useMockCatalogFallback) {
        return respondWithPreviewMockFallback();
      }
      return Response.json(
        { ok: false, error: formatAgentAiFailureMessage(res.error, lang) },
        { status: 502 }
      );
    }
    return Response.json(
      {
        ok: true,
        provider: res.provider,
        model: res.model,
        slotLabel: res.slotLabel,
        failoverUsed: res.failoverUsed,
        latencyMs: res.latencyMs,
        text: (res.text || 'Agent A connected.').trim(),
      },
      { status: 200 }
    );
  }

  if (action === 'generate_seo') {
    const topic = (body.topic || '').trim().slice(0, 160);
    const categoryName = (body.categoryName || 'Unstitched Three-Piece').trim().slice(0, 100);
    if (!topic) {
      return Response.json({ error: 'SEO topic is required.' }, { status: 400 });
    }

    const { res, parsed: seoPack } = await executeWithCompactJsonRetry({
      prompt: `Generate bilingual Bangla and English luxury fashion e-commerce SEO metadata and product copy for DP Fashion (New Digital Point, factory-direct Pakistani-inspired unstitched three-piece retailer in Bangladesh). Topic: "${topic}". Category: "${categoryName}".
Return STRICT JSON with keys: titleBn, titleEn, subtitleBn, subtitleEn, descriptionBn, descriptionEn, seoTitle, seoDescription, tags (string array).`,
      config: storedConfig,
      env,
      geminiTimeoutMs: 12000,
      externalTimeoutMs: 16000,
      maxOutputTokens: 2048,
      requiredAnyKeys: ['seoTitle', 'titleEn', 'titleBn'],
    });

    if (!res.ok || !seoPack) {
      if (useMockCatalogFallback) {
        return respondWithPreviewMockFallback();
      }
      return Response.json(
        { error: formatAgentAiFailureMessage(res.error || 'Invalid SEO response format', lang) },
        { status: 502 }
      );
    }
    return Response.json(
      {
        ok: true,
        provider: res.provider,
        model: res.model,
        slotLabel: res.slotLabel,
        failoverUsed: res.failoverUsed,
        latencyMs: res.latencyMs,
        seoPack,
      },
      { status: 200 }
    );
  }

  if (action === 'analyze_product_image') {
    let imageInline: { mimeType: string; data: string } | undefined;
    if (body.imageBase64 && body.imageBase64.startsWith('data:image/')) {
      const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(body.imageBase64);
      if (!match || !ALLOWED_IMAGE_MIME_TYPES.has(match[1].toLowerCase())) {
        return Response.json(
          { error: 'Only PNG, JPEG, WEBP, or GIF product images are supported.' },
          { status: 400 }
        );
      }
      if (match[2].length > MAX_BASE64_IMAGE_CHARS) {
        return Response.json(
          { error: 'Product image exceeds maximum 5MB size limit.' },
          { status: 400 }
        );
      }
      imageInline = { mimeType: match[1].toLowerCase(), data: match[2] };
    }

    const rawImageUrl = (body.imageUrl || '').trim();
    if (rawImageUrl) {
      if (!/^https:\/\//i.test(rawImageUrl) || /\.svg(\?|$)/i.test(rawImageUrl)) {
        return Response.json(
          { error: 'Image URL must be a public HTTPS non-SVG image.' },
          { status: 400 }
        );
      }
    }

    const { res, parsed: analyzedProduct } = await executeWithCompactJsonRetry({
      prompt: `Analyze this Pakistani-inspired three-piece fashion product for DP Fashion Bangladesh. Category hint: ${body.categoryHint || 'Three Piece'}. Price hint BDT: ${body.priceHint || 3600}. Image URL: ${rawImageUrl || 'uploaded image'}.
Return STRICT JSON with keys: titleEn, titleBn, shortDescriptionEn, shortDescriptionBn, longDescriptionEn, longDescriptionBn, category, color, pattern, material, style, seoTags (string array), suggestedPriceBDT (number).`,
      config: storedConfig,
      env,
      imageInline,
      hasImage: Boolean(imageInline || rawImageUrl),
      geminiTimeoutMs: 15000,
      externalTimeoutMs: 18000,
      maxOutputTokens: 2048,
      requiredAnyKeys: ['titleEn', 'titleBn', 'category'],
    });

    if (!res.ok || !analyzedProduct) {
      if (useMockCatalogFallback) {
        return respondWithPreviewMockFallback();
      }
      return Response.json(
        { error: formatAgentAiFailureMessage(res.error || 'Invalid product analysis format', lang) },
        { status: 502 }
      );
    }

    let existingSlugs: string[] = [];
    let categoryRows: Array<Record<string, unknown>> = [];
    if (hasSupabaseServiceRole(env)) {
      const [prodSlugRows, catRows] = await Promise.all([
        supabaseRestSelect('products', 'select=slug&limit=500', env).catch(() => []),
        supabaseRestSelect('categories', 'select=id,slug,name_en&limit=40', env).catch(() => []),
      ]);
      existingSlugs = prodSlugRows.map((p) => String(p.slug || '')).filter(Boolean);
      categoryRows = catRows;
    } else if (isMockFallbackAllowed(env, reqHost)) {
      existingSlugs = DEFAULT_PRODUCTS.map((p) => p.slug).filter(Boolean);
      categoryRows = DEFAULT_CATEGORIES.map((c) => ({ id: c.id, slug: c.slug, name_en: c.nameEn }));
    }

    const titleEn = String(analyzedProduct.titleEn || 'Three-Piece Draft').trim();
    const computedSlug = resolveUniqueProductSlug(titleEn, existingSlugs, 'draft');
    let draftProductId: string | undefined;

    if (body.saveDraft && hasSupabaseServiceRole(env)) {
      const nowIso = new Date().toISOString();
      const catHintLower = String(body.categoryHint || analyzedProduct.category || '').toLowerCase();
      const matchedCat =
        categoryRows.find((c) => String(c.name_en || '').toLowerCase().includes(catHintLower)) ||
        categoryRows[0];
      const catId = String(matchedCat?.id || 'cat-georgette');
      const suggestedPrice = Math.max(
        100,
        Math.round(Number(body.priceHint || analyzedProduct.suggestedPriceBDT || 3600))
      );
      const saveDraftRes = await insertProductWithSlugSafety({
        idPrefix: 'prod',
        baseSlugInput: computedSlug,
        existingSlugs,
        env,
        lang,
        buildRow: ({ id, slug }) => ({
          id,
          slug,
          category_id: catId,
          title_en: titleEn.slice(0, 140),
          title_bn: String(analyzedProduct.titleBn || titleEn).trim().slice(0, 140),
          subtitle_en: String(analyzedProduct.shortDescriptionEn || '').trim().slice(0, 240),
          subtitle_bn: String(analyzedProduct.shortDescriptionBn || '').trim().slice(0, 240),
          description_en: String(analyzedProduct.longDescriptionEn || '').trim().slice(0, 2000),
          description_bn: String(analyzedProduct.longDescriptionBn || '').trim().slice(0, 2000),
          price_bdt: suggestedPrice,
          sku: `DP-DFT-${Date.now().toString(36).toUpperCase().slice(-6)}`,
          tags: Array.isArray(analyzedProduct.seoTags) ? analyzedProduct.seoTags.map(String) : [],
          sizes: ['Unstitched'],
          colors: analyzedProduct.color ? [String(analyzedProduct.color)] : [],
          images: rawImageUrl ? [rawImageUrl] : [],
          variants: [{ id: `${id}-v1`, labelBn: 'স্ট্যান্ডার্ড', labelEn: 'Standard', sku: `DP-${id.slice(-6)}`, stock: 5 }],
          featured: false,
          is_active: false,
          created_at: nowIso,
          updated_at: nowIso,
        }),
        stockInit: (prodId) =>
          supabaseRestUpsert({
            table: 'product_stock',
            row: { id: `${prodId}_${prodId}-v1`, product_id: prodId, variant_id: `${prodId}-v1`, stock: 5, updated_at: nowIso },
            onConflict: 'id',
            env,
          }),
      });
      if (!saveDraftRes.ok) {
        return Response.json(
          { ok: false, error: saveDraftRes.error || 'Failed to save analyzed draft product.' },
          { status: saveDraftRes.status || 409 }
        );
      }
      draftProductId = saveDraftRes.id;
      await purgeStorefrontCaches(ctx);
    } else if (body.saveDraft && isMockFallbackAllowed(env, reqHost)) {
      draftProductId = `prod-draft-${Date.now().toString(36)}`;
    }

    return Response.json(
      {
        ok: true,
        provider: res.provider,
        model: res.model,
        slotLabel: res.slotLabel,
        failoverUsed: res.failoverUsed,
        latencyMs: res.latencyMs,
        computedSlug,
        ...(draftProductId ? { productId: draftProductId, savedAsDraft: true } : {}),
        analyzedProduct: {
          ...analyzedProduct,
          computedSlug,
        },
      },
      { status: 200 }
    );
  }

  // CMS / Full-Store Command (Isolated 15-Message Memory + 12 Executable Commands)
  const instruction = toAsciiDigits((body.instruction || '').trim()).slice(0, 800);
  if (!instruction) {
    return Response.json({ error: 'Instruction is required.' }, { status: 400 });
  }

  if (!hasSupabaseServiceRole(env) && !useMockCatalogFallback) {
    return Response.json(
      { error: 'Agent A catalog commands require server database credentials.' },
      { status: 503 }
    );
  }

  let productRows: Array<Record<string, unknown>> = [];
  let categoryRows: Array<Record<string, unknown>> = [];
  if (useMockCatalogFallback) {
    const srcProducts =
      body.mockContext?.products && body.mockContext.products.length > 0
        ? body.mockContext.products
        : DEFAULT_PRODUCTS;
    const srcCategories =
      body.mockContext?.categories && body.mockContext.categories.length > 0
        ? body.mockContext.categories
        : DEFAULT_CATEGORIES;
    productRows = srcProducts.map((p) => {
      const pRec = p as unknown as Record<string, unknown>;
      return {
        id: p.id,
        slug: typeof pRec.slug === 'string' ? pRec.slug : buildBaseSlug(p.titleEn, 'prod'),
        title_en: p.titleEn,
        title_bn: p.titleBn,
        price_bdt: p.priceBDT,
        featured: Boolean(p.featured),
        category_id: p.categoryId,
        variants: p.variants || [],
      };
    });
    categoryRows = srcCategories.map((c) => {
      const cRec = c as unknown as Record<string, unknown>;
      return {
        id: c.id,
        slug: typeof cRec.slug === 'string' ? cRec.slug : buildBaseSlug(c.nameEn, 'cat'),
        name_en: c.nameEn,
        name_bn: c.nameBn,
        parent_id: typeof cRec.parentId === 'string' ? cRec.parentId : null,
      };
    });
  } else {
    try {
      [productRows, categoryRows] = await Promise.all([
        supabaseRestSelect(
          'products',
          'select=id,slug,title_en,title_bn,price_bdt,featured,category_id,variants&limit=80',
          env
        ),
        supabaseRestSelect('categories', 'select=id,slug,name_en,name_bn,parent_id&limit=40', env).catch(() => []),
      ]);
    } catch (err) {
      if (!isMockFallbackAllowed(env, reqHost)) {
        return Response.json(
          { error: err instanceof Error ? err.message : 'Storefront database is temporarily unavailable.' },
          { status: 503 }
        );
      }
    }
  }

  let plan: AgentACommandPlan | null = confirmedPendingPlan || fastPathPlan;
  let meta: {
    provider: string;
    model: string;
    slotLabel: string;
    failoverUsed: boolean;
    latencyMs: number;
    fastPath?: boolean;
  };

  if (confirmedPendingPlan) {
    meta = {
      provider: 'approval_gate',
      model: 'confirmed-pending-action',
      slotLabel: 'Confirmed Gate',
      failoverUsed: false,
      latencyMs: 0,
      fastPath: true,
    };
  } else if (fastPathPlan) {
    meta = {
      provider: 'deterministic',
      model: 'zero-llm-fast-path',
      slotLabel: 'Fast Path',
      failoverUsed: false,
      latencyMs: 0,
      fastPath: true,
    };
  } else {
    const recentHistory = formatAgentConversationMemory(body.messages);

    const catalogList = productRows
      .map((p) => `${String(p.id)}: ${String(p.title_en)} | ${String(p.title_bn || '')} (${String(p.price_bdt)} BDT)`)
      .join('\n');
    const categoryList = categoryRows
      .map((c) => `${String(c.id)}: ${String(c.name_en)}`)
      .join(', ');

    const csStatsForPrompt = useMockCatalogFallback
      ? { used: 0, errors: 0, uniqueSessions: 0, limit: DEFAULT_CS_DAILY_CHAT_LIMIT, dateDhaka: '' }
      : await fetchCustomerServiceDailyStats(env, dbAgentBDailyLimit);

    const systemInstruction = `You are DP Fashion's Admin Operations Store Manager AI. Map the admin's instruction to ONE structured JSON operation.
Allowed commandType values (13 total):
- "answer_only"
- "prepare_product_draft" (draftProduct: { titleEn, titleBn, subtitleEn?, subtitleBn?, descriptionEn?, descriptionBn?, priceBDT, categoryId?, stock?, color?, fabric?, workType?, seoTitle?, seoDescription?, tags? }) — PREFERRED for new product creation requests so the admin reviews & saves in the Draft Review Modal (ZERO silent DB writes!)
- "create_product" (titleEn, titleBn, priceBDT, categoryId, stock?)
- "update_price" (targetProductId, priceBDT)
- "update_stock" (targetProductId, stock)
- "toggle_featured" (targetProductId, featured)
- "update_seo" (targetProductId, seoTitle, seoDescription, tags?)
- "delete_product" (targetProductId)
- "create_category" (nameEn, nameBn, parentId?)
- "update_cms_delivery" (dhakaDeliveryFee?, subDhakaDeliveryFee?, outsideDhakaDeliveryFee?, freeShippingThreshold?)
- "update_cms_announcement" (announcementBn?, announcementEn?)
- "store_analytics_summary"
- "update_order_status" (orderNumber, status: pending|confirmed|shipped|delivered|cancelled)

CRITICAL ANTI-HALLUCINATION RULE: Never claim a product, price, stock, or setting was already saved, created, added, or updated in the database when returning "answer_only" or "prepare_product_draft". Only describe it as a draft ready for review or a pending action awaiting confirmation.
Never execute destructive changes silently. Return STRICT JSON only with "commandType", "message", and any relevant parameters.`;

    const prompt = `${recentHistory ? `Recent Chat Memory:\n${recentHistory}\n\n` : ''}${
      body.lastAffectedProductId ? `Last Affected Product ID: ${body.lastAffectedProductId}\n\n` : ''
    }Live CS Today: ${csStatsForPrompt.used} / ${csStatsForPrompt.limit} chats (${csStatsForPrompt.uniqueSessions} unique sessions, ${csStatsForPrompt.errors} errors)\nCatalog:\n${catalogList}\nCategories: ${categoryList}\n\nInstruction: "${instruction}"`;

    const { res, parsed } = await executeWithCompactJsonRetry({
      prompt,
      systemInstruction,
      config: storedConfig,
      env,
      geminiTimeoutMs: 12000,
      externalTimeoutMs: 16000,
      maxOutputTokens: 2200,
      requiredAnyKeys: ['commandType'],
    });

    if (!res.ok || !parsed) {
      if (useMockCatalogFallback) {
        return respondWithPreviewMockFallback();
      }
      return Response.json(
        { error: formatAgentAiFailureMessage(res.error || 'invalid command payload', lang) },
        { status: 502 }
      );
    }

    plan = parsed as AgentACommandPlan;
    meta = {
      provider: res.provider,
      model: res.model,
      slotLabel: res.slotLabel,
      failoverUsed: res.failoverUsed,
      latencyMs: res.latencyMs,
    };
  }

  const commandType = String(plan?.commandType || '');
  if (!plan || !ALLOWED_AGENT_COMMANDS.has(commandType)) {
    return Response.json(
      { error: formatAgentAiFailureMessage('invalid command payload', lang) },
      { status: 502 }
    );
  }

  // Strict server-side Read-Only & Scope RBAC enforcement (HTTP 403) BEFORE asking for approval
  const permCheck = resolvePermissionDenial({
    action: 'cms_command',
    commandType,
    permissions: effectivePermissions,
  });
  if (permCheck.denied) {
    return Response.json(
      {
        ok: false,
        ...meta,
        executed: false,
        commandType,
        error: permCheck.reason,
        message: permCheck.reason,
      },
      { status: 403 }
    );
  }

  const productTargetedCommands = new Set([
    'update_price',
    'update_stock',
    'toggle_featured',
    'update_seo',
    'delete_product',
  ]);

  let targetRow: Record<string, unknown> | undefined;
  let targetProductId: string | undefined;

  if (productTargetedCommands.has(commandType)) {
    const rawTarget = String(plan.targetProductId || '').trim();
    if (/^prod-/i.test(rawTarget) && !productRows.some((r) => String(r.id) === rawTarget)) {
      targetRow = undefined;
    } else {
      targetRow = resolveFuzzyProductTarget({
        rawTarget,
        instruction,
        productRows,
        lastAffectedProductId: body.lastAffectedProductId,
      });
    }
    targetProductId = targetRow ? String(targetRow.id) : undefined;
    if (!targetRow || !targetProductId) {
      return Response.json(
        {
          ok: true,
          ...meta,
          executed: false,
          commandType,
          message: 'Target product ID could not be verified in the live catalog.',
        },
        { status: 200 }
      );
    }
  }

  const existingProductSlugs = productRows.map((p) => String(p.slug || '')).filter(Boolean);
  const existingCategorySlugs = categoryRows.map((c) => String(c.slug || '')).filter(Boolean);
  const plannedSlug =
    commandType === 'create_product' && plan.titleEn
      ? resolveUniqueProductSlug(plan.titleEn, existingProductSlugs, 'prod')
      : commandType === 'create_category' && plan.nameEn
        ? resolveUniqueProductSlug(plan.nameEn, existingCategorySlugs, 'cat')
        : targetRow?.slug
          ? String(targetRow.slug)
          : undefined;

  // Mandatory Two-Button Confirmation Gate across ALL 10 STORE_MANAGER_APPROVAL_COMMANDS
  if (
    requireApprovalForHighRisk &&
    STORE_MANAGER_APPROVAL_COMMANDS.has(commandType) &&
    !body.confirmHighRisk
  ) {
    const pendingAction = buildPendingAction({
      commandType,
      plan,
      targetProductId,
      computedSlug: plannedSlug,
    });
    return Response.json(
      {
        ok: true,
        ...meta,
        requiresApproval: true,
        executed: false,
        commandType,
        pending_action: pendingAction,
        lastAffectedProductId: targetProductId || body.lastAffectedProductId || null,
        message:
          plan.message ||
          `Action "${commandType}" requires explicit Confirm & Apply approval before writing to live store data.`,
      },
      { status: 200 }
    );
  }

  // Human-in-the-loop prepare_product_draft: zero silent DB writes, opens DraftReviewModal in Studio
  if (commandType === 'prepare_product_draft') {
    const rawDraft =
      plan.draftProduct && typeof plan.draftProduct === 'object' ? plan.draftProduct : {};
    const draftProduct: Record<string, unknown> = {
      titleEn: String(rawDraft.titleEn || plan.titleEn || '').trim().slice(0, 140),
      titleBn: String(rawDraft.titleBn || plan.titleBn || rawDraft.titleEn || plan.titleEn || '').trim().slice(0, 140),
      subtitleEn: String(rawDraft.subtitleEn || '').trim().slice(0, 240),
      subtitleBn: String(rawDraft.subtitleBn || '').trim().slice(0, 240),
      descriptionEn: String(rawDraft.descriptionEn || '').trim().slice(0, 2000),
      descriptionBn: String(rawDraft.descriptionBn || '').trim().slice(0, 2000),
      categoryId: String(rawDraft.categoryId || plan.categoryId || categoryRows[0]?.id || 'cat-georgette'),
      priceBDT: Math.max(0, Math.round(Number(rawDraft.priceBDT ?? plan.priceBDT ?? 0) || 0)),
      stock: Math.max(0, Math.min(10000, Math.floor(Number(rawDraft.stock ?? plan.stock ?? 5) || 5))),
      color: String(rawDraft.color || '').trim(),
      fabric: String(rawDraft.fabric || '').trim(),
      workType: String(rawDraft.workType || '').trim(),
      seoTitle: String(rawDraft.seoTitle || plan.seoTitle || '').trim().slice(0, 140),
      seoDescription: String(rawDraft.seoDescription || plan.seoDescription || '').trim().slice(0, 260),
      tags: Array.isArray(rawDraft.tags)
        ? rawDraft.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20)
        : Array.isArray(plan.tags)
          ? plan.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20)
          : [],
    };
    return Response.json(
      {
        ok: true,
        ...meta,
        executed: false,
        requiresApproval: false,
        commandType: 'prepare_product_draft',
        draftProduct,
        lastAffectedProductId: body.lastAffectedProductId || null,
        message:
          plan.message ||
          (lang === 'bn'
            ? 'ড্রাফট প্রস্তুত করা হয়েছে (এখনও সেভ হয়নি)। রিভিউ ও সেভ করতে নিচের বাটনে ক্লিক করুন।'
            : 'Draft prepared for review (not yet saved to the catalog). Click Review Draft to edit and save.'),
      },
      { status: 200 }
    );
  }

  let executed = false;
  let verifiedSaved: boolean | undefined;
  let responseMessage = String(plan.message || 'Done.');
  let nextAffectedProductId = targetProductId || body.lastAffectedProductId || null;
  let mockPlan: Record<string, unknown> | undefined;

  const nowIso = new Date().toISOString();

  if (useMockCatalogFallback) {
    if (
      commandType === 'update_price' &&
      targetProductId &&
      typeof plan.priceBDT === 'number' &&
      Number.isFinite(plan.priceBDT) &&
      plan.priceBDT >= 1 &&
      plan.priceBDT <= 500000
    ) {
      const priceBDT = Math.round(plan.priceBDT);
      executed = true;
      mockPlan = { commandType, targetProductId, priceBDT, summary: `Updated price to BDT ${priceBDT}.` };
      if (!plan.message) responseMessage = `Updated price of "${String(targetRow?.title_en || targetProductId)}" to BDT ${priceBDT}.`;
    } else if (commandType === 'toggle_featured' && targetProductId && typeof plan.featured === 'boolean') {
      executed = true;
      mockPlan = { commandType, targetProductId, featured: plan.featured, summary: `Featured=${String(plan.featured)}.` };
      if (!plan.message) responseMessage = `${plan.featured ? 'Featured' : 'Unfeatured'} "${String(targetRow?.title_en || targetProductId)}".`;
    } else if (
      commandType === 'update_seo' &&
      targetProductId &&
      (typeof plan.seoTitle === 'string' || typeof plan.seoDescription === 'string' || Array.isArray(plan.tags))
    ) {
      executed = true;
      mockPlan = {
        commandType,
        targetProductId,
        ...(typeof plan.seoTitle === 'string' ? { seoTitle: plan.seoTitle.trim().slice(0, 140) } : {}),
        ...(typeof plan.seoDescription === 'string' ? { seoDescription: plan.seoDescription.trim().slice(0, 260) } : {}),
        ...(Array.isArray(plan.tags) ? { tags: plan.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20) } : {}),
        summary: 'Updated product SEO metadata.',
      };
      if (!plan.message) responseMessage = `Updated SEO metadata for "${String(targetRow?.title_en || targetProductId)}".`;
    } else if (
      commandType === 'update_stock' &&
      targetRow &&
      targetProductId &&
      typeof plan.stock === 'number' &&
      Number.isFinite(plan.stock) &&
      plan.stock >= 0 &&
      plan.stock <= 100000
    ) {
      const rawVariants = Array.isArray(targetRow.variants) ? (targetRow.variants as Array<Record<string, unknown>>) : [];
      const firstVarId = typeof rawVariants[0]?.id === 'string' ? rawVariants[0].id : undefined;
      const nextStock = Math.max(0, Math.min(100000, Math.floor(plan.stock)));
      executed = true;
      mockPlan = {
        commandType,
        targetProductId,
        ...(firstVarId ? { targetVariantId: firstVarId } : {}),
        stock: nextStock,
        summary: `Updated stock to ${nextStock} units.`,
      };
      if (!plan.message) responseMessage = `Updated stock of "${String(targetRow.title_en || targetProductId)}" to ${nextStock}.`;
    } else if (commandType === 'delete_product' && targetProductId && (body.confirmHighRisk || !requireApprovalForHighRisk)) {
      executed = true;
      mockPlan = { commandType, targetProductId, summary: `Deleted product ${targetProductId}.` };
      if (nextAffectedProductId === targetProductId) nextAffectedProductId = null;
      if (!plan.message) responseMessage = `Deleted "${String(targetRow?.title_en || targetProductId)}" from catalog.`;
    } else if (commandType === 'create_product' && plan.titleEn && Number(plan.priceBDT) > 0) {
      const catId =
        plan.categoryId && categoryRows.some((c) => String(c.id) === plan.categoryId)
          ? plan.categoryId
          : String(categoryRows[0]?.id || 'cat-georgette');
      const stockQty = Math.max(0, Math.min(10000, Math.floor(Number(plan.stock ?? 10))));
      executed = true;
      mockPlan = {
        commandType,
        titleEn: plan.titleEn.trim().slice(0, 140),
        titleBn: (plan.titleBn || plan.titleEn).trim().slice(0, 140),
        categoryId: catId,
        priceBDT: Math.round(Number(plan.priceBDT)),
        stock: stockQty,
        summary: `Created product "${plan.titleEn}".`,
      };
      if (!plan.message) responseMessage = `Created draft product "${plan.titleEn}" (slug: ${plannedSlug || buildBaseSlug(plan.titleEn, 'prod')}).`;
    } else if (commandType === 'create_category' && plan.nameEn) {
      executed = true;
      mockPlan = {
        commandType,
        nameEn: plan.nameEn.trim().slice(0, 100),
        nameBn: (plan.nameBn || plan.nameEn).trim().slice(0, 100),
        ...(plan.parentId ? { parentId: plan.parentId } : {}),
        summary: `Created category "${plan.nameEn}".`,
      };
      if (!plan.message) responseMessage = `Created category "${plan.nameEn}" (${plannedSlug || buildBaseSlug(plan.nameEn, 'cat')}).`;
    } else if (commandType === 'update_cms_delivery' || commandType === 'update_cms_announcement') {
      executed = true;
      mockPlan = {
        commandType,
        ...(typeof plan.dhakaDeliveryFee === 'number' ? { dhakaDeliveryFee: Math.round(plan.dhakaDeliveryFee) } : {}),
        ...(typeof plan.subDhakaDeliveryFee === 'number' ? { subDhakaDeliveryFee: Math.round(plan.subDhakaDeliveryFee) } : {}),
        ...(typeof plan.outsideDhakaDeliveryFee === 'number' ? { outsideDhakaDeliveryFee: Math.round(plan.outsideDhakaDeliveryFee) } : {}),
        ...(typeof plan.freeShippingThreshold === 'number' ? { freeShippingThreshold: Math.round(plan.freeShippingThreshold) } : {}),
        ...(typeof plan.announcementBn === 'string' ? { announcementBn: plan.announcementBn.trim().slice(0, 240) } : {}),
        ...(typeof plan.announcementEn === 'string' ? { announcementEn: plan.announcementEn.trim().slice(0, 240) } : {}),
        summary: responseMessage,
      };
    } else if (commandType === 'store_analytics_summary') {
      responseMessage = `Preview Store Summary: ${productRows.length} products, ${categoryRows.length} categories ready in catalog.`;
    } else if (
      commandType === 'update_order_status' &&
      (body.confirmHighRisk || !requireApprovalForHighRisk) &&
      plan.orderNumber &&
      plan.status &&
      ALLOWED_ORDER_STATUSES.has(plan.status)
    ) {
      const ordNum = String(plan.orderNumber).trim().toUpperCase();
      executed = true;
      mockPlan = {
        commandType,
        orderNumber: ordNum,
        status: plan.status,
        summary: `Order ${ordNum} status updated to "${plan.status}".`,
      };
      responseMessage = `Order ${ordNum} status updated to "${plan.status}".`;
    }
  } else if (
    commandType === 'update_price' &&
    targetProductId &&
    typeof plan.priceBDT === 'number' &&
    Number.isFinite(plan.priceBDT) &&
    plan.priceBDT >= 1 &&
    plan.priceBDT <= 500000
  ) {
    const up = await supabaseRestUpdate({
      table: 'products',
      filterQuery: `id=eq.${encodeURIComponent(targetProductId)}`,
      patch: { price_bdt: Math.round(plan.priceBDT), updated_at: nowIso },
      env,
    });
    executed = up.ok;
  } else if (
    commandType === 'toggle_featured' &&
    targetProductId &&
    typeof plan.featured === 'boolean'
  ) {
    const up = await supabaseRestUpdate({
      table: 'products',
      filterQuery: `id=eq.${encodeURIComponent(targetProductId)}`,
      patch: { featured: plan.featured, updated_at: nowIso },
      env,
    });
    executed = up.ok;
  } else if (
    commandType === 'update_seo' &&
    targetProductId &&
    (typeof plan.seoTitle === 'string' || typeof plan.seoDescription === 'string' || Array.isArray(plan.tags))
  ) {
    const patch: Record<string, unknown> = { updated_at: nowIso };
    if (typeof plan.seoTitle === 'string' && plan.seoTitle.trim()) patch.seo_title = plan.seoTitle.trim().slice(0, 140);
    if (typeof plan.seoDescription === 'string' && plan.seoDescription.trim())
      patch.seo_description = plan.seoDescription.trim().slice(0, 260);
    if (Array.isArray(plan.tags)) {
      patch.tags = Array.from(new Set(plan.tags.map((t) => String(t).trim()).filter(Boolean))).slice(0, 20);
    }
    const up = await supabaseRestUpdate({
      table: 'products',
      filterQuery: `id=eq.${encodeURIComponent(targetProductId)}`,
      patch,
      env,
    });
    executed = up.ok;
  } else if (
    commandType === 'update_stock' &&
    targetRow &&
    targetProductId &&
    typeof plan.stock === 'number' &&
    Number.isFinite(plan.stock) &&
    plan.stock >= 0 &&
    plan.stock <= 100000
  ) {
    const rawVariants = Array.isArray(targetRow.variants)
      ? (targetRow.variants as Array<Record<string, unknown>>)
      : [];
    const firstVar = rawVariants[0] as { id?: string } | undefined;
    if (firstVar?.id) {
      const nextStock = Math.max(0, Math.min(100000, Math.floor(plan.stock)));
      const updatedVariants = rawVariants.map((v, idx) =>
        idx === 0 ? { ...v, stock: nextStock } : v
      );
      const [stockUp, prodUp] = await Promise.all([
        supabaseRestUpsert({
          table: 'product_stock',
          row: {
            id: `${targetProductId}_${firstVar.id}`,
            product_id: targetProductId,
            variant_id: firstVar.id,
            stock: nextStock,
            updated_at: nowIso,
          },
          onConflict: 'id',
          env,
        }),
        supabaseRestUpdate({
          table: 'products',
          filterQuery: `id=eq.${encodeURIComponent(targetProductId)}`,
          patch: { variants: updatedVariants, updated_at: nowIso },
          env,
        }),
      ]);
      executed = stockUp.ok && prodUp.ok;
    }
  } else if (commandType === 'delete_product' && targetProductId && (body.confirmHighRisk || !requireApprovalForHighRisk)) {
    await supabaseRestDelete({
      table: 'product_stock',
      filterQuery: `product_id=eq.${encodeURIComponent(targetProductId)}`,
      env,
    }).catch(() => undefined);
    const del = await supabaseRestDelete({
      table: 'products',
      filterQuery: `id=eq.${encodeURIComponent(targetProductId)}`,
      env,
    });
    executed = del.ok;
    if (executed && nextAffectedProductId === targetProductId) nextAffectedProductId = null;
  } else if (commandType === 'create_product' && plan.titleEn && Number(plan.priceBDT) > 0) {
    const catId =
      plan.categoryId && categoryRows.some((c) => String(c.id) === plan.categoryId)
        ? plan.categoryId
        : String(categoryRows[0]?.id || 'cat-georgette');
    const stockQty = Math.max(0, Math.min(10000, Math.floor(Number(plan.stock ?? 10))));
    const insertRes = await insertProductWithSlugSafety({
      idPrefix: 'prod',
      baseSlugInput: plan.titleEn,
      existingSlugs: existingProductSlugs,
      env,
      lang,
      buildRow: ({ id, slug }) => {
        const variantId = `${id}-v1`;
        const skuVal = `DP-${Date.now().toString(36).toUpperCase().slice(-6)}`;
        return {
          id,
          slug,
          category_id: catId,
          title_en: plan.titleEn!.trim().slice(0, 140),
          title_bn: (plan.titleBn || plan.titleEn!).trim().slice(0, 140),
          price_bdt: Math.round(Number(plan.priceBDT)),
          sku: skuVal,
          tags: [],
          sizes: ['Unstitched'],
          colors: [],
          images: [],
          variants: [{ id: variantId, labelBn: 'স্ট্যান্ডার্ড', labelEn: 'Standard', sku: skuVal, stock: stockQty }],
          featured: false,
          is_active: false,
          created_at: nowIso,
          updated_at: nowIso,
        };
      },
      stockInit: (newId) => {
        const variantId = `${newId}-v1`;
        return supabaseRestUpsert({
          table: 'product_stock',
          row: {
            id: `${newId}_${variantId}`,
            product_id: newId,
            variant_id: variantId,
            stock: stockQty,
            updated_at: nowIso,
          },
          onConflict: 'id',
          env,
        });
      },
    });
    if (!insertRes.ok) {
      return Response.json(
        { ok: false, ...meta, executed: false, commandType, error: insertRes.error, message: insertRes.error },
        { status: insertRes.status || 409 }
      );
    }
    executed = true;
    nextAffectedProductId = insertRes.id!;
    const verifiedRow = await supabaseRestGetOne(
      'products',
      `id=eq.${encodeURIComponent(insertRes.id!)}&select=id,slug`,
      env
    ).catch(() => null);
    verifiedSaved = Boolean(verifiedRow?.id || insertRes.ok);
    responseMessage = plan.message || `Created draft product "${plan.titleEn}" (${insertRes.id}, slug: ${insertRes.slug}).`;
  } else if (commandType === 'create_category' && plan.nameEn) {
    const catRes = await insertCategoryWithSlugSafety({
      baseSlugInput: plan.nameEn,
      existingSlugs: existingCategorySlugs,
      env,
      lang,
      buildRow: ({ id, slug }) => ({
        id,
        slug,
        parent_id: plan.parentId || null,
        level: plan.parentId ? 1 : 0,
        name_en: plan.nameEn!.trim().slice(0, 100),
        name_bn: (plan.nameBn || plan.nameEn!).trim().slice(0, 100),
        is_active: true,
        sort_order: 20,
        created_at: nowIso,
        updated_at: nowIso,
      }),
    });
    if (!catRes.ok) {
      return Response.json(
        { ok: false, ...meta, executed: false, commandType, error: catRes.error, message: catRes.error },
        { status: catRes.status || 409 }
      );
    }
    executed = true;
    responseMessage = plan.message || `Created category "${plan.nameEn}" (${catRes.slug}).`;
  } else if (commandType === 'update_cms_delivery' || commandType === 'update_cms_announcement') {
    const pubRow = await supabaseRestGetOne('site_settings', 'key=eq.public', env);
    const val = (pubRow?.value as Record<string, unknown> | undefined) || {};
    const cms = { ...((val.cms as Record<string, unknown> | undefined) || {}) };
    if (commandType === 'update_cms_delivery') {
      if (typeof plan.dhakaDeliveryFee === 'number' && plan.dhakaDeliveryFee >= 0) cms.dhakaDeliveryFee = Math.round(plan.dhakaDeliveryFee);
      if (typeof plan.subDhakaDeliveryFee === 'number' && plan.subDhakaDeliveryFee >= 0)
        cms.subDhakaDeliveryFee = Math.round(plan.subDhakaDeliveryFee);
      if (typeof plan.outsideDhakaDeliveryFee === 'number' && plan.outsideDhakaDeliveryFee >= 0)
        cms.outsideDhakaDeliveryFee = Math.round(plan.outsideDhakaDeliveryFee);
      if (typeof plan.freeShippingThreshold === 'number' && plan.freeShippingThreshold >= 0)
        cms.freeShippingThreshold = Math.round(plan.freeShippingThreshold);
    } else {
      if (typeof plan.announcementBn === 'string') cms.announcementBn = plan.announcementBn.trim().slice(0, 240);
      if (typeof plan.announcementEn === 'string') cms.announcementEn = plan.announcementEn.trim().slice(0, 240);
    }
    const up = await supabaseRestUpsert({
      table: 'site_settings',
      row: { key: 'public', value: { ...val, cms }, updated_at: nowIso },
      env,
    });
    executed = up.ok;
  } else if (commandType === 'store_analytics_summary') {
    const [orders, csDailyStats] = await Promise.all([
      supabaseRestSelect('orders', 'select=status,total_bdt&limit=500', env).catch(() => []),
      fetchCustomerServiceDailyStats(env, dbAgentBDailyLimit),
    ]);
    const activeOrders = orders.filter((o) => o.status !== 'cancelled' && o.status !== 'returned_to_sender');
    const revenue = activeOrders.reduce((s, o) => s + Number(o.total_bdt || 0), 0);
    const pendingCount = orders.filter((o) => o.status === 'pending').length;
    responseMessage = `Live Store Summary: ${productRows.length} products, ${categoryRows.length} categories, ${orders.length} orders (${pendingCount} pending), net revenue BDT ${Math.round(revenue).toLocaleString('en-US')}. Customer Service Today: ${csDailyStats.used}/${csDailyStats.limit} chats (${csDailyStats.uniqueSessions} unique sessions, ${csDailyStats.errors} errors).`;
  } else if (
    commandType === 'update_order_status' &&
    (body.confirmHighRisk || !requireApprovalForHighRisk) &&
    plan.orderNumber &&
    plan.status &&
    ALLOWED_ORDER_STATUSES.has(plan.status)
  ) {
    const ordNum = String(plan.orderNumber).trim().toUpperCase();
    const ordRow = await supabaseRestGetOne(
      'orders',
      `order_number=eq.${encodeURIComponent(ordNum)}`,
      env
    ).catch(() => null);
    if (ordRow?.id) {
      const currentSt = String(ordRow.status || 'pending') as OrderStatus;
      const targetSt = String(plan.status) as OrderStatus;
      if (!canTransitionOrderStatus(currentSt, targetSt)) {
        executed = false;
        responseMessage = `Cannot transition order ${ordNum} from "${currentSt}" to "${targetSt}".`;
      } else {
        const rpcRes = await supabaseServiceRpc(
          'update_order_status_atomic',
          {
            p_order_id: String(ordRow.id),
            p_new_status: targetSt,
            p_note: `Agent A (${authUser.email || authUser.uid})`,
          },
          env
        ).catch(() => ({ ok: false as const, status: 500, error: 'rpc_unavailable' }));
        if (rpcRes.ok) {
          executed = true;
        } else {
          const up = await supabaseRestUpdate({
            table: 'orders',
            filterQuery: `order_number=eq.${encodeURIComponent(ordNum)}`,
            patch: { status: targetSt, updated_at: nowIso },
            env,
          });
          executed = up.ok;
        }
      }
    } else {
      executed = false;
    }
    responseMessage = executed
      ? `Order ${ordNum} status updated to "${plan.status}".`
      : `Could not update order ${ordNum}.`;
  }

  if (executed && !useMockCatalogFallback) {
    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: authUser.uid,
      action: `agent_a_${commandType}`,
      productId: targetProductId,
    });
  }

  const finalPayload: Record<string, unknown> = {
    ok: true,
    ...meta,
    executed,
    ...(typeof verifiedSaved === 'boolean' ? { verifiedSaved } : {}),
    commandType,
    lastAffectedProductId: nextAffectedProductId,
    message: responseMessage,
    ...(mockPlan ? { mock: true, mockPlan } : {}),
  };
  if (idempotencyCacheKey && (executed || commandType === 'store_analytics_summary')) {
    storeCachedAgentAResult(idempotencyCacheKey, finalPayload);
  }

  return Response.json(finalPayload, { status: 200 });
}

