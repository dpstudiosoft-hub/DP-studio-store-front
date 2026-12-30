import type { TypographyConfig } from './typography';

export type Language = 'bn' | 'en';

export type PaymentMethod = 'cod' | 'bkash' | 'nagad' | 'rocket' | 'card';
export type ShippingZone = 'dhaka' | 'sub_dhaka' | 'outside_dhaka';
export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'shipped'
  | 'delivered'
  | 'settled'
  | 'returned_to_sender'
  | 'cancelled';

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['pending', 'confirmed', 'shipped', 'cancelled'],
  confirmed: ['confirmed', 'shipped', 'delivered', 'returned_to_sender', 'cancelled'],
  shipped: ['shipped', 'delivered', 'returned_to_sender', 'cancelled'],
  delivered: ['delivered', 'settled', 'returned_to_sender'],
  settled: ['settled'],
  returned_to_sender: ['returned_to_sender'],
  cancelled: ['cancelled'],
};

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  const allowed = ALLOWED_ORDER_TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

export interface OrderStatusCounts {
  pending: number;
  confirmed: number;
  shipped: number;
  delivered: number;
  cancelled: number;
}

export interface OrderHistoryCounts {
  settled: number;
  returned_to_sender: number;
}

export interface DailySettlementSummary {
  day?: string;
  settledCount: number;
  settledAmountBDT: number;
  returnedTodayCount: number;
}
export type PaymentVerificationStatus =
  | 'pending_cod'
  | 'manual_unverified'
  | 'gateway_not_integrated'
  | 'awaiting_gateway'
  | 'verified'
  | 'failed'
  | 'refunded';

export type AdminRole = 'super_admin' | 'admin' | 'manager';

export interface ProductColorOption {
  name: string;
  nameBn?: string;
  hex?: string;
  images?: string[];
}

export interface ProductVariant {
  id: string;
  labelBn: string;
  labelEn: string;
  sku: string;
  stock: number;
  priceDeltaBDT?: number;
  size?: string;
  color?: string;
  colorBn?: string;
  colorHex?: string;
}

export interface Category {
  id: string;
  slug: string;
  parentId?: string | null;
  level?: number;
  nameBn: string;
  nameEn: string;
  descriptionBn: string;
  descriptionEn: string;
  imageUrl: string;
  sortOrder: number;
  isActive: boolean;
  isCore?: boolean;
}

export interface Product {
  id: string;
  categoryId: string;
  subcategoryId?: string;
  slug: string;
  titleBn: string;
  titleEn: string;
  subtitleBn: string;
  subtitleEn: string;
  descriptionBn: string;
  descriptionEn: string;
  fabric?: string;
  fabricBn?: string;
  workType?: string;
  workTypeBn?: string;
  collection?: string;
  collectionBn?: string;
  pieceDetailsEn?: string;
  pieceDetailsBn?: string;
  seoTitle?: string;
  seoDescription?: string;
  tags?: string[];
  sizes?: string[];
  colors?: string[];
  colorOptions?: ProductColorOption[];
  sku: string;
  priceBDT: number;
  compareAtPriceBDT?: number;
  images: string[];
  promoVideoUrl?: string;
  variants: ProductVariant[];
  featured: boolean;
  isActive: boolean;
  inOfferPage?: boolean;
  createdAt?: string;
}

export interface CartItem {
  productId: string;
  variantId: string;
  titleBn: string;
  titleEn: string;
  variantLabelBn: string;
  variantLabelEn: string;
  color?: string;
  colorBn?: string;
  colorHex?: string;
  size?: string;
  imageUrl: string;
  unitPriceBDT: number;
  quantity: number;
  promoPageId?: string;
}

export interface FAQItem {
  id: string;
  questionBn: string;
  questionEn: string;
  answerBn: string;
  answerEn: string;
}

export interface PromoPage {
  id: string;
  slug: string;
  titleBn: string;
  titleEn: string;
  eyebrowBn: string;
  eyebrowEn: string;
  subtitleBn: string;
  subtitleEn: string;
  productId: string;
  offerPriceBDT: number;
  benefitsBn: string[];
  benefitsEn: string[];
  heroImageUrl: string;
  promoVideoCaptionBn: string;
  promoVideoCaptionEn: string;
  isPublished: boolean;
}

export interface PromoCode {
  id: string;
  code: string;
  descriptionBn: string;
  descriptionEn: string;
  discountPercent: number;
  minOrderBDT: number;
  maxDiscountBDT?: number;
  startsAt: string;
  expiresAt: string;
  usageLimit?: number;
  usedCount: number;
  isActive: boolean;
  createdAt?: string;
}

export interface PromoValidationResult {
  valid: boolean;
  code: string;
  discountPercent: number;
  discountBDT: number;
  messageBn: string;
  messageEn: string;
}

export type DiscountStackingMode = 'stack' | 'best_only' | 'category_only' | 'promo_only';

export interface DiscountRule {
  id: string;
  categoryId: string;
  subcategoryId?: string | null;
  labelEn?: string;
  labelBn?: string;
  type: 'percent' | 'fixed';
  value: number;
  minItemSubtotalBDT?: number;
  maxDiscountBDT?: number;
  startsAt?: string;
  expiresAt?: string;
  isActive: boolean;
}

export interface DiscountSettings {
  enabled?: boolean;
  stackingMode: DiscountStackingMode;
  maxTotalDiscountBDT: number; // 0 = uncapped
  applyCategoryToOfferItems?: boolean;
  allowPromoOnOfferItems?: boolean;
  rules: DiscountRule[];
}

export interface LoyaltyTier {
  id?: string;
  nameEn: string;
  nameBn?: string;
  minSpendBDT: number;
  discountPercent: number;
}

