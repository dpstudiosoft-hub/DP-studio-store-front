import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  CreditCard,
  Edit3,
  Eye,
  FolderPlus,
  History,
  LayoutDashboard,
  LogOut,
  Package,
  Plus,
  RotateCcw,
  SearchCheck,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  formatBDT,
  getDescendantCategoryIds,
  getTotalProductStock,
  isOrderRealizedPaidAndDelivered,
  isSafeMediaUrl,
  type AdminAccountRecord,
  type AdminOrderAnalyticsReport,
  type AdminRole,
  type AgentPlatformConfig,
  type AnalyticsTrafficSummary,
  type Category,
  type CmsVersionEntry,
  type CustomerPublic,
  type DailySettlementSummary,
  type EmailLogRecord,
  type FAQItem,
  type Language,
  type Order,
  type DiscountSettings,
  type LoyaltyProgramSettings,
  type OrderHistoryCounts,
  type PendingAgentAction,
  type OrderStatus,
  type OrderStatusCounts,
  type PaymentVerificationStatus,
  type Product,
  type ProductColorOption,
  type ProductVariant,
  type PromoCode,
  type PromoPage,
  type SiteCMSConfig,
  type SupportTicket,
  type TrackingConfig,
} from '../lib/commerce';
import {
  requestSupabasePasswordReset,
  signInWithSupabaseEmailPassword,
  signInWithSupabaseGoogle,
  updateSupabasePassword,
  type AppAuthUser,
} from '../lib/supabaseClient';
import {
  claimInitialSuperAdmin,
  deleteCategoryInSupabase,
  deleteProductInSupabase,
  deletePromoCodeInSupabase,
  deletePromoPageInSupabase,
  fetchAdminAccounts,
  fetchAdminAnalyticsReport,
  fetchAdminBootstrapData,
  fetchAdminBootstrapStatus,
  fetchAdminCustomersPage,
  fetchAdminEmailLogs,
  fetchAdminOrdersPage,
  fetchAdminTicketsPage,
  fetchAllAdminCustomersForExport,
  fetchAllAdminOrdersForExport,
  fetchCurrentAdminRole,
  isLocalMockModeEnabled,
  manageAdminAccount,
  saveAdminCms,
  saveAdminIntegrations,
  saveCategoryInSupabase,
  saveProductInSupabase,
  savePromoCodeInSupabase,
  savePromoPageInSupabase,
  updateOrderStatusInSupabase,
  updateSupportTicketStatusInSupabase,
  type AdminBootstrapStatus,
} from '../lib/supabaseService';
// TODO: REMOVE BEFORE PRODUCTION
import {
  isMockUserObject,
  mockApplyAgentACommand,
  resetMockStore,
  setMockSessionRole,
  type AgentACommandPlan,
} from '../lib/mockStore';
import {
  uploadMediaWithStats,
  uploadVideoToStorage,
  type CompressionRole,
} from '../lib/supabaseStorage';
import { assessVideoCompressionAdvice } from '../lib/mediaCompression';
import { trackStoreEvent } from '../lib/metaTracking';
import { toReadableErrorMessage } from '../lib/readableError';
import {
  buildCustomersCsv,
  buildOrdersCsv,
  triggerCsvDownload,
} from '../lib/csvExport';
import { BrandLogoMark, SectionReveal } from './MotionPrimitives';
import {
  AdminAgentSection,
  type AnalyzedProductDraft,
  type GeneratedSeoPack,
} from './admin/AdminAgentSection';
import { AdminAnalyticsSection } from './admin/AdminAnalyticsSection';
import { AdminCatalogBoxFlow } from './admin/AdminCatalogBoxFlow';
import { AdminClientsSection } from './admin/AdminClientsSection';
import { AdminColorPhotoManager } from './admin/AdminColorPhotoManager';
import { AdminHeroCmsPanel } from './admin/AdminHeroCmsPanel';
import { AdminOrdersSection } from './admin/AdminOrdersSection';
import { AdminPaymentsSection } from './admin/AdminPaymentsSection';
import { AdminPromoSection } from './admin/AdminPromoSection';
import { AdminReviewSection } from './admin/AdminReviewSection';
import { AdminRolesSection } from './admin/AdminRolesSection';
import { AdminSeoSection } from './admin/AdminSeoSection';
import { AdminSystemLogsSection } from './admin/AdminSystemLogsSection';
import { AdminTrackingSection } from './admin/AdminTrackingSection';
import { AdminTypographyCard } from './admin/AdminTypographyCard';
import { AdminUploadThumb } from './admin/AdminUploadThumb';

interface AdminPortalProps {
  lang: Language;
  authUser: AppAuthUser | null;
  isAdmin: boolean;
  verifiedRole?: AdminRole | null;
  checkingAdmin?: boolean;
  adminAccessDiagnostic?: { reason: string; message?: string } | null;
  adminName: string | null;
  passwordRecoveryActive?: boolean;
  onClearPasswordRecovery?: () => void;
  onAdminSignedIn?: (user: AppAuthUser) => Promise<void> | void;
  onRefreshAuthState?: () => Promise<void> | void;
  onAdminLogout: () => Promise<void> | void;
  onStorefrontDataChanged: () => void;
  onPreviewCmsDraft?: (draft: SiteCMSConfig) => void;
}

type AdminTab =
  | 'orders'
  | 'review'
  | 'clients'
  | 'analytics'
  | 'cms'
  | 'catalog'
  | 'promo'
  | 'payments'
  | 'tracking'
  | 'seo'
  | 'admins'
  | 'ai'
  | 'logs';

const EMPTY_VARIANT = (): ProductVariant => ({
  id: `v-${Math.random().toString(36).slice(2, 7)}`,
  labelBn: 'আনস্টিচড থ্রি-পিস',
  labelEn: 'Unstitched 3-Piece',
  sku: `DP-${Math.floor(100 + Math.random() * 900)}`,
  stock: 15,
  priceDeltaBDT: 0,
});

const EMPTY_TRAFFIC: AnalyticsTrafficSummary = {
  totalVisitors: 0,
  totalSessions: 0,
  totalPageViews: 0,
  todayVisitors: 0,
  todaySessions: 0,
  todayPageViews: 0,
};

function parseError(err: unknown): string {
  return toReadableErrorMessage(err, 'Operation failed.');
}

