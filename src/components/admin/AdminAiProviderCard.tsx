import { useEffect, useState, type CSSProperties } from 'react';
import {
  CheckCircle2,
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
  maskedApiKey: string;
  source: 'binding' | 'database' | 'env' | 'none';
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
  showKey: boolean;
  testing: boolean;
  saving: boolean;
  status: string;
  error: string;
}

const DEFAULT_SLOT_DRAFTS: [SlotDraft, SlotDraft, SlotDraft] = [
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
    enabled: false,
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
];

const SLOT_TITLES = ['1 · Primary', '2 · Failover 1', '3 · Failover 2'] as const;

interface AdminAiProviderCardProps {
  lang: Language;
  onDictateText?: (transcript: string) => void;
}

export function AdminAiProviderCard({ lang, onDictateText }: AdminAiProviderCardProps) {
  const [slotDrafts, setSlotDrafts] = useState<[SlotDraft, SlotDraft, SlotDraft]>(DEFAULT_SLOT_DRAFTS);
  const [slotSummaries, setSlotSummaries] = useState<PublicAiSlot[]>([]);
  const [workersAiBinding, setWorkersAiBinding] = useState(false);
  const [chainTesting, setChainTesting] = useState(false);
  const [presetBusy, setPresetBusy] = useState(false);
  const [chainStatus, setChainStatus] = useState('');
  const [chainError, setChainError] = useState('');

  // Voice dictation permission state (re-checked on window focus / visibilitychange per Pitfall #3)
  const [micStatus, setMicStatus] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [listening, setListening] = useState(false);

  async function refreshMicPermission() {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    try {
      const perm = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (perm.state === 'granted') setMicStatus('granted');
      else if (perm.state === 'denied') setMicStatus('denied');
      else setMicStatus('unknown');
    } catch {
      // Browser does not expose microphone permission query
    }
  }

  function applyConfigSummary(cfg: PublicAiConfig) {
    setWorkersAiBinding(Boolean(cfg.workersAiBinding));
    if (Array.isArray(cfg.slots) && cfg.slots.length > 0) {
      setSlotSummaries(cfg.slots);
      setSlotDrafts((prev) => {
        const next: [SlotDraft, SlotDraft, SlotDraft] = [prev[0], prev[1], prev[2]];
        for (let i = 0; i < 3; i++) {
          const s = cfg.slots?.[i];
          if (!s) continue;
          next[i] = {
            ...prev[i],
            enabled: i === 0 ? true : Boolean(s.enabled),
            provider: s.provider,
            model: s.model,
            baseUrl: s.baseUrl || '',
            authHeaderMode: s.authHeaderMode,
            customHeaderName: s.customHeaderName || 'X-API-Key',
            apiKeyInput: '',
          };
        }
        return next;
      });
    }
  }

  async function loadAiConfig() {
    try {
      const token = await getActiveBearerToken();
      if (!token) return;
      const res = await fetch('/api/admin/ai-config', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: PublicAiConfig;
      };
      if (data.config) applyConfigSummary(data.config);
    } catch {
      // Non-fatal initial load
    }
  }

  useEffect(() => {
    void loadAiConfig();
    void refreshMicPermission();
    const onFocus = () => void refreshMicPermission();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);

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
          action: 'save_slot',
          slotIndex: index,
          enabled: index === 0 ? true : draft.enabled,
          provider: draft.provider,
          model: draft.model.trim(),
          baseUrl: draft.baseUrl.trim(),
          authHeaderMode: draft.authHeaderMode,
          customHeaderName: draft.customHeaderName.trim() || 'X-API-Key',
          ...(clearApiKey
            ? { clearApiKey: true, apiKey: '' }
            : draft.apiKeyInput.trim()
              ? { apiKey: draft.apiKeyInput.trim() }
              : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: PublicAiConfig;
        error?: unknown;
      };
      if (!res.ok) throw new Error(toReadableErrorMessage(data, 'Failed to save AI slot.'));
      if (data.config) applyConfigSummary(data.config);
      patchSlot(index, {
        saving: false,
        apiKeyInput: '',
        status: clearApiKey ? 'Slot API key cleared.' : 'Slot saved securely.',
      });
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
          action: 'test_slot',
          testConfig: {
            slotIndex: index,
            provider: draft.provider,
            model: draft.model.trim(),
            baseUrl: draft.baseUrl.trim(),
            authHeaderMode: draft.authHeaderMode,
            customHeaderName: draft.customHeaderName.trim() || 'X-API-Key',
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
      patchSlot(index, {
        testing: false,
        status: `OK (${data.latencyMs ?? 0}ms · ${data.model || draft.model}) · "${data.replyPreview || 'OK'}"`,
      });
    } catch (err) {
      patchSlot(index, {
        testing: false,
        error: toReadableErrorMessage(err, 'Slot connection test failed.'),
      });
    }
  }

  async function handleTestChain() {
    setChainTesting(true);
    setChainStatus('');
    setChainError('');
    try {
      const token = await getActiveBearerToken();
      if (!token) throw new Error('Super Admin authentication required.');
      const res = await fetch('/api/admin/ai-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'test_chain' }),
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
      setChainStatus(
        `Chain OK via ${data.slotLabel || 'Primary'} (${data.provider} · ${data.model}) in ${data.latencyMs ?? 0}ms${
          data.failoverUsed ? ' · Failover triggered' : ''
        }`
      );
    } catch (err) {
      setChainError(toReadableErrorMessage(err, 'Failover chain test failed.'));
    } finally {
      setChainTesting(false);
    }
  }

  async function handleApplyFastestPreset() {
    setPresetBusy(true);
    setChainStatus('');
    setChainError('');
    try {
      const token = await getActiveBearerToken();
      if (!token) throw new Error('Super Admin authentication required.');
      const res = await fetch('/api/admin/ai-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'save_fastest_preset' }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: PublicAiConfig;
        error?: unknown;
      };
      if (!res.ok || !data.ok) throw new Error(toReadableErrorMessage(data, 'Failed to apply Fastest Preset.'));
      if (data.config) applyConfigSummary(data.config);
      setChainStatus(
        'Fastest Preset applied: Primary = Cloudflare Workers AI (free Edge), Failover 1 = Gemini (vision & quota backup).'
      );
    } catch (err) {
      setChainError(toReadableErrorMessage(err, 'Could not apply Fastest Preset.'));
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

  return (
    <div className="atelier-panel p-5 space-y-4 border border-dp-accent/40">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-semibold text-dp-ink flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-dp-accent-deep" />
            <span>
              {lang === 'bn'
                ? '৩-স্লট AI ফেইলওভার চেইন (SSRF-সেফ)'
                : '3-Slot AI Failover Chain (Primary → Failover 1 → Failover 2)'}
            </span>
          </h3>
          <p className="text-[11px] text-dp-ink-soft mt-0.5">
            {lang === 'bn'
              ? 'Primary ব্যর্থ হলে স্বয়ংক্রিয়ভাবে Failover 1 এবং Failover 2 ব্যবহৃত হবে। Workers AI ভিশন কল <1ms-এ Gemini-তে পাঠায়।'
              : 'Executes strictly in order. Workers AI skips vision/image calls in <1ms so failover jumps straight to Gemini.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={presetBusy}
            onClick={() => void handleApplyFastestPreset()}
            className="px-3 py-1.5 rounded-full bg-dp-ink text-dp-accent-dark text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{presetBusy ? 'Applying...' : 'Fastest Preset'}</span>
          </button>
          <button
            type="button"
            disabled={chainTesting}
            onClick={() => void handleTestChain()}
            className="atelier-btn-secondary px-3 py-1.5 text-[11px] inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <PlugZap className="w-3.5 h-3.5 text-dp-accent-deep" />
            <span>{chainTesting ? 'Testing Chain...' : 'Test Failover Chain'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleStartDictation()}
            className={`atelier-btn-secondary px-3 py-1.5 text-[11px] inline-flex items-center gap-1.5 ${
              listening ? 'border-red-400 text-red-700' : ''
            }`}
          >
            {micStatus === 'denied' ? (
              <MicOff className="w-3.5 h-3.5 text-red-600" />
            ) : (
              <Mic className={`w-3.5 h-3.5 ${listening ? 'animate-pulse text-red-600' : 'text-dp-accent-deep'}`} />
            )}
            <span>
              {listening
                ? 'Listening...'
                : micStatus === 'denied'
                  ? 'Mic Blocked'
                  : lang === 'bn'
                    ? 'ভয়েস ডিকটেশন'
                    : 'Voice Dictation'}
            </span>
          </button>
        </div>
      </div>

      {chainStatus && (
        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{chainStatus}</span>
        </div>
      )}
      {chainError && (
        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 break-words">
          {chainError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
        {slotDrafts.map((draft, idx) => {
          const summary = slotSummaries[idx];
          return (
            <div
              key={SLOT_TITLES[idx]}
              className={`rounded-xl border p-3.5 space-y-3 text-xs ${
                draft.enabled
                  ? 'bg-dp-paper-elevated border-dp-accent/45'
                  : 'bg-dp-paper-muted/50 border-dp-ink/12 opacity-90'
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-dp-ink/10 pb-2">
                <div className="font-semibold text-dp-ink">{SLOT_TITLES[idx]}</div>
                {idx === 0 ? (
                  <span className="text-[10px] font-mono-num uppercase text-dp-accent-deep font-semibold">
                    Always Active
                  </span>
                ) : (
                  <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.enabled}
                      onChange={(e) => patchSlot(idx, { enabled: e.target.checked })}
                      className="accent-dp-accent"
                    />
                    <span>{draft.enabled ? 'Enabled' : 'Disabled'}</span>
                  </label>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-dp-ink-soft mb-1">Provider</label>
                <select
                  value={draft.provider}
                  onChange={(e) => {
                    const nextP = e.target.value as ProviderType;
                    const defaultModel =
                      nextP === 'workers_ai'
                        ? '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
                        : nextP === 'gemini'
                          ? 'gemini-helium'
                          : nextP === 'openai_compatible'
                            ? 'gpt-4o-mini'
                            : '';
                    patchSlot(idx, { provider: nextP, model: defaultModel });
                  }}
                  className="atelier-input text-xs py-1.5"
                >
                  <option value="workers_ai">Cloudflare Workers AI (Free Edge)</option>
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
                  placeholder={draft.provider === 'workers_ai' ? '@cf/meta/llama-3.3-70b-instruct-fp8-fast' : 'gemini-helium'}
                  className="atelier-input text-xs py-1.5 font-mono-num"
                />
              </div>

              {draft.provider === 'workers_ai' ? (
                <div className="p-2 rounded-lg bg-dp-paper-muted border border-dp-ink/10 text-[11px] text-dp-ink-soft">
                  Edge AI Binding (<span className="font-mono-num">AI</span>):{' '}
                  <span className={workersAiBinding ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                    {workersAiBinding ? 'Connected' : 'Not attached in dev'}
                  </span>
                </div>
              ) : (
                <>
                  {draft.provider !== 'gemini' && (
                    <div className="space-y-2">
                      <div>
                        <label className="block text-[11px] text-dp-ink-soft mb-1">HTTPS Endpoint</label>
                        <input
                          type="url"
                          value={draft.baseUrl}
                          onChange={(e) => patchSlot(idx, { baseUrl: e.target.value })}
                          placeholder="https://openrouter.ai/api/v1"
                          className="atelier-input text-xs py-1.5 font-mono-num"
                        />
                      </div>
                      <select
                        value={draft.authHeaderMode}
                        onChange={(e) => patchSlot(idx, { authHeaderMode: e.target.value as AuthHeaderMode })}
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
                        {summary?.hasApiKey && (
                          <span className="text-emerald-700 font-mono-num">
                            ({summary.maskedApiKey})
                          </span>
                        )}
                      </span>
                      {summary?.source === 'database' && summary.hasApiKey && (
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
                        style={
                          draft.showKey
                            ? undefined
                            : ({ WebkitTextSecurity: 'disc' } as CSSProperties)
                        }
                        value={draft.apiKeyInput}
                        onChange={(e) => patchSlot(idx, { apiKeyInput: e.target.value })}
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

              <div className="flex items-center gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={draft.saving}
                  onClick={() => void handleSaveSlot(idx, false)}
                  className="atelier-btn-primary px-3 py-1.5 text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <Save className="w-3 h-3" />
                  <span>{draft.saving ? 'Saving...' : 'Save'}</span>
                </button>
                <button
                  type="button"
                  disabled={draft.testing}
                  onClick={() => void handleTestSlot(idx)}
                  className="atelier-btn-secondary px-3 py-1.5 text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <PlugZap className="w-3 h-3 text-dp-accent-deep" />
                  <span>{draft.testing ? '...' : 'Test'}</span>
                </button>
              </div>

              {draft.status && (
                <div className="p-2 rounded bg-emerald-50 border border-emerald-200 text-[10px] text-emerald-800 break-words">
                  {draft.status}
                </div>
              )}
              {draft.error && (
                <div className="p-2 rounded bg-red-50 border border-red-200 text-[10px] text-red-700 break-words">
                  {draft.error}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