export interface LoyaltyProgramSettings {
  enabled: boolean;
  tiers: LoyaltyTier[];
}

export interface OrderDiscountItemInput {
  productId: string;
  categoryId: string;
  subcategoryId?: string | null;
  unitPriceBDT: number;
  quantity: number;
  isOfferItem?: boolean;
}

export interface OrderDiscountBreakdown {
  subtotalBDT: number;
  categoryDiscountBDT: number;
  promoDiscountBDT: number;
  baseTotalDiscountBDT: number;
  loyaltyDiscountPercent: number;
  loyaltyDiscountBDT: number;
  totalDiscountBDT: number;
  discountCapApplied: boolean;
  stackingMode: DiscountStackingMode;
  netSubtotalAfterDiscountBDT: number;
  appliedRuleIds: string[];
}

export interface PaymentMethodSetting {
  enabled: boolean;
  displayNameBn: string;
  displayNameEn: string;
  accountNumber?: string;
  instructionsBn: string;
  instructionsEn: string;
  integrationMode: 'manual' | 'merchant_api';
  apiConnectionStatus: 'manual_only' | 'not_configured' | 'configured';
  environmentMode: 'test' | 'live';
}

export interface PaymentConfig {
  codEnabled: boolean;
  bkashEnabled: boolean;
  bkashNumber: string;
  nagadEnabled: boolean;
  nagadNumber: string;
  rocketEnabled: boolean;
  rocketNumber: string;
  cardEnabled: boolean;
  methods: {
    cod: PaymentMethodSetting;
    bkash: PaymentMethodSetting;
    nagad: PaymentMethodSetting;
    rocket: PaymentMethodSetting;
    card: PaymentMethodSetting;
  };
}

export interface SiteCMSConfig {
  brandNameEn: string;
  brandNameBn: string;
  logoText: string;
  logoImageUrl: string;
  taglineEn?: string;
  taglineBn?: string;
  announcementBn: string;
  announcementEn: string;
  heroTitleBn: string;
  heroTitleEn: string;
  heroSubtitleBn: string;
  heroSubtitleEn: string;
  heroCtaBn: string;
  heroCtaEn: string;
  heroSecondaryCtaBn?: string;
  heroSecondaryCtaEn?: string;
  heroImageUrl: string;
  featuredCategoriesTitleBn?: string;
  featuredCategoriesTitleEn?: string;
  featuredCategoriesSubtitleBn?: string;
  featuredCategoriesSubtitleEn?: string;
  featuredProductsTitleBn?: string;
  featuredProductsTitleEn?: string;
  featuredProductsSubtitleBn?: string;
  featuredProductsSubtitleEn?: string;
  storyEyebrowBn?: string;
  storyEyebrowEn?: string;
  storyTitleBn: string;
  storyTitleEn: string;
  storyBodyBn: string;
  storyBodyEn: string;
  footerTaglineBn?: string;
  footerTaglineEn?: string;
  heroMode?: 'static' | 'slideshow' | 'video';
  heroAmbientEffect?: 'none' | 'rain' | 'glow_blur';
  heroVideoUrl?: string;
  heroShowLogoBadge?: boolean;
  heroSlides?: Array<{
    id: string;
    imageUrl: string;
    captionBn?: string;
    captionEn?: string;
    href?: string;
  }>;
  heroSlideIntervalMs?: number;
  heroOfferBadge?: {
    enabled: boolean;
    imageUrl?: string;
    sizePx?: number;
    textBn?: string;
    textEn?: string;
    bgColor?: string;
    textColor?: string;
    href?: string;
  };
  marqueeItems?: Array<{ id: string; text: string }>;
  layoutVersion?: 'editorial' | 'minimal' | 'atelier';
  typography?: {
    headingFontUrl?: string;
    headingFontFamily?: string;
    bodyFontUrl?: string;
    bodyFontFamily?: string;
  };
  typographyConfig?: TypographyConfig;
  dhakaDeliveryFee: number;
  subDhakaDeliveryFee?: number;
  outsideDhakaDeliveryFee: number;
  freeShippingThreshold: number;
  discountSettings?: DiscountSettings;
  loyaltySettings?: LoyaltyProgramSettings;
  socialLinks: {
    facebookUrl: string;
    instagramUrl: string;
    tiktokUrl?: string;
    whatsappNumber: string;
    messengerUsername: string;
  };
  paymentConfig: PaymentConfig;
  pages: {
    aboutBn: string;
    aboutEn: string;
    aboutVisionTitleBn?: string;
    aboutVisionTitleEn?: string;
    aboutVisionBn?: string;
    aboutVisionEn?: string;
    aboutPassionTitleBn?: string;
    aboutPassionTitleEn?: string;
    aboutPassionBn?: string;
    aboutPassionEn?: string;
    aboutGroupGalleryUrls?: string[];
    aboutShowroomImageUrl?: string;
    aboutShowroomLeftTitleBn?: string;
    aboutShowroomLeftTitleEn?: string;
    aboutShowroomLeftBodyBn?: string;
    aboutShowroomLeftBodyEn?: string;
    aboutShowroomRightTitleBn?: string;
    aboutShowroomRightTitleEn?: string;
    aboutShowroomRightBodyBn?: string;
    aboutShowroomRightBodyEn?: string;
    shippingPolicyBn?: string;
    shippingPolicyEn?: string;
    returnsPolicyBn?: string;
    returnsPolicyEn?: string;
    contactEmail: string;
    contactPhone: string;
    contactAddressBn: string;
    contactAddressEn: string;
    privacyBn: string;
    privacyEn: string;
    termsBn: string;
    termsEn: string;
    faqItems: FAQItem[];
  };
}

