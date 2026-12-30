// TODO: REMOVE BEFORE PRODUCTION
// Temporary local mock database (in-memory + browser localStorage) so the entire storefront,
// checkout, order tracking, wishlist, promo codes, analytics, customer portal, admin CMS, and AI agents
// work end-to-end inside Google AI Studio without live Supabase credentials or external API secrets.

import { normalizeBdPhone } from './phone';
import {
  ALLOWED_ORDER_TRANSITIONS,
  calculateCartTotals,
  canTransitionOrderStatus,
  computeOrderDiscounts,
  evaluatePromoCode,
  getProductColorOptions,
  isColorNotApplicable,
  resolveColorHex,
  type AdminAccountRecord,
  type AdminRole,
  type AgentPlatformConfig,
  type AnalyticsEventRecord,
  type AnalyticsTrafficSummary,
  type Category,
  type CmsVersionEntry,
  type CustomerPublic,
  type Order,
  type OrderStatus,
  type OrderTrackingSummary,
  type PaymentMethod,
  type PaymentVerificationStatus,
  type Product,
  type ProductColorOption,
  type PromoCode,
  type PromoPage,
  type PromoValidationResult,
  type ShippingZone,
  type SiteCMSConfig,
  type SupportTicket,
  type TrackingConfig,
} from './commerce';
import {
  DEFAULT_AGENT_CONFIG,
  DEFAULT_CATEGORIES,
  DEFAULT_CMS,
  DEFAULT_PRODUCTS,
  DEFAULT_PROMO_CODES,
  DEFAULT_PROMO_PAGES,
  DEFAULT_TRACKING,
} from './defaultSeed';
import { evaluateFrontendMockAccess } from './mockAccess';

const MOCK_DB_STORAGE_KEY = 'dp_fashion_db_v2';
const MOCK_SESSION_STORAGE_KEY = 'dp_fashion_session_v2';

export function isMockStoreRuntimeAllowed(): boolean {
  if (typeof window !== 'undefined') {
    const rawEnv = import.meta.env?.VITE_ENVIRONMENT;
    const rawMockFallback = import.meta.env?.VITE_ENABLE_MOCK_FALLBACK;
    const rawApprovedHosts = import.meta.env?.VITE_APPROVED_PREVIEW_HOSTS;
    return evaluateFrontendMockAccess({
      isDev: import.meta.env?.DEV === true,
      isProdBuild: import.meta.env?.PROD === true,
      environment: typeof rawEnv === 'string' ? rawEnv : undefined,
      enableMockFallback: typeof rawMockFallback === 'string' ? rawMockFallback : undefined,
      approvedPreviewHosts: typeof rawApprovedHosts === 'string' ? rawApprovedHosts : undefined,
      hostname: window.location?.hostname,
    });
  }

  // Node unit-test context only (never production Node/Edge runtime)
  if (typeof process !== 'undefined' && process.env) {
    const nodeEnv = (process.env.NODE_ENV || '').trim().toLowerCase();
    const appEnv = (process.env.ENVIRONMENT || '').trim().toLowerCase();
    const flag = (process.env.ENABLE_MOCK_FALLBACK || '').trim().toLowerCase();
    if (nodeEnv === 'production' || appEnv === 'production' || flag === 'false') {
      return false;
    }
    return true;
  }

  return false;
}

function assertMockStoreAllowed(): void {
  if (!isMockStoreRuntimeAllowed()) {
    throw new Error('Mock mode is disabled in production.');
  }
}

// TODO: REMOVE BEFORE PRODUCTION
export interface MockAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  isMock: true;
  getIdToken: () => Promise<string>;
}

export type MockSessionRole = 'none' | 'customer' | 'admin';

export const MOCK_CUSTOMER_USER: MockAuthUser = {
  uid: 'demo-cust-1',
  email: 'demo@dpfashion.test',
  displayName: 'Nadia Rahman (Test Customer)',
  photoURL: null,
  emailVerified: true,
  isMock: true,
  getIdToken: async () => 'mock-customer-token',
};

export const MOCK_ADMIN_USER: MockAuthUser = {
  uid: 'demo-admin-1',
  email: 'admin@dpfashion.test',
  displayName: 'DP Fashion Admin (Test Mode)',
  photoURL: null,
  emailVerified: true,
  isMock: true,
  getIdToken: async () => 'mock-admin-token',
};

