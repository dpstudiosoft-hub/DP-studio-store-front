import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  Mic,
  MicOff,
  PlugZap,
  Save,
  Trash2,
  Zap,
} from 'lucide-react';
import type { Language } from '../../lib/commerce';
import { getActiveBearerToken } from '../../lib/supabaseService';
import { toReadableErrorMessage } from '../../lib/readableError';

type ProviderType = 'workers_ai' | 'gemini' | 'openai_compatible' | 'custom_http';
type AuthHeaderMode = 'bearer' | 'x_api_key' | 'custom_header';
type AiPipelineTarget = 'customer_service' | 'store_manager';

interface PublicAiSlot {
  index: number;
  label: string;
  enabled: boolean;
  provider: ProviderType;
  model: string;
  baseUrl: string;
  authHeaderMode: AuthHeaderMode;
  customHeaderName: string;
  hasApiKey: boolean;
  hasDbKey?: boolean;
  maskedApiKey: string;
  source: 'binding' | 'database' | 'env' | 'none';
  cooldownRemainingSec?: number;
}

interface PublicAiConfig {
  provider: ProviderType;
  model: string;
  workersAiBinding?: boolean;
  slots?: PublicAiSlot[];
}

interface SlotDraft {
  enabled: boolean;
  provider: ProviderType;
  model: string;
  baseUrl: string;
  authHeaderMode: AuthHeaderMode;
  customHeaderName: string;
  apiKeyInput: string;
  carryOverFromSlot?: number;
  clearedKey?: boolean;
  showKey: boolean;
  testing: boolean;
  saving: boolean;
  status: string;
  error: string;
}

interface AiTestFeedback {
  ok: boolean;
  title: string;
  detail: string;
  latencyMs?: number;
}

function createDefaultDrafts(target: AiPipelineTarget): [SlotDraft, SlotDraft, SlotDraft] {
  if (target === 'store_manager') {
    return [
      {
        enabled: true,
        provider: 'gemini',
        model: 'gemini-helium',
        baseUrl: '',
        authHeaderMode: 'bearer',
        customHeaderName: 'X-API-Key',
        apiKeyInput: '',
        showKey: false,
        testing: false,
        saving: false,
        status: '',
        error: '',
      },
      {
        enabled: false,
        provider: 'openai_compatible',
        model: 'gpt-4o-mini',
        baseUrl: 'https://api.openai.com/v1/chat/completions',
        authHeaderMode: 'bearer',
        customHeaderName: 'X-API-Key',
        apiKeyInput: '',
        showKey: false,
        testing: false,
        saving: false,
        status: '',
        error: '',
      },
      {
        enabled: false,
        provider: 'openai_compatible',
        model: 'gpt-4o-mini',
        baseUrl: 'https://api.openai.com/v1/chat/completions',
        authHeaderMode: 'bearer',
        customHeaderName: 'X-API-Key',
        apiKeyInput: '',
        showKey: false,
        testing: false,
        saving: false,
        status: '',
        error: '',
      },
    ];
  }
  return [
    {
      enabled: true,
      provider: 'workers_ai',
      model: '@cf/meta/llama-3.1-8b-instruct-fast',
      baseUrl: '',
      authHeaderMode: 'bearer',
      customHeaderName: 'X-API-Key',
      apiKeyInput: '',
      showKey: false,
      testing: false,
      saving: false,
      status: '',
      error: '',
    },
    {
      enabled: true,
      provider: 'workers_ai',
      model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      baseUrl: '',
      authHeaderMode: 'bearer',
      customHeaderName: 'X-API-Key',
      apiKeyInput: '',
      showKey: false,
      testing: false,
      saving: false,
      status: '',
      error: '',
    },
    {
      enabled: true,
      provider: 'gemini',
      model: 'gemini-helium',
      baseUrl: '',
      authHeaderMode: 'bearer',
      customHeaderName: 'X-API-Key',
      apiKeyInput: '',
      showKey: false,
      testing: false,
      saving: false,
      status: '',
      error: '',
    },
  ];
}