export interface CmsVersionEntry {
  id: string;
  label: string;
  savedAt: string;
  savedBy: string;
  cms: SiteCMSConfig;
}

export interface OrderItem {
  productId: string;
  variantId: string;
  titleBn: string;
  titleEn: string;
  variantLabel: string;
  color?: string;
  colorBn?: string;
  colorHex?: string;
  size?: string;
  sku: string;
  unitPriceBDT: number;
  quantity: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  invoiceNumber?: string;
  customerId?: string;
  customerUid?: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  address: string;
  city: string;
  shippingZone: ShippingZone;
  items: OrderItem[];
  subtotalBDT: number;
  discountBDT?: number;
  categoryDiscountBDT?: number;
  promoDiscountBDT?: number;
  loyaltyDiscountBDT?: number;
  loyaltyDiscountPercent?: number;
  discountCapApplied?: boolean;
  promoCode?: string;
  deliveryFeeBDT: number;
  totalBDT: number;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  paymentProofPath?: string;
  paymentVerificationStatus?: PaymentVerificationStatus;
  paymentVerifiedBy?: string;
  paymentVerifiedAt?: string;
  paymentRejectionReason?: string;
  paymentGateway?: string;
  paymentTxId?: string;
  paidAt?: string;
  status: OrderStatus;
  reviewRequired?: boolean;
  reviewReason?: string;
  reviewAction?: string;
  notes?: string;
  deliveredAt?: string;
  settledAt?: string;
  returnedAt?: string;
  archivedAt?: string;
  stockRestoredAt?: string;
  createdAt: string;
}

export interface OrderTrackingSummary {
  orderNumber: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentVerificationStatus: PaymentVerificationStatus;
  city: string;
  itemCount: number;
  items: Array<{
    titleBn: string;
    titleEn: string;
    variantLabel: string;
    color?: string;
    colorHex?: string;
    size?: string;
    quantity: number;
  }>;
  subtotalBDT: number;
  discountBDT?: number;
  promoCode?: string;
  deliveryFeeBDT: number;
  totalBDT: number;
  createdAt: string;
}

export interface CustomerPublic {
  id: string;
  uid?: string;
  name: string;
  email: string;
  phone: string;
  defaultAddress: string;
  defaultCity: string;
  activeLoyaltyDiscountPercent?: number;
  activeLoyaltyTierName?: string;
  loyaltyResetAt?: string | null;
  createdAt: string;
}

export interface AdminAccountRecord {
  uid: string;
  email: string;
  role: AdminRole;
  createdAt?: string;
  updatedAt?: string;
}

export interface SupportTicket {
  id: string;
  source: 'agent_b' | 'contact_form' | 'wholesale_inquiry';
  customerUid?: string | null;
  customerName: string;
  customerContact: string;
  orderNumber?: string;
  question: string;
  agentReplySummary?: string;
  status: 'open' | 'in_progress' | 'resolved';
  createdAt: string;
}

export interface ContactInquiry {
  id: string;
  name: string;
  contact: string;
  message: string;
  status: 'new' | 'reviewed' | 'resolved';
  createdAt: string;
}

export interface TrackingConfig {
  metaBusinessId: string;
  metaPixelId: string;
  metaCapiEnabled: boolean;
  gtmContainerId: string;
  stapeServerUrl: string;
  tiktokPixelId: string;
  tiktokAdsEnabled: boolean;
  ga4MeasurementId: string;
  googleSiteVerification?: string;
}

export interface TrackingEvent {
  id: string;
  eventName: 'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Purchase' | 'Lead';
  platform: 'Meta Pixel + CAPI' | 'GTM / Stape SS' | 'TikTok Events';
  valueBDT?: number;
  orderNumber?: string;
  metadata?: string;
  timestamp: string;
}

export interface AnalyticsEventRecord {
  id: string;
  visitorId: string;
  sessionId: string;
  eventType: 'page_view' | 'session_start';
  path: string;
  createdAt: string;
}

export interface AnalyticsTrafficSummary {
  totalVisitors: number;
  totalSessions: number;
  totalPageViews: number;
  todayVisitors: number;
  todaySessions: number;
  todayPageViews: number;
}

export interface AdminOrderAnalyticsReport {
  totalOrders: number;
  totalRevenue: number;
  todayOrders: number;
  todayPending: number;
  todayConfirmed: number;
  todayShipped?: number;
  todayDelivered?: number;
  todayCancelled?: number;
  todayRevenue: number;
  monthlyOrders: number;
  monthlyPending: number;
  monthlyDelivered: number;
  monthlyRevenue: number;
  inTransitCount: number;
  totalCustomers: number;
  newCustomersInRange: number;
  rangeTotalOrders: number;
  rangeNonCancelledOrders: number;
  rangeRevenue: number;
  rangeDiscounts: number;
  statusBreakdown: Record<OrderStatus, number>;
  dailySeries: Array<{ day: string; orders: number; revenue: number }>;
  topProducts: Array<{
    productId: string;
    titleBn: string;
    titleEn: string;
    units: number;
    revenue: number;
  }>;
}

export interface PagedResult<T> {
  rows: T[];
  total: number;
  page: number;
  limit: number;
}

export interface EmailLogRecord {
  id: string;
  orderNumber?: string;
  template: string;
  recipient: string;
  provider: string;
  status: string;
  providerMessageId?: string;
  attempts: number;
  lastError?: string;
  createdAt: string;
}

export type AIProviderType =
  | 'gemini'
  | 'openai-compatible'
  | 'self-hosted-llm'
  | 'anthropic-compatible'
  | 'custom-webhook';

