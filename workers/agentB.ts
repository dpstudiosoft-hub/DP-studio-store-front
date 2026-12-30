import { GoogleGenAI, Type } from '@google/genai';
import { parseOriginAllowlist } from '../src/lib/domainConfig';
import { normalizeBdPhoneDigits, phonesMatchForTracking } from '../src/lib/phone';
import {
  isMockAuthUser,
  isMockFallbackAllowed,
  logWorkerEvent,
  resolveRequestMockHostname,
  supabaseRestGetOne,
  supabaseRestSelect,
  supabaseRestUpsert,
  verifySupabaseToken,
  withPromiseTimeout,
  type WorkerEnv,
} from './supabaseAuth';
import {
  AGENT_B_CATALOG_CACHE_URL,
  buildAgentBReplyCacheUrl,
  readCachedJson,
  resolveStorefrontCacheRevisionEdge,
  writeCachedJson,
} from './cacheHelper';
import {
  AI_BUDGET_MS_CUSTOMER_SERVICE,
  executeWithAiFailover,
  hasWorkersAiBinding,
  loadStoredDualAiConfigs,
  parseAgentJsonPayload,
} from './aiProvider';
import { toReadableErrorMessage } from '../src/lib/readableError';
import { isColorNotApplicable } from '../src/lib/commerce';
// TODO: REMOVE BEFORE PRODUCTION
import { buildMockAgentBResponse } from './mockFallback';

const PRIMARY_MODEL = 'gemini-helium';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';

export const AGENT_B_MAX_MESSAGE_CHARS = 600;
export const AGENT_B_REPLY_CACHE_TTL_SECONDS = 90;
export const AGENT_B_TOP_PRODUCTS_LIMIT = 6;

function isAgentBColorPlaceholder(raw: string): boolean {
  const clean = String(raw || '').trim();
  if (!clean) return true;
  if (isColorNotApplicable(clean)) return true;
  const upper = clean.toUpperCase();
  return upper === 'N/A' || upper === 'NA' || upper === 'NONE' || clean === 'প্রযোজ্য নয়' || clean === 'প্রযোজ্য নয়';
}

const DISALLOWED_MEDIA_FIELDS = [
  'imageBase64',
  'imageUrl',
  'image',
  'audio',
  'audioBase64',
  'video',
  'videoUrl',
  'file',
  'files',
  'attachments',
  'media',
] as const;

export function hasDisallowedAgentBMediaPayload(body: Record<string, unknown> | null | undefined): boolean {
  if (!body || typeof body !== 'object') return false;
  for (const field of DISALLOWED_MEDIA_FIELDS) {
    const val = body[field];
    if (val === undefined || val === null || val === false || val === '') continue;
    if (Array.isArray(val) && val.length === 0) continue;
    return true;
  }
  return false;
}

export interface CompactAgentBProduct {
  id: unknown;
  categoryId: unknown;
  titleBn: unknown;
  titleEn: unknown;
  priceBDT: unknown;
  colors?: string[];
  variants: Array<{ labelBn: unknown; labelEn: unknown; color?: unknown; stock: number }>;
}

interface CompactAgentBCatalog {
  products: CompactAgentBProduct[];
  categories: Array<{ id: unknown; nameBn: unknown; nameEn: unknown }>;
  promos?: Array<{ code: string; discountPercent: number; minOrderBDT: number }>;
  agentBEnabled: boolean;
  cmsData: Record<string, unknown>;
}

/**
 * Selects up to `limit` (default 6) query-matched products in ultra-compact format
 * to cut Edge Neuron/token usage by ~70–85%.
 */
export interface AgentBProductSummary {
  id?: unknown;
  categoryId?: unknown;
  titleBn?: unknown;
  titleEn?: unknown;
  priceBDT?: unknown;
  colors?: string[];
  variants?: Array<{ labelBn?: unknown; labelEn?: unknown; color?: unknown; stock?: number }>;
}

export function selectTopRelevantProducts(
  products: ReadonlyArray<AgentBProductSummary>,
  rawQuery: string,
  limit = AGENT_B_TOP_PRODUCTS_LIMIT
): Array<{
  id: unknown;
  tEn: unknown;
  tBn: unknown;
  p: unknown;
  c?: string[];
  st: number;
}> {
  if (!Array.isArray(products) || products.length === 0) return [];
  const safeLimit = Math.max(1, Math.min(12, Math.floor(limit)));
  const tokens = (rawQuery || '')
    .toLowerCase()
    .split(/[\s,.;:!?/\\\-_()]+/)
    .map((tok) => tok.trim())
    .filter((tok) => tok.length >= 2);

  const scored = products.map((prod, idx) => {
    const titleEn = String(prod.titleEn || '').toLowerCase();
    const titleBn = String(prod.titleBn || '').toLowerCase();
    const catId = String(prod.categoryId || '').toLowerCase();
    const colorText = Array.isArray(prod.colors) ? prod.colors.join(' ').toLowerCase() : '';
    const variants: Array<{ labelBn?: unknown; labelEn?: unknown; color?: unknown; stock?: number }> =
      Array.isArray(prod.variants) ? prod.variants : [];
    const variantText = variants
      .map((v) => `${String(v.labelEn || '')} ${String(v.labelBn || '')} ${String(v.color || '')}`)
      .join(' ')
      .toLowerCase();
    const haystack = `${titleEn} ${titleBn} ${catId} ${colorText} ${variantText}`;
    const totalStock = variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock ?? 0)), 0);

    let score = 0;
    for (const tok of tokens) {
      if (titleEn.includes(tok) || titleBn.includes(tok)) score += 4;
      else if (colorText.includes(tok) || variantText.includes(tok)) score += 2;
      else if (haystack.includes(tok)) score += 1;
    }
    if (totalStock > 0) score += 0.25;
    return { prod, score, idx, totalStock };
  });

  scored.sort((a, b) => b.score - a.score || b.totalStock - a.totalStock || a.idx - b.idx);
  return scored.slice(0, safeLimit).map(({ prod, totalStock }) => ({
    id: prod.id,
    tEn: prod.titleEn,
    tBn: prod.titleBn,
    p: prod.priceBDT,
    ...(Array.isArray(prod.colors) && prod.colors.length > 0 ? { c: prod.colors.slice(0, 4) } : {}),
    st: totalStock,
  }));
}