const SLOT_TITLES = ['1 · Primary', '2 · Failover 1', '3 · Failover 2'] as const;

interface SinglePipelineBarProps {
  target: AiPipelineTarget;
  titleEn: string;
  titleBn: string;
  subtitleEn: string;
  subtitleBn: string;
  budgetLabel: string;
  lang: Language;
  initialConfig?: PublicAiConfig | null;
  workersAiBinding: boolean;
  onSyncConfigs: (data: { customerService?: PublicAiConfig; storeManager?: PublicAiConfig }) => void;
  onDictateText?: (transcript: string) => void;
}

function SinglePipelineFailoverBar({
  target,
  titleEn,
  titleBn,
  subtitleEn,
  subtitleBn,
  budgetLabel,
  lang,
  initialConfig,
  workersAiBinding,
  onSyncConfigs,
  onDictateText,
}: SinglePipelineBarProps) {
  const isStoreManager = target === 'store_manager';
  const [expanded, setExpanded] = useState(false);
  const [slotDrafts, setSlotDrafts] = useState<[SlotDraft, SlotDraft, SlotDraft]>(() =>
    createDefaultDrafts(target)
  );
  const [slotSummaries, setSlotSummaries] = useState<PublicAiSlot[]>([]);
  const [chainTesting, setChainTesting] = useState(false);
  const [presetBusy, setPresetBusy] = useState(false);
  const [chainStatus, setChainStatus] = useState('');
  const [chainError, setChainError] = useState('');
  const [aiTestFeedback, setAiTestFeedback] = useState<AiTestFeedback | null>(null);
  // Stashes unsaved typed keys per provider so switching provider back/forth never drops typed keys
  const providerKeyStashRef = useRef<Partial<Record<ProviderType, string>>>({});

  // Voice dictation permission state strictly for Store Manager
  const [micStatus, setMicStatus] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [listening, setListening] = useState(false);

  useEffect(() => {
    if (!initialConfig || !Array.isArray(initialConfig.slots) || initialConfig.slots.length === 0) {
      return;
    }
    setSlotSummaries(initialConfig.slots);
    setSlotDrafts((prev) => {
      const next: [SlotDraft, SlotDraft, SlotDraft] = [prev[0], prev[1], prev[2]];
      for (let i = 0; i < 3; i++) {
        const s = initialConfig.slots?.[i];
        if (!s) continue;
        next[i] = {
          ...prev[i],
          enabled: i === 0 ? true : Boolean(s.enabled),
          provider: isStoreManager && s.provider === 'workers_ai' ? 'gemini' : s.provider,
          model: s.model,
          baseUrl: s.baseUrl || '',
          authHeaderMode: s.authHeaderMode,
          customHeaderName: s.customHeaderName || 'X-API-Key',
          apiKeyInput: '',
          carryOverFromSlot: undefined,
          clearedKey: s.hasDbKey === false && s.source === 'none',
        };
      }
      return next;
    });
  }, [initialConfig, isStoreManager]);

  useEffect(() => {
    if (!isStoreManager) return;
    const refreshMicPermission = async () => {
      if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
      try {
        const perm = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (perm.state === 'granted') setMicStatus('granted');
        else if (perm.state === 'denied') setMicStatus('denied');
        else setMicStatus('unknown');
      } catch {
        // Browser does not expose microphone permission query
      }
    };
    void refreshMicPermission();
    const onFocus = () => void refreshMicPermission();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [isStoreManager]);

  function patchSlot(index: number, patch: Partial<SlotDraft>) {
    setSlotDrafts((prev) => {
      const next: [SlotDraft, SlotDraft, SlotDraft] = [prev[0], prev[1], prev[2]];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  }

  async function handleSaveSlot(index: number, clearApiKey = false) {
    const draft = slotDrafts[index];
    patchSlot(index, { saving: true, status: '', error: '' });
    setChainStatus('');
    setChainError('');
    setAiTestFeedback(null);
    try {
      const token = await getActiveBearerToken();
      if (!token) throw new Error('Super Admin authentication required.');
      const trimmedInput = draft.apiKeyInput.trim();
      if (clearApiKey) {
        delete providerKeyStashRef.current[draft.provider];
      } else if (trimmedInput) {
        providerKeyStashRef.current[draft.provider] = trimmedInput;
      }
      const res = await fetch('/api/admin/ai-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          target,
          action: 'save_slot',
          slotIndex: index,
          enabled: index === 0 ? true : draft.enabled,
          provider: draft.provider,
          model: draft.model.trim(),
          baseUrl: draft.baseUrl.trim(),
          authHeaderMode: draft.authHeaderMode,
          customHeaderName: draft.customHeaderName.trim() || 'X-API-Key',
          ...(typeof draft.carryOverFromSlot === 'number'
            ? { carryOverFromSlot: draft.carryOverFromSlot }
            : {}),
          ...(clearApiKey
            ? { clearApiKey: true, apiKey: '' }
            : trimmedInput
              ? { apiKey: trimmedInput }
              : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        customerService?: PublicAiConfig;
        storeManager?: PublicAiConfig;
        error?: unknown;
      };
      if (!res.ok) throw new Error(toReadableErrorMessage(data, 'Failed to save AI slot.'));
      onSyncConfigs(data);
      patchSlot(index, {
        saving: false,
        apiKeyInput: '',
        carryOverFromSlot: undefined,
        clearedKey: clearApiKey,
        status: clearApiKey ? 'Slot DB key cleared.' : 'Saved & cooldowns reset.',
      });
      if (!clearApiKey) {
        setChainStatus(`Saved ${SLOT_TITLES[index]} (${draft.provider}) — cooldowns reset.`);
      }
    } catch (err) {
      patchSlot(index, {
        saving: false,
        error: toReadableErrorMessage(err, 'Could not save slot settings.'),
      });
    }
  }

  async function handleTestSlot(index: number) {
    const draft = slotDrafts[index];
    patchSlot(index, { testing: true, status: '', error: '' });
    setAiTestFeedback(null);
    try {
      const token = await getActiveBearerToken();
      if (!token) throw new Error('Super Admin authentication required.');
      const res = await fetch('/api/admin/ai-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          target,
          action: 'test_slot',
          testConfig: {
            slotIndex: index,
            provider: draft.provider,
            model: draft.model.trim(),
            baseUrl: draft.baseUrl.trim(),
            authHeaderMode: draft.authHeaderMode,
            customHeaderName: draft.customHeaderName.trim() || 'X-API-Key',
            ...(typeof draft.carryOverFromSlot === 'number'
              ? { carryOverFromSlot: draft.carryOverFromSlot }
              : {}),
            ...(draft.clearedKey ? { clearApiKey: true } : {}),
            ...(draft.apiKeyInput.trim() ? { apiKey: draft.apiKeyInput.trim() } : {}),
          },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latencyMs?: number;
        model?: string;
        replyPreview?: string;
        error?: unknown;
      };
      if (!res.ok || !data.ok) throw new Error(toReadableErrorMessage(data, 'Slot test failed.'));
      const latency = data.latencyMs ?? 0;
      const modelUsed = data.model || draft.model;
      patchSlot(index, {
        testing: false,
        status: `OK (${latency}ms · ${modelUsed})`,
      });
      setAiTestFeedback({
        ok: true,
        title: `${SLOT_TITLES[index]} Connected`,
        detail: `${draft.provider} · ${modelUsed}`,
        latencyMs: latency,
      });
    } catch (err) {
      const errMsg = toReadableErrorMessage(err, 'Slot connection test failed.');
      patchSlot(index, {
        testing: false,
        error: errMsg,
      });
      setAiTestFeedback({
        ok: false,
        title: `${SLOT_TITLES[index]} Test Failed`,
        detail: errMsg,
      });
    }
  }

  async function handleTestChain() {
    setChainTesting(true);
    setChainStatus('');
    setChainError('');
    setAiTestFeedback(null);
    try {
      const token = await getActiveBearerToken();
      if (!token) throw new Error('Super Admin authentication required.');
      const res = await fetch('/api/admin/ai-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ target, action: 'test_chain' }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        slotLabel?: string;
        provider?: string;
        model?: string;
        failoverUsed?: boolean;
        latencyMs?: number;
        error?: unknown;
      };
      if (!res.ok || !data.ok) throw new Error(toReadableErrorMessage(data, 'Failover chain test failed.'));
      const latency = data.latencyMs ?? 0;
      const detail = `${data.slotLabel || 'Primary'} (${data.provider} · ${data.model})${
        data.failoverUsed ? ' · Failover used' : ''
      }`;
      setChainStatus(`OK via ${detail} in ${latency}ms`);
      setAiTestFeedback({
        ok: true,
        title: 'Failover Chain Verified',
        detail,
        latencyMs: latency,
      });
    } catch (err) {
      const errMsg = toReadableErrorMessage(err, 'Failover chain test failed.');
      setChainError(errMsg);
      setAiTestFeedback({
        ok: false,
        title: 'Failover Chain Test Failed',
        detail: errMsg,
      });
    } finally {
      setChainTesting(false);
    }
  }

  async function handleApplyPreset() {
    setPresetBusy(true);
    setChainStatus('');
    setChainError('');
    setAiTestFeedback(null);
    try {
      const token = await getActiveBearerToken();
      if (!token) throw new Error('Super Admin authentication required.');
      const res = await fetch('/api/admin/ai-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ target, action: 'save_fastest_preset' }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        customerService?: PublicAiConfig;
        storeManager?: PublicAiConfig;
        error?: unknown;
      };
      if (!res.ok || !data.ok) throw new Error(toReadableErrorMessage(data, 'Failed to apply preset.'));
      onSyncConfigs(data);
      setChainStatus(
        isStoreManager
          ? 'Vision Preset saved: Gemini Primary (Workers AI excluded) — cooldowns reset.'
          : 'Fastest Preset saved: 8B → 70B → Gemini — cooldowns reset.'
      );
      setExpanded(false);
    } catch (err) {
      setChainError(toReadableErrorMessage(err, 'Could not apply preset.'));
    } finally {
      setPresetBusy(false);
    }
  }

  async function handleStartDictation() {
    setChainError('');
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        setMicStatus('granted');
      }
    } catch {
      setMicStatus('denied');
      setChainError(
        lang === 'bn'
          ? 'মাইক্রোফোন অনুমতি বন্ধ আছে। ব্রাউজার সেটিংস থেকে Microphone Allow করুন।'
          : 'Microphone access denied. Enable Microphone permission in your browser site settings.'
      );
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      setChainError('Voice dictation requires Chrome or Edge SpeechRecognition support.');
      return;
    }
    const rec = new Rec();
    rec.lang = lang === 'bn' ? 'bn-BD' : 'en-US';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript || '';
      if (text && onDictateText) onDictateText(text);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  const primary = slotSummaries[0];
  const activeFailovers = slotSummaries.slice(1).filter((s) => s.enabled).length;
  const activeCooldownCount = slotSummaries.filter((s) => (s.cooldownRemainingSec || 0) > 0).length;

  return (
    <div className="atelier-panel border border-dp-accent/35 overflow-hidden">
      {/* Slim 1-Line Collapsible Summary Bar */}
      <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-dp-paper-elevated">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex items-center gap-2.5 text-left min-w-0 flex-1"
        >
          <KeyRound className="w-4 h-4 text-dp-accent-deep shrink-0" />
          <span className="font-display text-sm font-semibold text-dp-ink truncate">
            {lang === 'bn' ? titleBn : titleEn}
          </span>
          <span className="hidden sm:inline text-[11px] font-mono-num text-dp-ink-soft truncate">
            · {primary ? `${primary.provider} (${primary.model})` : slotDrafts[0].provider}
          </span>
          <span className="text-[10px] font-mono-num text-dp-accent-deep font-semibold shrink-0">
            [{budgetLabel}]
          </span>
          {activeFailovers > 0 && (
            <span className="text-[10px] font-mono-num text-emerald-700 shrink-0">
              +{activeFailovers} failover
            </span>
          )}
          {activeCooldownCount > 0 && (
            <span className="text-[10px] font-mono-num text-amber-700 font-semibold shrink-0">
              ({activeCooldownCount} cooldown)
            </span>
          )}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {isStoreManager && onDictateText && (
            <button
              type="button"
              onClick={() => void handleStartDictation()}
              className={`atelier-btn-secondary px-2.5 py-1 text-[10px] inline-flex items-center gap-1 ${
                listening ? 'border-red-400 text-red-700' : ''
              }`}
            >
              {micStatus === 'denied' ? (
                <MicOff className="w-3 h-3 text-red-600" />
              ) : (
                <Mic className={`w-3 h-3 ${listening ? 'animate-pulse text-red-600' : 'text-dp-accent-deep'}`} />
              )}
              <span>{listening ? 'Listening...' : micStatus === 'denied' ? 'Mic Off' : 'Dictate'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={chainTesting}
            onClick={() => void handleTestChain()}
            className="atelier-btn-secondary px-2.5 py-1 text-[10px] inline-flex items-center gap-1 disabled:opacity-50"
          >
            <PlugZap className="w-3 h-3 text-dp-accent-deep" />
            <span>{chainTesting ? 'Testing...' : 'Test Failover Chain'}</span>
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={expanded ? 'Collapse failover bar' : 'Expand failover bar'}
            className="p-1 rounded border border-dp-ink/15 text-dp-ink-soft hover:text-dp-ink"
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {aiTestFeedback && (
        <div
          className={`mx-4 my-2 p-2.5 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
            aiTestFeedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span className="font-semibold">{aiTestFeedback.title}:</span>
            <span className="truncate">{aiTestFeedback.detail}</span>
          </div>
          {typeof aiTestFeedback.latencyMs === 'number' && (
            <span className="px-2 py-0.5 rounded bg-white/80 border border-emerald-300 font-mono-num text-[10px] font-semibold">
              {aiTestFeedback.latencyMs}ms
            </span>
          )}
        </div>
      )}
      {chainStatus && !aiTestFeedback && (
        <div className="mx-4 my-2 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{chainStatus}</span>
        </div>
      )}
      {chainError && !aiTestFeedback && (
        <div className="mx-4 my-2 p-2 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700 break-words">
          {chainError}
        </div>
      )}

      {expanded && (
        <div className="px-4 pb-4 pt-2 border-t border-dp-ink/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-dp-ink-soft">
              {lang === 'bn' ? subtitleBn : subtitleEn}
            </p>
            <button
              type="button"
              disabled={presetBusy}
              onClick={() => void handleApplyPreset()}
              className="px-3 py-1 rounded bg-dp-ink text-dp-accent-dark text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Zap className="w-3 h-3" />
              <span>
                {presetBusy
                  ? 'Applying...'
                  : isStoreManager
                    ? 'Vision Preset (Gemini)'
                    : 'Fastest Preset (8B → 70B → Gemini)'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {slotDrafts.map((draft, idx) => {
              const summary = slotSummaries[idx];
              return (
                <div
                  key={`${target}-${SLOT_TITLES[idx]}`}
                  className={`rounded-xl border p-3 space-y-2.5 text-xs ${
                    draft.enabled
                      ? 'bg-dp-paper-elevated border-dp-accent/45'
                      : 'bg-dp-paper-muted/50 border-dp-ink/12 opacity-90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-dp-ink/10 pb-1.5">
                    <div className="font-semibold text-dp-ink">{SLOT_TITLES[idx]}</div>
                    <div className="flex items-center gap-1.5">
                      {(summary?.cooldownRemainingSec || 0) > 0 && (
                        <span className="text-[10px] font-mono-num text-amber-700 font-semibold">
                          {summary?.cooldownRemainingSec}s
                        </span>
                      )}
                      {idx === 0 ? (
                        <span className="text-[10px] font-mono-num uppercase text-dp-accent-deep font-semibold">
                          Active
                        </span>
                      ) : (
                        <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.enabled}
                            onChange={(e) => patchSlot(idx, { enabled: e.target.checked })}
                            className="accent-dp-accent"
                          />
                          <span>{draft.enabled ? 'On' : 'Off'}</span>
                        </label>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-dp-ink-soft mb-1">Provider</label>
                    <select
                      value={draft.provider}
                      onChange={(e) => {
                        const nextP = e.target.value as ProviderType;
                        if (draft.apiKeyInput.trim()) {
                          providerKeyStashRef.current[draft.provider] = draft.apiKeyInput.trim();
                        }
                        const defaultModel =
                          nextP === 'workers_ai'
                            ? idx === 0
                              ? '@cf/meta/llama-3.1-8b-instruct-fast'
                              : '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
                            : nextP === 'gemini'
                              ? 'gemini-helium'
                              : nextP === 'openai_compatible'
                                ? 'gpt-4o-mini'
                                : '';
                        const matchingSummarySlot = slotSummaries.find(
                          (s) => s.provider === nextP && (s.hasDbKey || s.source === 'database')
                        );
                        const stashedKey = providerKeyStashRef.current[nextP] || '';
                        const nextBaseUrl =
                          nextP === 'gemini' || nextP === 'workers_ai'
                            ? ''
                            : nextP === 'openai_compatible'
                              ? draft.baseUrl.trim() || 'https://api.openai.com/v1/chat/completions'
                              : draft.baseUrl.trim();
                        patchSlot(idx, {
                          provider: nextP,
                          model: defaultModel,
                          baseUrl: nextBaseUrl,
                          apiKeyInput: stashedKey,
                          carryOverFromSlot: matchingSummarySlot ? matchingSummarySlot.index : undefined,
                          clearedKey: false,
                        });
                      }}
                      className="atelier-input text-xs py-1.5"
                    >
                      {!isStoreManager && (
                        <option value="workers_ai">Cloudflare Workers AI (Free Edge)</option>
                      )}
                      <option value="gemini">Google Gemini</option>
                      <option value="openai_compatible">OpenAI-Compatible</option>
                      <option value="custom_http">Custom HTTPS Endpoint</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-dp-ink-soft mb-1">Model</label>
                    <input
                      type="text"
                      value={draft.model}
                      onChange={(e) => patchSlot(idx, { model: e.target.value })}
                      placeholder={
                        draft.provider === 'workers_ai'
                          ? idx === 0
                            ? '@cf/meta/llama-3.1-8b-instruct-fast'
                            : '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
                          : 'gemini-helium'
                      }
                      className="atelier-input text-xs py-1.5 font-mono-num"
                    />
                  </div>

                  {draft.provider === 'workers_ai' && !isStoreManager ? (
                    <div className="p-2 rounded-lg bg-dp-paper-muted border border-dp-ink/10 text-[11px] text-dp-ink-soft">
                      Edge AI Binding (<span className="font-mono-num">AI</span>):{' '}
                      <span
                        className={
                          workersAiBinding ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'
                        }
                      >
                        {workersAiBinding ? 'Connected' : 'Not attached in dev'}
                      </span>
                    </div>
                  ) : (
                    <>
                      {draft.provider !== 'gemini' && (
                        <div className="space-y-1.5">
                          <div>
                            <label className="block text-[11px] text-dp-ink-soft mb-1">HTTPS Endpoint</label>
                            <input
                              type="url"
                              value={draft.baseUrl}
                              onChange={(e) => patchSlot(idx, { baseUrl: e.target.value })}
                              placeholder="https://api.openai.com/v1/chat/completions"
                              className="atelier-input text-xs py-1.5 font-mono-num"
                            />
                          </div>
                          <select
                            value={draft.authHeaderMode}
                            onChange={(e) =>
                              patchSlot(idx, { authHeaderMode: e.target.value as AuthHeaderMode })
                            }
                            className="atelier-input text-xs py-1.5"
                          >
                            <option value="bearer">Authorization: Bearer</option>
                            <option value="x_api_key">x-api-key</option>
                            <option value="custom_header">Custom Header</option>
                          </select>
                          {draft.authHeaderMode === 'custom_header' && (
                            <input
                              type="text"
                              value={draft.customHeaderName}
                              onChange={(e) => patchSlot(idx, { customHeaderName: e.target.value })}
                              placeholder="X-API-Key"
                              className="atelier-input text-xs py-1.5 font-mono-num"
                            />
                          )}
                        </div>
                      )}

                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="text-dp-ink-soft">
                            API Key{' '}
                            {(() => {
                              const carriedSlot =
                                typeof draft.carryOverFromSlot === 'number'
                                  ? slotSummaries[draft.carryOverFromSlot]
                                  : undefined;
                              if (draft.clearedKey) {
                                return (
                                  <span className="text-amber-700 font-mono-num">
                                    (DB key cleared)
                                  </span>
                                );
                              }
                              if (carriedSlot && carriedSlot.provider === draft.provider && carriedSlot.hasDbKey) {
                                return (
                                  <span className="text-emerald-700 font-mono-num">
                                    (carried {carriedSlot.maskedApiKey})
                                  </span>
                                );
                              }
                              if (summary?.provider === draft.provider && summary.hasDbKey) {
                                return (
                                  <span className="text-emerald-700 font-mono-num">
                                    (DB {summary.maskedApiKey})
                                  </span>
                                );
                              }
                              if (summary?.provider === draft.provider && summary.source === 'env') {
                                return (
                                  <span className="text-sky-700 font-mono-num">
                                    (Env {summary.maskedApiKey})
                                  </span>
                                );
                              }
                              return (
                                <span className="text-dp-ink-soft/75 font-mono-num">
                                  (No key)
                                </span>
                              );
                            })()}
                          </span>
                          {summary?.provider === draft.provider &&
                            (summary.hasDbKey || (summary.source === 'database' && summary.hasApiKey)) && (
                              <button
                                type="button"
                                disabled={draft.saving}
                                onClick={() => void handleSaveSlot(idx, true)}
                                className="text-[10px] text-red-600 hover:underline inline-flex items-center gap-0.5"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Clear</span>
                              </button>
                            )}
                        </div>
                        <div className="relative">
                          <input
                            type="text"
                            autoComplete="new-password"
                            data-lpignore="true"
                            data-1p-ignore="true"
                            data-bwignore="true"
                            data-form-type="other"
                            style={
                              draft.showKey
                                ? undefined
                                : ({ WebkitTextSecurity: 'disc' } as CSSProperties)
                            }
                            value={draft.apiKeyInput}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val.trim()) {
                                providerKeyStashRef.current[draft.provider] = val.trim();
                              }
                              patchSlot(idx, { apiKeyInput: val, clearedKey: false });
                            }}
                            placeholder="Paste key (write-only)"
                            className="atelier-input text-xs py-1.5 pr-9 font-mono-num"
                          />
                          <button
                            type="button"
                            onClick={() => patchSlot(idx, { showKey: !draft.showKey })}
                            aria-label={draft.showKey ? 'Hide API key' : 'Show API key'}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-dp-ink-soft hover:text-dp-ink"
                          >
                            {draft.showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={draft.saving}
                      onClick={() => void handleSaveSlot(idx, false)}
                      className="atelier-btn-primary px-3 py-1.5 text-[11px] inline-flex items-center justify-center gap-1 disabled:opacity-50"
                    >
                      <Save className="w-3 h-3" />
                      <span>{draft.saving ? 'Saving...' : 'Save'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={draft.testing}
                      onClick={() => void handleTestSlot(idx)}
                      className="atelier-btn-secondary px-3 py-1.5 text-[11px] inline-flex items-center justify-center gap-1 disabled:opacity-50"
                    >
                      <PlugZap className="w-3 h-3 text-dp-accent-deep" />
                      <span>{draft.testing ? 'Testing...' : 'Test'}</span>
                    </button>
                  </div>

                  {draft.status && (
                    <div className="p-1.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] text-emerald-800 break-words">
                      {draft.status}
                    </div>
                  )}
                  {draft.error && (
                    <div className="p-1.5 rounded bg-red-50 border border-red-200 text-[10px] text-red-700 break-words">
                      {draft.error}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

interface AdminAiProviderCardProps {
  lang: Language;
  onDictateText?: (transcript: string) => void;
}

export function AdminAiProviderCard({ lang, onDictateText }: AdminAiProviderCardProps) {
  const [csConfig, setCsConfig] = useState<PublicAiConfig | null>(null);
  const [smConfig, setSmConfig] = useState<PublicAiConfig | null>(null);
  const [workersAiBinding, setWorkersAiBinding] = useState(false);

  useEffect(() => {
    let active = true;
    const loadDualConfigs = async () => {
      try {
        const token = await getActiveBearerToken();
        if (!token) return;
        const res = await fetch('/api/admin/ai-config', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => ({}))) as {
          customerService?: PublicAiConfig;
          storeManager?: PublicAiConfig;
          config?: PublicAiConfig;
        };
        if (!active) return;
        if (data.customerService) {
          setCsConfig(data.customerService);
          setWorkersAiBinding(Boolean(data.customerService.workersAiBinding));
        } else if (data.config) {
          setCsConfig(data.config);
          setWorkersAiBinding(Boolean(data.config.workersAiBinding));
        }
        if (data.storeManager) {
          setSmConfig(data.storeManager);
        }
      } catch {
        // Non-fatal initial load
      }
    };
    void loadDualConfigs();
    return () => {
      active = false;
    };
  }, []);

  function handleSyncConfigs(data: { customerService?: PublicAiConfig; storeManager?: PublicAiConfig }) {
    if (data.customerService) {
      setCsConfig(data.customerService);
      setWorkersAiBinding(Boolean(data.customerService.workersAiBinding));
    }
    if (data.storeManager) {
      setSmConfig(data.storeManager);
    }
  }

  return (
    <div className="space-y-2.5">
      <SinglePipelineFailoverBar
        target="customer_service"
        titleEn="Customer Service Agent Failover System"
        titleBn="কাস্টমার সার্ভিস এজেন্ট ফেইলওভার সিস্টেম"
        subtitleEn="Text & numbers only. 8B → 70B → Gemini failover (5m quota-429 0ms bypass). Cooldowns reset on Save."
        subtitleBn="শুধুমাত্র টেক্সট ও সংখ্যা। 8B → 70B → Gemini ফেইলওভার। সেভ করলে কুলডাউন রিসেট হয়।"
        budgetLabel="22s budget"
        lang={lang}
        initialConfig={csConfig}
        workersAiBinding={workersAiBinding}
        onSyncConfigs={handleSyncConfigs}
      />

      <SinglePipelineFailoverBar
        target="store_manager"
        titleEn="Store Manager Failover System"
        titleBn="স্টোর ম্যানেজার ফেইলওভার সিস্টেম"
        subtitleEn="Large & vision models only — Workers AI strictly excluded. Independent 60s transient / 5m 429 cooldowns reset on Save."
        subtitleBn="শুধুমাত্র ভিশন ও বড় মডেল — Workers AI সম্পূর্ণ নিষিদ্ধ। সেভ করলে কুলডাউন রিসেট হয়।"
        budgetLabel="22s budget"
        lang={lang}
        initialConfig={smConfig}
        workersAiBinding={workersAiBinding}
        onSyncConfigs={handleSyncConfigs}
        onDictateText={onDictateText}
      />
    </div>
  );
}
