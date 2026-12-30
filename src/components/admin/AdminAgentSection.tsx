import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Edit3,
  Eye,
  Film,
  ImagePlus,
  MessageSquareHeart,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Tag,
  Undo2,
} from 'lucide-react';
import {
  isColorNotApplicable,
  type AgentPermissionKey,
  type AgentPlatformConfig,
  type Category,
  type Language,
  type PendingAgentAction,
  type Product,
} from '../../lib/commerce';
import { toReadableErrorMessage } from '../../lib/readableError';
import { getActiveBearerToken } from '../../lib/supabaseService';
import { validateMediaUploadFile } from '../../lib/supabaseStorage';
import { sanitizeAssistantReply } from '../AIConciergeWidget';
import { BrowserPermissionsPrompt } from '../BrowserPermissionsPrompt';
import { AdminAiProviderCard } from './AdminAiProviderCard';
import { AdminPromoReelBuilder } from './AdminPromoReelBuilder';
import { AdminUploadThumb } from './AdminUploadThumb';
import {
  DraftReviewModal,
  buildVariantsFromDraft,
  type ActiveProductDraft,
} from './DraftReviewModal';

export interface GeneratedSeoPack {
  titleBn: string;
  titleEn: string;
  subtitleBn: string;
  subtitleEn: string;
  descriptionBn: string;
  descriptionEn: string;
  seoTitle: string;
  seoDescription: string;
  tags: string[];
}

export interface AnalyzedProductDraft {
  titleEn: string;
  titleBn: string;
  shortDescriptionEn: string;
  shortDescriptionBn: string;
  longDescriptionEn: string;
  longDescriptionBn: string;
  category: string;
  color: string;
  pattern: string;
  material: string;
  style: string;
  seoTags: string[];
  suggestedPriceBDT: number;
  imageUrl?: string;
}

export interface AgentChatMessage {
  role: 'user' | 'assistant';
  content: string;
  commandType?: string;
  executed?: boolean;
  requiresApproval?: boolean;
  provider?: string;
  model?: string;
  slotLabel?: string;
  failoverUsed?: boolean;
  latencyMs?: number;
  timestamp?: string;
  draftProduct?: Record<string, unknown> | null;
  verifiedSaved?: boolean;
  affectedProductId?: string | null;
}

export interface AgentCommandExecutionResult {
  commandType?: string;
  message: string;
  executed?: boolean;
  requiresApproval?: boolean;
  pending_action?: PendingAgentAction | null;
  provider?: string;
  model?: string;
  slotLabel?: string;
  failoverUsed?: boolean;
  latencyMs?: number;
  lastAffectedProductId?: string | null;
  draftProduct?: Record<string, unknown> | null;
  verifiedSaved?: boolean;
}

interface AdminCsConsoleMessage {
  role: 'user' | 'assistant';
  content: string;
  recommendedProductIds?: string[];
  model?: string;
  slotLabel?: string;
  latencyMs?: number;
  timestamp?: string;
}

interface AdminAgentSectionProps {
  lang: Language;
  agentConfig: AgentPlatformConfig;
  setAgentConfig: (next: AgentPlatformConfig) => void;
  categories: Category[];
  onSaveAgentConfig: (e: FormEvent) => Promise<void>;
  onTestWorkerAi: () => Promise<void>;
  onRunAgentCommand: (
    instruction: string,
    confirmHighRisk?: boolean,
    extra?: {
      messages?: Array<{ role: 'user' | 'assistant'; content: string }>;
      lastAffectedProductId?: string;
      idempotencyKey?: string;
      pendingAction?: PendingAgentAction | null;
    }
  ) => Promise<AgentCommandExecutionResult | void>;
  pendingApproval?: {
    instruction: string;
    commandType: string;
    message: string;
    pendingAction?: PendingAgentAction | null;
  } | null;
  onCancelPendingApproval?: () => void;
  aiBusy: boolean;
  workerStatusText: string;
  agentCommandOutput: string;
  seoTopic: string;
  setSeoTopic: (v: string) => void;
  seoCategoryName: string;
  setSeoCategoryName: (v: string) => void;
  generatedSeoPack: GeneratedSeoPack | null;
  onGenerateSeoPack: (e: FormEvent) => Promise<void>;
  onApplySeoPackToProductForm: (pack: GeneratedSeoPack) => void;
  onAnalyzeProductImage?: (params: {
    imageUrl?: string;
    imageBase64?: string;
    priceHint?: number;
    categoryHint?: string;
  }) => Promise<AnalyzedProductDraft | null>;
  onApplyAnalyzedDraftToProductForm?: (draft: AnalyzedProductDraft) => void;
  products?: Product[];
  onSaveDraftProduct?: (payload: Omit<Product, 'id'> & { id?: string }) => Promise<Product>;
  onDeleteDraftProduct?: (id: string) => Promise<void>;
  onJumpToProduct?: (product: Product) => void;
  onNotify?: (msg: string) => void;
  onError?: (msg: string) => void;
}

export const AGENT_A_MEMORY_STORAGE_KEY = 'dpfashion_agent_a_memory_v2';
export const AGENT_B_MEMORY_STORAGE_KEY = 'dpfashion_agent_b_memory_v1';
export const ACTIVE_DRAFT_STORAGE_KEY = 'dpfashion_agent_a_active_draft_v1';
export const MAX_AGENT_A_TURNS = 30;
export const MAX_AGENT_B_TURNS = 15;
const VISION_MAX_DIM_PX = 768;
const VISION_WEBP_QUALITY = 0.76;
const VISION_JPEG_FALLBACK_QUALITY = 0.76;

const CROSS_AGENT_B_MARKERS = ['dpfashion_agent_b_memory_v1', 'customer concierge', 'customer service'];
const CROSS_AGENT_A_MARKERS = ['dpfashion_agent_a_memory_v2', 'store manager', 'cms_command', 'pending_action'];

const PERMISSION_LABELS: { key: AgentPermissionKey; labelEn: string; labelBn: string }[] = [
  { key: 'read_only', labelEn: 'Read-only Catalog & Analytics', labelBn: 'শুধু রিড-অনলি ক্যাটালগ' },
  { key: 'content_editing', labelEn: 'SEO & Copy Generation', labelBn: 'SEO ও বিবরণ তৈরি' },
  { key: 'product_management', labelEn: 'Product Catalog CRUD', labelBn: 'প্রোডাক্ট ম্যানেজমেন্ট' },
  { key: 'product_image_management', labelEn: 'Product Image Drafting', labelBn: 'প্রোডাক্ট ছবি ড্রাফ্টিং' },
  { key: 'inventory_management', labelEn: 'Live Stock Updates', labelBn: 'ইনভেন্টরি ও স্টক কন্ট্রোল' },
  { key: 'order_management', labelEn: 'Order Management', labelBn: 'অর্ডার ম্যানেজমেন্ট' },
  { key: 'customer_support_tools', labelEn: 'Customer Support Tools', labelBn: 'কাস্টমার সাপোর্ট টুলস' },
  { key: 'cms_management', labelEn: 'CMS & Merchandising', labelBn: 'CMS ম্যানেজমেন্ট' },
];

interface PersistedAgentChatState {
  messages: AgentChatMessage[];
  lastAffectedProductId: string | null;
}

function loadPersistedChatState(): PersistedAgentChatState {
  if (typeof window === 'undefined') {
    return { messages: [], lastAffectedProductId: null };
  }
  try {
    const raw = window.localStorage.getItem(AGENT_A_MEMORY_STORAGE_KEY);
    if (!raw) return { messages: [], lastAffectedProductId: null };
    const parsed = JSON.parse(raw) as Partial<PersistedAgentChatState>;
    const safeMessages = Array.isArray(parsed.messages)
      ? parsed.messages
          .filter(
            (m): m is AgentChatMessage =>
              Boolean(m) &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.content === 'string' &&
              m.content.trim().length > 0 &&
              !CROSS_AGENT_B_MARKERS.some((marker) => m.content.toLowerCase().includes(marker))
          )
          .slice(-MAX_AGENT_A_TURNS)
      : [];
    const safeProductId =
      typeof parsed.lastAffectedProductId === 'string' && parsed.lastAffectedProductId.trim()
        ? parsed.lastAffectedProductId.trim()
        : null;
    return { messages: safeMessages, lastAffectedProductId: safeProductId };
  } catch {
    return { messages: [], lastAffectedProductId: null };
  }
}