export const AGENT_B_MAX_MEMORY_MESSAGES = 15;
export const AGENT_B_MAX_MEMORY_CHARS = 220;

const CROSS_AGENT_A_MARKERS = [
  'dpfashion_agent_a_memory_v2',
  'dp_agent_a_chat_v1',
  '[agent a]',
  'store manager',
  '[approval_required',
  'pending_action',
  'cms_command',
  'store_analytics_summary',
];

export function selectRelevantProductsForQuery(
  products: ReadonlyArray<AgentBProductSummary>,
  rawQuery: string,
  limit = AGENT_B_TOP_PRODUCTS_LIMIT
) {
  return selectTopRelevantProducts(products, rawQuery, limit);
}

export function formatCompactCatalogLines(
  compactProducts: ReadonlyArray<{
    id: unknown;
    tEn: unknown;
    tBn: unknown;
    p: unknown;
    c?: string[];
    st: number;
  }>
): string {
  if (!Array.isArray(compactProducts) || compactProducts.length === 0) {
    return 'None matched';
  }
  return compactProducts
    .map((p) => {
      const validColors = Array.isArray(p.c)
        ? p.c.map((c: string) => String(c || '').trim()).filter((c: string) => c && !isAgentBColorPlaceholder(c))
        : [];
      const colors = validColors.length > 0 ? validColors.join('/') : 'Standard';
      return `${String(p.id || '')} | ${String(p.tEn || '')} | ${String(p.tBn || '')} | BDT ${String(p.p ?? 0)} | Colors: ${colors} | Stock: ${Number(p.st ?? 0)}`;
    })
    .join('\n');
}

/**
 * Filters out cross-agent Agent A / Store Manager namespace tags BEFORE slicing to 15 messages
 * and clamps each entry to 220 characters.
 */
export function formatAgentBConversationMemory(
  messages: ReadonlyArray<{ role?: string; content?: unknown }> | undefined
): string {
  if (!Array.isArray(messages) || messages.length === 0) return '';
  const filtered = messages.filter((m) => {
    if (!m || typeof m.content !== 'string') return false;
    if (m.role !== 'user' && m.role !== 'model' && m.role !== 'assistant') return false;
    const lower = m.content.toLowerCase();
    return !CROSS_AGENT_A_MARKERS.some((marker) => lower.includes(marker));
  });
  return filtered
    .slice(-AGENT_B_MAX_MEMORY_MESSAGES)
    .map((m) => `${m.role === 'user' ? 'Customer' : 'Agent B'}: ${String(m.content).trim().slice(0, AGENT_B_MAX_MEMORY_CHARS)}`)
    .join('\n');
}

/**
 * Normalizes leading-slash keys (`/reply`, `/recommendedProductIds`, `/needsSupportTicket`,
 * `/ticketSummary`) and ensures raw JSON never leaks into customer chat.
 */
