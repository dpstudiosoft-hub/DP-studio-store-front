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
  extractJsonObject,
  loadStoredDualAiConfigs,
  normalizeAiConfigSlots,
} from './aiProvider';
import { purgeStorefrontCaches } from './cacheHelper';
import { toAsciiDigits } from '../src/lib/phone';
// TODO: REMOVE BEFORE PRODUCTION
import { buildMockAgentAResponse } from './mockFallback';

export const ALLOWED_AGENT_COMMANDS = new Set([
  'answer_only',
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

export const HIGH_RISK_AGENT_TOOLS = new Set(['delete_product', 'update_order_status']);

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
}

/**
 * Zero-LLM deterministic fast paths for unambiguous Store Manager operations
 * (analytics summary, single-zone delivery fee updates, explicit order transitions).
 */
export function matchDeterministicAgentACommand(rawInstruction: string): AgentACommandPlan | null {
  const clean = toAsciiDigits(rawInstruction || '').trim();
  const lower = clean.toLowerCase();
  if (!lower) return null;

  // 1. Store analytics summary
  if (
    /^(?:please\s+)?(?:show|give|get|run|view)?\s*(?:me\s+)?(?:the\s+)?(?:store|sales|daily|live)?\s*(?:analytics|summary|stats|report)(?:\s+please)?[.?!]?$/.test(
      lower
    ) ||
    /^(?:স্টোর\s*(?:সামারি|রিপোর্ট|হিসাব)|অ্যানালিটিক্স(?:\s*দেখাও)?)[।.?!]?$/.test(clean)
  ) {
    return {
      commandType: 'store_analytics_summary',
      message: 'Live Store Summary.',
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

  // 3. Explicit order status transition (strictly gated by order_management + confirmHighRisk)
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

  // 1. Exact ID
  if (targetClean) {
    const byId = productRows.find((r) => String(r.id || '').trim().toLowerCase() === targetClean);
    if (byId) return byId;

    // 2. Exact title/slug match
    const byExactTitle = productRows.find((r) => {
      const en = String(r.title_en || '').trim().toLowerCase();
      const bn = String(r.title_bn || '').trim().toLowerCase();
      const slug = String(r.slug || '').trim().toLowerCase();
      return en === targetClean || bn === targetClean || (slug && slug === targetClean);
    });
    if (byExactTitle) return byExactTitle;

    // 3. Substring match on target
    if (targetClean.length >= 3) {
      const bySub = productRows.find((r) => {
        const en = String(r.title_en || '').toLowerCase();
        const bn = String(r.title_bn || '').toLowerCase();
        return en.includes(targetClean) || bn.includes(targetClean);
      });
      if (bySub) return bySub;
    }

    // 4. Token overlap match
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

  // 5. Pronoun / contextual fallback to lastAffectedProductId ONLY when user references it implicitly
  const hasPronounRef = /\b(it|this|that|same|the product|এটা|এইটা|ওইটা|একই)\b/i.test(instClean);
  if ((!targetClean || hasPronounRef) && lastAffectedProductId) {
    const prevRow = productRows.find((r) => String(r.id) === lastAffectedProductId);
    if (prevRow) return prevRow;
  }

  return undefined;
}

function slugifyId(input: string, prefix: string): string {
  const clean = toAsciiDigits(input)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean ? `${prefix}-${clean}-${Date.now().toString(36)}` : `${prefix}-${Date.now().toString(36)}`;
}

function hasUsableStoreManagerProvider(
  storedConfig: Awaited<ReturnType<typeof loadStoredDualAiConfigs>>['storeManager'],
  env: WorkerEnv
): boolean {
  // Store Manager strictly excludes workers_ai; requires Gemini, OpenAI-compatible, or Custom HTTPS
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
    action?: 'generate_seo' | 'cms_command' | 'test_connection' | 'analyze_product_image';
    topic?: string;
    categoryName?: string;
    instruction?: string;
    confirmHighRisk?: boolean;
    idempotencyKey?: string;
    messages?: AgentChatMessage[];
    lastAffectedProductId?: string;
    imageUrl?: string;
    imageBase64?: string;
    priceHint?: number;
    categoryHint?: string;
    lang?: 'bn' | 'en';
    permissions?: Record<string, boolean>;
    mockContext?: Parameters<typeof buildMockAgentAResponse>[0]['mockContext'];
  };

  const isCmsCommand =
    body.action !== 'test_connection' &&
    body.action !== 'generate_seo' &&
    body.action !== 'analyze_product_image';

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
  const fastPathPlan = isCmsCommand ? matchDeterministicAgentACommand(trimmedInstruction) : null;

  const { storeManager: storedConfig } = await loadStoredDualAiConfigs(env);
  if (!fastPathPlan && !hasUsableStoreManagerProvider(storedConfig, env)) {
    if (isMockFallbackAllowed(env, reqHost)) {
      return Response.json(
        buildMockAgentAResponse(body, { env, requestHost: reqHost }),
        { status: 200 }
      );
    }
    return Response.json(
      { error: 'No Store Manager AI provider (Gemini/OpenAI-Compatible/Custom HTTPS) or GEMINI_API_KEY is configured.' },
      { status: 503 }
    );
  }

  if (body.action === 'test_connection') {
    const res = await executeWithAiFailover({
      prompt: 'Respond with one concise sentence confirming DP Fashion Admin Agent A connectivity.',
      config: storedConfig,
      env,
      target: 'store_manager',
      budgetMs: AI_BUDGET_MS_STORE_MANAGER,
      geminiTimeoutMs: 9000,
      externalTimeoutMs: 12000,
      maxOutputTokens: 120,
    });
    if (!res.ok) {
      return Response.json({ ok: false, error: res.error || 'Agent A test failed.' }, { status: 502 });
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

  if (body.action === 'generate_seo') {
    const topic = (body.topic || '').trim().slice(0, 160);
    const categoryName = (body.categoryName || 'Unstitched Three-Piece').trim().slice(0, 100);
    if (!topic) {
      return Response.json({ error: 'SEO topic is required.' }, { status: 400 });
    }

    const res = await executeWithAiFailover({
      prompt: `Generate bilingual Bangla and English luxury fashion e-commerce SEO metadata and product copy for DP Fashion (New Digital Point, factory-direct Pakistani-inspired unstitched three-piece retailer in Bangladesh). Topic: "${topic}". Category: "${categoryName}".
Return STRICT JSON with keys: titleBn, titleEn, subtitleBn, subtitleEn, descriptionBn, descriptionEn, seoTitle, seoDescription, tags (string array).`,
      config: storedConfig,
      env,
      target: 'store_manager',
      budgetMs: AI_BUDGET_MS_STORE_MANAGER,
      geminiTimeoutMs: 12000,
      externalTimeoutMs: 16000,
      maxOutputTokens: 1100,
      responseFormatJson: true,
      requireJsonObject: true,
    });

    if (!res.ok || !res.text) {
      return Response.json(
        { error: res.error || 'Agent A returned an invalid SEO response format.' },
        { status: 502 }
      );
    }

    const seoPack = extractJsonObject(res.text);
    if (!seoPack) {
      return Response.json(
        { error: 'Agent A returned an invalid SEO response format.' },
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

  if (body.action === 'analyze_product_image') {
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

    const res = await executeWithAiFailover({
      prompt: `Analyze this Pakistani-inspired three-piece fashion product for DP Fashion Bangladesh. Category hint: ${body.categoryHint || 'Three Piece'}. Price hint BDT: ${body.priceHint || 3600}. Image URL: ${rawImageUrl || 'uploaded image'}.
Return STRICT JSON with keys: titleEn, titleBn, shortDescriptionEn, shortDescriptionBn, longDescriptionEn, longDescriptionBn, category, color, pattern, material, style, seoTags (string array), suggestedPriceBDT (number).`,
      config: storedConfig,
      env,
      target: 'store_manager',
      budgetMs: AI_BUDGET_MS_STORE_MANAGER,
      imageInline,
      hasImage: Boolean(imageInline || rawImageUrl),
      geminiTimeoutMs: 15000,
      externalTimeoutMs: 18000,
      maxOutputTokens: 1400,
      responseFormatJson: true,
      requireJsonObject: true,
    });

    if (!res.ok || !res.text) {
      return Response.json(
        { error: res.error || 'Agent A returned an invalid product analysis format.' },
        { status: 502 }
      );
    }

    const analyzedProduct = extractJsonObject(res.text);
    if (!analyzedProduct) {
      return Response.json(
        { error: 'Agent A returned an invalid product analysis format.' },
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
        analyzedProduct,
      },
      { status: 200 }
    );
  }

  // CMS / Full-Store Command (Persisted Chat Memory + 12 Executable Commands)
  const instruction = toAsciiDigits((body.instruction || '').trim()).slice(0, 800);
  if (!instruction) {
    return Response.json({ error: 'Instruction is required.' }, { status: 400 });
  }

  if (!hasSupabaseServiceRole(env) && !isMockFallbackAllowed(env, reqHost)) {
    return Response.json(
      { error: 'Agent A catalog commands require server database credentials.' },
      { status: 503 }
    );
  }

  let productRows: Array<Record<string, unknown>> = [];
  let categoryRows: Array<Record<string, unknown>> = [];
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

  let plan: AgentACommandPlan | null = fastPathPlan;
  let meta: {
    provider: string;
    model: string;
    slotLabel: string;
    failoverUsed: boolean;
    latencyMs: number;
    fastPath?: boolean;
  };

  if (fastPathPlan) {
    meta = {
      provider: 'deterministic',
      model: 'zero-llm-fast-path',
      slotLabel: 'Fast Path',
      failoverUsed: false,
      latencyMs: 0,
      fastPath: true,
    };
  } else {
    const recentHistory = Array.isArray(body.messages)
      ? body.messages
          .slice(-10)
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
          .map((m) => `${m.role === 'user' ? 'Admin' : 'Agent A'}: ${m.content.slice(0, 260)}`)
          .join('\n')
      : '';

    const catalogList = productRows
      .map((p) => `${String(p.id)}: ${String(p.title_en)} | ${String(p.title_bn || '')} (${String(p.price_bdt)} BDT)`)
      .join('\n');
    const categoryList = categoryRows
      .map((c) => `${String(c.id)}: ${String(c.name_en)}`)
      .join(', ');

    const systemInstruction = `You are DP Fashion's Admin Operations Agent A. Map the admin's instruction to ONE structured JSON operation.
Allowed commandType values (12 total):
- "answer_only"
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

Never execute destructive changes silently. Return STRICT JSON only with "commandType", "message", and any relevant parameters.`;

    const prompt = `${recentHistory ? `Recent Chat Memory:\n${recentHistory}\n\n` : ''}${
      body.lastAffectedProductId ? `Last Affected Product ID: ${body.lastAffectedProductId}\n\n` : ''
    }Catalog:\n${catalogList}\nCategories: ${categoryList}\n\nInstruction: "${instruction}"`;

    const res = await executeWithAiFailover({
      prompt,
      systemInstruction,
      config: storedConfig,
      env,
      target: 'store_manager',
      budgetMs: AI_BUDGET_MS_STORE_MANAGER,
      geminiTimeoutMs: 12000,
      externalTimeoutMs: 16000,
      maxOutputTokens: 900,
      responseFormatJson: true,
      requireJsonObject: true,
    });

    if (!res.ok || !res.text) {
      return Response.json(
        { error: res.error || 'Agent A returned an unsupported or invalid command payload.' },
        { status: 502 }
      );
    }

    plan = extractJsonObject(res.text) as AgentACommandPlan | null;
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
      { error: 'Agent A returned an unsupported or invalid command payload.' },
      { status: 502 }
    );
  }

  // Enforce order_management permission gate BEFORE asking for high-risk approval
  if (commandType === 'update_order_status' && body.permissions && body.permissions.order_management === false) {
    return Response.json(
      {
        ok: true,
        ...meta,
        executed: false,
        commandType,
        message: 'Order management permission is currently disabled in Agent A governance settings.',
      },
      { status: 200 }
    );
  }

  // High-risk approval gate (delete_product + update_order_status)
  if (HIGH_RISK_AGENT_TOOLS.has(commandType) && !body.confirmHighRisk) {
    return Response.json(
      {
        ok: true,
        ...meta,
        requiresApproval: true,
        executed: false,
        commandType,
        lastAffectedProductId: body.lastAffectedProductId || null,
        message:
          plan.message ||
          `Action "${commandType}" modifies live store data and requires explicit high-risk confirmation.`,
      },
      { status: 200 }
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
    // Strict protection: if model hallucinated an unknown prod-* ID, never silently rewrite another product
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

  let executed = false;
  let responseMessage = String(plan.message || 'Done.');
  let nextAffectedProductId = targetProductId || body.lastAffectedProductId || null;

  const nowIso = new Date().toISOString();

  if (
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
  } else if (commandType === 'delete_product' && targetProductId && body.confirmHighRisk) {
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
    const newId = slugifyId(plan.titleEn, 'prod');
    const slug = newId.replace(/^prod-/, '');
    const catId =
      (plan.categoryId && categoryRows.some((c) => String(c.id) === plan.categoryId)
        ? plan.categoryId
        : String(categoryRows[0]?.id || 'cat-three-piece'));
    const stockQty = Math.max(0, Math.min(10000, Math.floor(Number(plan.stock ?? 10))));
    const variantId = `${newId}-v1`;
    const up = await supabaseRestUpsert({
      table: 'products',
      row: {
        id: newId,
        slug,
        category_id: catId,
        title_en: plan.titleEn.trim().slice(0, 140),
        title_bn: (plan.titleBn || plan.titleEn).trim().slice(0, 140),
        price_bdt: Math.round(Number(plan.priceBDT)),
        sku: `DP-${Date.now().toString(36).toUpperCase()}`,
        tags: [],
        sizes: ['Unstitched'],
        colors: [],
        images: [],
        variants: [{ id: variantId, labelBn: 'স্ট্যান্ডার্ড', labelEn: 'Standard', sku: `DP-${Date.now().toString(36).toUpperCase()}`, stock: stockQty }],
        featured: false,
        is_active: false,
        created_at: nowIso,
        updated_at: nowIso,
      },
      env,
    });
    if (up.ok) {
      await supabaseRestUpsert({
        table: 'product_stock',
        row: { id: `${newId}_${variantId}`, product_id: newId, variant_id: variantId, stock: stockQty, updated_at: nowIso },
        onConflict: 'id',
        env,
      }).catch(() => undefined);
      executed = true;
      nextAffectedProductId = newId;
      responseMessage = plan.message || `Created draft product "${plan.titleEn}" (${newId}).`;
    }
  } else if (commandType === 'create_category' && plan.nameEn) {
    const newId = slugifyId(plan.nameEn, 'cat');
    const up = await supabaseRestUpsert({
      table: 'categories',
      row: {
        id: newId,
        slug: newId.replace(/^cat-/, ''),
        parent_id: plan.parentId || null,
        level: plan.parentId ? 1 : 0,
        name_en: plan.nameEn.trim().slice(0, 100),
        name_bn: (plan.nameBn || plan.nameEn).trim().slice(0, 100),
        is_active: true,
        sort_order: 20,
        created_at: nowIso,
        updated_at: nowIso,
      },
      env,
    });
    executed = up.ok;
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
    const orders = await supabaseRestSelect('orders', 'select=status,total_bdt&limit=500', env).catch(() => []);
    const activeOrders = orders.filter((o) => o.status !== 'cancelled');
    const revenue = activeOrders.reduce((s, o) => s + Number(o.total_bdt || 0), 0);
    const pendingCount = orders.filter((o) => o.status === 'pending').length;
    responseMessage = `Live Store Summary: ${productRows.length} products, ${categoryRows.length} categories, ${orders.length} orders (${pendingCount} pending), non-cancelled revenue BDT ${Math.round(revenue).toLocaleString('en-US')}.`;
  } else if (
    commandType === 'update_order_status' &&
    body.confirmHighRisk &&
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
      const rpcRes = await supabaseServiceRpc(
        'update_order_status_atomic',
        {
          p_order_id: String(ordRow.id),
          p_new_status: plan.status,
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
          patch: { status: plan.status, updated_at: nowIso },
          env,
        });
        executed = up.ok;
      }
    } else {
      executed = false;
    }
    responseMessage = executed
      ? `Order ${ordNum} status updated to "${plan.status}".`
      : `Could not update order ${ordNum}.`;
  }

  if (executed) {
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
    commandType,
    lastAffectedProductId: nextAffectedProductId,
    message: responseMessage,
  };
  if (idempotencyCacheKey && (executed || commandType === 'store_analytics_summary')) {
    storeCachedAgentAResult(idempotencyCacheKey, finalPayload);
  }

  return Response.json(finalPayload, { status: 200 });
}