function savePersistedChatState(state: PersistedAgentChatState) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      AGENT_A_MEMORY_STORAGE_KEY,
      JSON.stringify({
        messages: state.messages.slice(-MAX_AGENT_A_TURNS),
        lastAffectedProductId: state.lastAffectedProductId,
      })
    );
  } catch {
    // Non-blocking storage quota safety
  }
}

function loadPersistedCsMemory(): AdminCsConsoleMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(AGENT_B_MEMORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { messages?: AdminCsConsoleMessage[] };
    if (!Array.isArray(parsed.messages)) return [];
    return parsed.messages
      .filter(
        (m): m is AdminCsConsoleMessage =>
          Boolean(m) &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string' &&
          m.content.trim().length > 0 &&
          !CROSS_AGENT_A_MARKERS.some((marker) => m.content.toLowerCase().includes(marker))
      )
      .slice(-MAX_AGENT_B_TURNS);
  } catch {
    return [];
  }
}

function savePersistedCsMemory(messages: AdminCsConsoleMessage[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      AGENT_B_MEMORY_STORAGE_KEY,
      JSON.stringify({ messages: messages.slice(-MAX_AGENT_B_TURNS) })
    );
  } catch {
    // Non-blocking storage quota safety
  }
}

/**
 * Compresses vision uploads client-side to WebP (<= 768px max side, quality 0.76)
 * with JPEG (0.76) fallback before sending base64 payloads to Agent A vision drafting.
 */
async function compressVisionImageToWebp768(
  file: File
): Promise<{ dataUrl: string; format: 'WebP' | 'JPEG' | 'Original' }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image file.'));
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { dataUrl, format: 'Original' };
  }

  return new Promise<{ dataUrl: string; format: 'WebP' | 'JPEG' | 'Original' }>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      if (!natW || !natH) {
        resolve({ dataUrl, format: 'Original' });
        return;
      }
      const scale = Math.min(1, VISION_MAX_DIM_PX / Math.max(natW, natH));
      const targetW = Math.max(1, Math.round(natW * scale));
      const targetH = Math.max(1, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl, format: 'Original' });
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);
      try {
        const webpUrl = canvas.toDataURL('image/webp', VISION_WEBP_QUALITY);
        if (webpUrl.startsWith('data:image/webp')) {
          resolve({ dataUrl: webpUrl, format: 'WebP' });
          return;
        }
        const jpegUrl = canvas.toDataURL('image/jpeg', VISION_JPEG_FALLBACK_QUALITY);
        resolve({ dataUrl: jpegUrl, format: 'JPEG' });
      } catch {
        try {
          const jpegUrl = canvas.toDataURL('image/jpeg', VISION_JPEG_FALLBACK_QUALITY);
          resolve({ dataUrl: jpegUrl, format: 'JPEG' });
        } catch {
          resolve({ dataUrl, format: 'Original' });
        }
      }
    };
    img.onerror = () => resolve({ dataUrl, format: 'Original' });
    img.src = dataUrl;
  });
}