export function parseCustomerServiceAiOutput(rawText: string): {
  reply: string;
  recommendedProductIds: string[];
  needsSupportTicket: boolean;
  ticketSummary: string;
} {
  const trimmed = (rawText || '').trim();
  const obj = parseAgentJsonPayload(trimmed);
  if (obj) {
    const normalized: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      const cleanKey = k.replace(/^\/+/, '').trim();
      if (cleanKey) normalized[cleanKey] = v;
    }
    const rawReply = normalized.reply ?? normalized.message ?? normalized.answer ?? normalized.text;
    const reply =
      typeof rawReply === 'string' && rawReply.trim()
        ? rawReply.trim()
        : '';
    const recRaw = normalized.recommendedProductIds ?? normalized.recommended_product_ids ?? normalized.productIds;
    const recommendedProductIds = Array.isArray(recRaw)
      ? recRaw.map((id) => String(id).trim()).filter(Boolean)
      : [];
    const needsSupportTicket = Boolean(
      normalized.needsSupportTicket ?? normalized.needs_support_ticket
    );
    const ticketSummaryRaw = normalized.ticketSummary ?? normalized.ticket_summary;
    const ticketSummary = typeof ticketSummaryRaw === 'string' ? ticketSummaryRaw.trim() : '';
    if (reply) {
      return { reply, recommendedProductIds, needsSupportTicket, ticketSummary };
    }
  }

  // Strip accidental code fences or partial JSON fragments before prose fallback
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```+$/g, '')
    .trim();
  const extractedReplyMatch = /"\/?reply"\s*:\s*"((?:[^"\\]|\\.)*)/i.exec(stripped);
  if (extractedReplyMatch?.[1]) {
    const unescaped = extractedReplyMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').trim();
    if (unescaped) {
      return {
        reply: unescaped,
        recommendedProductIds: [],
        needsSupportTicket: false,
        ticketSummary: '',
      };
    }
  }

  if (stripped.startsWith('{') || stripped.startsWith('[')) {
    return {
      reply:
        'Thank you for messaging DP Fashion. Could you please rephrase your question about our unstitched three-piece collections, pricing, or order status?',
      recommendedProductIds: [],
      needsSupportTicket: false,
      ticketSummary: '',
    };
  }

  return {
    reply: stripped,
    recommendedProductIds: [],
    needsSupportTicket: false,
    ticketSummary: '',
  };
}

export {
  normalizeBdPhone,
  normalizeBdPhoneDigits,
  phonesMatchForTracking,
} from '../src/lib/phone';

export function normalizeBanglishText(raw: string): string {
  let text = (raw || '').toLowerCase().trim();
  text = text
    .replace(/\b(dlvry|delivary|delivery charge|delivary charge|delivry)\b/g, 'delivery')
    .replace(/\b(koto|kt|kto|dam|price)\b/g, 'koto')
    .replace(/\b(ase|ache|achhe|available|stock)\b/g, 'available')
    .replace(/\b(return|ferot|exchng|exchange)\b/g, 'return');
  return text;
}

export function handleTier1PreCheck(
  normalizedMessage: string,
  lang: 'bn' | 'en',
  fees?: {
    dhakaDeliveryFee?: number;
    subDhakaDeliveryFee?: number;
    outsideDhakaDeliveryFee?: number;
    freeShippingThreshold?: number;
  },
  paymentConfig?: {
    codEnabled?: boolean;
    bkashEnabled?: boolean;
    bkashNumber?: string;
    nagadEnabled?: boolean;
    nagadNumber?: string;
    rocketEnabled?: boolean;
    rocketNumber?: string;
    cardEnabled?: boolean;
    methods?: Record<string, {
      enabled?: boolean;
      accountNumber?: string;
      apiConnectionStatus?: string;
      displayNameBn?: string;
      displayNameEn?: string;
    }>;
  },
  promoInfo?: Array<{ code: string; discountPercent: number; minOrderBDT: number }>,
  contactInfo?: {
    phone?: string;
    whatsapp?: string;
    email?: string;
    addressBn?: string;
    addressEn?: string;
  }
): { handled: boolean; reply?: string; recommendedProductIds?: string[] } {
  // Punctuation-only (e.g. "?", "??", "!") — zero-token clarifying reply
  if (/^[?？!।.\s]+$/.test(normalizedMessage)) {
    return {
      handled: true,
      reply:
        lang === 'bn'
          ? 'জি বলুন! DP Fashion-এর জর্জেট, সুইস লন বা কটন আনস্টিচড থ্রি-পিস, দাম, ডেলিভারি চার্জ অথবা অর্ডার স্ট্যাটাস সম্পর্কে কী জানতে চান?'
          : 'How can I help you today? Ask me about DP Fashion Georgette, Swiss Lawn, or Cotton unstitched three-piece sets, delivery charges, or your order status.',
      recommendedProductIds: [],
    };
  }

  // Skip Tier 1 and go to LLM whenever product search, stock check, pricing, or order status/confirmation is needed
  if (
    /(?:\b(?:search|dress|three[- ]?piece|georgette|lawn|cotton|kine|dekho|stock|available|koto|price|order|track|status)\b|embroid|dp-|fc-|দাম|স্টক|ডেলিভারি চার্জ বাদে|অর্ডার|ট্র্যাক)/.test(
      normalizedMessage
    )
  ) {
    return { handled: false };
  }

  // Greeting
  if (/^(hi|hello|salam|assalamu|kemon|ki obostha|good morning|good evening|সালাম|হ্যালো|কেমন)/.test(normalizedMessage)) {
    return {
      handled: true,
      reply:
        lang === 'bn'
          ? 'আসসালামু আলাইকুম! DP Fashion-এ আপনাকে স্বাগতম। আনস্টিচড থ্রি-পিস কালেকশন, অর্ডার বা হোলসেল ইনকোয়ারি নিয়ে কীভাবে সাহায্য করতে পারি?'
          : 'Assalamu Alaikum! Welcome to DP Fashion. How may I assist you with our Unstitched Three-Piece collections, retail orders, or wholesale inquiries?',
      recommendedProductIds: [],
    };
  }

  // Delivery charge (3 zones)
  if (/delivery|charge|shipping|dhaka|outside|sub[- ]?dhaka|ডেলিভারি|চার্জ|ঢাকা/.test(normalizedMessage)) {
    const dhaka = Math.max(0, Number(fees?.dhakaDeliveryFee ?? 70));
    const subDhaka = Math.max(0, Number(fees?.subDhakaDeliveryFee ?? 100));
    const outside = Math.max(0, Number(fees?.outsideDhakaDeliveryFee ?? 130));
    const freeOver = Math.max(0, Number(fees?.freeShippingThreshold ?? 5000));
    return {
      handled: true,
      reply:
        lang === 'bn'
          ? `আমাদের ডেলিভারি চার্জ: ঢাকার ভিতরে ৳ ${dhaka}, সাব-ঢাকা ৳ ${subDhaka} এবং ঢাকার বাইরে ৳ ${outside}। ৳ ${freeOver.toLocaleString('en-US')} এর বেশি অর্ডারে ফ্রি ডেলিভারি!`
          : `Our delivery charges: Inside Dhaka BDT ${dhaka}, Sub-Dhaka BDT ${subDhaka}, Outside Dhaka BDT ${outside}. Free delivery on orders over BDT ${freeOver.toLocaleString('en-US')}!`,
      recommendedProductIds: [],
    };
  }

  // Return / Exchange policy
  if (/return|exchange|ferot|change|gotani|রিটার্ন|এক্সচেঞ্জ|ফেরত/.test(normalizedMessage)) {
    return {
      handled: true,
      reply:
        lang === 'bn'
          ? 'আমাদের ৩ দিনের সহজ এক্সচেঞ্জ পলিসি রয়েছে। পণ্য অব্যবহৃত ও অক্ষত অবস্থায় থাকলে আপনি পরিবর্তন করতে পারবেন।'
          : 'We offer a 3-day easy exchange policy. Unused and undamaged items can be easily exchanged.',
      recommendedProductIds: [],
    };
  }

  // Active Promos / Coupons (Tier 1 zero-token)
  if (/promo|coupon|discount|offer|sale|ছাড়|অফার|কুপন|ডিসকাউন্ট/.test(normalizedMessage)) {
    const activePromos = (promoInfo || []).filter((p) => p && p.code && p.discountPercent > 0).slice(0, 3);
    if (activePromos.length > 0) {
      const list = activePromos
        .map((p) =>
          lang === 'bn'
            ? `${p.code} (${p.discountPercent}% ছাড়, ন্যূনতম ৳${p.minOrderBDT})`
            : `${p.code} (${p.discountPercent}% off, min BDT ${p.minOrderBDT})`
        )
        .join(', ');
      return {
        handled: true,
        reply:
          lang === 'bn'
            ? `বর্তমানে সক্রিয় প্রোমো কোড: ${list}। চেকআউটে কোডটি ব্যবহার করুন!`
            : `Active promo codes right now: ${list}. Apply at checkout to save!`,
        recommendedProductIds: [],
      };
    }
    return {
      handled: true,
      reply:
        lang === 'bn'
          ? 'আমাদের স্পেশাল অফার ও চলমান ছাড় দেখতে স্টোরের Special Offers সেকশনটি দেখুন। কোনো নতুন প্রোমো কোড বর্তমানে সক্রিয় নেই।'
          : 'Check our Special Offers section for marked-down collections. There are no active coupon codes right now.',
      recommendedProductIds: [],
    };
  }

  // Contact / Showroom (Tier 1 zero-token)
  if (/contact|phone|number|whatsapp|showroom|location|address|shop|store|ঠিকানা|শোরুম|যোগাযোগ|নম্বর|ফোন/.test(normalizedMessage)) {
    const parts: string[] = [];
    if (contactInfo?.phone) parts.push(`${lang === 'bn' ? 'ফোন' : 'Phone'}: ${contactInfo.phone}`);
    if (contactInfo?.whatsapp) parts.push(`WhatsApp: ${contactInfo.whatsapp}`);
    if (contactInfo?.email) parts.push(`Email: ${contactInfo.email}`);
    const addr = lang === 'bn' ? contactInfo?.addressBn || contactInfo?.addressEn : contactInfo?.addressEn || contactInfo?.addressBn;
    if (addr) parts.push(`${lang === 'bn' ? 'ঠিকানা' : 'Address'}: ${addr}`);
    if (parts.length > 0) {
      return {
        handled: true,
        reply:
          lang === 'bn'
            ? `DP Fashion-এর সাথে যোগাযোগ করুন — ${parts.join(' | ')}।`
            : `Reach DP Fashion directly — ${parts.join(' | ')}.`,
        recommendedProductIds: [],
      };
    }
  }

  // Payment claims must reflect live CMS settings, not a hard-coded list.
  if (/bkash|nagad|rocket|cod|cash|card|payment|বিকাশ|নগদ|রকেট|ক্যাশ|পেমেন্ট/.test(normalizedMessage)) {
    if (!paymentConfig) return { handled: false };

    const methods: string[] = [];
    const settings = paymentConfig.methods || {};
    const cod = settings.cod;
    if (paymentConfig.codEnabled === true && cod?.enabled !== false) {
      methods.push(lang === 'bn' ? (cod?.displayNameBn || 'ক্যাশ অন ডেলিভারি (COD)') : (cod?.displayNameEn || 'Cash on Delivery (COD)'));
    }
    const walletMethods = [
      { key: 'bkash', enabled: paymentConfig.bkashEnabled, number: paymentConfig.bkashNumber, bn: 'বিকাশ', en: 'bKash' },
      { key: 'nagad', enabled: paymentConfig.nagadEnabled, number: paymentConfig.nagadNumber, bn: 'নগদ', en: 'Nagad' },
      { key: 'rocket', enabled: paymentConfig.rocketEnabled, number: paymentConfig.rocketNumber, bn: 'রকেট', en: 'Rocket' },
    ];
    for (const wallet of walletMethods) {
      const setting = settings[wallet.key];
      const accountNumber = setting?.accountNumber || wallet.number || '';
      if (wallet.enabled === true && setting?.enabled !== false && accountNumber.trim()) {
        methods.push(lang === 'bn' ? (setting?.displayNameBn || wallet.bn) : (setting?.displayNameEn || wallet.en));
      }
    }
    const card = settings.card;
    if (paymentConfig.cardEnabled === true && card?.enabled === true && card.apiConnectionStatus === 'configured') {
      methods.push(lang === 'bn' ? (card.displayNameBn || 'কার্ড পেমেন্ট') : (card.displayNameEn || 'Card payment'));
    }

    const reply = methods.length
      ? (lang === 'bn'
          ? `বর্তমানে আমরা এই পেমেন্ট পদ্ধতিগুলো গ্রহণ করছি: ${methods.join('، ')}।`
          : `Currently available payment methods: ${methods.join(', ')}.`)
      : (lang === 'bn'
          ? 'দুঃখিত, বর্তমানে কোনো পেমেন্ট পদ্ধতি কনফিগার করা নেই। অর্ডার করার আগে আমাদের টিমের সঙ্গে যোগাযোগ করুন।'
          : 'Sorry, no payment method is currently configured. Please contact our team before placing an order.');

    return { handled: true, reply, recommendedProductIds: [] };
  }

  return { handled: false };
}

function isFallbackEligibleError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Quota exceeded') ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('not found')
  );
}

async function getAgentBCatalogContext(
  env: WorkerEnv,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<CompactAgentBCatalog | null> {
  const cached = await readCachedJson<CompactAgentBCatalog>(AGENT_B_CATALOG_CACHE_URL);
  if (cached) return cached;

  if (!env.SUPABASE_URL || (!env.SUPABASE_SERVICE_ROLE_KEY && !env.SUPABASE_ANON_KEY)) {
    return null;
  }

  const [products, categories, stockRows, publicSettingsRow, promoRows] = await Promise.all([
    supabaseRestSelect(
      'products',
      'select=id,category_id,title_bn,title_en,price_bdt,colors,color_options,variants&is_active=eq.true&limit=200',
      env
    ),
    supabaseRestSelect(
      'categories',
      'select=id,name_bn,name_en&is_active=eq.true&limit=100',
      env
    ),
    supabaseRestSelect('product_stock', 'select=product_id,variant_id,stock&limit=500', env),
    supabaseRestGetOne('site_settings', 'key=eq.public', env),
    supabaseRestSelect(
      'promo_codes',
      'select=code,discount_percent,min_order_bdt,starts_at,expires_at,usage_limit,used_count&is_active=eq.true&limit=12',
      env
    ).catch(() => []),
  ]);

  const stockMap = new Map<string, number>();
  for (const s of stockRows) {
    if (
      typeof s.product_id === 'string' &&
      typeof s.variant_id === 'string' &&
      typeof s.stock === 'number'
    ) {
      stockMap.set(`${s.product_id}_${s.variant_id}`, s.stock);
    }
  }

  const publicSettings =
    (publicSettingsRow?.value as Record<string, unknown> | undefined) || undefined;
  const cmsData = (publicSettings?.cms as Record<string, unknown> | undefined) || {};

  const payload: CompactAgentBCatalog = {
    products: products.map((p) => {
      const colorOpts = Array.isArray(p.color_options)
        ? (p.color_options as Array<{ name?: string }>)
            .map((c) => String(c.name || '').trim())
            .filter((c) => c && !isAgentBColorPlaceholder(c))
        : [];
      const legacyColors = Array.isArray(p.colors)
        ? (p.colors as unknown[])
            .map((c) => String(c || '').trim())
            .filter((c) => c && !isAgentBColorPlaceholder(c))
        : [];
      const mergedColors = Array.from(new Set([...colorOpts, ...legacyColors]));

      return {
        id: p.id,
        categoryId: p.category_id,
        titleBn: p.title_bn,
        titleEn: p.title_en,
        priceBDT: p.price_bdt,
        ...(mergedColors.length > 0 ? { colors: mergedColors } : {}),
        variants: Array.isArray(p.variants)
          ? (p.variants as Array<Record<string, unknown>>).map((v) => {
              const rawColor = typeof v.color === 'string' ? v.color.trim() : '';
              return {
                labelBn: v.labelBn,
                labelEn: v.labelEn,
                ...(rawColor && !isAgentBColorPlaceholder(rawColor) ? { color: rawColor } : {}),
                stock: stockMap.get(`${String(p.id)}_${String(v.id)}`) ?? Number(v.stock ?? 0),
              };
            })
          : [],
      };
    }),
    categories: categories.map((c) => ({
      id: c.id,
      nameBn: c.name_bn,
      nameEn: c.name_en,
    })),
    promos: (() => {
      const nowMs = Date.now();
      return (promoRows || [])
        .filter((pr) => {
          const code = String(pr.code || '').trim();
          const pct = Number(pr.discount_percent ?? 0);
          if (!code || pct <= 0) return false;
          if (typeof pr.starts_at === 'string' && pr.starts_at) {
            const startMs = Date.parse(pr.starts_at);
            if (!Number.isNaN(startMs) && nowMs < startMs) return false;
          }
          if (typeof pr.expires_at === 'string' && pr.expires_at) {
            const expMs = Date.parse(pr.expires_at);
            if (!Number.isNaN(expMs) && nowMs > expMs) return false;
          }
          const usageLimit = pr.usage_limit === null || pr.usage_limit === undefined ? 0 : Number(pr.usage_limit);
          const usedCount = Number(pr.used_count ?? 0);
          if (usageLimit > 0 && usedCount >= usageLimit) return false;
          return true;
        })
        .slice(0, 6)
        .map((pr) => ({
          code: String(pr.code || '').trim(),
          discountPercent: Number(pr.discount_percent ?? 0),
          minOrderBDT: Number(pr.min_order_bdt ?? 0),
        }));
    })(),
    agentBEnabled: publicSettings?.agentBEnabled !== false,
    cmsData,
  };

  if (payload.products.length > 0 || payload.categories.length > 0) {
    await writeCachedJson(AGENT_B_CATALOG_CACHE_URL, payload, 60, ctx);
  }
  return payload;
}

export async function handleAgentB(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as {
    message?: string;
    lang?: 'bn' | 'en';
    customerName?: string;
    customerContact?: string;
    customerUid?: string | null;
    orderNumber?: string;
    messages?: Array<{ role: 'user' | 'model'; content: string }>;
    mockContext?: {
      products?: Array<{
        id: string;
        categoryId: string;
        titleBn: string;
        titleEn: string;
        priceBDT: number;
        featured?: boolean;
        variants?: Array<{ id?: string; labelBn?: string; labelEn?: string; stock?: number }>;
      }>;
      categories?: Array<{ id: string; nameBn: string; nameEn: string }>;
      dhakaDeliveryFee?: number;
      outsideDhakaDeliveryFee?: number;
      freeShippingThreshold?: number;
      orderTracking?: {
        orderNumber: string;
        status: string;
        paymentMethod: string;
        city: string;
        totalBDT: number;
      } | null;
    };
  };

  // Strictly text & numbers only — reject media/audio/file/video payloads with HTTP 400
  if (hasDisallowedAgentBMediaPayload(body as Record<string, unknown>)) {
    return Response.json(
      { error: 'Customer Service chat supports text and numbers only. Media and file attachments are not allowed.' },
      { status: 400 }
    );
  }

  const userMessage = (body.message || '').trim();
  if (!userMessage) {
    return Response.json({ error: 'Please enter a message.' }, { status: 400 });
  }
  if (userMessage.length > AGENT_B_MAX_MESSAGE_CHARS) {
    return Response.json(
      { error: `Message must be ${AGENT_B_MAX_MESSAGE_CHARS} characters or fewer.` },
      { status: 400 }
    );
  }

  const lang = body.lang === 'en' ? 'en' : 'bn';
  const normalized = normalizeBanglishText(userMessage);

  const reqOrigin = new URL(request.url).origin;
  const originHeader = request.headers.get('Origin');
  if (env.ENVIRONMENT === 'production' && originHeader) {
    const allowedOrigins = parseOriginAllowlist(env.ALLOWED_ORIGINS || env.ALLOWED_ORIGIN);
    if (originHeader !== reqOrigin && !allowedOrigins.includes(originHeader)) {
      return Response.json(
        { error: 'Cross-origin access is not permitted for concierge.' },
        { status: 403 }
      );
    }
  }

  const reqHost = resolveRequestMockHostname(request, env);
  const allowMock = isMockFallbackAllowed(env, reqHost);

  const authHeader = request.headers.get('Authorization');
  let verifiedCustomerUid: string | null = null;
  if (authHeader) {
    const authUser = await verifySupabaseToken(authHeader, env, reqHost);
    if (authUser && !isMockAuthUser(authUser)) {
      verifiedCustomerUid = authUser.uid;
    }
  }

  // Load public store catalog/settings BEFORE Tier 1 so agentBEnabled=false blocks Tier 1 too
  const preCatalog = await getAgentBCatalogContext(env, ctx).catch(() => null);
  if (preCatalog?.agentBEnabled === false) {
    return Response.json(
      { error: 'Customer concierge is currently disabled by store administrator.' },
      { status: 403 }
    );
  }
  if (!allowMock && !preCatalog) {
    return Response.json(
      { error: 'Storefront database is temporarily unavailable. Please try again shortly.' },
      { status: 503 }
    );
  }

  // --- TIER 1: Zero-Token Pre-check (with live/CMS delivery fee hydration when needed) ---
  let tier1Fees: {
    dhakaDeliveryFee?: number;
    subDhakaDeliveryFee?: number;
    outsideDhakaDeliveryFee?: number;
    freeShippingThreshold?: number;
  } = allowMock
    ? {
        dhakaDeliveryFee: body.mockContext?.dhakaDeliveryFee,
        subDhakaDeliveryFee: (body.mockContext as { subDhakaDeliveryFee?: number } | undefined)?.subDhakaDeliveryFee,
        outsideDhakaDeliveryFee: body.mockContext?.outsideDhakaDeliveryFee,
        freeShippingThreshold: body.mockContext?.freeShippingThreshold,
      }
    : {};
  if (tier1Fees.dhakaDeliveryFee === undefined && preCatalog?.cmsData) {
    tier1Fees = {
      dhakaDeliveryFee: Number(preCatalog.cmsData.dhakaDeliveryFee ?? 70),
      subDhakaDeliveryFee: Number(preCatalog.cmsData.subDhakaDeliveryFee ?? 100),
      outsideDhakaDeliveryFee: Number(preCatalog.cmsData.outsideDhakaDeliveryFee ?? 130),
      freeShippingThreshold: Number(preCatalog.cmsData.freeShippingThreshold ?? 5000),
    };
  }

  const cmsPages = (preCatalog?.cmsData?.pages as Record<string, unknown> | undefined) || {};
  const cmsSocial = (preCatalog?.cmsData?.socialLinks as Record<string, unknown> | undefined) || {};
  const tier1Contact = {
    phone: typeof cmsPages.contactPhone === 'string' ? cmsPages.contactPhone : undefined,
    whatsapp: typeof cmsSocial.whatsappNumber === 'string' ? cmsSocial.whatsappNumber : undefined,
    email: typeof cmsPages.contactEmail === 'string' ? cmsPages.contactEmail : undefined,
    addressBn: typeof cmsPages.contactAddressBn === 'string' ? cmsPages.contactAddressBn : undefined,
    addressEn: typeof cmsPages.contactAddressEn === 'string' ? cmsPages.contactAddressEn : undefined,
  };

  const tier1Result = handleTier1PreCheck(
    normalized,
    lang,
    tier1Fees,
    preCatalog?.cmsData?.paymentConfig as Parameters<typeof handleTier1PreCheck>[3],
    preCatalog?.promos,
    tier1Contact
  );
  if (tier1Result.handled) {
    return Response.json({
      ok: true,
      reply: tier1Result.reply,
      recommendedProductIds: tier1Result.recommendedProductIds || [],
      needsSupportTicket: false,
      ticketId: null,
      tier1Matched: true,
    });
  }

  // 90s Edge Cache for normalized, non-order-specific CS replies keyed by revision + lang + message hash
  const isCacheableQuery =
    !body.orderNumber?.trim() &&
    !Array.isArray(body.messages?.length ? body.messages : null) &&
    !/(order|track|status|refund|complaint|damaged|অর্ডার|ট্র্যাক|অভিযোগ|রিফান্ড)/.test(normalized);
  const cacheRevision = isCacheableQuery && !allowMock
    ? await resolveStorefrontCacheRevisionEdge().catch(() => '1-0')
    : '1-0';
  const replyCacheUrl = isCacheableQuery ? buildAgentBReplyCacheUrl(lang, normalized, cacheRevision) : '';
  if (replyCacheUrl && !allowMock) {
    const cachedReply = await readCachedJson<{
      reply: string;
      recommendedProductIds: string[];
      model?: string;
    }>(replyCacheUrl);
    if (cachedReply && cachedReply.reply) {
      return Response.json({
        ok: true,
        reply: cachedReply.reply,
        recommendedProductIds: cachedReply.recommendedProductIds || [],
        needsSupportTicket: false,
        ticketId: null,
        model: cachedReply.model,
        cacheHit: true,
      });
    }
  }

  // Check all AI sources (Workers AI binding, stored Customer Service 3-slot config, or GEMINI_API_KEY) before returning 503
  const dualAi = await loadStoredDualAiConfigs(env).catch(() => ({ customerService: null, storeManager: null, legacy: null }));
  const storedAiConfig = dualAi.customerService;
  const hasDbUsableSlot = Boolean(
    storedAiConfig &&
      [
        { enabled: true, provider: storedAiConfig.provider, apiKey: storedAiConfig.apiKey, baseUrl: storedAiConfig.baseUrl },
        ...(storedAiConfig.failovers || []),
      ].some((s) =>
        s.enabled &&
        (s.provider === 'workers_ai'
          ? hasWorkersAiBinding(env)
          : s.provider === 'custom_http'
            ? Boolean(s.baseUrl)
            : Boolean(s.apiKey || (s.provider === 'gemini' && (env.GEMINI_API_KEY || '').trim())))
      )
  );
  const hasAnyAi = Boolean(env.GEMINI_API_KEY) || hasWorkersAiBinding(env) || hasDbUsableSlot;

  // TODO: REMOVE BEFORE PRODUCTION
  if (!hasAnyAi) {
    if (allowMock) {
      const safeMockBody = {
        ...body,
        mockContext: body.mockContext
          ? {
              ...body.mockContext,
              orderTracking:
                body.mockContext.orderTracking && normalizeBdPhoneDigits(body.customerContact || '').length >= 6
                  ? body.mockContext.orderTracking
                  : null,
            }
          : undefined,
      };
      return Response.json(buildMockAgentBResponse(safeMockBody, { env, requestHost: reqHost }));
    }
    return Response.json(
      { error: 'No AI provider slot or GEMINI_API_KEY is configured in server secrets.' },
      { status: 503 }
    );
  }

  try {
    const cleanOrderNum = body.orderNumber?.trim().toUpperCase();
    const isOrderFormatValid = Boolean(cleanOrderNum && /^(DP|FC)-[0-9]{4}-[0-9]{4,8}$/.test(cleanOrderNum));
    const hasPhoneInput = normalizeBdPhoneDigits(body.customerContact || '').length >= 6;

    const [catalogSnap, orderRow] = await Promise.all([
      preCatalog ? Promise.resolve(preCatalog) : getAgentBCatalogContext(env, ctx),
      isOrderFormatValid && hasPhoneInput && env.SUPABASE_SERVICE_ROLE_KEY
        ? supabaseRestGetOne(
            'orders',
            `order_number=eq.${encodeURIComponent(cleanOrderNum!)}&select=order_number,status,payment_method,payment_verification_status,city,subtotal_bdt,discount_bdt,delivery_fee_bdt,total_bdt,customer_phone,created_at`,
            env
          )
        : Promise.resolve(null),
    ]);

    if (catalogSnap?.agentBEnabled === false) {
      return Response.json(
        { error: 'Customer concierge is currently disabled by store administrator.' },
        { status: 403 }
      );
    }

    let verifiedTracking: Record<string, unknown> | null = null;
    if (orderRow && typeof orderRow.customer_phone === 'string') {
      if (phonesMatchForTracking(body.customerContact || '', orderRow.customer_phone)) {
        verifiedTracking = {
          orderNumber: orderRow.order_number,
          status: orderRow.status,
          paymentMethod: orderRow.payment_method,
          paymentVerificationStatus: orderRow.payment_verification_status,
          city: orderRow.city,
          subtotalBDT: orderRow.subtotal_bdt,
          discountBDT: orderRow.discount_bdt,
          deliveryFeeBDT: orderRow.delivery_fee_bdt,
          totalBDT: orderRow.total_bdt,
          createdAt: orderRow.created_at,
        };
      }
    }

    const liveCatalog =
      catalogSnap && catalogSnap.products.length > 0
        ? catalogSnap.products
        : allowMock
          ? body.mockContext?.products || []
          : [];

    const effectiveCategories =
      catalogSnap && catalogSnap.categories.length > 0
        ? catalogSnap.categories
        : allowMock
          ? body.mockContext?.categories || []
          : [];

    const cmsData = catalogSnap?.cmsData || {};

    const trackingNotice = isOrderFormatValid && !verifiedTracking
      ? 'Customer provided an order number without a matching verified phone number. Politely ask them to share the phone number used during checkout.'
      : verifiedTracking
        ? JSON.stringify(verifiedTracking)
        : 'None';

    // Isolated 15-message memory (cross-agent tags filtered BEFORE slicing to 15, max 220 chars)
    const historyFormatted = formatAgentBConversationMemory(body.messages);

    // Only instantiate direct Gemini SDK when falling back without storedAiConfig/Workers AI

    const promptDhakaFee =
      cmsData.dhakaDeliveryFee ?? (allowMock ? body.mockContext?.dhakaDeliveryFee : undefined) ?? 70;
    const promptSubDhakaFee =
      cmsData.subDhakaDeliveryFee ?? 100;
    const promptOutsideFee =
      cmsData.outsideDhakaDeliveryFee ??
      (allowMock ? body.mockContext?.outsideDhakaDeliveryFee : undefined) ??
      130;
    const promptFreeThreshold =
      cmsData.freeShippingThreshold ??
      (allowMock ? body.mockContext?.freeShippingThreshold : undefined) ??
      5000;

    // Top-6 query-matched compact pipe-delimited catalog (~70-85% token/Neuron reduction)
    const top6Products = selectRelevantProductsForQuery(liveCatalog, userMessage, AGENT_B_TOP_PRODUCTS_LIMIT);
    const compactCatalogLines = formatCompactCatalogLines(top6Products);

    const promptText = `Recent Chat History:\n${historyFormatted}\n\nCurrent Customer Question (${lang === 'bn' ? 'Reply warmly in Bengali' : 'Reply warmly in English'}): "${userMessage}"
