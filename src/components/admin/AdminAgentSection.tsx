import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Bot,
  Cpu,
  ImagePlus,
  MessageSquareHeart,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Tag,
} from 'lucide-react';
import type {
  AgentPermissionKey,
  AgentPlatformConfig,
  Category,
  Language,
} from '../../lib/commerce';
import { validateMediaUploadFile } from '../../lib/supabaseStorage';
import { AdminAiProviderCard } from './AdminAiProviderCard';
import { AdminPromoReelBuilder } from './AdminPromoReelBuilder';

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
}

export interface AgentCommandExecutionResult {
  commandType?: string;
  message: string;
  executed?: boolean;
  requiresApproval?: boolean;
  provider?: string;
  model?: string;
  slotLabel?: string;
  failoverUsed?: boolean;
  latencyMs?: number;
  lastAffectedProductId?: string | null;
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
    }
  ) => Promise<AgentCommandExecutionResult | void>;
  pendingApproval?: { instruction: string; commandType: string; message: string } | null;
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
}

const CHAT_MEMORY_STORAGE_KEY = 'dp_agent_a_chat_v1';
const MAX_STORED_TURNS = 10;
const VISION_MAX_DIM_PX = 768;
const VISION_WEBP_QUALITY = 0.76;
const VISION_JPEG_FALLBACK_QUALITY = 0.76;