export function AdminAgentSection({
  lang,
  agentConfig,
  setAgentConfig,
  categories,
  onSaveAgentConfig,
  onTestWorkerAi,
  onRunAgentCommand,
  pendingApproval,
  onCancelPendingApproval,
  aiBusy,
  workerStatusText,
  agentCommandOutput,
  seoTopic,
  setSeoTopic,
  seoCategoryName,
  setSeoCategoryName,
  generatedSeoPack,
  onGenerateSeoPack,
  onApplySeoPackToProductForm,
  onAnalyzeProductImage,
  onApplyAnalyzedDraftToProductForm,
  products = [],
  onSaveDraftProduct,
  onDeleteDraftProduct,
  onJumpToProduct,
  onNotify,
  onError,
}: AdminAgentSectionProps) {
  const [aiViewMode, setAiViewMode] = useState<'hub' | 'studio'>('hub');
  const [reelOpen, setReelOpen] = useState(false);
  const [csPanelOpen, setCsPanelOpen] = useState(true);
  const [seoDrawerOpen, setSeoDrawerOpen] = useState(false);
  const [csDailyStats, setCsDailyStats] = useState<{ used?: number; limit?: number } | null>(null);
  const [activeDraft, setActiveDraft] = useState<ActiveProductDraft | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(ACTIVE_DRAFT_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as ActiveProductDraft;
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  });
  const [draftModalOpen, setDraftModalOpen] = useState(false);
  const [savingDraftModal, setSavingDraftModal] = useState(false);
  const [lastSavedDraftProduct, setLastSavedDraftProduct] = useState<Product | null>(null);

  const [agentInstruction, setAgentInstruction] = useState('');
  const [runtimeModel, setRuntimeModel] = useState('gemini-helium');
  const [workersAiBinding, setWorkersAiBinding] = useState<boolean | null>(null);
  const [chatMessages, setChatMessages] = useState<AgentChatMessage[]>(() => loadPersistedChatState().messages);
  const [lastAffectedProductId, setLastAffectedProductId] = useState<string | null>(
    () => loadPersistedChatState().lastAffectedProductId
  );
  const [csInput, setCsInput] = useState('');
  const [csBusy, setCsBusy] = useState(false);
  const [csMessages, setCsMessages] = useState<AdminCsConsoleMessage[]>(() => loadPersistedCsMemory());
  const [csError, setCsError] = useState('');
  const [draftImageUrl, setDraftImageUrl] = useState('');
  const [draftImageBase64, setDraftImageBase64] = useState('');
  const [draftImageFileName, setDraftImageFileName] = useState('');
  const [draftCompressionNote, setDraftCompressionNote] = useState('');
  const [draftPriceHint, setDraftPriceHint] = useState('');
  const [draftCategoryHint, setDraftCategoryHint] = useState('Three Piece');
  const [draftError, setDraftError] = useState('');
  const [analyzedDraft, setAnalyzedDraft] = useState<AnalyzedProductDraft | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (activeDraft) {
        window.localStorage.setItem(ACTIVE_DRAFT_STORAGE_KEY, JSON.stringify(activeDraft));
      } else {
        window.localStorage.removeItem(ACTIVE_DRAFT_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [activeDraft]);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json().catch(() => null) : null))
      .then((data: { geminiModel?: string; workersAiBinding?: boolean; csDailyStats?: { used?: number; limit?: number } } | null) => {
        if (!active || !data) return;
        if (data.geminiModel) setRuntimeModel(data.geminiModel);
        if (typeof data.workersAiBinding === 'boolean') setWorkersAiBinding(data.workersAiBinding);
        if (data.csDailyStats) setCsDailyStats(data.csDailyStats);
      })
      .catch(() => {
        // Non-blocking runtime label lookup
      });

    getActiveBearerToken()
      .then((token) => {
        if (!active || !token) return null;
        return fetch('/api/agent-a', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'cs_daily_stats' }),
        });
      })
      .then((res) => (res && res.ok ? res.json().catch(() => null) : null))
      .then((data: { csDailyStats?: { used?: number; limit?: number } } | null) => {
        if (!active || !data?.csDailyStats) return;
        setCsDailyStats(data.csDailyStats);
      })
      .catch(() => {
        // Live cs_daily_stats badge is best-effort
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    savePersistedChatState({
      messages: chatMessages,
      lastAffectedProductId,
    });
  }, [chatMessages, lastAffectedProductId]);

  useEffect(() => {
    savePersistedCsMemory(csMessages);
  }, [csMessages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatMessages.length, aiBusy]);

  function togglePermission(key: AgentPermissionKey, checked: boolean) {
    setAgentConfig({
      ...agentConfig,
      agentA: {
        ...agentConfig.agentA,
        permissions: {
          ...agentConfig.agentA.permissions,
          full_approved_website_management: false,
          [key]: checked,
        },
      },
    });
  }

  function handleResetChatMemory() {
    setChatMessages([]);
    setLastAffectedProductId(null);
    if (onCancelPendingApproval) onCancelPendingApproval();
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(AGENT_A_MEMORY_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }

  function handleResetCsMemory() {
    setCsMessages([]);
    setCsError('');
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(AGENT_B_MEMORY_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }

  function handleRejectPendingApproval() {
    if (!pendingApproval) return;
    setAgentInstruction(pendingApproval.instruction);
    if (onCancelPendingApproval) onCancelPendingApproval();
    setChatMessages((prev) =>
      [
        ...prev,
        {
          role: 'assistant' as const,
          content:
            lang === 'bn'
              ? 'পরিবর্তনটি প্রয়োগ করা হয়নি। নিচে কমান্ডটি সম্পাদনা করে আবার চালান।'
              : 'Not confirmed — no changes applied. Edit the instruction below and run again.',
          commandType: pendingApproval.commandType,
          executed: false,
          timestamp: new Date().toISOString(),
        },
      ].slice(-MAX_AGENT_A_TURNS)
    );
  }

  async function handleRunCsTestMessage() {
    const trimmed = csInput.trim().slice(0, 600);
    if (!trimmed || csBusy) return;
    setCsError('');
    const historyForApi = csMessages
      .filter((m) => !CROSS_AGENT_A_MARKERS.some((marker) => m.content.toLowerCase().includes(marker)))
      .slice(-MAX_AGENT_B_TURNS)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 220) }));

    const nextUserMsgs = [
      ...csMessages,
      { role: 'user' as const, content: trimmed, timestamp: new Date().toISOString() },
    ].slice(-MAX_AGENT_B_TURNS);
    setCsMessages(nextUserMsgs);
    setCsInput('');
    setCsBusy(true);
    try {
      const res = await fetch('/api/agent-b', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          lang,
          messages: historyForApi,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        recommendedProductIds?: string[];
        model?: string;
        slotLabel?: string;
        latencyMs?: number;
        error?: unknown;
      };
      if (!res.ok) {
        throw new Error(toReadableErrorMessage(data, 'Customer service test failed.'));
      }
      const cleanReply = sanitizeAssistantReply(String(data.reply || ''));
      setCsMessages((prev) =>
        [
          ...prev,
          {
            role: 'assistant' as const,
            content: cleanReply || 'OK',
            recommendedProductIds: Array.isArray(data.recommendedProductIds)
              ? data.recommendedProductIds
              : [],
            model: data.model,
            slotLabel: data.slotLabel,
            latencyMs: data.latencyMs,
            timestamp: new Date().toISOString(),
          },
        ].slice(-MAX_AGENT_B_TURNS)
      );
    } catch (err) {
      setCsError(toReadableErrorMessage(err, 'Customer service AI error.'));
    } finally {
      setCsBusy(false);
    }
  }

  async function submitAgentCommand(
    instruction: string,
    confirmHighRisk = false,
    pendingAction?: PendingAgentAction | null
  ) {
    const trimmed = instruction.trim();
    if (!trimmed) return;

    const historyForApi = chatMessages
      .filter((m) => !CROSS_AGENT_B_MARKERS.some((marker) => m.content.toLowerCase().includes(marker)))
      .slice(-MAX_AGENT_A_TURNS)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 280) }));

    const nextMessages: AgentChatMessage[] = confirmHighRisk
      ? chatMessages
      : [
          ...chatMessages,
          {
            role: 'user' as const,
            content: trimmed,
            timestamp: new Date().toISOString(),
          },
        ].slice(-MAX_AGENT_A_TURNS);

    if (!confirmHighRisk) {
      setChatMessages(nextMessages);
      setAgentInstruction('');
    }

    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `agenta-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

    const result = await onRunAgentCommand(trimmed, confirmHighRisk, {
      messages: historyForApi,
      lastAffectedProductId: lastAffectedProductId || undefined,
      idempotencyKey,
      pendingAction,
    });

    if (result && result.message) {
      if (result.commandType === 'prepare_product_draft' && result.draftProduct) {
        const dp = result.draftProduct;
        const rawColor = String(dp.color || '').trim();
        const na = isColorNotApplicable(rawColor);
        setActiveDraft({
          id: `draft-${Date.now()}`,
          titleEn: String(dp.titleEn || '').trim(),
          titleBn: String(dp.titleBn || dp.titleEn || '').trim(),
          subtitleEn: String(dp.subtitleEn || '').trim(),
          subtitleBn: String(dp.subtitleBn || '').trim(),
          descriptionEn: String(dp.descriptionEn || '').trim(),
          descriptionBn: String(dp.descriptionBn || '').trim(),
          categoryId: String(dp.categoryId || categories[0]?.id || 'cat-georgette'),
          fabric: String(dp.fabric || '').trim(),
          workType: String(dp.workType || '').trim(),
          color: na ? '' : rawColor,
          colorNotApplicable: na,
          priceBDT: Math.max(0, Number(dp.priceBDT) || 0),
          images: draftImageUrl ? [draftImageUrl] : draftImageBase64 ? [draftImageBase64] : [],
          seoTitle: String(dp.seoTitle || '').trim(),
          seoDescription: String(dp.seoDescription || '').trim(),
          tags: Array.isArray(dp.tags) ? dp.tags.map(String) : [],
          stock: Math.max(0, Number(dp.stock) || 5),
          sku: `DP-${Date.now().toString(36).toUpperCase().slice(-6)}`,
          updatedAt: new Date().toISOString(),
        });
      }

      const assistantBubble: AgentChatMessage = {
        role: 'assistant',
        content: result.message,
        commandType: result.commandType,
        executed: result.executed,
        requiresApproval: result.requiresApproval,
        provider: result.provider,
        model: result.model,
        slotLabel: result.slotLabel,
        failoverUsed: result.failoverUsed,
        latencyMs: result.latencyMs,
        timestamp: new Date().toISOString(),
        draftProduct: result.draftProduct || null,
        verifiedSaved: result.verifiedSaved,
        affectedProductId: result.lastAffectedProductId || null,
      };
      setChatMessages((prev) => [...prev, assistantBubble].slice(-MAX_AGENT_A_TURNS));
      if (result.lastAffectedProductId !== undefined) {
        setLastAffectedProductId(result.lastAffectedProductId || null);
      }
    }
  }

  async function handleDraftFileChange(e: ChangeEvent<HTMLInputElement>) {
    setDraftError('');
    setDraftCompressionNote('');
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateMediaUploadFile(file);
    if (!check.ok) {
      setDraftError(check.error || 'Unsupported image file.');
      return;
    }
    try {
      const { dataUrl: compressedDataUrl, format } = await compressVisionImageToWebp768(file);
      const origKb = Math.max(1, Math.round(file.size / 1024));
      const approxBytes = Math.round(((compressedDataUrl.length - compressedDataUrl.indexOf(',') - 1) * 3) / 4);
      const nextKb = Math.max(1, Math.round(approxBytes / 1024));
      setDraftImageBase64(compressedDataUrl);
      setDraftImageFileName(file.name);
      setDraftImageUrl('');
      setDraftCompressionNote(`Compressed to ${format} <=768px (0.76) (${origKb} KB -> ~${nextKb} KB)`);
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : 'Failed to compress image.');
    }
  }

  async function handleRunImageDraft(e: FormEvent) {
    e.preventDefault();
    if (!onAnalyzeProductImage) return;
    setDraftError('');
    if (!draftImageUrl.trim() && !draftImageBase64) {
      setDraftError('Provide an image URL or upload a PNG/JPEG/WebP image first.');
      return;
    }
    const parsedPrice = draftPriceHint ? Number(draftPriceHint) : undefined;
    try {
      const result = await onAnalyzeProductImage({
        imageUrl: draftImageUrl.trim() || undefined,
        imageBase64: draftImageBase64 || undefined,
        priceHint:
          parsedPrice && Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : undefined,
        categoryHint: draftCategoryHint,
      });
      if (result) {
        setAnalyzedDraft(result);
        const cat =
          categories.find((c) =>
            c.nameEn.toLowerCase().includes((result.category || '').toLowerCase())
          ) || categories[0];
        const slugCandidate = (result.titleEn || '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const matchedExisting = products.find(
          (p) =>
            p.categoryId === cat?.id &&
            (p.slug === slugCandidate ||
              p.titleEn.trim().toLowerCase() === result.titleEn.trim().toLowerCase() ||
              (result.titleBn.trim() && p.titleBn.trim() === result.titleBn.trim()))
        );
        const nextDraft: ActiveProductDraft = {
          id: `draft-${Date.now()}`,
          existingProductId: matchedExisting?.id || null,
          titleEn: result.titleEn || '',
          titleBn: result.titleBn || '',
          subtitleEn: result.shortDescriptionEn || '',
          subtitleBn: result.shortDescriptionBn || '',
          descriptionEn: result.longDescriptionEn || '',
          descriptionBn: result.longDescriptionBn || '',
          categoryId: cat?.id || categories[0]?.id || 'cat-georgette',
          fabric: result.material || 'Georgette',
          workType: result.pattern || 'Embroidery',
          color: result.color || '',
          colorNotApplicable: !result.color || isColorNotApplicable(result.color),
          priceBDT: Number(result.suggestedPriceBDT) || 2800,
          images: [result.imageUrl || draftImageBase64 || draftImageUrl].filter(Boolean),
          seoTitle: result.titleEn || '',
          seoDescription: result.shortDescriptionEn || '',
          tags: Array.isArray(result.seoTags) ? result.seoTags : [],
          stock: 10,
          sku: `DP-${Date.now().toString(36).slice(-5).toUpperCase()}`,
          updatedAt: new Date().toISOString(),
        };
        setActiveDraft(nextDraft);
        setDraftModalOpen(true);
      }
    } catch (err) {
      const msg = toReadableErrorMessage(err, 'Image analysis failed.');
      setDraftError(msg);
    }
  }

  async function handleSaveFromDraftModal(
    draft: ActiveProductDraft,
    mode: 'draft' | 'live'
  ): Promise<Product | null> {
    if (!onSaveDraftProduct) {
      if (onApplyAnalyzedDraftToProductForm) {
        onApplyAnalyzedDraftToProductForm({
          titleEn: draft.titleEn,
          titleBn: draft.titleBn,
          shortDescriptionEn: draft.subtitleEn,
          shortDescriptionBn: draft.subtitleBn,
          longDescriptionEn: draft.descriptionEn,
          longDescriptionBn: draft.descriptionBn,
          category: draft.categoryId,
          color: draft.colorNotApplicable ? 'N/A' : draft.color,
          pattern: draft.workType,
          material: draft.fabric,
          style: 'Unstitched Three-Piece',
          seoTags: draft.tags,
          suggestedPriceBDT: draft.priceBDT,
          imageUrl: draft.images[0],
        });
      }
      setActiveDraft(null);
      setDraftModalOpen(false);
      return null;
    }

    setSavingDraftModal(true);
    try {
      const slug = (draft.titleEn || draft.titleBn || `product-${Date.now()}`)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const existingMatch =
        draft.existingProductId ||
        products.find(
          (p) =>
            p.categoryId === draft.categoryId &&
            (p.slug === slug ||
              p.titleEn.trim().toLowerCase() === draft.titleEn.trim().toLowerCase() ||
              (draft.titleBn.trim() && p.titleBn.trim() === draft.titleBn.trim()))
        )?.id;

      const variants = buildVariantsFromDraft(draft);
      const saved = await onSaveDraftProduct({
        id: existingMatch || undefined,
        slug: slug || `dp-${Date.now()}`,
        categoryId: draft.categoryId,
        subcategoryId: draft.subcategoryId || undefined,
        titleEn: draft.titleEn.trim() || draft.titleBn.trim(),
        titleBn: draft.titleBn.trim() || draft.titleEn.trim(),
        subtitleEn: draft.subtitleEn.trim(),
        subtitleBn: draft.subtitleBn.trim(),
        descriptionEn: draft.descriptionEn.trim(),
        descriptionBn: draft.descriptionBn.trim(),
        fabric: draft.fabric || undefined,
        workType: draft.workType || undefined,
        seoTitle: draft.seoTitle || draft.titleEn,
        seoDescription: draft.seoDescription || draft.subtitleEn,
        tags: draft.tags || [],
        colors: draft.colorNotApplicable || isColorNotApplicable(draft.color) ? [] : [draft.color.trim()],
        sku: draft.sku || `DP-${Date.now().toString(36).slice(-5).toUpperCase()}`,
        priceBDT: Math.max(1, Number(draft.priceBDT) || 1),
        compareAtPriceBDT: draft.compareAtPriceBDT || undefined,
        images: draft.images.length > 0 ? draft.images : ['/src/assets/images/dp_georgette_embroidery_1796980745198.jpg'],
        variants,
        featured: mode === 'live',
        isActive: mode === 'live',
      });
      setLastSavedDraftProduct(saved);
      setActiveDraft(null);
      setDraftModalOpen(false);
      if (onNotify) {
        onNotify(
          mode === 'live'
            ? lang === 'bn'
              ? `"${saved.titleEn}" লাইভ প্রকাশিত হয়েছে!`
              : `"${saved.titleEn}" published live!`
            : lang === 'bn'
              ? `"${saved.titleEn}" ড্রাফট (লুকানো) হিসেবে সংরক্ষিত হয়েছে।`
              : `"${saved.titleEn}" saved as hidden Draft.`
        );
      }
      return saved;
    } finally {
      setSavingDraftModal(false);
    }
  }

  async function handleRollbackSaved(productId: string) {
    if (!onDeleteDraftProduct) return;
    setSavingDraftModal(true);
    try {
      await onDeleteDraftProduct(productId);
      setLastSavedDraftProduct(null);
      if (onNotify) {
        onNotify(lang === 'bn' ? 'সর্বশেষ সেভ করা পণ্য রোলব্যাক হয়েছে।' : 'Last saved product rolled back.');
      }
    } catch (err) {
      if (onError) onError(toReadableErrorMessage(err, 'Unable to rollback product.'));
    } finally {
      setSavingDraftModal(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Top 3-Slot AI Failover Chain Bar (Always visible, ZERO Developer button) */}
      <AdminAiProviderCard
        lang={lang}
        onDictateText={(transcript) =>
          setAgentInstruction((prev) => (prev ? `${prev} ${transcript}` : transcript))
        }
      />

      {/* CLEAN LANDING HUB (Turn 38/39) */}
      {aiViewMode === 'hub' && (
        <div className="space-y-4">
          {/* Prominent "Talk to Store Manager" Hero Card */}
          <div className="atelier-panel border-dp-accent/55 p-5 sm:p-6 bg-dp-paper-elevated flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'স্টোর ম্যানেজার স্টুডিও' : 'Store Manager Studio'}</span>
                </span>
                {csDailyStats && typeof csDailyStats.used === 'number' && (
                  <span className="px-2 py-0.5 rounded bg-dp-paper-muted border border-dp-ink/12 font-mono-num text-[10px] text-dp-ink font-semibold">
                    CS Today: {csDailyStats.used}
                    {typeof csDailyStats.limit === 'number' ? ` / ${csDailyStats.limit}` : ''}
                  </span>
                )}
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-dp-ink">
                {lang === 'bn'
                  ? 'স্টোর ম্যানেজারের সাথে কথা বলুন'
                  : 'Talk to Store Manager'}
              </h2>
              <p className="text-xs text-dp-ink-soft leading-relaxed">
                {lang === 'bn'
                  ? 'ফুল-উইডথ চ্যাটে ছবি আপলোড করে প্রোডাক্ট ড্রাফট করুন, দাম/স্টক আপডেট করুন, অথবা অর্ডার ও CMS নিয়ন্ত্রণ করুন।'
                  : 'Open the full-width Studio to update prices/stock, manage orders, edit CMS copy, or upload a photo to draft and review a product.'}
              </p>
              {activeDraft && (
                <button
                  type="button"
                  onClick={() => setDraftModalOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-dp-accent-deep hover:underline pt-1"
                >
                  <span>
                    {lang === 'bn'
                      ? `চলমান ড্রাফট খুলুন: ${activeDraft.titleBn || activeDraft.titleEn}`
                      : `Resume Active Draft: ${activeDraft.titleEn || activeDraft.titleBn}`}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {lastSavedDraftProduct && onJumpToProduct && (
                <button
                  type="button"
                  onClick={() => onJumpToProduct(lastSavedDraftProduct)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline pt-1 ml-3"
                >
                  <span>Go to Saved Product →</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setAiViewMode('studio')}
              className="atelier-btn-primary px-6 py-3 text-sm inline-flex items-center justify-center gap-2 shrink-0"
            >
              <Bot className="w-4 h-4" />
              <span>{lang === 'bn' ? 'স্টুডিও খুলুন' : 'Open Full-Width Studio'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Collapsible Card 1: Create Video / Reel */}
          <div className="atelier-panel border-dp-ink/12 overflow-hidden">
            <button
              type="button"
              onClick={() => setReelOpen((v) => !v)}
              aria-expanded={reelOpen}
              className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-dp-paper-muted/60 transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Film className="w-4 h-4 text-dp-accent-deep shrink-0" />
                <div>
                  <div className="font-display text-base font-semibold text-dp-ink">
                    {lang === 'bn' ? 'ভিডিও / রিল তৈরি করুন' : 'Create Video / Reel'}
                  </div>
                  <div className="text-[11px] text-dp-ink-soft">
                    {lang === 'bn'
                      ? 'ব্রাউজার ক্যানভাসে হালকা .webm প্রোমো রিল তৈরি করুন।'
                      : 'Lightweight browser Canvas .webm promo reel generator.'}
                  </div>
                </div>
              </div>
              {reelOpen ? (
                <ChevronUp className="w-4 h-4 text-dp-ink-soft shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-dp-ink-soft shrink-0" />
              )}
            </button>
            {reelOpen && (
              <div className="p-4 border-t border-dp-ink/10">
                <AdminPromoReelBuilder lang={lang} />
              </div>
            )}
          </div>

          {/* Collapsible Card 2: Customer Service Test & Permissions */}
          <div className="atelier-panel border-dp-ink/12 overflow-hidden">
            <button
              type="button"
              onClick={() => setCsPanelOpen((v) => !v)}
              aria-expanded={csPanelOpen}
              className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-dp-paper-muted/60 transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <MessageSquareHeart className="w-4 h-4 text-dp-accent-deep shrink-0" />
                <div>
                  <div className="font-display text-base font-semibold text-dp-ink">
                    {lang === 'bn'
                      ? 'কাস্টমার সার্ভিস টেস্ট ও পারমিশন'
                      : 'Customer Service Test & Permissions'}
                  </div>
                  <div className="text-[11px] text-dp-ink-soft">
                    {lang === 'bn'
                      ? '৮টি এজেন্ট পারমিশন, কনসিয়ার্জ অ্যাক্টিভ টগল এবং ১৫-মেসেজ টেক্সট টেস্ট কনসোল।'
                      : 'Manage all 8 Agent A permissions, Agent B toggle, and isolated 15-message CS test console.'}
                  </div>
                </div>
              </div>
              {csPanelOpen ? (
                <ChevronUp className="w-4 h-4 text-dp-ink-soft shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-dp-ink-soft shrink-0" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Studio Header Back Bar + Sticky Active Draft Bar */}
      {aiViewMode === 'studio' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setAiViewMode('hub')}
              className="atelier-btn-secondary px-3.5 py-1.5 text-xs inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'AI হাবে ফিরুন' : 'Back to AI Hub'}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {lastSavedDraftProduct && onJumpToProduct && (
                <button
                  type="button"
                  onClick={() => onJumpToProduct(lastSavedDraftProduct)}
                  className="px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-300 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  Go to Saved Product →
                </button>
              )}
              <button
                type="button"
                onClick={() => setSeoDrawerOpen((v) => !v)}
                className="atelier-btn-secondary px-3 py-1.5 text-xs"
              >
                {seoDrawerOpen ? 'Hide SEO Pack' : 'SEO Pack Tool'}
              </button>
            </div>
          </div>

          {activeDraft && (
            <div className="sticky top-16 z-20 p-3 rounded-xl bg-dp-paper-elevated border border-dp-accent/60 shadow-md flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <AdminUploadThumb
                  url={activeDraft.images[0] || ''}
                  alt={activeDraft.titleEn || 'Active draft'}
                  objectFit="cover"
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-dp-accent-deep font-semibold">
                    {lang === 'bn' ? 'সক্রিয় প্রোডাক্ট ড্রাফট' : 'Active Product Draft'}
                  </div>
                  <div className="text-xs font-semibold text-dp-ink truncate">
                    {activeDraft.titleEn || activeDraft.titleBn || 'Untitled Draft'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setDraftModalOpen(true)}
                  className="atelier-btn-primary px-3.5 py-1.5 text-xs"
                >
                  {lang === 'bn' ? 'রিভিউ ও সেভ করুন' : 'Review & Save Draft'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveDraft(null)}
                  className="atelier-btn-secondary px-2.5 py-1.5 text-xs"
                >
                  {lang === 'bn' ? 'মুছুন' : 'Discard'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* FULL-WIDTH STORE MANAGER STUDIO + COLLAPSIBLE CS/PERMISSIONS */}
      <div className="space-y-4">
        <div className={`${aiViewMode === 'studio' ? 'block' : 'hidden'} atelier-panel p-4 sm:p-5 space-y-4`}>
          <BrowserPermissionsPrompt lang={lang} needsMicrophone={true} needsNotifications={true} />
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-dp-ink/10 pb-3">
            <div className="space-y-0.5">
              <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" />
                <span>Edge AI Runtime</span>
              </div>
              <h2 className="font-display text-lg font-semibold text-dp-ink">
                {lang === 'bn' ? 'এজ ওয়ার্কার ও AI কানেকশন' : 'Storefront AI & Worker Runtime'}
              </h2>
            </div>
            <button
              type="button"
              disabled={aiBusy}
              onClick={onTestWorkerAi}
              className="atelier-btn-secondary px-3.5 py-2 text-xs disabled:opacity-50"
            >
              {aiBusy ? 'Testing...' : 'Test AI Connection'}
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-dp-paper-muted border border-dp-ink/10 space-y-2 text-xs text-dp-ink-soft leading-relaxed">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                Model:{' '}
                <span className="font-mono-num text-dp-accent-deep font-semibold">{runtimeModel}</span>{' '}
                (Edge <span className="font-mono-num text-dp-ink">/api/agent-a</span> &amp;{' '}
                <span className="font-mono-num text-dp-ink">/api/agent-b</span>)
              </span>
              {workersAiBinding !== null && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    workersAiBinding
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {workersAiBinding ? 'Workers AI Binding: Ready' : 'Workers AI Binding: Inactive'}
                </span>
              )}
            </div>
            <p>
              {lang === 'bn'
                ? 'API কী ব্রাউজার বা ডেটাবেজ টেবিলে রাখা হয় না — এটি সার্ভার এনভায়রনমেন্ট সিক্রেট থেকে নিরাপদে ব্যবহৃত হয়।'
                : 'AI keys stay exclusively inside server environment secrets — never in browser code or database rows.'}
            </p>
          </div>

          {workerStatusText && (
            <div className="p-3 rounded-lg bg-dp-paper-muted border border-dp-accent/50 text-xs text-dp-ink">
              {workerStatusText}
            </div>
          )}

          {/* Agent A Interactive Chat Memory Console */}
          <div className="pt-1 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] uppercase tracking-wider text-dp-accent-deep font-semibold flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Store Manager · Command Console</span>
                <span className="px-1.5 py-0.5 rounded bg-dp-paper-muted border border-dp-ink/12 font-mono-num text-[10px] text-dp-ink">
                  {chatMessages.length} / {MAX_AGENT_A_TURNS}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {lastAffectedProductId && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-dp-paper-muted border border-dp-accent/40 text-[10px] font-mono-num text-dp-ink"
                    title="Active context product for pronoun commands like 'set its stock to 10'"
                  >
                    <Tag className="w-2.5 h-2.5 text-dp-accent-deep" />
                    <span className="max-w-[130px] truncate">{lastAffectedProductId}</span>
                  </span>
                )}
                <button
                  type="button"
                  disabled={aiBusy || (chatMessages.length === 0 && !lastAffectedProductId)}
                  onClick={handleResetChatMemory}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-dp-ink/15 bg-dp-paper-elevated hover:border-dp-accent text-[10px] font-semibold text-dp-ink-soft disabled:opacity-40"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{lang === 'bn' ? 'নতুন চ্যাট' : 'New Chat / Reset Memory'}</span>
                </button>
              </div>
            </div>

            {/* Persisted Chat History Window */}
            <div className="rounded-xl bg-dp-paper-muted border border-dp-ink/12 p-3 max-h-64 overflow-y-auto space-y-2.5">
              {chatMessages.length === 0 ? (
                <div className="text-[11px] text-dp-ink-soft italic py-4 text-center">
                  {lang === 'bn'
                    ? 'Store Manager মেমরি প্রস্তুত (সর্বোচ্চ ৩০টি মেসেজ) — প্রোডাক্ট, দাম, স্টক, অর্ডার বা CMS পরিবর্তন লিখুন।'
                    : 'Store Manager memory ready (up to 30 messages stored locally). Ask for store stats, update prices/stock, manage orders, or edit CMS copy.'}
                </div>
              ) : (
                chatMessages.map((msg, idx) => (
                  <div
                    key={`${msg.role}-${idx}-${msg.timestamp || ''}`}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-xl px-3 py-2 text-xs space-y-1.5 ${
                        msg.role === 'user'
                          ? 'bg-dp-ink text-dp-paper'
                          : 'bg-dp-paper-elevated border border-dp-ink/12 text-dp-ink'
                      }`}
                    >
                      <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                      {msg.role === 'assistant' &&
                        (msg.commandType || msg.slotLabel || typeof msg.latencyMs === 'number' || msg.failoverUsed) && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px] font-mono-num">
                            {msg.commandType && (
                              <span className="px-1.5 py-0.5 rounded bg-dp-paper-muted border border-dp-ink/10 text-dp-accent-deep">
                                {msg.commandType}
                              </span>
                            )}
                            {msg.executed && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700">
                                updated
                              </span>
                            )}
                            {msg.slotLabel && (
                              <span className="px-1.5 py-0.5 rounded bg-dp-paper-muted border border-dp-ink/10 text-dp-ink-soft">
                                {msg.slotLabel}
                              </span>
                            )}
                            {typeof msg.latencyMs === 'number' && (
                              <span className="px-1.5 py-0.5 rounded bg-dp-paper-muted border border-dp-ink/10 text-dp-ink-soft">
                                {msg.latencyMs}ms
                              </span>
                            )}
                            {msg.failoverUsed && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                                failover
                              </span>
                            )}
                          </div>
                        )}
                      {msg.role === 'assistant' && msg.commandType === 'prepare_product_draft' && activeDraft && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => setDraftModalOpen(true)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-dp-ink text-dp-paper text-[11px] font-semibold hover:opacity-90"
                          >
                            <Eye className="w-3 h-3" />
                            <span>{lang === 'bn' ? 'ড্রাফট রিভিউ করুন' : 'Review Draft'}</span>
                          </button>
                        </div>
                      )}
                      {msg.role === 'assistant' &&
                        msg.executed &&
                        msg.verifiedSaved &&
                        msg.affectedProductId && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {onJumpToProduct && (
                              <button
                                type="button"
                                onClick={() => {
                                  const match = products.find((p) => p.id === msg.affectedProductId);
                                  if (match) onJumpToProduct(match);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 text-[11px] font-semibold"
                              >
                                <Eye className="w-3 h-3" />
                                <span>{lang === 'bn' ? 'ক্যাটালগে দেখুন' : 'View in Catalog'}</span>
                              </button>
                            )}
                            {onDeleteDraftProduct && (
                              <button
                                type="button"
                                onClick={() => void handleRollbackSaved(msg.affectedProductId!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[11px] font-semibold"
                              >
                                <Undo2 className="w-3 h-3" />
                                <span>{lang === 'bn' ? 'আন্ডু' : 'Undo'}</span>
                              </button>
                            )}
                          </div>
                        )}
                    </div>
                  </div>
                ))
              )}

              {aiBusy && (
                <div className="flex justify-start">
                  <div className="rounded-xl px-3 py-2 text-xs bg-dp-paper-elevated border border-dp-ink/12 text-dp-ink-soft flex items-center gap-1.5">
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-dp-accent animate-bounce" />
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-dp-accent animate-bounce [animation-delay:120ms]" />
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-dp-accent animate-bounce [animation-delay:240ms]" />
                    <span className="ml-1 text-[11px]">Thinking...</span>
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <label
                title={lang === 'bn' ? 'ছবি আপলোড (WebP ≤768px)' : 'Attach photo for draft (WebP ≤768px)'}
                className="atelier-btn-secondary inline-flex items-center justify-center p-2.5 cursor-pointer shrink-0"
              >
                <ImagePlus className="w-4 h-4 text-dp-accent-deep" />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    void handleDraftFileChange(e);
                  }}
                />
              </label>
              <input
                value={agentInstruction}
                onChange={(e) => setAgentInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && agentInstruction.trim() && !aiBusy) {
                    e.preventDefault();
                    void submitAgentCommand(agentInstruction);
                  }
                }}
                placeholder="e.g. 'Set price of Noor-e-Zar to 4650' or 'Set its stock to 15'"
                className="atelier-input flex-1 text-xs py-2.5"
              />
              <button
                type="button"
                disabled={aiBusy || !agentInstruction.trim()}
                onClick={() => void submitAgentCommand(agentInstruction)}
                className="atelier-btn-primary px-4 py-2 text-xs disabled:opacity-50 flex items-center gap-1.5 shrink-0"
              >
                <Bot className="w-3.5 h-3.5" />
                <span>Execute</span>
              </button>
            </div>
            {activeDraft && (
              <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-dp-ink-soft">
                <span>
                  {lang === 'bn'
                    ? 'একটি প্রোডাক্ট ড্রাফট রিভিউয়ের জন্য প্রস্তুত।'
                    : 'Draft ready for review & save.'}
                </span>
                <button
                  type="button"
                  onClick={() => setDraftModalOpen(true)}
                  className="font-semibold text-dp-accent-deep hover:underline"
                >
                  Review Draft →
                </button>
              </div>
            )}
            {pendingApproval && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-3 text-xs text-amber-950">
                <div className="font-semibold">
                  Confirmation Required Before Database Mutation ({pendingApproval.commandType})
                </div>
                <p className="leading-relaxed">{pendingApproval.message}</p>
                {pendingApproval.pendingAction && (
                  <div className="p-2.5 rounded-lg bg-white/80 border border-amber-200 font-mono-num text-[11px] space-y-1">
                    <div>
                      actionType: <span className="font-semibold">{pendingApproval.pendingAction.actionType}</span> · entity:{' '}
                      <span className="font-semibold">{pendingApproval.pendingAction.targetEntity}</span>
                    </div>
                    {pendingApproval.pendingAction.targetId && (
                      <div>targetId: {pendingApproval.pendingAction.targetId}</div>
                    )}
                    {pendingApproval.pendingAction.computedSlug && (
                      <div>computedSlug: {pendingApproval.pendingAction.computedSlug}</div>
                    )}
                    <div className="truncate">
                      fields: {JSON.stringify(pendingApproval.pendingAction.fields)}
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => void submitAgentCommand(pendingApproval.instruction, true, pendingApproval.pendingAction)}
                    className="atelier-btn-primary px-4 py-2 text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Confirm &amp; Apply</span>
                  </button>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={handleRejectPendingApproval}
                    className="atelier-btn-secondary px-4 py-2 text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Not Confirmed / Edit</span>
                  </button>
                </div>
              </div>
            )}
            {agentCommandOutput && chatMessages.length === 0 && (
              <pre className="p-3.5 rounded-lg bg-dp-paper-muted border border-dp-ink/12 text-xs text-dp-ink whitespace-pre-wrap font-sans-ui max-h-48 overflow-y-auto">
                {agentCommandOutput}
              </pre>
            )}
          </div>
        </div>

        {/* AGENT B & GOVERNANCE (Always open so all 8 permission toggles remain visible) */}
        <form
          onSubmit={onSaveAgentConfig}
          className="block atelier-panel border-dp-accent/40 p-4 sm:p-5 space-y-4"
        >
          <div className="space-y-0.5 border-b border-dp-ink/10 pb-3">
            <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
              <MessageSquareHeart className="w-3.5 h-3.5" />
              <span>Agent B &amp; Agent A Permissions</span>
            </div>
            <h2 className="font-display text-lg font-semibold text-dp-ink">
              {lang === 'bn' ? 'কাস্টমার সার্ভিস AI ও গভর্ন্যান্স' : 'Storefront Concierge & Permissions'}
            </h2>
          </div>

          <div className="p-3.5 rounded-xl bg-dp-paper-muted border border-dp-accent/35 space-y-3">
            <div className="flex items-center justify-between border-b border-dp-ink/10 pb-2.5">
              <div>
                <div className="text-xs font-semibold text-dp-accent-deep">
                  Agent B · 24/7 Storefront Concierge
                </div>
                <div className="text-[11px] text-dp-ink-soft">
                  Grounded in live catalog, stock, 3-zone delivery &amp; order tracking · Escalates to support tickets
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-dp-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={agentConfig.agentB.enabled}
                  onChange={(e) =>
                    setAgentConfig({
                      ...agentConfig,
                      agentB: { ...agentConfig.agentB, enabled: e.target.checked },
                    })
                  }
                  className="accent-dp-accent"
                />
                <span>Active</span>
              </label>
            </div>
            <label className="flex items-center justify-between p-2.5 rounded-lg bg-dp-paper-elevated border border-dp-ink/12 text-xs cursor-pointer">
              <span className="text-dp-ink font-medium">
                {lang === 'bn'
                  ? 'হাই-রিস্ক কমান্ডের আগে অনুমোদন বাধ্যতামূলক'
                  : 'Require Admin Approval for High-Risk Actions (Delete Product / Order Status)'}
              </span>
              <input
                type="checkbox"
                checked={agentConfig.agentA.requireApprovalForHighRisk}
                onChange={(e) =>
                  setAgentConfig({
                    ...agentConfig,
                    agentA: {
                      ...agentConfig.agentA,
                      requireApprovalForHighRisk: e.target.checked,
                    },
                  })
                }
                className="accent-dp-accent"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {PERMISSION_LABELS.map((perm) => {
                const checked = Boolean(agentConfig.agentA.permissions[perm.key]);
                return (
                  <label
                    key={perm.key}
                    className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                      checked
                        ? 'bg-dp-paper-elevated border-dp-accent text-dp-ink'
                        : 'bg-dp-paper-elevated/60 border-dp-ink/12 text-dp-ink-soft'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => togglePermission(perm.key, e.target.checked)}
                      className="accent-dp-accent"
                    />
                    <span className="leading-snug">{lang === 'bn' ? perm.labelBn : perm.labelEn}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <button type="submit" className="atelier-btn-primary w-full py-2.5 text-xs">
            Save Agent Governance Settings
          </button>

          {/* Isolated Customer Service Admin Test Console (Text & Numbers Only, 15-message memory) */}
          <div className="pt-2 border-t border-dp-ink/10 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] uppercase tracking-wider text-dp-accent-deep font-semibold flex items-center gap-1.5">
                <MessageSquareHeart className="w-3.5 h-3.5" />
                <span>Customer Service · Text Test Console</span>
                <span className="px-1.5 py-0.5 rounded bg-dp-paper-muted border border-dp-ink/12 font-mono-num text-[10px] text-dp-ink">
                  {csMessages.length} / {MAX_AGENT_B_TURNS}
                </span>
              </div>
              <button
                type="button"
                disabled={csBusy || csMessages.length === 0}
                onClick={handleResetCsMemory}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-dp-ink/15 bg-dp-paper-elevated hover:border-dp-accent text-[10px] font-semibold text-dp-ink-soft disabled:opacity-40"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Memory</span>
              </button>
            </div>
            <div className="rounded-xl bg-dp-paper-muted border border-dp-ink/12 p-3 max-h-48 overflow-y-auto space-y-2 text-xs">
              {csMessages.length === 0 ? (
                <div className="text-[11px] text-dp-ink-soft italic py-3 text-center">
                  {lang === 'bn'
                    ? 'কাস্টমার সার্ভিস মেমরি প্রস্তুত (সর্বোচ্চ ১৫টি টেক্সট মেসেজ) — ছবি বা অডিও নয়, শুধু প্রশ্ন লিখুন।'
                    : 'Isolated Customer Service memory ready (up to 15 text messages). Test product, stock, or delivery queries without image/audio.'}
                </div>
              ) : (
                csMessages.map((msg, idx) => (
                  <div
                    key={`cs-${msg.role}-${idx}-${msg.timestamp || ''}`}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-xl px-3 py-2 text-xs space-y-1 ${
                        msg.role === 'user'
                          ? 'bg-dp-ink text-dp-paper'
                          : 'bg-dp-paper-elevated border border-dp-ink/12 text-dp-ink'
                      }`}
                    >
                      <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                      {msg.role === 'assistant' && (msg.slotLabel || typeof msg.latencyMs === 'number') && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono-num text-dp-ink-soft">
                          {msg.slotLabel && <span>{msg.slotLabel}</span>}
                          {typeof msg.latencyMs === 'number' && <span>· {msg.latencyMs}ms</span>}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            {csError && (
              <div className="p-2 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700">
                {csError}
              </div>
            )}
            <div className="flex gap-2">
              <input
                value={csInput}
                maxLength={600}
                onChange={(e) => setCsInput(e.target.value.slice(0, 600))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && csInput.trim() && !csBusy) {
                    e.preventDefault();
                    void handleRunCsTestMessage();
                  }
                }}
                placeholder="Test text-only CS query (max 600 chars)"
                className="atelier-input flex-1 text-xs py-2"
              />
              <button
                type="button"
                disabled={csBusy || !csInput.trim()}
                onClick={() => void handleRunCsTestMessage()}
                className="atelier-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1 disabled:opacity-50 shrink-0"
              >
                <Send className="w-3.5 h-3.5 text-dp-accent-deep" />
                <span>{csBusy ? 'Sending...' : 'Ask CS'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* SECTION 03: AGENT A SEO & COPY STUDIO */}
      <form
        onSubmit={onGenerateSeoPack}
        className={`${aiViewMode === 'studio' && seoDrawerOpen ? 'block' : 'hidden'} atelier-panel p-4 sm:p-5 space-y-3.5`}
      >
        <div className="space-y-0.5">
          <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Agent A SEO &amp; Bilingual Product Pack</span>
          </div>
          <h3 className="font-display text-lg font-semibold text-dp-ink">
            Generate Product Copy, SEO Title, Meta Description &amp; Tags
          </h3>
          <p className="text-xs text-dp-ink-soft">
            {lang === 'bn'
              ? 'Agent A শুধু ক্যাটালগ, কনটেন্ট ও SEO কপি ড্রাফ্ট করে—কোনো ছবি, ভিডিও বা অডিও জেনারেশন যুক্ত নয়।'
              : 'Agent A (CMS & Copy) and Agent B (Customer Support) operate strictly within catalog, SEO, and support workflows without media/video generation.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            value={seoTopic}
            onChange={(e) => setSeoTopic(e.target.value)}
            placeholder="e.g. Emerald Velvet Eid Three-Piece"
            className="sm:col-span-2 atelier-input text-xs py-2.5"
          />
          <select
            aria-label="SEO Category Context"
            value={seoCategoryName}
            onChange={(e) => setSeoCategoryName(e.target.value)}
            className="atelier-input text-xs py-2.5"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.nameEn}>
                {c.nameEn}
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          disabled={aiBusy || !seoTopic.trim()}
          className="atelier-btn-primary px-5 py-2.5 text-xs disabled:opacity-50"
        >
          {aiBusy ? 'Generating via AI...' : 'Generate Bilingual SEO Pack'}
        </button>

        {generatedSeoPack && (
          <div className="p-4 rounded-xl bg-dp-paper-muted border border-dp-accent/45 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-dp-ink/10">
              <span className="font-semibold text-dp-ink">{generatedSeoPack.titleEn}</span>
              <button
                type="button"
                onClick={() => onApplySeoPackToProductForm(generatedSeoPack)}
                className="px-3 py-1 rounded bg-dp-ink text-dp-accent-dark font-semibold text-[11px]"
              >
                Send to Product Form
              </button>
            </div>
            <div className="text-dp-ink">BN: {generatedSeoPack.titleBn}</div>
            <div className="text-dp-ink-soft">SEO Title: {generatedSeoPack.seoTitle}</div>
            <div className="text-dp-ink-soft">SEO Desc: {generatedSeoPack.seoDescription}</div>
            <div className="text-dp-accent-deep font-mono-num">
              Tags: {generatedSeoPack.tags.join(', ')}
            </div>
          </div>
        )}
      </form>

      {/* SECTION 04: AI PRODUCT DRAFTER FROM IMAGE */}
      {onAnalyzeProductImage && (
        <form
          onSubmit={handleRunImageDraft}
          className={`${aiViewMode === 'studio' ? 'block' : 'hidden'} atelier-panel border-dp-accent/40 p-4 sm:p-5 space-y-3.5`}
        >
          <div className="border-b border-dp-ink/10 pb-2.5">
            <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
              <ImagePlus className="w-3.5 h-3.5" />
              <span>AI Vision Product Drafter</span>
            </div>
            <h3 className="font-display text-lg font-semibold text-dp-ink">
              Draft Bilingual Product Listing from Image
            </h3>
            <p className="text-xs text-dp-ink-soft mt-0.5">
              Automatically compresses uploaded photos client-side to WebP ≤ 768px (0.76, with JPEG
              0.76 fallback) for fast vision analysis, then extracts bilingual titles, copy, fabric,
              color, and SEO tags.
            </p>
          </div>

          {draftError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {draftError}
            </div>
          )}

          {draftCompressionNote && (
            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 font-mono-num">
              {draftCompressionNote}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="block text-xs text-dp-ink-soft mb-1.5">
                Public Image URL (HTTPS)
              </label>
              <input
                value={draftImageUrl}
                onChange={(e) => {
                  setDraftImageUrl(e.target.value);
                  if (e.target.value) {
                    setDraftImageBase64('');
                    setDraftImageFileName('');
                    setDraftCompressionNote('');
                  }
                }}
                placeholder="https://example.com/three-piece-emerald.jpg"
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs text-dp-ink-soft mb-1.5">Or Upload Image (PNG/JPG/WebP)</label>
              <div className="flex items-center gap-2">
                <AdminUploadThumb
                  url={draftImageBase64 || draftImageUrl}
                  alt={lang === 'bn' ? 'ড্রাফট ছবি প্রিভিউ' : 'Store Manager photo draft preview'}
                  objectFit="cover"
                  size="sm"
                />
                <label className="atelier-btn-secondary flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs cursor-pointer">
                  <ImagePlus className="w-3.5 h-3.5 text-dp-accent-deep shrink-0" />
                  <span className="truncate">{draftImageFileName || 'Choose File (<5MB)'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleDraftFileChange(e)}
                  />
                </label>
              </div>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-dp-ink-soft mb-1.5">Price Hint (BDT)</label>
              <input
                type="number"
                min={1}
                max={5000000}
                value={draftPriceHint}
                onChange={(e) => setDraftPriceHint(e.target.value)}
                placeholder="Auto"
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-dp-ink-soft mb-1.5">Category Hint</label>
              <select
                aria-label="Draft product category hint"
                value={draftCategoryHint}
                onChange={(e) => setDraftCategoryHint(e.target.value)}
                className="atelier-input text-xs py-2"
              >
                <option value="Three Piece">Three Piece</option>
                <option value="Georgette">Georgette Three Piece</option>
                <option value="Lawn">Lawn Three Piece</option>
                <option value="Cotton">Cotton Three Piece</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={aiBusy || (!draftImageUrl.trim() && !draftImageBase64)}
              className="atelier-btn-primary px-5 py-2.5 text-xs disabled:bg-dp-paper-muted disabled:text-dp-ink-soft disabled:border disabled:border-dp-ink/15 disabled:cursor-not-allowed"
            >
              {aiBusy ? 'Analyzing Product Image...' : 'Draft Product from Image'}
            </button>
            {!draftImageUrl.trim() && !draftImageBase64 && (
              <span className="text-[11px] text-dp-ink-soft">
                {lang === 'bn'
                  ? 'প্রথমে একটি ছবি আপলোড করুন বা URL দিন।'
                  : 'Upload a photo or paste an HTTPS image URL to enable drafting.'}
              </span>
            )}
          </div>

          {analyzedDraft && (
            <div className="p-4 rounded-xl bg-dp-paper-muted border border-dp-accent/45 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-dp-ink/10">
                <div>
                  <div className="font-semibold text-dp-ink">{analyzedDraft.titleEn}</div>
                  <div className="text-dp-ink-soft">{analyzedDraft.titleBn}</div>
                </div>
                {onApplyAnalyzedDraftToProductForm && (
                  <button
                    type="button"
                    onClick={() => onApplyAnalyzedDraftToProductForm(analyzedDraft)}
                    className="px-3 py-1.5 rounded bg-dp-ink text-dp-accent-dark font-semibold text-[11px]"
                  >
                    Open in Product Form
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-num text-[11px] text-dp-ink-soft">
                <div>Color: {analyzedDraft.color}</div>
                <div>Material: {analyzedDraft.material}</div>
                <div>Style: {analyzedDraft.style}</div>
                <div>Suggested: BDT {analyzedDraft.suggestedPriceBDT}</div>
              </div>
              <p className="text-dp-ink">{analyzedDraft.longDescriptionEn}</p>
              <div className="text-dp-accent-deep font-mono-num">
                Tags: {(analyzedDraft.seoTags || []).join(', ')}
              </div>
            </div>
          )}
        </form>
      )}

      {/* Locked Blurred-Backdrop Draft Review & Save Modal (motion/react) */}
      <DraftReviewModal
        open={draftModalOpen}
        lang={lang}
        draft={activeDraft}
        categories={categories}
        saving={savingDraftModal}
        onCloseKeepDraft={() => setDraftModalOpen(false)}
        onDraftChange={setActiveDraft}
        onSaveDraftProduct={handleSaveFromDraftModal}
        onRollbackSaved={onDeleteDraftProduct ? handleRollbackSaved : undefined}
        lastSavedProduct={lastSavedDraftProduct}
      />
    </div>
  );
}