export interface AIProviderConfig {
  tenantId: string;
  activeProvider: AIProviderType;
  providerDisplayName: string;
  modelName: string;
  baseUrl: string;
  mcpServerUrl?: string;
  envSecretVarName: string;
  timeoutMs: number;
  maxRetries: number;
  dailyRequestLimit: number;
  requestsToday: number;
  tokensUsedToday: number;
  lastUsageDate: string;
  connectionStatus: 'untested' | 'connected' | 'error';
  lastTestedAt?: string;
  lastTestError?: string;
  systemInstructionBn: string;
  systemInstructionEn: string;
  features: {
    autoReply: boolean;
    stockAssistant: boolean;
    imageStudio: boolean;
    promoVideoStudio: boolean;
  };
}

export type AgentPermissionKey =
  | 'read_only'
  | 'content_editing'
  | 'product_management'
  | 'product_image_management'
  | 'inventory_management'
  | 'order_management'
  | 'customer_support_tools'
  | 'cms_management'
  | 'full_approved_website_management';

export interface AgentPlatformConfig {
  tenantId: string;
  managementMode: 'manual_and_assisted' | 'manual_only';
  agentA: {
    enabled: boolean;
    agentName: string;
    orchestrationEndpointUrl: string;
    requireApprovalForHighRisk: boolean;
    permissions: Record<AgentPermissionKey, boolean>;
  };
  agentB: {
    enabled: boolean;
    agentName: string;
    allowProductCatalogLookup: boolean;
    allowOrderLookupWithVerification: boolean;
    allowPolicyFaqLookup: boolean;
    dailyChatLimit?: number;
  };
  subscription: {
    planStatus: 'manual_mode' | 'self_hosted_pending' | 'active_rental' | 'suspended';
    planLabel: string;
    monthlyRequestQuota: number;
    monthlyTokenQuota: number;
    entitledAgents: {
      websiteManager: boolean;
      customerService: boolean;
    };
    billingIntegrationStatus: 'not_integrated';
    notes: string;
  };
}

export interface AgentAuditLogEntry {
  id: string;
  tenantId: string;
  agentIdentity: 'agent_a_website_manager' | 'agent_b_customer_service' | 'admin_manual';
  action: string;
  targetResource: string;
  timestamp: string;
  result: 'success' | 'denied' | 'pending_approval' | 'error';
  approvalStatus: 'not_required' | 'pending' | 'approved' | 'rejected';
  details?: string;
}

export interface AgentPendingApproval {
  id: string;
  tenantId: string;
  toolName: string;
  summary: string;
  args: Record<string, unknown>;
  requestedBy: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'rejected';
  resolvedAt?: string;
}

export interface PendingAgentAction {
  actionType: string;
  targetEntity: 'product' | 'category' | 'cms' | 'order';
  targetId: string | null;
  computedSlug: string | null;
  fields: Record<string, unknown>;
}

export function calculateShippingFee(
  zone: ShippingZone,
  subtotalBDT: number,
  freeShippingThresholdBDT: number,
  dhakaFee = 70,
  outsideDhakaFee = 130,
  subDhakaFee = 100
): number {
  if (subtotalBDT <= 0) return 0;
  if (freeShippingThresholdBDT > 0 && subtotalBDT >= freeShippingThresholdBDT) {
    return 0;
  }
  if (zone === 'dhaka') return dhakaFee;
  if (zone === 'sub_dhaka') return subDhakaFee;
  return outsideDhakaFee;
}

export function calculateCartTotals(
  items: Pick<CartItem, 'unitPriceBDT' | 'quantity'>[],
  zone: ShippingZone,
  freeShippingThresholdBDT: number,
  dhakaFee = 70,
  outsideDhakaFee = 130,
  discountBDT = 0,
  subDhakaFee = 100
) {
  const itemCount = items.reduce((sum, item) => sum + Math.max(0, item.quantity), 0);
  const subtotalBDT = items.reduce(
    (sum, item) => sum + Math.max(0, item.unitPriceBDT) * Math.max(0, item.quantity),
    0
  );
  const appliedDiscount = Math.min(subtotalBDT, Math.max(0, Math.round(discountBDT)));
  const discountedSubtotal = Math.max(0, subtotalBDT - appliedDiscount);
  const deliveryFeeBDT = calculateShippingFee(
    zone,
    discountedSubtotal,
    freeShippingThresholdBDT,
    dhakaFee,
    outsideDhakaFee,
    subDhakaFee
  );
  const totalBDT = discountedSubtotal + deliveryFeeBDT;
  return {
    itemCount,
    subtotalBDT,
    discountBDT: appliedDiscount,
    deliveryFeeBDT,
    totalBDT,
  };
}