export function AdminPortal({
  lang,
  authUser,
  isAdmin,
  verifiedRole = null,
  checkingAdmin = false,
  adminAccessDiagnostic = null,
  adminName,
  passwordRecoveryActive = false,
  onClearPasswordRecovery,
  onAdminSignedIn,
  onRefreshAuthState,
  onAdminLogout,
  onStorefrontDataChanged,
  onPreviewCmsDraft,
}: AdminPortalProps) {
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [showEmailLogin, setShowEmailLogin] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [newRecoveryPassword, setNewRecoveryPassword] = useState('');
  const [bootstrapStatus, setBootstrapStatus] = useState<AdminBootstrapStatus | null>(null);
  const [bootstrappingAdmin, setBootstrappingAdmin] = useState(false);

  // Dashboard state
  const [activeTab, setActiveTab] = useState<AdminTab>('orders');
  const [loadingDash, setLoadingDash] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [cms, setCms] = useState<SiteCMSConfig | null>(null);
  const [cmsVersions, setCmsVersions] = useState<CmsVersionEntry[]>([]);
  const [cmsSnapshotLabel, setCmsSnapshotLabel] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [promoPages, setPromoPages] = useState<PromoPage[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [ordersStatusFilter, setOrdersStatusFilter] = useState('all');
  const [ordersSearch, setOrdersSearch] = useState('');
  const [statusCounts, setStatusCounts] = useState<OrderStatusCounts>({
    pending: 0,
    confirmed: 0,
    shipped: 0,
    delivered: 0,
    cancelled: 0,
  });
  const [historyCounts, setHistoryCounts] = useState<OrderHistoryCounts>({
    settled: 0,
    returned_to_sender: 0,
  });
  const [dailySettlement, setDailySettlement] = useState<DailySettlementSummary>({
    settledCount: 0,
    settledAmountBDT: 0,
    returnedTodayCount: 0,
  });
  const [customers, setCustomers] = useState<CustomerPublic[]>([]);
  const [customersPage, setCustomersPage] = useState(1);
  const [customersTotal, setCustomersTotal] = useState(0);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [ticketsPage, setTicketsPage] = useState(1);
  const [ticketsTotal, setTicketsTotal] = useState(0);
  const [tracking, setTracking] = useState<TrackingConfig | null>(null);
  const [agentConfig, setAgentConfig] = useState<AgentPlatformConfig | null>(null);
  const [trafficSummary, setTrafficSummary] = useState<AnalyticsTrafficSummary>(EMPTY_TRAFFIC);
  const [orderAnalytics, setOrderAnalytics] = useState<AdminOrderAnalyticsReport | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [adminAccounts, setAdminAccounts] = useState<AdminAccountRecord[]>([]);
  const [currentAdminRole, setCurrentAdminRole] = useState<AdminRole | null>(null);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [adminsBusy, setAdminsBusy] = useState(false);
  const [exportingAllOrders, setExportingAllOrders] = useState(false);
  const [exportingCustomers, setExportingCustomers] = useState(false);
  const [emailLogs, setEmailLogs] = useState<EmailLogRecord[]>([]);
  const [loadingEmailLogs, setLoadingEmailLogs] = useState(false);

  // Category create & inline edit
  const [newCatBn, setNewCatBn] = useState('');
  const [newCatEn, setNewCatEn] = useState('');
  const [newCatDescBn, setNewCatDescBn] = useState('');
  const [newCatDescEn, setNewCatDescEn] = useState('');
  const [newCatParentId, setNewCatParentId] = useState<string>('');
  const [newCatSortOrder, setNewCatSortOrder] = useState<number>(20);
  const [newCatIsActive, setNewCatIsActive] = useState<boolean>(true);
  const [newCatImage, setNewCatImage] = useState(
    '/src/assets/images/dp_cotton_chikankari_1796980746006.jpg'
  );
  const [editingCat, setEditingCat] = useState<Category | null>(null);

  // Multi-variant, multi-image & SEO Product editor
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodTitleBn, setProdTitleBn] = useState('');
  const [prodTitleEn, setProdTitleEn] = useState('');
  const [prodSubBn, setProdSubBn] = useState('');
  const [prodSubEn, setProdSubEn] = useState('');
  const [prodDescBn, setProdDescBn] = useState('');
  const [prodDescEn, setProdDescEn] = useState('');
  const [prodFabric, setProdFabric] = useState('Georgette');
  const [prodWorkType, setProdWorkType] = useState('Embroidery');
  const [prodCollection, setProdCollection] = useState('');
  const [prodPieceDetailsEn, setProdPieceDetailsEn] = useState('');
  const [prodPieceDetailsBn, setProdPieceDetailsBn] = useState('');
  const [prodSeoTitle, setProdSeoTitle] = useState('');
  const [prodSeoDesc, setProdSeoDesc] = useState('');
  const [prodTagsText, setProdTagsText] = useState('');
  const [prodSizesText, setProdSizesText] = useState('');
  const [prodColorsText, setProdColorsText] = useState('');
  const [prodCatId, setProdCatId] = useState('cat-georgette');
  const [prodSubcategoryId, setProdSubcategoryId] = useState('');
  const [prodPrice, setProdPrice] = useState(2800);
  const [prodComparePrice, setProdComparePrice] = useState<string>('');
  const [prodSku, setProdSku] = useState('DP-NEW-01');
  const [prodImages, setProdImages] = useState<string[]>([
    '/src/assets/images/dp_georgette_embroidery_1796980745198.jpg',
  ]);
  const [prodColorOptions, setProdColorOptions] = useState<ProductColorOption[]>([]);
  const [prodVariants, setProdVariants] = useState<ProductVariant[]>([EMPTY_VARIANT()]);
  const [prodFeatured, setProdFeatured] = useState(true);
  const [prodIsActive, setProdIsActive] = useState(true);
  const [prodInOfferPage, setProdInOfferPage] = useState(false);
  const [prodPromoVideoUrl, setProdPromoVideoUrl] = useState('');
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoAdvice, setVideoAdvice] = useState<string>('');

  // CMS compact page-wise sub-nav (AppX v2.1 Tab 04: All + Boxes 01–07)
  const [cmsSubTab, setCmsSubTab] = useState<
    'all' | 'global' | 'home' | 'about' | 'contact' | 'faq' | 'layout' | 'typography'
  >('global');

  // Catalog 3-step progressive box filter & in-app seasonal cascade delete modal
  const [catalogParentFilter, setCatalogParentFilter] = useState<string>('');
  const [catalogSubFilter, setCatalogSubFilter] = useState<string>('');
  const [cascadeDeleteTarget, setCascadeDeleteTarget] = useState<Category | null>(null);
  const [cascadeDeleting, setCascadeDeleting] = useState(false);

  // Promo Funnel create form
  const [newPromoTitleBn, setNewPromoTitleBn] = useState('');
  const [newPromoTitleEn, setNewPromoTitleEn] = useState('');
  const [newPromoProductId, setNewPromoProductId] = useState('');
  const [newPromoPrice, setNewPromoPrice] = useState(3900);

  // Promo Code CRUD form
  const [editingCodeId, setEditingCodeId] = useState<string | null>(null);
  const [codeValue, setCodeValue] = useState('');
  const [codeDescBn, setCodeDescBn] = useState('');
  const [codeDescEn, setCodeDescEn] = useState('');
  const [codePercent, setCodePercent] = useState(10);
  const [codeMinOrder, setCodeMinOrder] = useState(2000);
  const [codeMaxDiscount, setCodeMaxDiscount] = useState('1500');
  const [codeUsageLimit, setCodeUsageLimit] = useState('250');
  const [codeExpiresAt, setCodeExpiresAt] = useState('2027-12-31');
  const [codeIsActive, setCodeIsActive] = useState(true);

  // AI Worker Studio
  const [seoTopic, setSeoTopic] = useState('');
  const [seoCategoryName, setSeoCategoryName] = useState('Georgette Three Piece');
  const [generatedSeoPack, setGeneratedSeoPack] = useState<GeneratedSeoPack | null>(null);
  const [workerStatusText, setWorkerStatusText] = useState('');
  const [agentCommandOutput, setAgentCommandOutput] = useState('');
  const [pendingAgentApproval, setPendingAgentApproval] = useState<{
    instruction: string;
    commandType: string;
    message: string;
    pendingAction?: PendingAgentAction | null;
  } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [capiTestOutput, setCapiTestOutput] = useState('');

  // Order Invoice preview
  const [inspectOrder, setInspectOrder] = useState<Order | null>(null);
  const loadedAdminTabsRef = useRef<Set<string>>(new Set());
  const noticeTimerRef = useRef<number | null>(null);
  const staggerTimerRef = useRef<number | null>(null);
  const catFormRef = useRef<HTMLFormElement | null>(null);
  const prodFormRef = useRef<HTMLFormElement | null>(null);
  const [knownPendingReviewCount, setKnownPendingReviewCount] = useState<number>(0);

  async function loadDashboard() {
    if (!authUser || !isAdmin) return;
    setLoadingDash(true);
    setErrorMsg('');
    if (staggerTimerRef.current !== null) {
      window.clearTimeout(staggerTimerRef.current);
      staggerTimerRef.current = null;
    }
    try {
      const token = await authUser.getIdToken();
      const now = new Date();
      const monthStartIso = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).toISOString();
      const todayEndIso = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString();

      // Phase 4: Fast 4-call initial mount (bootstrap, orders, analytics, role)
      const [
        bootstrapRes,
        ordersRes,
        analyticsRes,
        roleRes,
      ] = await Promise.allSettled([
        fetchAdminBootstrapData(),
        fetchAdminOrdersPage({
          page: 1,
          limit: 20,
          status: ordersStatusFilter,
          search: ordersSearch,
          authToken: token,
        }),
        fetchAdminAnalyticsReport({ fromIso: monthStartIso, toIso: todayEndIso, authToken: token }),
        verifiedRole
          ? Promise.resolve(verifiedRole)
          : fetchCurrentAdminRole(
              authUser.uid,
              authUser.email || undefined,
              authUser.emailVerified,
              isMockUserObject(authUser)
            ),
      ]);

      const errors: string[] = [];
      const collectError = (reason: unknown) => {
        const msg = parseError(reason);
        if (msg && !errors.includes(msg)) errors.push(msg);
      };

      if (roleRes.status === 'fulfilled') {
        setCurrentAdminRole(roleRes.value);
      } else {
        setCurrentAdminRole(null);
        collectError(roleRes.reason);
      }

      if (bootstrapRes.status === 'fulfilled') {
        const bootstrap = bootstrapRes.value;
        setCms(bootstrap.cms);
        setCmsVersions(bootstrap.cmsVersions || []);
        setCategories(bootstrap.categories);
        setProducts(bootstrap.products);
        setPromoPages(bootstrap.promoPages);
        setPromoCodes(bootstrap.promoCodes || []);
        setTracking(bootstrap.tracking);
        setAgentConfig(bootstrap.agentConfig);

        if (bootstrap.categories[0]) {
          setProdCatId((prev) => prev || bootstrap.categories[0].id);
          setSeoCategoryName((prev) => prev || bootstrap.categories[0].nameEn);
        }
        if (bootstrap.products[0]) {
          setNewPromoProductId((prev) => prev || bootstrap.products[0].id);
        }
      } else {
        collectError(bootstrapRes.reason);
      }

      if (ordersRes.status === 'fulfilled') {
        setOrders(ordersRes.value.rows);
        setOrdersPage(ordersRes.value.page);
        setOrdersTotal(ordersRes.value.total);
        setStatusCounts(ordersRes.value.statusCounts);
        setHistoryCounts(ordersRes.value.historyCounts);
        setDailySettlement(ordersRes.value.dailySettlement);
        if (ordersStatusFilter === 'all' || ordersStatusFilter === 'pending') {
          setKnownPendingReviewCount(
            ordersRes.value.rows.filter((o) => Boolean(o.reviewRequired) && o.status === 'pending').length
          );
        }
      } else {
        collectError(ordersRes.reason);
      }

      if (analyticsRes.status === 'fulfilled') {
        setOrderAnalytics(analyticsRes.value.orderAnalytics);
        setTrafficSummary(analyticsRes.value.trafficSummary);
      } else {
        collectError(analyticsRes.reason);
      }

      if (errors.length > 0) {
        setErrorMsg(errors.join(' · '));
      }

      // Stagger secondary non-blocking reads (tickets + email logs) by 250ms
      staggerTimerRef.current = window.setTimeout(() => {
        staggerTimerRef.current = null;
        void Promise.allSettled([
          fetchAdminTicketsPage({ page: 1, limit: 20, authToken: token }),
          fetchAdminEmailLogs(25),
        ]).then(([ticketsRes, emailLogsRes]) => {
          if (ticketsRes.status === 'fulfilled') {
            setSupportTickets(ticketsRes.value.rows);
            setTicketsPage(ticketsRes.value.page);
            setTicketsTotal(ticketsRes.value.total);
          }
          if (emailLogsRes.status === 'fulfilled') {
            setEmailLogs(emailLogsRes.value);
          }
        });
      }, 250);
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setLoadingDash(false);
    }
  }

  async function loadOrdersPage(nextPage: number, status = ordersStatusFilter, search = ordersSearch) {
    if (!authUser || !isAdmin) return;
    try {
      const token = await authUser.getIdToken();
      const res = await fetchAdminOrdersPage({
        page: nextPage,
        limit: 20,
        status,
        search,
        authToken: token,
      });
      setOrders(res.rows);
      setOrdersPage(res.page);
      setOrdersTotal(res.total);
      setStatusCounts(res.statusCounts);
      setHistoryCounts(res.historyCounts);
      setDailySettlement(res.dailySettlement);
      if (status === 'all' || status === 'pending') {
        setKnownPendingReviewCount(
          res.rows.filter((o) => Boolean(o.reviewRequired) && o.status === 'pending').length
        );
      }
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function loadCustomersPage(nextPage: number) {
    if (!authUser || !isAdmin) return;
    try {
      const token = await authUser.getIdToken();
      const res = await fetchAdminCustomersPage({ page: nextPage, limit: 20, authToken: token });
      setCustomers(res.rows);
      setCustomersPage(res.page);
      setCustomersTotal(res.total);
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function loadTicketsPage(nextPage: number) {
    if (!authUser || !isAdmin) return;
    try {
      const token = await authUser.getIdToken();
      const res = await fetchAdminTicketsPage({ page: nextPage, limit: 20, authToken: token });
      setSupportTickets(res.rows);
      setTicketsPage(res.page);
      setTicketsTotal(res.total);
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleAnalyticsDateRangeChange(fromIso: string, toIso: string) {
    if (!authUser || !isAdmin) return;
    setLoadingAnalytics(true);
    try {
      const token = await authUser.getIdToken();
      const analyticsRes = await fetchAdminAnalyticsReport({ fromIso, toIso, authToken: token });
      setOrderAnalytics(analyticsRes.orderAnalytics);
      setTrafficSummary(analyticsRes.trafficSummary);
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setLoadingAnalytics(false);
    }
  }

  useEffect(() => {
    loadedAdminTabsRef.current.clear();
    if (authUser && isAdmin) {
      setBootstrapStatus(null);
      setCurrentAdminRole(null);
      void loadDashboard();
    } else if (authUser && !isAdmin && !isMockUserObject(authUser)) {
      setCurrentAdminRole(null);
      setAdminAccounts([]);
      void authUser
        .getIdToken()
        .then((token) => fetchAdminBootstrapStatus(token))
        .then((status) => setBootstrapStatus(status))
        .catch(() => setBootstrapStatus(null));
    } else {
      setCurrentAdminRole(null);
      setAdminAccounts([]);
      setBootstrapStatus(null);
    }
    return () => {
      if (staggerTimerRef.current !== null) {
        window.clearTimeout(staggerTimerRef.current);
        staggerTimerRef.current = null;
      }
    };
  }, [authUser?.uid, isAdmin]);

  // Lazy-load clients & admins tab data on first visit via loadedAdminTabsRef
  useEffect(() => {
    if (!authUser || !isAdmin) return;
    if (activeTab === 'clients' && !loadedAdminTabsRef.current.has('clients')) {
      loadedAdminTabsRef.current.add('clients');
      void loadCustomersPage(1);
    }
    if (
      activeTab === 'admins' &&
      currentAdminRole === 'super_admin' &&
      !loadedAdminTabsRef.current.has('admins')
    ) {
      loadedAdminTabsRef.current.add('admins');
      void handleRefreshAdmins();
    }
  }, [activeTab, authUser?.uid, isAdmin, currentAdminRole]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (
      currentAdminRole &&
      currentAdminRole !== 'super_admin' &&
      (activeTab === 'payments' ||
        activeTab === 'tracking' ||
        activeTab === 'seo' ||
        activeTab === 'admins' ||
        activeTab === 'ai' ||
        activeTab === 'logs')
    ) {
      setActiveTab('orders');
    }
  }, [currentAdminRole, activeTab]);

  function showNotice(msg: string) {
    setNotice(msg);
    setErrorMsg('');
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice('');
      noticeTimerRef.current = null;
    }, 4500);
  }

  async function handleGoogleAdminSignIn() {
    setAuthError('');
    setAuthNotice('');
    setAuthLoading(true);
    try {
      await signInWithSupabaseGoogle('/admin');
    } catch (err: unknown) {
      setAuthError(parseError(err));
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleEmailAdminSignIn(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthLoading(true);
    try {
      if (showForgotPassword) {
        await requestSupabasePasswordReset(adminEmailInput, '/admin');
        setAuthNotice(
          lang === 'bn'
            ? 'অ্যাডমিন পাসওয়ার্ড রিসেট লিংক ইমেইলে পাঠানো হয়েছে।'
            : 'Password reset email sent. Follow the link to set your admin password.'
        );
        setShowForgotPassword(false);
      } else {
        const signedInUser = await signInWithSupabaseEmailPassword(
          adminEmailInput,
          adminPasswordInput
        );
        await onAdminSignedIn?.(signedInUser);
      }
    } catch (err: unknown) {
      setAuthError(parseError(err));
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleCompleteAdminPasswordRecovery(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthLoading(true);
    try {
      await updateSupabasePassword(newRecoveryPassword);
      setNewRecoveryPassword('');
      setAuthNotice(
        lang === 'bn'
          ? 'অ্যাডমিন পাসওয়ার্ড আপডেট হয়েছে।'
          : 'Admin password updated successfully.'
      );
      onClearPasswordRecovery?.();
    } catch (err: unknown) {
      setAuthError(parseError(err));
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleClaimInitialSuperAdmin() {
    if (!authUser) return;
    setAuthError('');
    setAuthNotice('');
    setBootstrappingAdmin(true);
    try {
      const token = await authUser.getIdToken();
      await claimInitialSuperAdmin(token);
      setAuthNotice(
        lang === 'bn'
          ? 'প্রাথমিক সুপার অ্যাডমিন অ্যাকাউন্ট সক্রিয় হয়েছে।'
          : 'Primary Super Admin role initialized cleanly.'
      );
      await onRefreshAuthState?.();
    } catch (err: unknown) {
      setAuthError(parseError(err));
    } finally {
      setBootstrappingAdmin(false);
    }
  }

  function formatBytesShort(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  async function uploadImageFile(
    file: File,
    folder: 'products' | 'categories' | 'site' | 'promos',
    onUploaded: (url: string) => void,
    compressionRole?: CompressionRole
  ) {
    try {
      const stats = await uploadMediaWithStats(file, folder, {
        compressionRole: compressionRole || folder,
      });
      onUploaded(stats.url);
      if (stats.savedBytes > 0) {
        showNotice(
          lang === 'bn'
            ? `ছবি আপলোড হয়েছে (WebP কম্প্রেশন: ${formatBytesShort(stats.originalBytes)} → ${formatBytesShort(stats.uploadedBytes)}, -${stats.savedPercent}%)।`
            : `Uploaded (${formatBytesShort(stats.originalBytes)} → ${formatBytesShort(stats.uploadedBytes)}, -${stats.savedPercent}% WebP savings).`
        );
      } else {
        showNotice(
          lang === 'bn'
            ? `ছবি ক্লাউড স্টোরেজে আপলোড হয়েছে (${formatBytesShort(stats.uploadedBytes)})।`
            : `Image uploaded to cloud storage (${formatBytesShort(stats.uploadedBytes)}).`
        );
      }
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleSaveCms(e: FormEvent) {
    e.preventDefault();
    if (!cms) return;
    try {
      const nextVersions = await saveAdminCms(
        cms,
        tracking
          ? {
              metaPixelId: tracking.metaPixelId,
              gtmContainerId: tracking.gtmContainerId,
              tiktokPixelId: tracking.tiktokPixelId,
              ga4MeasurementId: tracking.ga4MeasurementId,
            }
          : undefined,
        {
          label: cmsSnapshotLabel.trim() || undefined,
          savedBy: adminName || authUser?.email || 'DP Fashion Admin',
        }
      );
      setCmsVersions(nextVersions);
      setCmsSnapshotLabel('');
      onStorefrontDataChanged();
      showNotice(
        lang === 'bn'
          ? 'ওয়েবসাইট CMS ও স্ন্যাপশট সংরক্ষিত হয়েছে।'
          : 'Website CMS & revision snapshot saved.'
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleSaveDiscountSettings(next: DiscountSettings) {
    if (!cms) return;
    const updatedCms: SiteCMSConfig = { ...cms, discountSettings: next };
    const nextVersions = await saveAdminCms(
      updatedCms,
      tracking
        ? {
            metaPixelId: tracking.metaPixelId,
            gtmContainerId: tracking.gtmContainerId,
            tiktokPixelId: tracking.tiktokPixelId,
            ga4MeasurementId: tracking.ga4MeasurementId,
          }
        : undefined,
      {
        label: 'Category Discounts Updated',
        savedBy: adminName || authUser?.email || 'DP Fashion Admin',
      }
    );
    setCms(updatedCms);
    setCmsVersions(nextVersions);
    onStorefrontDataChanged();
  }

  async function handleSaveLoyaltySettings(next: LoyaltyProgramSettings) {
    if (!cms) return;
    const updatedCms: SiteCMSConfig = { ...cms, loyaltySettings: next };
    const nextVersions = await saveAdminCms(
      updatedCms,
      tracking
        ? {
            metaPixelId: tracking.metaPixelId,
            gtmContainerId: tracking.gtmContainerId,
            tiktokPixelId: tracking.tiktokPixelId,
            ga4MeasurementId: tracking.ga4MeasurementId,
          }
        : undefined,
      {
        label: 'Loyalty Tiers Updated',
        savedBy: adminName || authUser?.email || 'DP Fashion Admin',
      }
    );
    setCms(updatedCms);
    setCmsVersions(nextVersions);
    onStorefrontDataChanged();
  }

  async function handleRestoreCmsVersion(ver: CmsVersionEntry) {
    try {
      const restoredCms: SiteCMSConfig = { ...ver.cms };
      setCms(restoredCms);
      const nextVersions = await saveAdminCms(
        restoredCms,
        tracking
          ? {
              metaPixelId: tracking.metaPixelId,
              gtmContainerId: tracking.gtmContainerId,
              tiktokPixelId: tracking.tiktokPixelId,
              ga4MeasurementId: tracking.ga4MeasurementId,
            }
          : undefined,
        {
          label: `Restored from: ${ver.label}`,
          savedBy: adminName || authUser?.email || 'DP Fashion Admin',
        }
      );
      setCmsVersions(nextVersions);
      onStorefrontDataChanged();
      showNotice(
        lang === 'bn'
          ? `পূর্ববর্তী সংস্করণ "${ver.label}" রিস্টোর করা হয়েছে।`
          : `Restored CMS revision "${ver.label}".`
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  // ---------- CATEGORIES ----------
  function computeCategoryLevel(parentId?: string | null): number {
    if (!parentId) return 0;
    const parent = categories.find((c) => c.id === parentId);
    return parent ? (parent.level ?? 0) + 1 : 1;
  }

  async function handleCreateCategory(e: FormEvent) {
    e.preventDefault();
    if (!newCatBn.trim() || !newCatEn.trim()) return;
    try {
      const parentId = newCatParentId || null;
      const created = await saveCategoryInSupabase({
        slug: newCatEn.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        parentId,
        level: computeCategoryLevel(parentId),
        nameBn: newCatBn,
        nameEn: newCatEn,
        descriptionBn: newCatDescBn,
        descriptionEn: newCatDescEn || newCatDescBn,
        imageUrl: newCatImage,
        sortOrder: Number(newCatSortOrder) || categories.length + 1,
        isActive: newCatIsActive,
        isCore: false,
      });
      setCategories((prev) => [...prev, created].sort((a, b) => a.sortOrder - b.sortOrder));
      setNewCatBn('');
      setNewCatEn('');
      setNewCatDescBn('');
      setNewCatDescEn('');
      setNewCatParentId('');
      onStorefrontDataChanged();
      showNotice(lang === 'bn' ? 'নতুন ক্যাটাগরি যোগ হয়েছে।' : 'Category added.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleSaveEditedCategory(e: FormEvent) {
    e.preventDefault();
    if (!editingCat) return;
    try {
      const normalized: Category = {
        ...editingCat,
        level: computeCategoryLevel(editingCat.parentId),
      };
      const updated = await saveCategoryInSupabase(normalized);
      setCategories((prev) =>
        prev.map((c) => (c.id === editingCat.id ? updated : c)).sort((a, b) => a.sortOrder - b.sortOrder)
      );
      setEditingCat(null);
      onStorefrontDataChanged();
      showNotice(lang === 'bn' ? 'ক্যাটাগরি আপডেট হয়েছে।' : 'Category updated.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleDeleteCategory(cat: Category) {
    if (cat.isCore) {
      setErrorMsg(
        lang === 'bn'
          ? 'মূল ৩টি ক্যাটাগরি মুছে ফেলা যাবে না (নাম বা বিবরণ এডিট করা যাবে)।'
          : 'Core signature categories are protected by database rules and cannot be deleted.'
      );
      return;
    }
    setCascadeDeleteTarget(cat);
  }

  async function handleConfirmDeleteCategory(cascade: boolean) {
    const cat = cascadeDeleteTarget;
    if (!cat) return;
    setCascadeDeleting(true);
    try {
      const res = await deleteCategoryInSupabase(cat.id, { cascade });
      if (cascade) {
        const descIds = new Set(getDescendantCategoryIds(categories, cat.id));
        descIds.add(cat.id);
        setCategories((prev) => prev.filter((c) => !descIds.has(c.id)));
        setProducts((prev) =>
          prev.filter(
            (p) => !descIds.has(p.categoryId) && !(p.subcategoryId && descIds.has(p.subcategoryId))
          )
        );
        if (catalogParentFilter === cat.id) setCatalogParentFilter('');
        if (catalogSubFilter === cat.id) setCatalogSubFilter('');
        showNotice(
          lang === 'bn'
            ? `"${cat.nameEn}" এবং এর সব সাবক্যাটাগরি/পণ্য স্থায়ীভাবে মুছে ফেলা হয়েছে।`
            : `Cascade deleted "${cat.nameEn}" (${res.deletedCategories ?? 1} categories, ${res.deletedProducts ?? 0} products removed).`
        );
      } else {
        setCategories((prev) => prev.filter((c) => c.id !== cat.id));
        showNotice(`Category "${cat.nameEn}" removed.`);
      }
      setCascadeDeleteTarget(null);
      onStorefrontDataChanged();
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setCascadeDeleting(false);
    }
  }

  // ---------- PRODUCTS ----------
  const topLevelCategories = useMemo(
    () => categories.filter((c) => !c.parentId || c.level === 0),
    [categories]
  );

  const availableSubcategoriesForProd = useMemo(() => {
    const descIds = new Set(getDescendantCategoryIds(categories, prodCatId));
    return categories.filter((c) => c.id !== prodCatId && descIds.has(c.id));
  }, [categories, prodCatId]);

  function resetProductForm() {
    setEditingProdId(null);
    setProdTitleBn('');
    setProdTitleEn('');
    setProdSubBn('');
    setProdSubEn('');
    setProdDescBn('');
    setProdDescEn('');
    setProdFabric('Georgette');
    setProdWorkType('Embroidery');
    setProdCollection('');
    setProdPieceDetailsEn('');
    setProdPieceDetailsBn('');
    setProdSeoTitle('');
    setProdSeoDesc('');
    setProdTagsText('');
    setProdSizesText('');
    setProdColorsText('');
    setProdSubcategoryId('');
    setProdPrice(2800);
    setProdComparePrice('');
    setProdSku(`DP-${Math.floor(100 + Math.random() * 900)}`);
    setProdImages(['/src/assets/images/dp_georgette_embroidery_1796980745198.jpg']);
    setProdColorOptions([]);
    setProdVariants([EMPTY_VARIANT()]);
    setProdFeatured(true);
    setProdIsActive(true);
    setProdInOfferPage(false);
    setProdPromoVideoUrl('');
    setVideoAdvice('');
  }

  function startEditProduct(p: Product) {
    setEditingProdId(p.id);
    setProdTitleBn(p.titleBn);
    setProdTitleEn(p.titleEn);
    setProdSubBn(p.subtitleBn);
    setProdSubEn(p.subtitleEn);
    setProdDescBn(p.descriptionBn);
    setProdDescEn(p.descriptionEn);
    setProdFabric(p.fabric || 'Georgette');
    setProdWorkType(p.workType || 'Embroidery');
    setProdCollection(p.collection || '');
    setProdPieceDetailsEn(p.pieceDetailsEn || '');
    setProdPieceDetailsBn(p.pieceDetailsBn || '');
    setProdSeoTitle(p.seoTitle || '');
    setProdSeoDesc(p.seoDescription || '');
    setProdTagsText((p.tags || []).join(', '));
    setProdSizesText((p.sizes || []).join(', '));
    setProdColorsText((p.colors || []).join(', '));
    setProdCatId(p.categoryId);
    setProdSubcategoryId(p.subcategoryId || '');
    setProdPrice(p.priceBDT);
    setProdComparePrice(p.compareAtPriceBDT ? String(p.compareAtPriceBDT) : '');
    setProdSku(p.sku);
    setProdImages(
      p.images && p.images.length > 0
        ? [...p.images]
        : ['/src/assets/images/dp_georgette_embroidery_1796980745198.jpg']
    );
    setProdColorOptions(Array.isArray(p.colorOptions) ? p.colorOptions.map((c) => ({ ...c, images: [...(c.images || [])] })) : []);
    setProdVariants(
      p.variants && p.variants.length > 0
        ? p.variants.map((v) => ({ ...v, priceDeltaBDT: v.priceDeltaBDT || 0 }))
        : [EMPTY_VARIANT()]
    );
    setProdFeatured(p.featured);
    setProdIsActive(p.isActive);
    setProdInOfferPage(Boolean(p.inOfferPage));
    setProdPromoVideoUrl(p.promoVideoUrl || '');
    setVideoAdvice('');
  }

  async function handleUploadProductVideo(file: File) {
    const advice = assessVideoCompressionAdvice(file);
    setVideoAdvice(lang === 'bn' ? advice.messageBn : advice.messageEn);
    if (advice.level === 'error') {
      setErrorMsg(lang === 'bn' ? advice.messageBn : advice.messageEn);
      return;
    }
    setUploadingVideo(true);
    try {
      const stats = await uploadVideoToStorage(file, 'products');
      setProdPromoVideoUrl(stats.url);
      showNotice(
        lang === 'bn'
          ? 'প্রোডাক্ট শোকেস ভিডিও আপলোড হয়েছে।'
          : 'Product showcase video uploaded.'
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setUploadingVideo(false);
    }
  }

  async function handleSaveProduct(e: FormEvent) {
    e.preventDefault();
    if (!prodTitleBn.trim() || !prodTitleEn.trim()) return;
    const trimmedVideoUrl = prodPromoVideoUrl.trim();
    if (trimmedVideoUrl && !isSafeMediaUrl(trimmedVideoUrl)) {
      setErrorMsg(
        lang === 'bn'
          ? 'সঠিক HTTPS বা আপলোডকৃত MP4/WebM ভিডিও URL দিন।'
          : 'Please provide a valid HTTPS or uploaded MP4/WebM showcase video URL.'
      );
      return;
    }
    const validVariants = prodVariants.filter((v) => v.labelEn.trim() || v.labelBn.trim());
    if (validVariants.length === 0) {
      setErrorMsg('Product must have at least one variant.');
      return;
    }

    const tags = prodTagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    const sizes = prodSizesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    const colors = prodColorsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    try {
      const saved = await saveProductInSupabase({
        id: editingProdId || undefined,
        slug: prodTitleEn.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        categoryId: prodCatId,
        subcategoryId: prodSubcategoryId || undefined,
        titleBn: prodTitleBn,
        titleEn: prodTitleEn,
        subtitleBn: prodSubBn,
        subtitleEn: prodSubEn,
        descriptionBn: prodDescBn,
        descriptionEn: prodDescEn,
        fabric: prodFabric.trim() || undefined,
        workType: prodWorkType.trim() || undefined,
        collection: prodCollection.trim() || undefined,
        pieceDetailsEn: prodPieceDetailsEn.trim() || undefined,
        pieceDetailsBn: prodPieceDetailsBn.trim() || undefined,
        seoTitle: prodSeoTitle,
        seoDescription: prodSeoDesc,
        tags,
        sizes,
        colors,
        sku: prodSku,
        priceBDT: Number(prodPrice),
        compareAtPriceBDT: prodComparePrice ? Number(prodComparePrice) : undefined,
        images: prodImages,
        promoVideoUrl: trimmedVideoUrl || undefined,
        colorOptions: prodColorOptions.length > 0 ? prodColorOptions : undefined,
        variants: validVariants.map((v) => ({
          ...v,
          stock: Math.max(0, Number(v.stock) || 0),
          priceDeltaBDT: Number(v.priceDeltaBDT) || 0,
        })),
        featured: prodFeatured,
        isActive: prodIsActive,
        inOfferPage: prodInOfferPage,
      });

      if (editingProdId) {
        setProducts((prev) => prev.map((x) => (x.id === editingProdId ? saved : x)));
      } else {
        setProducts((prev) => [saved, ...prev]);
      }
      resetProductForm();
      onStorefrontDataChanged();
      showNotice(
        lang === 'bn'
          ? 'প্রোডাক্ট ও স্টক সংরক্ষিত হয়েছে।'
          : 'Product & live stock saved.'
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleDeleteProduct(id: string) {
    try {
      await deleteProductInSupabase(id);
      setProducts((prev) => prev.filter((p) => p.id !== id));
      onStorefrontDataChanged();
      showNotice('Product deleted.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  // ---------- PROMO PAGES ----------
  async function handleCreatePromo(e: FormEvent) {
    e.preventDefault();
    if (!newPromoTitleBn.trim() || !newPromoTitleEn.trim() || !newPromoProductId) return;
    const prod = products.find((p) => p.id === newPromoProductId);
    try {
      const created = await savePromoPageInSupabase({
        slug: newPromoTitleEn.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        titleBn: newPromoTitleBn,
        titleEn: newPromoTitleEn,
        eyebrowBn: 'বিশেষ প্রমোশনাল অফার',
        eyebrowEn: 'Exclusive Campaign Offer',
        subtitleBn: prod?.subtitleBn || '',
        subtitleEn: prod?.subtitleEn || '',
        productId: newPromoProductId,
        offerPriceBDT: Number(newPromoPrice) || 3500,
        benefitsBn: ['সারা দেশে দ্রুত ডেলিভারি', 'অরিজিনাল মানের গ্যারান্টি'],
        benefitsEn: ['Fast nationwide delivery', 'Authentic atelier quality guarantee'],
        heroImageUrl: prod?.images[0] || '/src/assets/images/dp_georgette_embroidery_1796980745198.jpg',
        promoVideoCaptionBn: 'সীমিত সময়ের বুটিক অফার',
        promoVideoCaptionEn: 'Limited seasonal boutique offer',
        isPublished: true,
      });
      setPromoPages((prev) => [created, ...prev]);
      setNewPromoTitleBn('');
      setNewPromoTitleEn('');
      onStorefrontDataChanged();
      showNotice('Promo funnel created.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleDeletePromo(id: string) {
    try {
      await deletePromoPageInSupabase(id);
      setPromoPages((prev) => prev.filter((p) => p.id !== id));
      onStorefrontDataChanged();
      showNotice('Promo funnel deleted.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  // ---------- PROMO CODES CRUD ----------
  function resetPromoCodeForm() {
    setEditingCodeId(null);
    setCodeValue('');
    setCodeDescBn('');
    setCodeDescEn('');
    setCodePercent(10);
    setCodeMinOrder(2000);
    setCodeMaxDiscount('1500');
    setCodeUsageLimit('250');
    setCodeExpiresAt('2027-12-31');
    setCodeIsActive(true);
  }

  function startEditPromoCode(pc: PromoCode) {
    setEditingCodeId(pc.id);
    setCodeValue(pc.code);
    setCodeDescBn(pc.descriptionBn);
    setCodeDescEn(pc.descriptionEn);
    setCodePercent(pc.discountPercent);
    setCodeMinOrder(pc.minOrderBDT);
    setCodeMaxDiscount(pc.maxDiscountBDT ? String(pc.maxDiscountBDT) : '');
    setCodeUsageLimit(pc.usageLimit ? String(pc.usageLimit) : '');
    setCodeExpiresAt(pc.expiresAt ? pc.expiresAt.slice(0, 10) : '2027-12-31');
    setCodeIsActive(pc.isActive);
  }

  async function handleSavePromoCode(e: FormEvent) {
    e.preventDefault();
    if (!codeValue.trim()) return;
    try {
      const existing = editingCodeId ? promoCodes.find((x) => x.id === editingCodeId) : undefined;
      const saved = await savePromoCodeInSupabase({
        id: editingCodeId || undefined,
        code: codeValue.trim().toUpperCase(),
        descriptionBn: codeDescBn || `${codePercent}% ছাড়`,
        descriptionEn: codeDescEn || `${codePercent}% off order`,
        discountPercent: Number(codePercent) || 10,
        minOrderBDT: Number(codeMinOrder) || 0,
        maxDiscountBDT: codeMaxDiscount ? Number(codeMaxDiscount) : undefined,
        startsAt: existing?.startsAt || new Date().toISOString(),
        expiresAt: codeExpiresAt
          ? `${codeExpiresAt}T23:59:59.000Z`
          : '2027-12-31T23:59:59.000Z',
        usageLimit: codeUsageLimit ? Number(codeUsageLimit) : undefined,
        usedCount: existing?.usedCount ?? 0,
        isActive: codeIsActive,
      });
      if (editingCodeId) {
        setPromoCodes((prev) => prev.map((x) => (x.id === editingCodeId ? saved : x)));
      } else {
        setPromoCodes((prev) => [saved, ...prev]);
      }
      resetPromoCodeForm();
      onStorefrontDataChanged();
      showNotice(
        lang === 'bn'
          ? `প্রমো কোড ${saved.code} সংরক্ষিত হয়েছে।`
          : `Promo code ${saved.code} saved.`
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleDeletePromoCode(id: string) {
    try {
      await deletePromoCodeInSupabase(id);
      setPromoCodes((prev) => prev.filter((x) => x.id !== id));
      onStorefrontDataChanged();
      showNotice('Promo code deleted.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  // ---------- ORDERS & SUPPORT TICKETS ----------
  async function handleOrderUpdate(
    order: Order,
    patch: {
      status?: OrderStatus;
      paymentVerificationStatus?: PaymentVerificationStatus;
      paymentRejectionReason?: string;
      reviewRequired?: boolean;
      reviewAction?: string;
    }
  ) {
    try {
      await updateOrderStatusInSupabase({
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: patch.status,
        paymentVerificationStatus: patch.paymentVerificationStatus,
        paymentRejectionReason: patch.paymentRejectionReason,
        reviewRequired: patch.reviewRequired,
        reviewAction: patch.reviewAction,
      });
      const nowIso = new Date().toISOString();
      const verifier = authUser?.email || adminName || authUser?.uid || 'Admin';
      const prevStatus = order.status;
      const nextStatus = patch.status || prevStatus;
      const auditPatch: Partial<Order> = { ...patch };
      if (patch.status === 'delivered' && !order.deliveredAt) {
        auditPatch.deliveredAt = nowIso;
      } else if (patch.status === 'settled') {
        auditPatch.deliveredAt = order.deliveredAt || nowIso;
        auditPatch.settledAt = order.settledAt || nowIso;
        if (order.paymentVerificationStatus === 'pending_cod' && !patch.paymentVerificationStatus) {
          auditPatch.paymentVerificationStatus = 'verified';
          auditPatch.paymentVerifiedBy = verifier;
          auditPatch.paymentVerifiedAt = nowIso;
        }
      } else if (patch.status === 'returned_to_sender') {
        auditPatch.returnedAt = order.returnedAt || nowIso;
      }
      if (patch.paymentVerificationStatus === 'verified') {
        auditPatch.paymentVerifiedBy = verifier;
        auditPatch.paymentVerifiedAt = nowIso;
        auditPatch.paymentRejectionReason = undefined;
      } else if (patch.paymentVerificationStatus === 'failed') {
        auditPatch.paymentVerifiedBy = verifier;
        auditPatch.paymentVerifiedAt = nowIso;
      }

      // Optimistically update statusCounts, historyCounts & dailySettlement
      if (patch.status && nextStatus !== prevStatus) {
        if (prevStatus === 'settled' || prevStatus === 'returned_to_sender') {
          setHistoryCounts((prev) => ({
            ...prev,
            [prevStatus]: Math.max(0, prev[prevStatus] - 1),
          }));
        } else {
          setStatusCounts((prev) => ({
            ...prev,
            [prevStatus]: Math.max(0, prev[prevStatus] - 1),
          }));
        }

        if (nextStatus === 'settled' || nextStatus === 'returned_to_sender') {
          setHistoryCounts((prev) => ({
            ...prev,
            [nextStatus]: prev[nextStatus] + 1,
          }));
          if (nextStatus === 'settled') {
            setDailySettlement((prev) => ({
              ...prev,
              settledCount: prev.settledCount + 1,
              settledAmountBDT: prev.settledAmountBDT + Number(order.totalBDT || 0),
            }));
          } else {
            setDailySettlement((prev) => ({
              ...prev,
              returnedTodayCount: prev.returnedTodayCount + 1,
            }));
          }
        } else {
          setStatusCounts((prev) => ({
            ...prev,
            [nextStatus]: prev[nextStatus] + 1,
          }));
        }
      }

      // Drop rows that no longer match active filter
      const matchesFilter = (st: OrderStatus) => {
        if (ordersStatusFilter === 'history') {
          return st === 'settled' || st === 'returned_to_sender';
        }
        if (ordersStatusFilter === 'all') {
          return st !== 'settled' && st !== 'returned_to_sender';
        }
        return st === ordersStatusFilter;
      };

      const updatedOrder: Order = { ...order, ...auditPatch };
      if (!matchesFilter(updatedOrder.status)) {
        setOrders((prev) => prev.filter((o) => o.id !== order.id));
        setOrdersTotal((prev) => Math.max(0, prev - 1));
      } else {
        setOrders((prev) => prev.map((o) => (o.id === order.id ? updatedOrder : o)));
      }
      if (inspectOrder?.id === order.id) {
        setInspectOrder(updatedOrder);
      }

      if (authUser) {
        const now = new Date();
        const monthStartIso = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).toISOString();
        const todayEndIso = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString();
        void authUser
          .getIdToken()
          .then((token) =>
            Promise.allSettled([
              fetchAdminAnalyticsReport({ fromIso: monthStartIso, toIso: todayEndIso, authToken: token }),
              fetchAdminOrdersPage({
                page: ordersPage,
                limit: 20,
                status: ordersStatusFilter,
                search: ordersSearch,
                authToken: token,
              }),
            ])
          )
          .then(([analyticsRes, refreshedOrdersRes]) => {
            if (analyticsRes.status === 'fulfilled') {
              setOrderAnalytics(analyticsRes.value.orderAnalytics);
              setTrafficSummary(analyticsRes.value.trafficSummary);
            }
            if (refreshedOrdersRes.status === 'fulfilled') {
              setOrders(refreshedOrdersRes.value.rows);
              setOrdersPage(refreshedOrdersRes.value.page);
              setOrdersTotal(refreshedOrdersRes.value.total);
              setStatusCounts(refreshedOrdersRes.value.statusCounts);
              setHistoryCounts(refreshedOrdersRes.value.historyCounts);
              setDailySettlement(refreshedOrdersRes.value.dailySettlement);
            }
          })
          .catch(() => {
            // Non-blocking refresh
          });
      }
      showNotice(
        patch.status === 'settled'
          ? `Order ${order.orderNumber} settled — moved to History.`
          : patch.status === 'returned_to_sender'
            ? `Order ${order.orderNumber} marked Returned to Sender (stock restored).`
            : 'Order status synced to Orders & Tracking.'
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleTicketStatus(ticketId: string, status: SupportTicket['status']) {
    try {
      await updateSupportTicketStatusInSupabase(ticketId, status);
      setSupportTickets((prev) => prev.map((t) => (t.id === ticketId ? { ...t, status } : t)));
      showNotice('Support ticket status updated.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  function handleExportOrdersCsv() {
    triggerCsvDownload(
      `dp-orders-page-${ordersPage}-${new Date().toISOString().slice(0, 10)}.csv`,
      buildOrdersCsv(orders)
    );
  }

  async function handleExportAllOrdersCsv() {
    if (!authUser || !isAdmin) return;
    setExportingAllOrders(true);
    try {
      const allOrders = await fetchAllAdminOrdersForExport({
        status: ordersStatusFilter,
        search: ordersSearch,
      });
      triggerCsvDownload(
        `dp-orders-all-${new Date().toISOString().slice(0, 10)}.csv`,
        buildOrdersCsv(allOrders)
      );
      showNotice(`Exported ${allOrders.length} orders to CSV.`);
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setExportingAllOrders(false);
    }
  }

  async function handleExportCustomersCsv() {
    if (!authUser || !isAdmin) return;
    setExportingCustomers(true);
    try {
      const allCustomers = await fetchAllAdminCustomersForExport();
      triggerCsvDownload(
        `dp-customers-${new Date().toISOString().slice(0, 10)}.csv`,
        buildCustomersCsv(allCustomers)
      );
      showNotice(`Exported ${allCustomers.length} customer records to CSV.`);
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setExportingCustomers(false);
    }
  }

  async function handleRefreshAdmins() {
    setLoadingAdmins(true);
    try {
      const [roleSettled, accountsSettled] = await Promise.allSettled([
        authUser
          ? fetchCurrentAdminRole(
              authUser.uid,
              authUser.email || undefined,
              authUser.emailVerified,
              isMockUserObject(authUser)
            )
          : Promise.resolve(null),
        fetchAdminAccounts(),
      ]);
      if (roleSettled.status === 'fulfilled') {
        setCurrentAdminRole(roleSettled.value);
      } else {
        setErrorMsg(parseError(roleSettled.reason));
      }
      if (accountsSettled.status === 'fulfilled') {
        setAdminAccounts(accountsSettled.value);
      } else {
        setErrorMsg(parseError(accountsSettled.reason));
      }
    } finally {
      setLoadingAdmins(false);
    }
  }

  async function handleManageAdminAccount(params: {
    targetUid: string;
    targetEmail: string;
    role: AdminRole;
    action: 'upsert' | 'delete';
  }) {
    setAdminsBusy(true);
    setErrorMsg('');
    try {
      const updated = await manageAdminAccount(params);
      setAdminAccounts(updated);
      showNotice(
        params.action === 'delete'
          ? `Revoked admin access for ${params.targetEmail}.`
          : `Saved role "${params.role}" for ${params.targetEmail}.`
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setAdminsBusy(false);
    }
  }

  // ---------- TRACKING & CLOUDFLARE WORKER AGENTS ----------
  async function handleSaveIntegrations(e: FormEvent) {
    e.preventDefault();
    if (!tracking || !agentConfig || !cms) return;
    try {
      await saveAdminIntegrations({ tracking, agentConfig, cms });
      onStorefrontDataChanged();
      showNotice('Tracking & Agent settings saved.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleTestCapiRelay() {
    setCapiTestOutput('Sending server-side Meta CAPI test event...');
    try {
      const eventId = `test-${Date.now()}`;
      const res = await fetch('/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventName: 'PageView',
          eventId,
          eventSourceUrl: window.location.href,
          valueBDT: 0,
          currency: 'BDT',
          userData: { email: authUser?.email || undefined },
        }),
      });
      const data = await res.json().catch(() => ({}));
      void trackStoreEvent({ eventName: 'PageView', contentName: 'Admin CAPI Diagnostic' });
      setCapiTestOutput(JSON.stringify(data, null, 2));
    } catch (err) {
      setCapiTestOutput(parseError(err));
    }
  }

  async function callAgentA(payload: Record<string, unknown>) {
    if (!authUser) throw new Error('Administrator session required.');
    const idToken = await authUser.getIdToken();
    const includeMockContext = isLocalMockModeEnabled() && isMockUserObject(authUser);
    const res = await fetch('/api/agent-a', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        ...payload,
        ...(includeMockContext
          ? {
              // TODO: REMOVE BEFORE PRODUCTION — Supply live catalog context for mock test mode
              mockContext: {
                products,
                categories,
              },
            }
          : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(toReadableErrorMessage(data, 'Agent A request failed.'));
    }
    return data;
  }

  async function handleTestWorkerAi() {
    setAiBusy(true);
    setErrorMsg('');
    try {
      const data = await callAgentA({ action: 'test_connection', lang });
      const slotInfo = data.slotLabel ? ` · ${String(data.slotLabel)}` : '';
      const latencyInfo = typeof data.latencyMs === 'number' ? ` · ${data.latencyMs}ms` : '';
      const failoverInfo = data.failoverUsed ? ' · failover' : '';
      setWorkerStatusText(`[Connected${slotInfo} · ${data.model}${latencyInfo}${failoverInfo}] ${data.text}`);
      showNotice('Agent A Cloudflare Worker connection verified.');
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setAiBusy(false);
    }
  }

  async function handleRunAgentCommand(
    instruction: string,
    confirmHighRisk = false,
    extra?: {
      messages?: Array<{ role: 'user' | 'assistant'; content: string }>;
      lastAffectedProductId?: string;
      idempotencyKey?: string;
      pendingAction?: PendingAgentAction | null;
    }
  ) {
    if (!instruction.trim()) return;
    setAiBusy(true);
    setErrorMsg('');
    if (!confirmHighRisk) {
      setPendingAgentApproval(null);
    }
    try {
      const data = await callAgentA({
        action: 'cms_command',
        instruction,
        lang,
        confirmHighRisk,
        ...(confirmHighRisk && extra?.pendingAction ? { pendingAction: extra.pendingAction } : {}),
        ...(extra?.idempotencyKey ? { idempotencyKey: extra.idempotencyKey } : {}),
        ...(extra?.messages ? { messages: extra.messages } : {}),
        ...(extra?.lastAffectedProductId ? { lastAffectedProductId: extra.lastAffectedProductId } : {}),
        ...(agentConfig?.agentA?.permissions ? { permissions: agentConfig.agentA.permissions } : {}),
        ...(typeof agentConfig?.agentA?.requireApprovalForHighRisk === 'boolean'
          ? { requireApprovalForHighRisk: agentConfig.agentA.requireApprovalForHighRisk }
          : {}),
      });

      const pendingAction =
        data.pending_action && typeof data.pending_action === 'object'
          ? (data.pending_action as PendingAgentAction)
          : null;

      if (data.requiresApproval && !confirmHighRisk) {
        const approvalMsg = String(
          data.message || 'Confirm before applying this live store change.'
        );
        setPendingAgentApproval({
          instruction,
          commandType: String(data.commandType || 'pending_approval'),
          message: approvalMsg,
          pendingAction,
        });
        setAgentCommandOutput(
          `[approval_required · ${data.commandType || 'pending_approval'}] ${approvalMsg}`
        );
        return {
          commandType: String(data.commandType || 'pending_approval'),
          message: approvalMsg,
          executed: false,
          requiresApproval: true,
          pending_action: pendingAction,
          provider: typeof data.provider === 'string' ? data.provider : undefined,
          model: typeof data.model === 'string' ? data.model : undefined,
          slotLabel: typeof data.slotLabel === 'string' ? data.slotLabel : undefined,
          failoverUsed: Boolean(data.failoverUsed),
          latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
          lastAffectedProductId:
            typeof data.lastAffectedProductId === 'string'
              ? data.lastAffectedProductId
              : data.lastAffectedProductId === null
                ? null
                : undefined,
        };
      }

      setPendingAgentApproval(null);
      let executed = Boolean(data.executed);
      let updatedStoreLabel = executed ? ' (Updated)' : '';

      // TODO: REMOVE BEFORE PRODUCTION — Apply mock plan against local mockStore
      if (isLocalMockModeEnabled() && data.mockPlan) {
        const applied = mockApplyAgentACommand(data.mockPlan as AgentACommandPlan);
        executed = applied.executed;
        updatedStoreLabel = applied.executed ? ' (Mock Store Updated)' : '';
      }

      const finalMsg = String(data.message || 'Done.');
      const verifiedSaved = typeof data.verifiedSaved === 'boolean' ? data.verifiedSaved : undefined;
      const draftProduct =
        data.draftProduct && typeof data.draftProduct === 'object'
          ? (data.draftProduct as Record<string, unknown>)
          : null;
      const affectedProductId =
        typeof data.lastAffectedProductId === 'string'
          ? data.lastAffectedProductId
          : data.lastAffectedProductId === null
            ? null
            : undefined;
      const handledInlineInStudio =
        data.commandType === 'prepare_product_draft' ||
        (executed && Boolean(verifiedSaved) && Boolean(affectedProductId));
      if (!handledInlineInStudio) {
        setAgentCommandOutput(
          `[${data.commandType || 'response'}] ${finalMsg}${updatedStoreLabel}`
        );
      }
      if (executed) {
        await loadDashboard();
        onStorefrontDataChanged();
      }
      return {
        commandType: String(data.commandType || 'response'),
        message: finalMsg,
        executed,
        requiresApproval: false,
        provider: typeof data.provider === 'string' ? data.provider : undefined,
        model: typeof data.model === 'string' ? data.model : undefined,
        slotLabel: typeof data.slotLabel === 'string' ? data.slotLabel : undefined,
        failoverUsed: Boolean(data.failoverUsed),
        latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
        lastAffectedProductId: affectedProductId,
        draftProduct,
        verifiedSaved,
      };
    } catch (err) {
      const errText = parseError(err);
      setPendingAgentApproval(null);
      setErrorMsg(errText);
      return {
        commandType: 'error',
        message: errText,
        executed: false,
      };
    } finally {
      setAiBusy(false);
    }
  }

  async function handleGenerateSeoPack(e: FormEvent) {
    e.preventDefault();
    if (!seoTopic.trim()) return;
    setAiBusy(true);
    setErrorMsg('');
    try {
      const data = await callAgentA({
        action: 'generate_seo',
        topic: seoTopic,
        categoryName: seoCategoryName,
        lang,
        ...(agentConfig?.agentA?.permissions ? { permissions: agentConfig.agentA.permissions } : {}),
      });
      setGeneratedSeoPack(data.seoPack as GeneratedSeoPack);
      showNotice('SEO copy & metadata pack generated via Store Manager AI.');
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setAiBusy(false);
    }
  }

  function handleApplySeoPackToProductForm(pack: GeneratedSeoPack) {
    setProdTitleBn(pack.titleBn);
    setProdTitleEn(pack.titleEn);
    setProdSubBn(pack.subtitleBn);
    setProdSubEn(pack.subtitleEn);
    setProdDescBn(pack.descriptionBn);
    setProdDescEn(pack.descriptionEn);
    setProdSeoTitle(pack.seoTitle);
    setProdSeoDesc(pack.seoDescription);
    setProdTagsText((pack.tags || []).join(', '));
    setActiveTab('catalog');
    showNotice('SEO pack pre-filled into the Product Form.');
  }

  function handleEditProductSeo(product: Product) {
    startEditProduct(product);
    setActiveTab('catalog');
  }

  async function handleAnalyzeProductImage(params: {
    imageUrl?: string;
    imageBase64?: string;
    priceHint?: number;
    categoryHint?: string;
  }): Promise<AnalyzedProductDraft | null> {
    setAiBusy(true);
    setErrorMsg('');
    try {
      const data = await callAgentA({
        action: 'analyze_product_image',
        imageUrl: params.imageUrl,
        imageBase64: params.imageBase64,
        priceHint: params.priceHint,
        categoryHint: params.categoryHint,
        saveDraft: true,
        lang,
        ...(agentConfig?.agentA?.permissions ? { permissions: agentConfig.agentA.permissions } : {}),
      });
      const raw = data.analyzedProduct as AnalyzedProductDraft | undefined;
      if (!raw) return null;
      const previewImage =
        params.imageUrl ||
        params.imageBase64 ||
        '/src/assets/images/dp_georgette_embroidery_1796980745198.jpg';
      const draft: AnalyzedProductDraft = {
        ...raw,
        imageUrl: previewImage,
      };
      let savedDraftToCatalog = Boolean(data.savedAsDraft && !isMockUserObject(authUser));
      if (isLocalMockModeEnabled() && isMockUserObject(authUser)) {
        const lowerCat = (params.categoryHint || draft.category || '').toLowerCase();
        const resolvedCatId = lowerCat.includes('lawn')
          ? 'cat-lawn'
          : lowerCat.includes('cotton')
            ? 'cat-cotton'
            : 'cat-georgette';
        await saveProductInSupabase({
          categoryId: resolvedCatId,
          slug: draft.titleEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
          titleBn: draft.titleBn,
          titleEn: draft.titleEn,
          subtitleBn: draft.shortDescriptionBn,
          subtitleEn: draft.shortDescriptionEn,
          descriptionBn: draft.longDescriptionBn,
          descriptionEn: draft.longDescriptionEn,
          fabric: lowerCat.includes('lawn') ? 'Lawn' : lowerCat.includes('cotton') ? 'Cotton' : 'Georgette',
          workType: 'Embroidery',
          seoTitle: draft.titleEn,
          seoDescription: draft.shortDescriptionEn,
          tags: draft.seoTags || [],
          colors: draft.color ? [draft.color] : undefined,
          sku: `DP-DFT-${Date.now().toString().slice(-4)}`,
          priceBDT: params.priceHint || draft.suggestedPriceBDT || 3400,
          images: [previewImage],
          variants: [EMPTY_VARIANT()],
          featured: false,
          isActive: false,
        });
        savedDraftToCatalog = true;
      }
      if (savedDraftToCatalog) {
        await loadDashboard();
        onStorefrontDataChanged();
      }
      showNotice(
        savedDraftToCatalog
          ? lang === 'bn'
            ? 'ছবি বিশ্লেষণ করে ড্রাফট প্রোডাক্ট সংরক্ষণ করা হয়েছে।'
            : 'AI product draft created from image (saved as inactive draft).'
          : lang === 'bn'
            ? 'ছবি থেকে প্রোডাক্ট ড্রাফট তৈরি হয়েছে।'
            : 'Product draft generated from image.'
      );
      return draft;
    } catch (err) {
      setErrorMsg(parseError(err));
      throw err;
    } finally {
      setAiBusy(false);
    }
  }

  function handleApplyAnalyzedDraftToProductForm(draft: AnalyzedProductDraft) {
    resetProductForm();
    setProdTitleEn(draft.titleEn);
    setProdTitleBn(draft.titleBn);
    setProdSubEn(draft.shortDescriptionEn);
    setProdSubBn(draft.shortDescriptionBn);
    setProdDescEn(draft.longDescriptionEn);
    setProdDescBn(draft.longDescriptionBn);
    setProdSeoTitle(draft.titleEn);
    setProdSeoDesc(draft.shortDescriptionEn);
    setProdTagsText((draft.seoTags || []).join(', '));
    setProdColorsText(draft.color || '');
    if (draft.suggestedPriceBDT > 0) setProdPrice(draft.suggestedPriceBDT);
    if (draft.imageUrl) setProdImages([draft.imageUrl]);
    setProdIsActive(false);
    setActiveTab('catalog');
    showNotice('AI image draft loaded into Product Form.');
  }

  const lowStockCount = useMemo(
    () => products.filter((p) => getTotalProductStock(p) <= 5).length,
    [products]
  );

  const openTicketsCount = useMemo(
    () => supportTickets.filter((t) => t.status !== 'resolved').length,
    [supportTickets]
  );

  // ---------- COMPUTE DAILY SUMMARY METRICS ----------
  const todayUtcDate = new Date().toISOString().slice(0, 10);
  const todayFallbackOrders = useMemo(
    () => orders.filter((o) => (o.createdAt || '').slice(0, 10) === todayUtcDate),
    [orders, todayUtcDate]
  );

  const dailyOrdersCount = orderAnalytics?.todayOrders ?? todayFallbackOrders.length;
  const dailyDeliveryPending = statusCounts.confirmed + statusCounts.shipped;
  const dailyDeliveryDone = statusCounts.delivered;
  const dailyConfirmedTotal = statusCounts.confirmed;
  const dailyCancelledCount =
    orderAnalytics?.todayCancelled ?? statusCounts.cancelled;
  const dailyTotalSell =
    orderAnalytics?.todayRevenue ??
    todayFallbackOrders
      .filter((o) => isOrderRealizedPaidAndDelivered(o))
      .reduce((sum, o) => sum + (o.totalBDT || 0), 0);

  // ---------- ADMIN AUTH GATE ----------
  if (!authUser || !isAdmin) {
    return (
      <div className="min-h-[calc(100vh-11rem)] w-full flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          <SectionReveal>
            <div className="atelier-panel border-dp-accent/40 p-6 sm:p-7 space-y-5 atelier-card-shadow">
              <div className="space-y-1.5 text-center">
                <div className="inline-flex items-center justify-center gap-1.5 text-[11px] text-dp-accent-deep uppercase tracking-[0.2em] font-sans-ui font-semibold">
                  <ShieldCheck className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'অ্যাডমিন CMS' : 'Admin CMS'}</span>
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-semibold text-dp-ink">
                  {lang === 'bn' ? 'DP Fashion অ্যাডমিন CMS' : 'DP Fashion Admin CMS'}
                </h1>
                <p className="text-xs text-dp-ink-soft leading-relaxed">
                  {lang === 'bn'
                    ? 'শুধুমাত্র অনুমোদিত অ্যাডমিন অ্যাকাউন্ট দিয়ে লগইন করুন।'
                    : 'Sign in with an authorized administrator account to continue.'}
                </p>
              </div>

              {authError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {authError}
                </div>
              )}
              {authNotice && (
                <div className="p-3 rounded-lg bg-dp-accent/15 border border-dp-accent/45 text-xs text-dp-ink">
                  {authNotice}
                </div>
              )}

              {passwordRecoveryActive && authUser && (
                <form
                  onSubmit={handleCompleteAdminPasswordRecovery}
                  className="p-4 rounded-xl bg-dp-paper-muted border border-dp-accent/40 space-y-3"
                >
                  <div className="text-xs font-semibold text-dp-ink">
                    {lang === 'bn' ? 'নতুন অ্যাডমিন পাসওয়ার্ড সেট করুন' : 'Set New Admin Password'}
                  </div>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newRecoveryPassword}
                    onChange={(e) => setNewRecoveryPassword(e.target.value)}
                    placeholder="New password (min 6 chars)"
                    className="atelier-input text-xs py-2"
                  />
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="atelier-btn-primary w-full py-2 text-xs disabled:opacity-50"
                  >
                    {authLoading ? (lang === 'bn' ? 'আপডেট হচ্ছে...' : 'Updating...') : 'Update Password'}
                  </button>
                </form>
              )}

              {authUser && !isAdmin ? (
                <div className="space-y-3.5">
                  {checkingAdmin ? (
                    <div className="p-4 rounded-xl bg-dp-paper-muted border border-dp-ink/15 text-xs text-dp-ink space-y-1.5" role="status" aria-live="polite">
                      <div className="flex items-center gap-2 font-semibold">
                        <span
                          className="w-4 h-4 rounded-full border-2 border-dp-accent-deep/30 border-t-dp-accent-deep animate-spin shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          {lang === 'bn'
                            ? 'অ্যাডমিন অনুমতি যাচাই হচ্ছে...'
                            : 'Verifying Administrator Access...'}
                        </span>
                      </div>
                      <p className="leading-relaxed text-dp-ink-soft">
                        Checking administrator permissions for ID{' '}
                        <span className="font-mono-num text-dp-ink">{authUser.uid}</span>.
                      </p>
                    </div>
                  ) : bootstrapStatus?.eligible ? (
                    <div className="p-4 rounded-xl bg-dp-paper-muted border border-dp-accent/50 text-xs text-dp-ink space-y-3">
                      <div className="flex items-center gap-2 font-semibold text-dp-accent-deep">
                        <ShieldCheck className="w-4 h-4" />
                        <span>Initialize Primary Super Admin</span>
                      </div>
                      <p className="leading-relaxed text-dp-ink-soft">
                        Verified account <span className="font-mono-num text-dp-ink">{authUser.email}</span>{' '}
                        is authorized to activate the primary Super Admin role for{' '}
                        <span className="font-mono-num text-dp-ink">{authUser.uid}</span>.
                      </p>
                      <button
                        type="button"
                        disabled={bootstrappingAdmin}
                        onClick={handleClaimInitialSuperAdmin}
                        className="atelier-btn-primary w-full py-2.5 text-xs disabled:opacity-50"
                      >
                        {bootstrappingAdmin
                          ? 'Initializing Super Admin...'
                          : 'Activate Primary Super Admin'}
                      </button>
                    </div>
                  ) : adminAccessDiagnostic &&
                    (adminAccessDiagnostic.reason === 'missing_service_role' ||
                      adminAccessDiagnostic.reason === 'db_query_failed') ? (
                    <div className="p-4 rounded-xl bg-dp-paper-muted border border-dp-accent/50 text-xs text-dp-ink space-y-1.5">
                      <div className="flex items-center gap-2 font-semibold">
                        <ShieldAlert className="w-4 h-4 text-dp-accent-deep" />
                        <span>
                          {lang === 'bn'
                            ? 'সার্ভার অ্যাডমিন যাচাইকরণ সাময়িকভাবে অনুপলব্ধ'
                            : 'Administrator Verification Unavailable'}
                        </span>
                      </div>
                      <p className="leading-relaxed text-dp-ink-soft">
                        Signed in as <span className="font-mono-num text-dp-ink">{authUser.email}</span> (ID:{' '}
                        <span className="font-mono-num text-dp-ink">{authUser.uid}</span>), but the server could
                        not verify administrator permissions right now.
                      </p>
                      <p className="leading-relaxed text-dp-ink-soft">
                        Please contact your technical owner or retry in a moment.
                      </p>
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-1.5">
                      <div className="flex items-center gap-2 font-semibold text-red-900">
                        <ShieldAlert className="w-4 h-4" />
                        <span>{lang === 'bn' ? 'অ্যাডমিন অনুমতি নেই' : 'Administrator Access Denied'}</span>
                      </div>
                      <p className="leading-relaxed">
                        Signed in as <span className="font-mono-num">{authUser.email}</span> (ID:{' '}
                        <span className="font-mono-num">{authUser.uid}</span>), which does not hold
                        an administrator role.
                      </p>
                      {!authUser.emailVerified && (
                        <p className="leading-relaxed text-red-900 font-medium">
                          Your email address is not yet confirmed. Open the verification email link first.
                        </p>
                      )}
                      {bootstrapStatus && bootstrapStatus.bootstrapped && (
                        <p className="leading-relaxed text-red-900">
                          Ask a Super Admin to grant access to your ID in Admin Roles &amp; RBAC.
                        </p>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={onAdminLogout}
                    className="atelier-btn-secondary w-full py-2.5 text-xs"
                  >
                    {lang === 'bn' ? 'সাইন-আউট করে অন্য অ্যাকাউন্ট ব্যবহার করুন' : 'Sign Out & Switch Account'}
                  </button>
                </div>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={handleGoogleAdminSignIn}
                  className="atelier-btn-primary w-full py-3.5 text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {authLoading
                      ? lang === 'bn'
                        ? 'প্রবেশ করা হচ্ছে...'
                        : 'Signing in...'
                      : lang === 'bn'
                        ? 'অ্যাডমিন Google দিয়ে প্রবেশ করুন'
                        : 'Sign In with Admin Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAuthError('');
                    setAuthNotice('');
                    setShowEmailLogin((prev) => !prev);
                  }}
                  className="atelier-btn-secondary w-full py-2.5 text-xs"
                >
                  {showEmailLogin
                    ? lang === 'bn'
                      ? 'ইমেইল ফর্ম লুকান'
                      : 'Hide Email Sign-In'
                    : lang === 'bn'
                      ? 'অ্যাডমিন ইমেইল ও পাসওয়ার্ড দিয়ে লগইন'
                      : 'Sign In with Admin Email & Password'}
                </button>

                {showEmailLogin && (
                  <form
                    onSubmit={handleEmailAdminSignIn}
                    className="p-4 rounded-xl bg-dp-paper-muted border border-dp-ink/12 space-y-3"
                  >
                    <input
                      type="email"
                      required
                      value={adminEmailInput}
                      onChange={(e) => setAdminEmailInput(e.target.value)}
                      placeholder="admin@dpfashion.com"
                      className="atelier-input text-xs py-2"
                    />
                    {!showForgotPassword && (
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={adminPasswordInput}
                        onChange={(e) => setAdminPasswordInput(e.target.value)}
                        placeholder="Password"
                        className="atelier-input text-xs py-2"
                      />
                    )}
                    <button
                      type="submit"
                      disabled={authLoading}
                      className="atelier-btn-primary w-full py-2.5 text-xs disabled:opacity-50"
                    >
                      {authLoading
                        ? lang === 'bn'
                          ? 'অপেক্ষা করুন...'
                          : 'Processing...'
                        : showForgotPassword
                          ? 'Send Password Reset Email'
                          : lang === 'bn'
                            ? 'অ্যাডমিন সাইন-ইন'
                            : 'Sign In as Admin'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError('');
                        setAuthNotice('');
                        setShowForgotPassword((v) => !v);
                      }}
                      className="text-[11px] text-dp-ink-soft hover:text-dp-ink underline"
                    >
                      {showForgotPassword
                        ? 'Back to Admin Sign-In'
                        : 'Forgot Admin Password?'}
                    </button>
                  </form>
                )}

                {isLocalMockModeEnabled() && (
                  /* TODO: REMOVE BEFORE PRODUCTION — Local Test Mode Admin Sign-In */
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError('');
                      setMockSessionRole('admin');
                    }}
                    className="w-full py-3.5 px-4 rounded-full text-xs font-medium flex items-center justify-center gap-2 bg-dp-ink text-dp-on-dark hover:bg-dp-ink/90 border border-dp-accent/45 transition-colors"
                  >
                    <Sparkles className="w-4 h-4 text-dp-accent-dark" />
                    <span>
                      {lang === 'bn'
                        ? 'ডেমো অ্যাডমিন মোড (পাসওয়ার্ড প্রয়োজন নেই)'
                        : 'Enter Demo Admin Mode (No Password Needed)'}
                    </span>
                  </button>
                )}
              </div>
            )}
              </div>
            </SectionReveal>
        </div>
      </div>
    );
  }

  const totalRevenue =
    orderAnalytics?.totalRevenue ??
    orders
      .filter((o) => isOrderRealizedPaidAndDelivered(o))
      .reduce((s, o) => s + (o.totalBDT || 0), 0);
  const totalOrdersCount = orderAnalytics?.totalOrders ?? ordersTotal;
  const totalCustomersCount = orderAnalytics?.totalCustomers ?? customersTotal;

  const reviewAlertCount =
    orders.filter(
      (o) =>
        (Boolean(o.reviewRequired) && o.status === 'pending') ||
        (o.paymentVerificationStatus === 'manual_unverified' && o.status !== 'cancelled')
    ).length +
    supportTickets.filter((t) => t.status === 'open').length +
    lowStockCount;

  const isSuperAdmin = currentAdminRole === 'super_admin';

  const isolatedReviewOrdersCount =
    ordersStatusFilter === 'all' || ordersStatusFilter === 'pending'
      ? orders.filter((o) => Boolean(o.reviewRequired) && o.status === 'pending').length
      : knownPendingReviewCount;
  const ordersInboxCount = Math.max(0, totalOrdersCount - isolatedReviewOrdersCount);

  const tabs: {
    id: AdminTab;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
    alert?: boolean;
    superAdminOnly?: boolean;
  }[] = [
    {
      id: 'orders',
      label: lang === 'bn' ? 'অর্ডার ও ইনবক্স' : 'Orders & Inbox',
      icon: LayoutDashboard,
      count: ordersInboxCount,
    },
    {
      id: 'review',
      label: lang === 'bn' ? 'রিভিউ ও অ্যাকশন' : 'Review & Action',
      icon: ShieldAlert,
      count: reviewAlertCount || undefined,
      alert: reviewAlertCount > 0,
    },
    {
      id: 'analytics',
      label: lang === 'bn' ? 'অ্যানালিটিক্স' : 'Analytics & Reports',
      icon: BarChart3,
    },
    {
      id: 'cms',
      label: lang === 'bn' ? 'সাইট ও লোগো CMS' : 'Site, Logo & CMS',
      icon: Settings,
    },
    {
      id: 'catalog',
      label: lang === 'bn' ? 'ক্যাটাগরি ও প্রোডাক্ট' : 'Categories & Products',
      icon: Package,
      count: products.length,
    },
    {
      id: 'promo',
      label: lang === 'bn' ? 'প্রমো ও ফানেল' : 'Promo Codes & Funnels',
      icon: Sparkles,
      count: promoCodes.length + promoPages.length,
    },
    {
      id: 'payments',
      label: lang === 'bn' ? 'পেমেন্ট কনফিগ' : 'Payment Config',
      icon: CreditCard,
      superAdminOnly: true,
    },
    {
      id: 'tracking',
      label: lang === 'bn' ? 'ট্র্যাকিং, GA4 ও CAPI' : 'Tracking, GA4 & CAPI',
      icon: Activity,
      superAdminOnly: true,
    },
    {
      id: 'seo',
      label: lang === 'bn' ? 'SEO ও সাইটম্যাপ' : 'SEO & Search Console',
      icon: SearchCheck,
      superAdminOnly: true,
    },
    {
      id: 'admins',
      label: lang === 'bn' ? 'অ্যাডমিন ভূমিকা' : 'Admin Roles & RBAC',
      icon: Users,
      count: adminAccounts.length || undefined,
      superAdminOnly: true,
    },
    {
      id: 'ai',
      label: lang === 'bn' ? 'AI ও এজেন্ট' : 'AI & Agents',
      icon: Bot,
      superAdminOnly: true,
    },
    {
      id: 'clients',
      label: lang === 'bn' ? 'ক্লায়েন্ট ও ক্রয় ইতিহাস' : 'Clients & Purchase History',
      icon: UserCheck,
      count: totalCustomersCount || undefined,
    },
    {
      id: 'logs',
      label: lang === 'bn' ? 'সিস্টেম লগ ও ট্রাফিক' : 'System Logs & Traffic',
      icon: Terminal,
      superAdminOnly: true,
    },
  ];

  const visibleTabs = tabs.filter((tab) => !tab.superAdminOnly || isSuperAdmin);

  const visiblePendingInQueue =
    ordersStatusFilter === 'all' || ordersStatusFilter === 'pending'
      ? orders.filter((o) => o.status === 'pending').length
      : 0;
  const pipelinePendingCount = Math.max(Number(statusCounts.pending || 0), visiblePendingInQueue);
  const pipelineConfirmedCount = statusCounts.confirmed;
  const pipelineShippedCount = statusCounts.shipped;
  const pipelineDeliveredCount = statusCounts.delivered;

  const jumpToOrdersPipeline = (status: string) => {
    setOrdersStatusFilter(status);
    setActiveTab('orders');
    void loadOrdersPage(1, status, ordersSearch);
  };

  return (
    <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Slim Horizontal Frosted 2.5D Viewport-Top Floating Toast (z-[120]: 4.5s success, persistent manual X error) */}
      {(notice || errorMsg) && (
        <div
          className="fixed top-4 right-5 max-w-[380px] w-[calc(100vw-2.5rem)] z-[120] space-y-2 pointer-events-none no-print"
          role={errorMsg ? 'alert' : 'status'}
          aria-live={errorMsg ? 'assertive' : 'polite'}
        >
          {notice && (
            <div className="pointer-events-auto frosted-glass-float flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-xs text-dp-ink font-medium">
              <span className="leading-snug truncate">{notice}</span>
              <button
                type="button"
                onClick={() => {
                  if (noticeTimerRef.current !== null) {
                    window.clearTimeout(noticeTimerRef.current);
                    noticeTimerRef.current = null;
                  }
                  setNotice('');
                }}
                aria-label="Dismiss notification"
                className="p-0.5 text-dp-ink-soft hover:text-dp-ink shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {errorMsg && (
            <div className="pointer-events-auto frosted-glass-float flex items-start justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border-amber-500/70 text-xs text-dp-ink font-medium">
              <span className="leading-snug">{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg('')}
                aria-label="Dismiss error"
                className="p-0.5 text-dp-ink-soft hover:text-dp-ink shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-dp-ink/12 no-print">
        <div className="space-y-0.5">
          <div className="text-[10px] uppercase tracking-[0.2em] text-dp-accent-deep font-sans-ui font-semibold">
            DP Fashion · Digital Point Fashion CMS
          </div>
          <h1 className="font-display text-xl md:text-2xl font-semibold text-dp-ink flex flex-wrap items-center gap-2">
            <span>{lang === 'bn' ? 'অ্যাডমিন কন্ট্রোল সেন্টার' : 'DP Fashion Admin'}</span>
            <span className="text-dp-ink-soft font-normal text-sm md:text-base">({adminName})</span>
            {currentAdminRole && (
              <span
                className={`text-[10px] font-sans-ui font-semibold px-2 py-0.5 rounded border ${
                  isSuperAdmin
                    ? 'bg-dp-ink border-dp-ink text-dp-accent-dark'
                    : 'bg-dp-paper-muted border-dp-ink/15 text-dp-ink-soft'
                }`}
              >
                {isSuperAdmin
                  ? 'Super Admin'
                  : currentAdminRole === 'manager'
                    ? 'Manager'
                    : 'Admin (Operations)'}
              </span>
            )}
          </h1>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
          {cms && onPreviewCmsDraft && (
            <button
              type="button"
              onClick={() => onPreviewCmsDraft(cms)}
              className="atelier-btn-secondary px-3 py-1.5 text-xs flex items-center justify-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5 text-dp-accent-deep shrink-0" />
              <span className="truncate">{lang === 'bn' ? 'লাইভ ড্রাফট প্রিভিউ' : 'Live Draft Preview'}</span>
            </button>
          )}
          {/* TODO: REMOVE BEFORE PRODUCTION — Quick reset for local mock test data */}
          {isLocalMockModeEnabled() && isMockUserObject(authUser) && (
            <button
              type="button"
              onClick={async () => {
                resetMockStore();
                loadedAdminTabsRef.current.clear();
                await loadDashboard();
                onStorefrontDataChanged();
                showNotice(
                  lang === 'bn'
                    ? 'মক ডেটাবেজ প্রাথমিক অবস্থায় রিসেট করা হয়েছে।'
                    : 'Mock database reset to initial seed state.'
                );
              }}
              className="atelier-btn-secondary px-3 py-1.5 text-xs flex items-center justify-center gap-1.5 border-dashed border-dp-accent-deep/60 text-dp-accent-deep"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{lang === 'bn' ? 'মক ডেটা রিসেট' : 'Reset Mock Data'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onAdminLogout}
            className="atelier-btn-secondary px-3.5 py-1.5 text-xs flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5 text-dp-accent-deep shrink-0" />
            <span className="truncate">{lang === 'bn' ? 'অ্যাডমিন লগআউট' : 'Sign Out Admin'}</span>
          </button>
        </div>
      </div>

      {/* Mobile Tabs */}
      <div className="lg:hidden flex overflow-x-auto gap-1.5 pb-2 border-b border-dp-ink/10 no-scrollbar no-print">
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 border whitespace-nowrap transition-colors shrink-0 ${
                active
                  ? 'bg-dp-ink border-dp-ink text-dp-accent-dark font-semibold'
                  : tab.alert
                    ? 'bg-amber-50/80 border-amber-400 text-amber-900 shadow-[0_0_12px_rgba(245,158,11,0.3)]'
                    : 'bg-dp-paper-elevated border-dp-ink/12 text-dp-ink-soft hover:text-dp-ink'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.alert && !active && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" aria-hidden="true" />
              )}
              {typeof tab.count === 'number' && (
                <span
                  className={`font-mono-num text-[10px] ${
                    active ? 'text-dp-on-dark' : tab.alert ? 'text-amber-700 font-semibold' : 'text-dp-accent-deep'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[224px_1fr] gap-4 items-start">
        <aside className="hidden lg:block sticky top-20 space-y-3.5 no-print">
          <nav aria-label="Admin workspace navigation" className="atelier-panel dp-tactile-panel p-2 space-y-0.5 atelier-card-shadow">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center justify-between gap-1.5 border transition-colors text-left ${
                    active
                      ? 'bg-dp-ink border-dp-ink text-dp-on-dark font-semibold'
                      : tab.alert
                        ? 'border-amber-400/75 bg-amber-50/75 text-amber-950 shadow-[0_0_0_1px_rgba(245,158,11,0.3),0_0_16px_rgba(245,158,11,0.22)] hover:bg-amber-100/70'
                        : 'border-transparent text-dp-ink-soft hover:text-dp-ink hover:bg-dp-paper-muted'
                  }`}
                >
                  <span className="flex items-start gap-2 min-w-0">
                    <Icon
                      className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                        active
                          ? 'text-dp-accent-dark'
                          : tab.alert
                            ? 'text-amber-600'
                            : 'text-dp-ink-soft'
                      }`}
                    />
                    <span className="min-w-0">
                      <span className="block truncate leading-tight">{tab.label}</span>
                      {tab.superAdminOnly && (
                        <span
                          className={`block text-[9px] leading-tight mt-0.5 ${
                            active ? 'text-dp-accent-dark/85' : 'text-dp-accent-deep/85'
                          }`}
                        >
                          *Super Admin Only
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {tab.alert && (
                      <span
                        className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"
                        aria-hidden="true"
                      />
                    )}
                    {typeof tab.count === 'number' && (
                      <span
                        className={`font-mono-num text-[10px] ${
                          active
                            ? 'text-dp-accent-dark'
                            : tab.alert
                              ? 'text-amber-700 font-semibold'
                              : 'text-dp-accent-deep'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Animated Daily Summary Box (Exact AppX v2.0 Lower-Left Headings) */}
          <div className="dp-daily-summary-shake atelier-panel overflow-hidden border-dp-accent/55 atelier-card-shadow">
            <div className="px-3.5 py-2.5 bg-dp-ink text-dp-on-dark flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-dp-accent-dark animate-pulse" />
                <span className="text-[10px] uppercase tracking-[0.18em] font-sans-ui font-semibold text-dp-accent-dark">
                  {lang === 'bn' ? 'আজকের সারাংশ' : 'DAILY SUMMARY'}
                </span>
              </div>
              <span className="font-mono-num text-[10px] text-dp-on-dark/65">
                {todayUtcDate.slice(5)}
              </span>
            </div>

            <div className="p-3.5 space-y-2 text-[11px]">
              <div className="flex items-center justify-between text-dp-ink-soft">
                <span>{lang === 'bn' ? 'অর্ডার' : 'Orders'}</span>
                <span className="font-mono-num font-semibold text-dp-ink">{dailyOrdersCount}</span>
              </div>
              <div className="flex items-center justify-between text-dp-ink-soft">
                <span>{lang === 'bn' ? 'কনফার্মড' : 'Confirmed'}</span>
                <span className="font-mono-num font-semibold text-dp-accent-deep">
                  {dailyConfirmedTotal}
                </span>
              </div>
              <div className="flex items-center justify-between text-dp-ink-soft">
                <span>{lang === 'bn' ? 'ডেলিভ পেন্ডিং' : 'Deliv Pending'}</span>
                <span className="font-mono-num font-semibold text-dp-accent">
                  {dailyDeliveryPending}
                </span>
              </div>
              <div className="flex items-center justify-between text-dp-ink-soft">
                <span>{lang === 'bn' ? 'ডেলিভ সম্পন্ন' : 'Deliv Done'}</span>
                <span className="font-mono-num font-semibold text-dp-ink">{dailyDeliveryDone}</span>
              </div>
              <div className="flex items-center justify-between text-dp-ink-soft">
                <span>{lang === 'bn' ? 'বাতিল' : 'Cancelled'}</span>
                <span className="font-mono-num font-semibold text-red-700">
                  {dailyCancelledCount}
                </span>
              </div>
              <div className="pt-1.5 border-t border-dp-ink/10 flex items-center justify-between text-emerald-800">
                <span>{lang === 'bn' ? 'আজ সেটেল্ড' : 'Today Settled'}</span>
                <span className="font-mono-num font-semibold">
                  {dailySettlement.settledCount} · {formatBDT(dailySettlement.settledAmountBDT, lang)}
                </span>
              </div>
              <div className="flex items-center justify-between text-amber-900">
                <span>{lang === 'bn' ? 'রিটার্ন (আজ)' : 'Return Today'}</span>
                <span className="font-mono-num font-semibold">
                  {dailySettlement.returnedTodayCount}
                </span>
              </div>
            </div>

            <div className="px-3.5 py-2.5 bg-dp-paper-muted border-t border-dp-accent/35 flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-dp-ink">
                {lang === 'bn' ? 'মোট বিক্রি' : 'Total Sell'}
              </span>
              <span className="font-mono-num text-sm font-bold text-dp-accent-deep">
                {formatBDT(dailyTotalSell, lang)}
              </span>
            </div>
          </div>
        </aside>

        <div className="min-w-0 space-y-5">
          {/* AppX v2.0 Top Live 4-Card Order Pipeline (clickable filter cards) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 overflow-visible no-print">
            {[
              {
                key: 'pending',
                label: lang === 'bn' ? 'অর্ডার (Pending)' : 'Pending Orders',
                sub: lang === 'bn' ? 'সক্রিয় পেন্ডিং' : 'Active pending',
                count: pipelinePendingCount,
                pulse: pipelinePendingCount > 0,
              },
              {
                key: 'confirmed',
                label: lang === 'bn' ? 'কনফার্মড' : 'Confirmed',
                sub: lang === 'bn' ? 'প্যাকিং ও ডেলিভ পেন্ডিং' : 'Ready to ship',
                count: pipelineConfirmedCount,
                pulse: false,
              },
              {
                key: 'shipped',
                label: lang === 'bn' ? 'শিপড' : 'Shipped',
                sub: lang === 'bn' ? 'কুরিয়ারে আছে' : 'In transit',
                count: pipelineShippedCount,
                pulse: false,
              },
              {
                key: 'delivered',
                label: lang === 'bn' ? 'ডেলিভার্ড' : 'Delivered',
                sub: lang === 'bn' ? 'সম্পন্ন অর্ডার' : 'Completed',
                count: pipelineDeliveredCount,
                pulse: false,
              },
            ].map((card) => {
              const selected = activeTab === 'orders' && ordersStatusFilter === card.key;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => jumpToOrdersPipeline(card.key)}
                  className={`atelier-panel px-4 py-3 text-left transition-colors border ${
                    card.pulse ? 'order-alert-card-pulse ' : 'dp-tactile-card '
                  }${
                    selected
                      ? 'border-dp-ink bg-dp-ink text-dp-on-dark'
                      : card.pulse
                        ? 'border-amber-400/80 bg-white'
                        : 'border-dp-ink/12 bg-white hover:border-dp-accent/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] uppercase tracking-[0.16em] font-semibold ${
                        selected ? 'text-dp-accent-dark' : 'text-dp-ink-soft'
                      }`}
                    >
                      {card.label}
                    </span>
                    {card.pulse && (
                      <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                    )}
                  </div>
                  <div
                    className={`font-mono-num text-2xl font-bold mt-1 ${
                      selected ? 'text-dp-on-dark' : 'text-dp-ink'
                    }`}
                  >
                    {card.count}
                  </div>
                  <div
                    className={`text-[10px] ${
                      selected ? 'text-dp-on-dark/70' : 'text-dp-ink-soft'
                    }`}
                  >
                    {card.sub}
                  </div>
                </button>
              );
            })}
          </div>

          {loadingDash ? (
            <div className="py-12 text-center text-xs text-dp-ink-soft atelier-panel">
              Loading DP Fashion Admin CMS...
            </div>
          ) : (
            <>
              {/* TAB 01: ORDERS & INBOX */}
              {activeTab === 'orders' && (
                <AdminOrdersSection
                  lang={lang}
                  cms={cms}
                  totalRevenue={totalRevenue}
                  totalOrdersCount={totalOrdersCount}
                  productsCount={products.length}
                  lowStockCount={lowStockCount}
                  totalCustomersCount={totalCustomersCount}
                  ticketsTotal={ticketsTotal}
                  orders={orders}
                  ordersPage={ordersPage}
                  ordersTotal={ordersTotal}
                  ordersStatusFilter={ordersStatusFilter}
                  statusCounts={statusCounts}
                  historyCounts={historyCounts}
                  dailySettlement={dailySettlement}
                  setOrdersStatusFilter={setOrdersStatusFilter}
                  ordersSearch={ordersSearch}
                  setOrdersSearch={setOrdersSearch}
                  loadOrdersPage={loadOrdersPage}
                  handleExportOrdersCsv={handleExportOrdersCsv}
                  exportingAllOrders={exportingAllOrders}
                  handleExportAllOrdersCsv={handleExportAllOrdersCsv}
                  handleOrderUpdate={handleOrderUpdate}
                  inspectOrder={inspectOrder}
                  setInspectOrder={setInspectOrder}
                  customers={customers}
                  customersPage={customersPage}
                  customersTotal={customersTotal}
                  loadCustomersPage={loadCustomersPage}
                  exportingCustomers={exportingCustomers}
                  handleExportCustomersCsv={handleExportCustomersCsv}
                  supportTickets={supportTickets}
                  ticketsPage={ticketsPage}
                  loadTicketsPage={loadTicketsPage}
                  handleTicketStatus={handleTicketStatus}
                  emailLogs={emailLogs}
                  loadingEmailLogs={loadingEmailLogs}
                  onRefreshEmailLogs={() => {
                    setLoadingEmailLogs(true);
                    void fetchAdminEmailLogs(25)
                      .then((logs) => setEmailLogs(logs))
                      .catch((err) => setErrorMsg(parseError(err)))
                      .finally(() => setLoadingEmailLogs(false));
                  }}
                  onError={setErrorMsg}
                />
              )}

              {/* TAB: REVIEW & ACTION QUEUE */}
              {activeTab === 'review' && (
                <AdminReviewSection
                  lang={lang}
                  orders={orders}
                  products={products}
                  supportTickets={supportTickets}
                  onOrderUpdate={handleOrderUpdate}
                  onTicketStatus={handleTicketStatus}
                  onOpenOrderInspector={(order) => {
                    setInspectOrder(order);
                    setActiveTab('orders');
                  }}
                  onRestockProduct={(product) => {
                    setCatalogParentFilter(product.categoryId || '');
                    setCatalogSubFilter(product.subcategoryId || '');
                    startEditProduct(product);
                    setActiveTab('catalog');
                  }}
                  onError={setErrorMsg}
                />
              )}

              {/* TAB: CLIENTS & PURCHASE HISTORY (All Admins) */}
              {activeTab === 'clients' && (
                <AdminClientsSection lang={lang} onNotify={showNotice} onError={setErrorMsg} />
              )}

              {/* TAB 2: ANALYTICS & REPORTS */}
              {activeTab === 'analytics' && (
                <AdminAnalyticsSection
                  lang={lang}
                  orders={orders}
                  customers={customers}
                  products={products}
                  trafficSummary={trafficSummary}
                  orderAnalytics={orderAnalytics}
                  loadingAnalytics={loadingAnalytics}
                  exportingAllOrders={exportingAllOrders}
                  onDateRangeChange={handleAnalyticsDateRangeChange}
                  onExportAllOrders={handleExportAllOrdersCsv}
                />
              )}

              {/* TAB 04: SITE, LOGO & CMS (AppX v2.0 Boxes 01–07) */}
              {activeTab === 'cms' && cms && (
                <div className="space-y-4">
                  {/* Sticky Page-Wise Sub-Nav + Right-Side Preview & Save Actions */}
                  <div className="sticky top-[72px] z-20 atelier-panel p-2.5 flex flex-wrap items-center justify-between gap-2 bg-dp-paper-elevated/95 backdrop-blur-sm">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'all', label: 'All' },
                        { id: 'global', label: 'Global' },
                        { id: 'home', label: 'Home' },
                        { id: 'about', label: 'About' },
                        { id: 'contact', label: 'Contact & Policies' },
                        { id: 'faq', label: 'FAQ' },
                        { id: 'typography', label: 'Fonts' },
                      ].map((sub) => {
                        const active = cmsSubTab === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() =>
                              setCmsSubTab(
                                sub.id as
                                  | 'all'
                                  | 'global'
                                  | 'home'
                                  | 'about'
                                  | 'contact'
                                  | 'faq'
                                  | 'layout'
                                  | 'typography'
                              )
                            }
                            className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                              active
                                ? 'bg-dp-ink border-dp-ink text-dp-accent-dark font-semibold'
                                : 'bg-white border-dp-ink/12 text-dp-ink-soft hover:text-dp-ink hover:bg-dp-paper-muted'
                            }`}
                          >
                            {sub.label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-2 ml-auto">
                      {onPreviewCmsDraft && (
                        <button
                          type="button"
                          onClick={() => onPreviewCmsDraft(cms)}
                          className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5 text-dp-accent-deep" />
                          <span>{lang === 'bn' ? 'প্রিভিউ' : 'Preview'}</span>
                        </button>
                      )}
                      <button
                        type="submit"
                        form="admin-cms-editor-form"
                        className="atelier-btn-primary px-3.5 py-1.5 text-xs inline-flex items-center gap-1.5"
                      >
                        <span>{lang === 'bn' ? 'সেভ ও প্রকাশ' : 'Save & Publish'}</span>
                      </button>
                    </div>
                  </div>

                  <form id="admin-cms-editor-form" onSubmit={handleSaveCms} className="space-y-5">
                    <div
                      className={`atelier-panel p-4 sm:p-5 space-y-4 ${
                        cmsSubTab === 'all' || cmsSubTab === 'global' ? '' : 'hidden'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dp-ink/10 pb-3">
                        <div>
                          <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold">
                            Brand Identity &amp; Crest
                          </div>
                          <h2 className="font-display text-lg font-semibold text-dp-ink">
                            {lang === 'bn'
                              ? 'ব্র্যান্ড আইডেন্টিটি, ট্যাগলাইন ও ক্রেস্ট লোগো'
                              : 'Brand Identity, Tagline & Crest Logo'}
                          </h2>
                        </div>
                        <BrandLogoMark
                          logoImageUrl={cms.logoImageUrl}
                          brandName={cms.brandNameEn}
                          logoText={cms.logoText}
                          size="lg"
                          shape="crest"
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Brand Name (English: DP Fashion)
                          </label>
                          <input
                            value={cms.brandNameEn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                brandNameEn: e.target.value,
                                brandNameBn: e.target.value,
                              })
                            }
                            className="atelier-input"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Tagline (EN / BN)
                          </label>
                          <input
                            value={cms.taglineEn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                taglineEn: e.target.value,
                                taglineBn: e.target.value,
                              })
                            }
                            className="atelier-input"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Monogram Fallback
                          </label>
                          <input
                            value={cms.logoText}
                            onChange={(e) => setCms({ ...cms, logoText: e.target.value })}
                            className="atelier-input"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Custom Logo Override URL (Optional)
                          </label>
                          <input
                            value={cms.logoImageUrl}
                            onChange={(e) => setCms({ ...cms, logoImageUrl: e.target.value })}
                            placeholder="Leave empty for built-in dp New Digital Point emblem"
                            className="atelier-input font-mono-num text-xs"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <AdminUploadThumb
                            url={cms.logoImageUrl}
                            alt={lang === 'bn' ? 'ব্র্যান্ড লোগো প্রিভিউ' : 'Brand logo preview'}
                            objectFit="contain"
                            size="sm"
                          />
                          <label className="atelier-btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-xs cursor-pointer">
                            <Upload className="w-4 h-4 text-dp-accent-deep" />
                            <span>Upload Logo to Storage</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                const f = e.target.files?.[0];
                                if (f)
                                  void uploadImageFile(f, 'site', (url) =>
                                    setCms({ ...cms, logoImageUrl: url })
                                  );
                              }}
                            />
                          </label>
                          {cms.logoImageUrl && (
                            <button
                              type="button"
                              onClick={() => setCms({ ...cms, logoImageUrl: '' })}
                              className="atelier-btn-secondary px-3.5 py-2 text-xs"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 02 Home: Hero Slideshow (3–5s), Hero Offer Badge (56–180px), Copy & Headings */}
                    <div
                      className={`atelier-panel p-4 sm:p-5 space-y-4 ${
                        cmsSubTab === 'all' || cmsSubTab === 'home' ? '' : 'hidden'
                      }`}
                    >
                      <div className="border-b border-dp-ink/10 pb-3 text-center">
                        <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold">
                          Home — Hero Slideshow, Offer Badge &amp; Section Copy
                        </div>
                        <h2 className="font-display text-xl sm:text-2xl font-semibold text-dp-ink">
                          Hero Showcase (3–5s Crossfade), Offer Badge &amp; Headings
                        </h2>
                      </div>
                      <AdminHeroCmsPanel
                        lang={lang}
                        cms={cms}
                        setCms={setCms}
                        onUploadImage={uploadImageFile}
                        onNotice={showNotice}
                        onError={setErrorMsg}
                      />
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Announcement (BN)
                          </label>
                          <input
                            value={cms.announcementBn}
                            onChange={(e) => setCms({ ...cms, announcementBn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Announcement (EN)
                          </label>
                          <input
                            value={cms.announcementEn}
                            onChange={(e) => setCms({ ...cms, announcementEn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Hero Headline (BN)
                          </label>
                          <input
                            value={cms.heroTitleBn}
                            onChange={(e) => setCms({ ...cms, heroTitleBn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Hero Headline (EN)
                          </label>
                          <input
                            value={cms.heroTitleEn}
                            onChange={(e) => setCms({ ...cms, heroTitleEn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Hero Subtitle (BN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.heroSubtitleBn}
                            onChange={(e) => setCms({ ...cms, heroSubtitleBn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Hero Subtitle (EN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.heroSubtitleEn}
                            onChange={(e) => setCms({ ...cms, heroSubtitleEn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Primary CTA (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.heroCtaBn}
                              onChange={(e) => setCms({ ...cms, heroCtaBn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.heroCtaEn}
                              onChange={(e) => setCms({ ...cms, heroCtaEn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Secondary CTA (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.heroSecondaryCtaBn}
                              onChange={(e) =>
                                setCms({ ...cms, heroSecondaryCtaBn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.heroSecondaryCtaEn}
                              onChange={(e) =>
                                setCms({ ...cms, heroSecondaryCtaEn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div className="md:col-span-2 flex flex-wrap gap-2.5 items-end">
                          <div className="flex-1 min-w-[200px]">
                            <label className="block text-xs text-dp-ink-soft mb-1.5">
                              Hero Image URL
                            </label>
                            <input
                              value={cms.heroImageUrl}
                              onChange={(e) => setCms({ ...cms, heroImageUrl: e.target.value })}
                              className="atelier-input text-xs py-2 font-mono-num"
                            />
                          </div>
                          <AdminUploadThumb
                            url={cms.heroImageUrl}
                            alt={lang === 'bn' ? 'হিরো ছবি প্রিভিউ' : 'Hero image preview'}
                            objectFit="cover"
                            size="sm"
                          />
                          <label className="atelier-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs cursor-pointer">
                            <Upload className="w-3.5 h-3.5 text-dp-accent-deep" />
                            <span>Upload</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                const f = e.target.files?.[0];
                                if (f)
                                  void uploadImageFile(f, 'site', (url) =>
                                    setCms({ ...cms, heroImageUrl: url })
                                  );
                              }}
                            />
                          </label>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-dp-ink/10">
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Featured Categories Heading (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.featuredCategoriesTitleBn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredCategoriesTitleBn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.featuredCategoriesTitleEn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredCategoriesTitleEn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Featured Categories Subtitle (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.featuredCategoriesSubtitleBn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredCategoriesSubtitleBn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.featuredCategoriesSubtitleEn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredCategoriesSubtitleEn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Featured Products Heading (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.featuredProductsTitleBn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredProductsTitleBn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.featuredProductsTitleEn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredProductsTitleEn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Featured Products Subtitle (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.featuredProductsSubtitleBn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredProductsSubtitleBn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.featuredProductsSubtitleEn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredProductsSubtitleEn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-dp-ink/10">
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Brand Story Eyebrow (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.storyEyebrowBn}
                              onChange={(e) => setCms({ ...cms, storyEyebrowBn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.storyEyebrowEn}
                              onChange={(e) => setCms({ ...cms, storyEyebrowEn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Brand Story Title (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.storyTitleBn}
                              onChange={(e) => setCms({ ...cms, storyTitleBn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.storyTitleEn}
                              onChange={(e) => setCms({ ...cms, storyTitleEn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Brand Story Body (BN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.storyBodyBn}
                            onChange={(e) => setCms({ ...cms, storyBodyBn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Brand Story Body (EN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.storyBodyEn}
                            onChange={(e) => setCms({ ...cms, storyBodyEn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Footer Tagline (BN)
                          </label>
                          <input
                            value={cms.footerTaglineBn}
                            onChange={(e) => setCms({ ...cms, footerTaglineBn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Footer Tagline (EN)
                          </label>
                          <input
                            value={cms.footerTaglineEn}
                            onChange={(e) => setCms({ ...cms, footerTaglineEn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-dp-ink/10">
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Zone 1: Dhaka Delivery (BDT)
                          </label>
                          <input
                            type="number"
                            value={cms.dhakaDeliveryFee}
                            onChange={(e) =>
                              setCms({ ...cms, dhakaDeliveryFee: Number(e.target.value) })
                            }
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Zone 2: Sub-Dhaka (BDT)
                          </label>
                          <input
                            type="number"
                            value={cms.subDhakaDeliveryFee ?? 100}
                            onChange={(e) =>
                              setCms({ ...cms, subDhakaDeliveryFee: Number(e.target.value) })
                            }
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Zone 3: Outside Dhaka (BDT)
                          </label>
                          <input
                            type="number"
                            value={cms.outsideDhakaDeliveryFee}
                            onChange={(e) =>
                              setCms({ ...cms, outsideDhakaDeliveryFee: Number(e.target.value) })
                            }
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Free Shipping Threshold (BDT)
                          </label>
                          <input
                            type="number"
                            value={cms.freeShippingThreshold}
                            onChange={(e) =>
                              setCms({ ...cms, freeShippingThreshold: Number(e.target.value) })
                            }
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                      </div>
                    </div>

                    {/* 03 About Page Box (AppX v2.1: 3A, 3B, 3C) */}
                    <div
                      className={`atelier-panel p-4 sm:p-5 space-y-5 ${
                        cmsSubTab === 'all' || cmsSubTab === 'about' ? '' : 'hidden'
                      }`}
                    >
                      <div className="border-b border-dp-ink/10 pb-3 text-center">
                        <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold">
                          About Page Content
                        </div>
                        <h2 className="font-display text-xl sm:text-2xl font-semibold text-dp-ink">
                          Brand Story &amp; Redesigned /about Showcase
                        </h2>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Centered Story Intro (Bengali)
                          </label>
                          <textarea
                            rows={4}
                            value={cms.pages.aboutBn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, aboutBn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Centered Story Intro (English)
                          </label>
                          <textarea
                            rows={4}
                            value={cms.pages.aboutEn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, aboutEn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                      </div>

                      {/* 3A · Vision & Passion / Mission Boxes */}
                      <div className="rounded-xl border border-dp-ink/12 bg-dp-paper-muted/40 p-4 space-y-3">
                        <div className="text-[10px] uppercase tracking-[0.18em] font-semibold text-dp-accent-deep">
                          Vision &amp; Passion / Mission Boxes
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <input
                            value={cms.pages.aboutVisionTitleBn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutVisionTitleBn: e.target.value } })
                            }
                            placeholder="Vision Title (BN) — আমাদের দৃষ্টিভঙ্গি"
                            className="atelier-input text-xs py-1.5"
                          />
                          <input
                            value={cms.pages.aboutVisionTitleEn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutVisionTitleEn: e.target.value } })
                            }
                            placeholder="Vision Title (EN) — Our Vision"
                            className="atelier-input text-xs py-1.5"
                          />
                          <textarea
                            rows={3}
                            value={cms.pages.aboutVisionBn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutVisionBn: e.target.value } })
                            }
                            placeholder="Vision Body (BN)"
                            className="atelier-input text-xs py-1.5"
                          />
                          <textarea
                            rows={3}
                            value={cms.pages.aboutVisionEn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutVisionEn: e.target.value } })
                            }
                            placeholder="Vision Body (EN)"
                            className="atelier-input text-xs py-1.5"
                          />
                          <input
                            value={cms.pages.aboutPassionTitleBn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutPassionTitleBn: e.target.value } })
                            }
                            placeholder="Passion & Mission Title (BN)"
                            className="atelier-input text-xs py-1.5"
                          />
                          <input
                            value={cms.pages.aboutPassionTitleEn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutPassionTitleEn: e.target.value } })
                            }
                            placeholder="Passion & Mission Title (EN)"
                            className="atelier-input text-xs py-1.5"
                          />
                          <textarea
                            rows={3}
                            value={cms.pages.aboutPassionBn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutPassionBn: e.target.value } })
                            }
                            placeholder="Passion & Mission Body (BN)"
                            className="atelier-input text-xs py-1.5"
                          />
                          <textarea
                            rows={3}
                            value={cms.pages.aboutPassionEn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutPassionEn: e.target.value } })
                            }
                            placeholder="Passion & Mission Body (EN)"
                            className="atelier-input text-xs py-1.5"
                          />
                        </div>
                      </div>

                      {/* 3B · Group Photo Gallery & Showroom Highlight */}
                      <div className="rounded-xl border border-dp-ink/12 bg-dp-paper-muted/40 p-4 space-y-3">
                        <div className="text-[10px] uppercase tracking-[0.18em] font-semibold text-dp-accent-deep">
                          Group Photo Gallery &amp; Showroom Highlight
                        </div>
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="text-xs text-dp-ink-soft">
                              Group Photo Gallery URLs (one per line)
                            </label>
                            <label className="atelier-btn-secondary px-2.5 py-1 text-[11px] cursor-pointer inline-flex items-center gap-1">
                              <Upload className="w-3 h-3 text-dp-accent-deep" />
                              <span>Add Group Photo</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  if (f) {
                                    void uploadImageFile(
                                      f,
                                      'site',
                                      (url) =>
                                        setCms({
                                          ...cms,
                                          pages: {
                                            ...cms.pages,
                                            aboutGroupGalleryUrls: [
                                              ...(cms.pages.aboutGroupGalleryUrls || []),
                                              url,
                                            ],
                                          },
                                        }),
                                      'site'
                                    );
                                  }
                                }}
                              />
                            </label>
                          </div>
                          <textarea
                            rows={3}
                            value={(cms.pages.aboutGroupGalleryUrls || []).join('\n')}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: {
                                  ...cms.pages,
                                  aboutGroupGalleryUrls: e.target.value
                                    .split('\n')
                                    .map((line) => line.trim())
                                    .filter(Boolean),
                                },
                              })
                            }
                            placeholder="https://.../group-photo-1.webp"
                            className="atelier-input text-xs py-1.5 font-mono-num"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            value={cms.pages.aboutShowroomImageUrl || ''}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, aboutShowroomImageUrl: e.target.value },
                              })
                            }
                            placeholder="Flagship Showroom Image URL"
                            className="atelier-input text-xs py-1.5 font-mono-num flex-1 min-w-[220px]"
                          />
                          <label className="atelier-btn-secondary px-2.5 py-1.5 text-[11px] cursor-pointer inline-flex items-center gap-1 shrink-0">
                            <Upload className="w-3 h-3 text-dp-accent-deep" />
                            <span>Upload Showroom Photo</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f) {
                                  void uploadImageFile(
                                    f,
                                    'site',
                                    (url) =>
                                      setCms({
                                        ...cms,
                                        pages: { ...cms.pages, aboutShowroomImageUrl: url },
                                      }),
                                    'site'
                                  );
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>

                      {/* 3C · Showroom Left & Right Side Copy */}
                      <div className="rounded-xl border border-dp-ink/12 bg-dp-paper-muted/40 p-4 space-y-3">
                        <div className="text-[10px] uppercase tracking-[0.18em] font-semibold text-dp-accent-deep">
                          Showroom Left &amp; Right Side Copy
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <input
                            value={cms.pages.aboutShowroomLeftTitleBn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutShowroomLeftTitleBn: e.target.value } })
                            }
                            placeholder="Showroom Left Title (BN)"
                            className="atelier-input text-xs py-1.5"
                          />
                          <input
                            value={cms.pages.aboutShowroomLeftTitleEn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutShowroomLeftTitleEn: e.target.value } })
                            }
                            placeholder="Showroom Left Title (EN)"
                            className="atelier-input text-xs py-1.5"
                          />
                          <textarea
                            rows={2}
                            value={cms.pages.aboutShowroomLeftBodyBn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutShowroomLeftBodyBn: e.target.value } })
                            }
                            placeholder="Showroom Left Body (BN)"
                            className="atelier-input text-xs py-1.5"
                          />
                          <textarea
                            rows={2}
                            value={cms.pages.aboutShowroomLeftBodyEn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutShowroomLeftBodyEn: e.target.value } })
                            }
                            placeholder="Showroom Left Body (EN)"
                            className="atelier-input text-xs py-1.5"
                          />
                          <input
                            value={cms.pages.aboutShowroomRightTitleBn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutShowroomRightTitleBn: e.target.value } })
                            }
                            placeholder="Showroom Right Title (BN) — ভিজিট ও যোগাযোগ"
                            className="atelier-input text-xs py-1.5"
                          />
                          <input
                            value={cms.pages.aboutShowroomRightTitleEn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutShowroomRightTitleEn: e.target.value } })
                            }
                            placeholder="Showroom Right Title (EN) — Visit & Connect"
                            className="atelier-input text-xs py-1.5"
                          />
                          <textarea
                            rows={2}
                            value={cms.pages.aboutShowroomRightBodyBn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutShowroomRightBodyBn: e.target.value } })
                            }
                            placeholder="Showroom Right Intro (BN, optional)"
                            className="atelier-input text-xs py-1.5"
                          />
                          <textarea
                            rows={2}
                            value={cms.pages.aboutShowroomRightBodyEn || ''}
                            onChange={(e) =>
                              setCms({ ...cms, pages: { ...cms.pages, aboutShowroomRightBodyEn: e.target.value } })
                            }
                            placeholder="Showroom Right Intro (EN, optional)"
                            className="atelier-input text-xs py-1.5"
                          />
                        </div>
                      </div>
                    </div>

                    {/* 04 Contact & Policies */}
                    <div
                      className={`atelier-panel p-4 sm:p-5 space-y-4 ${
                        cmsSubTab === 'all' || cmsSubTab === 'contact' ? '' : 'hidden'
                      }`}
                    >
                      <div className="border-b border-dp-ink/10 pb-3 text-center">
                        <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold">
                          Contact, Policies &amp; Social Links
                        </div>
                        <h2 className="font-display text-xl sm:text-2xl font-semibold text-dp-ink">
                          Contact Details, Shipping &amp; Return Policies &amp; Social Links
                        </h2>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Facebook Page URL
                          </label>
                          <input
                            value={cms.socialLinks.facebookUrl}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                socialLinks: { ...cms.socialLinks, facebookUrl: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Instagram URL
                          </label>
                          <input
                            value={cms.socialLinks.instagramUrl}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                socialLinks: { ...cms.socialLinks, instagramUrl: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            TikTok URL
                          </label>
                          <input
                            value={cms.socialLinks.tiktokUrl || ''}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                socialLinks: { ...cms.socialLinks, tiktokUrl: e.target.value },
                              })
                            }
                            placeholder="https://www.tiktok.com/@..."
                            className="atelier-input text-xs py-2"
                          />
                          <p className="text-[10px] text-dp-ink-soft mt-1 leading-snug">
                            {lang === 'bn'
                              ? 'ফাঁকা রাখলে Footer, Contact, About, AI Concierge ও JSON-LD-তে TikTok ও অন্যান্য খালি সোশ্যাল লিংক লুকানো থাকবে।'
                              : 'Blank social URLs (including TikTok) stay hidden across Footer, Contact, About, AI Concierge & JSON-LD sameAs.'}
                          </p>
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            WhatsApp Number
                          </label>
                          <input
                            value={cms.socialLinks.whatsappNumber}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                socialLinks: { ...cms.socialLinks, whatsappNumber: e.target.value },
                              })
                            }
                            placeholder="e.g. 8801XXXXXXXXX"
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Messenger Username
                          </label>
                          <input
                            value={cms.socialLinks.messengerUsername}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                socialLinks: {
                                  ...cms.socialLinks,
                                  messengerUsername: e.target.value,
                                },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Support Phone
                          </label>
                          <input
                            value={cms.pages.contactPhone}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, contactPhone: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Support Email
                          </label>
                          <input
                            value={cms.pages.contactEmail}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, contactEmail: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">Address (BN)</label>
                          <input
                            value={cms.pages.contactAddressBn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, contactAddressBn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">Address (EN)</label>
                          <input
                            value={cms.pages.contactAddressEn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, contactAddressEn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-dp-ink/10">
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Shipping Policy Copy (BN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.pages.shippingPolicyBn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, shippingPolicyBn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Shipping Policy Copy (EN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.pages.shippingPolicyEn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, shippingPolicyEn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Returns & Exchange Policy (BN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.pages.returnsPolicyBn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, returnsPolicyBn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-dp-ink-soft mb-1.5">
                            Returns & Exchange Policy (EN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.pages.returnsPolicyEn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, returnsPolicyEn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                      </div>
                    </div>

                    {/* 05 Bilingual FAQ Editor */}
                    <div
                      className={`atelier-panel p-4 sm:p-5 space-y-4 ${
                        cmsSubTab === 'all' || cmsSubTab === 'faq' ? '' : 'hidden'
                      }`}
                    >
                      <div className="border-b border-dp-ink/10 pb-3 text-center">
                        <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold">
                          Frequently Asked Questions (FAQ)
                        </div>
                        <h2 className="font-display text-xl sm:text-2xl font-semibold text-dp-ink">
                          Bilingual FAQ Editor
                        </h2>
                      </div>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-sm font-semibold text-dp-accent-deep">
                            FAQ Items ({cms.pages.faqItems.length})
                          </h3>
                          <button
                            type="button"
                            onClick={() => {
                              const nextFaq: FAQItem = {
                                id: `faq-${Date.now()}`,
                                questionBn: 'নতুন প্রশ্ন',
                                questionEn: 'New Question',
                                answerBn: 'উত্তর লিখুন',
                                answerEn: 'Write answer here',
                              };
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, faqItems: [...cms.pages.faqItems, nextFaq] },
                              });
                            }}
                            className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5 text-dp-accent-deep" />
                            <span>Add FAQ</span>
                          </button>
                        </div>
                        <div className="space-y-3">
                          {cms.pages.faqItems.map((faq, idx) => (
                            <div
                              key={faq.id}
                              className="p-3.5 rounded-lg bg-dp-paper-muted border border-dp-ink/10 space-y-2.5"
                            >
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                <input
                                  value={faq.questionBn}
                                  placeholder="Question (BN)"
                                  onChange={(e) => {
                                    const next = [...cms.pages.faqItems];
                                    next[idx] = { ...faq, questionBn: e.target.value };
                                    setCms({ ...cms, pages: { ...cms.pages, faqItems: next } });
                                  }}
                                  className="atelier-input text-xs py-2"
                                />
                                <input
                                  value={faq.questionEn}
                                  placeholder="Question (EN)"
                                  onChange={(e) => {
                                    const next = [...cms.pages.faqItems];
                                    next[idx] = { ...faq, questionEn: e.target.value };
                                    setCms({ ...cms, pages: { ...cms.pages, faqItems: next } });
                                  }}
                                  className="atelier-input text-xs py-2"
                                />
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                <input
                                  value={faq.answerBn}
                                  placeholder="Answer (BN)"
                                  onChange={(e) => {
                                    const next = [...cms.pages.faqItems];
                                    next[idx] = { ...faq, answerBn: e.target.value };
                                    setCms({ ...cms, pages: { ...cms.pages, faqItems: next } });
                                  }}
                                  className="atelier-input text-xs py-2"
                                />
                                <div className="flex gap-2">
                                  <input
                                    value={faq.answerEn}
                                    placeholder="Answer (EN)"
                                    onChange={(e) => {
                                      const next = [...cms.pages.faqItems];
                                      next[idx] = { ...faq, answerEn: e.target.value };
                                      setCms({ ...cms, pages: { ...cms.pages, faqItems: next } });
                                    }}
                                    className="atelier-input flex-1 text-xs py-2"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCms({
                                        ...cms,
                                        pages: {
                                          ...cms.pages,
                                          faqItems: cms.pages.faqItems.filter((f) => f.id !== faq.id),
                                        },
                                      })
                                    }
                                    aria-label="Remove FAQ"
                                    className="p-2 text-dp-ink-soft hover:text-red-600 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* 06 Layout & Colors */}
                    {/* Layout Version Selection UI hidden per client add-on scope policy — see docs/HIDDEN_FEATURES.md */}
                    <div className="hidden">
                       <div className="border-b border-dp-ink/10 pb-2.5">
                         <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold">
                           Layout &amp; Semantic Theme Tokens
                         </div>
                         <h2 className="font-display text-lg font-semibold text-dp-ink">
                           Storefront Layout Preset &amp; Brand Color Architecture
                         </h2>
                       </div>
                       <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                         {(
                           [
                             {
                               id: 'editorial',
                               title: 'Editorial Atelier',
                               desc: 'Signature balanced split hero with rotating crest stamp.',
                             },
                             {
                               id: 'minimal',
                               title: 'Minimal Gallery',
                               desc: 'Extra airy whitespace prioritizing fabric photography.',
                             },
                             {
                               id: 'atelier',
                               title: 'Heritage Loom',
                               desc: 'Compact editorial density for high-volume seasonal drops.',
                             },
                           ] as const
                         ).map((preset) => {
                           const selected = (cms.layoutVersion || 'editorial') === preset.id;
                           return (
                             <button
                               key={preset.id}
                               type="button"
                               onClick={() => setCms({ ...cms, layoutVersion: preset.id })}
                               className={`p-3.5 rounded-lg border text-left transition-colors ${
                                 selected
                                   ? 'bg-dp-ink text-dp-on-dark border-dp-ink'
                                   : 'bg-dp-paper-muted/60 text-dp-ink border-dp-ink/12 hover:border-dp-accent'
                               }`}
                             >
                               <div className="text-xs font-semibold">{preset.title}</div>
                               <div
                                 className={`text-[11px] mt-1 ${
                                   selected ? 'text-dp-on-dark/75' : 'text-dp-ink-soft'
                                 }`}
                               >
                                 {preset.desc}
                               </div>
                             </button>
                           );
                         })}
                       </div>
                     </div>

                    {/* Typography & Fonts */}
                    <div
                      className={`atelier-panel p-4 sm:p-5 space-y-4 ${
                        cmsSubTab === 'all' || cmsSubTab === 'typography' ? '' : 'hidden'
                      }`}
                    >
                      <div className="border-b border-dp-ink/10 pb-3 text-center">
                        <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold">
                          Typography &amp; Multi-Role Fonts
                        </div>
                        <h2 className="font-display text-xl sm:text-2xl font-semibold text-dp-ink">
                          Logo, Heading, Body, Nav &amp; Product Typography (.woff2 / .ttf ≤ 2 MB)
                        </h2>
                      </div>
                      <AdminTypographyCard
                        lang={lang}
                        cms={cms}
                        setCms={setCms}
                        onNotice={showNotice}
                        onError={setErrorMsg}
                      />
                    </div>

                    <div className="atelier-panel p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
                      <input
                        value={cmsSnapshotLabel}
                        onChange={(e) => setCmsSnapshotLabel(e.target.value)}
                        placeholder={
                          lang === 'bn'
                            ? 'স্ন্যাপশট নোট (যেমন: ঈদ হিরো ব্যানার আপডেট)...'
                            : 'Optional snapshot label (e.g. Festive Hero Update)...'
                        }
                        className="atelier-input text-xs py-2 flex-1 min-w-[220px]"
                      />
                      <div className="flex flex-wrap gap-2">
                        {onPreviewCmsDraft && (
                          <button
                            type="button"
                            onClick={() => onPreviewCmsDraft(cms)}
                            className="atelier-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
                          >
                            <Eye className="w-3.5 h-3.5 text-dp-accent-deep" />
                            <span>{lang === 'bn' ? 'লাইভ প্রিভিউ' : 'Live Preview'}</span>
                          </button>
                        )}
                        <button type="submit" className="atelier-btn-primary px-5 py-2 text-xs sm:text-sm">
                          {lang === 'bn' ? 'প্রকাশ ও সংরক্ষণ করুন' : 'Publish & Save Snapshot'}
                        </button>
                      </div>
                    </div>
                  </form>

                  {/* CMS Revision History & 1-Click Restore */}
                  <div className="atelier-panel p-4 sm:p-5 space-y-3.5">
                    <div className="flex items-center gap-2 border-b border-dp-ink/10 pb-2.5">
                      <History className="w-4 h-4 text-dp-accent-deep" />
                      <h3 className="font-display text-lg font-semibold text-dp-ink">
                        {lang === 'bn'
                          ? `CMS ভার্সন ইতিহাস (${cmsVersions.length})`
                          : `CMS Revision History (${cmsVersions.length})`}
                      </h3>
                    </div>
                    {cmsVersions.length === 0 ? (
                      <p className="text-xs text-dp-ink-soft">
                        {lang === 'bn'
                          ? 'আপনি CMS সংরক্ষণ করলে স্বয়ংক্রিয়ভাবে রিস্টোরযোগ্য ভার্সন তৈরি হবে।'
                          : 'Each published CMS save creates a restorable revision snapshot here.'}
                      </p>
                    ) : (
                      <div className="divide-y divide-dp-ink/10">
                        {cmsVersions.map((ver) => (
                          <div
                            key={ver.id}
                            className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                          >
                            <div>
                              <div className="font-medium text-dp-ink">{ver.label}</div>
                              <div className="text-dp-ink-soft font-mono-num">
                                {new Date(ver.savedAt).toLocaleString()} · {ver.savedBy}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleRestoreCmsVersion(ver)}
                              className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                            >
                              <RotateCcw className="w-3 h-3 text-dp-accent-deep" />
                              <span>{lang === 'bn' ? 'রিস্টোর করুন' : 'Restore'}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 05: CATEGORIES & PRODUCTS (3-Stage Progressive Box Flow) */}
              {activeTab === 'catalog' && (
                <div className="space-y-5">
                  <AdminCatalogBoxFlow
                    lang={lang}
                    categories={categories}
                    products={products}
                    catalogParentFilter={catalogParentFilter}
                    catalogSubFilter={catalogSubFilter}
                    onSelectParentFilter={(next) => {
                      setCatalogParentFilter(next);
                      if (next && next !== '__new__') {
                        setProdCatId(next);
                      }
                    }}
                    onSelectSubFilter={(next) => {
                      setCatalogSubFilter(next);
                      if (next && next !== '__new__' && next !== '__none__') {
                        setProdSubcategoryId(next);
                      } else if (next === '__none__') {
                        setProdSubcategoryId('');
                      }
                    }}
                    onStartNewCategory={(parentId = '') => {
                      setEditingCat(null);
                      setNewCatBn('');
                      setNewCatEn('');
                      setNewCatDescBn('');
                      setNewCatDescEn('');
                      setNewCatParentId(parentId);
                      catFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    onStartEditCategory={(cat) => {
                      setEditingCat(cat);
                      catFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    onDeleteCategory={(cat) => void handleDeleteCategory(cat)}
                    onStartNewProduct={(categoryId, subcategoryId) => {
                      resetProductForm();
                      if (categoryId) setProdCatId(categoryId);
                      if (subcategoryId !== undefined) setProdSubcategoryId(subcategoryId);
                      prodFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    onSelectProduct={(p) => {
                      startEditProduct(p);
                      prodFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    editingProdId={editingProdId}
                  />

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="atelier-panel dp-tactile-card p-3.5 space-y-2 border-dp-accent/35">
                      <div className="text-[10px] uppercase tracking-[0.18em] font-semibold text-dp-accent-deep">
                        Main Category Box
                      </div>
                      <select
                        aria-label="Filter by main category"
                        value={catalogParentFilter === '__new__' ? '' : catalogParentFilter}
                        onChange={(e) => {
                          const next = e.target.value;
                          setCatalogParentFilter(next);
                          setCatalogSubFilter('');
                          if (next) setProdCatId(next);
                        }}
                        className="atelier-input text-xs py-1.5"
                      >
                        <option value="">All Main Categories ({topLevelCategories.length})</option>
                        {topLevelCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nameBn} / {c.nameEn}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="atelier-panel dp-tactile-card p-3.5 space-y-2 border-dp-accent/35">
                      <div className="text-[10px] uppercase tracking-[0.18em] font-semibold text-dp-accent-deep">
                        Subcategory Box
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label="Filter by subcategory"
                          value={
                            catalogSubFilter === '__new__' || catalogSubFilter === '__none__'
                              ? ''
                              : catalogSubFilter
                          }
                          disabled={!catalogParentFilter || catalogParentFilter === '__new__'}
                          onChange={(e) => {
                            const next = e.target.value;
                            setCatalogSubFilter(next);
                            if (next) setProdSubcategoryId(next);
                          }}
                          className="atelier-input text-xs py-1.5 disabled:opacity-50 flex-1"
                        >
                          <option value="">
                            {catalogParentFilter && catalogParentFilter !== '__new__'
                              ? 'All Subcategories'
                              : 'Select a Main Category First'}
                          </option>
                          {categories
                            .filter((c) => c.parentId === catalogParentFilter)
                            .map((sc) => (
                              <option key={sc.id} value={sc.id}>
                                {sc.nameBn} / {sc.nameEn}
                              </option>
                            ))}
                        </select>
                        {catalogSubFilter &&
                          catalogSubFilter !== '__new__' &&
                          catalogSubFilter !== '__none__' && (
                            <button
                              type="button"
                              onClick={() => {
                                const target = categories.find((c) => c.id === catalogSubFilter);
                                if (target) void handleDeleteCategory(target);
                              }}
                              title={lang === 'bn' ? 'সাব মুছুন' : 'Delete Subcategory'}
                              aria-label="Delete Subcategory"
                              className="p-2 rounded-md border border-red-200 text-red-600 hover:bg-red-50 shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                      </div>
                    </div>
                    <div className="atelier-panel dp-tactile-card p-3.5 space-y-2 border-dp-accent/35">
                      <div className="text-[10px] uppercase tracking-[0.18em] font-semibold text-dp-accent-deep">
                        Scoped Product Editor
                      </div>
                      <div className="text-xs text-dp-ink-soft">
                        Showing{' '}
                        <span className="font-mono-num font-semibold text-dp-ink">
                          {
                            products.filter((p) => {
                              const parent = catalogParentFilter === '__new__' ? '' : catalogParentFilter;
                              if (catalogSubFilter === '__none__' && parent) {
                                return p.categoryId === parent && !p.subcategoryId;
                              }
                              if (
                                catalogSubFilter &&
                                catalogSubFilter !== '__new__' &&
                                catalogSubFilter !== '__none__'
                              ) {
                                return p.subcategoryId === catalogSubFilter;
                              }
                              if (parent) return p.categoryId === parent;
                              return true;
                            }).length
                          }
                        </span>{' '}
                        of {products.length} products
                        {(catalogParentFilter || catalogSubFilter) && (
                          <button
                            type="button"
                            onClick={() => {
                              setCatalogParentFilter('');
                              setCatalogSubFilter('');
                            }}
                            className="ml-2 underline text-dp-accent-deep"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                      {catalogSubFilter &&
                        catalogSubFilter !== '__new__' &&
                        catalogSubFilter !== '__none__' &&
                        (() => {
                          const subObj = categories.find((c) => c.id === catalogSubFilter);
                          if (!subObj) return null;
                          const subProdCount = products.filter(
                            (p) => p.subcategoryId === catalogSubFilter
                          ).length;
                          return (
                            <button
                              type="button"
                              onClick={() => void handleDeleteCategory(subObj)}
                              className="w-full px-2.5 py-1.5 rounded-md border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>
                                {lang === 'bn'
                                  ? `সাব মুছুন (${subProdCount})`
                                  : `Delete Subcategory & All ${subProdCount} Products`}
                              </span>
                            </button>
                          );
                        })()}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                    <form
                      ref={catFormRef}
                      onSubmit={editingCat ? handleSaveEditedCategory : handleCreateCategory}
                      className="xl:col-span-5 atelier-panel p-4 sm:p-5 space-y-3.5"
                    >
                      <div className="flex items-center justify-between border-b border-dp-ink/10 pb-2.5">
                        <h2 className="font-display text-lg font-semibold text-dp-ink flex items-center gap-2">
                          <FolderPlus className="w-4 h-4 text-dp-accent-deep" />
                          <span>{editingCat ? 'Edit Category / Subcategory' : 'Add Category / Subcategory'}</span>
                        </h2>
                        {editingCat && (
                          <button
                            type="button"
                            onClick={() => setEditingCat(null)}
                            className="text-xs text-dp-ink-soft hover:text-dp-ink underline"
                          >
                            Cancel
                          </button>
                        )}
                      </div>

                      <select
                        aria-label="Parent Category"
                        value={editingCat ? editingCat.parentId || '' : newCatParentId}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (editingCat) {
                            setEditingCat({ ...editingCat, parentId: val || null });
                          } else {
                            setNewCatParentId(val);
                          }
                        }}
                        disabled={Boolean(editingCat?.isCore)}
                        className="atelier-input text-xs py-2"
                      >
                        <option value="">Top-Level Department (Level 0)</option>
                        {categories
                          .filter((c) => !editingCat || c.id !== editingCat.id)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              Subcategory under: {c.nameEn}
                            </option>
                          ))}
                      </select>

                      <input
                        required
                        placeholder="Category Name (Bengali)"
                        value={editingCat ? editingCat.nameBn : newCatBn}
                        onChange={(e) =>
                          editingCat
                            ? setEditingCat({ ...editingCat, nameBn: e.target.value })
                            : setNewCatBn(e.target.value)
                        }
                        className="atelier-input"
                      />
                      <input
                        required
                        placeholder="Category Name (English)"
                        value={editingCat ? editingCat.nameEn : newCatEn}
                        onChange={(e) =>
                          editingCat
                            ? setEditingCat({ ...editingCat, nameEn: e.target.value })
                            : setNewCatEn(e.target.value)
                        }
                        className="atelier-input"
                      />
                      <input
                        placeholder="Description (Bengali)"
                        value={editingCat ? editingCat.descriptionBn : newCatDescBn}
                        onChange={(e) =>
                          editingCat
                            ? setEditingCat({ ...editingCat, descriptionBn: e.target.value })
                            : setNewCatDescBn(e.target.value)
                        }
                        className="atelier-input"
                      />
                      <input
                        placeholder="Description (English)"
                        value={editingCat ? editingCat.descriptionEn : newCatDescEn}
                        onChange={(e) =>
                          editingCat
                            ? setEditingCat({ ...editingCat, descriptionEn: e.target.value })
                            : setNewCatDescEn(e.target.value)
                        }
                        className="atelier-input"
                      />

                      <div className="grid grid-cols-2 gap-3 items-center text-xs text-dp-ink">
                        <input
                          type="number"
                          placeholder="Sort Order"
                          value={editingCat ? editingCat.sortOrder : newCatSortOrder}
                          onChange={(e) =>
                            editingCat
                              ? setEditingCat({ ...editingCat, sortOrder: Number(e.target.value) })
                              : setNewCatSortOrder(Number(e.target.value))
                          }
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingCat ? editingCat.isActive : newCatIsActive}
                            onChange={(e) =>
                              editingCat
                                ? setEditingCat({ ...editingCat, isActive: e.target.checked })
                                : setNewCatIsActive(e.target.checked)
                            }
                            className="accent-dp-accent"
                          />
                          <span>Active on Storefront</span>
                        </label>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <AdminUploadThumb
                          url={editingCat ? editingCat.imageUrl : newCatImage}
                          alt={lang === 'bn' ? 'ক্যাটাগরি ছবি প্রিভিউ' : 'Category image preview'}
                          objectFit="cover"
                          size="sm"
                        />
                        <input
                          placeholder="Image URL"
                          value={editingCat ? editingCat.imageUrl : newCatImage}
                          onChange={(e) =>
                            editingCat
                              ? setEditingCat({ ...editingCat, imageUrl: e.target.value })
                              : setNewCatImage(e.target.value)
                          }
                          className="atelier-input flex-1 text-xs py-2 font-mono-num"
                        />
                        <label className="atelier-btn-secondary px-3.5 py-2 text-xs cursor-pointer shrink-0">
                          Upload
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f)
                                void uploadImageFile(f, 'categories', (u) =>
                                  editingCat
                                    ? setEditingCat({ ...editingCat, imageUrl: u })
                                    : setNewCatImage(u)
                                );
                            }}
                          />
                        </label>
                      </div>
                      <button type="submit" className="atelier-btn-primary w-full py-2.5 text-xs">
                        {editingCat ? 'Save Category Changes' : 'Add Category / Subcategory'}
                      </button>
                    </form>

                    <details open className="xl:col-span-7 atelier-panel p-4 sm:p-5 space-y-3.5">
                      <summary className="font-display text-lg font-semibold text-dp-ink border-b border-dp-ink/10 pb-2.5 cursor-pointer select-none list-none flex items-center justify-between">
                        <span>Category Tree Overview ({categories.length})</span>
                        <span className="text-[11px] font-sans-ui font-normal text-dp-ink-soft">
                          {lang === 'bn' ? 'দেখুন / লুকান' : 'Toggle'}
                        </span>
                      </summary>
                      <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1 pt-2">
                        {categories.map((c) => {
                          const parent = c.parentId
                            ? categories.find((p) => p.id === c.parentId)
                            : undefined;
                          const level = c.level ?? (c.parentId ? 1 : 0);
                          return (
                            <div
                              key={c.id}
                              style={{ marginLeft: `${Math.min(level, 2) * 18}px` }}
                              className="flex items-center justify-between gap-4 p-3 rounded-lg bg-dp-paper-muted border border-dp-ink/10"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <img
                                  src={c.imageUrl}
                                  alt={c.nameEn}
                                  className="w-11 h-11 rounded-md object-cover shrink-0 border border-dp-ink/10"
                                />
                                <div className="min-w-0">
                                  <div className="text-sm font-medium text-dp-ink truncate">
                                    {c.nameBn} / {c.nameEn}
                                    {c.isCore && (
                                      <span className="ml-2 text-[10px] font-mono-num text-dp-accent-deep uppercase">
                                        [Core]
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-dp-ink-soft font-mono-num">
                                    {parent ? `${parent.nameEn} → ` : 'Top-Level · '}
                                    {c.slug}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setEditingCat(c)}
                                  aria-label={`Edit ${c.nameEn}`}
                                  className="p-2 text-dp-ink-soft hover:text-dp-accent-deep transition-colors"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                {!c.isCore && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteCategory(c)}
                                    aria-label={`Delete ${c.nameEn}`}
                                    className="p-2 text-dp-ink-soft hover:text-red-600 transition-colors"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  </div>

                  {/* Multi-Variant, Multi-Image & SEO Product Manager */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                    <form
                      ref={prodFormRef}
                      onSubmit={handleSaveProduct}
                      className="xl:col-span-6 atelier-panel p-4 sm:p-5 space-y-3.5"
                    >
                      <div className="flex items-center justify-between border-b border-dp-ink/10 pb-2.5">
                        <h2 className="font-display text-lg font-semibold text-dp-ink flex items-center gap-2">
                          <Plus className="w-4 h-4 text-dp-accent-deep" />
                          <span>
                            {editingProdId
                              ? 'Edit Product (Variants, Sizes & SEO)'
                              : 'Add New Product'}
                          </span>
                        </h2>
                        {editingProdId && (
                          <button
                            type="button"
                            onClick={resetProductForm}
                            className="text-xs text-dp-ink-soft hover:text-dp-ink underline"
                          >
                            Cancel Edit
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          required
                          placeholder="Product Title (Bengali)"
                          value={prodTitleBn}
                          onChange={(e) => setProdTitleBn(e.target.value)}
                          className="atelier-input text-sm py-2"
                        />
                        <input
                          required
                          placeholder="Product Title (English)"
                          value={prodTitleEn}
                          onChange={(e) => setProdTitleEn(e.target.value)}
                          className="atelier-input text-sm py-2"
                        />
                        <input
                          placeholder="Subtitle (BN)"
                          value={prodSubBn}
                          onChange={(e) => setProdSubBn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Subtitle (EN)"
                          value={prodSubEn}
                          onChange={(e) => setProdSubEn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <textarea
                          rows={2}
                          placeholder="Description (BN)"
                          value={prodDescBn}
                          onChange={(e) => setProdDescBn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <textarea
                          rows={2}
                          placeholder="Description (EN)"
                          value={prodDescEn}
                          onChange={(e) => setProdDescEn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          placeholder="Fabric (e.g. Georgette, Lawn, Cotton)"
                          value={prodFabric}
                          onChange={(e) => setProdFabric(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Work Type (e.g. Embroidery, Printed)"
                          value={prodWorkType}
                          onChange={(e) => setProdWorkType(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Collection Line (e.g. Festive Edit)"
                          value={prodCollection}
                          onChange={(e) => setProdCollection(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          placeholder="3-Piece Cut Spec (EN, e.g. 2.5m Kameez · 2.25m Dupatta · 2m Salwar)"
                          value={prodPieceDetailsEn}
                          onChange={(e) => setProdPieceDetailsEn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="3-Piece Cut Spec (BN)"
                          value={prodPieceDetailsBn}
                          onChange={(e) => setProdPieceDetailsBn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          placeholder="Cut Options (comma separated, e.g. Unstitched 3-Piece)"
                          value={prodSizesText}
                          onChange={(e) => setProdSizesText(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Colors (comma separated, e.g. Emerald, Ivory)"
                          value={prodColorsText}
                          onChange={(e) => setProdColorsText(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          placeholder="SEO Title"
                          value={prodSeoTitle}
                          onChange={(e) => setProdSeoTitle(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="SEO Meta Description"
                          value={prodSeoDesc}
                          onChange={(e) => setProdSeoDesc(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Tags (comma separated)"
                          value={prodTagsText}
                          onChange={(e) => setProdTagsText(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <select
                          aria-label="Product Category"
                          value={prodCatId}
                          onChange={(e) => {
                            setProdCatId(e.target.value);
                            setProdSubcategoryId('');
                          }}
                          className="atelier-input text-xs py-2"
                        >
                          {topLevelCategories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nameBn} ({c.nameEn})
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Product Subcategory"
                          value={prodSubcategoryId}
                          onChange={(e) => setProdSubcategoryId(e.target.value)}
                          className="atelier-input text-xs py-2"
                        >
                          <option value="">No Subcategory / General</option>
                          {availableSubcategoriesForProd.map((sc) => (
                            <option key={sc.id} value={sc.id}>
                              {sc.nameBn} ({sc.nameEn})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <input
                          type="number"
                          required
                          min={1}
                          placeholder="Price (BDT)"
                          value={prodPrice}
                          onChange={(e) => setProdPrice(Number(e.target.value))}
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                        <input
                          type="number"
                          placeholder="Compare Price / Regular (Optional)"
                          title="Compare Price / Regular (Optional)"
                          value={prodComparePrice}
                          onChange={(e) => setProdComparePrice(e.target.value)}
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                        <input
                          placeholder="Base SKU"
                          value={prodSku}
                          onChange={(e) => setProdSku(e.target.value)}
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>
                      <p className="text-[11px] text-dp-ink-soft -mt-1.5 leading-snug">
                        {lang === 'bn'
                          ? 'Compare Price বিক্রয়মূল্যের চেয়ে বেশি হলে স্টোরফ্রন্টে কাটা দাম, -XX% ব্যাজ এবং Special Offers সেকশনে পণ্যটি দেখাবে।'
                          : 'Set Compare Price > Price (BDT) to display crossed-out regular price, inline -XX% badge, and include this product in Special Offers.'}
                      </p>

                      <div className="flex flex-wrap gap-5 items-center text-xs text-dp-ink">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={prodFeatured}
                            onChange={(e) => setProdFeatured(e.target.checked)}
                            className="accent-dp-accent"
                          />
                          <span>Featured</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={prodIsActive}
                            onChange={(e) => setProdIsActive(e.target.checked)}
                            className="accent-dp-accent"
                          />
                          <span>Active</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={prodInOfferPage}
                            onChange={(e) => setProdInOfferPage(e.target.checked)}
                            className="accent-dp-accent"
                          />
                          <span>{lang === 'bn' ? 'অফার পেজে দেখান' : 'Include in Offers Page'}</span>
                        </label>
                      </div>

                      {/* Multi-Image Color-Linked Gallery Manager (mandatory Color Name or N/A) */}
                      <AdminColorPhotoManager
                        lang={lang}
                        images={prodImages}
                        colorOptions={prodColorOptions}
                        variants={prodVariants}
                        onImagesChange={setProdImages}
                        onColorOptionsChange={setProdColorOptions}
                        onVariantsChange={setProdVariants}
                        onUploadImage={uploadImageFile}
                        onError={setErrorMsg}
                        onNotify={showNotice}
                      />

                      {/* Product Showcase Video Upload (MP4 / WebM ≤ 15 MB) */}
                      <div className="p-4 rounded-lg bg-dp-paper-muted border border-dp-ink/10 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-dp-accent-deep inline-flex items-center gap-1.5">
                            <Video className="w-3.5 h-3.5" />
                            <span>
                              {lang === 'bn'
                                ? 'প্রোডাক্ট শোকেস ভিডিও (MP4 / WebM ≤ 15 MB)'
                                : 'Product Showcase Video (MP4 / WebM ≤ 15 MB)'}
                            </span>
                          </span>
                          {prodPromoVideoUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setProdPromoVideoUrl('');
                                setVideoAdvice('');
                              }}
                              className="text-[11px] text-red-600 hover:underline inline-flex items-center gap-1"
                            >
                              <X className="w-3 h-3" />
                              <span>{lang === 'bn' ? 'ভিডিও সরান' : 'Clear Video'}</span>
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={prodPromoVideoUrl}
                            onChange={(e) => setProdPromoVideoUrl(e.target.value)}
                            placeholder="https://... or uploaded MP4/WebM URL"
                            className="atelier-input flex-1 text-xs py-2 font-mono-num min-w-[200px]"
                          />
                          <label className="atelier-btn-secondary px-3.5 py-2 text-xs cursor-pointer shrink-0 inline-flex items-center gap-1.5">
                            <Upload className="w-3.5 h-3.5 text-dp-accent-deep" />
                            <span>{uploadingVideo ? 'Uploading...' : 'Upload Video'}</span>
                            <input
                              type="file"
                              accept="video/mp4,video/webm,.mp4,.webm"
                              className="hidden"
                              disabled={uploadingVideo}
                              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f) void handleUploadProductVideo(f);
                              }}
                            />
                          </label>
                        </div>
                        {videoAdvice && (
                          <p className="text-[11px] text-dp-ink-soft leading-snug">{videoAdvice}</p>
                        )}
                        {prodPromoVideoUrl && isSafeMediaUrl(prodPromoVideoUrl) && (
                          <div className="rounded-lg overflow-hidden border border-dp-ink/15 bg-black/90 aspect-video max-h-48">
                            <video
                              src={prodPromoVideoUrl}
                              controls
                              muted
                              playsInline
                              className="w-full h-full object-contain"
                            />
                          </div>
                        )}
                      </div>

                      {/* Multi-Variant Editor */}
                      <div className="p-4 rounded-lg bg-dp-paper-muted border border-dp-ink/10 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-dp-accent-deep">
                            Product Variants ({prodVariants.length})
                          </span>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => setProdVariants((prev) => [...prev, EMPTY_VARIANT()])}
                              className="atelier-btn-secondary px-2.5 py-1 text-[11px]"
                            >
                              + Add Variant
                            </button>
                          </div>
                        </div>
                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                          {prodVariants.map((v, idx) => (
                            <div
                              key={v.id}
                              className="grid grid-cols-12 gap-1.5 items-center text-[11px]"
                            >
                              <input
                                value={v.labelBn}
                                placeholder="Label BN"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, labelBn: e.target.value };
                                  setProdVariants(next);
                                }}
                                className="col-span-3 atelier-input px-2 py-1.5 text-[11px]"
                              />
                              <input
                                value={v.labelEn}
                                placeholder="Label EN"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, labelEn: e.target.value };
                                  setProdVariants(next);
                                }}
                                className="col-span-3 atelier-input px-2 py-1.5 text-[11px]"
                              />
                              <input
                                value={v.sku}
                                placeholder="SKU"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, sku: e.target.value };
                                  setProdVariants(next);
                                }}
                                className="col-span-2 atelier-input px-2 py-1.5 text-[11px] font-mono-num"
                              />
                              <input
                                type="number"
                                value={v.stock}
                                placeholder="Stock"
                                title="Stock"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, stock: Math.max(0, Number(e.target.value)) };
                                  setProdVariants(next);
                                }}
                                className="col-span-2 atelier-input px-2 py-1.5 text-[11px] font-mono-num"
                              />
                              <input
                                type="number"
                                value={v.priceDeltaBDT || 0}
                                placeholder="+BDT"
                                title="Price Delta BDT"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, priceDeltaBDT: Number(e.target.value) };
                                  setProdVariants(next);
                                }}
                                className="col-span-1 atelier-input px-1.5 py-1.5 text-[11px] font-mono-num"
                              />
                              {prodVariants.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setProdVariants((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  aria-label="Remove variant"
                                  className="col-span-1 text-dp-ink-soft hover:text-red-600 flex justify-center"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      <button type="submit" className="atelier-btn-primary w-full py-3 text-xs">
                        {editingProdId ? 'Update Product & Live Stock' : 'Create Product'}
                      </button>
                    </form>

                    <div className="xl:col-span-6 atelier-panel p-4 sm:p-5 space-y-3.5">
                      <h2 className="font-display text-lg font-semibold text-dp-ink border-b border-dp-ink/10 pb-2.5">
                        Catalog Inventory ({products.length})
                      </h2>
                      <div className="space-y-3 max-h-[700px] overflow-y-auto pr-1">
                        {products
                          .filter((p) => {
                            const parent = catalogParentFilter === '__new__' ? '' : catalogParentFilter;
                            if (catalogSubFilter === '__none__' && parent) {
                              return p.categoryId === parent && !p.subcategoryId;
                            }
                            if (
                              catalogSubFilter &&
                              catalogSubFilter !== '__new__' &&
                              catalogSubFilter !== '__none__'
                            ) {
                              return p.subcategoryId === catalogSubFilter;
                            }
                            if (parent) return p.categoryId === parent;
                            return true;
                          })
                          .map((p) => {
                          const subcat = p.subcategoryId
                            ? categories.find((c) => c.id === p.subcategoryId)
                            : undefined;
                          return (
                            <div
                              key={p.id}
                              className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-dp-paper-muted border border-dp-ink/10 hover:border-dp-accent/60 transition-colors"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <img
                                  src={p.images[0]}
                                  alt={p.titleEn}
                                  className="w-12 h-14 rounded object-cover shrink-0 border border-dp-ink/10"
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-medium text-dp-ink truncate">
                                      {p.titleEn}
                                    </span>
                                    {p.isActive === false && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border bg-amber-50 text-amber-800 border-amber-300 shrink-0">
                                        {lang === 'bn' ? 'লুকানো' : 'Hidden'}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-dp-ink-soft font-mono-num mt-0.5">
                                    {formatBDT(p.priceBDT, lang)} · {p.variants.length} variants ·
                                    Stock: {getTotalProductStock(p)}
                                    {subcat ? ` · ${subcat.nameEn}` : ''}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditProduct(p)}
                                  aria-label={`Edit ${p.titleEn}`}
                                  className="atelier-btn-secondary px-3 py-1.5 text-xs text-dp-accent-deep"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteProduct(p.id)}
                                  aria-label={`Delete ${p.titleEn}`}
                                  className="p-2 text-dp-ink-soft hover:text-red-600 transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: PROMO CODES & FUNNEL PAGES CRUD */}
              {activeTab === 'promo' && (
                <AdminPromoSection
                  lang={lang}
                  products={products}
                  categories={categories}
                  cms={cms}
                  promoCodes={promoCodes}
                  promoPages={promoPages}
                  setPromoPages={setPromoPages}
                  onSaveDiscountSettings={handleSaveDiscountSettings}
                  onSaveLoyaltySettings={handleSaveLoyaltySettings}
                  editingCodeId={editingCodeId}
                  codeValue={codeValue}
                  setCodeValue={setCodeValue}
                  codePercent={codePercent}
                  setCodePercent={setCodePercent}
                  codeDescBn={codeDescBn}
                  setCodeDescBn={setCodeDescBn}
                  codeDescEn={codeDescEn}
                  setCodeDescEn={setCodeDescEn}
                  codeMinOrder={codeMinOrder}
                  setCodeMinOrder={setCodeMinOrder}
                  codeMaxDiscount={codeMaxDiscount}
                  setCodeMaxDiscount={setCodeMaxDiscount}
                  codeUsageLimit={codeUsageLimit}
                  setCodeUsageLimit={setCodeUsageLimit}
                  codeExpiresAt={codeExpiresAt}
                  setCodeExpiresAt={setCodeExpiresAt}
                  codeIsActive={codeIsActive}
                  setCodeIsActive={setCodeIsActive}
                  newPromoTitleBn={newPromoTitleBn}
                  setNewPromoTitleBn={setNewPromoTitleBn}
                  newPromoTitleEn={newPromoTitleEn}
                  setNewPromoTitleEn={setNewPromoTitleEn}
                  newPromoProductId={newPromoProductId}
                  setNewPromoProductId={setNewPromoProductId}
                  newPromoPrice={newPromoPrice}
                  setNewPromoPrice={setNewPromoPrice}
                  onSavePromoCode={handleSavePromoCode}
                  onResetPromoCodeForm={resetPromoCodeForm}
                  onStartEditPromoCode={startEditPromoCode}
                  onDeletePromoCode={handleDeletePromoCode}
                  onCreatePromo={handleCreatePromo}
                  onDeletePromo={handleDeletePromo}
                  onUploadImage={uploadImageFile}
                  onStorefrontDataChanged={onStorefrontDataChanged}
                  onShowNotice={showNotice}
                  onError={setErrorMsg}
                />
              )}

              {/* TAB 6: PAYMENTS CONFIGURATION (Super Admin only) */}
              {isSuperAdmin && activeTab === 'payments' && cms && (
                <AdminPaymentsSection
                  lang={lang}
                  cms={cms}
                  setCms={setCms}
                  onSaveCms={handleSaveCms}
                />
              )}

              {/* TAB 7: TRACKING & META CAPI (Super Admin only) */}
              {isSuperAdmin && activeTab === 'tracking' && tracking && (
                <AdminTrackingSection
                  tracking={tracking}
                  setTracking={setTracking}
                  onSaveIntegrations={handleSaveIntegrations}
                  onTestCapiRelay={handleTestCapiRelay}
                  capiTestOutput={capiTestOutput}
                />
              )}

              {/* TAB 8: SEO AUDIT & SEARCH CONSOLE (Super Admin only) */}
              {isSuperAdmin && activeTab === 'seo' && cms && tracking && (
                <AdminSeoSection
                  lang={lang}
                  products={products}
                  categories={categories}
                  cms={cms}
                  tracking={tracking}
                  setTracking={setTracking}
                  onSaveIntegrations={handleSaveIntegrations}
                  onEditProductSeo={handleEditProductSeo}
                />
              )}

              {/* TAB 9: ADMIN ROLES & RBAC (Super Admin only) */}
              {isSuperAdmin && activeTab === 'admins' && (
                <AdminRolesSection
                  lang={lang}
                  currentUserUid={authUser.uid}
                  currentUserEmail={authUser.email}
                  currentRole={currentAdminRole}
                  adminAccounts={adminAccounts}
                  loadingAdmins={loadingAdmins}
                  busy={adminsBusy}
                  onManageAdmin={handleManageAdminAccount}
                  onRefreshAdmins={handleRefreshAdmins}
                />
              )}

              {/* TAB 10: AGENT A & B STUDIO (Super Admin only) */}
              {isSuperAdmin && activeTab === 'ai' && agentConfig && (
                <AdminAgentSection
                  lang={lang}
                  agentConfig={agentConfig}
                  setAgentConfig={setAgentConfig}
                  categories={categories}
                  onSaveAgentConfig={handleSaveIntegrations}
                  onTestWorkerAi={handleTestWorkerAi}
                  onRunAgentCommand={handleRunAgentCommand}
                  pendingApproval={pendingAgentApproval}
                  onCancelPendingApproval={() => setPendingAgentApproval(null)}
                  aiBusy={aiBusy}
                  workerStatusText={workerStatusText}
                  agentCommandOutput={agentCommandOutput}
                  seoTopic={seoTopic}
                  setSeoTopic={setSeoTopic}
                  seoCategoryName={seoCategoryName}
                  setSeoCategoryName={setSeoCategoryName}
                  generatedSeoPack={generatedSeoPack}
                  onGenerateSeoPack={handleGenerateSeoPack}
                  onApplySeoPackToProductForm={handleApplySeoPackToProductForm}
                  onAnalyzeProductImage={handleAnalyzeProductImage}
                  onApplyAnalyzedDraftToProductForm={handleApplyAnalyzedDraftToProductForm}
                  products={products}
                  onSaveDraftProduct={async (payload) => {
                    const saved = await saveProductInSupabase(payload);
                    setProducts((prev) =>
                      prev.some((x) => x.id === saved.id)
                        ? prev.map((x) => (x.id === saved.id ? saved : x))
                        : [saved, ...prev]
                    );
                    onStorefrontDataChanged();
                    return saved;
                  }}
                  onDeleteDraftProduct={async (id) => {
                    await deleteProductInSupabase(id);
                    setProducts((prev) => prev.filter((x) => x.id !== id));
                    onStorefrontDataChanged();
                  }}
                  onJumpToProduct={(product) => {
                    startEditProduct(product);
                    setActiveTab('catalog');
                  }}
                  onNotify={showNotice}
                  onError={setErrorMsg}
                />
              )}

              {/* TAB 12: SYSTEM LOGS & TRAFFIC (Super Admin only) */}
              {isSuperAdmin && activeTab === 'logs' && (
                <AdminSystemLogsSection
                  lang={lang}
                  onError={setErrorMsg}
                  onNotify={showNotice}
                />
              )}
            </>
          )}
        </div>
      </div>
      {/* In-App Seasonal Cascade Delete Confirmation Modal (Zero window.confirm) */}
      {cascadeDeleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cascade-delete-title"
          onClick={() => {
            if (!cascadeDeleting) setCascadeDeleteTarget(null);
          }}
        >
          <div
            className="w-full max-w-md atelier-panel bg-white p-5 sm:p-6 space-y-4 shadow-2xl border-red-300"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-red-50 border border-red-200 text-red-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 id="cascade-delete-title" className="font-display text-lg font-semibold text-dp-ink">
                  Delete Category: {cascadeDeleteTarget.nameEn}
                </h3>
                <p className="text-xs text-dp-ink-soft leading-relaxed">
                  Choose standard delete (empty category only) or{' '}
                  <span className="font-semibold text-red-700">Seasonal Cascade Delete</span> to
                  permanently remove this category, its subcategories, and all linked products.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-dp-ink/10">
              <button
                type="button"
                disabled={cascadeDeleting}
                onClick={() => setCascadeDeleteTarget(null)}
                className="atelier-btn-secondary px-3.5 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={cascadeDeleting}
                onClick={() => void handleConfirmDeleteCategory(false)}
                className="atelier-btn-secondary px-3.5 py-2 text-xs border-amber-300 text-amber-800"
              >
                {cascadeDeleting ? 'Deleting...' : 'Delete Empty Only'}
              </button>
              <button
                type="button"
                disabled={cascadeDeleting}
                onClick={() => void handleConfirmDeleteCategory(true)}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
              >
                {cascadeDeleting ? 'Removing...' : 'Cascade Permanent Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