export interface MockDatabaseState {
  cms: SiteCMSConfig;
  cmsVersions: CmsVersionEntry[];
  categories: Category[];
  products: Product[];
  promoPages: PromoPage[];
  promoCodes: PromoCode[];
  orders: Order[];
  orderTracking: Record<string, OrderTrackingSummary>;
  paymentProofs: Record<string, string>;
  customers: CustomerPublic[];
  adminAccounts: AdminAccountRecord[];
  wishlists: Record<string, string[]>;
  riskFlags?: Record<
    string,
    {
      customerKey: string;
      flag: 'none' | 'yellow' | 'red' | 'green';
      note: string;
      returnCount: number;
      lastReturnAt: string | null;
      accountId: string | null;
      updatedAt: string;
    }
  >;
  supportTickets: SupportTicket[];
  analyticsEvents: AnalyticsEventRecord[];
  tracking: TrackingConfig;
  agentConfig: AgentPlatformConfig;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createInitialMockDatabase(): MockDatabaseState {
  const now = new Date();
  const isoDaysAgo = (days: number, hour = 11) => {
    const d = new Date(now);
    d.setDate(d.getDate() - days);
    d.setHours(hour, 15, 0, 0);
    return d.toISOString();
  };

  const sampleOrders: Order[] = [
    {
      id: 'ord-demo-10421',
      orderNumber: 'DP-2026-10421',
      customerUid: 'demo-cust-1',
      customerName: 'Nadia Rahman',
      customerPhone: '01711000111',
      customerEmail: 'demo@dpfashion.test',
      address: 'House 14, Road 7, Banani',
      city: 'Dhaka',
      shippingZone: 'dhaka',
      items: [
        {
          productId: 'prod-1',
          variantId: 'v-101-std',
          titleBn: 'নূর-ই-যার চারকোল গোল্ড-এমব্রয়ডার্ড জর্জেট থ্রি-পিস',
          titleEn: 'Noor-e-Zar Charcoal Embroidered Georgette Three-Piece',
          variantLabel: 'Unstitched 3-Piece (Standard)',
          color: 'Ink Charcoal',
          colorBn: 'ইঙ্ক চারকোল',
          colorHex: '#25282C',
          sku: 'DP-3P-101-STD',
          unitPriceBDT: 4650,
          quantity: 1,
        },
      ],
      subtotalBDT: 4650,
      discountBDT: 0,
      deliveryFeeBDT: 70,
      totalBDT: 4720,
      paymentMethod: 'cod',
      paymentVerificationStatus: 'pending_cod',
      status: 'confirmed',
      notes: 'Deliver after 4 PM please',
      createdAt: isoDaysAgo(2, 10),
    },
    {
      id: 'ord-demo-10422',
      orderNumber: 'DP-2026-10422',
      customerUid: null,
      customerName: 'Farhana Karim',
      customerPhone: '01819222333',
      address: 'Agrabad Access Road, Block B',
      city: 'Chattogram',
      shippingZone: 'outside_dhaka',
      items: [
        {
          productId: 'prod-3',
          variantId: 'v-103-std',
          titleBn: 'জায়রা বোটানিক্যাল ডিজিটাল প্রিন্টেড সুইস লন থ্রি-পিস',
          titleEn: 'Zayra Botanical Printed Swiss Lawn Three-Piece',
          variantLabel: 'Unstitched 3-Piece (Standard)',
          color: 'Warm Cream',
          colorBn: 'ওয়ার্ম ক্রিম',
          colorHex: '#E6DEC8',
          sku: 'DP-3P-103-STD',
          unitPriceBDT: 2850,
          quantity: 1,
        },
      ],
      subtotalBDT: 2850,
      discountBDT: 0,
      deliveryFeeBDT: 130,
      totalBDT: 2980,
      paymentMethod: 'bkash',
      paymentReference: 'TRX9K201M',
      paymentVerificationStatus: 'manual_unverified',
      status: 'pending',
      createdAt: isoDaysAgo(0, 9),
    },
    {
      id: 'ord-demo-10423',
      orderNumber: 'DP-2026-10423',
      customerUid: 'demo-cust-1',
      customerName: 'Nadia Rahman',
      customerPhone: '01711000111',
      customerEmail: 'demo@dpfashion.test',
      address: 'House 14, Road 7, Banani',
      city: 'Dhaka',
      shippingZone: 'dhaka',
      items: [
        {
          productId: 'prod-7',
          variantId: 'v-107-std',
          titleBn: 'যারকা সিল্ক-ব্লেন্ড ও অরগানজা ফেস্টিভ থ্রি-পিস',
          titleEn: 'Zarqa Silk & Organza Festive Three-Piece',
          variantLabel: 'Unstitched 3-Piece (Standard)',
          color: 'Ink Charcoal',
          colorBn: 'ইঙ্ক চারকোল',
          colorHex: '#25282C',
          sku: 'DP-3P-107-STD',
          unitPriceBDT: 5450,
          quantity: 1,
        },
      ],
      subtotalBDT: 5450,
      discountBDT: 545,
      promoCode: 'DP10',
      deliveryFeeBDT: 0,
      totalBDT: 4905,
      paymentMethod: 'cod',
      paymentVerificationStatus: 'pending_cod',
      status: 'delivered',
      createdAt: isoDaysAgo(5, 16),
    },
  ];

  const orderTracking: Record<string, OrderTrackingSummary> = {};
  for (const ord of sampleOrders) {
    orderTracking[ord.orderNumber] = {
      orderNumber: ord.orderNumber,
      status: ord.status,
      paymentMethod: ord.paymentMethod,
      paymentVerificationStatus: ord.paymentVerificationStatus || 'pending_cod',
      city: ord.city,
      itemCount: ord.items.reduce((sum, i) => sum + i.quantity, 0),
      items: ord.items.map((it) => ({
        titleBn: it.titleBn,
        titleEn: it.titleEn,
        variantLabel: it.variantLabel,
        ...(it.color ? { color: it.color, colorHex: it.colorHex } : {}),
        ...(it.size ? { size: it.size } : {}),
        quantity: it.quantity,
      })),
      subtotalBDT: ord.subtotalBDT,
      discountBDT: ord.discountBDT || 0,
      promoCode: ord.promoCode,
      deliveryFeeBDT: ord.deliveryFeeBDT,
      totalBDT: ord.totalBDT,
      createdAt: ord.createdAt,
    };
  }

  return {
    cms: clone(DEFAULT_CMS),
    cmsVersions: [
      {
        id: 'ver-initial',
        label: 'Initial Published Baseline',
        savedAt: isoDaysAgo(3, 10),
        savedBy: 'System Seed',
        cms: clone(DEFAULT_CMS),
      },
    ],
    categories: clone(DEFAULT_CATEGORIES),
    products: clone(DEFAULT_PRODUCTS),
    promoPages: clone(DEFAULT_PROMO_PAGES),
    promoCodes: clone(DEFAULT_PROMO_CODES),
    orders: sampleOrders,
    orderTracking,
    paymentProofs: {},
    customers: [
      {
        id: 'demo-cust-1',
        uid: 'demo-cust-1',
        name: 'Nadia Rahman',
        email: 'demo@dpfashion.test',
        phone: '01711000111',
        defaultAddress: 'House 14, Road 7, Banani',
        defaultCity: 'Dhaka',
        createdAt: isoDaysAgo(14, 9),
      },
    ],
    adminAccounts: [
      {
        uid: 'demo-admin-1',
        email: 'admin@dpfashion.test',
        role: 'super_admin',
        createdAt: isoDaysAgo(14, 9),
      },
    ],
    wishlists: {
      'demo-cust-1': ['prod-1', 'prod-3'],
    },
    supportTickets: [
      {
        id: 'tkt-demo-101',
        source: 'wholesale_inquiry',
        customerUid: null,
        customerName: 'Arefin Textiles (Showroom Buyer)',
        customerContact: '01712345678',
        question: 'Looking for wholesale quote on 50 sets of Noor-e-Zar Georgette & Swiss Lawn unstitched series for Narayanganj showroom.',
        status: 'open',
        createdAt: isoDaysAgo(1, 14),
      },
    ],
    analyticsEvents: [],
    tracking: clone(DEFAULT_TRACKING),
    agentConfig: clone(DEFAULT_AGENT_CONFIG),
  };
}

let memoryState: MockDatabaseState | null = null;
const dbListeners = new Set<(state: MockDatabaseState) => void>();
const sessionListeners = new Set<(role: MockSessionRole) => void>();

function readPersistedState(): MockDatabaseState {
  assertMockStoreAllowed();
  if (memoryState) return memoryState;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(MOCK_DB_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<MockDatabaseState>;
        const defaults = createInitialMockDatabase();
        const loadedCms = parsed.cms || defaults.cms;
        if (!loadedCms.brandNameEn || loadedCms.brandNameEn.includes('DP') || !loadedCms.logoImageUrl || loadedCms.logoImageUrl === '') {
          loadedCms.brandNameEn = 'DP Fashion';
          loadedCms.brandNameBn = 'DP Fashion';
          loadedCms.logoText = 'DP FASHION';
          loadedCms.logoImageUrl = '/src/assets/images/dp_fashion_crest_logo.jpg';
        }
        memoryState = {
          cms: loadedCms,
          cmsVersions: Array.isArray(parsed.cmsVersions) ? parsed.cmsVersions : defaults.cmsVersions,
          categories: Array.isArray(parsed.categories) ? parsed.categories : defaults.categories,
          products: Array.isArray(parsed.products) ? parsed.products : defaults.products,
          promoPages: Array.isArray(parsed.promoPages) ? parsed.promoPages : defaults.promoPages,
          promoCodes: Array.isArray(parsed.promoCodes) ? parsed.promoCodes : defaults.promoCodes,
          orders: Array.isArray(parsed.orders) ? parsed.orders : defaults.orders,
          orderTracking: parsed.orderTracking || defaults.orderTracking,
          paymentProofs:
            parsed.paymentProofs && typeof parsed.paymentProofs === 'object'
              ? parsed.paymentProofs
              : defaults.paymentProofs,
          customers: Array.isArray(parsed.customers) ? parsed.customers : defaults.customers,
          adminAccounts: Array.isArray(parsed.adminAccounts)
            ? parsed.adminAccounts
            : defaults.adminAccounts,
          wishlists: parsed.wishlists || defaults.wishlists,
          supportTickets: Array.isArray(parsed.supportTickets)
            ? parsed.supportTickets
            : defaults.supportTickets,
          analyticsEvents: Array.isArray(parsed.analyticsEvents)
            ? parsed.analyticsEvents
            : defaults.analyticsEvents,
          tracking: parsed.tracking || defaults.tracking,
          agentConfig: parsed.agentConfig || defaults.agentConfig,
        };
        return memoryState;
      }
    } catch {
      // Ignore corrupt localStorage payload and reset cleanly
    }
  }
  memoryState = createInitialMockDatabase();
  return memoryState;
}

function writePersistedState(next: MockDatabaseState): MockDatabaseState {
  assertMockStoreAllowed();
  memoryState = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(MOCK_DB_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors in restricted preview browsers
    }
  }
  const snapshot = clone(next);
  dbListeners.forEach((fn) => fn(snapshot));
  return snapshot;
}