const PERMISSION_LABELS: { key: AgentPermissionKey; labelEn: string; labelBn: string }[] = [
  { key: 'read_only', labelEn: 'Read-only Catalog & Analytics', labelBn: 'শুধু রিড-অনলি ক্যাটালগ' },
  { key: 'content_editing', labelEn: 'SEO & Copy Generation', labelBn: 'SEO ও বিবরণ তৈরি' },
  { key: 'product_management', labelEn: 'Product Catalog CRUD', labelBn: 'প্রোডাক্ট ম্যানেজমেন্ট' },
  { key: 'inventory_management', labelEn: 'Live Stock Updates', labelBn: 'ইনভেন্টরি ও স্টক কন্ট্রোল' },
  { key: 'order_management', labelEn: 'Order Management', labelBn: 'অর্ডার ম্যানেজমেন্ট' },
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
    const raw = window.localStorage.getItem(CHAT_MEMORY_STORAGE_KEY);
    if (!raw) return { messages: [], lastAffectedProductId: null };
    const parsed = JSON.parse(raw) as Partial<PersistedAgentChatState>;
    const safeMessages = Array.isArray(parsed.messages)
      ? parsed.messages
          .filter(
            (m): m is AgentChatMessage =>
              Boolean(m) &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.content === 'string' &&
              m.content.trim().length > 0
          )
          .slice(-MAX_STORED_TURNS)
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
      CHAT_MEMORY_STORAGE_KEY,
      JSON.stringify({
        messages: state.messages.slice(-MAX_STORED_TURNS),
        lastAffectedProductId: state.lastAffectedProductId,
      })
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
}: AdminAgentSectionProps) {
  const [agentInstruction, setAgentInstruction] = useState('');
  const [runtimeModel, setRuntimeModel] = useState('gemini-helium');
  const [workersAiBinding, setWorkersAiBinding] = useState<boolean | null>(null);
  const [chatMessages, setChatMessages] = useState<AgentChatMessage[]>(() => loadPersistedChatState().messages);
  const [lastAffectedProductId, setLastAffectedProductId] = useState<string | null>(
    () => loadPersistedChatState().lastAffectedProductId
  );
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
    let active = true;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { geminiModel?: string; workersAiBinding?: boolean } | null) => {
        if (!active || !data) return;
        if (data.geminiModel) setRuntimeModel(data.geminiModel);
        if (typeof data.workersAiBinding === 'boolean') setWorkersAiBinding(data.workersAiBinding);
      })
      .catch(() => {
        // Non-blocking runtime label lookup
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
        window.localStorage.removeItem(CHAT_MEMORY_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }

  async function submitAgentCommand(instruction: string, confirmHighRisk = false) {
    const trimmed = instruction.trim();
    if (!trimmed) return;

    const historyForApi = chatMessages
      .slice(-MAX_STORED_TURNS)
      .map((m) => ({ role: m.role, content: m.content }));

    const nextMessages: AgentChatMessage[] = confirmHighRisk
      ? chatMessages
      : [
          ...chatMessages,
          {
            role: 'user' as const,
            content: trimmed,
            timestamp: new Date().toISOString(),
          },
        ].slice(-MAX_STORED_TURNS);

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
    });

    if (result && result.message) {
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
      };
      setChatMessages((prev) => [...prev, assistantBubble].slice(-MAX_STORED_TURNS));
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
      }
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : 'Image analysis failed.');
    }
  }

  return (
    <div className="space-y-5">
      {/* SECTION 01 + 02: AI RUNTIME & AGENT GOVERNANCE */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-6 atelier-panel p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-dp-ink/10 pb-3">
            <div className="space-y-0.5">
              <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" />
                <span>01 · Edge AI Runtime</span>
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
                <span>Agent A · Natural-Language CMS Console</span>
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
                    ? 'Agent A মেমরি প্রস্তুত — প্রোডাক্ট, দাম, স্টক, অর্ডার বা CMS পরিবর্তন লিখুন।'
                    : 'Agent A memory ready (last 10 turns saved locally). Ask for store stats, update prices/stock, manage orders, or edit CMS copy.'}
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

            <div className="flex gap-2">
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
            {pendingApproval && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-3 text-xs text-amber-950">
                <div className="font-semibold">
                  High-Risk Command Confirmation Required ({pendingApproval.commandType})
                </div>
                <p className="leading-relaxed">{pendingApproval.message}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => void submitAgentCommand(pendingApproval.instruction, true)}
                    className="atelier-btn-primary px-4 py-2 text-xs disabled:opacity-50"
                  >
                    Confirm High-Risk Action
                  </button>
                  <button
                    type="button"
                    onClick={onCancelPendingApproval}
                    className="atelier-btn-secondary px-4 py-2 text-xs"
                  >
                    Cancel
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

        {/* AGENT B & GOVERNANCE */}
        <form
          onSubmit={onSaveAgentConfig}
          className="xl:col-span-6 atelier-panel border-dp-accent/40 p-4 sm:p-5 space-y-4"
        >
          <div className="space-y-0.5 border-b border-dp-ink/10 pb-3">
            <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
              <MessageSquareHeart className="w-3.5 h-3.5" />
              <span>02 · Agent B &amp; Agent A Permissions</span>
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
        </form>
      </div>

      {/* SECTION 03: AGENT A SEO & COPY STUDIO */}
      <form onSubmit={onGenerateSeoPack} className="atelier-panel p-4 sm:p-5 space-y-3.5">
        <div className="space-y-0.5">
          <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>03 · Agent A SEO &amp; Bilingual Product Pack</span>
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
        <form onSubmit={handleRunImageDraft} className="atelier-panel border-dp-accent/40 p-4 sm:p-5 space-y-3.5">
          <div className="border-b border-dp-ink/10 pb-2.5">
            <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
              <ImagePlus className="w-3.5 h-3.5" />
              <span>04 · AI Vision Product Drafter</span>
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
              <label className="atelier-btn-secondary w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5 text-dp-accent-deep" />
                <span className="truncate">{draftImageFileName || 'Choose File (<5MB)'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleDraftFileChange(e)}
                />
              </label>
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

          <button
            type="submit"
            disabled={aiBusy || (!draftImageUrl.trim() && !draftImageBase64)}
            className="atelier-btn-primary px-5 py-2.5 text-xs disabled:opacity-50"
          >
            {aiBusy ? 'Analyzing Product Image...' : 'Draft Product from Image'}
          </button>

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

      {/* Lightweight Browser Canvas .webm Promo Reel Builder (15 fps / 450 kbps) */}
      <AdminPromoReelBuilder lang={lang} />

      {/* Pluggable SSRF-Safe 3-Slot AI Failover Chain & Voice Dictation */}
      <AdminAiProviderCard
        lang={lang}
        onDictateText={(transcript) =>
          setAgentInstruction((prev) => (prev ? `${prev} ${transcript}` : transcript))
        }
      />
    </div>
  );
}