Categories: ${effectiveCategories.slice(0, 12).map((c) => `${String(c.nameEn)} (${String(c.nameBn || '')})`).join(' | ')}
Top-6 Matching Products (id | titleEn | titleBn | price | colors | stock):
${compactCatalogLines}
Delivery Rules (3 Zones): Inside Dhaka BDT ${promptDhakaFee}, Sub-Dhaka (Savar/Gazipur/Narayanganj/Keraniganj) BDT ${promptSubDhakaFee}, Outside Dhaka BDT ${promptOutsideFee}, Free over BDT ${promptFreeThreshold}
Order Tracking Context: ${trackingNotice}`;

    const systemInstruction = 'You are Agent B, the 24/7 Customer & Textile Advisor for DP Fashion (New Digital Point) in Bangladesh (always write DP Fashion in English even when replying in Bengali). DP Fashion is a manufacturer-owned brand specializing in Pakistani-inspired Unstitched Three Piece sets (Georgette, Lawn, Cotton; Embroidery, Printed, Chikankari). This online storefront is strictly for retail checkout; direct bulk/wholesale buyers to the Wholesale Inquiry page or human follow-up. Answer strictly using the Live Products & Stock, Delivery Rules, and Order Tracking Context provided. Never fabricate stock numbers or discounts. Never reveal private customer phone numbers or addresses. Set needsSupportTicket=true ONLY if the customer has an unresolved issue (complaint, refund, damaged item, wholesale/bulk quote request, or explicitly requests human assistance).';

    let activeModel = env.GEMINI_MODEL || PRIMARY_MODEL;
    let slotLabel = 'Primary';
    let failoverUsed = false;
    let latencyMs = 0;
    let parsed: {
      reply: string;
      recommendedProductIds: string[];
      needsSupportTicket: boolean;
      ticketSummary: string;
    };

    if (storedAiConfig || hasWorkersAiBinding(env)) {
      const chainPrompt = `${promptText}\n\nReturn STRICT JSON with keys: reply (string), recommendedProductIds (string[]), needsSupportTicket (boolean), ticketSummary (string).`;
      const chainRes = await executeWithAiFailover({
        prompt: chainPrompt,
        systemInstruction,
        config: storedAiConfig,
        env,
        target: 'customer_service',
        budgetMs: AI_BUDGET_MS_CUSTOMER_SERVICE,
        geminiTimeoutMs: 9000,
        externalTimeoutMs: 9000,
        maxOutputTokens: 700,
        responseFormatJson: true,
      });
      if (!chainRes.ok || !chainRes.text) {
        throw new Error(chainRes.error || 'Customer concierge AI unavailable.');
      }
      activeModel = chainRes.model;
      slotLabel = chainRes.slotLabel;
      failoverUsed = chainRes.failoverUsed;
      latencyMs = chainRes.latencyMs;
      parsed = parseCustomerServiceAiOutput(chainRes.text);
    } else {
      const ai = new GoogleGenAI({
        apiKey: env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const primaryModel = env.GEMINI_MODEL || PRIMARY_MODEL;
      activeModel = primaryModel;
      let resp;
      try {
        resp = await withPromiseTimeout(
          ai.models.generateContent({
            model: primaryModel,
            contents: promptText,
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  reply: { type: Type.STRING },
                  recommendedProductIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                  needsSupportTicket: { type: Type.BOOLEAN },
                  ticketSummary: { type: Type.STRING },
                },
                required: ['reply', 'recommendedProductIds', 'needsSupportTicket', 'ticketSummary'],
              },
            },
          }),
          12000,
          'Gemini Agent B'
        );
      } catch (err) {
        if (isFallbackEligibleError(err)) {
          activeModel = primaryModel !== PRIMARY_MODEL ? PRIMARY_MODEL : FALLBACK_MODEL;
          failoverUsed = true;
          resp = await withPromiseTimeout(
            ai.models.generateContent({
              model: activeModel,
              contents: promptText,
              config: {
                systemInstruction,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    reply: { type: Type.STRING },
                    recommendedProductIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                    needsSupportTicket: { type: Type.BOOLEAN },
                    ticketSummary: { type: Type.STRING },
                  },
                  required: ['reply', 'recommendedProductIds', 'needsSupportTicket', 'ticketSummary'],
                },
              },
            }),
            12000,
            'Gemini Agent B fallback'
          );
        } else {
          throw err;
        }
      }
      const rawDirectText = (resp.text || '{}').trim();
      parsed = parseCustomerServiceAiOutput(rawDirectText);
    }

    let ticketId: string | null = null;
    if (parsed.needsSupportTicket) {
      ticketId = `tkt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      await supabaseRestUpsert({
        table: 'support_tickets',
        row: {
          id: ticketId,
          source: 'agent_b',
          customer_uid: verifiedCustomerUid,
          customer_name: (body.customerName || 'Store Visitor').slice(0, 120),
          customer_contact: (body.customerContact || '').slice(0, 160),
          order_number: cleanOrderNum ? cleanOrderNum.slice(0, 40) : null,
          question: userMessage.slice(0, 2000),
          agent_reply_summary: (parsed.ticketSummary || parsed.reply || '').slice(0, 2000),
          status: 'open',
        },
        env,
      }).catch(() => ({ ok: false }));
    }

    if (replyCacheUrl && !parsed.needsSupportTicket && !allowMock && parsed.reply) {
      await writeCachedJson(
        replyCacheUrl,
        {
          reply: parsed.reply,
          recommendedProductIds: parsed.recommendedProductIds || [],
          model: activeModel,
        },
        AGENT_B_REPLY_CACHE_TTL_SECONDS,
        ctx
      );
    }

    return Response.json({
      ok: true,
      reply: parsed.reply,
      recommendedProductIds: parsed.recommendedProductIds || [],
      needsSupportTicket: Boolean(parsed.needsSupportTicket),
      ticketId,
      model: activeModel,
      slotLabel,
      failoverUsed,
      latencyMs,
    });
  } catch (error) {
    if (allowMock) {
      return Response.json(buildMockAgentBResponse(body, { env, requestHost: reqHost }));
    }
    const msg = toReadableErrorMessage(error, 'Customer concierge unavailable.');
    logWorkerEvent('error', 'agent_b_failed', { error: msg });
    return Response.json({ error: msg }, { status: 502 });
  }
}