export function evaluatePromoCode(
  promo: PromoCode | null | undefined,
  subtotalBDT: number,
  nowMs = Date.now()
): PromoValidationResult {
  if (!promo || !promo.isActive) {
    return {
      valid: false,
      code: promo?.code || '',
      discountPercent: 0,
      discountBDT: 0,
      messageBn: 'প্রমো কোডটি সঠিক নয় বা বর্তমানে নিষ্ক্রিয়।',
      messageEn: 'Invalid or inactive promo code.',
    };
  }

  const startsMs = promo.startsAt ? Date.parse(promo.startsAt) : NaN;
  if (!Number.isNaN(startsMs) && nowMs < startsMs) {
    return {
      valid: false,
      code: promo.code,
      discountPercent: 0,
      discountBDT: 0,
      messageBn: 'এই প্রমো কোডের অফারটি এখনো শুরু হয়নি।',
      messageEn: 'This promo code is not active yet.',
    };
  }

  const expiresMs = promo.expiresAt ? Date.parse(promo.expiresAt) : NaN;
  if (!Number.isNaN(expiresMs) && nowMs > expiresMs) {
    return {
      valid: false,
      code: promo.code,
      discountPercent: 0,
      discountBDT: 0,
      messageBn: 'প্রমো কোডের মেয়াদ শেষ হয়ে গেছে।',
      messageEn: 'This promo code has expired.',
    };
  }

  if (
    typeof promo.usageLimit === 'number' &&
    promo.usageLimit > 0 &&
    promo.usedCount >= promo.usageLimit
  ) {
    return {
      valid: false,
      code: promo.code,
      discountPercent: 0,
      discountBDT: 0,
      messageBn: 'প্রমো কোড ব্যবহারের সীমা পূর্ণ হয়ে গেছে।',
      messageEn: 'Promo code usage limit has been reached.',
    };
  }

  const minOrder = Math.max(0, promo.minOrderBDT || 0);
  if (subtotalBDT < minOrder) {
    return {
      valid: false,
      code: promo.code,
      discountPercent: promo.discountPercent,
      discountBDT: 0,
      messageBn: `এই কোডটি ব্যবহারের জন্য ন্যূনতম ${formatBDT(minOrder, 'bn')} অর্ডার প্রয়োজন।`,
      messageEn: `Minimum order of ${formatBDT(minOrder, 'en')} required for this promo code.`,
    };
  }

  let discountBDT = Math.round((Math.max(0, subtotalBDT) * promo.discountPercent) / 100);
  if (typeof promo.maxDiscountBDT === 'number' && promo.maxDiscountBDT > 0) {
    discountBDT = Math.min(discountBDT, promo.maxDiscountBDT);
  }
  discountBDT = Math.min(subtotalBDT, Math.max(0, discountBDT));

  return {
    valid: true,
    code: promo.code,
    discountPercent: promo.discountPercent,
    discountBDT,
    messageBn: `${promo.code} প্রয়োগ হয়েছে (${promo.discountPercent}% ছাড়)।`,
    messageEn: `${promo.code} applied (${promo.discountPercent}% off).`,
  };
}

function isRuleWindowActive(rule: DiscountRule, nowMs: number): boolean {
  if (!rule.isActive) return false;
  const startsMs = rule.startsAt ? Date.parse(rule.startsAt) : NaN;
  if (!Number.isNaN(startsMs) && nowMs < startsMs) return false;
  const expiresMs = rule.expiresAt ? Date.parse(rule.expiresAt) : NaN;
  if (!Number.isNaN(expiresMs) && nowMs > expiresMs) return false;
  return true;
}

/**
 * Shared server-and-client authoritative discount engine.
 * Supports all 4 stackingMode values:
 * - 'stack': sequential compounding (category first, then promo on remaining net subtotal)
 * - 'best_only': whichever single discount saves more
 * - 'category_only': ignore promo when category discount applies
 * - 'promo_only': override category discount when promo is valid
 * Enforces maxTotalDiscountBDT (0 = uncapped) with proportional split and applies
 * single-use loyaltyDiscountPercent on the net remaining subtotal after base discounts.
 */