export function getMockState(): MockDatabaseState {
  assertMockStoreAllowed();
  return clone(readPersistedState());
}

export function subscribeMockStore(listener: (state: MockDatabaseState) => void): () => void {
  assertMockStoreAllowed();
  dbListeners.add(listener);
  listener(getMockState());
  return () => {
    dbListeners.delete(listener);
  };
}

export function resetMockStore(): MockDatabaseState {
  assertMockStoreAllowed();
  const fresh = createInitialMockDatabase();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(MOCK_DB_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return writePersistedState(fresh);
}

// ==================== MOCK AUTH SESSION HELPERS ====================

let memorySessionRole: MockSessionRole = 'none';
let liveSupabaseSessionActive = false;

function hasPersistedSupabaseAuthToken(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const ls = window.localStorage;
    if (!ls || typeof ls.length !== 'number' || typeof ls.key !== 'function') return false;
    for (let i = 0; i < ls.length; i += 1) {
      const k = ls.key(i);
      if (k && /^sb-.*-auth-token$/i.test(k)) {
        const raw = ls.getItem(k);
        if (raw && raw.trim() && raw !== 'null') {
          return true;
        }
      }
    }
  } catch {
    // ignore storage access errors
  }
  return false;
}

export function clearStaleMockStorage(): void {
  memorySessionRole = 'none';
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(MOCK_SESSION_STORAGE_KEY);
      window.localStorage.removeItem(MOCK_DB_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function setLiveSupabaseSessionActive(active: boolean): void {
  liveSupabaseSessionActive = active;
  if (active) {
    clearStaleMockStorage();
    sessionListeners.forEach((fn) => fn('none'));
  }
}

export function isLiveSupabaseSessionActive(): boolean {
  return liveSupabaseSessionActive;
}

export function getMockSessionRole(): MockSessionRole {
  // Real Supabase sessions always take precedence over any mock/demo session state.
  if (liveSupabaseSessionActive || hasPersistedSupabaseAuthToken()) {
    memorySessionRole = 'none';
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(MOCK_SESSION_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    return 'none';
  }
  if (!isMockStoreRuntimeAllowed()) {
    memorySessionRole = 'none';
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(MOCK_SESSION_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    return 'none';
  }
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(MOCK_SESSION_STORAGE_KEY);
      if (saved === 'customer' || saved === 'admin' || saved === 'none') {
        memorySessionRole = saved;
      }
    } catch {
      // ignore
    }
  }
  return memorySessionRole;
}

export function getMockSessionUser(): MockAuthUser | null {
  if (!isMockStoreRuntimeAllowed()) return null;
  const role = getMockSessionRole();
  if (role === 'admin') return MOCK_ADMIN_USER;
  if (role === 'customer') return MOCK_CUSTOMER_USER;
  return null;
}

export function setMockSessionRole(role: MockSessionRole): MockAuthUser | null {
  if (role !== 'none' && liveSupabaseSessionActive) {
    memorySessionRole = 'none';
    sessionListeners.forEach((fn) => fn('none'));
    return null;
  }
  if (!isMockStoreRuntimeAllowed()) {
    memorySessionRole = 'none';
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(MOCK_SESSION_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    sessionListeners.forEach((fn) => fn('none'));
    return null;
  }
  memorySessionRole = role;
  if (typeof window !== 'undefined') {
    try {
      if (role === 'none') {
        window.localStorage.removeItem(MOCK_SESSION_STORAGE_KEY);
      } else {
        window.localStorage.setItem(MOCK_SESSION_STORAGE_KEY, role);
      }
    } catch {
      // ignore
    }
  }
  sessionListeners.forEach((fn) => fn(role));
  return getMockSessionUser();
}

export function subscribeMockSession(listener: (role: MockSessionRole) => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

export function isMockUserObject(user: unknown): user is MockAuthUser {
  return Boolean(
    user &&
      typeof user === 'object' &&
      'isMock' in user &&
      (user as { isMock?: unknown }).isMock === true
  );
}

// ==================== MOCK STOREFRONT & CMS OPERATIONS ====================

function makeMockId(prefix: string, raw?: string): string {
  const clean = (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  const suffix = Math.random().toString(36).slice(2, 7);
  return clean ? `${prefix}-${clean}-${suffix}` : `${prefix}-${Date.now()}-${suffix}`;
}

export function mockValidatePromoCode(codeRaw: string, subtotalBDT: number): PromoValidationResult {
  const code = codeRaw.trim().toUpperCase();
  const state = readPersistedState();
  const found = state.promoCodes.find((p) => p.code.toUpperCase() === code);
  return evaluatePromoCode(found, subtotalBDT);
}

export function mockSavePromoCode(
  promo: Omit<PromoCode, 'id' | 'usedCount'> & { id?: string; usedCount?: number }
): PromoCode {
  const state = readPersistedState();
  const id = promo.id || makeMockId('code', promo.code);
  const cleanCode = promo.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
  if (!cleanCode) {
    throw new Error('Promo code cannot be empty.');
  }
  const existing = state.promoCodes.find((p) => p.id === id);
  const saved: PromoCode = {
    id,
    code: cleanCode,
    descriptionBn: (promo.descriptionBn || '').trim().slice(0, 240),
    descriptionEn: (promo.descriptionEn || '').trim().slice(0, 240),
    discountPercent: Math.max(1, Math.min(90, Math.round(Number(promo.discountPercent) || 10))),
    minOrderBDT: Math.max(0, Math.round(Number(promo.minOrderBDT) || 0)),
    maxDiscountBDT:
      typeof promo.maxDiscountBDT === 'number' && promo.maxDiscountBDT > 0
        ? Math.round(promo.maxDiscountBDT)
        : undefined,
    startsAt: promo.startsAt || new Date().toISOString(),
    expiresAt: promo.expiresAt || new Date(Date.now() + 30 * 86400_000).toISOString(),
    usageLimit:
      typeof promo.usageLimit === 'number' && promo.usageLimit > 0
        ? Math.round(promo.usageLimit)
        : undefined,
    usedCount: existing ? existing.usedCount : Math.max(0, Math.round(Number(promo.usedCount || 0))),
    isActive: promo.isActive !== false,
    createdAt: existing?.createdAt || new Date().toISOString(),
  };

  const promoCodes = existing
    ? state.promoCodes.map((p) => (p.id === id ? saved : p))
    : [saved, ...state.promoCodes];

  writePersistedState({ ...state, promoCodes });
  return clone(saved);
}

export function mockDeletePromoCode(id: string): void {
  const state = readPersistedState();
  writePersistedState({
    ...state,
    promoCodes: state.promoCodes.filter((p) => p.id !== id),
  });
}

export function mockPlaceOrder(params: {
  customerUid: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  address: string;
  city: string;
  shippingZone: ShippingZone;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  paymentProofDataUrl?: string;
  promoCode?: string;
  notes?: string;
  items: { productId: string; variantId: string; color?: string; quantity: number }[];
  cms?: SiteCMSConfig;
}): Order {
  if (params.items.length === 0 || params.items.length > 50) {
    throw new Error('Shopping bag must contain between 1 and 50 line items.');
  }
  if (
    (params.paymentMethod === 'bkash' ||
      params.paymentMethod === 'nagad' ||
      params.paymentMethod === 'rocket') &&
    (params.paymentReference || '').trim().length < 4
  ) {
    throw new Error('Please enter your Transaction ID or sender number (at least 4 characters).');
  }

  const state = readPersistedState();
  const effectiveCms = params.cms || state.cms;
  const nextProducts = clone(state.products);

  const verifiedItems: Order['items'] = params.items.map((raw) => {
    const qty = Math.max(1, Math.min(20, Math.floor(Number(raw.quantity) || 1)));
    const prod = nextProducts.find((p) => p.id === raw.productId && p.isActive);
    if (!prod) {
      throw new Error('One or more selected products are no longer available.');
    }
    const variant = prod.variants.find((v) => v.id === raw.variantId);
    if (!variant) {
      throw new Error(`Invalid variation selected for ${prod.titleEn}.`);
    }

    const reqColor =
      typeof raw.color === 'string' && !isColorNotApplicable(raw.color)
        ? raw.color.trim()
        : undefined;

    let resolvedColor: string | undefined;
    let resolvedColorBn: string | undefined;
    let resolvedColorHex: string | undefined;

    const colorOpts = getProductColorOptions(prod, state.categories);
    if (variant.color && !isColorNotApplicable(variant.color)) {
      if (reqColor && variant.color.trim().toLowerCase() !== reqColor.toLowerCase()) {
        throw new Error(`Selected color "${reqColor}" does not match variation "${variant.color}".`);
      }
      resolvedColor = variant.color.trim();
      const opt = colorOpts.find((o) => o.name.toLowerCase() === resolvedColor!.toLowerCase());
      resolvedColorBn = variant.colorBn || opt?.nameBn;
      resolvedColorHex = variant.colorHex || opt?.hex || resolveColorHex(resolvedColor);
    } else if (reqColor) {
      const opt = colorOpts.find((o) => o.name.toLowerCase() === reqColor.toLowerCase());
      if (!opt) {
        throw new Error(`Invalid color "${reqColor}" selected for ${prod.titleEn}.`);
      }
      resolvedColor = opt.name;
      resolvedColorBn = opt.nameBn;
      resolvedColorHex = opt.hex || resolveColorHex(opt.name);
    }

    if (variant.stock < qty) {
      throw new Error(`Insufficient stock for ${prod.titleEn} (${variant.labelEn}).`);
    }
    variant.stock -= qty;
    return {
      productId: prod.id,
      variantId: variant.id,
      titleBn: prod.titleBn,
      titleEn: prod.titleEn,
      variantLabel: variant.labelEn,
      ...(resolvedColor ? { color: resolvedColor } : {}),
      ...(resolvedColorBn ? { colorBn: resolvedColorBn } : {}),
      ...(resolvedColorHex ? { colorHex: resolvedColorHex } : {}),
      ...(variant.size ? { size: variant.size } : {}),
      sku: variant.sku,
      unitPriceBDT: Math.max(1, prod.priceBDT + (variant.priceDeltaBDT || 0)),
      quantity: qty,
    };
  });

  const rawSubtotal = verifiedItems.reduce(
    (s, it) => s + it.unitPriceBDT * it.quantity,
    0
  );

  let appliedPromoCode: string | undefined;
  let matchedPromoRecord = null as (typeof state.promoCodes)[number] | null;
  let nextPromoCodes = state.promoCodes;

  if (params.promoCode && params.promoCode.trim()) {
    const cleanCode = params.promoCode.trim().toUpperCase();
    const matchedPromo = state.promoCodes.find((p) => p.code.toUpperCase() === cleanCode);
    const evalResult = evaluatePromoCode(matchedPromo, rawSubtotal);
    if (!evalResult.valid) {
      throw new Error(evalResult.messageEn);
    }
    appliedPromoCode = evalResult.code;
    matchedPromoRecord = matchedPromo || null;
    nextPromoCodes = state.promoCodes.map((p) =>
      p.code.toUpperCase() === cleanCode ? { ...p, usedCount: p.usedCount + 1 } : p
    );
  }

  const discountBreakdown = computeOrderDiscounts({
    items: verifiedItems.map((it) => {
      const prod = nextProducts.find((p) => p.id === it.productId);
      return {
        productId: it.productId,
        categoryId: prod?.categoryId || '',
        subcategoryId: prod?.subcategoryId || null,
        unitPriceBDT: it.unitPriceBDT,
        quantity: it.quantity,
        isOfferItem: Boolean(prod?.inOfferPage),
      };
    }),
    discountSettings: effectiveCms.discountSettings,
    promo: matchedPromoRecord,
  });
  const discountBDT = discountBreakdown.totalDiscountBDT;

  const totals = calculateCartTotals(
    verifiedItems,
    params.shippingZone,
    effectiveCms.freeShippingThreshold,
    effectiveCms.dhakaDeliveryFee,
    effectiveCms.outsideDhakaDeliveryFee,
    discountBDT,
    effectiveCms.subDhakaDeliveryFee ?? 100
  );

  const orderId = makeMockId('ord');
  let orderNumber = `DP-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
  while (state.orderTracking[orderNumber]) {
    orderNumber = `DP-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
  }

  const methodSetting = effectiveCms.paymentConfig.methods?.[params.paymentMethod];
  let paymentVerificationStatus: PaymentVerificationStatus = 'pending_cod';
  if (
    params.paymentMethod === 'bkash' ||
    params.paymentMethod === 'nagad' ||
    params.paymentMethod === 'rocket'
  ) {
    paymentVerificationStatus = 'manual_unverified';
  } else if (params.paymentMethod === 'card') {
    paymentVerificationStatus =
      methodSetting?.apiConnectionStatus === 'configured'
        ? 'manual_unverified'
        : 'gateway_not_integrated';
  }

  const isMfsPayment =
    params.paymentMethod === 'bkash' ||
    params.paymentMethod === 'nagad' ||
    params.paymentMethod === 'rocket';
  const attachedProofUrl =
    isMfsPayment &&
    typeof params.paymentProofDataUrl === 'string' &&
    params.paymentProofDataUrl.startsWith('data:image/')
      ? params.paymentProofDataUrl
      : undefined;

  const createdAt = new Date().toISOString();
  const order: Order = {
    id: orderId,
    orderNumber,
    customerUid: params.customerUid || null,
    customerName: params.customerName.trim().slice(0, 120),
    customerPhone:
      normalizeBdPhone(params.customerPhone) || params.customerPhone.trim().slice(0, 32),
    customerEmail: params.customerEmail?.trim().slice(0, 160) || undefined,
    address: params.address.trim().slice(0, 400),
    city: params.city.trim().slice(0, 80),
    shippingZone: params.shippingZone,
    items: verifiedItems,
    subtotalBDT: totals.subtotalBDT,
    discountBDT: totals.discountBDT,
    promoCode: appliedPromoCode,
    deliveryFeeBDT: totals.deliveryFeeBDT,
    totalBDT: totals.totalBDT,
    paymentMethod: params.paymentMethod,
    paymentReference: params.paymentReference?.trim().slice(0, 120) || undefined,
    paymentProofPath: attachedProofUrl ? `mock-proof://${orderNumber}` : undefined,
    paymentVerificationStatus,
    status: 'pending',
    notes: params.notes?.trim().slice(0, 500) || undefined,
    createdAt,
  };

  const summary: OrderTrackingSummary = {
    orderNumber,
    status: 'pending',
    paymentMethod: params.paymentMethod,
    paymentVerificationStatus,
    city: order.city,
    itemCount: totals.itemCount,
    items: verifiedItems.map((it) => ({
      titleBn: it.titleBn,
      titleEn: it.titleEn,
      variantLabel: it.variantLabel,
      ...(it.color ? { color: it.color, colorHex: it.colorHex } : {}),
      ...(it.size ? { size: it.size } : {}),
      quantity: it.quantity,
    })),
    subtotalBDT: totals.subtotalBDT,
    discountBDT: totals.discountBDT,
    promoCode: appliedPromoCode,
    deliveryFeeBDT: totals.deliveryFeeBDT,
    totalBDT: totals.totalBDT,
    createdAt,
  };

  const nextProofs = attachedProofUrl
    ? { ...(state.paymentProofs || {}), [orderNumber]: attachedProofUrl }
    : state.paymentProofs || {};

  writePersistedState({
    ...state,
    products: nextProducts,
    promoCodes: nextPromoCodes,
    orders: [order, ...state.orders],
    orderTracking: {
      ...state.orderTracking,
      [orderNumber]: summary,
    },
    paymentProofs: nextProofs,
  });

  return clone(order);
}

export function mockGetPaymentProofDataUrl(orderNumber: string): string | null {
  assertMockStoreAllowed();
  const clean = orderNumber.trim().toUpperCase();
  const state = readPersistedState();
  return state.paymentProofs?.[clean] || null;
}

export function mockTrackOrder(orderNumber: string): OrderTrackingSummary | null {
  const clean = orderNumber.trim().toUpperCase();
  if (!/^(?:DP|FC)-[0-9]{4}-[0-9]{4,8}$/.test(clean)) return null;
  const state = readPersistedState();
  const found = state.orderTracking[clean];
  return found ? clone(found) : null;
}

export function mockGetWishlist(uid: string): string[] {
  const state = readPersistedState();
  return clone(state.wishlists[uid] || []);
}

export function mockSaveWishlist(uid: string, productIds: string[]): string[] {
  const state = readPersistedState();
  const clean = Array.from(new Set(productIds.filter(Boolean)));
  writePersistedState({
    ...state,
    wishlists: {
      ...state.wishlists,
      [uid]: clean,
    },
  });
  return clean;
}

export function mockMergeWishlist(uid: string, guestIds: string[]): string[] {
  const current = mockGetWishlist(uid);
  const merged = Array.from(new Set([...current, ...guestIds.filter(Boolean)]));
  return mockSaveWishlist(uid, merged);
}

export function mockCreateSupportTicket(params: {
  id?: string;
  source: 'agent_b' | 'contact_form' | 'wholesale_inquiry';
  customerUid?: string | null;
  customerName: string;
  customerContact: string;
  orderNumber?: string;
  question: string;
  agentReplySummary?: string;
}): string {
  const state = readPersistedState();
  const ticketId = params.id || makeMockId('tkt');
  const existing = state.supportTickets.find((t) => t.id === ticketId);
  if (existing) return ticketId;

  const ticket: SupportTicket = {
    id: ticketId,
    source: params.source,
    customerUid: params.customerUid || null,
    customerName: params.customerName.trim().slice(0, 120) || 'Store Visitor',
    customerContact: params.customerContact.trim().slice(0, 160),
    orderNumber: params.orderNumber ? params.orderNumber.trim().slice(0, 40) : undefined,
    question: params.question.trim().slice(0, 2000),
    agentReplySummary: params.agentReplySummary
      ? params.agentReplySummary.trim().slice(0, 2000)
      : undefined,
    status: 'open',
    createdAt: new Date().toISOString(),
  };

  writePersistedState({
    ...state,
    supportTickets: [ticket, ...state.supportTickets],
  });
  return ticketId;
}

export function mockUpsertCustomer(params: {
  uid: string;
  displayName?: string | null;
  email?: string | null;
}): CustomerPublic {
  const state = readPersistedState();
  const existing = state.customers.find((c) => c.uid === params.uid || c.id === params.uid);
  if (existing) return clone(existing);

  const created: CustomerPublic = {
    id: params.uid,
    uid: params.uid,
    name: (params.displayName || params.email?.split('@')[0] || 'DP Fashion Client').slice(0, 120),
    email: (params.email || '').slice(0, 160),
    phone: '',
    defaultAddress: '',
    defaultCity: 'Dhaka',
    createdAt: new Date().toISOString(),
  };

  writePersistedState({
    ...state,
    customers: [created, ...state.customers],
  });
  return clone(created);
}

export function mockUpdateCustomer(
  uid: string,
  patch: { name: string; phone: string; defaultAddress: string; defaultCity: string }
): CustomerPublic | null {
  const state = readPersistedState();
  let updated: CustomerPublic | null = null;
  const customers = state.customers.map((c) => {
    if (c.uid !== uid && c.id !== uid) return c;
    updated = {
      ...c,
      name: patch.name.trim().slice(0, 120) || c.name,
      phone: normalizeBdPhone(patch.phone) || patch.phone.trim().slice(0, 32),
      defaultAddress: patch.defaultAddress.trim().slice(0, 400),
      defaultCity: patch.defaultCity.trim().slice(0, 80) || 'Dhaka',
    };
    return updated;
  });

  if (updated) {
    writePersistedState({ ...state, customers });
  }
  return updated ? clone(updated) : null;
}

export function mockGetCustomerOrders(uid: string): Order[] {
  const state = readPersistedState();
  return clone(
    state.orders
      .filter((o) => o.customerUid === uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  );
}

export function mockSaveCms(
  cms: SiteCMSConfig,
  trackingPublic?: Partial<TrackingConfig>,
  versionMeta?: { label?: string; savedBy?: string }
): CmsVersionEntry[] {
  const state = readPersistedState();
  const entry: CmsVersionEntry = {
    id: makeMockId('ver'),
    label: versionMeta?.label || `Published Snapshot (${new Date().toLocaleTimeString()})`,
    savedAt: new Date().toISOString(),
    savedBy: versionMeta?.savedBy || 'DP Fashion Admin',
    cms: clone(cms),
  };
  const nextVersions = [entry, ...state.cmsVersions].slice(0, 15);
  writePersistedState({
    ...state,
    cms: clone(cms),
    cmsVersions: nextVersions,
    tracking: trackingPublic ? { ...state.tracking, ...trackingPublic } : state.tracking,
  });
  return clone(nextVersions);
}

export function mockSaveIntegrations(params: {
  tracking: TrackingConfig;
  agentConfig: AgentPlatformConfig;
  cms: SiteCMSConfig;
}): void {
  const state = readPersistedState();
  writePersistedState({
    ...state,
    cms: clone(params.cms),
    tracking: clone(params.tracking),
    agentConfig: clone(params.agentConfig),
  });
}

export function mockSaveCategory(cat: Omit<Category, 'id'> & { id?: string }): Category {
  const state = readPersistedState();
  const id = cat.id || makeMockId('cat', cat.nameEn);
  const slug =
    (cat.slug || cat.nameEn)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || id;

  const saved: Category = {
    id,
    slug,
    parentId: cat.parentId || null,
    level: typeof cat.level === 'number' ? cat.level : cat.parentId ? 1 : 0,
    nameBn: cat.nameBn.trim().slice(0, 140),
    nameEn: cat.nameEn.trim().slice(0, 140),
    descriptionBn: (cat.descriptionBn || '').trim().slice(0, 600),
    descriptionEn: (cat.descriptionEn || '').trim().slice(0, 600),
    imageUrl: cat.imageUrl || '/src/assets/images/dp_georgette_embroidery_1796980745198.jpg',
    sortOrder: Number(cat.sortOrder) || 10,
    isActive: cat.isActive !== false,
    isCore: Boolean(cat.isCore),
  };

  const exists = state.categories.some((c) => c.id === id);
  const categories = exists
    ? state.categories.map((c) => (c.id === id ? saved : c))
    : [...state.categories, saved];

  writePersistedState({
    ...state,
    categories: categories.sort((a, b) => a.sortOrder - b.sortOrder),
  });
  return clone(saved);
}

export function mockDeleteCategory(categoryId: string): void {
  const state = readPersistedState();
  const target = state.categories.find((c) => c.id === categoryId);
  if (target?.isCore) {
    throw new Error('Core DP Fashion categories cannot be deleted.');
  }
  const hasChildren = state.categories.some((c) => c.parentId === categoryId);
  if (hasChildren) {
    throw new Error('Please delete or reassign child subcategories before deleting this category.');
  }
  writePersistedState({
    ...state,
    categories: state.categories.filter((c) => c.id !== categoryId),
  });
}

export function mockSaveProduct(prod: Omit<Product, 'id'> & { id?: string }): Product {
  const state = readPersistedState();
  const id = prod.id || makeMockId('prod', prod.titleEn);
  const slug =
    (prod.slug || prod.titleEn)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || id;

  const variants =
    Array.isArray(prod.variants) && prod.variants.length > 0
      ? prod.variants.slice(0, 30)
      : [
          {
            id: makeMockId('v', 'std'),
            labelBn: 'স্ট্যান্ডার্ড',
            labelEn: 'Standard',
            sku: `${prod.sku || 'FC'}-STD`,
            stock: 10,
          },
        ];

  const images =
    Array.isArray(prod.images) && prod.images.length > 0
      ? prod.images.slice(0, 10)
      : ['/src/assets/images/dp_georgette_embroidery_1796980745198.jpg'];

  const colorOptions: ProductColorOption[] | undefined = (
    Array.isArray(prod.colorOptions) ? prod.colorOptions : []
  )
    .map((c) => ({
      name: (c.name || '').trim().slice(0, 60),
      ...(c.nameBn?.trim() ? { nameBn: c.nameBn.trim().slice(0, 80) } : {}),
      ...(c.hex?.trim() ? { hex: c.hex.trim().slice(0, 16) } : {}),
      images: Array.isArray(c.images) ? c.images.filter(Boolean).slice(0, 8) : [],
    }))
    .filter((c) => !isColorNotApplicable(c.name))
    .slice(0, 20);

  const mergedColors = Array.from(
    new Set([
      ...(colorOptions?.map((c) => c.name) || []),
      ...(Array.isArray(prod.colors)
        ? prod.colors.map((c) => c.trim()).filter((c) => !isColorNotApplicable(c))
        : []),
    ])
  ).slice(0, 20);

  const saved: Product = {
    ...prod,
    id,
    slug,
    subcategoryId: prod.subcategoryId || undefined,
    titleBn: prod.titleBn.trim().slice(0, 200),
    titleEn: prod.titleEn.trim().slice(0, 200),
    subtitleBn: (prod.subtitleBn || '').trim().slice(0, 300),
    subtitleEn: (prod.subtitleEn || '').trim().slice(0, 300),
    descriptionBn: (prod.descriptionBn || '').trim().slice(0, 3000),
    descriptionEn: (prod.descriptionEn || '').trim().slice(0, 3000),
    seoTitle: (prod.seoTitle || '').trim().slice(0, 180),
    seoDescription: (prod.seoDescription || '').trim().slice(0, 360),
    tags: Array.isArray(prod.tags) ? prod.tags.slice(0, 20) : [],
    sizes: Array.isArray(prod.sizes) ? prod.sizes.slice(0, 20) : undefined,
    colors: mergedColors && mergedColors.length > 0 ? mergedColors : undefined,
    colorOptions: colorOptions && colorOptions.length > 0 ? colorOptions : undefined,
    sku: (prod.sku || `DP-${Date.now().toString().slice(-4)}`).trim().slice(0, 64),
    priceBDT: Math.max(1, Number(prod.priceBDT)),
    compareAtPriceBDT: prod.compareAtPriceBDT ? Number(prod.compareAtPriceBDT) : undefined,
    images,
    variants: variants.map((v) => {
      const next = { ...v, stock: Math.max(0, Math.floor(Number(v.stock) || 0)) };
      if (next.color && isColorNotApplicable(next.color)) {
        delete next.color;
        delete next.colorBn;
        delete next.colorHex;
      }
      return next;
    }),
    featured: prod.featured !== false,
    isActive: prod.isActive !== false,
    createdAt: prod.createdAt || new Date().toISOString(),
  };

  const exists = state.products.some((p) => p.id === id);
  const products = exists
    ? state.products.map((p) => (p.id === id ? saved : p))
    : [saved, ...state.products];

  writePersistedState({ ...state, products });
  return clone(saved);
}

export function mockDeleteProduct(productId: string): void {
  const state = readPersistedState();
  writePersistedState({
    ...state,
    products: state.products.filter((p) => p.id !== productId),
  });
}

export interface MockRiskFlagRecord {
  customerKey: string;
  flag: 'none' | 'yellow' | 'red' | 'green';
  note: string;
  returnCount: number;
  lastReturnAt: string | null;
  accountId: string | null;
  updatedAt: string;
}

export function mockRecordCustomerReturnRisk(
  customerKey: string,
  returnedAt = new Date().toISOString()
): MockRiskFlagRecord {
  const state = readPersistedState();
  const key = customerKey.trim().toLowerCase();
  const map = { ...(state.riskFlags || {}) };
  const prev = map[key];
  const nextCount = (prev?.returnCount || 0) + 1;
  let nextFlag: MockRiskFlagRecord['flag'] = prev?.flag || 'none';
  if (nextFlag !== 'red' && nextFlag !== 'green' && nextCount >= 2) {
    nextFlag = 'yellow';
  }
  const updated: MockRiskFlagRecord = {
    customerKey: key,
    flag: nextFlag,
    note: prev?.note || 'Auto-tracked courier return',
    returnCount: nextCount,
    lastReturnAt: returnedAt,
    accountId: prev?.accountId ?? null,
    updatedAt: new Date().toISOString(),
  };
  map[key] = updated;
  writePersistedState({ ...state, riskFlags: map });
  return updated;
}

export function mockSetCustomerRiskFlag(
  customerKey: string,
  flag: 'none' | 'yellow' | 'red' | 'green',
  note = ''
): MockRiskFlagRecord {
  const state = readPersistedState();
  const key = customerKey.trim().toLowerCase();
  const map = { ...(state.riskFlags || {}) };
  const prev = map[key];
  const updated: MockRiskFlagRecord = {
    customerKey: key,
    flag,
    note,
    returnCount: prev?.returnCount || 0,
    lastReturnAt: prev?.lastReturnAt ?? null,
    accountId: prev?.accountId ?? null,
    updatedAt: new Date().toISOString(),
  };
  map[key] = updated;
  writePersistedState({ ...state, riskFlags: map });
  return updated;
}

export function mockUpdateOrderStatus(params: {
  orderId: string;
  orderNumber: string;
  status?: OrderStatus;
  paymentVerificationStatus?: PaymentVerificationStatus;
  paymentRejectionReason?: string;
}): void {
  const state = readPersistedState();
  const target = state.orders.find((o) => o.id === params.orderId);
  if (target) {
    if (params.status && !canTransitionOrderStatus(target.status, params.status)) {
      throw new Error(
        `Invalid order transition: ${target.status} -> ${params.status}. Allowed: ${ALLOWED_ORDER_TRANSITIONS[target.status].join(', ')}.`
      );
    }
    const effectiveVerification =
      params.paymentVerificationStatus ||
      (params.status === 'settled' && target.paymentVerificationStatus === 'pending_cod'
        ? 'verified'
        : target.paymentVerificationStatus || 'pending_cod');
    const isPrepaid =
      target.paymentMethod === 'bkash' ||
      target.paymentMethod === 'nagad' ||
      target.paymentMethod === 'rocket' ||
      target.paymentMethod === 'card';
    if (
      (params.status === 'shipped' || params.status === 'delivered') &&
      isPrepaid &&
      effectiveVerification !== 'verified'
    ) {
      throw new Error(
        `Manual MFS or online card orders (${target.paymentMethod.toUpperCase()}) must be marked Verified Paid before shipping or delivery.`
      );
    }
  }

  const nowIso = new Date().toISOString();
  const cleanReason =
    typeof params.paymentRejectionReason === 'string'
      ? params.paymentRejectionReason.trim().slice(0, 300)
      : undefined;

  let nextProducts = state.products;
  let shouldRecordReturnKey: string | null = null;
  let finalVerStatus: PaymentVerificationStatus | undefined = params.paymentVerificationStatus;

  const orders = state.orders.map((o) => {
    if (o.id !== params.orderId) return o;
    const prevStatus = o.status;
    const auditUpdates: Partial<Order> = {};

    if (params.status === 'delivered') {
      auditUpdates.deliveredAt = o.deliveredAt || nowIso;
    } else if (params.status === 'settled') {
      auditUpdates.deliveredAt = o.deliveredAt || nowIso;
      auditUpdates.settledAt = o.settledAt || nowIso;
      if (o.paymentVerificationStatus === 'pending_cod' && !params.paymentVerificationStatus) {
        finalVerStatus = 'verified';
        auditUpdates.paymentVerificationStatus = 'verified';
        if (!o.paidAt) auditUpdates.paidAt = nowIso;
        auditUpdates.paymentVerifiedBy = 'demo-admin@dpfashion.test';
        auditUpdates.paymentVerifiedAt = nowIso;
      }
    } else if (params.status === 'returned_to_sender') {
      auditUpdates.returnedAt = o.returnedAt || nowIso;
      if (prevStatus !== 'returned_to_sender') {
        shouldRecordReturnKey =
          normalizeBdPhone(o.customerPhone || '') ||
          (o.customerEmail || '').trim().toLowerCase() ||
          null;
      }
    }

    // Idempotent stock restoration on first transition into cancelled or returned_to_sender
    const shouldRestore =
      !o.stockRestoredAt &&
      ((params.status === 'cancelled' && prevStatus !== 'cancelled') ||
        (params.status === 'returned_to_sender' &&
          (prevStatus === 'confirmed' || prevStatus === 'shipped' || prevStatus === 'delivered')));

    if (shouldRestore) {
      nextProducts = nextProducts.map((p) => {
        const matchedItems = o.items.filter((it) => it.productId === p.id);
        if (matchedItems.length === 0) return p;
        return {
          ...p,
          variants: p.variants.map((v) => {
            const qtyToAdd = matchedItems
              .filter((it) => it.variantId === v.id)
              .reduce((s, it) => s + Math.max(0, Math.floor(it.quantity)), 0);
            return qtyToAdd > 0 ? { ...v, stock: v.stock + qtyToAdd } : v;
          }),
        };
      });
      auditUpdates.stockRestoredAt = nowIso;
    }

    if (params.paymentVerificationStatus === 'verified') {
      auditUpdates.paymentVerifiedBy = 'demo-admin@dpfashion.test';
      auditUpdates.paymentVerifiedAt = nowIso;
      auditUpdates.paymentRejectionReason = undefined;
      if (!o.paidAt) auditUpdates.paidAt = nowIso;
    } else if (params.paymentVerificationStatus === 'failed') {
      auditUpdates.paymentVerifiedBy = 'demo-admin@dpfashion.test';
      auditUpdates.paymentVerifiedAt = nowIso;
      if (cleanReason !== undefined) {
        auditUpdates.paymentRejectionReason = cleanReason || undefined;
      }
    } else if (cleanReason !== undefined) {
      auditUpdates.paymentRejectionReason = cleanReason || undefined;
    }
    return {
      ...o,
      ...(params.status ? { status: params.status } : {}),
      ...(params.paymentVerificationStatus
        ? { paymentVerificationStatus: params.paymentVerificationStatus }
        : {}),
      ...auditUpdates,
    };
  });

  const existingSummary = state.orderTracking[params.orderNumber];
  const nextTracking = existingSummary
    ? {
        ...state.orderTracking,
        [params.orderNumber]: {
          ...existingSummary,
          ...(params.status ? { status: params.status } : {}),
          ...(finalVerStatus
            ? { paymentVerificationStatus: finalVerStatus }
            : {}),
        },
      }
    : state.orderTracking;

  writePersistedState({ ...state, products: nextProducts, orders, orderTracking: nextTracking });
  if (shouldRecordReturnKey) {
    mockRecordCustomerReturnRisk(shouldRecordReturnKey, nowIso);
  }
}

export function mockUpdateTicketStatus(ticketId: string, status: SupportTicket['status']): void {
  const state = readPersistedState();
  const supportTickets = state.supportTickets.map((t) =>
    t.id === ticketId ? { ...t, status } : t
  );
  writePersistedState({ ...state, supportTickets });
}

export function mockSavePromo(promo: Omit<PromoPage, 'id'> & { id?: string }): PromoPage {
  const state = readPersistedState();
  const id = promo.id || makeMockId('promo', promo.titleEn);
  const slug =
    (promo.slug || promo.titleEn)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || id;

  const saved: PromoPage = {
    ...promo,
    id,
    slug,
    titleBn: promo.titleBn.trim().slice(0, 200),
    titleEn: promo.titleEn.trim().slice(0, 200),
    eyebrowBn: (promo.eyebrowBn || 'বিশেষ প্রমোশনাল অফার').slice(0, 160),
    eyebrowEn: (promo.eyebrowEn || 'Exclusive Campaign Offer').slice(0, 160),
    subtitleBn: (promo.subtitleBn || '').slice(0, 500),
    subtitleEn: (promo.subtitleEn || '').slice(0, 500),
    offerPriceBDT: Math.max(1, Number(promo.offerPriceBDT) || 3500),
    benefitsBn: (promo.benefitsBn || []).slice(0, 10),
    benefitsEn: (promo.benefitsEn || []).slice(0, 10),
    heroImageUrl: promo.heroImageUrl || '/src/assets/images/dp_georgette_embroidery_1796980745198.jpg',
    isPublished: promo.isPublished !== false,
  };

  const exists = state.promoPages.some((p) => p.id === id);
  const promoPages = exists
    ? state.promoPages.map((p) => (p.id === id ? saved : p))
    : [...state.promoPages, saved];

  writePersistedState({ ...state, promoPages });
  return clone(saved);
}

export function mockDeletePromo(promoId: string): void {
  const state = readPersistedState();
  writePersistedState({
    ...state,
    promoPages: state.promoPages.filter((p) => p.id !== promoId),
  });
}

export function mockRecordAnalyticsEvent(evt: Omit<AnalyticsEventRecord, 'id' | 'createdAt'>): void {
  const state = readPersistedState();
  const next: AnalyticsEventRecord = {
    id: makeMockId('an'),
    visitorId: evt.visitorId,
    sessionId: evt.sessionId,
    eventType: evt.eventType,
    path: evt.path,
    createdAt: new Date().toISOString(),
  };
  const updated = [next, ...state.analyticsEvents].slice(0, 1000);
  writePersistedState({ ...state, analyticsEvents: updated });
}

export function mockGetAnalyticsSummary(): AnalyticsTrafficSummary {
  const state = readPersistedState();
  const events = state.analyticsEvents;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayMs = todayStart.getTime();

  const totalVisitors = new Set(events.map((e) => e.visitorId)).size;
  const totalSessions = new Set(events.map((e) => e.sessionId)).size;
  const totalPageViews = events.filter((e) => e.eventType === 'page_view').length;

  const todayEvents = events.filter((e) => Date.parse(e.createdAt) >= todayMs);
  const todayVisitors = new Set(todayEvents.map((e) => e.visitorId)).size;
  const todaySessions = new Set(todayEvents.map((e) => e.sessionId)).size;
  const todayPageViews = todayEvents.filter((e) => e.eventType === 'page_view').length;

  return {
    totalVisitors,
    totalSessions,
    totalPageViews,
    todayVisitors,
    todaySessions,
    todayPageViews,
  };
}

export interface AgentACommandPlan {
  commandType: string;
  summary: string;
  targetProductId?: string;
  targetVariantId?: string;
  categoryId?: string;
  titleBn?: string;
  titleEn?: string;
  priceBDT?: number;
  stock?: number;
  featured?: boolean;
  seoTitle?: string;
  seoDescription?: string;
  tags?: string[];
  nameEn?: string;
  nameBn?: string;
  parentId?: string;
  dhakaDeliveryFee?: number;
  subDhakaDeliveryFee?: number;
  outsideDhakaDeliveryFee?: number;
  freeShippingThreshold?: number;
  announcementBn?: string;
  announcementEn?: string;
  orderNumber?: string;
  status?: string;
}

export function mockApplyAgentACommand(plan: AgentACommandPlan): {
  executed: boolean;
  affectedProductId?: string;
} {
  const state = readPersistedState();
  if (plan.commandType === 'create_category' && plan.nameEn) {
    mockSaveCategory({
      slug: '',
      parentId: plan.parentId || null,
      level: plan.parentId ? 1 : 0,
      nameEn: plan.nameEn,
      nameBn: plan.nameBn || plan.nameEn,
      descriptionBn: '',
      descriptionEn: '',
      imageUrl: '/src/assets/images/dp_georgette_embroidery_1796980745198.jpg',
      sortOrder: 20,
      isActive: true,
    });
    return { executed: true };
  }

  if (plan.commandType === 'update_cms_delivery' || plan.commandType === 'update_cms_announcement') {
    const nextCms = clone(state.cms);
    if (plan.commandType === 'update_cms_delivery') {
      if (typeof plan.dhakaDeliveryFee === 'number' && plan.dhakaDeliveryFee >= 0) {
        nextCms.dhakaDeliveryFee = Math.round(plan.dhakaDeliveryFee);
      }
      if (typeof plan.subDhakaDeliveryFee === 'number' && plan.subDhakaDeliveryFee >= 0) {
        nextCms.subDhakaDeliveryFee = Math.round(plan.subDhakaDeliveryFee);
      }
      if (typeof plan.outsideDhakaDeliveryFee === 'number' && plan.outsideDhakaDeliveryFee >= 0) {
        nextCms.outsideDhakaDeliveryFee = Math.round(plan.outsideDhakaDeliveryFee);
      }
      if (typeof plan.freeShippingThreshold === 'number' && plan.freeShippingThreshold >= 0) {
        nextCms.freeShippingThreshold = Math.round(plan.freeShippingThreshold);
      }
    } else {
      if (typeof plan.announcementBn === 'string') {
        nextCms.announcementBn = plan.announcementBn.trim().slice(0, 240);
      }
      if (typeof plan.announcementEn === 'string') {
        nextCms.announcementEn = plan.announcementEn.trim().slice(0, 240);
      }
    }
    mockSaveCms(nextCms);
    return { executed: true };
  }

  if (plan.commandType === 'update_order_status' && plan.orderNumber && plan.status) {
    const ord = state.orders.find(
      (o) => o.orderNumber.toUpperCase() === plan.orderNumber!.trim().toUpperCase()
    );
    if (!ord) return { executed: false };
    mockUpdateOrderStatus({
      orderId: ord.id,
      orderNumber: ord.orderNumber,
      status: plan.status as OrderStatus,
    });
    return { executed: true };
  }

  if (plan.commandType === 'create_product' && plan.titleEn && plan.priceBDT) {
    const created = mockSaveProduct({
      categoryId: plan.categoryId || state.categories[0]?.id || 'cat-georgette',
      slug: '',
      titleBn: plan.titleBn || plan.titleEn,
      titleEn: plan.titleEn,
      subtitleBn: 'এজেন্ট A দ্বারা যুক্ত',
      subtitleEn: 'Added via Agent A CMS Console',
      descriptionBn: 'DP Fashion নিজস্ব কারখানার সংস্করণ।',
      descriptionEn: 'DP Fashion factory-direct edition.',
      sku: `DP-AG-${Date.now().toString().slice(-4)}`,
      priceBDT: Math.round(plan.priceBDT),
      images: ['/src/assets/images/dp_georgette_embroidery_1796980745198.jpg'],
      variants: [
        {
          id: `v-${Date.now().toString(36)}`,
          labelBn: 'স্ট্যান্ডার্ড',
          labelEn: 'Standard',
          sku: `DP-AG-STD`,
          stock: Math.max(0, Math.floor(Number(plan.stock ?? 10))),
        },
      ],
      featured: plan.featured !== false,
      isActive: false,
    });
    return { executed: true, affectedProductId: created.id };
  }

  if (!plan.targetProductId) return { executed: false };
  const target = state.products.find((p) => p.id === plan.targetProductId);
  if (!target) return { executed: false };

  if (plan.commandType === 'delete_product') {
    mockDeleteProduct(target.id);
    return { executed: true, affectedProductId: target.id };
  }

  const next = clone(target);
  if (plan.commandType === 'update_price' && typeof plan.priceBDT === 'number' && plan.priceBDT > 0) {
    next.priceBDT = Math.round(plan.priceBDT);
  } else if (plan.commandType === 'toggle_featured') {
    next.featured = Boolean(plan.featured);
  } else if (plan.commandType === 'update_seo') {
    if (plan.seoTitle) next.seoTitle = plan.seoTitle;
    if (plan.seoDescription) next.seoDescription = plan.seoDescription;
    if (Array.isArray(plan.tags)) next.tags = plan.tags;
  } else if (plan.commandType === 'update_stock' && typeof plan.stock === 'number') {
    const varId = plan.targetVariantId || next.variants[0]?.id;
    next.variants = next.variants.map((v) =>
      v.id === varId ? { ...v, stock: Math.max(0, Math.floor(plan.stock!)) } : v
    );
  } else {
    return { executed: false };
  }

  mockSaveProduct(next);
  return { executed: true, affectedProductId: target.id };
}

export function mockGetAdminAccounts(): AdminAccountRecord[] {
  return clone(readPersistedState().adminAccounts);
}

export function mockGetAdminRole(uid: string): AdminRole | null {
  const found = readPersistedState().adminAccounts.find((a) => a.uid === uid);
  return found ? found.role : null;
}

export function mockManageAdminAccount(params: {
  targetUid: string;
  targetEmail: string;
  role: AdminRole;
  action: 'upsert' | 'delete';
}): AdminAccountRecord[] {
  const state = readPersistedState();
  const cleanUid = params.targetUid.trim();
  if (!cleanUid) {
    throw new Error('Target user UUID is required.');
  }
  const superAdmins = state.adminAccounts.filter((a) => a.role === 'super_admin');
  const existing = state.adminAccounts.find((a) => a.uid === cleanUid);

  if (params.action === 'delete') {
    if (existing?.role === 'super_admin' && superAdmins.length <= 1) {
      throw new Error('Cannot remove the last remaining Super Admin.');
    }
    const next = state.adminAccounts.filter((a) => a.uid !== cleanUid);
    writePersistedState({ ...state, adminAccounts: next });
    return clone(next);
  }

  const cleanEmail = params.targetEmail.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('A valid email address is required.');
  }
  if (
    existing?.role === 'super_admin' &&
    params.role !== 'super_admin' &&
    superAdmins.length <= 1
  ) {
    throw new Error('Cannot demote the last remaining Super Admin.');
  }

  const nowIso = new Date().toISOString();
  const nextRecord: AdminAccountRecord = {
    uid: cleanUid,
    email: cleanEmail,
    role: params.role,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };
  const next = existing
    ? state.adminAccounts.map((a) => (a.uid === cleanUid ? nextRecord : a))
    : [...state.adminAccounts, nextRecord];
  writePersistedState({ ...state, adminAccounts: next });
  return clone(next);
}