export function computeOrderDiscounts(params: {
  items: OrderDiscountItemInput[];
  discountSettings?: DiscountSettings | null;
  promo?: PromoCode | null;
  promoDiscountOverrideBDT?: number;
  loyaltyDiscountPercent?: number;
  nowMs?: number;
}): OrderDiscountBreakdown {
  const nowMs = params.nowMs ?? Date.now();
  const settings = params.discountSettings;
  const stackingMode: DiscountStackingMode =
    settings?.stackingMode === 'best_only' ||
    settings?.stackingMode === 'category_only' ||
    settings?.stackingMode === 'promo_only' ||
    settings?.stackingMode === 'stack'
      ? settings.stackingMode
      : 'stack';

  const maxCap = Math.max(0, Math.round(Number(settings?.maxTotalDiscountBDT ?? 0)));
  const applyCategoryToOfferItems = Boolean(settings?.applyCategoryToOfferItems);
  const allowPromoOnOfferItems = Boolean(settings?.allowPromoOnOfferItems);
  const rulesEnabled = settings ? settings.enabled !== false : false;
  const activeRules =
    rulesEnabled && Array.isArray(settings?.rules)
      ? settings.rules.filter((r) => isRuleWindowActive(r, nowMs) && Number(r.value) > 0)
      : [];

  let subtotalBDT = 0;
  let eligiblePromoSubtotalBDT = 0;
  let rawCategoryDiscount = 0;
  const appliedRuleIds = new Set<string>();

  for (const item of params.items) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const unit = Math.max(0, Number(item.unitPriceBDT) || 0);
    const lineTotal = Math.round(unit * qty);
    if (lineTotal <= 0) continue;
    subtotalBDT += lineTotal;

    const isOffer = Boolean(item.isOfferItem);
    if (!isOffer || allowPromoOnOfferItems) {
      eligiblePromoSubtotalBDT += lineTotal;
    }

    if (activeRules.length === 0 || (isOffer && !applyCategoryToOfferItems)) {
      continue;
    }

    let bestLineDiscount = 0;
    let bestRuleId: string | null = null;
    for (const rule of activeRules) {
      const catMatches =
        !rule.categoryId ||
        rule.categoryId === '*' ||
        rule.categoryId === item.categoryId;
      const subMatches =
        !rule.subcategoryId ||
        rule.subcategoryId === item.subcategoryId;
      if (!catMatches || !subMatches) continue;
      const minLine = Math.max(0, Number(rule.minItemSubtotalBDT || 0));
      if (lineTotal < minLine) continue;

      let candidate =
        rule.type === 'fixed'
          ? Math.round(Number(rule.value) * qty)
          : Math.round((lineTotal * Number(rule.value)) / 100);
      if (typeof rule.maxDiscountBDT === 'number' && rule.maxDiscountBDT > 0) {
        candidate = Math.min(candidate, Math.round(rule.maxDiscountBDT));
      }
      candidate = Math.min(lineTotal, Math.max(0, candidate));
      if (candidate > bestLineDiscount) {
        bestLineDiscount = candidate;
        bestRuleId = rule.id;
      }
    }

    if (bestLineDiscount > 0) {
      rawCategoryDiscount += bestLineDiscount;
      if (bestRuleId) appliedRuleIds.add(bestRuleId);
    }
  }

  rawCategoryDiscount = Math.min(subtotalBDT, Math.max(0, Math.round(rawCategoryDiscount)));

  const computePromoForBase = (baseAmount: number): number => {
    const safeBase = Math.max(0, Math.round(baseAmount));
    if (safeBase <= 0) return 0;
    if (typeof params.promoDiscountOverrideBDT === 'number') {
      return Math.min(safeBase, Math.max(0, Math.round(params.promoDiscountOverrideBDT)));
    }
    if (!params.promo) return 0;
    const evalRes = evaluatePromoCode(params.promo, safeBase, nowMs);
    return evalRes.valid ? evalRes.discountBDT : 0;
  };

  let categoryDiscountBDT = 0;
  let promoDiscountBDT = 0;

  if (stackingMode === 'stack') {
    categoryDiscountBDT = rawCategoryDiscount;
    // Sequential compounding: promo applies on remaining net promo-eligible subtotal
    const remainingForPromo = Math.max(0, eligiblePromoSubtotalBDT - categoryDiscountBDT);
    const nonOfferCatDiscount = Math.min(categoryDiscountBDT, eligiblePromoSubtotalBDT);
    const promoBase =
      applyCategoryToOfferItems && !allowPromoOnOfferItems
        ? Math.max(0, eligiblePromoSubtotalBDT - nonOfferCatDiscount)
        : remainingForPromo;
    promoDiscountBDT = computePromoForBase(promoBase);
  } else if (stackingMode === 'best_only') {
    const standalonePromo = computePromoForBase(eligiblePromoSubtotalBDT);
    if (standalonePromo > rawCategoryDiscount) {
      promoDiscountBDT = standalonePromo;
    } else {
      categoryDiscountBDT = rawCategoryDiscount;
    }
  } else if (stackingMode === 'category_only') {
    categoryDiscountBDT = rawCategoryDiscount;
    if (rawCategoryDiscount === 0) {
      promoDiscountBDT = computePromoForBase(eligiblePromoSubtotalBDT);
    }
  } else if (stackingMode === 'promo_only') {
    const standalonePromo = computePromoForBase(eligiblePromoSubtotalBDT);
    if (standalonePromo > 0) {
      promoDiscountBDT = standalonePromo;
    } else {
      categoryDiscountBDT = rawCategoryDiscount;
    }
  }

  let baseTotalDiscountBDT = Math.min(subtotalBDT, categoryDiscountBDT + promoDiscountBDT);
  let discountCapApplied = false;

  if (maxCap > 0 && baseTotalDiscountBDT > maxCap) {
    discountCapApplied = true;
    const rawSum = categoryDiscountBDT + promoDiscountBDT;
    if (rawSum > 0) {
      const nextCat = Math.round((categoryDiscountBDT / rawSum) * maxCap);
      const nextPromo = Math.max(0, maxCap - nextCat);
      categoryDiscountBDT = nextCat;
      promoDiscountBDT = nextPromo;
    } else {
      categoryDiscountBDT = 0;
      promoDiscountBDT = 0;
    }
    baseTotalDiscountBDT = categoryDiscountBDT + promoDiscountBDT;
  }

  const loyaltyPct = Math.max(0, Math.min(100, Number(params.loyaltyDiscountPercent ?? 0)));
  const remainingAfterBase = Math.max(0, subtotalBDT - baseTotalDiscountBDT);
  let loyaltyDiscountBDT =
    loyaltyPct > 0 ? Math.round((remainingAfterBase * loyaltyPct) / 100) : 0;

  if (maxCap > 0 && baseTotalDiscountBDT + loyaltyDiscountBDT > maxCap) {
    discountCapApplied = true;
    loyaltyDiscountBDT = Math.max(0, maxCap - baseTotalDiscountBDT);
  }
  loyaltyDiscountBDT = Math.min(remainingAfterBase, Math.max(0, loyaltyDiscountBDT));

  const totalDiscountBDT = Math.min(subtotalBDT, baseTotalDiscountBDT + loyaltyDiscountBDT);
  return {
    subtotalBDT,
    categoryDiscountBDT,
    promoDiscountBDT,
    baseTotalDiscountBDT,
    loyaltyDiscountPercent: loyaltyPct,
    loyaltyDiscountBDT,
    totalDiscountBDT,
    discountCapApplied,
    stackingMode,
    netSubtotalAfterDiscountBDT: Math.max(0, subtotalBDT - totalDiscountBDT),
    appliedRuleIds: Array.from(appliedRuleIds),
  };
}

/**
 * Strict realized paid-and-delivered accounting rule:
 * Revenue and loyalty spend count ONLY when:
 *   status === 'settled' || (status === 'delivered' && paymentVerificationStatus === 'verified')
 */
export function isOrderRealizedPaidAndDelivered(order: {
  status?: string | null;
  paymentVerificationStatus?: string | null;
  payment_verification_status?: string | null;
}): boolean {
  const status = String(order.status || '').trim().toLowerCase();
  const verification = String(
    order.paymentVerificationStatus ?? order.payment_verification_status ?? ''
  )
    .trim()
    .toLowerCase();
  return status === 'settled' || (status === 'delivered' && verification === 'verified');
}

export function formatCartItemKey(
  productId: string,
  variantId: string,
  color?: string
): string {
  const cleanColor = (color || '').trim().toLowerCase();
  return cleanColor ? `${productId}__${variantId}__${cleanColor}` : `${productId}__${variantId}`;
}

export function getDescendantCategoryIds(
  categories: Pick<Category, 'id' | 'parentId'>[],
  rootCategoryId: string
): string[] {
  if (!rootCategoryId) return [];
  const visited = new Set<string>([rootCategoryId]);
  const queue: string[] = [rootCategoryId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const cat of categories) {
      if (cat.parentId === current && !visited.has(cat.id)) {
        visited.add(cat.id);
        queue.push(cat.id);
      }
    }
  }
  return Array.from(visited);
}

const NOT_APPLICABLE_COLOR_TOKENS = new Set([
  '',
  'n/a',
  'na',
  'none',
  'প্রযোজ্য নয়',
  'প্রযোজ্য নয়',
]);

export function isColorNotApplicable(color?: string | null): boolean {
  const normalized = String(color ?? '')
    .normalize('NFC')
    .trim()
    .toLowerCase();
  return NOT_APPLICABLE_COLOR_TOKENS.has(normalized);
}

export function isCosmeticsCategory(
  categoryId: string,
  categories?: Pick<Category, 'id' | 'parentId'>[]
): boolean {
  if (!categoryId) return false;
  if (categoryId === 'cat-cosmetics' || categoryId.startsWith('cat-cos-')) {
    return true;
  }
  if (!categories || categories.length === 0) return false;
  let curr: string | null | undefined = categoryId;
  const seen = new Set<string>();
  while (curr && !seen.has(curr)) {
    seen.add(curr);
    if (curr === 'cat-cosmetics' || curr.startsWith('cat-cos-')) return true;
    const node = categories.find((c) => c.id === curr);
    curr = node?.parentId;
  }
  return false;
}

const COLOR_HEX_MAP: Record<string, string> = {
  charcoal: '#25282C',
  ink: '#25282C',
  'ink charcoal': '#25282C',
  obsidian: '#1E2024',
  'obsidian black': '#1E2024',
  black: '#25282C',
  gold: '#C6A15B',
  'warm gold': '#C6A15B',
  champagne: '#D4B87C',
  'champagne gold': '#D4B87C',
  ivory: '#EDE9DF',
  paper: '#F7F7F4',
  cream: '#EFECE3',
  sand: '#D8CFC0',
  beige: '#D7CBB8',
  emerald: '#274E42',
  'cypress emerald': '#274E42',
  sage: '#7B8C7E',
  olive: '#58604A',
  burgundy: '#61262D',
  maroon: '#6A252D',
  rose: '#A86F6D',
  blush: '#C89E96',
  plum: '#4A3142',
  navy: '#2B3544',
  'midnight navy': '#2B3544',
  teal: '#2D5458',
};

export function resolveColorHex(colorName?: string): string {
  if (!colorName) return '#25282C';
  const key = colorName.trim().toLowerCase();
  if (COLOR_HEX_MAP[key]) return COLOR_HEX_MAP[key];
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(key)) return key;
  for (const [k, hex] of Object.entries(COLOR_HEX_MAP)) {
    if (key.includes(k)) return hex;
  }
  return '#7D7466';
}

export function getProductColorOptions(
  product: Pick<Product, 'categoryId' | 'colors' | 'colorOptions' | 'variants' | 'images'>,
  _categories?: Pick<Category, 'id' | 'parentId'>[]
): ProductColorOption[] {
  const byKey = new Map<string, ProductColorOption>();
  const ensureEntry = (name: string, patch?: Partial<ProductColorOption>) => {
    const clean = (name || '').trim();
    if (isColorNotApplicable(clean)) return;
    const key = clean.toLowerCase();
    const prev = byKey.get(key);
    byKey.set(key, {
      name: prev?.name || clean,
      nameBn: patch?.nameBn || prev?.nameBn,
      hex: patch?.hex || prev?.hex || resolveColorHex(clean),
      images:
        patch?.images && patch.images.length > 0
          ? patch.images
          : prev?.images && prev.images.length > 0
            ? prev.images
            : [],
    });
  };

  for (const opt of product.colorOptions || []) {
    ensureEntry(opt.name, opt);
  }
  for (const colorName of product.colors || []) {
    ensureEntry(colorName);
  }
  for (const variant of product.variants || []) {
    if (variant.color && !isColorNotApplicable(variant.color)) {
      ensureEntry(variant.color, {
        nameBn: variant.colorBn,
        hex: variant.colorHex,
      });
    }
  }

  return Array.from(byKey.values());
}

export function getImagesForProductColor(
  product: Pick<Product, 'categoryId' | 'images' | 'colorOptions' | 'variants'>,
  colorName?: string,
  _categories?: Pick<Category, 'id' | 'parentId'>[]
): string[] {
  const baseImages = Array.isArray(product.images) ? product.images.filter(Boolean) : [];
  if (!colorName || isColorNotApplicable(colorName)) {
    return baseImages;
  }
  const clean = colorName.trim().toLowerCase();
  const matched = (product.colorOptions || []).find(
    (opt) => opt.name.trim().toLowerCase() === clean
  );
  if (matched?.images && matched.images.length > 0) {
    const merged = Array.from(new Set([...matched.images.filter(Boolean), ...baseImages]));
    return merged;
  }
  return baseImages;
}

export function getVariantsForColor(
  product: Pick<Product, 'categoryId' | 'variants'>,
  colorName?: string,
  _categories?: Pick<Category, 'id' | 'parentId'>[]
): ProductVariant[] {
  const all = Array.isArray(product.variants) ? product.variants : [];
  if (!colorName || isColorNotApplicable(colorName)) {
    return all;
  }
  const hasAnyVariantColor = all.some((v) => !isColorNotApplicable(v.color));
  if (!hasAnyVariantColor) {
    return all;
  }
  const clean = colorName.trim().toLowerCase();
  return all.filter((v) => (v.color || '').trim().toLowerCase() === clean);
}

export function isColorInStock(
  product: Pick<Product, 'categoryId' | 'variants'>,
  colorName: string,
  categories?: Pick<Category, 'id' | 'parentId'>[]
): boolean {
  const matching = getVariantsForColor(product, colorName, categories);
  return matching.some((v) => v.stock > 0);
}

export function findBestVariantForColor(
  product: Pick<Product, 'categoryId' | 'variants'>,
  colorName: string,
  preferred?: string | ProductVariant,
  categories?: Pick<Category, 'id' | 'parentId'>[]
): ProductVariant | undefined {
  const matching = getVariantsForColor(product, colorName, categories);
  if (matching.length === 0) return product.variants[0];
  const preferredSize = typeof preferred === 'string' ? preferred : preferred?.size;
  const preferredLabel = typeof preferred === 'string' ? preferred : preferred?.labelEn;
  if (preferredSize) {
    const exactSize = matching.find(
      (v) => v.size?.toLowerCase() === preferredSize.toLowerCase() && v.stock > 0
    );
    if (exactSize) return exactSize;
  }
  if (preferredLabel) {
    const exactLabel = matching.find(
      (v) => v.labelEn.toLowerCase() === preferredLabel.toLowerCase() && v.stock > 0
    );
    if (exactLabel) return exactLabel;
  }
  return matching.find((v) => v.stock > 0) || matching[0];
}

export function getTotalProductStock(product: Pick<Product, 'variants'>): number {
  return product.variants.reduce((sum, v) => sum + Math.max(0, v.stock), 0);
}

export function formatBDT(amount: number, lang: Language = 'bn'): string {
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
  return lang === 'bn' ? `৳ ${formatted}` : `BDT ${formatted}`;
}

export function maskSecretValue(secret: string | undefined): string {
  if (!secret || secret.length === 0) return '';
  if (secret.length <= 6) return '••••••';
  return `${secret.slice(0, 4)}••••${secret.slice(-2)}`;
}

export function isValidPublicHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    if (/^10\./.test(host) || /^192\.168\./.test(host)) return false;
    const match172 = /^172\.(\d+)\./.exec(host);
    if (match172) {
      const second = Number(match172[1]);
      if (second >= 16 && second <= 31) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isSafeMediaUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/src/assets/') || url.startsWith('/uploads/')) return true;
  if (url.startsWith('data:image/') || url.startsWith('data:video/')) return true;
  return isValidPublicHttpUrl(url);
}

export const HIGH_RISK_AGENT_TOOLS = new Set([
  'delete_product',
  'update_payment_config',
  'update_order_status',
  'publish_major_cms',
  'modify_customer_data',
  'refund_order',
]);

export function isAgentToolAuthorized(
  permissions: Record<AgentPermissionKey, boolean>,
  requiredPermission: AgentPermissionKey
): boolean {
  if (permissions.full_approved_website_management) {
    return true;
  }
  if (requiredPermission === 'read_only') {
    return Boolean(
      permissions.read_only ||
        permissions.content_editing ||
        permissions.product_management ||
        permissions.inventory_management ||
        permissions.order_management ||
        permissions.cms_management
    );
  }
  return Boolean(permissions[requiredPermission]);
}

export interface ClientHistoryOrderItem {
  productId: string;
  title: string;
  titleEn: string;
  titleBn: string;
  variant: string;
  color: string;
  quantity: number;
  unitPriceBDT: number;
  lineTotalBDT: number;
}

export interface ClientHistoryOrder {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentVerificationStatus: PaymentVerificationStatus;
  subtotalBDT: number;
  discountBDT: number;
  deliveryFeeBDT: number;
  totalBDT: number;
  createdAt: string;
  items: ClientHistoryOrderItem[];
}

export interface ClientHistoryRecord {
  id: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  email: string;
  city: string;
  address: string;
  isRegistered: boolean;
  customerUid: string | null;
  orderCount: number;
  cancelledCount?: number;
  returnedCount?: number;
  autoRiskFlag?: 'green' | 'yellow';
  totalUnits: number;
  totalSpentBDT: number;
  realizedSpentBDT?: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  orders: ClientHistoryOrder[];
}

export interface ClientsHistoryResponse {
  ok: true;
  clients: ClientHistoryRecord[];
  summary: {
    totalClients: number;
    registeredClients: number;
    repeatBuyers: number;
    lifetimeSpendBDT: number;
    totalUnitsSold: number;
  };
}

export type SystemLogCategory = 'traffic' | 'orders' | 'comms' | 'security' | 'system';
export type SystemLogLevel = 'info' | 'warn' | 'error';
export type SystemLogDirection = 'in' | 'out' | 'internal';

export interface SystemLogEntry {
  id: string;
  source:
    | 'system_logs'
    | 'site_analytics_events'
    | 'payment_transactions'
    | 'email_logs'
    | 'sms_logs'
    | 'support_tickets';
  category: SystemLogCategory;
  level: SystemLogLevel;
  direction: SystemLogDirection;
  event: string;
  method?: string;
  path?: string;
  statusCode?: number;
  actor?: string;
  ip?: string;
  message: string;
  meta: Record<string, unknown>;
  createdAt: string;
}

export interface SystemLogsResponse {
  ok: true;
  logs: SystemLogEntry[];
  summary: {
    total: number;
    inboundTraffic: number;
    outboundEvents: number;
    warningsOrErrors: number;
    hasSystemLogsTable: boolean;
  };
}

